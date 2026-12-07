import { expect } from "bun:test"
import { Effect, Schema } from "effect"
import { ai, Media, Message } from "../../src/effect.js"
import { OpenAIResponses } from "../../src/protocols/openai-responses.js"
import { Provider } from "../../src/provider.js"
import { OpenAICompatibleResponses } from "../../src/providers/openai-compatible-responses.js"
import { compileRequest } from "../../src/route/client.js"
import { it } from "../lib/effect.js"

const openai = Provider.make({
  id: "openai",
  baseURL: "https://api.openai.com/v1",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  apis: { language: OpenAIResponses.api },
})({ apiKey: "test" })

for (const model of [
  openai.model("fixture"),
  OpenAICompatibleResponses.openaiCompatibleResponses({
    apiKey: "test",
    baseURL: "https://responses.example.test/v1",
  }).model("fixture"),
]) {
  it.effect(`${model.provider} preserves image detail through message serialization and lowering`, () =>
    Effect.gen(function* () {
      const details = [undefined, "low", "high", "auto"]
      const message = Message.user(
        details.map((detail) => ({
          type: "media",
          media: Media.url("https://example.com/image.png", { mediaType: "image/png" }),
          providerMetadata:
            detail === undefined ? undefined : { [model.api.metadataKey ?? model.provider]: { detail } },
        })),
      )
      const codec = Schema.fromJsonString(Message)
      const prepared = yield* compileRequest(
        ai.request({
          model,
          messages: [Schema.decodeSync(codec)(Schema.encodeSync(codec)(message))],
        }),
      )
      expect(prepared.body.input[0].content).toEqual(
        details.map((detail) => ({
          type: "input_image",
          image_url: "https://example.com/image.png",
          detail,
        })),
      )
    }),
  )
}

it.effect("rejects malformed image detail instead of silently discarding it", () =>
  Effect.gen(function* () {
    const error = yield* compileRequest(
      ai.request({
        model: openai.model("fixture"),
        messages: [
          Message.user({
            type: "media",
            media: Media.url("https://example.com/image.png", { mediaType: "image/png" }),
            providerMetadata: { openai: { detail: 42 } },
          }),
        ],
      }),
    ).pipe(Effect.flip)
    expect(error.reason._tag).toBe("InvalidRequest")
  }),
)
