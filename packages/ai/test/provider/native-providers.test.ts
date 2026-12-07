import { describe, expect, test } from "bun:test"
import { AnthropicCompatible } from "../../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../../src/providers/openai-compatible.js"
import { OpenAICompatibleResponses } from "../../src/providers/openai-compatible-responses.js"

describe("compatible provider metadata namespaces", () => {
  test("assigns provider-owned metadata namespaces across compatible APIs", () => {
    const providers = [
      [
        AnthropicCompatible.anthropicCompatible({ baseURL: "https://example.test/v1", provider: "minimax" }).model(
          "model",
        ),
        "minimax",
      ],
      [
        OpenAICompatible.openaiCompatible({ baseURL: "https://example.test/v1", provider: "custom" }).model("model"),
        "custom",
      ],
      [
        OpenAICompatibleResponses.openaiCompatibleResponses({
          baseURL: "https://example.test/v1",
          provider: "custom",
        }).model("model"),
        "custom",
      ],
    ] as const

    for (const [model, key] of providers) expect(model.api.metadataKey).toBe(key)
  })
})
