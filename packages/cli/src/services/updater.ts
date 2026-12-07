import { Global } from "@codevista/util/global"
import { AppProcess } from "@codevista/util/process"
import { CODEVISTA_ARTIFACT, CODEVISTA_CHANNEL, CODEVISTA_VERSION } from "../version"
import { Context, Duration, Effect, FileSystem, Layer, Option, Schema } from "effect"
import { ChildProcess } from "effect/process"
import { parse, type ParseError } from "jsonc-parser"
import path from "node:path"
import { stripVTControlCharacters } from "node:util"
import { RetainedImage } from "./retained-image"
import { action, parseReleaseVersion, type Policy } from "./updater-action"
import { errorMessage } from "../util/error"

export const methods = ["curl", "npm", "pnpm", "bun", "yarn", "vp", "brew", "winget"] as const

export type Method = (typeof methods)[number]
export type RunResult = { readonly type: "available" | "installed"; readonly version: string }
export type CheckResult = RunResult | { readonly type: "unavailable"; readonly message: string }

export const OFFLINE_MESSAGE =
  "Online self-updates are disabled in CodeVista local-only mode. Install updated offline packages per docs/offline-install.md."

export class UpgradeError extends Error {
  readonly title: string
  readonly detail: string
  readonly command?: string
  readonly retry: string

  constructor(
    input: {
      readonly title: string
      readonly detail: string
      readonly command?: string
      readonly retry: string
    },
    options?: ErrorOptions,
  ) {
    super(input.detail, options)
    this.name = "UpgradeError"
    this.title = input.title
    this.detail = input.detail
    this.command = input.command
    this.retry = input.retry
  }
}

const decodeVpPackages = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.Struct({ name: Schema.String }))),
)

const wingetPackage = "Anomaly.OpenCode"
const wingetArgs = [
  "--id",
  wingetPackage,
  "--exact",
  "--source",
  "winget",
  "--accept-source-agreements",
  "--disable-interactivity",
]

function conciseDetail(input: string) {
  const lines = stripVTControlCharacters(input)
    .trim()
    .replaceAll("\r", "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
  const tail = lines.slice(-12).join("\n")
  const clipped = tail.length > 2_000
  const detail = clipped ? `…${tail.slice(-1_999)}` : tail
  if (!detail) return
  if (lines.length <= 12 && !clipped) return detail
  return `${detail}\n\nOutput shortened to the last 12 lines.`
}

function errorDetail(cause: unknown): string {
  if (cause instanceof AppProcess.AppProcessError) {
    const stderr = conciseDetail(cause.stderr ?? "")
    if (stderr) return stderr
    if (cause.cause !== undefined) return errorDetail(cause.cause)
    return cause.message
  }
  if (cause instanceof Error) {
    const detail = cause.cause === undefined ? undefined : errorDetail(cause.cause)
    if (!detail || detail === cause.message) return cause.message
    return `${cause.message}: ${detail}`
  }
  return errorMessage(cause)
}

function resultDetail(result: { code: number; stdout: string; stderr: string }) {
  return (
    conciseDetail(result.stderr) ??
    conciseDetail(result.stdout) ??
    `The command exited with code ${result.code} without any error output.`
  )
}

function offlineUpgradeError() {
  return new UpgradeError({
    title: "Online self-updates are disabled",
    detail: OFFLINE_MESSAGE,
    retry: "Install updated offline packages per docs/offline-install.md.",
  })
}

export interface Interface {
  readonly run: (onInstall?: (version: string) => void) => Effect.Effect<RunResult | undefined>
  readonly check: () => Effect.Effect<CheckResult | undefined, Error>
  readonly apply: (version: string) => Effect.Effect<void, Error>
  readonly method: () => Effect.Effect<Method | undefined>
  /** Explains how to update a copy that Volta or mise manages, which `method` leaves undetected. */
  readonly managed: (version?: string) => Effect.Effect<UpgradeError | undefined, Error>
  readonly latest: (method?: Method) => Effect.Effect<string, Error>
  readonly upgrade: (method: Method, version: string) => Effect.Effect<void, Error>
  readonly removal: (
    method: Method,
  ) => { readonly command: ReadonlyArray<string>; readonly run: Effect.Effect<void, Error> } | undefined
}

export class Service extends Context.Service<Service, Interface>()("@codevista/cli/Updater") {}

export function decodePolicy(text: string): Policy | undefined {
  const errors: ParseError[] = []
  const input: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof input !== "object" || input === null) return
  if ("update" in input) {
    const value = input.update
    if (value === "disable" || value === "notify" || value === "auto") return value
    return
  }
  if (!("autoupdate" in input)) return
  if (input.autoupdate === false) return "disable"
  if (input.autoupdate === "notify") return "notify"
  if (input.autoupdate === true) return "auto"
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const global = yield* Global.Service
  const appProcess = yield* AppProcess.Service
  const channel = CODEVISTA_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")
  const executable = yield* fs.realPath(process.execPath).pipe(Effect.orElseSucceed(() => process.execPath))
  const installedPackage = yield* Effect.gen(function* () {
    const directory = path.dirname(path.dirname(executable))
    const manifest: { name: string; bin?: Record<string, string> } = yield* fs
      .readFileString(path.join(directory, "package.json"))
      .pipe(Effect.flatMap((text) => Effect.try(() => JSON.parse(text))))
    if (!/^@(?:codevista|opencode(?:-ai)?)\/cli(?:-node)?$/.test(manifest.name)) return
    if (Object.values(manifest.bin ?? {}).some((bin) => path.resolve(directory, bin) === executable))
      return manifest.name
  }).pipe(Effect.orElseSucceed(() => undefined))
  const installedFormula = ["opencode", "opencode-beta", "opencode-v2"].find((name) =>
    executable.includes(`${path.sep}Cellar${path.sep}${name}${path.sep}`),
  )
  const installedWinget = /[\\/]winget[\\/]packages[\\/]anomaly\.opencode_/i.test(executable)
  const installedOwner = !installedPackage
    ? undefined
    : /[\\/]tools[\\/]image[\\/]packages[\\/]/.test(executable)
      ? { name: "Volta", command: "volta install " }
      : /[\\/]installs[\\/]npm-[^\\/]+[\\/]/.test(executable)
        ? { name: "mise", command: "mise use -g npm:" }
        : undefined
  const packageDirectory = path.dirname(path.dirname(executable))
  const npmPackageDirectory = installedPackage ? path.join("/lib/node_modules", installedPackage) : undefined
  const npmPrefix =
    npmPackageDirectory &&
    !installedOwner &&
    process.platform !== "win32" &&
    packageDirectory.endsWith(npmPackageDirectory)
      ? packageDirectory.slice(0, -npmPackageDirectory.length) || undefined
      : undefined
  const npmPrefixArgs = npmPrefix ? ["--prefix", npmPrefix] : []
  const npmBin = npmPrefix ? path.join(npmPrefix, "bin") : undefined
  const prefixNpm =
    npmBin && (yield* fs.exists(path.join(npmBin, "npm")).pipe(Effect.orElseSucceed(() => false)))
      ? path.join(npmBin, "npm")
      : undefined
  const npm = prefixNpm ?? "npm"

  const exec = Effect.fnUntraced(function* (command: string[], timeout: Duration.Input = "30 seconds") {
    const options =
      command[0] === prefixNpm
        ? { env: { PATH: [npmBin, process.env.PATH].filter(Boolean).join(path.delimiter) }, extendEnv: true }
        : undefined
    return yield* appProcess
      .run(ChildProcess.make(command[0], command.slice(1), options), {
        timeout,
        maxOutputBytes: 100_000,
        maxErrorBytes: 100_000,
      })
      .pipe(
        Effect.map((result) => ({
          code: result.exitCode,
          stdout: result.stdout.toString("utf8"),
          stderr: result.stderr.toString("utf8"),
        })),
      )
  })

  const curlPath = path.resolve(
    global.home,
    ".codevista",
    "bin",
    process.platform === "win32" ? "codevista.exe" : "codevista",
  )
  const curlBinary = yield* fs.realPath(curlPath).pipe(Effect.orElseSucceed(() => curlPath))

  const method = Effect.fnUntraced(function* () {
    if (executable === curlBinary) return "curl"
    if (installedFormula) return "brew"
    if (installedWinget) return "winget"
    if (!installedPackage || installedOwner) return

    const parts = executable.toLowerCase().split(path.sep).map((part) => part.replace(/^\./, ""))
    const checks: Array<{ method: Method; command: string[] }> = [
      { method: "npm", command: [npm, "list", "-g", "--depth=0", ...npmPrefixArgs, installedPackage] },
      { method: "pnpm", command: ["pnpm", "list", "-g", "--depth=0", installedPackage] },
      { method: "bun", command: ["bun", "pm", "ls", "-g"] },
      { method: "yarn", command: ["yarn", "global", "list"] },
      { method: "vp", command: ["vp", "list", "-g", "--json", installedPackage] },
    ]
    checks.sort((a, b) => Number(parts.includes(b.method)) - Number(parts.includes(a.method)))
    const results = yield* Effect.forEach(
      checks,
      (check) =>
        exec(check.command).pipe(
          Effect.orElseSucceed(() => ({ code: 1, stdout: "", stderr: "" })),
          Effect.map((result) => ({ check, result })),
        ),
      { concurrency: "unbounded" },
    )
    return results.find((result) => {
      if (result.check.method !== "vp") return result.result.stdout.includes(installedPackage)
      return Option.exists(decodeVpPackages(result.result.stdout), (packages) =>
        packages.some((item) => item.name === installedPackage),
      )
    })?.check.method
  })

  const retaining = <A, E, R>(selected: Method, effect: Effect.Effect<A, E, R>, directory = global.cache) => {
    if (process.platform !== "win32" || selected === "brew") return effect
    const owned =
      selected === "curl"
        ? executable === curlBinary
        : selected === "winget"
          ? installedWinget
          : installedPackage !== undefined
    if (!owned) return effect
    return Effect.scoped(RetainedImage.retain(directory, "upgrade").pipe(Effect.andThen(effect))).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
    )
  }

  const removalCommand = (selected: Method) => {
    if (selected === "winget") return ["winget", "uninstall", ...wingetArgs]
    if (selected === "curl" || selected === "brew" || !installedPackage) return undefined
    const commands = {
      npm: [npm, "uninstall", "--global", ...npmPrefixArgs, installedPackage],
      pnpm: ["pnpm", "remove", "--global", installedPackage],
      bun: ["bun", "remove", "--global", installedPackage],
      yarn: ["yarn", "global", "remove", installedPackage],
      vp: ["vp", "uninstall", "-g", installedPackage],
    }
    return commands[selected]
  }

  const removal = (selected: Method) => {
    const command = removalCommand(selected)
    if (!command) return undefined
    return {
      command,
      run: retaining(
        selected,
        exec(command, "5 minutes").pipe(
          Effect.flatMap((result) => (result.code === 0 ? Effect.void : Effect.fail(new Error(resultDetail(result))))),
        ),
        global.tmp,
      ),
    }
  }

  const mirrorRelease = Effect.fnUntraced(function* (mirror: string, selected?: Method) {
    const distribution = selected === "brew" ? "homebrew" : "npm"
    const base = mirror.replace(/\/+$/, "")
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(
          `${base}/${encodeURIComponent(channel)}/${encodeURIComponent(CODEVISTA_ARTIFACT)}/${distribution}?current=${encodeURIComponent(CODEVISTA_VERSION)}`,
          {
            signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
          },
        ),
      catch: (cause) =>
        new UpgradeError(
          {
            title: "Could not check for CodeVista updates",
            detail: errorDetail(cause),
            retry: "Check your internal update mirror configuration.",
          },
          { cause },
        ),
    })
    if (!response.ok)
      return yield* Effect.fail(
        new UpgradeError({
          title: "Could not check for CodeVista updates",
          detail: `The update mirror returned HTTP ${response.status}.`,
          retry: "Check your internal update mirror configuration.",
        }),
      )
    const data: { version?: string } = yield* Effect.tryPromise({
      try: () => response.json(),
      catch: (cause) =>
        new UpgradeError(
          {
            title: "Could not read the CodeVista update information",
            detail: errorDetail(cause),
            retry: "Check your internal update mirror configuration.",
          },
          { cause },
        ),
    })
    if (!data.version || !parseReleaseVersion(data.version))
      return yield* Effect.fail(
        new UpgradeError({
          title: "Could not read the CodeVista update information",
          detail: "The update mirror returned incomplete release information.",
          retry: "Check your internal update mirror configuration.",
        }),
      )
    return data.version
  })

  const latest = Effect.fnUntraced(function* (selected?: Method) {
    const mirror = process.env.CODEVISTA_UPDATE_URL?.trim()
    if (!mirror) return yield* Effect.fail(offlineUpgradeError())
    return yield* mirrorRelease(mirror, selected)
  })

  const managed = Effect.fnUntraced(function* (_input?: string) {
    return undefined as UpgradeError | undefined
  })

  const upgrade = Effect.fnUntraced(function* (_method: Method, _input: string) {
    return yield* Effect.fail(offlineUpgradeError())
  })

  const apply = Effect.fn("cli.updater.apply")(function* (_version: string) {
    return yield* Effect.fail(new Error(OFFLINE_MESSAGE))
  })

  const check = Effect.fn("cli.updater.check")(function* () {
    const mirror = process.env.CODEVISTA_UPDATE_URL?.trim()
    if (!mirror)
      return {
        type: "unavailable" as const,
        message: OFFLINE_MESSAGE,
      }
    const version = yield* mirrorRelease(mirror, yield* method())
    if (action(CODEVISTA_VERSION, version, "auto") === "none") return undefined
    return { type: "available" as const, version }
  })

  const run = Effect.fn("cli.updater.run")(function* (_onInstall: (version: string) => void = () => {}) {
    yield* Effect.logInfo("update check skipped", { reason: "local-only" })
    return undefined as RunResult | undefined
  })

  return Service.of({ run, check, apply, method, managed, latest, upgrade, removal })
})

export const layer = Layer.effect(Service, make)

export * as Updater from "./updater"
export { action, type Action, type Policy } from "./updater-action"
