import { afterEach, describe, expect, test } from "bun:test"
import { Effect, Layer, Tracer } from "effect"
import { Otlp } from "../src/observability/otlp.js"

const originalAllowedHosts = process.env.CODEVISTA_ALLOWED_HOSTS

afterEach(() => {
  if (originalAllowedHosts === undefined) {
    delete process.env.CODEVISTA_ALLOWED_HOSTS
    return
  }
  process.env.CODEVISTA_ALLOWED_HOSTS = originalAllowedHosts
})

describe("Otlp.resource", () => {
  test("defaults client to codevista", () => {
    expect(Otlp.resource().attributes["opencode.client"]).toBe("codevista")
  })
})

describe("Otlp.resolveEndpoint", () => {
  test("allows loopback endpoints by default", () => {
    delete process.env.CODEVISTA_ALLOWED_HOSTS
    expect(Otlp.resolveEndpoint("http://localhost:4318")).toBe("http://localhost:4318")
    expect(Otlp.resolveEndpoint("http://127.0.0.1:4318")).toBe("http://127.0.0.1:4318")
    expect(Otlp.resolveEndpoint("http://[::1]:4318")).toBe("http://[::1]:4318")
    expect(Otlp.resolveEndpoint("http://otel.localhost:4318")).toBe("http://otel.localhost:4318")
  })

  test("blocks external endpoints by default", () => {
    delete process.env.CODEVISTA_ALLOWED_HOSTS
    expect(Otlp.resolveEndpoint("https://otel.example.com")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://10.0.1.20:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("://invalid")).toBeUndefined()
    expect(Otlp.loggers({ endpoint: "https://otel.example.com" }, { client: "codevista", version: "1.0.0", channel: "local" })).toEqual([])
    expect(Otlp.tracingLayer({ endpoint: "https://otel.example.com" }, { client: "codevista", version: "1.0.0", channel: "local" })).toBe(
      Layer.empty,
    )
  })

  test("allows external endpoints listed in CODEVISTA_ALLOWED_HOSTS", () => {
    process.env.CODEVISTA_ALLOWED_HOSTS = "otel.internal.local, *.corp.local, 10.20.0.0/16"
    expect(Otlp.resolveEndpoint("https://otel.internal.local:4318")).toBe("https://otel.internal.local:4318")
    expect(Otlp.resolveEndpoint("https://traces.corp.local")).toBe("https://traces.corp.local")
    expect(Otlp.resolveEndpoint("http://10.20.5.12:4318")).toBe("http://10.20.5.12:4318")
    expect(Otlp.resolveEndpoint("https://corp.local")).toBeUndefined()
    expect(Otlp.resolveEndpoint("https://evil.example.com")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://10.21.0.1:4318")).toBeUndefined()
  })

  test("rejects IPv4-mapped IPv6 and non-canonical bypasses and supports IPv6 CIDRs via EgressGuard", () => {
    delete process.env.CODEVISTA_ALLOWED_HOSTS
    expect(Otlp.resolveEndpoint("http://[::ffff:169.254.169.254]:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://[::ffff:a9fe:a9fe]:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://[::ffff:8.8.8.8]:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://[0:0:0:0:0:ffff:8.8.8.8]:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://2852039166:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://0.0.0.0:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://[::]:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://[::ffff:127.0.0.1]:4318")).toBe("http://[::ffff:127.0.0.1]:4318")
    expect(Otlp.resolveEndpoint("http://2130706433:4318")).toBe("http://2130706433:4318")

    process.env.CODEVISTA_ALLOWED_HOSTS = "fd00:abcd::/32"
    expect(Otlp.resolveEndpoint("https://[fd00:abcd::42]:4318")).toBe("https://[fd00:abcd::42]:4318")
    expect(Otlp.resolveEndpoint("https://[fd00:9999::42]:4318")).toBeUndefined()
    expect(Otlp.resolveEndpoint("http://[::ffff:169.254.169.254]:4318", "0.0.0.0/0, *")).toBeUndefined()
  })
})

test("exports a span through the configured OTLP trace endpoint", async () => {
  const requests: unknown[] = []
  const headers: string[] = []
  const paths: string[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      paths.push(new URL(request.url).pathname)
      headers.push(request.headers.get("x-otel-test") ?? "")
      requests.push(await request.json())
      return Response.json({})
    },
  })

  try {
    const tracing = Otlp.tracingLayer(
      { endpoint: server.url.origin, headers: "x-otel-test=present" },
      { client: "test", version: "1.0.0", channel: "local" },
    )
    const tracer = await Effect.service(Tracer.Tracer).pipe(
      Effect.withSpan("otlp-smoke"),
      Effect.provide(tracing),
      Effect.scoped,
      Effect.runPromise,
    )
    expect(tracer.context).toBeUndefined()

    expect(requests).toHaveLength(1)
    expect(paths).toEqual(["/v1/traces"])
    expect(headers).toEqual(["present"])
    expect(requests[0]).toMatchObject({
      resourceSpans: [
        {
          resource: {
            attributes: expect.arrayContaining([{ key: "service.name", value: { stringValue: "opencode" } }]),
          },
          scopeSpans: [{ spans: [expect.objectContaining({ name: "otlp-smoke" })] }],
        },
      ],
    })
  } finally {
    server.stop(true)
  }
})
