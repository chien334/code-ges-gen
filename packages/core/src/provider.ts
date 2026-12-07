export * as Provider from "./provider.js"

import { Context, Effect, Layer, Option, Schema, Stream, Struct } from "effect"
import { Provider } from "@codevista/schema/provider"
import { Model } from "@codevista/schema/model"
import { makeLocationNode } from "@codevista/util/effect/app-node"
import { HttpTimeout } from "@codevista/ai/effect"
import type { ProviderPackage } from "@codevista/ai/internal"
import { Npm } from "@codevista/util/npm"
import type { DeepMutable } from "./schema.js"
import { importModule, resolveModule } from "@codevista/util/runtime-import"
import { Bus } from "./bus.js"
import { Integration } from "./integration.js"
import { State } from "./state.js"
import { IntegrationConnection } from "./integration/connection.js"
import { Credential } from "@codevista/schema/credential"
import { Location } from "./location.js"
import { freeze } from "immer"
import { AISDKNative } from "./aisdk-native.js"

export { AISDK_PREFIX, aisdk, isAISDK, mergeHeaders, mergeOverlay, packageName } from "./aisdk-native.js"

export const ID = Provider.ID
export type ID = typeof ID.Type

export class LoadError extends Schema.TaggedError<LoadError>()("Provider.LoadError", {
  package: Schema.String,
  cause: Schema.Defect(),
}) {}

const packages = new Map<string, Promise<unknown>>()
const builtins = new Map<string, () => Promise<unknown>>([
  ["@codevista/ai/providers/alibaba", () => import("@codevista/ai/providers/alibaba")],
  ["@codevista/ai/providers/alibaba/chat", () => import("@codevista/ai/providers/alibaba/chat")],
  ["@codevista/ai/providers/alibaba/messages", () => import("@codevista/ai/providers/alibaba/messages")],
  ["@codevista/ai/providers/alibaba/responses", () => import("@codevista/ai/providers/alibaba/responses")],
  ["@codevista/ai/providers/alibaba/images", () => import("@codevista/ai/providers/alibaba/images")],
  ["@codevista/ai/providers/alibaba/embeddings", () => import("@codevista/ai/providers/alibaba/embeddings")],
  ["@codevista/ai/providers/amazon-bedrock", () => import("@codevista/ai/providers/amazon-bedrock")],
  ["@codevista/ai/providers/amazon-bedrock/mantle", () => import("@codevista/ai/providers/amazon-bedrock/mantle")],
  [
    "@codevista/ai/providers/amazon-bedrock/mantle/chat",
    () => import("@codevista/ai/providers/amazon-bedrock/mantle/chat"),
  ],
  [
    "@codevista/ai/providers/amazon-bedrock/mantle/messages",
    () => import("@codevista/ai/providers/amazon-bedrock/mantle/messages"),
  ],
  [
    "@codevista/ai/providers/amazon-bedrock/mantle/responses",
    () => import("@codevista/ai/providers/amazon-bedrock/mantle/responses"),
  ],
  ["@codevista/ai/providers/anthropic", () => import("@codevista/ai/providers/anthropic")],
  ["@codevista/ai/providers/anthropic-compatible", () => import("@codevista/ai/providers/anthropic-compatible")],
  ["@codevista/ai/providers/azure", () => import("@codevista/ai/providers/azure")],
  ["@codevista/ai/providers/azure/chat", () => import("@codevista/ai/providers/azure/chat")],
  ["@codevista/ai/providers/azure/responses", () => import("@codevista/ai/providers/azure/responses")],
  ["@codevista/ai/providers/azure/images", () => import("@codevista/ai/providers/azure/images")],
  ["@codevista/ai/providers/azure/embeddings", () => import("@codevista/ai/providers/azure/embeddings")],
  ["@codevista/ai/providers/azure/messages", () => import("@codevista/ai/providers/azure/messages")],
  ["@codevista/ai/providers/baseten", () => import("@codevista/ai/providers/baseten")],
  ["@codevista/ai/providers/baseten/decisions", () => import("@codevista/ai/providers/baseten/decisions")],
  ["@codevista/ai/providers/byteplus/videos", () => import("@codevista/ai/providers/byteplus/videos")],
  ["@codevista/ai/providers/cerebras", () => import("@codevista/ai/providers/cerebras")],
  ["@codevista/ai/providers/cloudflare-ai-gateway", () => import("@codevista/ai/providers/cloudflare-ai-gateway")],
  [
    "@codevista/ai/providers/cloudflare-ai-gateway/decisions",
    () => import("@codevista/ai/providers/cloudflare-ai-gateway/decisions"),
  ],
  ["@codevista/ai/providers/cloudflare-workers-ai", () => import("@codevista/ai/providers/cloudflare-workers-ai")],
  [
    "@codevista/ai/providers/cloudflare-workers-ai/decisions",
    () => import("@codevista/ai/providers/cloudflare-workers-ai/decisions"),
  ],
  [
    "@codevista/ai/providers/cloudflare-workers-ai/images",
    () => import("@codevista/ai/providers/cloudflare-workers-ai/images"),
  ],
  ["@codevista/ai/providers/cohere", () => import("@codevista/ai/providers/cohere")],
  ["@codevista/ai/providers/cohere/chat", () => import("@codevista/ai/providers/cohere/chat")],
  ["@codevista/ai/providers/cohere/embeddings", () => import("@codevista/ai/providers/cohere/embeddings")],
  ["@codevista/ai/providers/deepinfra", () => import("@codevista/ai/providers/deepinfra")],
  ["@codevista/ai/providers/deepinfra/embeddings", () => import("@codevista/ai/providers/deepinfra/embeddings")],
  ["@codevista/ai/providers/deepseek", () => import("@codevista/ai/providers/deepseek")],
  ["@codevista/ai/providers/digitalocean", () => import("@codevista/ai/providers/digitalocean")],
  ["@codevista/ai/providers/digitalocean/decisions", () => import("@codevista/ai/providers/digitalocean/decisions")],
  ["@codevista/ai/providers/digitalocean/embeddings", () => import("@codevista/ai/providers/digitalocean/embeddings")],
  ["@codevista/ai/providers/digitalocean/images", () => import("@codevista/ai/providers/digitalocean/images")],
  ["@codevista/ai/providers/digitalocean/responses", () => import("@codevista/ai/providers/digitalocean/responses")],
  ["@codevista/ai/providers/fireworks", () => import("@codevista/ai/providers/fireworks")],
  ["@codevista/ai/providers/fireworks/embeddings", () => import("@codevista/ai/providers/fireworks/embeddings")],
  ["@codevista/ai/providers/google", () => import("@codevista/ai/providers/google")],
  ["@codevista/ai/providers/google/decisions", () => import("@codevista/ai/providers/google/decisions")],
  ["@codevista/ai/providers/google/interactions", () => import("@codevista/ai/providers/google/interactions")],
  ["@codevista/ai/providers/google/embeddings", () => import("@codevista/ai/providers/google/embeddings")],
  ["@codevista/ai/providers/google/images", () => import("@codevista/ai/providers/google/images")],
  ["@codevista/ai/providers/google/videos", () => import("@codevista/ai/providers/google/videos")],
  ["@codevista/ai/providers/google-vertex", () => import("@codevista/ai/providers/google-vertex")],
  ["@codevista/ai/providers/google-vertex/chat", () => import("@codevista/ai/providers/google-vertex/chat")],
  ["@codevista/ai/providers/google-vertex/gemini", () => import("@codevista/ai/providers/google-vertex/gemini")],
  [
    "@codevista/ai/providers/google-vertex/interactions",
    () => import("@codevista/ai/providers/google-vertex/interactions"),
  ],
  ["@codevista/ai/providers/google-vertex/messages", () => import("@codevista/ai/providers/google-vertex/messages")],
  ["@codevista/ai/providers/google-vertex/mistral", () => import("@codevista/ai/providers/google-vertex/mistral")],
  ["@codevista/ai/providers/google-vertex/responses", () => import("@codevista/ai/providers/google-vertex/responses")],
  ["@codevista/ai/providers/google-vertex/embeddings", () => import("@codevista/ai/providers/google-vertex/embeddings")],
  ["@codevista/ai/providers/google-vertex/images", () => import("@codevista/ai/providers/google-vertex/images")],
  ["@codevista/ai/providers/google-vertex-messages", () => import("@codevista/ai/providers/google-vertex-messages")],
  ["@codevista/ai/providers/groq", () => import("@codevista/ai/providers/groq")],
  ["@codevista/ai/providers/meta", () => import("@codevista/ai/providers/meta")],
  ["@codevista/ai/providers/meta/chat", () => import("@codevista/ai/providers/meta/chat")],
  ["@codevista/ai/providers/meta/images", () => import("@codevista/ai/providers/meta/images")],
  ["@codevista/ai/providers/meta/messages", () => import("@codevista/ai/providers/meta/messages")],
  ["@codevista/ai/providers/meta/responses", () => import("@codevista/ai/providers/meta/responses")],
  ["@codevista/ai/providers/minimax", () => import("@codevista/ai/providers/minimax")],
  ["@codevista/ai/providers/minimax/chat", () => import("@codevista/ai/providers/minimax/chat")],
  ["@codevista/ai/providers/minimax/images", () => import("@codevista/ai/providers/minimax/images")],
  ["@codevista/ai/providers/minimax/messages", () => import("@codevista/ai/providers/minimax/messages")],
  ["@codevista/ai/providers/minimax/responses", () => import("@codevista/ai/providers/minimax/responses")],
  ["@codevista/ai/providers/minimax/videos", () => import("@codevista/ai/providers/minimax/videos")],
  ["@codevista/ai/providers/mistral", () => import("@codevista/ai/providers/mistral")],
  ["@codevista/ai/providers/moonshot", () => import("@codevista/ai/providers/moonshot")],
  ["@codevista/ai/providers/moonshot/chat", () => import("@codevista/ai/providers/moonshot/chat")],
  ["@codevista/ai/providers/moonshot/messages", () => import("@codevista/ai/providers/moonshot/messages")],
  ["@codevista/ai/providers/moonshot/responses", () => import("@codevista/ai/providers/moonshot/responses")],
  ["@codevista/ai/providers/openai", () => import("@codevista/ai/providers/openai")],
  ["@codevista/ai/providers/openai/chat", () => import("@codevista/ai/providers/openai/chat")],
  ["@codevista/ai/providers/openai/responses", () => import("@codevista/ai/providers/openai/responses")],
  ["@codevista/ai/providers/openai/images", () => import("@codevista/ai/providers/openai/images")],
  ["@codevista/ai/providers/openai/embeddings", () => import("@codevista/ai/providers/openai/embeddings")],
  ["@codevista/ai/providers/openai-compatible", () => import("@codevista/ai/providers/openai-compatible")],
  [
    "@codevista/ai/providers/openai-compatible/responses",
    () => import("@codevista/ai/providers/openai-compatible/responses"),
  ],
  ["@codevista/ai/providers/openai-compatible/images", () => import("@codevista/ai/providers/openai-compatible/images")],
  [
    "@codevista/ai/providers/openai-compatible/decisions",
    () => import("@codevista/ai/providers/openai-compatible/decisions"),
  ],
  [
    "@codevista/ai/providers/openai-compatible/embeddings",
    () => import("@codevista/ai/providers/openai-compatible/embeddings"),
  ],
  [
    "@codevista/ai/providers/openai-compatible-responses",
    () => import("@codevista/ai/providers/openai-compatible-responses"),
  ],
  ["@codevista/ai/providers/opencode/decisions", () => import("@codevista/ai/providers/opencode/decisions")],
  ["@codevista/ai/providers/openrouter", () => import("@codevista/ai/providers/openrouter")],
  ["@codevista/ai/providers/openrouter/decisions", () => import("@codevista/ai/providers/openrouter/decisions")],
  ["@codevista/ai/providers/openrouter/embeddings", () => import("@codevista/ai/providers/openrouter/embeddings")],
  ["@codevista/ai/providers/openrouter/images", () => import("@codevista/ai/providers/openrouter/images")],
  ["@codevista/ai/providers/openrouter/videos", () => import("@codevista/ai/providers/openrouter/videos")],
  ["@codevista/ai/providers/openrouter/responses", () => import("@codevista/ai/providers/openrouter/responses")],
  ["@codevista/ai/providers/togetherai", () => import("@codevista/ai/providers/togetherai")],
  ["@codevista/ai/providers/typesafe-ai/decisions", () => import("@codevista/ai/providers/typesafe-ai/decisions")],
  ["@codevista/ai/providers/venice", () => import("@codevista/ai/providers/venice")],
  ["@codevista/ai/providers/venice/responses", () => import("@codevista/ai/providers/venice/responses")],
  ["@codevista/ai/providers/volcengine/videos", () => import("@codevista/ai/providers/volcengine/videos")],
  ["@codevista/ai/providers/vercel-ai-gateway", () => import("@codevista/ai/providers/vercel-ai-gateway")],
  ["@codevista/ai/providers/vercel-ai-gateway/chat", () => import("@codevista/ai/providers/vercel-ai-gateway/chat")],
  [
    "@codevista/ai/providers/vercel-ai-gateway/messages",
    () => import("@codevista/ai/providers/vercel-ai-gateway/messages"),
  ],
  [
    "@codevista/ai/providers/vercel-ai-gateway/responses",
    () => import("@codevista/ai/providers/vercel-ai-gateway/responses"),
  ],
  [
    "@codevista/ai/providers/vercel-ai-gateway/decisions",
    () => import("@codevista/ai/providers/vercel-ai-gateway/decisions"),
  ],
  ["@codevista/ai/providers/vercel-ai-gateway/images", () => import("@codevista/ai/providers/vercel-ai-gateway/images")],
  [
    "@codevista/ai/providers/vercel-ai-gateway/embeddings",
    () => import("@codevista/ai/providers/vercel-ai-gateway/embeddings"),
  ],
  ["@codevista/ai/providers/xai", () => import("@codevista/ai/providers/xai")],
  ["@codevista/ai/providers/xai/images", () => import("@codevista/ai/providers/xai/images")],
  ["@codevista/ai/providers/xai/videos", () => import("@codevista/ai/providers/xai/videos")],
  ["@codevista/ai/providers/zai", () => import("@codevista/ai/providers/zai")],
  ["@codevista/ai/providers/zai/chat", () => import("@codevista/ai/providers/zai/chat")],
  ["@codevista/ai/providers/zai/images", () => import("@codevista/ai/providers/zai/images")],
  ["@codevista/ai/providers/zai-coding-plan", () => import("@codevista/ai/providers/zai-coding-plan")],
  ["@codevista/ai/providers/zai-coding-plan/chat", () => import("@codevista/ai/providers/zai-coding-plan/chat")],
  ["@codevista/ai/providers/zai-coding-plan/messages", () => import("@codevista/ai/providers/zai-coding-plan/messages")],
  [
    "@codevista/ai/providers/zai-coding-plan/responses",
    () => import("@codevista/ai/providers/zai-coding-plan/responses"),
  ],
])

/** Native `@codevista/ai/providers/*` entrypoints bundled with Core and loadable by name from config. */
export const builtinPackages: ReadonlySet<string> = new Set(builtins.keys())

export const loadPackage = Effect.fn("Provider.loadPackage")(function* (input: string, npm?: Npm.Interface) {
  const specifier = AISDKNative.packageName(input)
  const builtin = builtins.get(specifier)
  if (builtin) return yield* importPackage(specifier, specifier, builtin)
  const resolved = yield* Effect.sync(() => {
    if (specifier.startsWith("file://") || specifier.startsWith("@codevista/ai/")) return specifier
    try {
      return import.meta.resolve(specifier)
    } catch {
      return undefined
    }
  })
  if (resolved) return yield* importPackage(specifier, resolved)
  if (!npm) {
    return yield* new LoadError({
      package: specifier,
      cause: new Error(`Provider package ${specifier} is not installed`),
    })
  }
  const parts = specifier.split("/")
  const root = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? specifier)
  const installed = yield* npm.add(root).pipe(Effect.mapError((cause) => new LoadError({ package: specifier, cause })))
  const entrypoint = yield* Effect.try({
    try: () => resolveModule(specifier, installed.directory),
    catch: (cause) => new LoadError({ package: specifier, cause }),
  })
  return yield* importPackage(specifier, entrypoint)
})

const settingsKeys = Struct.keys(Provider.Settings.schema.fields)
const providerOnlyKeys = settingsKeys.filter((key) => !(key in Model.Settings.schema.fields))

/** The provider options: every settings key OpenCode doesn't read itself. */
export function nativeSettings(settings: Settings) {
  return Struct.omit(settings, settingsKeys)
}

/** Settings a model inherits from its provider. */
export function modelSettings(settings: Settings | undefined) {
  return settings && Struct.omit(settings, providerOnlyKeys)
}

const decodeTimeout = Schema.decodeUnknownOption(HttpTimeout)

/** Applied to `headerTimeout` when provider settings leave it unset or invalid. */
export const DEFAULT_TIMEOUT_MS = 300_000

/**
 * Replaces `DEFAULT_TIMEOUT_MS` for model families that can send no response headers for minutes: Gemini while it
 * thinks before a large tool call, and DeepSeek while a request waits in its queue.
 */
export const LONG_HEADER_TIMEOUT_MS = 600_000
const longHeaderFamilies = ["gemini", "deepseek"]

/**
 * Applied to `chunkTimeout` when provider settings leave it unset or invalid. Some providers, such as DeepSeek, have
 * specifically asked clients to allow at least 15 minutes, because their models can stream nothing for minutes while
 * they reason.
 */
export const DEFAULT_CHUNK_TIMEOUT_MS = 900_000

/** One timeout setting without a default; invalid values are dropped. */
export function timeout(value: unknown) {
  return Option.getOrUndefined(decodeTimeout(value))
}

/**
 * Request timeouts from provider settings, resolved for every route. `timeout` has no default. The model's catalog
 * `family` (`gemini-pro`, `deepseek-flash`, ...) picks the `headerTimeout` default.
 */
export function timeouts(settings: Readonly<Record<string, unknown>>, family?: string) {
  return {
    timeout: timeout(settings.timeout),
    headerTimeout:
      timeout(settings.headerTimeout) ??
      (longHeaderFamilies.some((prefix) => family?.startsWith(prefix)) ? LONG_HEADER_TIMEOUT_MS : DEFAULT_TIMEOUT_MS),
    chunkTimeout: timeout(settings.chunkTimeout) ?? DEFAULT_CHUNK_TIMEOUT_MS,
  }
}

const decodeEncoding = Schema.decodeUnknownOption(Provider.Encoding)

/** Request body encoding from provider or model settings; invalid values are dropped. */
export function encoding(settings: Readonly<Record<string, unknown>>) {
  return Option.getOrUndefined(decodeEncoding(settings.encoding))
}

const decodeTls = Schema.decodeUnknownOption(Provider.Tls)

/** Client certificate from provider settings. An empty `cert` or `key`, such as a missing `{file:}`, leaves it unset. */
export function tls(settings: Readonly<Record<string, unknown>>) {
  const value = Option.getOrUndefined(decodeTls(settings.tls))
  return value?.cert && value.key ? value : undefined
}

export const Request = Provider.Request
export type Request = Provider.Request

export const Compaction = Provider.Compaction
export type Compaction = Provider.Compaction

export const Cache = Provider.Cache
export type Cache = Provider.Cache

export const Transport = Provider.Transport
export type Transport = Provider.Transport

export const Settings = Provider.Settings
export type Settings = Provider.Settings

export const Info = Provider.Info
export type Info = Provider.Info

export type MutableInfo = DeepMutable<Info>

export { Event } from "@codevista/schema/provider"

/** Provider metadata owns its drafts; model definitions remain immutable inputs. */
export type Definition = {
  readonly provider: Info
  readonly models: ReadonlyMap<Model.ID, Model.Info>
  readonly sourceConnection?: IntegrationConnection.Info
}

export interface Editor {
  readonly list: () => readonly Definition[]
  readonly get: (providerID: ID) => Definition | undefined
  readonly add: (definition: {
    readonly info: Info
    readonly models: readonly Model.Info[]
    readonly sourceConnection?: IntegrationConnection.Info
  }) => void
  readonly update: (providerID: ID, update: (provider: MutableInfo) => void) => void
  readonly remove: (providerID: ID) => void
  readonly models: {
    readonly set: (providerID: ID, models: readonly Model.Info[]) => void
    readonly update: (providerID: ID, modelID: Model.ID, update: (model: DeepMutable<Model.Info>) => void) => void
    readonly remove: (providerID: ID, modelID: Model.ID) => void
  }
}

export interface Snapshot {
  readonly records: ReadonlyMap<ID, Definition>
  readonly available: readonly Definition[]
  readonly providers: readonly Info[]
}

export interface Interface extends State.Transformable<Editor> {
  readonly get: (providerID: ID) => Effect.Effect<Info | undefined>
  readonly all: () => Effect.Effect<readonly Info[]>
  readonly available: () => Effect.Effect<readonly Info[]>
  /** Internal definition/access snapshot; raw model inventories never cross the HTTP API. */
  readonly snapshot: () => Effect.Effect<Snapshot>
}

export class Service extends Context.Service<Service, Interface>()("@codevista/Provider") {}

// Every location references the same index for a shared immutable definition array.
const definitions = new WeakMap<readonly Model.Info[], Map<ID, ReadonlyMap<Model.ID, Model.Info>>>()
function index(providerID: ID, models: readonly Model.Info[]) {
  const indexes = definitions.get(models) ?? new Map<ID, ReadonlyMap<Model.ID, Model.Info>>()
  const cached = indexes.get(providerID)
  if (cached) return cached
  // Model shares these definitions without copying, so a foreign definition takes this provider's identity here.
  const result = freeze(
    new Map(models.map((model) => [model.id, model.providerID === providerID ? model : { ...model, providerID }])),
    true,
  )
  indexes.set(providerID, result)
  definitions.set(models, indexes)
  return result
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const integrations = yield* Integration.Service
    const location = yield* Location.Service
    const state = State.create<
      Map<
        ID,
        {
          provider: MutableInfo
          models: ReadonlyMap<Model.ID, Model.Info>
          sourceConnection?: IntegrationConnection.Info
        }
      >,
      Editor
    >({
      name: "provider",
      initial: () => new Map(),
      editor: (records) => {
        const maps = new WeakSet<ReadonlyMap<Model.ID, Model.Info>>()
        const models = new WeakSet<Model.Info>()
        const entry = (id: ID) => {
          const current = records.get(id)
          if (current) return current
          const added = { provider: Info.empty(id) as MutableInfo, models: new Map<Model.ID, Model.Info>() }
          records.set(id, added)
          maps.add(added.models)
          return added
        }
        const writable = (id: ID) => {
          const record = entry(id)
          if (maps.has(record.models)) return record.models as Map<Model.ID, Model.Info>
          const owned = new Map(record.models)
          record.models = owned
          maps.add(owned)
          return owned
        }
        return {
          list: () => Array.from(records.values()),
          get: (id) => records.get(id),
          add: (definition) => {
            records.set(definition.info.id, {
              provider: structuredClone(definition.info) as MutableInfo,
              models: index(definition.info.id, definition.models),
              sourceConnection: definition.sourceConnection,
            })
          },
          update: (id, update) => {
            const record = entry(id)
            update(record.provider)
            record.provider.id = id
            AISDKNative.rewrite(record.provider, {
              builtins: builtinPackages,
              specifier: record.provider.package,
              providerID: id,
              canonical: record.provider.canonical,
            })
          },
          remove: (id) => {
            records.delete(id)
          },
          models: {
            set: (id, values) => {
              entry(id).models = index(id, values)
            },
            update: (providerID, modelID, update) => {
              const record = entry(providerID)
              const target = writable(providerID)
              const current = target.get(modelID)
              const model = // An earlier add/set can publish and freeze an owned model within this fold.
                (
                  current && models.has(current) && !Object.isFrozen(current)
                    ? current
                    : current
                      ? structuredClone(current)
                      : Model.Info.default(providerID, modelID)
                ) as DeepMutable<Model.Info>
              update(model)
              model.id = modelID
              model.providerID = providerID
              AISDKNative.rewrite(model, {
                builtins: builtinPackages,
                specifier: model.package ?? record.provider.package,
                providerID,
                canonical: model.canonical ?? record.provider.canonical,
                modelID: model.modelID ?? modelID,
              })
              models.add(model)
              target.set(modelID, model)
            },
            remove: (providerID, modelID) => {
              if (!records.has(providerID)) return
              writable(providerID).delete(modelID)
            },
          },
        }
      },
      notify: () => notify,
    })
    // Registrations may outlive a borrowed service layer; their later disposal must
    // not query dependencies that have already closed.
    yield* Effect.addFinalizer(() => State.shutdown(state.reload()))
    let cached: { records: Snapshot["records"]; value: Snapshot } | undefined
    const snapshot = Effect.fn("Provider.snapshot")(function* () {
      while (true) {
        const revision = integrations.revision()
        const records = state.get()
        // Connection presence decides availability; resolving OAuth tokens belongs to execution.
        const connections = yield* integrations.list()
        // Either fold can disable a plugin that also contributed to the other domain.
        if (revision !== integrations.revision() || records !== state.get()) continue
        const byID = new Map(connections.map((integration) => [integration.id, integration]))
        const available = Array.from(records.values()).filter((record) => {
          if (record.provider.activation === "disabled") return false
          const integration = byID.get(record.provider.integrationID ?? Integration.ID.make(record.provider.id))
          // Never combine the previous account's discovered endpoints/models with a new connection.
          if (
            record.sourceConnection &&
            IntegrationConnection.key(record.sourceConnection) !==
              IntegrationConnection.key(integration?.connections[0])
          )
            return false
          if (record.provider.activation === "enabled") return true
          if (integration?.connections.length) return true
          return record.provider.integrationID === undefined && !integration
        })
        // A credential change that leaves the same definitions available is not a catalog change.
        if (
          cached?.records === records &&
          cached.value.available.length === available.length &&
          cached.value.available.every((record, index) => record === available[index])
        )
          return cached.value
        const value = freeze({ records, available, providers: available.map((record) => record.provider) }, true)
        cached = { records, value }
        return value
      }
    })
    let published: Snapshot | undefined
    const notify: Effect.Effect<void> = Effect.gen(function* () {
      const value = yield* snapshot()
      if (value === published) return
      published = value
      yield* bus.publish(
        Provider.Event.Updated,
        {},
        {
          location: { directory: location.directory, workspaceID: location.workspaceID },
        },
      )
    })
    yield* bus.subscribe([Integration.Event.Updated, Credential.Event.Switched]).pipe(
      Stream.runForEach(() => notify),
      Effect.forkScoped({ startImmediately: true }),
    )
    return Service.of({
      transform: state.transform,
      reload: state.reload,
      get: Effect.fn("Provider.get")((id) => Effect.sync(() => freeze(state.get().get(id)?.provider, true))),
      all: Effect.fn("Provider.all")(() =>
        Effect.sync(() => Array.from(state.get().values(), (record) => freeze(record.provider, true))),
      ),
      available: Effect.fn("Provider.available")(() => snapshot().pipe(Effect.map((value) => value.providers))),
      snapshot,
    })
  }),
)

export const node = makeLocationNode({ service: Service, layer, deps: [Bus.node, Integration.node, Location.node] })

const importPackage = Effect.fn("Provider.importPackage")(function* (
  specifier: string,
  entrypoint: string,
  load = () => importModule(entrypoint),
) {
  const module = yield* Effect.tryPromise({
    try: () => {
      const existing = packages.get(entrypoint)
      if (existing) return existing
      const loaded = load()
      packages.set(entrypoint, loaded)
      return loaded
    },
    catch: (cause) => new LoadError({ package: specifier, cause }),
  })
  if (typeof module !== "object" || module === null || typeof (module as { model?: unknown }).model !== "function") {
    return yield* new LoadError({
      package: specifier,
      cause: new Error(`Provider package ${specifier} does not export model(modelID, settings)`),
    })
  }
  return module as ProviderPackage.Definition
})
