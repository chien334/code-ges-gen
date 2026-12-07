export * as Gateway from "./gateway.js"

import crypto from "node:crypto"
import os from "node:os"
import path from "node:path"
import { Document, type Entry } from "@codevista/schema/config"
import { ClientName, ConfigGateway } from "@codevista/schema/config/gateway"
import type { ConfigPolicy } from "@codevista/schema/config/policy"
import { Gateway } from "@codevista/schema/gateway"
import { Integration } from "@codevista/schema/integration"
import { Clock, Duration, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Bus } from "./bus.js"
import { Config } from "./config.js"
import { ConfigIntegration } from "./config/integration.js"
import { Credential } from "./credential.js"

declare const CODEVISTA_MANAGED_GATEWAY: unknown
declare global {
  var __CODEVISTA_MANAGED_GATEWAY__: unknown
}

export const GATEWAY_INTEGRATION_ID = Integration.ID.make("codevista-gateway")
export const GATEWAY_INTEGRATION_NAME = "CodeVista Gateway"
export const GATEWAY_PROVIDER_ID = "codevista-gateway"
export const GATEWAY_CLIENT_ID = "codevista"
export const GATEWAY_OAUTH_BROWSER_METHOD_ID = Integration.MethodID.make("browser")
export const GATEWAY_OAUTH_DEVICE_METHOD_ID = Integration.MethodID.make("device")

export const AuthReason = Gateway.AuthReason
export type AuthReason = Gateway.AuthReason
export const User = Gateway.User
export type User = Gateway.User
export const Status = Gateway.Status
export type Status = Gateway.Status
export const LogoutResult = Gateway.LogoutResult
export type LogoutResult = Gateway.LogoutResult
export const Event = Gateway.Event

export interface PolicyStatement extends ConfigPolicy.Info {
  readonly message: string
}

export interface NormalizedGatewayUrls {
  readonly apiBaseUrl: string
  readonly brokerBaseUrl: string
  readonly allowlistHosts: readonly string[]
}

export interface EffectiveGateway {
  readonly configured: boolean
  readonly managed: boolean
  readonly urlLocked: boolean
  readonly requireAuth: boolean
  readonly lockProviders: boolean
  readonly allowDeviceFlow: boolean
  readonly clientName?: ClientName
  readonly modelRefreshSeconds: number
  readonly url?: string
  readonly apiBaseUrl?: string
  readonly brokerBaseUrl?: string
  readonly allowlistHosts: readonly string[]
}

export interface DiscoveredGatewayModel {
  readonly id: string
  readonly name?: string
  readonly family?: string
  readonly context?: number
  readonly tools?: boolean
  readonly vision?: boolean
}

export class AuthRequiredError extends Schema.TaggedError<AuthRequiredError>()("Gateway.AuthRequiredError", {
  reason: Gateway.AuthReason,
  brokerUrl: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
}) {
  override get message() {
    return formatAuthRequiredMessage(this)
  }
}

export const GatewayAuthRequiredError = AuthRequiredError

export function formatAuthRequiredMessage(input: {
  readonly reason: AuthReason
  readonly brokerUrl?: string
  readonly detail?: string
}): string {
  const action =
    "Run `codevista login` (or `codevista login --device`) to sign in. / Chạy `codevista login` (hoặc `codevista login --device`) để đăng nhập."
  switch (input.reason) {
    case "not_signed_in":
      return `CodeVista Gateway authentication required (not signed in). ${action}`
    case "expired":
      return `CodeVista Gateway session expired and could not be refreshed. ${action}`
    case "revoked":
      return `CodeVista Gateway session was revoked or signed out. ${action}`
    case "unreachable":
      return `CodeVista Gateway auth broker is unreachable${input.brokerUrl ? ` (${input.brokerUrl})` : ""}${input.detail ? `: ${input.detail}` : ""}. Check your network connection and try again.`
  }
}

const managedDocuments = new WeakSet<object>()

export function markManagedDocument<T extends object>(document: T): T {
  managedDocuments.add(document)
  return document
}

const ConfigGatewayFromJsonString = Schema.fromJsonString(ConfigGateway.Info)

export function resolveBuildManagedGateway(): ConfigGateway.Info | undefined {
  const raw =
    typeof globalThis.__CODEVISTA_MANAGED_GATEWAY__ !== "undefined"
      ? globalThis.__CODEVISTA_MANAGED_GATEWAY__
      : typeof CODEVISTA_MANAGED_GATEWAY !== "undefined"
        ? CODEVISTA_MANAGED_GATEWAY
        : undefined
  if (raw === undefined || raw === null || raw === "") return undefined
  if (typeof raw === "string") {
    return Option.getOrUndefined(Schema.decodeUnknownOption(ConfigGatewayFromJsonString)(raw))
  }
  return Option.getOrUndefined(Schema.decodeUnknownOption(ConfigGateway.Info)(raw))
}

function isManagedSystemPath(filepath: string | undefined): boolean {
  if (!filepath) return false
  const resolved = path.resolve(filepath)
  const candidates = [
    "/Library/Application Support/codevista",
    "/Library/Managed Preferences",
    "/etc/codevista",
    path.join(process.env.ProgramData || "C:\\ProgramData", "codevista"),
  ]
  return candidates.some((dir) => resolved === dir || resolved.startsWith(dir + path.sep))
}

function isIntegrationDocument(entry: Document): boolean {
  return entry instanceof ConfigIntegration.Document || entry instanceof ConfigIntegration.WellKnownDocument
}

export function isManagedDocument(entry: Entry): boolean {
  if (entry.type !== "document") return false
  if (isIntegrationDocument(entry)) return false
  return managedDocuments.has(entry) || isManagedSystemPath(entry.path)
}

function parseHttpUrl(raw: string, label: string): URL {
  const trimmed = raw.trim()
  const parsed = URL.parse(trimmed)
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new Error(`Invalid CodeVista Gateway ${label}: ${raw}`)
  }
  if (parsed.username || parsed.password) {
    throw new Error(`CodeVista Gateway ${label} must not embed credentials`)
  }
  return parsed
}

function cleanPath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "")
  return trimmed === "/" ? "" : trimmed
}

function hostWithPort(parsed: URL): string {
  const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80")
  return `${parsed.hostname}:${port}`
}

export function normalizeGatewayUrls(url: string, brokerUrl?: string): NormalizedGatewayUrls {
  const gatewayParsed = parseHttpUrl(url, "url")
  const rawPath = cleanPath(gatewayParsed.pathname)
  const endsWithV1 = rawPath.toLowerCase().endsWith("/v1")
  const apiPath = endsWithV1 ? rawPath : `${rawPath}/v1`
  const apiBaseUrl = `${gatewayParsed.origin}${apiPath}`

  const defaultBrokerPath = endsWithV1 ? rawPath.slice(0, -3) : rawPath
  const defaultBrokerUrl = `${gatewayParsed.origin}${defaultBrokerPath}`

  const brokerParsed = brokerUrl?.trim() ? parseHttpUrl(brokerUrl, "brokerUrl") : parseHttpUrl(defaultBrokerUrl, "url")
  const brokerPath = cleanPath(brokerParsed.pathname)
  const strippedBrokerPath = brokerPath.toLowerCase().endsWith("/v1") ? brokerPath.slice(0, -3) : brokerPath
  const brokerBaseUrl = `${brokerParsed.origin}${strippedBrokerPath}`

  const allowlistHosts = Array.from(new Set([hostWithPort(gatewayParsed), hostWithPort(brokerParsed)]))
  return { apiBaseUrl, brokerBaseUrl, allowlistHosts }
}

function tryNormalizeGatewayUrls(url: string, brokerUrl?: string): NormalizedGatewayUrls | undefined {
  try {
    return normalizeGatewayUrls(url, brokerUrl)
  } catch {
    return undefined
  }
}

function mergeConfigs(items: readonly ConfigGateway.Info[]): Partial<ConfigGateway.Info> {
  let merged: Partial<ConfigGateway.Info> = {}
  for (const item of items) {
    merged = {
      ...merged,
      ...(item.url !== undefined ? { url: item.url } : {}),
      ...(item.brokerUrl !== undefined ? { brokerUrl: item.brokerUrl } : {}),
      ...(item.requireAuth !== undefined ? { requireAuth: item.requireAuth } : {}),
      ...(item.lockProviders !== undefined ? { lockProviders: item.lockProviders } : {}),
      ...(item.allowDeviceFlow !== undefined ? { allowDeviceFlow: item.allowDeviceFlow } : {}),
      ...(item.clientName !== undefined ? { clientName: item.clientName } : {}),
      ...(item.modelRefreshSeconds !== undefined ? { modelRefreshSeconds: item.modelRefreshSeconds } : {}),
    }
  }
  return merged
}

export function resolveEffectiveGateway(entries: readonly Entry[]): EffectiveGateway {
  const build = resolveBuildManagedGateway()
  const managedConfigs: ConfigGateway.Info[] = []
  const unmanagedConfigs: ConfigGateway.Info[] = []

  for (const entry of entries) {
    if (entry.type !== "document" || !entry.info.gateway) continue
    if (isIntegrationDocument(entry)) continue
    if (isManagedDocument(entry)) managedConfigs.push(entry.info.gateway)
    else unmanagedConfigs.push(entry.info.gateway)
  }

  const managedMerged = mergeConfigs(managedConfigs)
  const unmanagedMerged = mergeConfigs(unmanagedConfigs)
  const buildAndManaged = [...managedConfigs, ...(build ? [build] : [])]

  const managed = buildAndManaged.length > 0
  const managedUrl = build?.url ?? managedMerged.url
  const urlLocked = managedUrl !== undefined
  const rawUrl = urlLocked ? managedUrl : unmanagedMerged.url
  const rawBrokerUrl =
    build?.url !== undefined
      ? build.brokerUrl
      : managedMerged.url !== undefined
        ? managedMerged.brokerUrl
        : (managedMerged.brokerUrl ?? unmanagedMerged.brokerUrl)

  // Monotonic lockdown: once a higher-authority layer sets requireAuth=true, lockProviders=true, or
  // allowDeviceFlow=false, lower layers cannot relax or downgrade those controls.
  const managedRequireAuth = buildAndManaged.some((item) => item.requireAuth === true)
    ? true
    : (build?.requireAuth ?? managedMerged.requireAuth)
  const requireAuth =
    managedRequireAuth === true ? true : (unmanagedMerged.requireAuth ?? managedRequireAuth ?? false)

  const managedLockProviders = buildAndManaged.some((item) => item.lockProviders === true)
    ? true
    : (build?.lockProviders ?? managedMerged.lockProviders)
  const lockProviders =
    managedLockProviders === true ? true : (unmanagedMerged.lockProviders ?? managedLockProviders ?? false)

  const managedAllowDeviceFlow = buildAndManaged.some((item) => item.allowDeviceFlow === false)
    ? false
    : (build?.allowDeviceFlow ?? managedMerged.allowDeviceFlow)
  const allowDeviceFlow =
    managedAllowDeviceFlow === false ? false : (unmanagedMerged.allowDeviceFlow ?? managedAllowDeviceFlow ?? true)

  const clientName = build?.clientName ?? managedMerged.clientName ?? unmanagedMerged.clientName
  const modelRefreshSeconds =
    build?.modelRefreshSeconds ?? managedMerged.modelRefreshSeconds ?? unmanagedMerged.modelRefreshSeconds ?? 60

  const normalized = rawUrl?.trim() ? tryNormalizeGatewayUrls(rawUrl, rawBrokerUrl) : undefined
  if (!normalized) {
    return {
      configured: false,
      managed,
      urlLocked,
      requireAuth,
      lockProviders,
      allowDeviceFlow,
      clientName,
      modelRefreshSeconds,
      allowlistHosts: [],
    }
  }

  return {
    configured: true,
    managed,
    urlLocked,
    requireAuth,
    lockProviders,
    allowDeviceFlow,
    clientName,
    modelRefreshSeconds,
    url: rawUrl,
    apiBaseUrl: normalized.apiBaseUrl,
    brokerBaseUrl: normalized.brokerBaseUrl,
    allowlistHosts: normalized.allowlistHosts,
  }
}

export function configuredAllowedHosts(entries: readonly Entry[]): readonly string[] {
  const configured = entries.findLast(
    (entry): entry is Document => entry.type === "document" && entry.info.network?.allowedHosts !== undefined,
  )
  const base = configured?.info.network?.allowedHosts ?? []
  const gateway = resolveEffectiveGateway(entries)
  if (!gateway.configured || gateway.allowlistHosts.length === 0) return base
  return Array.from(new Set([...base, ...gateway.allowlistHosts]))
}

export function lockedAllowedHosts(entries: readonly Entry[]): readonly string[] | undefined {
  const gateway = resolveEffectiveGateway(entries)
  if (!gateway.lockProviders) return undefined
  return [...gateway.allowlistHosts]
}

export function lockdownStatements(): readonly PolicyStatement[] {
  const message = "Blocked by managed CodeVista Gateway lockdown policy"
  return [
    { action: "provider.use", resource: "*", effect: "deny", message },
    { action: "provider.use", resource: GATEWAY_PROVIDER_ID, effect: "allow", message },
    { action: "integration.connect", resource: "*", effect: "deny", message },
    { action: "integration.connect", resource: GATEWAY_INTEGRATION_ID, effect: "allow", message },
    { action: "integration.use", resource: "*", effect: "deny", message },
    { action: "integration.use", resource: `${GATEWAY_INTEGRATION_ID}#*`, effect: "allow", message },
  ]
}

export function resolveClientType(gateway?: Pick<EffectiveGateway, "clientName">): string {
  const envClient = process.env.CODEVISTA_CLIENT_TYPE?.trim()
  if (envClient) return envClient.slice(0, 64)
  return gateway?.clientName ?? "cli"
}

export function resolveDeviceId(): string {
  let username = process.env.USER ?? "user"
  try {
    username = os.userInfo().username || username
  } catch {
    // Fallback when OS user lookup is restricted.
  }
  const fingerprint = `${os.hostname()}:${os.platform()}:${os.arch()}:${username}`
  return `cvdev_${crypto.createHash("sha256").update(fingerprint).digest("hex").slice(0, 32)}`
}

export function isActiveOAuthCredential(value: Credential.Value): value is Credential.OAuth {
  return value.type === "oauth" && value.access.trim().length > 0
}

export function findActiveGatewayCredential(
  credentials: readonly Credential.Info[],
): (Credential.Info & { readonly value: Credential.OAuth }) | undefined {
  for (let i = credentials.length - 1; i >= 0; i--) {
    const item = credentials[i]
    if (item && item.integrationID === GATEWAY_INTEGRATION_ID && isActiveOAuthCredential(item.value)) {
      return { ...item, value: item.value }
    }
  }
  return undefined
}

const TokenUserSchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  email: Schema.String,
  name: Schema.optional(Schema.NullOr(Schema.String)),
  team: Schema.optional(Schema.NullOr(Schema.String)),
  role: Schema.optional(Schema.String),
})

const TokenBundleSchema = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.optional(Schema.String),
  expires_in: Schema.optional(Schema.Number),
  refresh_token: Schema.optional(Schema.String),
  gateway_url: Schema.optional(Schema.String),
  user: Schema.optional(TokenUserSchema),
  models: Schema.optional(Schema.Array(Schema.String)),
})

const OAuthErrorBodySchema = Schema.Struct({
  error: Schema.optional(Schema.String),
  error_description: Schema.optional(Schema.String),
})

const DeviceCodeResponseSchema = Schema.Struct({
  device_code: Schema.String,
  user_code: Schema.String,
  verification_uri: Schema.String,
  verification_uri_complete: Schema.optional(Schema.String),
  expires_in: Schema.Number,
  interval: Schema.optional(Schema.Number),
})

const UserInfoSchema = Schema.Struct({
  user: TokenUserSchema,
  gateway_url: Schema.optional(Schema.String),
  models: Schema.optional(Schema.Array(Schema.String)),
  expires_at: Schema.optional(Schema.String),
  max_budget_usd: Schema.optional(Schema.NullOr(Schema.Number)),
  spend_usd: Schema.optional(Schema.NullOr(Schema.Number)),
})

const OpenAIModelsSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.optional(Schema.String),
      family: Schema.optional(Schema.NullOr(Schema.String)),
      context_length: Schema.optional(Schema.NullOr(Schema.Number)),
      max_input_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
      tools: Schema.optional(Schema.Boolean),
      vision: Schema.optional(Schema.Boolean),
    }),
  ),
})

export class BrokerHttpError extends Schema.TaggedError<BrokerHttpError>()("Gateway.BrokerHttpError", {
  status: Schema.Number,
  code: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {
  override get message() {
    if (this.description) return `${this.code ?? "oauth_error"}: ${this.description}`
    if (this.code) return `Gateway broker returned ${this.code} (${this.status})`
    return `Gateway broker returned HTTP ${this.status}`
  }
}

function decodeJsonBody<A, I>(schema: Schema.Codec<A, I, never, never>, text: string): A | undefined {
  if (!text.trim()) return undefined
  try {
    const raw: unknown = JSON.parse(text)
    return Option.getOrUndefined(Schema.decodeUnknownOption(schema)(raw))
  } catch {
    return undefined
  }
}

const postJson = Effect.fn("Gateway.postJson")(function* <A, I>(
  url: string,
  body: Record<string, unknown>,
  schema: Schema.Codec<A, I, never, never>,
) {
  const http = yield* HttpClient.HttpClient
  const req = HttpClientRequest.post(url).pipe(
    HttpClientRequest.setHeader("Accept", "application/json"),
    HttpClientRequest.bodyJsonUnsafe(body),
  )
  const response = yield* http.execute(req)
  const text = yield* response.text
  if (response.status >= 200 && response.status < 300) {
    const parsed = decodeJsonBody(schema, text)
    if (parsed !== undefined) return parsed
    return yield* Effect.fail(
      new BrokerHttpError({
        status: response.status,
        code: "invalid_response",
        description: `Invalid JSON response from ${url}`,
      }),
    )
  }
  const errBody = decodeJsonBody(OAuthErrorBodySchema, text)
  return yield* Effect.fail(
    new BrokerHttpError({
      status: response.status,
      code: errBody?.error,
      description: errBody?.error_description,
    }),
  )
})

function buildOAuthCredential(input: {
  readonly methodID: string
  readonly bundle: Schema.Schema.Type<typeof TokenBundleSchema>
  readonly apiBaseUrl: string
  readonly brokerBaseUrl: string
  readonly now: number
  readonly previous?: Credential.OAuth
}): Credential.OAuth {
  const prevMeta = input.previous?.metadata ?? {}
  const user = input.bundle.user
  const email = user?.email ?? (typeof prevMeta.email === "string" ? prevMeta.email : undefined)
  const id = user?.id ?? (typeof prevMeta.accountID === "string" ? prevMeta.accountID : email) ?? "gateway"
  const name = user?.name ?? (typeof prevMeta.name === "string" ? prevMeta.name : undefined)
  const team =
    user !== undefined ? (user.team ?? undefined) : typeof prevMeta.team === "string" ? prevMeta.team : undefined
  const role = user?.role ?? (typeof prevMeta.role === "string" ? prevMeta.role : undefined)
  const orgID = team?.trim() || (typeof prevMeta.orgID === "string" && prevMeta.orgID ? prevMeta.orgID : "internal")
  const prevModels = Array.isArray(prevMeta.models)
    ? prevMeta.models.filter((m): m is string => typeof m === "string")
    : []
  const models = input.bundle.models ?? prevModels
  const expiresIn = input.bundle.expires_in
  const expires =
    typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0
      ? input.now + Math.round(expiresIn * 1000)
      : (input.previous?.expires ?? 0)
  const refresh = input.bundle.refresh_token?.trim() || input.previous?.refresh || ""
  const gatewayUrl = input.bundle.gateway_url?.trim() || input.apiBaseUrl

  return Credential.OAuth.make({
    type: "oauth",
    methodID: Integration.MethodID.make(input.methodID),
    refresh,
    access: input.bundle.access_token,
    expires,
    metadata: {
      ...prevMeta,
      accountID: id,
      orgID,
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
      ...(team ? { team } : {}),
      ...(role ? { role } : {}),
      gatewayUrl,
      brokerUrl: input.brokerBaseUrl,
      models,
    },
  })
}

export const exchangeAuthorizationCode = Effect.fn("Gateway.exchangeAuthorizationCode")(function* (input: {
  readonly brokerBaseUrl: string
  readonly apiBaseUrl: string
  readonly code: string
  readonly redirectUri: string
  readonly codeVerifier: string
}) {
  const bundle = yield* postJson(
    `${input.brokerBaseUrl}/oauth/token`,
    {
      grant_type: "authorization_code",
      client_id: GATEWAY_CLIENT_ID,
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier,
    },
    TokenBundleSchema,
  )
  const now = yield* Clock.currentTimeMillis
  return buildOAuthCredential({
    methodID: GATEWAY_OAUTH_BROWSER_METHOD_ID,
    bundle,
    apiBaseUrl: input.apiBaseUrl,
    brokerBaseUrl: input.brokerBaseUrl,
    now,
  })
})

export const requestDeviceCode = Effect.fn("Gateway.requestDeviceCode")(function* (input: {
  readonly brokerBaseUrl: string
  readonly deviceId: string
  readonly clientType: string
}) {
  return yield* postJson(
    `${input.brokerBaseUrl}/oauth/device/code`,
    {
      client_id: GATEWAY_CLIENT_ID,
      device_id: input.deviceId,
      client_type: input.clientType,
    },
    DeviceCodeResponseSchema,
  )
})

export const pollDeviceCode = Effect.fn("Gateway.pollDeviceCode")(function* (input: {
  readonly brokerBaseUrl: string
  readonly apiBaseUrl: string
  readonly deviceCode: string
  readonly intervalSeconds?: number
  readonly expiresInSeconds?: number
}) {
  type PollAttempt =
    | { readonly kind: "complete"; readonly bundle: Schema.Schema.Type<typeof TokenBundleSchema> }
    | { readonly kind: "pending" }
    | { readonly kind: "slow_down" }

  let interval = Math.max(1, Math.min(30, input.intervalSeconds ?? 5))
  const startedAt = yield* Clock.currentTimeMillis
  const deadline = startedAt + Math.max(30, input.expiresInSeconds ?? 600) * 1000

  while (true) {
    const now = yield* Clock.currentTimeMillis
    if (now >= deadline) {
      return yield* Effect.fail(new Error("Device authorization expired"))
    }
    yield* Effect.sleep(Duration.seconds(interval))
    const attempt: PollAttempt = yield* postJson(
      `${input.brokerBaseUrl}/oauth/token`,
      {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        client_id: GATEWAY_CLIENT_ID,
        device_code: input.deviceCode,
      },
      TokenBundleSchema,
    ).pipe(
      Effect.map((bundle): PollAttempt => ({ kind: "complete", bundle })),
      Effect.catch((error): Effect.Effect<PollAttempt, Error | BrokerHttpError | typeof HttpClient.HttpClient extends never ? never : unknown> => {
        if (error instanceof BrokerHttpError) {
          if (error.code === "authorization_pending") return Effect.succeed<PollAttempt>({ kind: "pending" })
          if (error.code === "slow_down") return Effect.succeed<PollAttempt>({ kind: "slow_down" })
          if (error.code === "access_denied") return Effect.fail(new Error("Device authorization denied by user"))
          if (error.code === "expired_token") return Effect.fail(new Error("Device code expired"))
          if (error.code === "invalid_grant") return Effect.fail(new Error("Device code is invalid or already used"))
        }
        return Effect.fail(error)
      }),
    )

    if (attempt.kind === "slow_down") {
      interval = Math.min(30, interval + 5)
      continue
    }
    if (attempt.kind === "pending") continue

    const completedAt = yield* Clock.currentTimeMillis
    return buildOAuthCredential({
      methodID: GATEWAY_OAUTH_DEVICE_METHOD_ID,
      bundle: attempt.bundle,
      apiBaseUrl: input.apiBaseUrl,
      brokerBaseUrl: input.brokerBaseUrl,
      now: completedAt,
    })
  }
})

export const refreshToken = Effect.fn("Gateway.refreshToken")(function* (input: {
  readonly brokerBaseUrl: string
  readonly apiBaseUrl: string
  readonly credential: Credential.OAuth
}) {
  if (!input.credential.refresh.trim()) {
    return yield* Effect.fail(
      new BrokerHttpError({ status: 400, code: "invalid_grant", description: "Missing refresh token" }),
    )
  }
  const bundle = yield* postJson(
    `${input.brokerBaseUrl}/oauth/token`,
    {
      grant_type: "refresh_token",
      client_id: GATEWAY_CLIENT_ID,
      refresh_token: input.credential.refresh,
    },
    TokenBundleSchema,
  )
  const now = yield* Clock.currentTimeMillis
  return buildOAuthCredential({
    methodID: input.credential.methodID,
    bundle,
    apiBaseUrl: input.apiBaseUrl,
    brokerBaseUrl: input.brokerBaseUrl,
    now,
    previous: input.credential,
  })
})

export const revokeToken = Effect.fn("Gateway.revokeToken")(function* (input: {
  readonly brokerBaseUrl: string
  readonly credential: Credential.OAuth
}) {
  const candidates: Array<{ readonly token: string; readonly hint: "refresh_token" | "access_token" }> = []
  if (input.credential.refresh.trim()) {
    candidates.push({ token: input.credential.refresh, hint: "refresh_token" })
  }
  if (input.credential.access.trim()) {
    candidates.push({ token: input.credential.access, hint: "access_token" })
  }
  for (const candidate of candidates) {
    const ok = yield* postJson(
      `${input.brokerBaseUrl}/oauth/revoke`,
      {
        token: candidate.token,
        token_type_hint: candidate.hint,
      },
      Schema.Struct({ revoked: Schema.optional(Schema.Boolean) }),
    ).pipe(
      Effect.as(true),
      Effect.catch(() => Effect.succeed(false)),
    )
    if (ok) return true
  }
  return false
})

export const fetchUserInfo = Effect.fn("Gateway.fetchUserInfo")(function* (input: {
  readonly brokerBaseUrl: string
  readonly accessToken: string
}) {
  const http = yield* HttpClient.HttpClient
  const req = HttpClientRequest.get(`${input.brokerBaseUrl}/oauth/userinfo`).pipe(
    HttpClientRequest.setHeader("Accept", "application/json"),
    HttpClientRequest.setHeader("Authorization", `Bearer ${input.accessToken}`),
  )
  const response = yield* http.execute(req)
  const text = yield* response.text
  if (response.status >= 200 && response.status < 300) {
    const parsed = decodeJsonBody(UserInfoSchema, text)
    if (parsed !== undefined) return parsed
    return yield* Effect.fail(
      new BrokerHttpError({ status: response.status, code: "invalid_response", description: "Invalid userinfo JSON" }),
    )
  }
  const errBody = decodeJsonBody(OAuthErrorBodySchema, text)
  return yield* Effect.fail(
    new BrokerHttpError({ status: response.status, code: errBody?.error, description: errBody?.error_description }),
  )
})

export const fetchModels = Effect.fn("Gateway.fetchModels")(function* (input: {
  readonly apiBaseUrl: string
  readonly brokerBaseUrl?: string
  readonly accessToken: string
  readonly clientType: string
}) {
  const http = yield* HttpClient.HttpClient
  const req = HttpClientRequest.get(`${input.apiBaseUrl}/models`).pipe(
    HttpClientRequest.setHeader("Accept", "application/json"),
    HttpClientRequest.setHeader("Authorization", `Bearer ${input.accessToken}`),
    HttpClientRequest.setHeader("X-CodeVista-Client", input.clientType),
  )
  const response = yield* http.execute(req)
  const text = yield* response.text
  if (response.status === 401) {
    return yield* Effect.fail(new BrokerHttpError({ status: 401, code: "invalid_token" }))
  }
  if (response.status >= 200 && response.status < 300) {
    const parsed = decodeJsonBody(OpenAIModelsSchema, text)
    if (parsed) {
      return parsed.data.map(
        (item): DiscoveredGatewayModel => ({
          id: item.id,
          ...(item.name ? { name: item.name } : {}),
          ...(item.family ? { family: item.family } : {}),
          ...(typeof item.context_length === "number" && item.context_length > 0
            ? { context: item.context_length }
            : typeof item.max_input_tokens === "number" && item.max_input_tokens > 0
              ? { context: item.max_input_tokens }
              : {}),
          ...(typeof item.tools === "boolean" ? { tools: item.tools } : {}),
          ...(typeof item.vision === "boolean" ? { vision: item.vision } : {}),
        }),
      )
    }
  }
  if (input.brokerBaseUrl) {
    const info = yield* fetchUserInfo({ brokerBaseUrl: input.brokerBaseUrl, accessToken: input.accessToken })
    return (info.models ?? []).map((id): DiscoveredGatewayModel => ({ id }))
  }
  return [] as DiscoveredGatewayModel[]
})

export function isInvalidGrantError(error: unknown): boolean {
  if (error instanceof BrokerHttpError) {
    return error.status === 401 || error.code === "invalid_grant" || error.code === "invalid_token"
  }
  if (typeof error === "object" && error !== null) {
    if ("cause" in error) return isInvalidGrantError(error.cause)
    if ("code" in error && (error.code === "invalid_grant" || error.code === "invalid_token")) return true
    if ("status" in error && error.status === 401) return true
  }
  return false
}

function formatCauseMessage(error: unknown): string | undefined {
  if (error instanceof Error) return error.message
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message
  }
  return undefined
}

export function extractCredentialUser(value: Credential.OAuth): Gateway.User | undefined {
  const metadata = value.metadata
  if (!metadata) return undefined
  const email = typeof metadata.email === "string" && metadata.email ? metadata.email : undefined
  if (!email) return undefined
  return {
    ...(typeof metadata.accountID === "string" && metadata.accountID ? { id: metadata.accountID } : {}),
    email,
    ...(typeof metadata.name === "string" && metadata.name ? { name: metadata.name } : {}),
    ...(typeof metadata.team === "string" && metadata.team ? { team: metadata.team } : {}),
    ...(typeof metadata.role === "string" && metadata.role ? { role: metadata.role } : {}),
  }
}

export function extractCredentialModels(value: Credential.OAuth): string[] {
  const models = value.metadata?.models
  if (!Array.isArray(models)) return []
  return models.filter((item): item is string => typeof item === "string" && item.length > 0)
}

export const requireAuthenticated = Effect.fn("Gateway.requireAuthenticated")(function* (options?: {
  readonly force?: boolean
  readonly brokerUrlOverride?: string
}) {
  const config = yield* Config.Service
  const credentials = yield* Credential.Service
  const bus = yield* Bus.Service
  const http = Option.getOrUndefined(yield* Effect.serviceOption(HttpClient.HttpClient))

  const entries = yield* config.entries()
  const effective = resolveEffectiveGateway(entries)
  if (!effective.requireAuth && !options?.force) return undefined

  const brokerUrl = options?.brokerUrlOverride ?? effective.brokerBaseUrl
  const emitRequired = (reason: AuthReason, detail?: string) =>
    Effect.gen(function* () {
      const error = new AuthRequiredError({ reason, brokerUrl, detail })
      yield* bus.publish(
        Event.AuthRequired,
        { reason, message: error.message, ...(brokerUrl ? { brokerUrl } : {}) },
        { global: true },
      )
      return yield* Effect.fail(error)
    })

  if (!effective.configured || !effective.apiBaseUrl || !effective.brokerBaseUrl) {
    return yield* emitRequired("not_signed_in", "Gateway URL is not configured")
  }

  const stored = yield* credentials.list(GATEWAY_INTEGRATION_ID)
  const active = findActiveGatewayCredential(stored)
  if (!active) {
    return yield* emitRequired("not_signed_in")
  }

  const now = yield* Clock.currentTimeMillis
  if (!Credential.expiring(active.value, now)) {
    return { gateway: effective, credential: active }
  }

  if (!http) {
    if (active.value.expires !== 0 && active.value.expires <= now) {
      return yield* emitRequired("expired")
    }
    return { gateway: effective, credential: active }
  }

  const brokerBaseUrl = effective.brokerBaseUrl
  const apiBaseUrl = effective.apiBaseUrl
  const refreshed = yield* credentials
    .refresh(active.id, {
      stale: Credential.expiring,
      refresh: (current) =>
        refreshToken({
          brokerBaseUrl,
          apiBaseUrl,
          credential: current,
        }).pipe(Effect.provideService(HttpClient.HttpClient, http)),
    })
    .pipe(
      Effect.map((value) => ({ ok: true as const, value })),
      Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
    )

  if (refreshed.ok && refreshed.value) {
    return { gateway: effective, credential: { ...active, value: refreshed.value } }
  }

  if (!refreshed.ok && isInvalidGrantError(refreshed.error)) {
    yield* credentials.remove(active.id)
    yield* bus.publish(Event.StatusChanged, { authenticated: false, reason: "revoked" }, { global: true })
    return yield* emitRequired("revoked", formatCauseMessage(refreshed.error))
  }

  if (!refreshed.ok) {
    const reason: AuthReason = active.value.expires !== 0 && active.value.expires <= now ? "expired" : "unreachable"
    return yield* emitRequired(reason, formatCauseMessage(refreshed.error))
  }

  return yield* emitRequired("expired")
})

export const handleUnauthorized = Effect.fn("Gateway.handleUnauthorized")(function* (options?: {
  readonly allowRefreshRetry?: boolean
}) {
  const config = yield* Config.Service
  const credentials = yield* Credential.Service
  const bus = yield* Bus.Service
  const http = Option.getOrUndefined(yield* Effect.serviceOption(HttpClient.HttpClient))

  const entries = yield* config.entries()
  const effective = resolveEffectiveGateway(entries)
  if (!effective.configured || !effective.apiBaseUrl || !effective.brokerBaseUrl) {
    return { recovered: false as const }
  }

  const active = findActiveGatewayCredential(yield* credentials.list(GATEWAY_INTEGRATION_ID))
  if (active && options?.allowRefreshRetry !== false && http) {
    const brokerBaseUrl = effective.brokerBaseUrl
    const apiBaseUrl = effective.apiBaseUrl
    const refreshed = yield* credentials
      .refresh(active.id, {
        stale: () => true,
        refresh: (current) =>
          refreshToken({
            brokerBaseUrl,
            apiBaseUrl,
            credential: current,
          }).pipe(Effect.provideService(HttpClient.HttpClient, http)),
      })
      .pipe(
        Effect.map((value) => ({ ok: true as const, value })),
        Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
      )
    if (refreshed.ok && refreshed.value) {
      yield* bus.publish(Event.StatusChanged, { authenticated: true }, { global: true })
      return { recovered: true as const }
    }
  }

  if (active) {
    yield* credentials.remove(active.id)
  }
  const error = new AuthRequiredError({ reason: "revoked", brokerUrl: effective.brokerBaseUrl })
  yield* bus.publish(Event.StatusChanged, { authenticated: false, reason: "revoked" }, { global: true })
  yield* bus.publish(
    Event.AuthRequired,
    { reason: "revoked", message: error.message, brokerUrl: effective.brokerBaseUrl },
    { global: true },
  )
  return { recovered: false as const, error }
})

export const status = Effect.fn("Gateway.status")(function* (options?: { readonly verify?: boolean }) {
  const config = yield* Config.Service
  const credentials = yield* Credential.Service
  const bus = yield* Bus.Service
  const http = Option.getOrUndefined(yield* Effect.serviceOption(HttpClient.HttpClient))

  const entries = yield* config.entries()
  const effective = resolveEffectiveGateway(entries)
  const stored = yield* credentials.list(GATEWAY_INTEGRATION_ID)
  const active = findActiveGatewayCredential(stored)

  const baseStatus = {
    configured: effective.configured,
    requireAuth: effective.requireAuth,
    lockProviders: effective.lockProviders,
    allowDeviceFlow: effective.allowDeviceFlow,
    managed: effective.managed,
    ...(effective.apiBaseUrl ? { apiBaseUrl: effective.apiBaseUrl } : {}),
    ...(effective.brokerBaseUrl ? { brokerBaseUrl: effective.brokerBaseUrl } : {}),
  }

  if (!active) {
    return Status.make({
      ...baseStatus,
      authenticated: false,
      models: [],
      ...(effective.configured ? { reason: "not_signed_in" as const } : {}),
    })
  }

  let currentValue = active.value
  const now = yield* Clock.currentTimeMillis
  const expired = currentValue.expires !== 0 && currentValue.expires <= now

  if ((expired || options?.verify) && effective.brokerBaseUrl && effective.apiBaseUrl && http) {
    const brokerBaseUrl = effective.brokerBaseUrl
    const apiBaseUrl = effective.apiBaseUrl
    if (options?.verify && !expired) {
      const userinfo = yield* fetchUserInfo({
        brokerBaseUrl,
        accessToken: currentValue.access,
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.map((info) => ({ ok: true as const, info })),
        Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
      )
      if (userinfo.ok) {
        return Status.make({
          ...baseStatus,
          authenticated: true,
          credentialID: active.id,
          user: {
            ...(userinfo.info.user.id ? { id: userinfo.info.user.id } : {}),
            email: userinfo.info.user.email,
            ...(userinfo.info.user.name ? { name: userinfo.info.user.name } : {}),
            ...(userinfo.info.user.team ? { team: userinfo.info.user.team } : {}),
            ...(userinfo.info.user.role ? { role: userinfo.info.user.role } : {}),
          },
          models: userinfo.info.models ?? extractCredentialModels(currentValue),
          ...(currentValue.expires !== 0 ? { expiresAt: currentValue.expires } : {}),
          ...(userinfo.info.max_budget_usd !== undefined ? { maxBudgetUsd: userinfo.info.max_budget_usd } : {}),
          ...(userinfo.info.spend_usd !== undefined ? { spendUsd: userinfo.info.spend_usd } : {}),
        })
      }
      if (!isInvalidGrantError(userinfo.error)) {
        const user = extractCredentialUser(currentValue)
        return Status.make({
          ...baseStatus,
          authenticated: false,
          reason: "unreachable",
          credentialID: active.id,
          ...(user ? { user } : {}),
          models: extractCredentialModels(currentValue),
          ...(currentValue.expires !== 0 ? { expiresAt: currentValue.expires } : {}),
        })
      }
    }

    const refreshed = yield* credentials
      .refresh(active.id, {
        stale: options?.verify ? () => true : Credential.expiring,
        refresh: (cur) =>
          refreshToken({
            brokerBaseUrl,
            apiBaseUrl,
            credential: cur,
          }).pipe(Effect.provideService(HttpClient.HttpClient, http)),
      })
      .pipe(
        Effect.map((value) => ({ ok: true as const, value })),
        Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
      )

    if (refreshed.ok && refreshed.value) {
      currentValue = refreshed.value
    } else if (!refreshed.ok && isInvalidGrantError(refreshed.error)) {
      yield* credentials.remove(active.id)
      yield* bus.publish(Event.StatusChanged, { authenticated: false, reason: "revoked" }, { global: true })
      return Status.make({
        ...baseStatus,
        authenticated: false,
        reason: "revoked",
        models: [],
      })
    } else if (expired) {
      const user = extractCredentialUser(currentValue)
      return Status.make({
        ...baseStatus,
        authenticated: false,
        reason: "expired",
        credentialID: active.id,
        ...(user ? { user } : {}),
        models: extractCredentialModels(currentValue),
        ...(currentValue.expires !== 0 ? { expiresAt: currentValue.expires } : {}),
      })
    }
  } else if (expired) {
    const user = extractCredentialUser(currentValue)
    return Status.make({
      ...baseStatus,
      authenticated: false,
      reason: "expired",
      credentialID: active.id,
      ...(user ? { user } : {}),
      models: extractCredentialModels(currentValue),
      ...(currentValue.expires !== 0 ? { expiresAt: currentValue.expires } : {}),
    })
  }

  const user = extractCredentialUser(currentValue)
  return Status.make({
    ...baseStatus,
    authenticated: true,
    credentialID: active.id,
    ...(user ? { user } : {}),
    models: extractCredentialModels(currentValue),
    ...(currentValue.expires !== 0 ? { expiresAt: currentValue.expires } : {}),
  })
})

export const logout = Effect.fn("Gateway.logout")(function* () {
  const config = yield* Config.Service
  const credentials = yield* Credential.Service
  const bus = yield* Bus.Service
  const http = Option.getOrUndefined(yield* Effect.serviceOption(HttpClient.HttpClient))

  const entries = yield* config.entries()
  const effective = resolveEffectiveGateway(entries)
  const stored = yield* credentials.list(GATEWAY_INTEGRATION_ID)

  let revoked = false
  for (const item of stored) {
    if (item.value.type === "oauth" && http) {
      const brokerUrl =
        effective.brokerBaseUrl ??
        (typeof item.value.metadata?.brokerUrl === "string" ? item.value.metadata.brokerUrl : undefined)
      if (brokerUrl) {
        const ok = yield* revokeToken({ brokerBaseUrl: brokerUrl, credential: item.value }).pipe(
          Effect.provideService(HttpClient.HttpClient, http),
        )
        if (ok) revoked = true
      }
    }
    yield* credentials.remove(item.id)
  }

  yield* bus.publish(Event.StatusChanged, { authenticated: false, reason: "not_signed_in" }, { global: true })
  return LogoutResult.make({
    revoked,
    removed: stored.length,
  })
})
