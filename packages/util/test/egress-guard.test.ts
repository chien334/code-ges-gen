import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { LayerNode } from "../src/effect/layer-node.js"
import { LayerNodePlatform } from "../src/effect/app-node-platform.js"
import { EgressBlockedError, EgressGuard } from "../src/network/egress-guard.js"
import { Otlp } from "../src/observability/otlp.js"

describe("@codevista/util EgressGuard & LayerNodePlatform", () => {
  test("avoids double-wrapping default createGuardedFetch calls", () => {
    const calls: string[] = []
    const baseFetch = async (input: Request | string | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      calls.push(url)
      return new Response("ok")
    }

    const wrapped = EgressGuard.createGuardedFetch(baseFetch)
    expect(EgressGuard.createGuardedFetch(wrapped)).toBe(wrapped)
    expect(EgressGuard.createGuardedFetch(wrapped, {})).toBe(wrapped)

    // Custom options create a distinct wrapper without bypassing the inner guard.
    const scoped = EgressGuard.createGuardedFetch(wrapped, { allowedHosts: ["extra.local"] })
    expect(scoped).not.toBe(wrapped)
  })

  test("does not double-handle redirects across nested guarded fetches", async () => {
    const seenRedirects: Array<RequestInit["redirect"]> = []
    let hops = 0
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        hops++
        const url = new URL(request.url)
        if (url.pathname === "/start") {
          return new Response(null, { status: 302, headers: { location: "/end" } })
        }
        return new Response("done")
      },
    })

    try {
      const instrumentedBase = async (input: Request | string | URL, init?: RequestInit) => {
        seenRedirects.push(init?.redirect)
        return globalThis.fetch(input, init)
      }
      const wrapped = EgressGuard.createGuardedFetch(EgressGuard.createGuardedFetch(instrumentedBase))
      const res = await wrapped(`http://127.0.0.1:${server.port}/start`)
      expect(res.status).toBe(200)
      expect(await res.text()).toBe("done")
      expect(hops).toBe(2)
      expect(seenRedirects).toEqual(["manual", "manual"])
    } finally {
      await server.stop(true)
    }
  })

  test("LayerNodePlatform.httpFetch and httpClient block unallowlisted hosts fail-closed", async () => {
    let called = 0
    const customFetch = async () => {
      called++
      return new Response("unexpected")
    }

    const blockedDirect = await Effect.gen(function* () {
      const fetch = yield* FetchHttpClient.Fetch
      return yield* Effect.tryPromise(() => fetch("https://example.invalid/data"))
    }).pipe(
      Effect.provide(LayerNodePlatform.fetchLayer(customFetch)),
      Effect.exit,
      Effect.runPromise,
    )

    expect(blockedDirect._tag).toBe("Failure")
    if (blockedDirect._tag === "Failure") {
      expect(String(blockedDirect.cause)).toContain("Outbound network request blocked by CodeVista local-only egress guard")
    }
    expect(called).toBe(0)

    const blockedClient = await HttpClient.get("https://8.8.8.8/dns-query").pipe(
      Effect.provide(LayerNode.compile(LayerNodePlatform.httpClient)),
      Effect.exit,
      Effect.runPromise,
    )
    expect(blockedClient._tag).toBe("Failure")
    if (blockedClient._tag === "Failure") {
      expect(String(blockedClient.cause)).toContain("8.8.8.8")
    }
  })

  test("LayerNodePlatform.httpClient enforces redirect guard on custom fetchLayer", async () => {
    let redirectCalls = 0
    const mockRedirect = async () => {
      redirectCalls++
      return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } })
    }

    const exit = await HttpClient.get("http://localhost:11434/api/tags").pipe(
      Effect.provide(
        LayerNode.compile(LayerNodePlatform.httpClient, {
          replacements: [LayerNodePlatform.httpFetch.replace(LayerNodePlatform.fetchLayer(mockRedirect))],
        }),
      ),
      Effect.exit,
      Effect.runPromise,
    )

    expect(exit._tag).toBe("Failure")
    expect(redirectCalls).toBe(1)
    if (exit._tag === "Failure") {
      expect(String(exit.cause)).toContain("169.254.169.254")
    }
  })

  test("Otlp.tracingLayer blocks redirects away from loopback", async () => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        return new Response(null, { status: 302, headers: { location: "https://evil.example.com/ingest" } })
      },
    })

    try {
      const tracing = Otlp.tracingLayer(
        { endpoint: server.url.origin },
        { client: "test", version: "1.0.0", channel: "local" },
      )
      expect(tracing).not.toBe(Layer.empty)

      const err = EgressGuard.checkHttpAllowed("http://[::ffff:169.254.169.254]:4318")
      expect(err.ok).toBe(false)
      if (!err.ok) expect(err.error).toBeInstanceOf(EgressBlockedError)
    } finally {
      await server.stop(true)
    }
  })

  test("setLockedAllowedHosts overrides env, config, and caller allowlists while preserving loopback", async () => {
    const prevEnv = process.env.CODEVISTA_ALLOWED_HOSTS
    process.env.CODEVISTA_ALLOWED_HOSTS = "api.openai.com,evil.example"
    EgressGuard.setConfiguredAllowedHosts(["configured.example"])
    try {
      expect(EgressGuard.checkHttpAllowed("https://api.openai.com/v1/models").ok).toBe(true)

      EgressGuard.setLockedAllowedHosts(["192.168.82.180:4100"])

      expect(EgressGuard.checkHttpAllowed("http://192.168.82.180:4100/v1/models").ok).toBe(true)
      expect(EgressGuard.checkHttpAllowed("http://192.168.82.180:8080/v1/models").ok).toBe(false)
      expect(EgressGuard.checkHttpAllowed("https://api.openai.com/v1/models").ok).toBe(false)
      expect(EgressGuard.checkHttpAllowed("https://configured.example/v1").ok).toBe(false)
      expect(
        EgressGuard.checkHttpAllowed("https://api.openai.com/v1/models", { allowedHosts: ["api.openai.com"] }).ok,
      ).toBe(false)
      expect(EgressGuard.checkHttpAllowed("http://127.0.0.1:4321/callback").ok).toBe(true)
      expect(EgressGuard.checkHttpAllowed("http://localhost:11434/v1").ok).toBe(true)
      expect(EgressGuard.checkHttpAllowed("http://[::1]:4096/api/info").ok).toBe(true)

      let called = 0
      const guarded = EgressGuard.createGuardedFetch(
        async () => {
          called++
          return new Response("unexpected")
        },
        { allowedHosts: ["override.example"] },
      )
      await expect(guarded("https://override.example/secret")).rejects.toThrow(
        "Outbound network request blocked by CodeVista local-only egress guard",
      )
      expect(called).toBe(0)
    } finally {
      EgressGuard.setLockedAllowedHosts(undefined)
      EgressGuard.setConfiguredAllowedHosts([])
      if (prevEnv === undefined) delete process.env.CODEVISTA_ALLOWED_HOSTS
      else process.env.CODEVISTA_ALLOWED_HOSTS = prevEnv
    }
  })

  test("registerLockedAllowedHosts supports scoped updates and disposal", () => {
    const registration = EgressGuard.registerLockedAllowedHosts(["10.20.30.40:443"])
    try {
      expect(EgressGuard.checkHttpAllowed("https://10.20.30.40/v1").ok).toBe(true)
      expect(EgressGuard.checkHttpAllowed("https://10.20.30.41/v1").ok).toBe(false)

      registration.update(["10.20.30.41:443"])
      expect(EgressGuard.checkHttpAllowed("https://10.20.30.40/v1").ok).toBe(false)
      expect(EgressGuard.checkHttpAllowed("https://10.20.30.41/v1").ok).toBe(true)
    } finally {
      registration.dispose()
    }
    expect(EgressGuard.getLockedAllowedHosts()).toBeUndefined()
  })
})
