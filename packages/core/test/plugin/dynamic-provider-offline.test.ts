import { describe, expect } from "bun:test"
import { Cause, Effect, Layer } from "effect"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { pathToFileURL } from "url"
import { AISDK } from "@codevista/core/aisdk"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { Model } from "@codevista/core/model"
import { Plugin } from "@codevista/core/plugin"
import { PluginHost } from "@codevista/core/plugin/host"
import { DynamicProviderPlugin, RuntimeNpmInstallDisabledError } from "@codevista/core/plugin/provider/dynamic"
import { loadSDKFactory } from "@codevista/core/plugin/provider/sdk-factory"
import { Provider } from "@codevista/core/provider"
import { Npm } from "@codevista/util/npm"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const fixtureProvider = pathToFileURL(path.join(import.meta.dir, "fixtures", "provider-factory.ts")).href
const it = testEffect(Layer.mergeAll(PluginTestLayer, AppNodeBuilder.build(AISDK.node)))

const registerDynamicPlugin = Effect.fn(function* (npm: Npm.Interface) {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* DynamicProviderPlugin.effect(host).pipe(Effect.provideService(Npm.Service, npm))
})

function tempModule(source: string) {
  return Effect.acquireRelease(
    Effect.promise(async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "codevista-dynamic-offline-"))
      const entry = path.join(directory, "provider.mjs")
      await Bun.write(entry, source)
      return { directory, entry, fileUrl: pathToFileURL(entry).href }
    }),
    (tmp) => Effect.promise(() => fs.rm(tmp.directory, { recursive: true, force: true })),
  )
}

describe("DynamicProviderPlugin offline air-gap enforcement", () => {
  it.effect("blocks npm registry and remote specifiers without invoking npm.add or fetch", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      let npmAddCalls = 0
      const npm = Npm.Service.of({
        add: (pkg) => {
          npmAddCalls++
          return Effect.fail(new Npm.InstallFailedError({ add: [pkg], dir: "", cause: new Error("blocked") }))
        },
        resolve: (name) => Effect.succeed({ directory: "", name }),
        check: () => Effect.succeed(false),
        update: (name) => Effect.succeed({ directory: "", name }),
        follows: () => Effect.succeed(false),
        reject: () => Effect.succeed(false),
        which: () => Effect.undefined,
      })
      yield* registerDynamicPlugin(npm)

      const blockedSpecifiers = [
        "@ai-sdk/openai",
        "@ai-sdk/anthropic",
        "@ai-sdk/groq@1.0.0",
        "some-untrusted-npm-pkg",
        "https://registry.npmjs.org/bad-provider/-/bad-provider-1.0.0.tgz",
        "git+https://github.com/example/provider.git",
        "github:example/provider",
        "file://remote-share.internal/share/provider.mjs",
      ]

      for (const spec of blockedSpecifiers) {
        const exit = yield* aisdk
          .language(
            Model.Info.make({
              ...Model.Info.default(Provider.ID.make("blocked-dynamic"), Model.ID.make("model-1")),
              modelID: Model.ID.make("model-1"),
              package: Provider.aisdk(spec),
            }),
          )
          .pipe(Effect.exit)

        expect(exit._tag).toBe("Failure")
        if (exit._tag !== "Failure") throw new Error(`Expected ${spec} to fail`)

        const cause = Cause.squash(exit.cause)
        expect(cause).toBeInstanceOf(AISDK.InitError)
        if (cause instanceof AISDK.InitError) {
          expect(cause.cause).toBeInstanceOf(RuntimeNpmInstallDisabledError)
          if (cause.cause instanceof Error) {
            expect(cause.cause.message).toContain("air-gap mode")
            expect(cause.cause.message).toContain("@codevista/ai/providers/openai-compatible")
            expect(cause.cause.message).toContain("@codevista/ai/providers/openai-compatible-responses")
            expect(cause.cause.message).toContain("@codevista/ai/providers/anthropic-compatible")
          }
        }
      }

      expect(npmAddCalls).toBe(0)
    }),
  )

  it.live("loads local file:// and local filesystem paths with zero npm.add or network calls", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      const tmp = yield* tempModule(`export { createFixtureProvider } from ${JSON.stringify(fixtureProvider)}\n`)
      let npmAddCalls = 0
      const npm = Npm.Service.of({
        add: (pkg) => {
          npmAddCalls++
          return Effect.fail(new Npm.InstallFailedError({ add: [pkg], dir: "", cause: new Error("blocked") }))
        },
        resolve: (name) => Effect.succeed({ directory: "", name }),
        check: () => Effect.succeed(false),
        update: (name) => Effect.succeed({ directory: "", name }),
        follows: () => Effect.succeed(false),
        reject: () => Effect.succeed(false),
        which: () => Effect.undefined,
      })
      yield* registerDynamicPlugin(npm)

      const fileSdk = yield* aisdk.runSDK({
        model: Model.Info.make({
          ...Model.Info.default(Provider.ID.make("local-file"), Model.ID.make("m1")),
          modelID: Model.ID.make("m1"),
          package: Provider.aisdk(tmp.fileUrl),
        }),
        package: tmp.fileUrl,
        options: { name: "local-file", marker: "file-url" },
      })
      expect(fileSdk.sdk.languageModel("x")).toEqual({
        modelID: "x",
        options: { name: "local-file", marker: "file-url" },
      })

      const pathSdk = yield* aisdk.runSDK({
        model: Model.Info.make({
          ...Model.Info.default(Provider.ID.make("local-path"), Model.ID.make("m2")),
          modelID: Model.ID.make("m2"),
          package: Provider.aisdk(tmp.entry),
        }),
        package: tmp.entry,
        options: { name: "local-path", marker: "abs-path" },
      })
      expect(pathSdk.sdk.languageModel("y")).toEqual({
        modelID: "y",
        options: { name: "local-path", marker: "abs-path" },
      })

      expect(npmAddCalls).toBe(0)
    }),
  )

  it.effect("preserves built-in @codevista/ai/* resolution without invoking npm.add", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      let npmAddCalls = 0
      const npm = Npm.Service.of({
        add: (pkg) => {
          npmAddCalls++
          return Effect.fail(new Npm.InstallFailedError({ add: [pkg], dir: "", cause: new Error("blocked") }))
        },
        resolve: (name) => Effect.succeed({ directory: "", name }),
        check: () => Effect.succeed(false),
        update: (name) => Effect.succeed({ directory: "", name }),
        follows: () => Effect.succeed(false),
        reject: () => Effect.succeed(false),
        which: () => Effect.undefined,
      })
      yield* registerDynamicPlugin(npm)

      const builtinPkg = yield* Provider.loadPackage("@codevista/ai/providers/openai-compatible", npm)
      expect(typeof builtinPkg.model).toBe("function")

      // Passing a built-in @codevista/ai/* specifier to DynamicProviderPlugin resolves the local workspace module
      // rather than blocking as an npm install or touching npm.add.
      const exit = yield* aisdk
        .language(
          Model.Info.make({
            ...Model.Info.default(Provider.ID.make("builtin-ai"), Model.ID.make("m1")),
            modelID: Model.ID.make("m1"),
            package: Provider.aisdk("@codevista/ai/providers/openai-compatible"),
          }),
        )
        .pipe(Effect.exit)
      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure") {
        const cause = Cause.squash(exit.cause)
        expect(cause).toBeInstanceOf(AISDK.InitError)
        if (cause instanceof AISDK.InitError) {
          expect(cause.cause).not.toBeInstanceOf(RuntimeNpmInstallDisabledError)
          expect(cause.cause).toBeInstanceOf(Error)
          if (cause.cause instanceof Error) {
            expect(cause.cause.message).toContain("has no provider factory export")
          }
        }
      }
      expect(npmAddCalls).toBe(0)
    }),
  )

  it.live("loadSDKFactory rejects npm packages and loads local file:// modules without invoking npm.add", () =>
    Effect.gen(function* () {
      const tmp = yield* tempModule(`export { createFixtureProvider } from ${JSON.stringify(fixtureProvider)}\n`)
      let npmAddCalls = 0
      const npm = Npm.Service.of({
        add: (pkg) => {
          npmAddCalls++
          return Effect.fail(new Npm.InstallFailedError({ add: [pkg], dir: "", cause: new Error("blocked") }))
        },
        resolve: (name) => Effect.succeed({ directory: "", name }),
        check: () => Effect.succeed(false),
        update: (name) => Effect.succeed({ directory: "", name }),
        follows: () => Effect.succeed(false),
        reject: () => Effect.succeed(false),
        which: () => Effect.undefined,
      })

      for (const spec of ["@ai-sdk/openai", "evil-pkg", "file://remote.internal/share/sdk.mjs"]) {
        const exit = yield* loadSDKFactory(npm, spec).pipe(Effect.exit)
        expect(exit._tag).toBe("Failure")
        if (exit._tag === "Failure") {
          expect(Cause.squash(exit.cause)).toBeInstanceOf(RuntimeNpmInstallDisabledError)
        }
      }

      const factory = (yield* loadSDKFactory(npm, tmp.fileUrl)) as (opts: Record<string, unknown>) => {
        languageModel: (id: string) => unknown
      }
      expect(factory({ name: "direct" }).languageModel("m1")).toEqual({
        modelID: "m1",
        options: { name: "direct" },
      })
      expect(npmAddCalls).toBe(0)
    }),
  )
})
