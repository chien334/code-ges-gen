import { expect } from "bun:test"
import { Effect, Schema } from "effect"
import { ai, Message } from "../../src/effect.js"
import { OpenAIResponses } from "../../src/protocols/openai-responses.js"
import { Provider } from "../../src/provider.js"
import { openAIDefaultOptions, type OpenAIOptionsInput } from "../../src/providers/openai-options.js"
import { testEffect } from "../lib/effect.js"
import { dynamicResponse, fixedResponse } from "../lib/http.js"
import { sseEvents } from "../lib/sse.js"
import { generateResponse } from "../lib/response.js"

const responsesProvider = (id: string) =>
  Provider.make({
    id,
    baseURL: "https://api.openai.com/v1",
    auth: Provider.apiKey("OPENAI_API_KEY"),
    apis: { language: OpenAIResponses.api.with<OpenAIOptionsInput>({}) },
  })({ apiKey: "test" })
const openai = responsesProvider("openai")
const other = responsesProvider("other")

const checkpoint = { type: "compaction", id: "cmp_1", encrypted_content: "opaque" }
const response = sseEvents(
  { type: "response.output_item.done", item: checkpoint },
  {
    type: "response.completed",
    response: { id: "resp_1", output: [checkpoint], usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } },
  },
)

for (const model of [openai.model("gpt-5.3-codex")]) {
  testEffect(
    dynamicResponse(({ text, respond }) =>
      Effect.sync(() => {
        const body = JSON.parse(text)
        expect(body.context_management).toEqual([{ type: "compaction", compact_threshold: 100000 }])
        expect(body.store).toBe(false)
        if (body.input.length > 1) expect(body.input[1]).toEqual(checkpoint)
        return respond(response, { headers: { "content-type": "text/event-stream" } })
      }),
    ),
  ).effect(`${model.provider} compaction survives generation, serialization, and a second request`, () =>
    Effect.gen(function* () {
      const request = ai.request({
        model,
        prompt: "hello",
        native: { ...openAIDefaultOptions(model.id), contextManagement: [{ type: "compaction", compactThreshold: 100000 }] },
      })
      const first = yield* generateResponse(request)
      expect(first.message.content).toHaveLength(1)
      expect(first.message.content[0]?.type).toBe("compaction")
      expect(first.text).toBe("")
      const codec = Schema.fromJsonString(Message)
      const message = Schema.decodeSync(codec)(Schema.encodeSync(codec)(first.message))
      yield* ai.generate({ ...request, messages: [...request.messages, message, Message.user("continue")] })
      const rejected = yield* ai
        .generate({
          ...request,
          model: other.model("other-model"),
          native: {},
          messages: [message],
        })
        .pipe(Effect.flip)
      expect(rejected.reason._tag).toBe("InvalidRequest")
    }),
  )
}

testEffect(fixedResponse(sseEvents({ type: "response.completed", response: { output: [checkpoint] } }))).effect(
  "recovers compaction from the terminal output when item completion is absent",
  () =>
    Effect.gen(function* () {
      const result = yield* generateResponse(
        ai.request({ model: openai.model("gpt-5.3-codex"), prompt: "hello" }),
      )
      expect(result.message.content).toHaveLength(1)
      expect(result.message.content[0]?.type).toBe("compaction")
    }),
)

testEffect(
  fixedResponse(sseEvents({ type: "response.output_item.done", item: { type: "compaction", id: "cmp_bad" } })),
).effect("rejects incomplete compaction payloads without publishing a checkpoint", () =>
  Effect.gen(function* () {
    const error = yield* ai
      .generate(ai.request({ model: openai.model("gpt-5.3-codex"), prompt: "hello" }))
      .pipe(Effect.flip)
    expect(error.reason._tag).toBe("InvalidProviderOutput")
    expect(error.reason.body).toContain("cmp_bad")
  }),
)

const textItem = {
  type: "message",
  id: "msg_after",
  role: "assistant",
  content: [{ type: "output_text", text: "After checkpoint" }],
}

for (const completed of [false, true]) {
  testEffect(
    fixedResponse(
      sseEvents(
        { type: "response.output_item.added", output_index: 0, item: { type: "compaction", id: checkpoint.id } },
        ...(completed ? [{ type: "response.output_item.done", output_index: 0, item: checkpoint }] : []),
        { type: "response.output_item.added", output_index: 1, item: textItem },
        { type: "response.output_text.delta", output_index: 1, item_id: textItem.id, delta: "After checkpoint" },
        { type: "response.output_item.done", output_index: 1, item: textItem },
        { type: "response.completed", response: { id: "resp_1", output: [checkpoint, textItem] } },
      ),
    ),
  ).effect(completed ? "keeps streamed checkpoints before later text" : "rejects order-unsafe terminal recovery", () =>
    Effect.gen(function* () {
      const request = ai.request({
        model: openai.model("fixture"),
        prompt: "hello",
      })
      if (completed) {
        const response = yield* generateResponse(request)
        expect(response.message.content.map((part) => part.type)).toEqual(["compaction", "text"])
        return
      }
      const error = yield* ai.generate(request).pipe(Effect.flip)
      expect(error.reason._tag).toBe("InvalidProviderOutput")
      expect(error.message).toContain("Cannot recover a compaction checkpoint")
      expect(error.reason.body).toContain("response.completed")
      expect(error.reason.http?.status).toBe(200)
    }),
  )
}

testEffect(
  fixedResponse(
    sseEvents({
      type: "response.completed",
      response: { output: [{ type: "compaction", encrypted_content: "opaque" }] },
    }),
  ),
).effect("mints an id for terminal checkpoints that omit one", () =>
  Effect.gen(function* () {
    const response = yield* generateResponse(
      ai.request({ model: openai.model("fixture"), prompt: "hello" }),
    )
    const part = response.message.content[0]
    expect(part?.type).toBe("compaction")
    if (part?.type !== "compaction") return
    expect(part.id).toMatch(/^cmp_[0-9a-f]{32}$/)
    expect(part.encrypted).toBe("opaque")
  }),
)
