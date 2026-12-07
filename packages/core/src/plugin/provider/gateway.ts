import crypto from "node:crypto"
import type { ServerResponse } from "node:http"
import { define } from "@codevista/plugin/effect/plugin"
import { OAuthMethod } from "@codevista/schema/integration"
import { Cause, Clock, Deferred, Duration, Effect, Exit, Fiber, FiberHandle, Semaphore, Stream } from "effect"
import { HttpClient } from "effect/http"
import { Bus } from "../../bus.js"
import { Config } from "../../config.js"
import { ConfigEntryObserver } from "../../config/plugin/entry-observer.js"
import { Credential } from "../../credential.js"
import { Gateway } from "../../gateway.js"
import { Integration } from "../../integration.js"
import { Model } from "../../model.js"
import { OauthCallbackPage } from "../../oauth/page.js"
import { OauthLoopback } from "../../oauth/loopback.js"

function timingSafeEqualString(a: string | null, b: string): boolean {
  if (a === null) return false
  const aBuf = Buffer.from(a)
  const bBuf = Buffer.from(b)
  if (aBuf.length !== bBuf.length) return false
  return crypto.timingSafeEqual(aBuf, bBuf)
}

function errorMessageText(cause: Cause.Cause<unknown>): string {
  const err = Cause.squash(cause)
  if (err instanceof Error) return err.message
  if (typeof err === "object" && err !== null && "message" in err && typeof err.message === "string") {
    return err.message
  }
  return Cause.pretty(cause)
}

export const GatewayPlugin = define({
  id: "codevista.provider.gateway",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const credentials = yield* Credential.Service
    const bus = yield* Bus.Service
    const http = yield* HttpClient.HttpClient

    const stateLock = Semaphore.makeUnsafe(1)
    const polling = yield* FiberHandle.make<void, never>()
    const refreshHandle = yield* FiberHandle.make<void, never>()

    const loaded = {
      effective: Gateway.resolveEffectiveGateway(yield* config.entries()),
      authenticated: false,
      credentialID: undefined as Credential.ID | undefined,
      accessToken: undefined as string | undefined,
      models: [] as Gateway.DiscoveredGatewayModel[],
      hash: "",
      failing: false,
    }

    const activeCredFromStore = Effect.fnUntraced(function* () {
      return Gateway.findActiveGatewayCredential(yield* credentials.list(Gateway.GATEWAY_INTEGRATION_ID))
    })

    const computeHash = (input: {
      readonly effective: Gateway.EffectiveGateway
      readonly authenticated: boolean
      readonly accessToken: string | undefined
      readonly models: readonly Gateway.DiscoveredGatewayModel[]
    }) =>
      JSON.stringify({
        configured: input.effective.configured,
        apiBaseUrl: input.effective.apiBaseUrl,
        brokerBaseUrl: input.effective.brokerBaseUrl,
        allowDeviceFlow: input.effective.allowDeviceFlow,
        lockProviders: input.effective.lockProviders,
        clientName: input.effective.clientName,
        authenticated: input.authenticated,
        accessToken: input.accessToken,
        models: input.models,
      })

    const syncFromStore = Effect.fnUntraced(function* (reloadIfChanged = true) {
      const effective = Gateway.resolveEffectiveGateway(yield* config.entries())
      const active = effective.configured ? yield* activeCredFromStore() : undefined
      const authenticated = Boolean(effective.configured && active)
      const accessToken = active?.value.access
      const storedModels: Gateway.DiscoveredGatewayModel[] = active
        ? Gateway.extractCredentialModels(active.value).map((id) => ({ id }))
        : []

      // Preserve previously discovered detailed models for the same credential unless cleared on logout.
      const models = !authenticated
        ? []
        : loaded.credentialID === active?.id && loaded.models.length > 0
          ? loaded.models
          : storedModels

      loaded.effective = effective
      loaded.authenticated = authenticated
      loaded.credentialID = active?.id
      loaded.accessToken = accessToken
      loaded.models = models

      const nextHash = computeHash({ effective, authenticated, accessToken, models })
      if (nextHash !== loaded.hash) {
        loaded.hash = nextHash
        if (reloadIfChanged) {
          yield* ctx.integration.reload()
          yield* ctx.provider.reload()
        }
      }
    })

    const refreshModelsOnce = Effect.fn("GatewayPlugin.refreshModelsOnce")(function* () {
      const effective = Gateway.resolveEffectiveGateway(yield* config.entries())
      if (!effective.configured || !effective.apiBaseUrl || !effective.brokerBaseUrl) return
      const active = yield* activeCredFromStore()
      if (!active) {
        if (loaded.authenticated || loaded.models.length > 0) {
          yield* syncFromStore(true)
        }
        return
      }

      const now = yield* Clock.currentTimeMillis
      let currentValue = active.value
      if (Credential.expiring(currentValue, now)) {
        const brokerBaseUrl = effective.brokerBaseUrl
        const apiBaseUrl = effective.apiBaseUrl
        const refreshed = yield* credentials
          .refresh(active.id, {
            stale: Credential.expiring,
            refresh: (cur) =>
              Gateway.refreshToken({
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
        } else if (!refreshed.ok && Gateway.isInvalidGrantError(refreshed.error)) {
          yield* credentials.remove(active.id)
          yield* bus.publish(Gateway.Event.StatusChanged, { authenticated: false, reason: "revoked" }, { global: true })
          const err = new Gateway.AuthRequiredError({ reason: "revoked", brokerUrl: brokerBaseUrl })
          yield* bus.publish(
            Gateway.Event.AuthRequired,
            { reason: "revoked", message: err.message, brokerUrl: brokerBaseUrl },
            { global: true },
          )
          yield* syncFromStore(true)
          return
        }
      }

      const fetched = yield* Gateway.fetchModels({
        apiBaseUrl: effective.apiBaseUrl,
        brokerBaseUrl: effective.brokerBaseUrl,
        accessToken: currentValue.access,
        clientType: Gateway.resolveClientType(effective),
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.map((items) => ({ ok: true as const, items })),
        Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
      )

      if (!fetched.ok) {
        if (Gateway.isInvalidGrantError(fetched.error)) {
          const brokerBaseUrl = effective.brokerBaseUrl
          yield* credentials.remove(active.id)
          yield* bus.publish(Gateway.Event.StatusChanged, { authenticated: false, reason: "revoked" }, { global: true })
          const err = new Gateway.AuthRequiredError({ reason: "revoked", brokerUrl: brokerBaseUrl })
          yield* bus.publish(
            Gateway.Event.AuthRequired,
            { reason: "revoked", message: err.message, brokerUrl: brokerBaseUrl },
            { global: true },
          )
          yield* syncFromStore(true)
          return
        }
        if (!loaded.failing) {
          loaded.failing = true
          yield* Effect.logWarning("failed to discover CodeVista Gateway models", {
            apiBaseUrl: effective.apiBaseUrl,
            error: fetched.error,
          })
        }
        return
      }

      loaded.failing = false
      yield* stateLock.withPermit(
        Effect.gen(function* () {
          const latestActive = yield* activeCredFromStore()
          if (!latestActive || latestActive.id !== active.id) return
          const effectiveNow = Gateway.resolveEffectiveGateway(yield* config.entries())
          if (!effectiveNow.configured) return
          loaded.effective = effectiveNow
          loaded.authenticated = true
          loaded.credentialID = latestActive.id
          loaded.accessToken = currentValue.access
          loaded.models =
            fetched.items.length > 0
              ? [...fetched.items]
              : Gateway.extractCredentialModels(currentValue).map((id) => ({ id }))
          const nextHash = computeHash({
            effective: effectiveNow,
            authenticated: true,
            accessToken: currentValue.access,
            models: loaded.models,
          })
          if (nextHash !== loaded.hash) {
            loaded.hash = nextHash
            yield* ctx.provider.reload()
          }
        }),
      )
    })

    const syncPolling = Effect.gen(function* () {
      const effective = loaded.effective
      if (!effective.configured || !loaded.authenticated) {
        yield* FiberHandle.clear(polling)
        return
      }
      const intervalSeconds = Math.max(5, effective.modelRefreshSeconds)
      yield* FiberHandle.run(
        polling,
        Effect.gen(function* () {
          yield* FiberHandle.run(refreshHandle, refreshModelsOnce(), { onlyIfMissing: true }).pipe(
            Effect.flatMap(Fiber.await),
          )
          while (true) {
            yield* Effect.sleep(Duration.seconds(intervalSeconds))
            const current = Gateway.resolveEffectiveGateway(yield* config.entries())
            const active = current.configured ? yield* activeCredFromStore() : undefined
            if (!current.configured || !active) return
            yield* FiberHandle.run(refreshHandle, refreshModelsOnce(), { onlyIfMissing: true }).pipe(
              Effect.flatMap(Fiber.await),
            )
          }
        }),
        { onlyIfMissing: true },
      )
    })

    const requireEffectiveUrls = Effect.gen(function* () {
      const effective = Gateway.resolveEffectiveGateway(yield* config.entries())
      if (!effective.configured || !effective.apiBaseUrl || !effective.brokerBaseUrl) {
        return yield* Effect.fail(new Error("CodeVista Gateway is not configured"))
      }
      return {
        effective,
        apiBaseUrl: effective.apiBaseUrl,
        brokerBaseUrl: effective.brokerBaseUrl,
      }
    })

    const browserMethod: Integration.OAuthImplementation = {
      integrationID: Gateway.GATEWAY_INTEGRATION_ID,
      method: OAuthMethod.make({
        id: Gateway.GATEWAY_OAUTH_BROWSER_METHOD_ID,
        type: "oauth",
        label: "Browser Sign-In (PKCE)",
      }),
      authorize: () =>
        Effect.gen(function* () {
          const { effective, apiBaseUrl, brokerBaseUrl } = yield* requireEffectiveUrls
          const { verifier, challenge } = yield* OauthLoopback.pkce()
          const state = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url")
          const callback = yield* Deferred.make<{ readonly code: string; readonly response?: ServerResponse }, Error>()

          const handler = (request: Parameters<OauthLoopback.LoopbackOptions["handler"]>[0], response: ServerResponse) => {
            const url = new URL(request.url ?? "/", "http://127.0.0.1")
            if (url.pathname !== "/callback") {
              response.writeHead(404).end("Not found")
              return
            }
            const returnedState = url.searchParams.get("state")
            const error = url.searchParams.get("error_description") ?? url.searchParams.get("error")
            const code = url.searchParams.get("code")
            if (returnedState === null && !code && !error) {
              response
                .writeHead(400, { "Content-Type": "text/html" })
                .end(OauthCallbackPage.error("Missing authorization code", { provider: Gateway.GATEWAY_INTEGRATION_NAME }))
              return
            }
            if (!timingSafeEqualString(returnedState, state)) {
              const reason = "OAuth state mismatch"
              Deferred.doneUnsafe(callback, Exit.fail(new Error(reason)))
              response
                .writeHead(400, { "Content-Type": "text/html" })
                .end(OauthCallbackPage.error(reason, { provider: Gateway.GATEWAY_INTEGRATION_NAME }))
              return
            }
            if (error) {
              Deferred.doneUnsafe(callback, Exit.fail(new Error(error)))
              response
                .writeHead(400, { "Content-Type": "text/html" })
                .end(
                  url.searchParams.get("error") === "access_denied"
                    ? OauthCallbackPage.cancelled({ provider: Gateway.GATEWAY_INTEGRATION_NAME })
                    : OauthCallbackPage.error(error, { provider: Gateway.GATEWAY_INTEGRATION_NAME }),
                )
              return
            }
            if (!code) {
              const reason = "Missing authorization code"
              Deferred.doneUnsafe(callback, Exit.fail(new Error(reason)))
              response
                .writeHead(400, { "Content-Type": "text/html" })
                .end(OauthCallbackPage.error(reason, { provider: Gateway.GATEWAY_INTEGRATION_NAME }))
              return
            }
            if (!Deferred.doneUnsafe(callback, Exit.succeed({ code, response }))) {
              response.writeHead(409).end("OAuth callback already received")
            }
          }

          const { port } = yield* OauthLoopback.listenLoopback({
            port: 0,
            host: "127.0.0.1",
            closeConnections: true,
            handler,
          })
          const redirectUri = `http://127.0.0.1:${port}/callback`
          const authorizeUrl = new URL(`${brokerBaseUrl}/oauth/authorize`)
          authorizeUrl.searchParams.set("client_id", Gateway.GATEWAY_CLIENT_ID)
          authorizeUrl.searchParams.set("response_type", "code")
          authorizeUrl.searchParams.set("redirect_uri", redirectUri)
          authorizeUrl.searchParams.set("code_challenge", challenge)
          authorizeUrl.searchParams.set("code_challenge_method", "S256")
          authorizeUrl.searchParams.set("state", state)
          authorizeUrl.searchParams.set("device_id", Gateway.resolveDeviceId())
          authorizeUrl.searchParams.set("client_type", Gateway.resolveClientType(effective))

          return {
            url: authorizeUrl.toString(),
            instructions: "Open the browser to sign in with your CodeVista Gateway account.",
            mode: "auto" as const,
            callback: Effect.gen(function* () {
              const received = yield* Deferred.await(callback)
              return yield* Gateway.exchangeAuthorizationCode({
                brokerBaseUrl,
                apiBaseUrl,
                code: received.code,
                redirectUri,
                codeVerifier: verifier,
              }).pipe(
                Effect.provideService(HttpClient.HttpClient, http),
                Effect.tap(() =>
                  Effect.gen(function* () {
                    yield* OauthLoopback.answer(received.response, Gateway.GATEWAY_INTEGRATION_NAME)
                    yield* bus.publish(Gateway.Event.StatusChanged, { authenticated: true }, { global: true })
                  }),
                ),
                Effect.tapCause((cause) =>
                  OauthLoopback.answer(received.response, Gateway.GATEWAY_INTEGRATION_NAME, errorMessageText(cause)),
                ),
              )
            }),
            submit: (redirectText: string) =>
              Effect.gen(function* () {
                const parsed = URL.parse(redirectText.trim())
                if (!parsed) return yield* Effect.fail(new Error("Paste the full URL from the browser's address bar"))
                if (!timingSafeEqualString(parsed.searchParams.get("state"), state)) {
                  return yield* Effect.fail(new Error("This URL belongs to a different sign-in"))
                }
                const error = parsed.searchParams.get("error_description") ?? parsed.searchParams.get("error")
                if (error) {
                  Deferred.doneUnsafe(callback, Exit.fail(new Error(error)))
                  return
                }
                const code = parsed.searchParams.get("code")
                if (!code) return yield* Effect.fail(new Error("The URL does not contain an authorization code"))
                Deferred.doneUnsafe(callback, Exit.succeed({ code }))
              }),
          }
        }),
      refresh: (credential) =>
        Effect.gen(function* () {
          const { apiBaseUrl, brokerBaseUrl } = yield* requireEffectiveUrls
          return yield* Gateway.refreshToken({
            brokerBaseUrl,
            apiBaseUrl,
            credential,
          }).pipe(
            Effect.provideService(HttpClient.HttpClient, http),
            Effect.tapCause((cause) =>
              Effect.gen(function* () {
                if (!Gateway.isInvalidGrantError(Cause.squash(cause))) return
                const err = new Gateway.AuthRequiredError({ reason: "revoked", brokerUrl: brokerBaseUrl })
                yield* bus.publish(
                  Gateway.Event.AuthRequired,
                  { reason: "revoked", message: err.message, brokerUrl: brokerBaseUrl },
                  { global: true },
                )
              }),
            ),
          )
        }),
      revoke: (credential) =>
        Effect.gen(function* () {
          const current = Gateway.resolveEffectiveGateway(yield* config.entries())
          const brokerBaseUrl =
            current.brokerBaseUrl ??
            (typeof credential.metadata?.brokerUrl === "string" ? credential.metadata.brokerUrl : undefined)
          if (!brokerBaseUrl) return
          yield* Gateway.revokeToken({ brokerBaseUrl, credential }).pipe(Effect.provideService(HttpClient.HttpClient, http))
        }),
      label: (credential) => {
        const email = typeof credential.metadata?.email === "string" ? credential.metadata.email : undefined
        const team = typeof credential.metadata?.team === "string" ? credential.metadata.team : undefined
        if (email && team) return `${email} (${team})`
        return email
      },
    }

    const deviceMethod: Integration.OAuthImplementation = {
      ...browserMethod,
      method: OAuthMethod.make({
        id: Gateway.GATEWAY_OAUTH_DEVICE_METHOD_ID,
        type: "oauth",
        label: "Device Code Sign-In (Headless / SSH)",
      }),
      authorize: () =>
        Effect.gen(function* () {
          const { effective, apiBaseUrl, brokerBaseUrl } = yield* requireEffectiveUrls
          const device = yield* Gateway.requestDeviceCode({
            brokerBaseUrl,
            deviceId: Gateway.resolveDeviceId(),
            clientType: Gateway.resolveClientType(effective),
          }).pipe(Effect.provideService(HttpClient.HttpClient, http))
          const url =
            device.verification_uri_complete ??
            `${device.verification_uri}?user_code=${encodeURIComponent(device.user_code)}`
          const now = yield* Clock.currentTimeMillis
          return {
            url,
            instructions: `Open ${device.verification_uri} and enter code: ${device.user_code}`,
            expiresAt: now + device.expires_in * 1000,
            mode: "auto" as const,
            callback: Gateway.pollDeviceCode({
              brokerBaseUrl,
              apiBaseUrl,
              deviceCode: device.device_code,
              intervalSeconds: device.interval,
              expiresInSeconds: device.expires_in,
            }).pipe(
              Effect.provideService(HttpClient.HttpClient, http),
              Effect.tap(() => bus.publish(Gateway.Event.StatusChanged, { authenticated: true }, { global: true })),
            ),
          }
        }),
    }

    yield* syncFromStore(false)

    yield* ctx.integration.transform((integrations) => {
      const effective = loaded.effective
      if (!effective.configured || !effective.apiBaseUrl || !effective.brokerBaseUrl) return
      integrations.update(Gateway.GATEWAY_INTEGRATION_ID, (integration) => {
        integration.name = Gateway.GATEWAY_INTEGRATION_NAME
      })
      integrations.method.update(browserMethod)
      if (effective.allowDeviceFlow) {
        integrations.method.update(deviceMethod)
      }
    })

    yield* ctx.provider.transform((providers) => {
      const effective = loaded.effective
      if (!effective.configured || !effective.apiBaseUrl || !loaded.authenticated || !loaded.accessToken) return
      for (const model of providers.get(Gateway.GATEWAY_PROVIDER_ID)?.models.values() ?? []) {
        providers.models.remove(Gateway.GATEWAY_PROVIDER_ID, model.id)
      }
      providers.update(Gateway.GATEWAY_PROVIDER_ID, (provider) => {
        provider.name = Gateway.GATEWAY_INTEGRATION_NAME
        provider.activation = "enabled"
        provider.package = "@codevista/ai/providers/openai-compatible"
        provider.integrationID = Gateway.GATEWAY_INTEGRATION_ID
        provider.settings = {
          baseURL: effective.apiBaseUrl,
          apiKey: loaded.accessToken,
          provider: Gateway.GATEWAY_PROVIDER_ID,
          headers: {
            "X-CodeVista-Client": Gateway.resolveClientType(effective),
          },
        }
      })
      for (const item of loaded.models) {
        providers.models.update(Gateway.GATEWAY_PROVIDER_ID, item.id, (model) => {
          model.modelID = Model.ID.make(item.id)
          model.name = item.name || item.id
          model.family = item.family ? Model.Family.make(item.family) : undefined
          model.capabilities = {
            tools: item.tools ?? true,
            input: ["text", ...(item.vision ? ["image"] : [])],
            output: ["text"],
          }
          if (typeof item.context === "number" && item.context > 0) model.limit.context = item.context
        })
      }
    })

    const onChange = Effect.fnUntraced(function* () {
      const previousAuthenticated = loaded.authenticated
      yield* syncFromStore(true)
      if (previousAuthenticated !== loaded.authenticated && loaded.effective.configured) {
        yield* bus.publish(
          Gateway.Event.StatusChanged,
          loaded.authenticated ? { authenticated: true } : { authenticated: false, reason: "not_signed_in" },
          { global: true },
        )
      }
      yield* syncPolling
    })

    yield* ConfigEntryObserver.observe(
      config,
      ctx.event,
      onChange(),
      (entries) => Gateway.resolveEffectiveGateway(entries),
    )

    yield* bus.subscribe([Credential.Event.Updated, Credential.Event.Switched]).pipe(
      Stream.filter((event) => event.data.integrationID === Gateway.GATEWAY_INTEGRATION_ID),
      Stream.runForEach(() => onChange()),
      Effect.forkScoped({ startImmediately: true }),
    )

    yield* syncPolling
  }),
})
