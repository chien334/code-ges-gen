import { Layer, Tracer } from "effect"
import { FetchHttpClient } from "effect/http"
import { OtlpExporter, OtlpLogger, OtlpSerialization, OtlpTracer } from "effect/observability"
import { runID } from "./shared.js"

export interface Options {
  readonly endpoint?: string
  readonly headers?: string
}

export interface App {
  readonly client: string
  readonly version: string
  readonly channel: string
}

function parseHeaders(value?: string) {
  return value
    ? value.split(",").reduce(
        (acc, entry) => {
          const [key, ...value] = entry.split("=")
          acc[key] = value.join("=")
          return acc
        },
        {} as Record<string, string>,
      )
    : undefined
}

function resourceAttributes() {
  const value = process.env.OTEL_RESOURCE_ATTRIBUTES
  if (!value) return {}
  try {
    return Object.fromEntries(
      value.split(",").map((entry) => {
        const index = entry.indexOf("=")
        if (index < 1) throw new Error("Invalid OTEL_RESOURCE_ATTRIBUTES entry")
        return [decodeURIComponent(entry.slice(0, index)), decodeURIComponent(entry.slice(index + 1))]
      }),
    )
  } catch {
    return {}
  }
}

function normalizeHost(hostname: string): string {
  const unwrapped = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname
  return unwrapped.toLowerCase().replace(/\.$/, "")
}

function parseIPv4(value: string): number | undefined {
  const parts = value.split(".")
  if (parts.length !== 4) return undefined
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : -1))
  if (octets.some((octet) => octet < 0 || octet > 255)) return undefined
  return ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0
}

function matchIPv4Cidr(host: string, cidr: string): boolean {
  const ip = parseIPv4(host)
  if (ip === undefined) return false
  const slash = cidr.indexOf("/")
  if (slash < 1) return false
  const network = parseIPv4(cidr.slice(0, slash))
  const prefixText = cidr.slice(slash + 1)
  if (network === undefined || !/^\d{1,2}$/.test(prefixText)) return false
  const prefix = Number(prefixText)
  if (prefix < 0 || prefix > 32) return false
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return (ip & mask) === (network & mask)
}

function isLoopbackHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost")) return true
  if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true
  return matchIPv4Cidr(host, "127.0.0.0/8")
}

function matchesAllowEntry(host: string, rawEntry: string): boolean {
  const entry = normalizeHost(rawEntry)
  if (!entry) return false
  if (entry.includes("/")) return matchIPv4Cidr(host, entry)
  if (entry.startsWith("*.")) {
    const suffix = entry.slice(1)
    return host.length > suffix.length && host.endsWith(suffix)
  }
  return host === entry
}

export function resolveEndpoint(
  endpoint?: string,
  allowedHosts = process.env.CODEVISTA_ALLOWED_HOSTS,
): string | undefined {
  if (!endpoint) return undefined
  const parsed = URL.parse(endpoint)
  if (!parsed) return undefined
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
  const host = normalizeHost(parsed.hostname)
  if (isLoopbackHost(host)) return endpoint
  const entries = (allowedHosts ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
  if (entries.some((entry) => matchesAllowEntry(host, entry))) return endpoint
  return undefined
}

export function resource(app: App = { client: "codevista", version: "unknown", channel: "local" }): {
  serviceName: string
  serviceVersion: string
  attributes: Record<string, string>
} {
  return {
    serviceName: "opencode",
    serviceVersion: app.version,
    attributes: {
      ...resourceAttributes(),
      "deployment.environment.name": app.channel,
      "opencode.client": app.client,
      "opencode.run": runID(),
      "service.instance.id": runID(),
    },
  }
}

export function loggers(options: Options | undefined, app: App) {
  const endpoint = resolveEndpoint(options?.endpoint)
  if (!endpoint) return []
  return [
    OtlpLogger.make({
      url: `${endpoint}/v1/logs`,
      resource: resource(app),
      headers: parseHeaders(options?.headers),
    }),
  ]
}

export function tracingLayer(options: Options | undefined, app: App) {
  const endpoint = resolveEndpoint(options?.endpoint)
  if (!endpoint) return Layer.empty
  return Layer.effect(
    Tracer.Tracer,
    OtlpTracer.make({
      url: `${endpoint}/v1/traces`,
      resource: resource(app),
      headers: parseHeaders(options?.headers),
    }),
  ).pipe(
    Layer.provide(OtlpSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(OtlpExporter.layerFlusher),
  )
}

export * as Otlp from "./otlp.js"
