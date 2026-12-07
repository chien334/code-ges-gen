import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Cause, Effect } from "effect"
import { RuntimeNpmInstallDisabledError } from "@codevista/core/plugin/provider/dynamic"
import { Provider } from "@codevista/core/provider"
import { Npm } from "@codevista/util/npm"

describe("Provider", () => {
  test("bundles every native provider entrypoint that exports model()", async () => {
    const manifest = await Bun.file(path.join(import.meta.dir, "../../ai/package.json")).json()
    const entrypoints = await Promise.all(
      Object.keys(manifest.exports)
        .filter((key) => key.startsWith("./providers/"))
        .map(async (key) => {
          const specifier = `@codevista/ai${key.slice(1)}`
          const module = await import(specifier)
          return typeof module.model === "function" ? specifier : undefined
        }),
    )
    const packages = entrypoints.filter((specifier) => specifier !== undefined).toSorted()

    expect(packages.filter((specifier) => !Provider.builtinPackages.has(specifier))).toEqual([])
    expect(Array.from(Provider.builtinPackages).toSorted()).toEqual(packages)
    for (const specifier of packages) {
      const loaded = await Effect.runPromise(Provider.loadPackage(specifier))
      expect(loaded.model).toBeFunction()
    }
  })

  test("loads every @codevista/ai entrypoint the bundled models.dev snapshot names", async () => {
    const manifest = await Bun.file(path.join(import.meta.dir, "../../ai/package.json")).json()
    const snapshot: Record<
      string,
      { models?: Record<string, { api?: Record<string, { sdk?: { opencodeai?: string } }> }> }
    > = await Bun.file(path.join(import.meta.dir, "../src/models-dev/snapshot.txt")).json()
    const specifiers = new Set(
      Object.values(snapshot)
        .flatMap((provider) => Object.values(provider.models ?? {}))
        // A transcription model's `transcriptions` API names the entrypoint its caller loads, not a Provider package.
        .flatMap((model) =>
          Object.entries(model.api ?? {}).flatMap(([name, api]) => (name === "transcriptions" ? [] : [api])),
        )
        .map((api) => Provider.packageName(api.sdk?.opencodeai))
        .filter((specifier): specifier is string => specifier?.startsWith("@codevista/ai/") === true),
    )
    // `@codevista/ai` exports only local-compatible providers and no protocol entrypoints; cloud providers from the
    // unstripped models.dev snapshot are skipped until CV-16 empties it.
    const protocolOnly = new Set(["@codevista/ai/protocols/openai-decisions"])
    const compatible = [...specifiers].filter(
      (specifier) => !protocolOnly.has(specifier) && `.${specifier.slice("@codevista/ai".length)}` in manifest.exports,
    )

    if (Object.keys(snapshot).length > 0) expect(compatible.length).toBeGreaterThan(0)
    expect(compatible.filter((specifier) => !Provider.builtinPackages.has(specifier))).toEqual([])
  })

  test("keeps loading the hyphenated provider paths existing configs reference", async () => {
    for (const name of ["openai-compatible-responses"]) {
      const specifier = `@codevista/ai/providers/${name}`
      expect(Provider.builtinPackages.has(specifier)).toBe(true)
      const loaded = await Effect.runPromise(Provider.loadPackage(specifier))
      expect(loaded.model).toBeFunction()
    }
  })

  test("passes flat settings to native packages without Core settings", () => {
    expect(
      Provider.nativeSettings({
        apiKey: "secret",
        reasoningEffort: "high",
        chunkTimeout: 1000,
        compaction: { type: "native" },
        cache: { ttl: "1h" },
        encoding: "gzip",
        transport: "websocket",
      }),
    ).toEqual({
      apiKey: "secret",
      reasoningEffort: "high",
    })
  })

  test("inherits shared and loose settings without provider-only policies", () => {
    expect(
      Provider.modelSettings({
        timeout: 60_000,
        chunkTimeout: 30_000,
        transport: "websocket",
        compaction: { type: "native" },
        reasoningEffort: "high",
      }),
    ).toEqual({
      compaction: { type: "native" },
      reasoningEffort: "high",
    })
  })

  test("blocks unbundled npm packages and remote file:// URLs without calling npm.add", async () => {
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

    for (const specifier of [
      "unbundled-third-party-provider",
      "aisdk:@ai-sdk/openai",
      "https://registry.npmjs.org/evil/-/evil-1.0.0.tgz",
      "file://remote-host.internal/share/provider.mjs",
    ]) {
      const exit = await Effect.runPromise(Provider.loadPackage(specifier, npm).pipe(Effect.exit))
      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure") {
        const err = Cause.squash(exit.cause)
        expect(err).toBeInstanceOf(Provider.LoadError)
        if (err instanceof Provider.LoadError) {
          expect(err.cause).toBeInstanceOf(RuntimeNpmInstallDisabledError)
        }
      }
    }

    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "codevista-provider-offline-"))
    try {
      const localFile = path.join(tmp, "local-provider.mjs")
      await Bun.write(localFile, "export function model(id) { return { id } }\n")
      const loaded = await Effect.runPromise(Provider.loadPackage(pathToFileURL(localFile).href, npm))
      expect(loaded.model).toBeFunction()
    } finally {
      await fs.rm(tmp, { recursive: true, force: true })
    }

    expect(npmAddCalls).toBe(0)
  })
})
