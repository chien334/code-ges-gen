import { describe, expect, test } from "bun:test"
import { AISDKNative } from "@codevista/core/aisdk-native"
import { Provider } from "@codevista/core/provider"

function map(
  packageName: string,
  settings: Readonly<Record<string, unknown>>,
  modelID = "test-model",
  providerID = "test-provider",
) {
  const target: {
    package?: string
    settings?: Record<string, unknown>
    headers?: Record<string, string>
    body?: Record<string, unknown>
  } = {
    package: `aisdk:${packageName}`,
    settings: { ...settings },
  }
  AISDKNative.rewrite(target, { builtins: Provider.builtinPackages, specifier: target.package, providerID, modelID })
  return target.package?.startsWith("aisdk:") ? undefined : target
}

describe("AISDKNative", () => {
  test.each([
    { specifier: "aisdk:constructor", providerID: "test-provider" },
    { specifier: "aisdk:toString", providerID: "test-provider" },
    { specifier: "aisdk:__proto__", providerID: "test-provider" },
    { specifier: "constructor", providerID: "test-provider" },
    { specifier: "aisdk:name", providerID: "constructor" },
    { specifier: "name", providerID: "constructor" },
    {
      specifier: "aisdk:@ai-sdk/openai",
      providerID: "toString",
      expected: "@codevista/ai/providers/openai-compatible/responses",
    },
    {
      specifier: "aisdk:@ai-sdk/openai-compatible",
      providerID: "toString",
      expected: "@codevista/ai/providers/openai-compatible",
    },
    {
      specifier: "aisdk:@ai-sdk/anthropic",
      providerID: "toString",
      expected: "@codevista/ai/providers/anthropic-compatible",
    },
  ])(
    "parses $specifier for $providerID without inherited package lookups",
    ({ specifier, providerID, expected = specifier }) => {
      const target: { package?: string; settings: Record<string, unknown> } = { package: specifier, settings: {} }
      AISDKNative.rewrite(target, { builtins: Provider.builtinPackages, specifier, providerID, modelID: "test-model" })
      expect(target.package).toBe(expected)
      if (AISDKNative.isAISDK(specifier)) {
        expect(AISDKNative.native(AISDKNative.packageName(specifier), { providerID })).toBe(
          expected === specifier ? undefined : expected,
        )
      }
    },
  )

  test("maps compatible AI SDK packages and request options to native providers", () => {
    expect(
      map("@ai-sdk/openai", {
        apiKey: "secret",
        baseURL: "https://example.com/v1",
        headers: { "x-test": "value" },
        extraBody: { custom: true },
        reasoningEffort: "xhigh",
      }),
    ).toEqual({
      package: "@codevista/ai/providers/openai-compatible/responses",
      settings: {
        apiKey: "secret",
        baseURL: "https://example.com/v1",
        reasoningEffort: "xhigh",
      },
      headers: { "x-test": "value" },
      body: { custom: true },
    })
    expect(map("@ai-sdk/openai-compatible", { baseURL: "https://example.com/v1", reasoningEffort: "high" })).toEqual({
      package: "@codevista/ai/providers/openai-compatible",
      settings: {
        baseURL: "https://example.com/v1",
        provider: "test-provider",
        reasoningEffort: "high",
      },
    })
    expect(
      map("@ai-sdk/anthropic", {
        authToken: "token",
        baseURL: "https://anthropic.example/v1",
        thinking: { type: "adaptive", display: "summarized" },
        effort: "high",
      }),
    ).toEqual({
      package: "@codevista/ai/providers/anthropic-compatible",
      settings: {
        authToken: "token",
        baseURL: "https://anthropic.example/v1",
        thinking: { type: "adaptive", display: "summarized" },
        effort: "high",
      },
    })
  })

  test("translates settings for every bundled native package named in config", () => {
    const rewrite = (specifier: string, settings: Record<string, unknown>, modelID = "test-model") => {
      const target: { package?: string; settings?: Record<string, unknown>; headers?: Record<string, string> } = {
        package: specifier,
        settings,
      }
      AISDKNative.rewrite(target, {
        builtins: Provider.builtinPackages,
        specifier,
        providerID: "test-provider",
        modelID,
      })
      return target
    }

    for (const specifier of Provider.builtinPackages)
      expect(rewrite(specifier, { headers: { "x-test": "value" } }).headers).toEqual({ "x-test": "value" })
  })
})
