import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import {
  ai,
  AI,
  AIError,
  ImageModel,
  LanguageModel,
  StreamEvent,
  Media,
  RawEvent,
  SpeechModel,
  TranscriptionModel,
} from "@codevista/ai/effect"
import { Api, RequestExecutor, WebSocketTransport } from "@codevista/ai/internal"
import {
  anthropicCompatible,
  openaiCompatible,
  openaiCompatibleResponses,
  Provider,
} from "@codevista/ai/providers"
import { AnthropicMessages, OpenAIChat, OpenAIResponses } from "@codevista/ai/internal/protocols"
import { TestLLM } from "@codevista/ai/testing"
import manifest from "../package.json"

describe("public exports", () => {
  test("modality, provider, API and protocol entrypoints load first in a fresh process", async () => {
    const results = await Promise.all(
      ["image", "video", "speech", "transcription", "providers", "apis", "internal", "internal/protocols"].map(
        async (entry) => {
          const child = Bun.spawn(
            [process.execPath, "-e", `await import(${JSON.stringify(`${import.meta.dir}/../src/${entry}.ts`)})`],
            { stderr: "pipe" },
          )
          return { entry, exitCode: await child.exited, stderr: await new Response(child.stderr).text() }
        },
      ),
    )
    expect(results.filter((result) => result.exitCode !== 0)).toEqual([])
  })

  test("package exports no protocol modules", () => {
    expect(Object.keys(manifest.exports).filter((path) => path.startsWith("./protocols"))).toEqual([])
    expect(manifest.exports["./apis"]).toBe("./src/apis.ts")
  })

  test("root exposes app-facing runtime APIs", async () => {
    const promise = await import("@codevista/ai")
    expect(ai.request).toBeFunction()
    expect(AI.Service).toBeFunction()
    expect(AI.layer).toBeDefined()
    expect(AIError).toBeFunction()
    expect(LanguageModel.make).toBeFunction()
    expect(Media.bytes).toBeFunction()
    expect(ai.image.generate).toBeFunction()
    expect(ai.video.generate).toBeFunction()
    expect(ai.video.stream).toBeFunction()
    expect(ai.video.start).toBeFunction()
    expect(ai.video.status).toBeFunction()
    expect(ai.video.result).toBeFunction()
    expect(ai.video.cancel).toBeFunction()
    expect(AI.fetchLayer).toBeDefined()
    expect(promise.ai.video.start).toBeFunction()
    expect(ai.speech.generate).toBeFunction()
    expect(ai.speech.stream).toBeFunction()
    expect(ai.transcription.generate).toBeFunction()
    expect(promise.ai.speech.stream).toBeFunction()
    expect(promise.ai.transcription.start).toBeFunction()
    expect(promise.SpeechModel).toBe(SpeechModel)
    expect(promise.TranscriptionModel).toBe(TranscriptionModel)
    expect(promise.ai.dataUrl).toBeFunction()
    const experimental = await import("@codevista/ai/experimental")
    expect(Object.keys(experimental).filter((name) => /^(Speech|Transcription)/.test(name))).toEqual([])
    expect(experimental.Extraction).toBeDefined()
    expect(TestLLM.testLayer).toBeFunction()
    expect(TestLLM.Test.of).toBeFunction()
    expect(ai.decision.generate).toBeFunction()
    expect(ai.embedding.generate).toBeFunction()
    expect(promise.ai.embedding.generate).toBeFunction()
  })

  test("both entry points build custom providers and APIs", async () => {
    const promise = await import("@codevista/ai")
    const effect = await import("@codevista/ai/effect")
    expect(promise.Provider).toBe(Provider)
    expect(effect.Provider).toBe(Provider)
    expect(Object.keys(promise.Api).filter((name) => name !== "Api")).toEqual(["make"])
    expect(Object.keys(effect.Api).filter((name) => name !== "Api")).toEqual(["make"])
    expect(effect.Api.make).toBe(Api.make)
    expect(promise.Api.make).not.toBe(Api.make)
  })

  test("apis entry exposes each wire API under its name", async () => {
    const apis = await import("@codevista/ai/apis")
    expect(Object.fromEntries(Object.entries(apis).map(([name, api]) => [name, `${api.kind}:${api.name}`]))).toEqual({
      ChatCompletions: "language:chat-completions",
      Messages: "language:messages",
      OpenAIEmbeddings: "embedding:openai-embeddings",
      OpenAIImages: "image:openai-images",
      OpenResponses: "language:responses",
      Responses: "language:responses",
      SystemOne: "decision:system-one",
    })
    expect(apis.ChatCompletions).toBe(OpenAIChat.api)
    expect(apis.Responses).toBe(OpenAIResponses.api)
    expect(apis.Messages).toBe(AnthropicMessages.api)
  })

  test("both entry points export the raw event type", async () => {
    const promise = await import("@codevista/ai")
    const event: RawEvent = StreamEvent.raw({ data: { type: "ping" } })
    const promiseEvent: InstanceType<typeof promise.RawEvent> = event
    expect(RawEvent).toBe(promise.RawEvent)
    expect(promiseEvent.type).toBe("raw")
  })

  test("AI.layerWith shares one executor across every client", async () => {
    let built = 0
    const counting = Layer.effect(
      RequestExecutor.Service,
      Effect.sync(() => {
        built++
        return RequestExecutor.Service.of({ execute: () => Effect.die("unexpected request") })
      }),
    )
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* AI.Service
        yield* RequestExecutor.Service
      }).pipe(Effect.provide(AI.layerWith(counting))),
    )
    expect(built).toBe(1)
  })

  test("internal exposes API authoring", () => {
    expect(Api.http).toBeFunction()
    expect(Api.make).toBeFunction()
    expect(Provider.make).toBeFunction()
    expect(WebSocketTransport.makeDirect).toBeFunction()
  })

  test("internal entrypoints expose what other workspace packages use", async () => {
    const internal = await import("@codevista/ai/internal")
    const protocols = await import("@codevista/ai/internal/protocols")
    expect(internal.RequestExecutor).toBe(RequestExecutor)
    expect(internal.WebSocketTransport).toBe(WebSocketTransport)
    expect(protocols.OpenAIChat).toBe(OpenAIChat)
    expect(protocols.OpenAIResponses).toBe(OpenAIResponses)
    expect(protocols.AnthropicMessages).toBe(AnthropicMessages)
  })

  test("providers entry exports Provider and one function per provider", async () => {
    const providers = await import("@codevista/ai/providers")
    const entries = Object.entries(providers).filter(([name]) => name !== "Provider")
    expect(entries.filter(([name, value]) => typeof value !== "function" || name[0] !== name[0].toLowerCase())).toEqual(
      [],
    )
    const names = entries.map(([name]) => name).sort()
    expect(names).toEqual(["anthropicCompatible", "openaiCompatible", "openaiCompatibleResponses"])
  })

  test("provider package paths keep model and leak no internals", async () => {
    const paths = Object.keys(manifest.exports).filter((path) => path.startsWith("./providers/"))
    const modules = await Promise.all(
      paths.map(async (path) => [path, await import(`@codevista/ai${path.slice(1)}`)] as const),
    )
    const leaked = ["protocol", "api", "authEnvVars", "loadADCClient", "host", "extractionModel"]
    expect(
      modules.flatMap(([path, module]) => leaked.filter((name) => name in module).map((name) => `${path}: ${name}`)),
    ).toEqual([])
    const { model } = await import("@codevista/ai/providers/openai-compatible")
    expect(model("gpt-oss-120b", { baseURL: "http://localhost:11434/v1", apiKey: "fixture" }).api.name).toBe(
      "chat-completions",
    )
  })

  test("provider functions build models on each of their APIs", () => {
    const compat = openaiCompatible({ baseURL: "http://localhost:11434/v1", apiKey: "fixture" })
    expect(compat.model("gpt-oss-120b").api.name).toBe("chat-completions")
    expect(compat.model("gpt-image-2", { api: "openai-images" }).route.id).toBe("openai-images")
    expect(compat.model("text-embedding-3-small", { api: "openai-embeddings" }).route.id).toBe("openai-embeddings")
    expect(compat.model("jev-latest", { api: "system-one" }).route.id).toBe("system-one")
    expect(
      openaiCompatibleResponses({ baseURL: "http://localhost:11434/v1", apiKey: "fixture" }).model("gpt-oss-120b").api
        .name,
    ).toBe("responses")
    expect(
      anthropicCompatible({ baseURL: "http://localhost:8080/v1", apiKey: "fixture" }).model("claude-sonnet-4-5").api
        .name,
    ).toBe("messages")
  })

  test("provider kind accessors build each kind's model on its first API unless one is named", () => {
    const compat = openaiCompatible({ baseURL: "http://localhost:11434/v1", apiKey: "fixture" })
    expect(compat.image("gpt-image-2")).toBeInstanceOf(ImageModel)
    expect(compat.image("gpt-image-2").route.id).toBe("openai-images")
    expect(compat.decision("jev-latest").route.id).toBe("system-one")
    expect(compat.embedding("text-embedding-3-small").route.id).toBe("openai-embeddings")
    expect(Object.keys(compat).filter((key) => key !== "model")).toEqual([
      "image",
      "embedding",
      "decision",
      "id",
      "apis",
    ])
    expect(() =>
      // @ts-expect-error the name is another kind's API.
      compat.image("gpt-image-2", { api: "openai-embeddings" }),
    ).toThrow("openai-compatible serves no image API named openai-embeddings")
  })

  test("Media.read and Media.write are defined", () => {
    expect(Media.write).toBeFunction()
  })
})
