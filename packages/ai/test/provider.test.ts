import { describe, expect } from "bun:test"
import { ConfigProvider, Effect, Layer, Stream } from "effect"
import { Api } from "../src/api.js"
import { AI, ai, DecisionModel, ImageModel, LanguageModel } from "../src/effect.js"
import { OpenAIChat } from "../src/protocols/openai-chat.js"
import { OpenAIImages } from "../src/protocols/openai-images.js"
import { OpenAIResponses } from "../src/protocols/openai-responses.js"
import { SystemOne } from "../src/protocols/system-one.js"
import { Provider } from "../src/provider.js"
import { AnthropicCompatible } from "../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"
import { it } from "./lib/effect.js"
import { dynamicResponse, observe, type Call } from "./lib/http.js"

const local = Provider.make({
  id: "local",
  baseURL: "https://local.test/v1",
  auth: Provider.apiKey("LOCAL_API_KEY"),
  apis: {
    language: [OpenAIChat.api, OpenAIResponses.api.with({ baseURL: "https://responses.test/v1", metadataKey: "open" })],
    image: OpenAIImages.api,
    decision: SystemOne.api,
  },
})

const withEnv = (env: Record<string, string>) => Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))

// Every request is answered with a 400, so a case only reads what was sent.
const sent = (effect: Effect.Effect<unknown, unknown, AI.Service>) =>
  Effect.gen(function* () {
    const calls: Array<Call> = []
    yield* effect.pipe(
      Effect.exit,
      Effect.provide(
        AI.layer.pipe(
          Layer.provide(
            dynamicResponse((input) => observe(calls, input).pipe(Effect.as(input.respond("{}", { status: 400 })))),
          ),
        ),
      ),
    )
    return calls
  })

describe("Provider.make", () => {
  it.effect("builds models on the first language API unless one is named", () =>
    Effect.sync(() => {
      const provider = local()
      expect(String(provider.id)).toBe("local")
      const chat = provider.model("m")
      expect(chat).toBeInstanceOf(LanguageModel)
      expect(chat.api.name).toBe("chat-completions")
      expect(chat.api.baseURL).toBe("https://local.test/v1")
      expect(chat.api.metadataKey).toBe("local")
      const responses = provider.model("m", { api: "responses" })
      expect(responses.api.baseURL).toBe("https://responses.test/v1")
      expect(responses.api.metadataKey).toBe("open")
      expect(provider.model("m", { api: "openai-images" })).toBeInstanceOf(ImageModel)
      expect(provider.model("m", { api: "system-one" })).toBeInstanceOf(DecisionModel)
    }),
  )

  it.effect("sends connection settings and provider options", () =>
    Effect.gen(function* () {
      const model = local({
        apiKey: "fixture",
        baseURL: "https://override.test/v1",
        headers: { "x-source": "test" },
        body: { extra: true },
        native: { user: "someone", query: { v: "2" } },
      }).model("m", { api: "responses" })
      expect(model.api.baseURL).toBe("https://override.test/v1")
      expect(model.options).toMatchObject({
        http: { headers: { "x-source": "test" }, body: { extra: true } },
        // As before, `query` is not a connection setting.
        native: { user: "someone", query: { v: "2" } },
      })
      const calls = yield* sent(ai.generate(ai.request({ model, prompt: "hi" })))
      expect(calls[0]?.url).toBe("https://override.test/v1/responses")
      expect(calls[0]?.headers.get("authorization")).toBe("Bearer fixture")
      expect(calls[0]?.headers.get("x-source")).toBe("test")
    }),
  )

  it.effect("sends every other package settings key as a provider option", () =>
    Effect.sync(() => {
      const model = Provider.entrypoint(local)("m", { user: "someone", providerOptions: { query: { v: "2" } } })
      expect(model.options).toMatchObject({ native: { user: "someone", query: { v: "2" } } })
    }),
  )

  it.effect("reads the API key from the environment when a request is sent", () =>
    Effect.gen(function* () {
      const model = local().model("m")
      const fromEnv = yield* sent(ai.generate(ai.request({ model, prompt: "hi" }))).pipe(
        withEnv({ LOCAL_API_KEY: "from-env" }),
      )
      expect(fromEnv[0]?.headers.get("authorization")).toBe("Bearer from-env")
      const keyless = yield* sent(ai.generate(ai.request({ model: local({ apiKey: false }).model("m"), prompt: "hi" })))
      expect(keyless[0]?.headers.get("authorization")).toBeNull()
      const missing = yield* ai
        .generate(ai.request({ model, prompt: "hi" }))
        .pipe(
          withEnv({}),
          Effect.provide(AI.layer.pipe(Layer.provide(dynamicResponse(() => Effect.die("no request"))))),
          Effect.flip,
        )
      expect(missing.reason).toMatchObject({ _tag: "Authentication", message: "LOCAL_API_KEY is not set" })
    }),
  )

  it.effect("carries an API's compaction operations into its models", () =>
    Effect.sync(() => {
      expect(local().model("m", { api: "responses" }).api.compact).toBe(OpenAIResponses.api.compact)
      expect(local().model("m").api.compact).toBeUndefined()
    }),
  )

  it.effect("names a model's API in errors", () =>
    Effect.gen(function* () {
      const error = yield* ai
        .compact(ai.request({ model: local().model("m"), prompt: "hi" }) as never)
        .pipe(
          Effect.provide(AI.layer.pipe(Layer.provide(dynamicResponse(() => Effect.die("no request"))))),
          Effect.flip,
        )
      expect(error.message).toBe("local/chat-completions does not support explicit compaction")
    }),
  )
})

describe("compatible providers", () => {
  it.effect("resolve baseURL from settings and apply provider identity", () =>
    Effect.gen(function* () {
      const compat = OpenAICompatible.openaiCompatible({
        provider: "ollama",
        baseURL: "http://localhost:11434/v1",
        apiKey: false,
      }).model("llama3.2")
      expect(String(compat.provider)).toBe("ollama")
      expect((yield* Api.resolveBaseURL(compat)).baseURL).toBe("http://localhost:11434/v1")

      const anthropic = AnthropicCompatible.anthropicCompatible({
        provider: "local-anthropic",
        baseURL: "http://localhost:8080/v1",
        apiKey: "test",
      }).model("claude-local")
      expect(String(anthropic.provider)).toBe("local-anthropic")
      expect((yield* Api.resolveBaseURL(anthropic)).baseURL).toBe("http://localhost:8080/v1")
    }),
  )
})

describe("Api.make on a provider", () => {
  it.effect("streams a custom API's events", () =>
    Effect.gen(function* () {
      const echo = Provider.make({
        id: "echo",
        apis: {
          language: Api.make({
            name: "echo",
            kind: "language",
            stream: () => Stream.make({ type: "finish", reason: "stop" } as const),
          }),
        },
      })
      const response = yield* ai
        .generate(ai.request({ model: echo().model("m"), prompt: "hi" }))
        .pipe(Effect.provide(AI.layer.pipe(Layer.provide(dynamicResponse(() => Effect.die("no request"))))))
      expect(response.finish.reason).toBe("stop")
    }),
  )
})
