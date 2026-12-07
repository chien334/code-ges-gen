import path from "path"
import { pathToFileURL } from "url"
import { Effect } from "effect"
import { Npm } from "@codevista/util/npm"
import { importModule } from "@codevista/util/runtime-import"
import { RuntimeNpmInstallDisabledError } from "./dynamic.js"

export const loadSDKFactory = Effect.fnUntraced(function* (_npm: Npm.Interface, packageName: string) {
  const installedPath = yield* resolveOfflineSDKTarget(packageName)
  if (!installedPath) return yield* Effect.die(new RuntimeNpmInstallDisabledError(packageName))

  const mod = yield* Effect.promise(() => importModule(installedPath))
  if (typeof mod !== "object" || mod === null) {
    return yield* Effect.die(new Error(`Package ${packageName} did not resolve to a module object`))
  }
  const record = mod as Record<string, unknown>
  const match = Object.keys(record).find((name) => name.startsWith("create"))
  const factory = match ? record[match] : undefined
  if (typeof factory !== "function") {
    return yield* Effect.die(new Error(`Package ${packageName} has no provider factory export`))
  }
  return factory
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
