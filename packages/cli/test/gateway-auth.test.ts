import { describe, expect, test } from "bun:test"
import path from "node:path"
import { CODEVISTA_VERSION } from "../src/version"

describe("gateway CLI auth commands", () => {
  test("whoami and auth status report unauthenticated and authenticated gateway JSON", async () => {
    let authenticated = false
    using server = mockGatewayServer((request, url) => {
      if (url.pathname === "/api/gateway/status" && request.method === "GET") {
        return Response.json(
          authenticated
            ? {
                configured: true,
                authenticated: true,
                requireAuth: true,
                lockProviders: true,
                allowDeviceFlow: true,
                managed: true,
                apiBaseUrl: "http://gateway.internal:4100/v1",
                brokerBaseUrl: "http://gateway.internal:4100",
                user: { id: "u1", email: "dev@corp.com", name: "Dev User", team: "platform", role: "user" },
                models: ["claude-sonnet-4"],
                expiresAt: Date.now() + 60_000,
              }
            : {
                configured: true,
                authenticated: false,
                requireAuth: true,
                lockProviders: true,
                allowDeviceFlow: true,
                managed: true,
                apiBaseUrl: "http://gateway.internal:4100/v1",
                brokerBaseUrl: "http://gateway.internal:4100",
                reason: "not_signed_in",
                models: [],
              },
        )
      }
      return new Response("Not found", { status: 404 })
    })

    const [unauth, unauthText] = await Promise.all([
      cli(["auth", "status", "--format", "json", "--server", server.url.toString()]),
      cli(["whoami", "--server", server.url.toString()]),
    ])
    expect({ exitCode: unauth.exitCode, stderr: unauth.stderr }).toEqual({ exitCode: 0, stderr: "" })
    expect(JSON.parse(unauth.stdout)).toMatchObject({ configured: true, authenticated: false, reason: "not_signed_in" })
    expect(unauthText.exitCode).toBe(0)
    expect(unauthText.stdout).toContain("codevista login")

    authenticated = true
    const whoamiText = await cli(["whoami", "--server", server.url.toString()])
    expect(whoamiText.exitCode).toBe(0)
    expect(whoamiText.stdout).toContain("dev@corp.com")
    expect(whoamiText.stdout).toContain("platform")
    expect(whoamiText.stdout).toContain("claude-sonnet-4")
  }, 20_000)

  test("codevista login --device auto-defaults to codevista-gateway and device method", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = []
    using server = mockGatewayServer(async (request, url) => {
      const body = request.method === "POST" ? await request.json().catch(() => undefined) : undefined
      requests.push({ method: request.method, path: url.pathname, body })
      if (url.pathname === "/api/gateway/status" && request.method === "GET") {
        return Response.json({
          configured: true,
          authenticated: false,
          requireAuth: true,
          lockProviders: true,
          allowDeviceFlow: true,
          managed: false,
          models: [],
        })
      }
      if (url.pathname === "/api/integration" && request.method === "GET") {
        return Response.json(
          located([
            {
              id: "codevista-gateway",
              name: "CodeVista Gateway",
              methods: [
                { id: "browser", type: "oauth", label: "Browser Sign-In (PKCE)" },
                { id: "device", type: "oauth", label: "Device Code Sign-In (Headless / SSH)" },
              ],
              connections: [],
            },
          ]),
        )
      }
      if (url.pathname === "/api/integration/codevista-gateway/connect/oauth" && request.method === "POST") {
        return Response.json(
          located({
            attemptID: "con_gw_device",
            url: "http://gateway.internal:4100/device?user_code=WXYZ-1234",
            instructions: "Open http://gateway.internal:4100/device and enter code: WXYZ-1234",
            mode: "auto",
            time: { created: 1, expires: 2 },
          }),
        )
      }
      if (url.pathname === "/api/integration/codevista-gateway/connect/oauth/con_gw_device" && request.method === "GET") {
        return Response.json(located({ status: "complete", time: { created: 1, expires: 2 } }))
      }
      if (url.pathname === "/api/integration/codevista-gateway/connect/oauth/con_gw_device" && request.method === "DELETE") {
        return new Response(null, { status: 204 })
      }
      return new Response("Not found", { status: 404 })
    })

    const result = await cli(["login", "--device", "--server", server.url.toString()])
    expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 0, stderr: "" })
    expect(result.stdout).toContain("WXYZ-1234")
    expect(result.stdout).toContain("Connected to CodeVista Gateway")
    expect(requests).toContainEqual({
      method: "POST",
      path: "/api/integration/codevista-gateway/connect/oauth",
      body: { methodID: "device" },
    })
  }, 20_000)

  test("codevista auth logout codevista-gateway calls /api/gateway/logout", async () => {
    let loggedOut = false
    using server = mockGatewayServer((request, url) => {
      if (url.pathname === "/api/gateway/status" && request.method === "GET") {
        return Response.json({
          configured: true,
          authenticated: true,
          requireAuth: true,
          lockProviders: true,
          allowDeviceFlow: true,
          managed: false,
          models: [],
        })
      }
      if (url.pathname === "/api/gateway/logout" && request.method === "POST") {
        loggedOut = true
        return Response.json({ revoked: true, removed: 1 })
      }
      return new Response("Not found", { status: 404 })
    })

    const result = await cli(["auth", "logout", "codevista-gateway", "--server", server.url.toString()])
    expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 0, stderr: "" })
    expect(loggedOut).toBe(true)
    expect(result.stdout).toContain("Signed out from CodeVista Gateway")
  }, 20_000)
})

function mockGatewayServer(fetch: (request: Request, url: URL) => Response | Promise<Response>) {
  return Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === "/api/info") {
        return Response.json({ version: CODEVISTA_VERSION, pid: process.pid, urls: [], paths: { tmp: "/tmp/codevista" } })
      }
      if (url.pathname === "/api/model/default") return Response.json(located(null))
      return fetch(request, url)
    },
  })
}

function located<T>(data: T) {
  return {
    location: {
      directory: process.cwd(),
      project: { id: "project", directory: process.cwd(), canonical: process.cwd() },
    },
    data,
  }
}

async function cli(args: string[]) {
  const child = Bun.spawn([process.execPath, "run", "src/index.ts", ...args], {
    cwd: path.join(import.meta.dir, ".."),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}
