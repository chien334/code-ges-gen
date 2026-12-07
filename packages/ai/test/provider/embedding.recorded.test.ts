import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { ai, type EmbeddingModel, type EmbeddingOptions } from "../../src/effect.js"
import { OpenAICompatible } from "../../src/providers/openai-compatible.js"
import { recordedTests } from "../recorded-test.js"

const values = ["The invoice was charged twice.", "Refund the duplicate payment."]

const openai = recordedTests({
  prefix: "openai-embedding",
  provider: "openai",
  protocol: "openai-embeddings",
  requires: ["OPENAI_API_KEY"],
  metadata: { model: "text-embedding-3-small" },
})

describe("Embedding recorded", () => {
  openai.effect("embeds text with requested dimensions", () =>
    assertEmbedding(
      OpenAICompatible.openaiCompatible({
        provider: "openai",
        baseURL: "https://api.openai.com/v1",
        apiKey: process.env.OPENAI_API_KEY ?? "fixture",
      }).model("text-embedding-3-small", {
        api: "openai-embeddings",
      }),
    ),
  )
})

const assertEmbedding = <Options extends EmbeddingOptions>(model: EmbeddingModel<Options>) =>
  Effect.gen(function* () {
    const response = yield* ai.embedding.generate({ model, values, dimensions: 256, inputType: "document" })
    expect(response.embeddings).toHaveLength(2)
    for (const vector of response.embeddings) expect(vector).toHaveLength(256)
    expect(response.embeddings[0]).not.toEqual(response.embeddings[1])
    expect(response.usage?.inputTokens).toBeGreaterThan(0)
    return response
  })
