import { expect } from "bun:test"
import { Effect } from "effect"
import { ai, Message } from "../../src/effect.js"
import { OpenAIResponses } from "../../src/protocols/openai-responses.js"
import { Provider } from "../../src/provider.js"
import { OpenResponses } from "../../src/protocols/open-responses.js"
import { it } from "../lib/effect.js"

const openai = Provider.make({
  id: "openai",
  baseURL: "https://api.openai.com/v1",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  apis: { language: OpenAIResponses.api },
})({ apiKey: "test" })

it.effect("conversation lowering excludes generation settings and tool definitions", () =>
  Effect.gen(function* () {
    const body = yield* OpenResponses.lowerConversation(
      ai.request({
        model: openai.model("fixture"),
        system: "Keep the context",
        messages: [Message.user("hello"), Message.assistant("hi")],
        maxTokens: 100,
        temperature: 0.5,
        native: { store: false },
        tools: [{ name: "unsupported", description: "Generation only", inputSchema: {}, native: { unsupported: {} } }],
      }),
      { id: "open-responses", name: "Open Responses" },
    )
    expect(body).toEqual({
      model: "fixture",
      input: [
        { type: "message", role: "developer", content: "Keep the context" },
        { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] },
        { type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "hi" }] },
      ],
    })
  }),
)
