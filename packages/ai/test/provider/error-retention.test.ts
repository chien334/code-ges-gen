import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { ai } from "../../src/effect.js"
import { OpenAIResponses } from "../../src/protocols/openai-responses.js"
import { Provider } from "../../src/provider.js"
import { AnthropicCompatible } from "../../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../../src/providers/openai-compatible.js"
import { it } from "../lib/effect.js"
import { fixedResponse } from "../lib/http.js"
import { sseEvents } from "../lib/sse.js"

describe("provider error retention", () => {
  const options = { apiKey: "test", baseURL: "https://provider.test" }
  const anthropic = AnthropicCompatible.anthropicCompatible({ ...options, provider: "anthropic" })
  const openaiChat = OpenAICompatible.openaiCompatible({ ...options, provider: "openai" })
  const openaiResponses = Provider.make({
    id: "openai",
    baseURL: options.baseURL,
    auth: Provider.apiKey("OPENAI_API_KEY"),
    apis: { language: OpenAIResponses.api },
  })(options)
  const cases = [
    {
      name: "Anthropic",
      model: anthropic.model("claude"),
      event: { type: "error", error: { type: "rate_limit_error", message: "Slow down", details: { opaque: [1, 2] } } },
    },
    {
      name: "OpenAI Chat",
      model: openaiChat.model("gpt"),
      event: { error: { code: "rate_limit_exceeded", message: "Slow down", details: { opaque: [1, 2] } } },
    },
    {
      name: "OpenAI Responses",
      model: openaiResponses.model("gpt"),
      event: {
        type: "response.failed",
        response: {
          id: "resp_error",
          error: { code: "rate_limit_exceeded", message: "Slow down", details: { opaque: [1, 2] } },
          opaque: { upstream: true },
        },
      },
    },
  ]

  for (const entry of cases) {
    it.effect(`retains the complete ${entry.name} event and HTTP context`, () =>
      Effect.gen(function* () {
        const body = JSON.stringify({ ...entry.event, trace: { opaque: "outer" } })
        const error = yield* ai.generate(ai.request({ model: entry.model, prompt: "hello" })).pipe(
          Effect.provide(
            fixedResponse(sseEvents(body), {
              headers: { "content-type": "text/event-stream", "x-provider-trace": "trace-1" },
            }),
          ),
          Effect.flip,
        )
        expect(error.message).toContain("Slow down")
        expect(error.reason._tag).toBe("RateLimit")
        expect(error.reason.body).toBe(body)
        expect(error.reason.http).toMatchObject({ status: 200, headers: { "x-provider-trace": "trace-1" } })
        expect(error.reason.http?.url).toStartWith("https://provider.test/")
        expect(error.reason.cause).toBeUndefined()
        expect(error.cause).toBe(error.reason)
      }),
    )
  }

  it.effect("retains malformed provider frames and the original decode cause", () =>
    Effect.gen(function* () {
      const body = '{"type":"error","error":{"message":42,"opaque":{"nested":true}},"trace":"outer"}'
      const error = yield* ai
        .generate(ai.request({ model: anthropic.model("claude"), prompt: "hello" }))
        .pipe(Effect.provide(fixedResponse(sseEvents(body))), Effect.flip)
      expect(error.reason._tag).toBe("InvalidProviderOutput")
      expect(error.reason.body).toBe(body)
      expect(error.reason.cause).toBeInstanceOf(Error)
      expect(error.reason.http?.status).toBe(200)
    }),
  )

  it.effect("retains the HTTP response context when a channel falls back", () =>
    Effect.gen(function* () {
      const body = '{"type":"error","error":{"code":"rate_limit_exceeded","message":"Slow down","extra":42}}'
      const error = yield* ai
        .generate(ai.request({ model: openaiResponses.model("gpt"), prompt: "hello" }), {
          webSocket: {
            execute: (exchange) => Effect.succeed({ frames: exchange.fallback(), complete: Effect.void }),
          },
        })
        .pipe(
          Effect.provide(fixedResponse(sseEvents(body), { headers: { "x-provider-trace": "fallback-1" } })),
          Effect.flip,
        )

      expect(error.reason._tag).toBe("RateLimit")
      expect(error.reason.body).toBe(body)
      expect(error.reason.http).toMatchObject({
        url: "https://provider.test/responses",
        status: 200,
        headers: { "x-provider-trace": "fallback-1" },
      })
    }),
  )
})
