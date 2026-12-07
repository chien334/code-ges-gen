export * as AISDKNative from "./aisdk-native.js"

import { Effect, Option, Schema, Struct } from "effect"
import { isRecord } from "@codevista/util/record"
import type { Provider } from "./provider.js"

export const AISDK_PREFIX = "aisdk:"
export const SAP_AI_CORE_PACKAGES: readonly string[] = []
export const isAISDK = (value: string | undefined): value is string => value?.startsWith(AISDK_PREFIX) ?? false
export const aisdk = (value: string) => (isAISDK(value) ? value : `${AISDK_PREFIX}${value}`)
const LEGACY_OPENCODE_SCOPE = ["@", "opencode/"].join("")

export function packageName(value: string): string
export function packageName(value: undefined): undefined
export function packageName(value: string | undefined): string | undefined
export function packageName(value: string | undefined) {
  // Native provider entrypoints can persist in user configuration across the npm scope migration.
  if (value?.startsWith("@opencode-ai/ai/")) return value.replace("@opencode-ai/", "@codevista/")
  if (value?.startsWith(`${LEGACY_OPENCODE_SCOPE}ai/`)) return value.replace(LEGACY_OPENCODE_SCOPE, "@codevista/")
  if (value === undefined || !isAISDK(value)) return value
  return value.slice(AISDK_PREFIX.length)
}

type Json = Schema.Schema.Type<typeof Schema.Json>
const JsonRecord = Schema.Record(Schema.String, Schema.Json)
const decodeJsonRecord = Schema.decodeUnknownSync(JsonRecord)

export function mergeOverlay(
  base: Readonly<Record<string, unknown>> | undefined,
  overlay: Readonly<Record<string, unknown>> | undefined,
): Record<string, Json> | undefined {
  if (base === undefined) return overlay && decodeJsonRecord({ ...overlay })
  if (overlay === undefined) return decodeJsonRecord({ ...base })
  return decodeJsonRecord(mergeRecord(base, overlay))
}

function mergeRecord(
  base: Readonly<Record<string, unknown>>,
  overlay: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    new Set([...Object.keys(base), ...Object.keys(overlay)]).values().map((key): [string, unknown] => {
      const left = base[key]
      const right = overlay[key]
      if (right === undefined) return [key, left]
      if (isRecord(left) && isRecord(right)) return [key, mergeRecord(left, right)]
      return [key, right]
    }),
  )
}

export function mergeHeaders(
  base: Readonly<Record<string, string>> | undefined,
  overlay: Readonly<Record<string, string>> | undefined,
) {
  if (base === undefined) return overlay && { ...overlay }
  if (overlay === undefined) return { ...base }
  return Object.fromEntries(
    [...Object.entries(base), ...Object.entries(overlay)]
      .reduce((result, entry) => {
        result.set(entry[0].toLowerCase(), entry)
        return result
      }, new Map<string, [string, string]>())
      .values(),
  )
}

type Overlays = {
  settings?: Provider.Settings
  headers?: Record<string, string>
  body?: Record<string, unknown>
}

type Target<ID extends string> = Overlays & {
  package?: string
  variants?: (Overlays & { id: ID })[]
}

type Context = {
  readonly providerID: string
  readonly canonical?: string
  readonly modelID?: string
  readonly shape?: "responses" | "completions"
}

export function rewrite<ID extends string>(
  target: Target<ID>,
  input: Context & { readonly specifier: string | undefined; readonly builtins: ReadonlySet<string> },
) {
  if (input.specifier === undefined) return
  const settings = decode(target.settings ?? {})
  const replacement = resolve(input.specifier, { ...input, builtins: input.builtins })
  if (!replacement) return
  const translated = options(settings)
  if (target.package !== undefined || replacement !== input.specifier) target.package = replacement
  // Without `provider`, the native compatible package reports every AI SDK-mapped host as `openai-compatible`.
  const identity =
    replacement === "@codevista/ai/providers/openai-compatible" && !input.builtins.has(input.specifier)
      ? { provider: input.canonical ?? input.providerID }
      : {}
  target.settings = target.settings === undefined ? undefined : { ...translated.settings, ...identity }
  target.headers = mergeHeaders(translated.headers, target.headers)
  target.body = mergeOverlay(translated.body, target.body)
  target.variants = target.variants?.map((variant) => {
    const overlay = options(decode(variant.settings ?? {}))
    const headers = mergeHeaders(overlay.headers, variant.headers)
    const body = mergeOverlay(overlay.body, variant.body)
    return {
      id: variant.id,
      ...(variant.settings === undefined ? {} : { settings: overlay.settings }),
      ...(headers === undefined ? {} : { headers }),
      ...(body === undefined ? {} : { body }),
    }
  })
}

const PACKAGES: Readonly<Record<string, string>> = {
  "@ai-sdk/anthropic": "@codevista/ai/providers/anthropic-compatible",
  "@ai-sdk/openai": "@codevista/ai/providers/openai-compatible/responses",
  "@ai-sdk/openai-compatible": "@codevista/ai/providers/openai-compatible",
}

export function native(npm: string, _context?: Context & { readonly settings?: Provider.Settings }): string | undefined {
  return Object.hasOwn(PACKAGES, npm) ? PACKAGES[npm] : undefined
}

function resolve(specifier: string, context: { readonly builtins: ReadonlySet<string> }): string | undefined {
  const npm = packageName(specifier)
  if (isAISDK(specifier) || Object.hasOwn(PACKAGES, npm)) return native(npm)
  return context.builtins.has(npm) ? npm : undefined
}

type Overlay = {
  readonly settings: Provider.Settings
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: Readonly<Record<string, unknown>>
}

function options(settings: Legacy): Overlay {
  const kept = Struct.omit(settings, ["headers", "extraBody", "useCompletionUrls"])
  return {
    settings: kept,
    ...(settings.headers === undefined ? {} : { headers: settings.headers }),
    ...(settings.extraBody === undefined ? {} : { body: settings.extraBody }),
  }
}

const lenient = <S extends Schema.Top>(schema: S) =>
  Schema.optional(Schema.UndefinedOr(schema).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(undefined)))))

const Legacy = Schema.StructWithRest(
  Schema.Struct({
    headers: lenient(Schema.Record(Schema.String, Schema.String)),
    extraBody: lenient(Schema.Record(Schema.String, Schema.Unknown)),
    useCompletionUrls: lenient(Schema.Boolean),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)
type Legacy = typeof Legacy.Type
const decode = Schema.decodeUnknownSync(Legacy)
