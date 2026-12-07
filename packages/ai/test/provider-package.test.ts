import { describe, expect, test } from "bun:test"
import { model as compatibleModel } from "@codevista/ai/providers/openai-compatible"
import { Effect } from "effect"
import { Api } from "../src/api.js"
import { ai, type LanguageModel } from "../src/effect.js"
import { Endpoint } from "../src/route/endpoint.js"

const configuration = (provider: string, message: string) =>
  expect.objectContaining({ _tag: "ProviderConfiguration", provider, message })

const failure = (selected: LanguageModel) => Effect.runPromise(Api.resolveBaseURL(selected).pipe(Effect.flip))

describe("provider package entrypoints", () => {
  test("maps OpenAI-compatible Chat settings onto the executable model", () => {
    const selected = compatibleModel("gpt-oss-120b", {
      apiKey: "fixture",
      baseURL: "https://api.example.test/v1",
      provider: "example",
      headers: { "x-application": "codevista" },
      body: { service_tier: "priority" },
      unrelatedInheritedSetting: true,
    })

    expect(String(selected.provider)).toBe("example")
    expect(selected.api.name).toBe("chat-completions")
    expect(selected.api).toMatchObject({ baseURL: "https://api.example.test/v1" })
    expect(selected.options?.http?.headers).toEqual({ "x-application": "codevista" })
    expect(selected.options?.http?.body).toEqual({ service_tier: "priority" })
    expect(selected.options?.native).toEqual({ unrelatedInheritedSetting: true })
  })

  test("maps OpenAI-compatible Responses settings onto the executable model", async () => {
    const OpenAICompatibleResponses = await import("@codevista/ai/providers/openai-compatible/responses")
    const selected = OpenAICompatibleResponses.model("custom-model", {
      apiKey: "fixture",
      baseURL: "https://responses.example.test/v1",
      provider: "example",
      headers: { "x-application": "codevista" },
      body: { service_tier: "priority" },
      reasoningEffort: "low",
      store: true,
    })

    expect(String(selected.provider)).toBe("example")
    expect(selected.api.name).toBe("responses")
    expect(selected.api).toMatchObject({
      baseURL: "https://responses.example.test/v1",
      path: "/responses",
    })
    expect(selected.options?.http?.headers).toEqual({ "x-application": "codevista" })
    expect(selected.options?.http?.body).toEqual({ service_tier: "priority" })
    expect(selected.options?.native).toEqual({
      reasoningEffort: "low",
      store: true,
      include: ["reasoning.encrypted_content"],
    })
  })

  test("maps Anthropic-compatible settings onto the executable model", async () => {
    const AnthropicCompatible = await import("@codevista/ai/providers/anthropic-compatible")
    const selected = AnthropicCompatible.model("compatible-model", {
      apiKey: "fixture",
      baseURL: "https://messages.example.test/v1",
      provider: "example",
      headers: { "x-application": "codevista" },
      body: { metadata: { user_id: "user_1" } },
      effort: "low",
    })

    expect(String(selected.provider)).toBe("example")
    expect(selected.api.name).toBe("messages")
    expect(selected.api.protocol.id).toBe("anthropic-messages")
    expect(selected.api.metadataKey).toBe("example")
    expect(selected.api).toMatchObject({
      baseURL: "https://messages.example.test/v1",
    })
    expect(
      Endpoint.render(selected.api, {
        request: ai.request({ model: selected, prompt: "Hello" }),
        body: {},
      }).toString(),
    ).toBe("https://messages.example.test/v1/messages")
    expect(selected.options?.http?.headers).toEqual({ "x-application": "codevista" })
    expect(selected.options?.http?.body).toEqual({ metadata: { user_id: "user_1" } })
    expect(selected.options?.native).toEqual({ effort: "low" })
  })

  test("requires an Anthropic-compatible base URL when the URL is read", async () => {
    const AnthropicCompatible = await import("@codevista/ai/providers/anthropic-compatible")
    // oxlint-disable-next-line no-restricted-globals -- This test intentionally bypasses static required-option checks.
    const selected = Reflect.apply(AnthropicCompatible.model, undefined, ["compatible-model", { apiKey: "fixture" }])
    expect(await failure(selected)).toEqual(
      configuration("anthropic-compatible", "Anthropic-compatible providers require a baseURL"),
    )
  })

  test("requires an OpenAI-compatible base URL when the URL is read", async () => {
    const OpenAICompatible = await import("@codevista/ai/providers/openai-compatible")
    // oxlint-disable-next-line no-restricted-globals -- This test intentionally bypasses static required-option checks.
    const selected = Reflect.apply(OpenAICompatible.model, undefined, ["compatible-model", { apiKey: "fixture" }])
    expect(await failure(selected)).toEqual(
      configuration("openai-compatible", "OpenAI-compatible providers require a baseURL"),
    )
  })

  test("rejects conflicting Anthropic-compatible auth settings when the URL is read", async () => {
    const AnthropicCompatible = await import("@codevista/ai/providers/anthropic-compatible")
    expect(
      await failure(
        // oxlint-disable-next-line no-restricted-globals -- This test intentionally passes a statically invalid option combination.
        Reflect.apply(AnthropicCompatible.model, undefined, [
          "compatible-model",
          {
            apiKey: "fixture",
            authToken: "token",
            baseURL: "https://messages.example.test/v1",
          },
        ]),
      ),
    ).toEqual(configuration("anthropic-compatible", "Anthropic-compatible apiKey cannot be combined with authToken"))
  })

  test("keeps the previous connection keys and ignores null overlays", () => {
    const selected = compatibleModel("llama-3.3-70b", {
      apiKey: "k",
      baseURL: "http://localhost:11434/v1",
      query: { q: "1" },
    })
    expect(selected.api.query).toBeUndefined()
    expect(selected.options?.native).toEqual({ query: { q: "1" } })
    const cleared = compatibleModel("llama-3.3-70b", {
      apiKey: "k",
      baseURL: "http://localhost:11434/v1",
      // oxlint-disable-next-line no-restricted-globals -- Tests runtime null tolerance from config files.
      headers: null as unknown as Record<string, string>,
      // oxlint-disable-next-line no-restricted-globals
      body: null as unknown as Record<string, unknown>,
    })
    expect(cleared.options?.http).toBeUndefined()
  })
})
