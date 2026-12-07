import { NodeServices } from "@effect/platform-node"
import { Global } from "@codevista/util/global"
import { AppProcess } from "@codevista/util/process"
import { expect, spyOn } from "bun:test"
import { Effect, Exit, FileSystem, Redacted, Stream } from "effect"
import { ChildProcessSpawner } from "effect/process"
import path from "node:path"
import { Updater } from "../src/services/updater"
import { testEffect } from "../../core/test/lib/effect"

const it = testEffect(NodeServices.layer)

function fixture(
  respond: (command: {
    readonly command: string
    readonly args: ReadonlyArray<string>
  }) => Partial<AppProcess.RunResult> & {
    error?: AppProcess.AppProcessError
  } = () => ({}),
  name = "@codevista/cli",
) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "opencode-updater-" })
    const execPath = process.execPath
    const modules = path.join(root, "lib", "node_modules")
    const executable = path.join(modules, ...name.split("/"), "bin", "codevista")
    yield* fs.makeDirectory(path.dirname(executable), { recursive: true })
    yield* fs.writeFileString(executable, "binary")
    yield* fs.writeFileString(
      path.join(modules, ...name.split("/"), "package.json"),
      JSON.stringify({ name, bin: { codevista: "bin/codevista" } }),
    )
    const requests: string[] = []
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        spyOn(globalThis, "fetch").mockImplementation(
          Object.assign(
            async (input: string | URL | Request) => {
              const url = input instanceof Request ? input.url : input.toString()
              requests.push(url)
              return Response.json({ version: "2.3.4" })
            },
            { preconnect: fetch.preconnect },
          ),
        ),
      ),
      (request) => Effect.sync(() => request.mockRestore()),
    )
    const global = Global.make({
      home: path.join(root, "home"),
      data: path.join(root, "data"),
      cache: path.join(root, "cache"),
      config: path.join(root, "config"),
      state: path.join(root, "state"),
      tmp: path.join(root, "tmp"),
      bin: path.join(root, "bin"),
      log: path.join(root, "log"),
      repos: path.join(root, "repos"),
    })
    const commands: string[][] = []
    const updater = yield* Updater.Service.pipe(
      Effect.provide(Updater.layer),
      Effect.provideService(Global.Service, global),
      Effect.provideService(FileSystem.FileSystem, {
        ...fs,
        realPath: (target) => (target === execPath ? Effect.succeed(executable) : fs.realPath(target)),
      }),
      Effect.provideService(AppProcess.Service, {
        ...spawner,
        run: (command) => {
          if (command._tag !== "StandardCommand") return Effect.die(new Error("expected StandardCommand"))
          const args = command.args.map((arg) => (Redacted.isRedacted(arg) ? Redacted.value(arg) : arg))
          commands.push([command.command, ...args])
          const reply = respond({ command: command.command, args })
          if (reply.error) return Effect.fail(reply.error)
          return Effect.succeed({
            command: command.command,
            exitCode: reply.exitCode ?? 0,
            stdout: reply.stdout ?? Buffer.alloc(0),
            stderr: reply.stderr ?? Buffer.alloc(0),
            stdoutTruncated: false,
            stderrTruncated: false,
          })
        },
        runStream: () => Stream.empty,
      }),
    )
    return { updater, commands, requests }
  })
}

it.live("skips background update checks without making network requests", () =>
  Effect.gen(function* () {
    const test = yield* fixture()
    expect(yield* test.updater.run()).toBeUndefined()
    expect(test.requests).toEqual([])
  }),
)

it.live("reports updates unavailable in local-only mode without making network requests", () =>
  Effect.gen(function* () {
    const test = yield* fixture()
    const result = yield* test.updater.check()
    expect(result).toEqual({
      type: "unavailable",
      message: Updater.OFFLINE_MESSAGE,
    })
    expect(test.requests).toEqual([])
  }),
)

it.live("fails latest, upgrade, and apply cleanly in local-only mode", () =>
  Effect.gen(function* () {
    const test = yield* fixture()
    const latestExit = yield* Effect.exit(test.updater.latest("npm"))
    expect(Exit.isFailure(latestExit)).toBe(true)
    const upgradeExit = yield* Effect.exit(test.updater.upgrade("npm", "2.3.4"))
    expect(Exit.isFailure(upgradeExit)).toBe(true)
    const applyExit = yield* Effect.exit(test.updater.apply("2.3.4"))
    expect(Exit.isFailure(applyExit)).toBe(true)
    expect(test.requests).toEqual([])
    expect(test.commands).toEqual([])
  }),
)

it.live("still detects local package manager installation method and removal command", () =>
  Effect.gen(function* () {
    const test = yield* fixture((command) =>
      command.command === "yarn"
        ? { stdout: Buffer.from("@codevista/cli@2.3.4") }
        : { error: new AppProcess.AppProcessError({ command: command.command }) },
    )
    expect(yield* test.updater.method()).toBe("yarn")
    expect(test.updater.removal("yarn")?.command).toEqual(["yarn", "global", "remove", "@codevista/cli"])
  }),
)
