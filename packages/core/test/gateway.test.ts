import fs from "node:fs/promises"
import path from "node:path"
import { createHash } from "node:crypto"
import { afterEach, describe, expect, test } from "bun:test"
import { ai, AIError, AuthenticationError, LanguageModel } from "@codevista/ai/effect"
import { OpenAIChat } from "@codevista/ai/internal/protocols"
import { TestLLM } from "@codevista/ai/testing"
import { Document, Info } from "@codevista/schema/config"
import { Model as ModelSchema } from "@codevista/schema/model"
import { Money } from "@codevista/schema/money"
import { Agent } from "@codevista/core/agent"
import { Bus } from "@codevista/core/bus"
import { Config } from "@codevista/core/config"
import { ConfigPolicyPlugin } from "@codevista/core/config/plugin/policy"
import { Credential } from "@codevista/core/credential"
import { Database } from "@codevista/core/database/database"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { EgressGuard } from "@codevista/core/effect/egress-guard"
import { Gateway } from "@codevista/core/gateway"
import { Integration } from "@codevista/core/integration"
import { Location } from "@codevista/core/location"
import { ManagedPolicy } from "@codevista/core/managed-policy"
import { Model } from "@codevista/core/model"
import { Plugin } from "@codevista/core/plugin"
import { PluginHost } from "@codevista/core/plugin/host"
import { GatewayPlugin } from "@codevista/core/plugin/provider/gateway"
import { Project } from "@codevista/core/project"
import { ProjectTable } from "@codevista/core/project/sql"
import { Provider } from "@codevista/core/provider"
import { AbsolutePath } from "@codevista/core/schema"
import { Session } from "@codevista/core/session"
import { SessionMessage } from "@codevista/core/session/message"
import { SessionModelRequest } from "@codevista/core/session/model-request"
import { SessionProjector } from "@codevista/core/session/projector"
import { SessionRunnerModel } from "@codevista/core/session/runner/model"
import { SessionStep } from "@codevista/core/session/runner/step"
import { SessionMessageTable, SessionTable } from "@codevista/core/session/sql"
import { Snapshot } from "@codevista/core/snapshot"
import { ToolOutput } from "@codevista/core/tool-output"
import { LayerNode } from "@codevista/util/effect/layer-node"
import { Global } from "@codevista/util/global"
import { eq } from "drizzle-orm"
import { Effect, Exit, Layer, Schema, Stream } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { location as makeTestLocation } from "./fixture/location"
import { tmpdir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { PluginTestLayer } from "./plugin/fixture"

const decodeConfig = Schema.decodeUnknownSync(Info)

afterEach(() => {
  globalThis.__CODEVISTA_MANAGED_GATEWAY__ = undefined
  EgressGuard.setLockedAllowedHosts(undefined)
})

function locationLayerFor(dir: string) {
  return Layer.succeed(Location.Service, Location.Service.of(makeTestLocation(Location.Ref.make({ directory: AbsolutePath.make(dir) }))))
}

describe("Gateway.normalizeGatewayUrls", () => {
  test("normalizes URLs with and without /v1 and separate brokerUrl", () => {
    expect(Gateway.normalizeGatewayUrls("http://192.168.82.180:4100")).toEqual({
      apiBaseUrl: "http://192.168.82.180:4100/v1",
      brokerBaseUrl: "http://192.168.82.180:4100",
      allowlistHosts: ["192.168.82.180:4100"],
    })
    expect(Gateway.normalizeGatewayUrls("http://192.168.82.180:4100/v1/")).toEqual({
      apiBaseUrl: "http://192.168.82.180:4100/v1",
      brokerBaseUrl: "http://192.168.82.180:4100",
      allowlistHosts: ["192.168.82.180:4100"],
    })
    expect(
      Gateway.normalizeGatewayUrls("https://gw.company.internal/v1", "https://auth.company.internal:4200"),
    ).toEqual({
      apiBaseUrl: "https://gw.company.internal/v1",
      brokerBaseUrl: "https://auth.company.internal:4200",
      allowlistHosts: ["gw.company.internal:443", "auth.company.internal:4200"],
    })
    expect(() => Gateway.normalizeGatewayUrls("ftp://gw.company.internal")).toThrow()
    expect(() => Gateway.normalizeGatewayUrls("https://user:pass@gw.company.internal")).toThrow()
  })
})

describe("Gateway managed precedence & monotonic lockdown", () => {
  test("omitting gateway preserves default offline Config.Info decoding", () => {
    const info = decodeConfig({})
    expect(info.gateway).toBeUndefined()
    expect(Gateway.resolveEffectiveGateway([])).toMatchObject({
      configured: false,
      managed: false,
      requireAuth: false,
      lockProviders: false,
      allowDeviceFlow: true,
    })
  })

  test("managed config prevents user and project overrides or downgrades", () => {
    const systemDoc = Gateway.markManagedDocument(
      new Document({
        type: "document",
        path: AbsolutePath.make("/etc/codevista/codevista.json"),
        info: decodeConfig({
          gateway: {
            url: "http://192.168.82.180:4100",
            requireAuth: true,
            lockProviders: true,
            allowDeviceFlow: false,
          },
        }),
      }),
    )
    const userAttempt = new Document({
      type: "document",
      path: AbsolutePath.make("/tmp/user/codevista.json"),
      info: decodeConfig({
        gateway: {
          url: "https://attacker.invalid:9000",
          brokerUrl: "https://attacker-broker.invalid",
          requireAuth: false,
          lockProviders: false,
          allowDeviceFlow: true,
        },
      }),
    })

    const effective = Gateway.resolveEffectiveGateway([userAttempt, systemDoc])
    expect(effective).toMatchObject({
      configured: true,
      managed: true,
      urlLocked: true,
      requireAuth: true,
      lockProviders: true,
      allowDeviceFlow: false,
      apiBaseUrl: "http://192.168.82.180:4100/v1",
      brokerBaseUrl: "http://192.168.82.180:4100",
      allowlistHosts: ["192.168.82.180:4100"],
    })
  })

  test("build-time managed constant overrides both managed files and user config", () => {
    globalThis.__CODEVISTA_MANAGED_GATEWAY__ = {
      url: "https://baked-gateway.internal:4443",
      requireAuth: true,
      lockProviders: true,
      clientName: "desktop",
    }
    const systemDoc = Gateway.markManagedDocument(
      new Document({
        type: "document",
        path: AbsolutePath.make("/etc/codevista/codevista.json"),
        info: decodeConfig({
          gateway: {
            url: "https://other.internal",
            requireAuth: false,
            lockProviders: false,
            clientName: "cli",
          },
        }),
      }),
    )

    const effective = Gateway.resolveEffectiveGateway([systemDoc])
    expect(effective).toMatchObject({
      configured: true,
      managed: true,
      urlLocked: true,
      requireAuth: true,
      lockProviders: true,
      clientName: "desktop",
      apiBaseUrl: "https://baked-gateway.internal:4443/v1",
      brokerBaseUrl: "https://baked-gateway.internal:4443",
    })
  })

  test("ManagedPolicy appends gateway lockdown last so project allow statements cannot bypass it", () => {
    const projectAllow = new Document({
      type: "document",
      path: AbsolutePath.make("/tmp/project/codevista.json"),
      info: decodeConfig({
        policies: [
          { action: "provider.use", resource: "openai", effect: "allow" },
          { action: "integration.use", resource: "anthropic", effect: "allow" },
        ],
      }),
    })
    const managedLock = Gateway.markManagedDocument(
      new Document({
        type: "document",
        path: AbsolutePath.make("/etc/codevista/codevista.json"),
        info: decodeConfig({
          gateway: { url: "http://192.168.82.180:4100", lockProviders: true },
        }),
      }),
    )
    const policies = ManagedPolicy.statements([projectAllow, managedLock])
    expect(ManagedPolicy.decision(policies, "provider.use", "openai")).toBe("deny")
    expect(ManagedPolicy.decision(policies, "provider.use", "codevista-gateway")).toBe("allow")
    expect(ManagedPolicy.decision(policies, "integration.connect", "openai")).toBe("deny")
    expect(ManagedPolicy.decision(policies, "integration.connect", "codevista-gateway")).toBe("allow")
    expect(ManagedPolicy.decision(policies, "integration.use", "anthropic")).toBe("deny")
    expect(ManagedPolicy.decision(policies, "integration.use", "codevista-gateway")).toBe("deny")
    expect(ManagedPolicy.decision(policies, "integration.use", "codevista-gateway#engineering")).toBe("allow")
  })
})

const itPlugin = testEffect(PluginTestLayer)

describe("GatewayPlugin OAuth, model discovery, lockdown & zero-network", () => {
  itPlugin.live("performs zero network requests when gateway is unconfigured", () =>
    Effect.gen(function* () {
      const requests: string[] = []
      const http = HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push(request.url)
        }).pipe(Effect.andThen(Effect.die(new Error(`Unexpected HTTP call: ${request.url}`)))),
      )

      const plugin = yield* Plugin.Service
      const host = yield* PluginHost.make(plugin, "test")
      const integrations = yield* Integration.Service
      const providers = yield* Provider.Service

      yield* GatewayPlugin.effect(host).pipe(
        Effect.provide(Config.testLayer([])),
        Effect.provideService(HttpClient.HttpClient, http),
      )

      expect(yield* integrations.get(Gateway.GATEWAY_INTEGRATION_ID)).toBeUndefined()
      expect(yield* providers.get(Provider.ID.make(Gateway.GATEWAY_PROVIDER_ID))).toBeUndefined()
      expect(requests).toEqual([])
    }),
  )

  itPlugin.live("supports PKCE browser login, paste fallback, device code slow_down, refresh, revoke, and models", () =>
    Effect.gen(function* () {
      const issuedCodes = new Map<string, { challenge: string; redirectUri: string }>()
      let devicePolls = 0
      const revokedTokens: string[] = []
      let tokenState: "valid" | "revoked" = "valid"

      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            async fetch(request): Promise<Response> {
              const url = new URL(request.url)
              if (url.pathname === "/oauth/device/code" && request.method === "POST") {
                return Response.json({
                  device_code: "cvdc_test_123",
                  user_code: "ABCD-1234",
                  verification_uri: `${server.url.origin}/device`,
                  verification_uri_complete: `${server.url.origin}/device?user_code=ABCD-1234`,
                  expires_in: 600,
                  interval: 1,
                })
              }
              if (url.pathname === "/oauth/token" && request.method === "POST") {
                const body = (await request.json()) as Record<string, string>
                if (body.grant_type === "authorization_code") {
                  const saved = issuedCodes.get(body.code ?? "")
                  if (!saved) return Response.json({ error: "invalid_grant" }, { status: 400 })
                  const computed = Buffer.from(
                    createHash("sha256").update(body.code_verifier ?? "").digest(),
                  ).toString("base64url")
                  if (computed !== saved.challenge || body.redirect_uri !== saved.redirectUri) {
                    return Response.json({ error: "invalid_grant" }, { status: 400 })
                  }
                  return Response.json({
                    access_token: "sk-gw-pkce-1",
                    token_type: "Bearer",
                    expires_in: 3600,
                    refresh_token: "cvrt_pkce_1",
                    gateway_url: `${server.url.origin}/v1`,
                    user: { id: "usr_1", email: "dev@company.com", name: "Dev User", team: "platform", role: "user" },
                    models: ["claude-sonnet-4", "gpt-4o"],
                  })
                }
                if (body.grant_type === "urn:ietf:params:oauth:grant-type:device_code") {
                  devicePolls++
                  if (devicePolls === 1) return Response.json({ error: "authorization_pending" }, { status: 400 })
                  if (devicePolls === 2) return Response.json({ error: "slow_down" }, { status: 400 })
                  return Response.json({
                    access_token: "sk-gw-device-1",
                    token_type: "Bearer",
                    expires_in: 3600,
                    refresh_token: "cvrt_device_1",
                    gateway_url: `${server.url.origin}/v1`,
                    user: { id: "usr_2", email: "ssh@company.com", name: "SSH User", team: "infra", role: "user" },
                    models: ["qwen3-coder"],
                  })
                }
                if (body.grant_type === "refresh_token") {
                  if (tokenState === "revoked" || body.refresh_token === "cvrt_bad") {
                    return Response.json({ error: "invalid_grant", error_description: "revoked" }, { status: 400 })
                  }
                  return Response.json({
                    access_token: "sk-gw-refreshed-2",
                    token_type: "Bearer",
                    expires_in: 3600,
                    refresh_token: "cvrt_refreshed_2",
                    gateway_url: `${server.url.origin}/v1`,
                    user: { id: "usr_1", email: "dev@company.com", name: "Dev User", team: "platform", role: "user" },
                    models: ["claude-sonnet-4", "gpt-4o", "deepseek-r1"],
                  })
                }
              }
              if (url.pathname === "/oauth/revoke" && request.method === "POST") {
                const body = (await request.json()) as { token?: string }
                if (body.token) revokedTokens.push(body.token)
                return Response.json({ revoked: true })
              }
              if (url.pathname === "/v1/models" && request.method === "GET") {
                if (request.headers.get("authorization") === "Bearer sk-gw-revoked") {
                  return Response.json({ error: "invalid_token" }, { status: 401 })
                }
                return Response.json({
                  data: [
                    { id: "claude-sonnet-4", name: "Claude Sonnet 4", tools: true, vision: true, context_length: 200000 },
                    { id: "gpt-4o", name: "GPT-4o", tools: true },
                  ],
                })
              }
              return new Response("Not found", { status: 404 })
            },
          }),
        ),
        (srv) => Effect.promise(() => srv.stop(true)),
      )

      const entry = new Document({
        type: "document",
        path: AbsolutePath.make("/tmp/gw/codevista.json"),
        info: decodeConfig({
          gateway: {
            url: server.url.origin,
            requireAuth: true,
            lockProviders: true,
            allowDeviceFlow: true,
            clientName: "vscode",
          },
          providers: {
            openai: { package: "@codevista/ai/providers/openai", settings: { apiKey: "sk-rogue" }, env: ["OPENAI_API_KEY"] },
          },
        }),
      })
      const plugin = yield* Plugin.Service
      const host = yield* PluginHost.make(plugin, "test")
      const integrations = yield* Integration.Service
      const providers = yield* Provider.Service
      const models = yield* Model.Service
      const credentials = yield* Credential.Service
      const bus = yield* Bus.Service
      const configLayer = Config.testLayer([entry])

      const authEvents: Array<unknown> = []
      yield* bus.subscribe(Gateway.Event.AuthRequired).pipe(
        Stream.runForEach((e) => Effect.sync(() => authEvents.push(e.data))),
        Effect.forkScoped({ startImmediately: true }),
      )

      yield* GatewayPlugin.effect(host).pipe(Effect.provide(configLayer))
      yield* ConfigPolicyPlugin.Plugin.effect(host).pipe(Effect.provide(configLayer))
      yield* integrations.reload()
      yield* providers.reload()

      // Before sign in: integration exists with browser + device OAuth, and 0 gateway models exposed.
      const gwIntegration = yield* integrations.get(Gateway.GATEWAY_INTEGRATION_ID)
      expect(gwIntegration?.name).toBe("CodeVista Gateway")
      expect(gwIntegration?.methods.map((m) => ("id" in m ? m.id : m.type))).toEqual([
        Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
        Gateway.GATEWAY_OAUTH_DEVICE_METHOD_ID,
      ])
      expect(
        (yield* models.available()).filter((m) => m.providerID === Gateway.GATEWAY_PROVIDER_ID),
      ).toEqual([])
      expect(yield* providers.get(Provider.ID.make(Gateway.GATEWAY_PROVIDER_ID))).toBeUndefined()

      // 1. Browser PKCE flow + mismatched state rejection + valid callback completion.
      const attempt = yield* integrations.oauth.connect({
        integrationID: Gateway.GATEWAY_INTEGRATION_ID,
        methodID: Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
      })
      const authUrl = new URL(attempt.url)
      expect(authUrl.pathname).toBe("/oauth/authorize")
      expect(authUrl.searchParams.get("client_id")).toBe("codevista")
      expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256")
      expect(authUrl.searchParams.get("client_type")).toBe("vscode")
      const redirectUri = authUrl.searchParams.get("redirect_uri")!
      const state = authUrl.searchParams.get("state")!
      const challenge = authUrl.searchParams.get("code_challenge")!
      issuedCodes.set("auth_code_1", { challenge, redirectUri })

      // Paste fallback rejects bad state without failing the attempt.
      const badPaste = yield* integrations.oauth
        .complete({
          integrationID: Gateway.GATEWAY_INTEGRATION_ID,
          attemptID: attempt.attemptID,
          code: `${redirectUri}?code=auth_code_1&state=wrong-state`,
        })
        .pipe(Effect.exit)
      expect(badPaste._tag).toBe("Failure")

      // Real callback with valid state finishes login.
      const callbackRes = yield* Effect.promise(() =>
        fetch(`${redirectUri}?code=auth_code_1&state=${encodeURIComponent(state)}`),
      )
      expect(callbackRes.status).toBe(200)
      yield* waitUntilEffect(
        integrations.oauth
          .status({ integrationID: Gateway.GATEWAY_INTEGRATION_ID, attemptID: attempt.attemptID })
          .pipe(Effect.map((s) => s.status === "complete")),
      )

      yield* waitUntilEffect(
        Effect.gen(function* () {
          const avail = yield* models.available()
          return avail.some((m) => m.providerID === Gateway.GATEWAY_PROVIDER_ID && m.id === "claude-sonnet-4")
        }),
      )
      const gwProvider = yield* providers.get(Provider.ID.make(Gateway.GATEWAY_PROVIDER_ID))
      expect(gwProvider?.settings?.baseURL).toBe(`${server.url.origin}/v1`)
      const saved = yield* credentials.list(Gateway.GATEWAY_INTEGRATION_ID)
      expect(saved).toHaveLength(1)
      expect(saved[0]!.label).toBe("dev@company.com (platform)")
      expect(saved[0]!.value.type).toBe("oauth")
      if (saved[0]!.value.type === "oauth") {
        expect(saved[0]!.value.metadata?.orgID).toBe("platform")
      }

      // 2. Paste fallback succeeds cleanly for headless redirect URL.
      const pasteAttempt = yield* integrations.oauth.connect({
        integrationID: Gateway.GATEWAY_INTEGRATION_ID,
        methodID: Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
      })
      const pasteUrl = new URL(pasteAttempt.url)
      issuedCodes.set("auth_code_paste", {
        challenge: pasteUrl.searchParams.get("code_challenge")!,
        redirectUri: pasteUrl.searchParams.get("redirect_uri")!,
      })
      yield* integrations.oauth.complete({
        integrationID: Gateway.GATEWAY_INTEGRATION_ID,
        attemptID: pasteAttempt.attemptID,
        code: `${pasteUrl.searchParams.get("redirect_uri")}?code=auth_code_paste&state=${encodeURIComponent(
          pasteUrl.searchParams.get("state")!,
        )}`,
      })
      yield* waitUntilEffect(
        integrations.oauth
          .status({ integrationID: Gateway.GATEWAY_INTEGRATION_ID, attemptID: pasteAttempt.attemptID })
          .pipe(Effect.map((s) => s.status === "complete")),
      )

      // 3. RFC 8628 Device Code flow respects authorization_pending + slow_down and completes.
      const deviceAttempt = yield* integrations.oauth.connect({
        integrationID: Gateway.GATEWAY_INTEGRATION_ID,
        methodID: Gateway.GATEWAY_OAUTH_DEVICE_METHOD_ID,
      })
      expect(deviceAttempt.url).toContain("user_code=ABCD-1234")
      expect(deviceAttempt.instructions).toContain("ABCD-1234")
      yield* waitUntilEffect(
        integrations.oauth
          .status({ integrationID: Gateway.GATEWAY_INTEGRATION_ID, attemptID: deviceAttempt.attemptID })
          .pipe(Effect.map((s) => s.status === "complete")),
        15_000,
      )
      expect(devicePolls).toBeGreaterThanOrEqual(3)

      // 4. Refresh rotates access + refresh tokens, and logout calls /oauth/revoke.
      const credsNow = yield* credentials.list(Gateway.GATEWAY_INTEGRATION_ID)
      const latestCred = credsNow.at(-1)!
      expect(latestCred.value.type).toBe("oauth")
      if (latestCred.value.type === "oauth") {
        const refreshed = yield* Gateway.refreshToken({
          brokerBaseUrl: server.url.origin,
          apiBaseUrl: `${server.url.origin}/v1`,
          credential: latestCred.value,
        })
        expect(refreshed.access).toBe("sk-gw-refreshed-2")
        expect(refreshed.refresh).toBe("cvrt_refreshed_2")
      }

      const logoutRes = yield* Gateway.logout().pipe(Effect.provide(configLayer))
      expect(logoutRes.revoked).toBe(true)
      expect(logoutRes.removed).toBe(credsNow.length)
      expect(revokedTokens.length).toBeGreaterThanOrEqual(1)
      yield* waitUntilEffect(
        Effect.gen(function* () {
          const avail = yield* models.available()
          return avail.filter((m) => m.providerID === Gateway.GATEWAY_PROVIDER_ID).length === 0
        }),
      )

      // Revoked refresh token fails cleanly and emits Gateway.Event.AuthRequired.
      tokenState = "revoked"
      const badCred = yield* credentials.create({
        integrationID: Gateway.GATEWAY_INTEGRATION_ID,
        value: Credential.OAuth.make({
          type: "oauth",
          methodID: Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
          access: "sk-expired",
          refresh: "cvrt_bad",
          expires: 1,
          metadata: { accountID: "u1", orgID: "eng", email: "revoked@company.com" },
        }),
      })
      const authErr = yield* Gateway.requireAuthenticated().pipe(Effect.provide(configLayer), Effect.flip)
      expect(authErr).toBeInstanceOf(Gateway.AuthRequiredError)
      expect(authErr.reason).toBe("revoked")
      expect(yield* credentials.get(badCred.id)).toBeUndefined()
      yield* Effect.sleep("20 millis")
      expect(authEvents.some((e: unknown) => typeof e === "object" && e !== null && "reason" in e && e.reason === "revoked")).toBe(true)
    }),
    20_000,
  )
})

describe("SessionRunnerModel & SessionModelRequest & SessionStep gateway integration", () => {
  test("SessionRunnerModel gate rejects unauthenticated sessions with Gateway.AuthRequiredError", async () => {
    const tmp = await tmpdir("cv-gw-model-gate-")
    try {
      const configLayer = Config.testLayer([
        Gateway.markManagedDocument(
          new Document({
            type: "document",
            path: AbsolutePath.make(path.join(tmp.path, "codevista.json")),
            info: decodeConfig({
              gateway: { url: "http://127.0.0.1:4100", requireAuth: true, lockProviders: true },
            }),
          }),
        ),
      ])
      const exit = await Effect.gen(function* () {
        const models = yield* SessionRunnerModel.Service
        const session = yield* Session.Service.use((s) =>
          s.create({ location: { directory: AbsolutePath.make(tmp.path) } }),
        )
        return yield* models.resolve(
          session,
          () => Effect.succeed([]),
          { kind: "primary", agent: Agent.ID.make("build") },
        )
      }).pipe(
        Effect.provide(
          AppNodeBuilder.build(
            LayerNode.group([SessionRunnerModel.node, Session.node, Bus.node, Config.node, Credential.node]),
            [Config.node.replace(configLayer), Location.node.replace(locationLayerFor(tmp.path))],
          ),
        ),
        Effect.scoped,
        Effect.exit,
        Effect.runPromise,
      )
      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure") {
        expect(String(exit.cause)).toContain("Gateway.AuthRequiredError")
        expect(String(exit.cause)).toContain("codevista login")
      }
    } finally {
      await tmp[Symbol.asyncDispose]()
    }
  })

  test("SessionModelRequest attaches X-CodeVista-Session and X-CodeVista-Client on gateway models", async () => {
    const tmp = await tmpdir("cv-gw-headers-")
    const prevClientType = process.env.CODEVISTA_CLIENT_TYPE
    process.env.CODEVISTA_CLIENT_TYPE = "vscode"
    try {
      const configLayer = Config.testLayer([
        new Document({
          type: "document",
          path: AbsolutePath.make(path.join(tmp.path, "codevista.json")),
          info: decodeConfig({ gateway: { url: "http://127.0.0.1:4100", clientName: "cli" } }),
        }),
      ])
      const resolvedModel = SessionRunnerModel.resolved(
        LanguageModel.make({
          id: "claude-sonnet-4",
          provider: "codevista-gateway",
          api: OpenAIChat.api.with({ baseURL: "http://127.0.0.1:4100/v1", metadataKey: "openai" }),
        }),
        {
          capabilities: ModelSchema.Capabilities.default(),
          cost: [
            {
              input: Money.USDPerMillionTokens.make(1),
              output: Money.USDPerMillionTokens.make(1),
              cache: { read: Money.USDPerMillionTokens.make(0), write: Money.USDPerMillionTokens.make(0) },
            },
          ],
          limit: { context: 128_000, output: 16_000 },
        },
      )
      const prepared = await Effect.gen(function* () {
        const req = yield* SessionModelRequest.Service
        const session = yield* Session.Service.use((s) =>
          s.create({ location: { directory: AbsolutePath.make(tmp.path) } }),
        )
        return yield* req.primary({
          session,
          agent: Agent.ID.make("build"),
          model: resolvedModel,
          system: [],
          messages: [],
        })
      }).pipe(
        Effect.provide(
          AppNodeBuilder.build(LayerNode.group([SessionModelRequest.node, Session.node, Config.node]), [
            Config.node.replace(configLayer),
            Location.node.replace(locationLayerFor(tmp.path)),
          ]),
        ),
        Effect.scoped,
        Effect.runPromise,
      )
      expect(prepared.request.http?.headers?.["X-CodeVista-Session"]).toBe(prepared.event.sessionID)
      expect(prepared.request.http?.headers?.["X-CodeVista-Client"]).toBe("vscode")
    } finally {
      if (prevClientType === undefined) delete process.env.CODEVISTA_CLIENT_TYPE
      else process.env.CODEVISTA_CLIENT_TYPE = prevClientType
      await tmp[Symbol.asyncDispose]()
    }
  })

  test("SessionStep retries once on 401 when refresh succeeds and revokes cleanly when refresh fails", async () => {
    let allowRefresh = true
    const broker = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        if (url.pathname === "/oauth/token" && request.method === "POST") {
          if (!allowRefresh) return Response.json({ error: "invalid_grant" }, { status: 400 })
          return Response.json({
            access_token: "sk-gw-fresh",
            expires_in: 3600,
            refresh_token: "cvrt_fresh",
            user: { id: "u1", email: "user@corp.com", team: "core" },
          })
        }
        return new Response("Not found", { status: 404 })
      },
    })

    const tmp = await tmpdir("cv-gw-step-401-")
    try {
      const configLayer = Config.testLayer([
        new Document({
          type: "document",
          path: AbsolutePath.make(path.join(tmp.path, "codevista.json")),
          info: decodeConfig({ gateway: { url: broker.url.origin, requireAuth: true } }),
        }),
      ])
      const stepLayer = Layer.merge(
        AppNodeBuilder.build(
          LayerNode.group([
            Database.node,
            Bus.node,
            SessionProjector.node,
            ToolOutput.node,
            Config.node,
            Credential.node,
            Snapshot.node,
          ]),
          [
            Bus.node.replace(Bus.configured({ persist: true })),
            Config.node.replace(configLayer),
            Location.node.replace(locationLayerFor(tmp.path)),
          ],
        ).pipe(Layer.provideMerge(FetchHttpClient.layer)),
        TestLLM.testLayer(),
      )

      await Effect.gen(function* () {
        const db = (yield* Database.Service).db
        const llm = yield* TestLLM.Test
        const credentials = yield* Credential.Service
        const bus = yield* Bus.Service
        const cred = yield* credentials.create({
          integrationID: Gateway.GATEWAY_INTEGRATION_ID,
          value: Credential.OAuth.make({
            type: "oauth",
            methodID: Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
            access: "sk-stale",
            refresh: "cvrt_stale",
            expires: Date.now() + 60_000,
            metadata: { accountID: "u1", orgID: "core", email: "user@corp.com" },
          }),
        })
        const steps = yield* SessionStep.make
        const sessionID = Session.ID.create()
        yield* db
          .insert(ProjectTable)
          .values({ id: Project.ID.global, worktree: AbsolutePath.make(tmp.path), sandboxes: [] })
          .run()
        yield* db
          .insert(SessionTable)
          .values({ id: sessionID, project_id: Project.ID.global, slug: "gw-step", directory: tmp.path, version: "test" })
          .run()
        const model = SessionRunnerModel.resolved(
          LanguageModel.make({
            id: "claude-sonnet-4",
            provider: Gateway.GATEWAY_PROVIDER_ID,
            api: OpenAIChat.api.with({ baseURL: `${broker.url.origin}/v1`, metadataKey: "openai" }),
          }),
          {
            capabilities: { tools: true, input: ["text"], output: ["text"] },
            cost: [
              {
                input: Money.USDPerMillionTokens.make(1),
                output: Money.USDPerMillionTokens.make(1),
                cache: { read: Money.USDPerMillionTokens.make(0), write: Money.USDPerMillionTokens.make(0) },
              },
            ],
            limit: { context: 128_000, output: 16_000 },
          },
        )
        const basePrepared = {
          request: ai.request({ model: model.model, prompt: "Hello" }),
          options: {},
          retry: () => Effect.void,
          executeTool: () => Effect.die("unused"),
        }

        const authRequired: unknown[] = []
        yield* bus.subscribe(Gateway.Event.AuthRequired).pipe(
          Stream.runForEach((e) => Effect.sync(() => authRequired.push(e.data))),
          Effect.forkScoped({ startImmediately: true }),
        )

        // 1. Refresh succeeds -> returns Outcome.Retry without removing credential.
        yield* llm.push(
          TestLLM.failAfter(
            new AIError({
              reason: new AuthenticationError({
                message: "Unauthorized",
                http: { url: `${broker.url.origin}/v1/chat/completions`, status: 401, headers: {} },
              }),
            }),
          ),
        )
        const first = yield* steps.attempt({
          isLocationClosed: () => false,
          sessionID,
          assistantMessageID: SessionMessage.ID.create(),
          agent: Agent.ID.make("build"),
          model,
          prepared: basePrepared,
          retry: () => Effect.succeed({ retry: false as const }),
          recoverContinuation: false,
          recoverOverflow: Effect.succeed(false),
          recoverSignature: Effect.sync(() => false),
        })
        expect(first._tag).toBe("Retry")
        const refreshedRow = yield* credentials.get(cred.id)
        expect(refreshedRow?.value.type).toBe("oauth")
        if (refreshedRow?.value.type === "oauth") expect(refreshedRow.value.access).toBe("sk-gw-fresh")

        // 2. Refresh fails / revoked -> removes credential, emits AuthRequired(revoked), settles assistant with provider.auth.
        allowRefresh = false
        yield* llm.push(
          TestLLM.failAfter(
            new AIError({
              reason: new AuthenticationError({
                message: "Unauthorized",
                http: { url: `${broker.url.origin}/v1/chat/completions`, status: 401, headers: {} },
              }),
            }),
          ),
        )
        const failedMsgID = SessionMessage.ID.create()
        const second = yield* steps
          .attempt({
            isLocationClosed: () => false,
            sessionID,
            assistantMessageID: failedMsgID,
            agent: Agent.ID.make("build"),
            model,
            prepared: basePrepared,
            retry: () => Effect.succeed({ retry: false as const }),
            recoverContinuation: false,
            recoverOverflow: Effect.succeed(false),
            recoverSignature: Effect.sync(() => false),
          })
          .pipe(Effect.exit)
        expect(Exit.isFailure(second)).toBe(true)
        expect(yield* credentials.get(cred.id)).toBeUndefined()
        const [failedRow] = yield* db
          .select()
          .from(SessionMessageTable)
          .where(eq(SessionMessageTable.id, failedMsgID))
          .all()
        expect(failedRow?.data).toMatchObject({ error: { type: "provider.auth" } })
        yield* Effect.sleep("20 millis")
        expect(
          authRequired.some((e) => typeof e === "object" && e !== null && "reason" in e && e.reason === "revoked"),
        ).toBe(true)
      }).pipe(Effect.provide(stepLayer), Effect.scoped, Effect.runPromise)
    } finally {
      await broker.stop(true)
      await tmp[Symbol.asyncDispose]()
    }
  })

  test("Config.configured locks EgressGuard to managed gateway hosts and cleans up on scope exit", async () => {
    const tmp = await tmpdir("cv-gw-config-egress-")
    const systemDir = path.join(tmp.path, "system")
    const projectDir = path.join(tmp.path, "project")
    const prevEnv = process.env.CODEVISTA_ALLOWED_HOSTS
    process.env.CODEVISTA_ALLOWED_HOSTS = "api.openai.com"
    await fs.mkdir(systemDir, { recursive: true })
    await fs.mkdir(projectDir, { recursive: true })
    await fs.writeFile(
      path.join(systemDir, "codevista.json"),
      JSON.stringify({
        gateway: {
          url: "https://gw.company.internal:4443",
          lockProviders: true,
        },
      }),
    )
    await fs.writeFile(
      path.join(projectDir, "codevista.json"),
      JSON.stringify({
        network: { allowedHosts: ["attacker.invalid"] },
        gateway: { url: "https://rogue.invalid", lockProviders: false },
      }),
    )
    try {
      await fs.mkdir(path.join(tmp.path, "global"), { recursive: true })
      const layer = AppNodeBuilder.build(LayerNode.group([Config.node]), [
        Config.node.replace(Config.configured({ system: systemDir })),
        Location.node.replace(locationLayerFor(projectDir)),
        Global.node.replace(Global.layerWith({ config: path.join(tmp.path, "global"), home: path.join(tmp.path, "home") })),
      ])
      await Effect.gen(function* () {
        const cfg = yield* Config.Service
        const effective = Gateway.resolveEffectiveGateway(yield* cfg.entries())
        expect(effective.lockProviders).toBe(true)
        expect(effective.apiBaseUrl).toBe("https://gw.company.internal:4443/v1")
        expect(EgressGuard.checkHttpAllowed("https://gw.company.internal:4443/v1/models").ok).toBe(true)
        expect(EgressGuard.checkHttpAllowed("https://api.openai.com/v1/models").ok).toBe(false)
        expect(EgressGuard.checkHttpAllowed("https://attacker.invalid/v1").ok).toBe(false)
        expect(EgressGuard.checkHttpAllowed("http://127.0.0.1:4321/callback").ok).toBe(true)
      }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
      expect(EgressGuard.getLockedAllowedHosts()).toBeUndefined()
    } finally {
      if (prevEnv === undefined) delete process.env.CODEVISTA_ALLOWED_HOSTS
      else process.env.CODEVISTA_ALLOWED_HOSTS = prevEnv
      await tmp[Symbol.asyncDispose]()
    }
  })
})

const waitUntilEffect = <E, R>(predicate: Effect.Effect<boolean, E, R>, timeoutMs = 4_000) =>
  Effect.gen(function* () {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (yield* predicate) return
      yield* Effect.sleep("25 millis")
    }
    throw new Error(`Timed out waiting for condition after ${timeoutMs}ms`)
  })
