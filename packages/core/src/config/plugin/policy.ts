export * as ConfigPolicyPlugin from "./policy.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { Bus } from "../../bus.js"
import { Config } from "../../config.js"
import { Credential } from "../../credential.js"
import { Gateway } from "../../gateway.js"
import { ManagedPolicy } from "../../managed-policy.js"
import { State } from "../../state.js"
import { WebSearch } from "../../websearch.js"
import { ConfigIntegration } from "../integration.js"
import { ConfigEntryObserver } from "./entry-observer.js"

export const Plugin = define({
  id: "opencode.config.policy",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const credentials = yield* Credential.Service
    const websearch = yield* WebSearch.Service
    const bus = yield* Bus.Service
    const reload = State.batch(
      Effect.all(
        [ctx.integration.reload(), ctx.provider.reload(), ctx.mcp.reload(), ctx.skill.reload(), websearch.reload()],
        { discard: true },
      ),
    )
    const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, reload)
    // Documents reverse so earlier-loaded policy wins: managed policy, then a Console config document, then user
    // and project files.
    const policies = () => ManagedPolicy.statements(loaded.entries)
    const gateway = () => Gateway.resolveEffectiveGateway(loaded.entries)
    const snapshotCredentials = (list: readonly Credential.Info[]) => ({
      accounts: ManagedPolicy.accounts(list),
      gatewayOAuth: Gateway.findActiveGatewayCredential(list)?.value,
    })
    // `integration.use` names the account behind each integration's active connection. Reading stored metadata
    // never refreshes a credential.
    const current = snapshotCredentials(yield* credentials.all())
    yield* bus.subscribe([Credential.Event.Updated, Credential.Event.Switched]).pipe(
      Stream.runForEach(() =>
        Effect.gen(function* () {
          const next = snapshotCredentials(yield* credentials.all())
          const accountsSame =
            next.accounts.size === current.accounts.size &&
            Array.from(next.accounts).every(([id, account]) => current.accounts.get(id) === account)
          const gatewayTokenSame = next.gatewayOAuth?.access === current.gatewayOAuth?.access
          if (accountsSame && gatewayTokenSame) return
          current.accounts = next.accounts
          current.gatewayOAuth = next.gatewayOAuth
          yield* State.batch(Effect.all([ctx.provider.reload(), websearch.reload()], { discard: true }))
        }),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )
    const integrationDenied = (statements: ReturnType<typeof policies>, integrationID: string) =>
      ManagedPolicy.decision(
        statements,
        "integration.use",
        ManagedPolicy.integrationResource(integrationID, current.accounts.get(integrationID)),
      ) === "deny"
    const runSync = Effect.runSyncWith(yield* Effect.context())

    yield* ctx.integration.transform((integrations) => {
      const effective = gateway()
      if (!effective.lockProviders) return
      // Strip all environment variable fallback methods and block non-OAuth injection onto codevista-gateway.
      for (const integration of integrations.list()) {
        for (const method of [...integrations.method.list(integration.id)]) {
          if (method.type === "env") {
            integrations.method.remove(integration.id, method)
            continue
          }
          if (integration.id === Gateway.GATEWAY_INTEGRATION_ID && method.type !== "oauth") {
            integrations.method.remove(integration.id, method)
          }
        }
      }
    })

    yield* ctx.provider.transform((providers) => {
      const statements = policies()
      const effective = gateway()
      // A provider a well-known origin defines belongs to that origin; others to their own integration.
      const suppliers = ConfigIntegration.suppliers(loaded.entries)
      const denied: string[] = []
      for (const record of providers.list()) {
        const gatewayUnauthenticated =
          effective.lockProviders && record.provider.id === Gateway.GATEWAY_PROVIDER_ID && !current.gatewayOAuth
        const provider =
          gatewayUnauthenticated ||
          ManagedPolicy.decision(statements, "provider.use", record.provider.id) === "deny" ||
          integrationDenied(
            statements,
            suppliers.get(record.provider.id) ?? record.provider.integrationID ?? record.provider.id,
          )
        if (!provider) continue
        providers.remove(record.provider.id)
        // Skip unconfigured catalog entries; deny-all policies would otherwise log the whole catalog.
        if (record.provider.activation === "enabled") denied.push(record.provider.id)
      }
      if (effective.configured && effective.apiBaseUrl && (effective.urlLocked || effective.lockProviders)) {
        const gatewayProvider = providers.get(Gateway.GATEWAY_PROVIDER_ID)
        if (gatewayProvider) {
          providers.update(Gateway.GATEWAY_PROVIDER_ID, (provider) => {
            provider.integrationID = Gateway.GATEWAY_INTEGRATION_ID
            provider.package = "@codevista/ai/providers/openai-compatible"
            provider.settings = {
              ...provider.settings,
              baseURL: effective.apiBaseUrl,
              provider: Gateway.GATEWAY_PROVIDER_ID,
              ...(current.gatewayOAuth ? { apiKey: current.gatewayOAuth.access } : {}),
            }
          })
        }
      }
      if (denied.length) runSync(Effect.logDebug("providers denied by policy", { providers: denied }))
    })
    // Every built-in web search provider shares its integration's ID.
    yield* websearch.transform((editor) => {
      const statements = policies()
      for (const provider of editor.list()) {
        if (
          ManagedPolicy.decision(statements, "websearch.use", provider.id) === "deny" ||
          integrationDenied(statements, provider.id)
        )
          editor.remove(provider.id)
      }
    })
    yield* ctx.mcp.transform((servers) => {
      const statements = policies()
      for (const [name] of servers.list()) {
        if (ManagedPolicy.decision(statements, "mcp.use", name) === "deny") servers.remove(name)
      }
    })
    yield* ctx.skill.transform((skills) => {
      const statements = policies()
      for (const skill of skills.list()) {
        if (ManagedPolicy.decision(statements, "skill.use", skill.id) === "deny") skills.remove(skill.id)
      }
    })
  }),
})
