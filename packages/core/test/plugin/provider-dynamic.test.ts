import { Npm } from "@codevista/util/npm"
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
import { DynamicProviderPlugin } from "@codevista/core/plugin/provider/dynamic"
import { Provider } from "@codevista/core/provider"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const fixtureProvider = new URL("./fixtures/provider-factory.ts", import.meta.url).href
const it = testEffect(PluginTestLayer)
const itWithAISDK = testEffect(Layer.mergeAll(PluginTestLayer, AppNodeBuilder.build(AISDK.node)))

function npmPackage(directory = "") {
  return Npm.Service.of({
    add: (name) => Effect.succeed({ directory, name }),
    resolve: (name) => Effect.succeed({ directory, name }),
    check: () => Effect.succeed(false),
    update: (name) => Effect.succeed({ directory, name }),
    follows: () => Effect.succeed(false),
    reject: () => Effect.succeed(false),
    which: () => Effect.undefined,
  })
}

const addPlugin = Effect.fn(function* (npm?: Npm.Interface) {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* DynamicProviderPlugin.effect(host).pipe(Effect.provideService(Npm.Service, npm ?? (yield* Npm.Service)))
})

function tempPackage(source: string) {
  return Effect.acquireRelease(
    Effect.promise(async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-provider-dynamic-"))
      await Bun.write(path.join(directory, "provider.mjs"), source)
      await Bun.write(
        path.join(directory, "package.json"),
        JSON.stringify({ name: "fixture-provider", exports: "./provider.mjs" }),
      )
      return { directory }
    }),
    (tmp) => Effect.promise(() => fs.rm(tmp.directory, { recursive: true, force: true })),
  )
}

describe("DynamicProviderPlugin", () => {
  it.effect("creates an SDK from a provider factory export", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      yield* addPlugin()
      const result = yield* aisdk.runSDK({
        model: Model.Info.make({
          ...Model.Info.default(Provider.ID.make("custom"), Model.ID.make("test-model")),
          modelID: Model.ID.make("test-model"),
          package: Provider.aisdk(fixtureProvider),
        }),
        package: fixtureProvider,
        options: { name: "custom", marker: "dynamic" },
      })
      expect(result.sdk.options).toEqual({ marker: "dynamic", name: "custom" })
      expect(result.sdk.languageModel("x")).toEqual({ modelID: "x", options: { marker: "dynamic", name: "custom" } })
    }),
  )

  it.effect("does not override an SDK already supplied by an earlier plugin", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      const sdk = { marker: "existing" }
      yield* addPlugin()
      const result = yield* aisdk.runSDK({
        model: Model.Info.make({
          ...Model.Info.default(Provider.ID.make("custom"), Model.ID.make("test-model")),
          modelID: Model.ID.make("test-model"),
          package: Provider.aisdk(fixtureProvider),
        }),
        package: fixtureProvider,
        options: { name: "custom", marker: "dynamic" },
        sdk,
      })
      expect(result.sdk).toBe(sdk)
    }),
  )

  it.live("loads local file:// modules without invoking runtime npm installation", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      const tmp = yield* tempPackage(`export { createFixtureProvider } from ${JSON.stringify(fixtureProvider)}\n`)
      let npmCalls = 0
      const failingNpm = Npm.Service.of({
        ...npmPackage(tmp.directory),
        add: (name) => {
          npmCalls++
          return Effect.fail(new Npm.InstallFailedError({ add: [name], dir: "", cause: new Error("blocked") }))
        },
      })
      const moduleUrl = pathToFileURL(path.join(tmp.directory, "provider.mjs")).href
      yield* addPlugin(failingNpm)
      const result = yield* aisdk.runSDK({
        model: Model.Info.make({
          ...Model.Info.default(Provider.ID.make("local-provider"), Model.ID.make("test-model")),
          modelID: Model.ID.make("test-model"),
          package: Provider.aisdk(moduleUrl),
        }),
        package: moduleUrl,
        options: { name: "local-provider", marker: "local" },
      })
      expect(npmCalls).toBe(0)
      expect(result.sdk.languageModel("x")).toEqual({ modelID: "x", options: { marker: "local", name: "local-provider" } })
    }),
  )

  itWithAISDK.effect("wraps blocked npm package errors as AISDK init errors without calling npm.add", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      let npmCalls = 0
      const failingNpm = Npm.Service.of({
        ...npmPackage(),
        add: (name) => {
          npmCalls++
          return Effect.fail(new Npm.InstallFailedError({ add: [name], dir: "", cause: new Error("blocked") }))
        },
      })
      yield* addPlugin(failingNpm)
      const exit = yield* aisdk
        .language(
          Model.Info.make({
            ...Model.Info.default(Provider.ID.make("missing-entrypoint"), Model.ID.make("alias")),
            modelID: Model.ID.make("alias"),
            package: "aisdk:fixture-provider",
          }),
        )
        .pipe(Effect.exit)
      expect(npmCalls).toBe(0)
      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure") {
        const error = Cause.squash(exit.cause)
        expect(error).toBeInstanceOf(AISDK.InitError)
        if (error instanceof AISDK.InitError && error.cause instanceof Error) {
          expect(error.cause.message).toContain("air-gap mode")
        }
      }
    }),
  )

  itWithAISDK.effect("wraps dynamic import failures as AISDK init errors", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      yield* addPlugin()
      const exit = yield* aisdk
        .language(
          Model.Info.make({
            ...Model.Info.default(Provider.ID.make("bad-import"), Model.ID.make("alias")),
            modelID: Model.ID.make("alias"),
            package: "aisdk:file:///missing/provider-factory.js",
          }),
        )
        .pipe(Effect.exit)
      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure") expect(Cause.prettyErrors(exit.cause).join("\n")).toContain("AISDK.InitError")
    }),
  )

  itWithAISDK.live("wraps missing provider factory exports as AISDK init errors", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      const tmp = yield* tempPackage("export const notAProviderFactory = true\n")
      const moduleUrl = pathToFileURL(path.join(tmp.directory, "provider.mjs")).href
      yield* addPlugin()
      const exit = yield* aisdk
        .language(
          Model.Info.make({
            ...Model.Info.default(Provider.ID.make("missing-factory"), Model.ID.make("alias")),
            modelID: Model.ID.make("alias"),
            package: Provider.aisdk(moduleUrl),
          }),
        )
        .pipe(Effect.exit)
      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure") expect(Cause.prettyErrors(exit.cause).join("\n")).toContain("AISDK.InitError")
    }),
  )

  itWithAISDK.effect("uses the model modelID for the default language model", () =>
    Effect.gen(function* () {
      const aisdk = yield* AISDK.Service
      yield* addPlugin()
      const language = yield* aisdk.language(
        Model.Info.make({
          ...Model.Info.default(Provider.ID.make("custom"), Model.ID.make("alias")),
          modelID: Model.ID.make("test-model-api"),
          package: Provider.aisdk(fixtureProvider),
        }),
      )
      expect(language).toMatchObject({ modelID: "test-model-api", options: { name: "custom" } })
    }),
  )
})
