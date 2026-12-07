import { describe, expect } from "bun:test"
import { Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect"
import * as TestClock from "effect/testing/TestClock"
import { AI, ai, type AIError, LanguageModel, Media, Message } from "../src/effect.js"
import { Api } from "../src/api.js"
import { Auth } from "../src/route/auth.js"
import { RequestExecutor } from "../src/route/executor.js"
import { MediaProtocol } from "../src/route/media-protocol.js"
import { mergeTransport } from "../src/schema/index.js"
import { Provider } from "../src/provider.js"
import { OpenAIChat } from "../src/protocols/openai-chat.js"
import { OpenAIDecisions } from "../src/protocols/openai-decisions.js"
import { OpenAIEmbeddings } from "../src/protocols/openai-embeddings.js"
import { OpenAIImages } from "../src/protocols/openai-images.js"
import { OpenAIResponses } from "../src/protocols/openai-responses.js"
import { SpeechModel, SpeechResponse } from "../src/speech.js"
import { TranscriptionModel, TranscriptionResponse } from "../src/transcription.js"
import { VideoModel, VideoResponse } from "../src/video.js"
import { dynamicResponse, handlerLayer } from "./lib/http.js"
import { deltaChunk, finishChunk } from "./lib/openai-chunks.js"
import { sseEvents, sseRaw } from "./lib/sse.js"
import { it } from "./lib/effect.js"

const openaiProvider = Provider.make({
  id: "openai",
  baseURL: "https://api.openai.test/v1/",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  apis: {
    language: OpenAIResponses.api,
    chat: OpenAIChat.api,
  },
})
const openai = openaiProvider({ apiKey: "test" })
const model = openai.model("gpt-4.1-mini", { api: "chat-completions" })
const SSE = { headers: { "content-type": "text/event-stream" } }

const silentServer = dynamicResponse(() => Effect.never)
const silentClients = AI.layerWith(RequestExecutor.layer.pipe(Layer.provide(handlerLayer(() => Effect.never))))

const slowHeadersServer = dynamicResponse((input) =>
  Effect.sleep("10 minutes").pipe(
    Effect.as(input.respond(sseEvents(deltaChunk({ role: "assistant", content: "Hi" }), finishChunk("stop")), SSE)),
  ),
)

// Sends one chunk, then stalls until `resume` releases the rest of the body.
const stalledServer = Effect.gen(function* () {
  const stalled = yield* Deferred.make<void>()
  let resume = () => {}
  const released = new Promise<void>((resolve) => {
    resume = resolve
  })
  const encoder = new TextEncoder()
  const layer = dynamicResponse((input) =>
    Effect.sync(() =>
      input.respond(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseRaw(`data: ${JSON.stringify(deltaChunk({ content: "Hi" }))}`)))
          },
          async pull(controller) {
            Deferred.doneUnsafe(stalled, Effect.void)
            await released
            controller.enqueue(encoder.encode(sseEvents(finishChunk("stop"))))
            controller.close()
          },
        }),
        SSE,
      ),
    ),
  )
  return { layer, stalled, resume: () => resume() }
})

describe("HTTP transport timeouts", () => {
  it.effect("fails when response headers take longer than five minutes", () =>
    Effect.gen(function* () {
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello" }))
        .pipe(Effect.provide(silentServer), Effect.flip, Effect.forkChild({ startImmediately: true }))
      yield* TestClock.adjust("5 minutes")
      const error = yield* Fiber.join(fiber)

      expect(error.reason).toMatchObject({
        _tag: "Transport",
        transport: "http",
        operation: "request",
        code: "Timeout",
      })
    }),
  )

  it.effect("fails when the response body stalls for fifteen minutes", () =>
    Effect.gen(function* () {
      const server = yield* stalledServer
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello" }))
        .pipe(Effect.provide(server.layer), Effect.flip, Effect.forkChild({ startImmediately: true }))
      yield* Deferred.await(server.stalled)
      yield* Effect.yieldNow
      yield* TestClock.adjust("15 minutes")
      const error = yield* Fiber.join(fiber)

      expect(error.reason).toMatchObject({ _tag: "Transport", transport: "http", operation: "read", code: "Timeout" })
      expect(error.reason.http).toMatchObject({ status: 200 })
    }),
  )

  it.effect("applies a configured header timeout", () =>
    Effect.gen(function* () {
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello", http: { timeout: { headers: 1_000 } } }))
        .pipe(Effect.provide(silentServer), Effect.flip, Effect.forkChild({ startImmediately: true }))
      yield* TestClock.adjust("1 second")
      const error = yield* Fiber.join(fiber)

      expect(error.reason).toMatchObject({ _tag: "Transport", operation: "request", code: "Timeout" })
    }),
  )

  it.effect("disables the header timeout with false", () =>
    Effect.gen(function* () {
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello", http: { timeout: { headers: false } } }))
        .pipe(Effect.provide(slowHeadersServer), Effect.forkChild({ startImmediately: true }))
      yield* TestClock.adjust("10 minutes")
      const response = yield* Fiber.join(fiber)

      expect(Message.text(response.message)).toBe("Hi")
    }),
  )

  it.effect("disables the chunk timeout with false", () =>
    Effect.gen(function* () {
      const server = yield* stalledServer
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello", http: { timeout: { chunk: false } } }))
        .pipe(Effect.provide(server.layer), Effect.forkChild({ startImmediately: true }))
      yield* Deferred.await(server.stalled)
      yield* Effect.yieldNow
      yield* TestClock.adjust("10 minutes")
      server.resume()
      const response = yield* Fiber.join(fiber)

      expect(Message.text(response.message)).toBe("Hi")
    }),
  )

  it.effect("applies a whole-request timeout while the body is still streaming", () =>
    Effect.gen(function* () {
      const server = yield* stalledServer
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello", http: { timeout: { total: 60_000, chunk: false } } }))
        .pipe(Effect.provide(server.layer), Effect.flip, Effect.forkChild({ startImmediately: true }))
      yield* Deferred.await(server.stalled)
      yield* Effect.yieldNow
      yield* TestClock.adjust("1 minute")
      const error = yield* Fiber.join(fiber)

      expect(error.reason).toMatchObject({ _tag: "Transport", operation: "read", code: "Timeout" })
    }),
  )

  it.effect("bounds the header wait by a shorter whole-request timeout", () =>
    Effect.gen(function* () {
      const fiber = yield* ai
        .generate(ai.request({ model, prompt: "Hello", http: { timeout: { total: 1_000, headers: false } } }))
        .pipe(Effect.provide(silentServer), Effect.flip, Effect.forkChild({ startImmediately: true }))
      yield* TestClock.adjust("1 second")
      const error = yield* Fiber.join(fiber)

      expect(error.reason).toMatchObject({ _tag: "Transport", operation: "request", code: "Timeout" })
    }),
  )

  it.effect("merges timeouts with later values winning", () =>
    Effect.sync(() => {
      const merged = mergeTransport(
        { http: { timeout: { total: 5_000, headers: 1_000, chunk: 2_000 } } },
        { http: { headers: { a: "b" } } },
        { http: { timeout: { chunk: false } } },
        { http: { timeout: 3_000 } },
      )

      expect(merged).toMatchObject({
        http: { headers: { a: "b" }, timeout: { total: 3_000, headers: 1_000, chunk: false } },
      })
      expect(mergeTransport({}, undefined)).toEqual({})
    }),
  )

  it.effect("applies provider-configured timeouts to every API method", () =>
    Effect.gen(function* () {
      const timeout = { headers: 1_000 }
      const transport = { http: { timeout } }
      const timedOpenAI = openaiProvider({ apiKey: "test" })
      const openaiConnection = {
        baseURL: "https://api.openai.test/v1/",
        auth: Auth.fromAuthentication(Provider.apiKey("OPENAI_API_KEY"), "test"),
      }
      const timedVideo = VideoModel.fromRoute(
        {
          protocol: MediaProtocol.queued(MediaProtocol.identity({ id: "test-video", name: "Video", provider: "test" }), {
            token: Schema.String,
            start: {
              body: { from: () => Effect.succeed(MediaProtocol.json({})) },
              decode: () => Effect.succeed({ token: "job", status: { status: "running" as const } }),
            },
            status: { path: (id) => `/videos/${id}`, decode: () => Effect.succeed({ status: "completed" as const }) },
            result: {
              path: (id) => `/videos/${id}`,
              decode: () => Effect.succeed(new VideoResponse({ videos: [] })),
            },
          }),
          baseURL: "https://video.test/v1",
          path: "/videos",
        },
        { id: "test-video", auth: openaiConnection.auth, transport },
      )
      const timedTranscription = TranscriptionModel.fromRoute(
        {
          protocol: MediaProtocol.queued(
            MediaProtocol.identity({ id: "test-transcription", name: "Transcription", provider: "test" }),
            {
              token: Schema.String,
              start: {
                body: { from: () => Effect.succeed(MediaProtocol.json({})) },
                decode: () => Effect.succeed({ token: "tr_1", status: { status: "running" as const } }),
              },
              status: {
                path: (id) => `/transcriptions/${id}`,
                decode: () => Effect.succeed({ status: "completed" as const }),
              },
              result: {
                path: (id) => `/transcriptions/${id}`,
                decode: () => Effect.succeed(new TranscriptionResponse({ text: "" })),
              },
            },
          ),
          baseURL: "https://transcription.test/v1",
          path: "/transcriptions",
        },
        { id: "test-transcription", auth: openaiConnection.auth, transport },
      )
      const timedSpeech = SpeechModel.fromRoute(
        {
          protocol: MediaProtocol.inline(
            MediaProtocol.identity({ id: "test-speech", name: "Speech", provider: "test" }),
            {
              body: { from: () => Effect.succeed(MediaProtocol.json({})) },
              response: {
                decode: () => Effect.succeed(new SpeechResponse({ audio: Media.bytes(Uint8Array.of(1), "audio/mpeg") })),
              },
            },
          ),
          baseURL: "https://speech.test/v1",
          path: "/speech",
        },
        { id: "test-speech", auth: openaiConnection.auth, transport },
      )
      const audio = Media.bytes(Uint8Array.from([0x49, 0x44, 0x33, 1, 2, 3]), "audio/mpeg")
      const image = Api.bind(OpenAIImages.api.with(openaiConnection), "openai").model({ id: "gpt-image-2", transport })
      const chat = {
        model: LanguageModel.update(timedOpenAI.model("gpt-4.1-mini", { api: "chat-completions" }), {
          options: { http: { timeout } },
        }),
        prompt: "Hello",
      }
      const drain = <A, E, R>(stream: Stream.Stream<A, E, R>) => Stream.runDrain(stream)

      // Every callable method on `ai` must be listed here (as a provider call or a local helper), so a new method
      // cannot ship without timeout coverage.
      const calls: Record<string, Effect.Effect<unknown, AIError, AI.Services>> = {
        generate: ai.generate(chat),
        text: ai.text(chat),
        object: ai.object({ ...chat, schema: { type: "object" } }),
        stream: drain(ai.stream(chat)),
        loop: drain(ai.loop(chat)),
        compact: ai.compact(
          ai.request({
            model: LanguageModel.update(timedOpenAI.model("gpt-5"), { options: { http: { timeout } } }),
            prompt: "Hello",
          }),
        ),
        "image.generate": ai.image.generate({ model: image, prompt: "A kite" }),
        "image.stream": drain(ai.image.stream({ model: image, prompt: "A kite" })),
        "image.start": ai.image.start({ model: image, prompt: "A kite" }),
        "image.status": ai.image.status(image, "job"),
        "image.result": ai.image.result(image, "job"),
        "image.cancel": ai.image.cancel(image, "job"),
        "decision.generate": ai.decision.generate({
          model: Api.bind(OpenAIDecisions.api.with(openaiConnection), "openai").model({ id: "gpt-6-luna", transport }),
          input: "hello",
          questions: [{ name: "greeting", type: "choice", instructions: "Greeting?", choices: [{ value: true }] }],
        }),
        "embedding.generate": ai.embedding.generate({
          model: Api.bind(OpenAIEmbeddings.api.with(openaiConnection), "openai").model({
            id: "text-embedding-3-small",
            transport,
          }),
          values: ["hello"],
        }),
        "video.generate": ai.video.generate({ model: timedVideo, prompt: "A kite" }),
        "video.stream": drain(ai.video.stream({ model: timedVideo, prompt: "A kite" })),
        "video.start": ai.video.start({ model: timedVideo, prompt: "A kite" }),
        "video.status": ai.video.status(timedVideo, "job"),
        "video.result": ai.video.result(timedVideo, "job"),
        "video.cancel": ai.video.cancel(timedVideo, "job"),
        "speech.generate": ai.speech.generate({
          model: timedSpeech,
          text: "Hello",
        }),
        "speech.stream": drain(ai.speech.stream({ model: timedSpeech, text: "Hello" })),
        "transcription.generate": ai.transcription.generate({
          model: timedTranscription,
          audio,
        }),
        "transcription.stream": drain(ai.transcription.stream({ model: timedTranscription, audio })),
        "transcription.start": ai.transcription.start({ model: timedTranscription, audio }),
        "transcription.status": ai.transcription.status(timedTranscription, "tr_1"),
        "transcription.result": ai.transcription.result(timedTranscription, "tr_1"),
        "transcription.cancel": ai.transcription.cancel(timedTranscription, "tr_1"),
      }
      const local = [
        "request",
        "collect",
        "canCompact",
        "image.request",
        "decision.request",
        "embedding.request",
        "video.request",
        "speech.request",
        "transcription.request",
      ]
      const listMethods = (value: object, prefix = ""): Array<string> =>
        Object.entries(value).flatMap(([key, entry]) => {
          if (typeof entry === "function") return [`${prefix}${key}`]
          if (typeof entry === "object" && entry !== null) return listMethods(entry, `${prefix}${key}.`)
          return []
        })
      expect(listMethods(ai).toSorted()).toEqual([...Object.keys(calls), ...local].toSorted())

      const check = (effect: Effect.Effect<unknown, AIError, AI.Services>) =>
        Effect.gen(function* () {
          const fiber = yield* effect.pipe(
            Effect.provide(silentClients),
            Effect.flip,
            Effect.forkChild({ startImmediately: true }),
          )
          // Retried status/result reads make up to 9 attempts with exponential backoff (< 4 min total, still under
          // the 5 min default header timeout), so finishing here proves the 1 s configured timeout applied.
          for (let i = 0; i < 240 && fiber.pollUnsafe() === undefined; i++) yield* TestClock.adjust("1 second")
          const error = yield* Fiber.join(fiber)
          if (error.reason._tag === "UnsupportedOperation") return
          expect(error.reason).toMatchObject({ _tag: "Transport", operation: "request", code: "Timeout" })
        })

      for (const effect of Object.values(calls)) yield* check(effect)
    }),
  )
})
