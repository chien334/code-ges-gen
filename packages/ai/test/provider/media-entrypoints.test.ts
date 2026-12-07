import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import {
  AI,
  ai,
  type AIService,
  type DecisionModel,
  type EmbeddingModel,
  type ImageModel,
} from "../../src/effect.js"
import { it } from "../lib/effect.js"
import { dynamicResponse, observe, type Call } from "../lib/http.js"

const shared = { headers: { "x-test": "yes" }, body: { extra: true } }

const record = (calls: Array<Call>) =>
  dynamicResponse((input) => observe(calls, input).pipe(Effect.as(input.respond("{}", { status: 400 }))))

const sentImage = (model: ImageModel) =>
  Effect.gen(function* () {
    const calls: Array<Call> = []
    yield* ai.image
      .generate({ model, prompt: "A red circle" })
      .pipe(Effect.exit, Effect.provide(AI.layer.pipe(Layer.provide(record(calls)))))
    return calls
  })

const sentDecision = (model: DecisionModel) =>
  Effect.gen(function* () {
    const calls: Array<Call> = []
    yield* ai.decision
      .generate({
        model,
        input: [{ type: "text", text: "The sky is red." }],
        questions: [{ name: "red", type: "predicate", instructions: "Is the sky red?" }],
      })
      .pipe(Effect.exit, Effect.provide(AI.layer.pipe(Layer.provide(record(calls)))))
    return calls
  })

const sentEmbedding = (model: EmbeddingModel) =>
  Effect.gen(function* () {
    const calls: Array<Call> = []
    yield* ai.embedding
      .generate({ model, values: ["The sky is red."] })
      .pipe(Effect.exit, Effect.provide(AI.layer.pipe(Layer.provide(record(calls)))))
    return calls
  })

interface Case<Model> {
  readonly name: string
  readonly load: () => Promise<Model>
  readonly url: string
  readonly auth: readonly [string, string]
  readonly provider?: string
}

const expectRequest = (
  calls: ReadonlyArray<Call>,
  model: ImageModel | DecisionModel | EmbeddingModel,
  entry: Case<unknown>,
) => {
  expect(calls).toHaveLength(1)
  const call = calls[0]
  expect(call.url).toBe(entry.url)
  expect(call.headers.get(entry.auth[0])).toBe(entry.auth[1])
  expect(call.headers.get("x-test")).toBe("yes")
  const body = JSON.parse(call.body)
  expect(body.extra).toBe(true)
  expect(body.model).toBe(model.id)
  if (entry.provider) expect<string>(model.provider).toBe(entry.provider)
}

const images: ReadonlyArray<Case<ImageModel>> = [
  {
    name: "openai-compatible",
    load: async () => {
      const { model } = await import("@codevista/ai/providers/openai-compatible/images")
      return model("qwen-image", {
        ...shared,
        apiKey: "regolo-key",
        baseURL: "https://api.regolo.test/v1",
        provider: "regolo-ai",
      })
    },
    url: "https://api.regolo.test/v1/images/generations",
    auth: ["authorization", "Bearer regolo-key"],
    provider: "regolo-ai",
  },
]

const decisions: ReadonlyArray<Case<DecisionModel>> = [
  {
    name: "openai-compatible",
    load: async () => {
      const { model } = await import("@codevista/ai/providers/openai-compatible/decisions")
      return model("clef-flash", {
        ...shared,
        apiKey: "local-key",
        baseURL: "http://127.0.0.1:1234/v1",
        provider: "lmstudio",
      })
    },
    url: "http://127.0.0.1:1234/v1/systemone",
    auth: ["authorization", "Bearer local-key"],
    provider: "lmstudio",
  },
]

const embeddings: ReadonlyArray<Case<EmbeddingModel>> = [
  {
    name: "openai-compatible",
    load: async () => {
      const { model } = await import("@codevista/ai/providers/openai-compatible/embeddings")
      return model("nvidia/nemotron-3.5-embed-1b", {
        ...shared,
        apiKey: "nvidia-key",
        baseURL: "https://integrate.api.nvidia.test/v1",
        provider: "nvidia",
      })
    },
    url: "https://integrate.api.nvidia.test/v1/embeddings",
    auth: ["authorization", "Bearer nvidia-key"],
    provider: "nvidia",
  },
]

describe("image entrypoints", () => {
  for (const entry of images)
    it.effect(`providers/${entry.name}/images sends a configured request`, () =>
      Effect.gen(function* () {
        const model = yield* Effect.promise(entry.load)
        expectRequest(yield* sentImage(model), model, entry)
      }),
    )
})

describe("decision entrypoints", () => {
  for (const entry of decisions)
    it.effect(`providers/${entry.name}/decisions sends a configured request`, () =>
      Effect.gen(function* () {
        const model = yield* Effect.promise(entry.load)
        expectRequest(yield* sentDecision(model), model, entry)
      }),
    )
})

describe("embedding entrypoints", () => {
  for (const entry of embeddings)
    it.effect(`providers/${entry.name}/embeddings sends a configured request`, () =>
      Effect.gen(function* () {
        const model = yield* Effect.promise(entry.load)
        expectRequest(yield* sentEmbedding(model), model, entry)
      }),
    )
})

describe("openai-compatible without a baseURL", () => {
  const untyped = <Model>(model: (modelID: string, settings: never) => Model, modelID: string): Model =>
    // oxlint-disable-next-line no-restricted-globals -- Config JSON reaches package entrypoints untyped.
    Reflect.apply(model, undefined, [modelID, { ...shared, apiKey: "compatible-key" }])
  const cases: ReadonlyArray<readonly [string, Effect.Effect<unknown, unknown, AIService>]> = [
    [
      "chat",
      Effect.promise(() => import("@codevista/ai/providers/openai-compatible")).pipe(
        Effect.flatMap((entry) => ai.generate({ model: untyped(entry.model, "chat-model"), prompt: "Hello" })),
      ),
    ],
    [
      "images",
      Effect.promise(() => import("@codevista/ai/providers/openai-compatible/images")).pipe(
        Effect.flatMap((entry) =>
          ai.image.generate({ model: untyped(entry.model, "gpt-image-2"), prompt: "A red circle" }),
        ),
      ),
    ],
    [
      "embeddings",
      Effect.promise(() => import("@codevista/ai/providers/openai-compatible/embeddings")).pipe(
        Effect.flatMap((entry) =>
          ai.embedding.generate({ model: untyped(entry.model, "text-embedding-3-small"), values: ["The sky is red."] }),
        ),
      ),
    ],
    [
      "decisions",
      Effect.promise(() => import("@codevista/ai/providers/openai-compatible/decisions")).pipe(
        Effect.flatMap((entry) =>
          ai.decision.generate({
            model: untyped(entry.model, "jev"),
            input: [{ type: "text", text: "The sky is red." }],
            questions: [{ name: "red", type: "predicate", instructions: "Is the sky red?" }],
          }),
        ),
      ),
    ],
  ]
  for (const [kind, send] of cases)
    it.effect(`${kind} fails without sending a request`, () =>
      Effect.gen(function* () {
        const calls: Array<Call> = []
        const error = yield* send.pipe(Effect.flip, Effect.provide(AI.layer.pipe(Layer.provide(record(calls)))))
        expect(calls).toHaveLength(0)
        expect(String(error)).toContain("OpenAI-compatible providers require a baseURL")
      }),
    )
})
