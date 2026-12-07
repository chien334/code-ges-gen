import path from "path"
import { pathToFileURL } from "url"
import { Effect } from "effect"
import { define } from "@codevista/plugin/effect/plugin"
import { importModule } from "@codevista/util/runtime-import"

export class RuntimeNpmInstallDisabledError extends Error {
  readonly _tag = "RuntimeNpmInstallDisabledError"
  readonly package: string

  constructor(packageName: string) {
    super(
      `Runtime npm package installation is disabled in CodeVista air-gap mode (blocked "${packageName}"). Use built-in @codevista/ai/providers/openai-compatible, @codevista/ai/providers/openai-compatible-responses, or @codevista/ai/providers/anthropic-compatible, or a pre-installed local workspace/file:// module instead.`,
    )
    this.name = "RuntimeNpmInstallDisabledError"
    this.package = packageName
  }
}

export const DynamicProviderPlugin = define({
  id: "opencode.provider.dynamic",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.aisdk.hook(
      "sdk",
      Effect.fn(function* (evt) {
        if (evt.sdk) return

        const target = yield* resolveOfflineSDKTarget(evt.package)
        if (!target) return yield* Effect.die(new RuntimeNpmInstallDisabledError(evt.package))

        const factory = yield* loadLocalSDKFactory(evt.package, target)
        evt.sdk = factory(evt.options)
      }),
    )
  }),
})

const resolveOfflineSDKTarget = Effect.fnUntraced(function* (packageName: string) {
  if (packageName.startsWith("file://")) {
    const parsed = URL.parse(packageName)
    if (!parsed || parsed.protocol !== "file:") return undefined
    if (parsed.hostname && parsed.hostname !== "localhost") return undefined
    return parsed.href
  }
  if (packageName.startsWith("@codevista/ai/")) {
    return yield* Effect.try({
      try: () => import.meta.resolve(packageName),
      catch: (cause) => cause,
    }).pipe(Effect.orDie)
  }
  if (path.isAbsolute(packageName) || packageName.startsWith("./") || packageName.startsWith("../")) {
    return pathToFileURL(path.resolve(packageName)).href
  }
  return undefined
})

const loadLocalSDKFactory = Effect.fnUntraced(function* (packageName: string, target: string) {
  const mod = yield* Effect.promise(() => importModule(target))
  if (typeof mod !== "object" || mod === null) {
    return yield* Effect.die(new Error(`Package ${packageName} did not resolve to a module object`))
  }
  const record = mod as Record<string, unknown>
  const match = Object.keys(record).find((name) => name.startsWith("create"))
  const factory = match ? record[match] : undefined
  if (typeof factory !== "function") {
    return yield* Effect.die(new Error(`Package ${packageName} has no provider factory export`))
  }
  return factory as (options: Record<string, unknown>) => unknown
})
