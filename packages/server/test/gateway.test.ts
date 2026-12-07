import { expect } from "bun:test"
import { Context, Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { Gateway } from "@codevista/core/gateway"
import { Credential } from "@codevista/core/credential"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { createRoutes } from "../src/routes"
import { pluginsLoaded } from "./fixture/routes"

it.live("enforces /api/gateway/status, /api/gateway/logout, and /api/session/:id/prompt 401 gate", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("codevista-gateway-routes-")
    const revokedTokens: string[] = []
    const broker = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          async fetch(request) {
            const url = new URL(request.url)
            if (url.pathname === "/oauth/revoke" && request.method === "POST") {
              const body = (await request.json()) as { token?: string }
              if (body.token) revokedTokens.push(body.token)
              return Response.json({ revoked: true })
            }
            if (url.pathname === "/v1/models") {
              return Response.json({ data: [{ id: "claude-sonnet-4" }, { id: "gpt-4o" }] })
            }
            return new Response("Not found", { status: 404 })
          },
        }),
      ),
      (srv) => Effect.promise(() => srv.stop(true)),
    )

    const context = yield* Layer.build(
        createRoutes({
          password: "secret",
          database: { path: ":memory:" },
          models: { fetch: false },
          fs: { filewatcher: false },
          config: {
            directory: tmp.path,
            project: false,
            content: JSON.stringify({
              gateway: {
                url: broker.url.origin,
                requireAuth: true,
                lockProviders: true,
                allowDeviceFlow: true,
              },
              providers: {
                openai: {
                  package: "@codevista/ai/providers/openai",
                  settings: { apiKey: "sk-should-be-blocked" },
                  env: ["OPENAI_API_KEY"],
                },
              },
            }),
          },
        }).pipe(Layer.provide(HttpServer.layerServices)),
      )

      const handler = Context.get(context, HttpRouter.HttpRouter)
        .asHttpEffect()
        .pipe(HttpEffect.toWebHandlerWith(context))

      const request = (method: "GET" | "POST", route: string, body?: unknown) =>
        Effect.promise(async (signal) => {
          const url = new URL(route, "http://codevista.local")
          url.searchParams.set("location[directory]", tmp.path)
          const response = await handler(
            new Request(url, {
              method,
              headers: {
                authorization: `Basic ${btoa("opencode:secret")}`,
                ...(body === undefined ? {} : { "content-type": "application/json" }),
              },
              body: body === undefined ? undefined : JSON.stringify(body),
              signal,
            }),
          )
          return {
            status: response.status,
            body: response.status === 204 ? undefined : await response.json(),
          }
        })

      yield* pluginsLoaded(context, tmp.path)

      // 1. Unauthenticated /api/gateway/status
      const unauthStatus = yield* request("GET", "/api/gateway/status")
      expect(unauthStatus.status).toBe(200)
      expect(unauthStatus.body).toMatchObject({
        configured: true,
        authenticated: false,
        requireAuth: true,
        lockProviders: true,
        allowDeviceFlow: true,
        reason: "not_signed_in",
        apiBaseUrl: `${broker.url.origin}/v1`,
        brokerBaseUrl: broker.url.origin,
        models: [],
      })

      // 2. Lockdown hides non-gateway integrations and rejects static gateway API key creation
      const integrationsRes = yield* request("GET", "/api/integration")
      expect(integrationsRes.status).toBe(200)
      const nonMcp = (integrationsRes.body.data as Array<{ id: string; metadata?: { source?: string } }>).filter(
        (item) => item.metadata?.source !== "mcp",
      )
      expect(nonMcp.map((i) => i.id)).toEqual(["codevista-gateway"])

      const badCredRes = yield* request("POST", "/api/credential", {
        integrationID: "codevista-gateway",
        value: { type: "key", key: "sk-static-bypass" },
      })
      expect(badCredRes.status).toBe(400)
      expect(badCredRes.body).toMatchObject({ _tag: "InvalidRequestError", kind: "integration_policy" })

      // 3. Create session, then attempt prompt while unauthenticated -> HTTP 401 GatewayAuthRequiredError
      const created = yield* request("POST", "/api/session", { title: "GW Auth Gate" })
      expect(created.status).toBe(200)
      const sessionID = created.body.data.id as string

      const blockedPrompt = yield* request("POST", `/api/session/${sessionID}/prompt`, {
        text: "hello",
      })
      expect(blockedPrompt.status).toBe(401)
      expect(blockedPrompt.body).toMatchObject({
        _tag: "GatewayAuthRequiredError",
        reason: "not_signed_in",
        brokerUrl: broker.url.origin,
      })

      // 4. Sign in via Credential.Service (OAuth), verify status & logout
      const credentials = Context.get(context, Credential.Service)
      yield* credentials.create({
        integrationID: Gateway.GATEWAY_INTEGRATION_ID,
        label: "alice@company.com (eng)",
        value: Credential.OAuth.make({
          type: "oauth",
          methodID: Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
          access: "sk-gw-live",
          refresh: "cvrt-gw-live",
          expires: Date.now() + 3_600_000,
          metadata: {
            accountID: "usr_alice",
            orgID: "eng",
            email: "alice@company.com",
            name: "Alice",
            team: "eng",
            role: "admin",
            models: ["claude-sonnet-4", "gpt-4o"],
          },
        }),
      })
      yield* Effect.sleep("50 millis")

      const authStatus = yield* request("GET", "/api/gateway/status")
      expect(authStatus.status).toBe(200)
      expect(authStatus.body).toMatchObject({
        configured: true,
        authenticated: true,
        user: { email: "alice@company.com", team: "eng", role: "admin" },
        models: expect.arrayContaining(["claude-sonnet-4", "gpt-4o"]),
      })

      const logoutRes = yield* request("POST", "/api/gateway/logout")
      expect(logoutRes.status).toBe(200)
      expect(logoutRes.body).toEqual({ revoked: true, removed: 1 })
      expect(revokedTokens).toContain("cvrt-gw-live")

      const afterLogout = yield* request("GET", "/api/gateway/status")
      expect(afterLogout.status).toBe(200)
      expect(afterLogout.body).toMatchObject({
        configured: true,
        authenticated: false,
        reason: "not_signed_in",
        models: [],
      })
  }),
)
