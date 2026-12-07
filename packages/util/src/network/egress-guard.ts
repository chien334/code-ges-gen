export * as EgressGuard from "./egress-guard.js"

import type { Socket } from "effect/socket"

const HTTP_PROTOCOLS = new Set(["http:", "https:"])
const WS_PROTOCOLS = new Set(["ws:", "wss:"])
const ALL_NETWORK_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const SENSITIVE_CROSS_ORIGIN_HEADERS = ["authorization", "cookie", "proxy-authorization"] as const
const DEFAULT_MAX_REDIRECTS = 5
const GUARDED_FETCH_MARKER = Symbol.for("@codevista/egress-guard/guarded-fetch")

const IPV4_PART = /^(?:0|[1-9]\d{0,2})$/
const IPV6_HEXTET = /^[0-9a-fA-F]{1,4}$/
const IPV6_ZONE_ID = /^[a-zA-Z0-9._-]+$/
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?$/
const DIGITS_ONLY = /^\d+$/

interface GuardedFetchMeta {
  readonly defaultPolicy: boolean
}

export class EgressBlockedError extends Error {
  readonly _tag = "EgressBlockedError"
  readonly url: string
  readonly host: string
  readonly reason: string

  constructor(input: { readonly url: string; readonly host: string; readonly reason: string }) {
    super(
      `Outbound network request blocked by CodeVista local-only egress guard: ${input.host} (${input.reason}). Configure network.allowedHosts in codevista.json or set CODEVISTA_ALLOWED_HOSTS to allow specific internal hosts.`,
    )
    this.name = "EgressBlockedError"
    this.url = input.url
    this.host = input.host
    this.reason = input.reason
  }
}

export type AllowlistRule =
  | { readonly kind: "ipv4"; readonly address: number; readonly port?: number }
  | { readonly kind: "ipv4-cidr"; readonly network: number; readonly mask: number; readonly port?: number }
  | { readonly kind: "ipv6"; readonly address: bigint; readonly port?: number }
  | { readonly kind: "ipv6-cidr"; readonly network: bigint; readonly mask: bigint; readonly port?: number }
  | { readonly kind: "hostname"; readonly host: string; readonly port?: number }
  | { readonly kind: "wildcard"; readonly suffix: string; readonly port?: number }

export interface EgressCheckOptions {
  readonly allowedHosts?: readonly string[]
  readonly protocols?: ReadonlySet<string>
}

export interface GuardedFetchOptions extends EgressCheckOptions {
  readonly maxRedirects?: number
}

export type FetchLike = (input: Request | string | URL, init?: RequestInit) => Promise<Response>

type TaggedFetchLike = FetchLike & {
  readonly [GUARDED_FETCH_MARKER]?: GuardedFetchMeta
}

let configuredAllowedHosts: readonly string[] = []
const scopedAllowedHosts = new Map<symbol, readonly string[]>()
let lockedAllowedHosts: readonly string[] | undefined = undefined
const scopedLockedAllowedHosts = new Map<symbol, readonly string[]>()

export function setConfiguredAllowedHosts(hosts: readonly string[]): void {
  configuredAllowedHosts = [...hosts]
}

export function getConfiguredAllowedHosts(): readonly string[] {
  return [...configuredAllowedHosts, ...Array.from(scopedAllowedHosts.values()).flat()]
}

export function registerConfiguredAllowedHosts(initial: readonly string[] = []) {
  const token = Symbol("egress-guard-config")
  scopedAllowedHosts.set(token, [...initial])
  return {
    update: (hosts: readonly string[]) => {
      if (!scopedAllowedHosts.has(token)) return
      scopedAllowedHosts.set(token, [...hosts])
    },
    dispose: () => {
      scopedAllowedHosts.delete(token)
    },
  }
}

export function setLockedAllowedHosts(hosts: readonly string[] | undefined): void {
  lockedAllowedHosts = hosts === undefined ? undefined : [...hosts]
}

export function getLockedAllowedHosts(): readonly string[] | undefined {
  if (lockedAllowedHosts === undefined && scopedLockedAllowedHosts.size === 0) return undefined
  return [...(lockedAllowedHosts ?? []), ...Array.from(scopedLockedAllowedHosts.values()).flat()]
}

export function registerLockedAllowedHosts(initial?: readonly string[]) {
  const token = Symbol("egress-guard-locked")
  let disposed = false
  if (initial !== undefined) scopedLockedAllowedHosts.set(token, [...initial])
  return {
    update: (hosts: readonly string[] | undefined) => {
      if (disposed) return
      if (hosts === undefined) {
        scopedLockedAllowedHosts.delete(token)
        return
      }
      scopedLockedAllowedHosts.set(token, [...hosts])
    },
    dispose: () => {
      disposed = true
      scopedLockedAllowedHosts.delete(token)
    },
  }
}

export function parseEnvAllowedHosts(raw = readAllowedHostsEnv()): readonly string[] {
  if (!raw) return []
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
}

export function parseAllowlistEntry(raw: string): AllowlistRule | undefined {
  const trimmed = raw.trim()
  if (!trimmed || /[\s?#@\\]/.test(trimmed) || trimmed.includes("://")) return undefined

  if (trimmed.startsWith("[")) return parseBracketedAllowlistEntry(trimmed)
  if (trimmed.includes("/")) return parseCidrAllowlistEntry(trimmed)

  const firstColon = trimmed.indexOf(":")
  const lastColon = trimmed.lastIndexOf(":")
  if (firstColon !== -1 && firstColon !== lastColon) {
    const ipv6 = parseIPv6(trimmed)
    if (ipv6 === undefined) return undefined
    const mapped = unwrapIPv4Mapped(ipv6)
    return mapped !== undefined ? { kind: "ipv4", address: mapped } : { kind: "ipv6", address: ipv6 }
  }

  const hostPort = splitHostPort(trimmed, firstColon)
  if (!hostPort) return undefined
  return parseHostRule(hostPort.host, hostPort.port)
}

export function isValidAllowedHost(raw: string): boolean {
  return parseAllowlistEntry(raw) !== undefined
}

export function parseAllowlist(entries: readonly string[]): readonly AllowlistRule[] {
  return entries.map(parseAllowlistEntry).filter((rule): rule is AllowlistRule => rule !== undefined)
}

export type EgressDecision =
  | { readonly ok: true; readonly url: URL }
  | { readonly ok: false; readonly error: EgressBlockedError }

export function checkEgress(input: string | URL, options?: EgressCheckOptions): EgressDecision {
  const raw = typeof input === "string" ? input : input.href
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, error: new EgressBlockedError({ url: raw, host: "<empty>", reason: "empty or malformed URL" }) }
  }

  const parsed = URL.parse(trimmed)
  if (!parsed) {
    return {
      ok: false,
      error: new EgressBlockedError({ url: raw, host: trimmed, reason: "malformed or relative URL" }),
    }
  }

  const protocols = options?.protocols ?? ALL_NETWORK_PROTOCOLS
  if (!protocols.has(parsed.protocol)) {
    return {
      ok: false,
      error: new EgressBlockedError({
        url: parsed.href,
        host: parsed.hostname || parsed.protocol,
        reason: `disallowed scheme ${parsed.protocol}`,
      }),
    }
  }

  const port = effectivePort(parsed)
  if (port === undefined) {
    return {
      ok: false,
      error: new EgressBlockedError({
        url: parsed.href,
        host: parsed.hostname || parsed.href,
        reason: "invalid port",
      }),
    }
  }

  const rules = resolveRules(options)
  const target = classifyTargetHost(parsed.hostname)
  if (!target) {
    return {
      ok: false,
      error: new EgressBlockedError({
        url: parsed.href,
        host: parsed.hostname || parsed.href,
        reason: "malformed host",
      }),
    }
  }

  const denial = checkTarget(target, port, rules)
  if (denial) {
    return {
      ok: false,
      error: new EgressBlockedError({
        url: parsed.href,
        host: parsed.hostname || target.display,
        reason: denial,
      }),
    }
  }

  return { ok: true, url: parsed }
}

export function assertEgressAllowed(input: string | URL, options?: EgressCheckOptions): URL {
  const decision = checkEgress(input, options)
  if (!decision.ok) throw decision.error
  return decision.url
}

export function isEgressAllowed(input: string | URL, options?: EgressCheckOptions): boolean {
  return checkEgress(input, options).ok
}

export function checkHttpAllowed(input: string | URL, options?: EgressCheckOptions): EgressDecision {
  return checkEgress(input, { ...options, protocols: HTTP_PROTOCOLS })
}

export function checkWebSocketAllowed(input: string | URL, options?: EgressCheckOptions): EgressDecision {
  return checkEgress(input, { ...options, protocols: WS_PROTOCOLS })
}

export function assertHttpAllowed(input: string | URL, options?: EgressCheckOptions): URL {
  return assertEgressAllowed(input, { ...options, protocols: HTTP_PROTOCOLS })
}

export function assertWebSocketAllowed(input: string | URL, options?: EgressCheckOptions): URL {
  return assertEgressAllowed(input, { ...options, protocols: WS_PROTOCOLS })
}

export function createGuardedFetch(baseFetch: FetchLike = globalThis.fetch, options?: GuardedFetchOptions): FetchLike {
  const defaultPolicy = isDefaultPolicy(options)
  const existing = (baseFetch as TaggedFetchLike)[GUARDED_FETCH_MARKER]
  // Avoid double-wrapping redirect loops when util's httpFetch and core's withEgressGuard both apply default policy.
  if (defaultPolicy && existing?.defaultPolicy) return baseFetch

  const maxRedirects = options?.maxRedirects ?? DEFAULT_MAX_REDIRECTS

  const guarded = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const initialUrl = extractFetchUrl(input)
    const initialParsed = assertHttpAllowed(initialUrl, options)
    const callerRedirect = init?.redirect ?? (input instanceof Request ? input.redirect : undefined) ?? "follow"
    if (callerRedirect === "manual" || callerRedirect === "error") {
      return baseFetch(input, init)
    }

    const initialMethod = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
    const initialHeaders = mergeRequestHeaders(input instanceof Request ? input.headers : undefined, init?.headers)
    const initialBody = init?.body !== undefined ? init.body : input instanceof Request ? input.body : undefined
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)

    const followHop = async (
      target: Request | string | URL,
      hopInit: RequestInit | undefined,
      url: URL,
      method: string,
      headers: Headers,
      body: RequestInit["body"],
      redirects: number,
    ): Promise<Response> => {
      const response = await baseFetch(target, { ...hopInit, redirect: "manual" })
      if (!REDIRECT_STATUSES.has(response.status)) return response

      const location = response.headers.get("location")
      if (!location) return response

      void response.body?.cancel().catch(() => {})
      if (redirects >= maxRedirects) {
        throw new Error(`Exceeded maximum redirects (${maxRedirects})`)
      }

      const nextParsed = URL.parse(location, url.href)
      if (!nextParsed) {
        throw new EgressBlockedError({
          url: location,
          host: location,
          reason: "invalid redirect Location URL",
        })
      }

      assertHttpAllowed(nextParsed.href, options)

      const nextHeaders = new Headers(headers)
      if (nextParsed.origin !== url.origin) {
        for (const header of SENSITIVE_CROSS_ORIGIN_HEADERS) {
          nextHeaders.delete(header)
        }
      }

      const downgradeToGet =
        response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")
      const nextMethod = downgradeToGet ? "GET" : method
      const nextBody = downgradeToGet ? undefined : body
      if (downgradeToGet) {
        nextHeaders.delete("content-length")
        nextHeaders.delete("content-type")
      }

      return followHop(
        nextParsed.href,
        {
          ...init,
          method: nextMethod,
          headers: nextHeaders,
          body: nextBody,
          ...(signal ? { signal } : {}),
        },
        nextParsed,
        nextMethod,
        nextHeaders,
        nextBody,
        redirects + 1,
      )
    }

    return followHop(input, init, initialParsed, initialMethod, initialHeaders, initialBody, 0)
  }

  return Object.assign(guarded, {
    [GUARDED_FETCH_MARKER]: { defaultPolicy } satisfies GuardedFetchMeta,
    preconnect: (url: string | URL, preconnectOptions?: unknown) => {
      assertHttpAllowed(url, options)
      const fn = (baseFetch as { preconnect?: (url: string | URL, options?: unknown) => void }).preconnect
      if (typeof fn === "function") fn(url, preconnectOptions)
    },
  })
}

export function createGuardedWebSocket(
  url: string | URL,
  protocols?: string | string[],
  options?: EgressCheckOptions,
): globalThis.WebSocket {
  const parsed = assertWebSocketAllowed(url, options)
  return protocols !== undefined ? new globalThis.WebSocket(parsed.href, protocols) : new globalThis.WebSocket(parsed.href)
}

export function createGuardedWebSocketConstructor(
  base: (url: string, options?: Socket.WebSocketConstructorOptions | undefined) => Socket.WebSocketLike,
  egressOptions?: EgressCheckOptions,
): (url: string, options?: Socket.WebSocketConstructorOptions | undefined) => Socket.WebSocketLike {
  return (url, wsOptions) => {
    assertWebSocketAllowed(url, egressOptions)
    return base(url, wsOptions)
  }
}

type TargetHost =
  | { readonly kind: "ipv4"; readonly address: number; readonly display: string }
  | { readonly kind: "ipv6"; readonly address: bigint; readonly display: string }
  | { readonly kind: "hostname"; readonly host: string; readonly display: string }

function isDefaultPolicy(options?: GuardedFetchOptions): boolean {
  if (!options) return true
  return options.allowedHosts === undefined && options.protocols === undefined && options.maxRedirects === undefined
}

function readAllowedHostsEnv(): string | undefined {
  if (typeof process === "undefined" || !process.env) return undefined
  return process.env.CODEVISTA_ALLOWED_HOSTS
}

function resolveRules(options?: EgressCheckOptions): readonly AllowlistRule[] {
  const locked = getLockedAllowedHosts()
  if (locked !== undefined) return parseAllowlist(locked)
  if (options?.allowedHosts !== undefined) return parseAllowlist(options.allowedHosts)
  return parseAllowlist([...parseEnvAllowedHosts(), ...getConfiguredAllowedHosts()])
}

function extractFetchUrl(input: Request | string | URL): string {
  if (typeof input === "string") return input
  if (input instanceof URL) return input.href
  return input.url
}

function mergeRequestHeaders(base?: RequestInit["headers"], override?: RequestInit["headers"]): Headers {
  const merged = new Headers(base)
  if (!override) return merged
  new Headers(override).forEach((value, key) => {
    merged.set(key, value)
  })
  return merged
}

function defaultPort(protocol: string): number | undefined {
  if (protocol === "http:" || protocol === "ws:") return 80
  if (protocol === "https:" || protocol === "wss:") return 443
  return undefined
}

function effectivePort(parsed: URL): number | undefined {
  if (!parsed.port) return defaultPort(parsed.protocol)
  if (!DIGITS_ONLY.test(parsed.port)) return undefined
  const value = Number(parsed.port)
  return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : undefined
}

function stripSingleTrailingDot(host: string): string | undefined {
  if (!host) return undefined
  const stripped = host.endsWith(".") ? host.slice(0, -1) : host
  if (!stripped || stripped.startsWith(".") || stripped.endsWith(".") || stripped.includes("..")) return undefined
  return stripped
}

function classifyTargetHost(rawHostname: string): TargetHost | undefined {
  if (!rawHostname) return undefined
  if (rawHostname.startsWith("[")) {
    if (!rawHostname.endsWith("]")) return undefined
    const inner = rawHostname.slice(1, -1)
    const ipv6 = parseIPv6(inner)
    if (ipv6 === undefined) return undefined
    const mapped = unwrapIPv4Mapped(ipv6)
    if (mapped !== undefined) return { kind: "ipv4", address: mapped, display: formatIPv4(mapped) }
    return { kind: "ipv6", address: ipv6, display: rawHostname }
  }

  const normalized = stripSingleTrailingDot(rawHostname.toLowerCase())
  if (!normalized) return undefined

  const ipv4 = parseIPv4(normalized)
  if (ipv4 !== undefined) return { kind: "ipv4", address: ipv4, display: normalized }

  const labels = normalized.split(".")
  const tld = labels.at(-1)
  if (!tld || DIGITS_ONLY.test(tld)) return undefined
  if (labels.some((label) => !HOST_LABEL.test(label))) return undefined
  return { kind: "hostname", host: normalized, display: normalized }
}

function checkTarget(target: TargetHost, port: number, rules: readonly AllowlistRule[]): string | undefined {
  if (target.kind === "ipv4") return checkIPv4(target.address, port, rules)
  if (target.kind === "ipv6") return checkIPv6(target.address, port, rules)
  return checkHostname(target.host, port, rules)
}

function checkIPv4(address: number, port: number, rules: readonly AllowlistRule[]): string | undefined {
  if ((address >>> 24) === 127) return undefined
  if ((address >>> 24) === 0) return "unspecified IPv4 address is blocked"
  if ((address >>> 16) === 0xa9fe) return "link-local / cloud metadata IPv4 address is blocked"

  const allowed = rules.some((rule) => {
    if (rule.port !== undefined && rule.port !== port) return false
    if (rule.kind === "ipv4") return rule.address === address
    if (rule.kind === "ipv4-cidr") return ((address & rule.mask) >>> 0) === rule.network
    return false
  })
  return allowed ? undefined : "IPv4 address is not in allowlist"
}

function checkIPv6(address: bigint, port: number, rules: readonly AllowlistRule[]): string | undefined {
  if (address === 1n) return undefined
  if (address === 0n) return "unspecified IPv6 address is blocked"
  if (address >> 118n === 0x3fan) return "link-local IPv6 address is blocked"

  const allowed = rules.some((rule) => {
    if (rule.port !== undefined && rule.port !== port) return false
    if (rule.kind === "ipv6") return rule.address === address
    if (rule.kind === "ipv6-cidr") return (address & rule.mask) === rule.network
    return false
  })
  return allowed ? undefined : "IPv6 address is not in allowlist"
}

function checkHostname(host: string, port: number, rules: readonly AllowlistRule[]): string | undefined {
  if (host === "localhost" || host.endsWith(".localhost")) return undefined

  const allowed = rules.some((rule) => {
    if (rule.port !== undefined && rule.port !== port) return false
    if (rule.kind === "hostname") return rule.host === host
    if (rule.kind === "wildcard") return host.endsWith(`.${rule.suffix}`)
    return false
  })
  return allowed ? undefined : "host is not in allowlist"
}

function parseBracketedAllowlistEntry(trimmed: string): AllowlistRule | undefined {
  const closeIndex = trimmed.indexOf("]")
  if (closeIndex === -1) return undefined
  const inner = trimmed.slice(1, closeIndex)
  const rest = trimmed.slice(closeIndex + 1)
  const port = rest ? parsePortSuffix(rest) : undefined
  if (rest && port === undefined) return undefined

  const ipv6 = parseIPv6(inner)
  if (ipv6 === undefined) return undefined
  const mapped = unwrapIPv4Mapped(ipv6)
  if (mapped !== undefined) return { kind: "ipv4", address: mapped, port }
  return { kind: "ipv6", address: ipv6, port }
}

function parseCidrAllowlistEntry(trimmed: string): AllowlistRule | undefined {
  const parts = trimmed.split("/")
  if (parts.length !== 2) return undefined
  const addressPart = parts[0]
  const prefixPart = parts[1]
  if (!addressPart || !prefixPart || !DIGITS_ONLY.test(prefixPart)) return undefined
  const prefix = Number(prefixPart)

  const ipv4 = parseIPv4(addressPart)
  if (ipv4 !== undefined) {
    if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) return undefined
    const mask = (0xffffffff << (32 - prefix)) >>> 0
    return { kind: "ipv4-cidr", network: (ipv4 & mask) >>> 0, mask }
  }

  const ipv6 = parseIPv6(addressPart)
  if (ipv6 === undefined) return undefined
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 128) return undefined
  if (prefix >= 97 && unwrapIPv4Mapped(ipv6) !== undefined) {
    const v4Prefix = prefix - 96
    const v4Mask = (0xffffffff << (32 - v4Prefix)) >>> 0
    const v4Address = Number(ipv6 & 0xffffffffn)
    return { kind: "ipv4-cidr", network: (v4Address & v4Mask) >>> 0, mask: v4Mask }
  }
  const mask = ((1n << BigInt(prefix)) - 1n) << BigInt(128 - prefix)
  return { kind: "ipv6-cidr", network: ipv6 & mask, mask }
}

function splitHostPort(trimmed: string, colonIndex: number): { readonly host: string; readonly port?: number } | undefined {
  if (colonIndex === -1) return { host: trimmed }
  const host = trimmed.slice(0, colonIndex)
  const port = parsePortSuffix(trimmed.slice(colonIndex))
  if (!host || port === undefined) return undefined
  return { host, port }
}

function parsePortSuffix(suffix: string): number | undefined {
  if (!suffix.startsWith(":")) return undefined
  const raw = suffix.slice(1)
  if (!DIGITS_ONLY.test(raw)) return undefined
  const value = Number(raw)
  return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : undefined
}

function parseHostRule(hostPart: string, port?: number): AllowlistRule | undefined {
  const ipv4 = parseIPv4(hostPart)
  if (ipv4 !== undefined) return { kind: "ipv4", address: ipv4, port }

  if (hostPart.startsWith("*.")) {
    const rawSuffix = hostPart.slice(2).toLowerCase()
    const suffix = stripSingleTrailingDot(rawSuffix)
    if (!suffix || suffix.includes("*")) return undefined
    const labels = suffix.split(".")
    const tld = labels.at(-1)
    if (!tld || DIGITS_ONLY.test(tld)) return undefined
    if (labels.some((label) => !HOST_LABEL.test(label))) return undefined
    return { kind: "wildcard", suffix, port }
  }

  if (hostPart.includes("*")) return undefined
  const host = stripSingleTrailingDot(hostPart.toLowerCase())
  if (!host) return undefined
  const labels = host.split(".")
  const tld = labels.at(-1)
  if (!tld || DIGITS_ONLY.test(tld)) return undefined
  if (labels.some((label) => !HOST_LABEL.test(label))) return undefined
  return { kind: "hostname", host, port }
}

export function parseIPv4(input: string): number | undefined {
  const parts = input.split(".")
  if (parts.length !== 4) return undefined
  const octets: number[] = []
  for (const part of parts) {
    if (!IPV4_PART.test(part)) return undefined
    const num = Number(part)
    if (num < 0 || num > 255) return undefined
    octets.push(num)
  }
  return (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0)
}

function formatIPv4(value: number): string {
  return `${(value >>> 24) & 0xff}.${(value >>> 16) & 0xff}.${(value >>> 8) & 0xff}.${value & 0xff}`
}

export function parseIPv6(input: string): bigint | undefined {
  const zoneIndex = input.indexOf("%")
  const addressPart = zoneIndex === -1 ? input : input.slice(0, zoneIndex)
  if (zoneIndex !== -1) {
    const zone = input.slice(zoneIndex + 1)
    if (!zone || !IPV6_ZONE_ID.test(zone)) return undefined
  }
  if (!addressPart) return undefined

  const doubleColonIndex = addressPart.indexOf("::")
  if (doubleColonIndex !== -1 && addressPart.indexOf("::", doubleColonIndex + 2) !== -1) return undefined

  const leftRaw = doubleColonIndex === -1 ? addressPart : addressPart.slice(0, doubleColonIndex)
  const rightRaw = doubleColonIndex === -1 ? undefined : addressPart.slice(doubleColonIndex + 2)

  const leftGroups = parseIPv6Side(leftRaw, rightRaw === undefined)
  if (!leftGroups) return undefined
  const rightGroups = rightRaw === undefined ? [] : parseIPv6Side(rightRaw, true)
  if (!rightGroups) return undefined

  const total = leftGroups.length + rightGroups.length
  if (rightRaw === undefined && total !== 8) return undefined
  if (rightRaw !== undefined && total >= 8) return undefined

  const missing = 8 - total
  const groups = [...leftGroups, ...Array<number>(missing).fill(0), ...rightGroups]
  return groups.reduce((acc, group) => (acc << 16n) | BigInt(group), 0n)
}

function parseIPv6Side(raw: string, allowEmbeddedIPv4: boolean): number[] | undefined {
  if (raw === "") return []
  const segments = raw.split(":")
  const groups: number[] = []
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]
    if (!segment) return undefined
    if (segment.includes(".")) {
      if (!allowEmbeddedIPv4 || i !== segments.length - 1) return undefined
      const ipv4 = parseIPv4(segment)
      if (ipv4 === undefined) return undefined
      groups.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff)
      continue
    }
    if (!IPV6_HEXTET.test(segment)) return undefined
    groups.push(Number.parseInt(segment, 16))
  }
  return groups
}

function unwrapIPv4Mapped(ipv6: bigint): number | undefined {
  if (ipv6 >> 32n !== 0xffffn) return undefined
  return Number(ipv6 & 0xffffffffn)
}
