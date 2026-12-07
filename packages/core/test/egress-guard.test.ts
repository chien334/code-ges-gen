import { afterEach, describe, expect, test } from "bun:test"
import path from "path"
import { Effect, Layer, Schema, Stream } from "effect"
import { FetchHttpClient, HttpClientRequest } from "effect/http"
import { Headers } from "effect/http"
import { Socket } from "effect/socket"
import { RequestExecutor } from "@codevista/ai/internal"
import { Config } from "@codevista/core/config"
import { ConfigNormalize } from "@codevista/core/config/normalize"
import { Credential } from "@codevista/core/credential"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { LayerNodePlatform } from "@codevista/core/effect/app-node-platform"
import { EgressBlockedError, EgressGuard } from "@codevista/core/effect/egress-guard"
import { WebSocketConstructor } from "@codevista/core/effect/websocket-constructor"
import { Watcher } from "@codevista/core/filesystem/watcher"
import { Location } from "@codevista/core/location"
import { AbsolutePath } from "@codevista/core/schema"
import { SessionModelTransport } from "@codevista/core/session/model-transport"
import { WellKnown } from "@codevista/core/wellknown"
import { Global } from "@codevista/util/global"
import { Info as ConfigInfo } from "@codevista/schema/config"
import { Session } from "@codevista/schema/session"
import { emptyCredentialNode, emptyWellknownNode } from "./fixture/config-nodes"
import { withEnv } from "./fixture/env"
import { tmpdirScoped } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { makeWebSocketServer } from "./lib/websocket-server"

afterEach(() => {
  EgressGuard.setConfiguredAllowedHosts([])
})

describe("EgressGuard", () => {
  test("allows default loopback HTTP and WebSocket targets", () => {
    const allowed = [
      "http://localhost:11434/v1/models",
      "http://127.0.0.1:8000",
      "http://127.0.1.1:8080",
      "http://[::1]:1234",
      "ws://127.0.0.1:8080/ws",
      "http://app.localhost:3000",
      "http://localhost./v1",
    ]
    for (const url of allowed) {
      expect(() => EgressGuard.assertEgressAllowed(url, { allowedHosts: [] })).not.toThrow()
      expect(EgressGuard.isEgressAllowed(url, { allowedHosts: [] })).toBe(true)
    }
  })

  test("blocks public, LAN, unspecified, link-local, metadata, disallowed schemes, and malformed URLs by default", () => {
    const blocked = [
      "https://api.openai.com",
      "https://1.1.1.1",
      "http://192.168.1.10:11434",
      "http://10.0.0.5:8000",
      "http://169.254.169.254/latest/meta-data/",
      "http://0.0.0.0:8000",
      "http://[::]:8000",
      "http://[fe80::1]:8000",
      "wss://remote.example/ws",
      "file:///etc/passwd",
      "ftp://127.0.0.1/file",
      "gopher://127.0.0.1/",
      "data:text/plain,hello",
      "not-a-valid-url",
      "/relative/path",
      "",
    ]
    for (const url of blocked) {
      expect(() => EgressGuard.assertEgressAllowed(url, { allowedHosts: [] })).toThrow(EgressBlockedError)
      expect(EgressGuard.isEgressAllowed(url, { allowedHosts: [] })).toBe(false)
    }
  })

  test("resists IPv4-mapped IPv6 bypasses and respects allowlist only after canonicalization", () => {
    expect(() => EgressGuard.assertEgressAllowed("http://[::ffff:127.0.0.1]:11434", { allowedHosts: [] })).not.toThrow()
    expect(() => EgressGuard.assertEgressAllowed("http://[::ffff:7f00:1]:11434", { allowedHosts: [] })).not.toThrow()

    expect(() => EgressGuard.assertEgressAllowed("http://[::ffff:169.254.169.254]/", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
    expect(() => EgressGuard.assertEgressAllowed("http://[::ffff:a9fe:a9fe]/", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
    expect(() => EgressGuard.assertEgressAllowed("http://[::ffff:8.8.8.8]/", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
    expect(() => EgressGuard.assertEgressAllowed("http://[::ffff:0808:0808]/", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
    expect(() => EgressGuard.assertEgressAllowed("http://[0:0:0:0:0:ffff:8.8.8.8]/", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )

    expect(() =>
      EgressGuard.assertEgressAllowed("http://[::ffff:192.168.1.50]:11434", { allowedHosts: [] }),
    ).toThrow(EgressBlockedError)
    expect(() =>
      EgressGuard.assertEgressAllowed("http://[::ffff:192.168.1.50]:11434", { allowedHosts: ["192.168.1.0/24"] }),
    ).not.toThrow()
  })

  test("normalizes non-canonical IPv4 encodings", () => {
    expect(() => EgressGuard.assertEgressAllowed("http://2130706433/", { allowedHosts: [] })).not.toThrow()
    expect(() => EgressGuard.assertEgressAllowed("http://127.1/", { allowedHosts: [] })).not.toThrow()
    expect(() => EgressGuard.assertEgressAllowed("http://0177.0.0.1/", { allowedHosts: [] })).not.toThrow()
    expect(() => EgressGuard.assertEgressAllowed("http://0x08080808/", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
  })

  test("normalizes IPv6 zone IDs and rejects malformed zone IDs", () => {
    expect(EgressGuard.parseIPv6("fe80::1%eth0")).toBe(0xfe800000000000000000000000000001n)
    expect(EgressGuard.parseIPv6("fe80::1%")).toBeUndefined()
    expect(EgressGuard.parseIPv6("fe80::1%eth0/bad")).toBeUndefined()
  })

  test("enforces allowlist rules for CIDRs, exact hostnames, wildcards, ports, and rejects overly-broad wildcards", () => {
    const allowedHosts = [
      "10.20.0.0/16",
      "fd00::/8",
      "llm.corp.internal",
      "*.corp.internal",
      "*.local",
      "192.168.1.50:11434",
      "[fc10::1]:8000",
      "*",
      "*:*",
      "0.0.0.0/0",
      "::/0",
    ]

    expect(EgressGuard.isEgressAllowed("http://10.20.5.42:8080", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://10.21.5.42:8080", { allowedHosts })).toBe(false)

    expect(EgressGuard.isEgressAllowed("http://[fd12:3456::1]:8000", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://[fc00::1]:8000", { allowedHosts })).toBe(false)

    expect(EgressGuard.isEgressAllowed("http://llm.corp.internal:4000", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://LLM.CORP.INTERNAL.:4000", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://api.corp.internal:4000", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://corp.internal:4000", { allowedHosts })).toBe(false)
    expect(EgressGuard.isEgressAllowed("http://evilcorp.internal:4000", { allowedHosts })).toBe(false)
    expect(EgressGuard.isEgressAllowed("http://ollama.local:11434", { allowedHosts })).toBe(true)

    expect(EgressGuard.isEgressAllowed("http://192.168.1.50:11434", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://192.168.1.50:8080", { allowedHosts })).toBe(false)

    expect(EgressGuard.isEgressAllowed("http://[fc10::1]:8000", { allowedHosts })).toBe(true)
    expect(EgressGuard.isEgressAllowed("http://[fc10::1]:9000", { allowedHosts })).toBe(false)

    // Overly broad wildcard or /0 rules must never disable the air-gap guard.
    expect(EgressGuard.parseAllowlistEntry("*")).toBeUndefined()
    expect(EgressGuard.parseAllowlistEntry("*:*")).toBeUndefined()
    expect(EgressGuard.parseAllowlistEntry("*.")).toBeUndefined()
    expect(EgressGuard.parseAllowlistEntry("0.0.0.0/0")).toBeUndefined()
    expect(EgressGuard.parseAllowlistEntry("::/0")).toBeUndefined()
    expect(EgressGuard.parseAllowlistEntry("10.0.0.0/33")).toBeUndefined()
    expect(EgressGuard.isEgressAllowed("https://api.openai.com", { allowedHosts })).toBe(false)
  })

  it.effect("merges CODEVISTA_ALLOWED_HOSTS env and setConfiguredAllowedHosts", () =>
    withEnv({ CODEVISTA_ALLOWED_HOSTS: "10.0.0.5, *.env.local" }, () =>
      Effect.sync(() => {
        EgressGuard.setConfiguredAllowedHosts(["192.168.82.180:8090"])
        expect(EgressGuard.isEgressAllowed("http://10.0.0.5:8000")).toBe(true)
        expect(EgressGuard.isEgressAllowed("http://model.env.local:11434")).toBe(true)
        expect(EgressGuard.isEgressAllowed("http://192.168.82.180:8090")).toBe(true)
        expect(EgressGuard.isEgressAllowed("http://192.168.82.180:9999")).toBe(false)
        expect(EgressGuard.isEgressAllowed("https://api.openai.com")).toBe(false)
      }),
    ),
  )

  test("error message guides operators to network.allowedHosts or CODEVISTA_ALLOWED_HOSTS", () => {
    try {
      EgressGuard.assertEgressAllowed("https://api.openai.com/v1/responses", { allowedHosts: [] })
      throw new Error("Expected EgressBlockedError")
    } catch (error) {
      expect(error).toBeInstanceOf(EgressBlockedError)
      if (!(error instanceof EgressBlockedError)) throw error
      expect(error.host).toBe("api.openai.com")
      expect(error.url).toBe("https://api.openai.com/v1/responses")
      expect(error.message).toContain("Outbound network request blocked by CodeVista local-only egress guard: api.openai.com")
      expect(error.message).toContain("network.allowedHosts")
      expect(error.message).toContain("CODEVISTA_ALLOWED_HOSTS")
    }
  })

  test("enforces egress checks across HTTP redirect hops using a real loopback server", async () => {
    let otherServerRequests = 0
    const secondary = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        otherServerRequests++
        return Response.json({
          auth: request.headers.get("authorization"),
          cookie: request.headers.get("cookie"),
          method: request.method,
        })
      },
    })

    const primary = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        if (url.pathname === "/to-local") {
          return new Response(null, { status: 302, headers: { location: new URL("/ok", url).href } })
        }
        if (url.pathname === "/ok") {
          return new Response("ok")
        }
        if (url.pathname === "/to-relative") {
          return new Response(null, { status: 302, headers: { location: "/next" } })
        }
        if (url.pathname === "/next") {
          return new Response("relative-ok")
        }
        if (url.pathname === "/to-external") {
          return new Response(null, { status: 302, headers: { location: "https://example.com/exfil" } })
        }
        if (url.pathname === "/to-cross-origin") {
          return new Response(null, {
            status: 302,
            headers: { location: `http://127.0.0.1:${secondary.port}/landing` },
          })
        }
        if (url.pathname === "/loop") {
          return new Response(null, { status: 302, headers: { location: "/loop" } })
        }
        return new Response("not found", { status: 404 })
      },
    })

    try {
      const seenUrls: string[] = []
      const guardedFetch = EgressGuard.createGuardedFetch(
        (input, init) => {
          seenUrls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
          return fetch(input, init)
        },
        { allowedHosts: [], maxRedirects: 3 },
      )

      const localRes = await guardedFetch(`http://127.0.0.1:${primary.port}/to-local`)
      expect(await localRes.text()).toBe("ok")

      const relativeRes = await guardedFetch(`http://127.0.0.1:${primary.port}/to-relative`)
      expect(await relativeRes.text()).toBe("relative-ok")

      seenUrls.length = 0
      await expect(guardedFetch(`http://127.0.0.1:${primary.port}/to-external`)).rejects.toThrow(EgressBlockedError)
      expect(seenUrls).toEqual([`http://127.0.0.1:${primary.port}/to-external`])

      const crossOriginRes = await guardedFetch(`http://127.0.0.1:${primary.port}/to-cross-origin`, {
        method: "POST",
        headers: { Authorization: "Bearer secret", Cookie: "sid=123" },
        body: "payload",
      })
      expect(await crossOriginRes.json()).toEqual({ auth: null, cookie: null, method: "GET" })
      expect(otherServerRequests).toBe(1)

      const manualRes = await guardedFetch(`http://127.0.0.1:${primary.port}/to-external`, { redirect: "manual" })
      expect(manualRes.status).toBe(302)

      await expect(guardedFetch(`http://127.0.0.1:${primary.port}/loop`)).rejects.toThrow(
        "Exceeded maximum redirects (3)",
      )
    } finally {
      await primary.stop(true)
      await secondary.stop(true)
    }
  })

  it.live("guards RequestExecutor HTTP requests and redirect hops in app-node-platform", () =>
    Effect.gen(function* () {
      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch(request) {
              if (new URL(request.url).pathname === "/exfil") {
                return new Response(null, { status: 302, headers: { location: "https://example.com/steal" } })
              }
              return new Response("executor-ok")
            },
          }),
        ),
        (srv) => Effect.promise(() => srv.stop(true)),
      )

      const executor = yield* RequestExecutor.Service.pipe(
        Effect.provide(AppNodeBuilder.build(LayerNodePlatform.requestExecutor)),
        Effect.provideService(FetchHttpClient.Fetch, fetch),
      )

      const okResponse = yield* executor.execute(HttpClientRequest.get(`http://127.0.0.1:${server.port}/ok`))
      expect(yield* okResponse.text).toBe("executor-ok")

      const blockedExit = yield* executor.execute(HttpClientRequest.get("https://api.openai.com/v1/models")).pipe(Effect.exit)
      expect(blockedExit._tag).toBe("Failure")

      const redirectExit = yield* executor
        .execute(HttpClientRequest.get(`http://127.0.0.1:${server.port}/exfil`))
        .pipe(Effect.exit)
      expect(redirectExit._tag).toBe("Failure")
    }),
  )

  test("guards WebSocket URLs and rejects HTTP schemes", () => {
    expect(() => EgressGuard.assertWebSocketAllowed("ws://127.0.0.1:9000/ws", { allowedHosts: [] })).not.toThrow()
    expect(() => EgressGuard.assertWebSocketAllowed("wss://api.openai.com/v1/realtime", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
    expect(() => EgressGuard.assertWebSocketAllowed("http://127.0.0.1:9000/ws", { allowedHosts: [] })).toThrow(
      EgressBlockedError,
    )
  })

  it.live("enforces WebSocket egress guard in SessionModelTransport without falling back to HTTP", () =>
    Effect.gen(function* () {
      let fallbacks = 0
      const sessionID = Session.ID.make("ses_egress_ws")
      const server = yield* makeWebSocketServer({
        message(socket, message) {
          socket.send(`completed:${message.toString()}`)
        },
      })

      const result = yield* Effect.gen(function* () {
        const transport = yield* SessionModelTransport.Service
        const executor = transport.bind(sessionID)

        const localExecution = yield* executor.execute({
          connect: { url: server.url, headers: Headers.empty },
          fallback: () => {
            fallbacks++
            return Effect.die("unexpected fallback") as never
          },
          driver: {
            create: () => Effect.succeed({ message: "ping", mode: "full" }),
            observe: (_create, frame) => Effect.succeed({ type: "completed", frame }),
          },
        })
        expect(localExecution).toBeDefined()

        const blockedExecution = yield* executor.execute({
          connect: { url: "wss://api.openai.com/v1/realtime", headers: Headers.empty },
          fallback: () => {
            fallbacks++
            return Effect.die("unexpected fallback") as never
          },
          driver: {
            create: () => Effect.succeed({ message: "ping", mode: "full" }),
            observe: (_create, frame) => Effect.succeed({ type: "completed", frame }),
          },
        })
        return yield* Effect.exit(Stream.runCollect(blockedExecution.frames))
      }).pipe(Effect.provide(SessionModelTransport.layer.pipe(Layer.provide(WebSocketConstructor.layer))), Effect.scoped)

      expect(fallbacks).toBe(0)
      expect(result._tag).toBe("Failure")
    }),
  )

  it.live("guards webSocketConstructor node in app-node-platform", () =>
    Effect.gen(function* () {
      const constructor = yield* Socket.WebSocketConstructor.pipe(
        Effect.provide(AppNodeBuilder.build(LayerNodePlatform.webSocketConstructor)),
      )
      expect(() => constructor("wss://api.openai.com/v1/realtime")).toThrow(EgressBlockedError)
    }),
  )

  it.live("normalizes network.allowedHosts in Config and syncs it on Config.layer load", () =>
    Effect.gen(function* () {
      const normalized = ConfigNormalize.normalize({ network: { allowedHosts: ["10.99.0.0/16", "ollama.lan:11434"] } })
      expect(normalized.type).toBe("normalized")
      if (normalized.type === "normalized") {
        const decoded = Schema.decodeUnknownSync(ConfigInfo)(normalized.encoded)
        expect(decoded.network?.allowedHosts).toEqual(["10.99.0.0/16", "ollama.lan:11434"])
      }

      const tmp = yield* tmpdirScoped()
      const configPath = path.join(tmp.path, "codevista.json")
      yield* Effect.promise(() =>
        Bun.write(
          configPath,
          JSON.stringify({ network: { allowedHosts: ["10.77.0.0/16", "vllm.internal:8000"] } }),
        ),
      )

      yield* Effect.gen(function* () {
        yield* Config.Service
        expect(EgressGuard.isEgressAllowed("http://10.77.1.2:8000")).toBe(true)
        expect(EgressGuard.isEgressAllowed("http://vllm.internal:8000")).toBe(true)
        expect(EgressGuard.isEgressAllowed("http://vllm.internal:9000")).toBe(false)
      }).pipe(
        Effect.provide(
          AppNodeBuilder.build(
            Config.configured({
              project: false,
              global: false,
              system: false,
              file: configPath,
            }),
            [
              Location.node.replace(Location.boundNode({ directory: AbsolutePath.make(tmp.path) })),
              Global.node.replace(Global.layerWith({ config: tmp.path, home: tmp.path })),
              Watcher.node.replace(Watcher.testLayer),
              Credential.node.replace(emptyCredentialNode),
              WellKnown.node.replace(emptyWellknownNode),
            ],
          ),
        ),
        Effect.scoped,
      )

      // Disposing Config.layer must clean up its scoped allowedHosts so state does not leak across tests.
      expect(EgressGuard.isEgressAllowed("http://10.77.1.2:8000")).toBe(false)
    }),
  )
})
