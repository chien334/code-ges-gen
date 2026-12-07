import { describe, expect } from "bun:test"
import { model } from "../src/providers/openai-compatible/images.js"
import { Effect, Layer, Stream } from "effect"
import { HttpClientRequest } from "effect/http"
import { AI, ai, Media } from "../src/effect.js"
import { OpenAIImages } from "../src/protocols/openai-images.js"
import { Provider } from "../src/provider.js"
import { it } from "./lib/effect.js"
import { dynamicResponse, json } from "./lib/http.js"

const layer = (handler: Parameters<typeof dynamicResponse>[0]) =>
  AI.layer.pipe(Layer.provideMerge(dynamicResponse(handler)))

const openaiImages = (settings: {
  readonly apiKey?: string
  readonly baseURL?: string
  readonly headers?: Record<string, string>
  readonly body?: Record<string, unknown>
} = {}) =>
  Provider.make({
    id: "openai",
    baseURL: settings.baseURL ?? "https://api.openai.com/v1",
    auth: Provider.apiKey("OPENAI_API_KEY"),
    apis: { image: OpenAIImages.api },
  })({
    apiKey: settings.apiKey ?? "test",
    baseURL: settings.baseURL,
    headers: settings.headers,
    body: settings.body,
  })

describe("Image", () => {
  for (const imageModel of [
    openaiImages({ apiKey: "test", baseURL: "https://image.test" }).model("image-model", { api: "openai-images" }),
  ]) {
    for (const body of ['{"data":42,"candidates":42,"opaque":{"nested":[1,2]},"trace":"outer"}', '{"invalid":']) {
      it.effect(`retains ${imageModel.provider} image response body and decode cause: ${body}`, () =>
        Effect.gen(function* () {
          const error = yield* ai.image.generate({ model: imageModel, prompt: "hello" }).pipe(Effect.flip)
          expect(error.reason._tag).toBe("InvalidProviderOutput")
          expect(error.message).toContain("invalid response")
          expect(error.reason.body).toBe(body)
          expect(error.reason.http).toMatchObject({ status: 200, headers: { "x-image-trace": "trace-1" } })
          expect(error.reason.http?.url).toStartWith("https://image.test/")
          expect(error.reason.cause).toBeInstanceOf(Error)
        }).pipe(
          Effect.provide(
            AI.layer.pipe(
              Layer.provide(
                dynamicResponse((input) =>
                  Effect.succeed(
                    input.respond(body, {
                      headers: { "content-type": "application/json", "x-image-trace": "trace-1" },
                    }),
                  ),
                ),
              ),
            ),
          ),
        ),
      )
    }
  }

  it.effect("generates images through the OpenAI Images API", () =>
    Effect.gen(function* () {
      const response = yield* ai.image.generate({
        model: openaiImages({
          apiKey: "test",
          baseURL: "https://api.openai.test/v1",
          headers: { "x-default": "yes" },
          body: { deployment: "test" },
        }).model("gpt-image-2", { api: "openai-images" }),
        prompt: "A robot tending a rooftop garden",
        n: 2,
        aspect: "1:1",
        resolution: "2K",
        native: {
          outputFormat: "jpeg",
          quality: "future-quality",
          output_format: "avif",
          outputCompression: 30,
          output_compression: 40,
          background: "opaque",
          native_default: true,
          future_option: true,
        },
        http: {
          headers: { "x-request": "yes" },
          body: { output_format: "webp", output_compression: 50, future_option: "http", request_metadata: "value" },
          query: { "api-version": "v1", trace: "1" },
        },
      })

      expect(response.images).toHaveLength(2)
      expect(response.images[0].mediaType).toBe("image/webp")
      expect(response.images[0].source).toEqual({
        type: "bytes",
        data: Uint8Array.from([1, 2, 3]),
        mediaType: "image/webp",
      })
      expect(yield* response.images[0].bytes()).toEqual(Uint8Array.from([1, 2, 3]))
      expect(response.images[0].info).toEqual({ format: "webp", width: 2048, height: 2048 })
      expect(response.usage).toMatchObject({ inputTokens: 4, outputTokens: 8, totalTokens: 12 })
      expect(response.providerMetadata).toEqual({
        openai: { outputFormat: "webp", size: "2048x2048", quality: "high", background: "opaque" },
      })
    }).pipe(
      Effect.provide(
        AI.layer.pipe(
          Layer.provideMerge(
            dynamicResponse((input) =>
              Effect.gen(function* () {
                const request = yield* HttpClientRequest.toWeb(input.request).pipe(Effect.orDie)
                expect(request.url).toBe("https://api.openai.test/v1/images/generations?api-version=v1&trace=1")
                expect(request.headers.get("authorization")).toBe("Bearer test")
                expect(request.headers.get("x-default")).toBe("yes")
                expect(request.headers.get("x-request")).toBe("yes")
                expect(JSON.parse(input.text)).toEqual({
                  model: "gpt-image-2",
                  prompt: "A robot tending a rooftop garden",
                  n: 2,
                  size: "2048x2048",
                  quality: "future-quality",
                  background: "opaque",
                  output_format: "webp",
                  output_compression: 50,
                  native_default: true,
                  future_option: "http",
                  deployment: "test",
                  request_metadata: "value",
                })
                return input.respond(
                  JSON.stringify({
                    data: [{ b64_json: "AQID" }, { b64_json: "BAUG" }],
                    output_format: "webp",
                    size: "2048x2048",
                    quality: "high",
                    background: "opaque",
                    usage: { input_tokens: 4, output_tokens: 8, total_tokens: 12 },
                  }),
                  { headers: { "content-type": "application/json" } },
                )
              }),
            ),
          ),
        ),
      ),
    ),
  )

  it.effect("sends only model and prompt by default and sniffs bytes when output_format is missing", () =>
    Effect.gen(function* () {
      const image = openaiImages({ apiKey: "test", baseURL: "https://openai.test/v1" }).model("gpt-image-2", {
        api: "openai-images",
      })
      expect(image.route.id).toBe("openai-images")
      const response = yield* ai.image.generate({ model: image, prompt: "A lighthouse" }).pipe(
        Effect.provide(
          AI.layer.pipe(
            Layer.provide(
              dynamicResponse((input) =>
                Effect.gen(function* () {
                  const web = yield* HttpClientRequest.toWeb(input.request).pipe(Effect.orDie)
                  expect(web.url).toBe("https://openai.test/v1/images/generations")
                  expect(JSON.parse(input.text)).toEqual({ model: "gpt-image-2", prompt: "A lighthouse" })
                  return input.respond(JSON.stringify({ data: [{ b64_json: "/9j/4AAQ" }] }), {
                    headers: { "content-type": "application/json" },
                  })
                }),
              ),
            ),
          ),
        ),
      )
      expect(response.images[0].source).toEqual({
        type: "bytes",
        data: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
        mediaType: "image/jpeg",
      })
      expect(response.providerMetadata).toEqual({ openai: {} })
    }),
  )

  it.effect("requests inline bytes by default where hosts would return URLs", () =>
    Effect.gen(function* () {
      const bodies: Array<unknown> = []
      const compatibleImage = (id: string) => model(id, { apiKey: "test", baseURL: "https://compatible.test/v1" })
      const generate = (imageModel: Parameters<typeof ai.image.generate>[0]["model"], native?: Record<string, unknown>) =>
        ai.image.generate({ model: imageModel, prompt: "A lighthouse", native }).pipe(
          Effect.provide(
            layer((input) => {
              bodies.push(JSON.parse(input.text))
              return Effect.succeed(json(input, { data: [{ b64_json: "AQID" }] }))
            }),
          ),
        )

      yield* generate(compatibleImage("flux-schnell"))
      yield* generate(compatibleImage("flux-schnell"), { response_format: "url" })
      yield* generate(compatibleImage("openai/gpt-image-2"))
      yield* generate(compatibleImage("image-alias"), { response_format: null })

      expect(bodies).toEqual([
        { model: "flux-schnell", prompt: "A lighthouse", response_format: "b64_json" },
        { model: "flux-schnell", prompt: "A lighthouse", response_format: "url" },
        { model: "openai/gpt-image-2", prompt: "A lighthouse" },
        { model: "image-alias", prompt: "A lighthouse" },
      ])
    }),
  )

  describe("OpenAI-style url results", () => {
    const generate = (data: unknown) =>
      ai.image
        .generate({
          model: openaiImages({ apiKey: "test", baseURL: "https://openai.test/v1" }).model("dall-e-3", {
            api: "openai-images",
          }),
          prompt: "A lighthouse",
        })
        .pipe(Effect.provide(layer((input) => Effect.succeed(json(input, { data })))))

    it.effect("keeps an http url as a URL asset", () =>
      Effect.gen(function* () {
        const response = yield* generate([{ url: "https://cdn.image.test/result.png" }])
        expect(response.images[0].source).toEqual({ type: "url", url: "https://cdn.image.test/result.png" })
      }),
    )

    it.effect("decodes a data url inline with its media type", () =>
      Effect.gen(function* () {
        const response = yield* generate([{ url: "data:image/png;base64,iVBORw==" }])
        expect(response.images[0].source).toEqual({ type: "base64", data: "iVBORw==", mediaType: "image/png" })
        expect(response.images[0].mediaType).toBe("image/png")
      }),
    )

    it.effect("prefers b64_json when url is null", () =>
      Effect.gen(function* () {
        const response = yield* generate([{ b64_json: "/9j/4AAQ", url: null }])
        expect(response.images[0].source).toEqual({
          type: "bytes",
          data: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
          mediaType: "image/jpeg",
        })
      }),
    )

    it.effect("rejects an item with neither b64_json nor url", () =>
      Effect.gen(function* () {
        const error = yield* generate([{}]).pipe(Effect.flip)
        expect(error.reason._tag).toBe("InvalidProviderOutput")
        expect(error.message).toContain("has neither image data nor a URL")
      }),
    )
  })

  it.effect("classifies an OpenAI stream moderation error event as a content policy rejection", () =>
    Effect.gen(function* () {
      const error = yield* ai.image
        .stream({
          model: openaiImages({ apiKey: "test", baseURL: "https://openai.test/v1" }).model("gpt-image-1-mini", {
            api: "openai-images",
          }),
          prompt: "A lighthouse",
        })
        .pipe(Stream.runDrain, Effect.flip)
      expect(error.reason._tag).toBe("ContentPolicy")
      expect(error.message).toContain("rejected by the safety system")
    }).pipe(
      Effect.provide(
        layer((input) =>
          Effect.succeed(
            input.respond(
              `event: error\ndata: ${JSON.stringify({
                type: "error",
                error: {
                  type: "image_generation_user_error",
                  code: "moderation_blocked",
                  message:
                    "Your request was rejected by the safety system. If you believe this is an error, contact us at help.openai.com and include the request ID req_123.",
                  param: null,
                },
                sequence_number: 0,
              })}\n\n`,
              { headers: { "content-type": "text/event-stream" } },
            ),
          ),
        ),
      ),
    ),
  )

  it.effect("ignores unknown OpenAI image stream events", () =>
    Effect.gen(function* () {
      const events = yield* ai.image
        .stream({
          model: openaiImages({ apiKey: "test", baseURL: "https://openai.test/v1" }).model("gpt-image-1-mini", {
            api: "openai-images",
          }),
          prompt: "A lighthouse",
        })
        .pipe(Stream.runCollect)
      expect(Array.from(events).map((event) => event.type)).toEqual(["image", "finish"])
    }).pipe(
      Effect.provide(
        layer((input) =>
          Effect.succeed(
            input.respond(
              [
                { type: "image_generation.in_progress", sequence_number: 0 },
                {
                  type: "image_generation.completed",
                  b64_json: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"),
                  output_format: "png",
                },
              ]
                .map((event) => `data: ${JSON.stringify(event)}\n\n`)
                .join(""),
              { headers: { "content-type": "text/event-stream" } },
            ),
          ),
        ),
      ),
    ),
  )

  it.effect("lowers aspect to the nearest OpenAI size", () =>
    Effect.gen(function* () {
      const provider = openaiImages({ apiKey: "test", baseURL: "https://openai.test/v1" })
      yield* ai.image.generate({
        model: provider.model("gpt-image-1.5", { api: "openai-images" }),
        prompt: "A lighthouse",
        aspect: "16:9",
      })
      const conflict = yield* ai.image
        .generate({
          model: provider.model("gpt-image-2", { api: "openai-images" }),
          prompt: "A lighthouse",
          aspect: "16:9",
          native: { size: "1024x1024" },
        })
        .pipe(Effect.flip)
      expect(conflict.reason._tag).toBe("InvalidRequest")
    }).pipe(
      Effect.provide(
        layer((input) => {
          expect(JSON.parse(input.text)).toEqual({ model: "gpt-image-1.5", prompt: "A lighthouse", size: "1536x1024" })
          return Effect.succeed(json(input, { data: [{ b64_json: "AQID" }] }))
        }),
      ),
    ),
  )

  it.effect("preserves native snake_case and unknown request options", () =>
    ai.image
      .generate({
        model: openaiImages({
          apiKey: "test",
          baseURL: "https://api.openai.test/v1",
        }).model("future-image-model", { api: "openai-images" }),
        prompt: "A lighthouse in fog",
        native: {
          outputFormat: "jpeg",
          output_format: "avif",
          outputCompression: 30,
          output_compression: 40,
          provider_future_option: { enabled: true },
        },
      })
      .pipe(
        Effect.tap((response) =>
          Effect.sync(() => {
            expect(response.images[0].mediaType).toBe("image/avif")
          }),
        ),
        Effect.provide(
          AI.layer.pipe(
            Layer.provide(
              dynamicResponse((input) => {
                expect(JSON.parse(input.text)).toEqual({
                  model: "future-image-model",
                  prompt: "A lighthouse in fog",
                  output_format: "avif",
                  output_compression: 40,
                  provider_future_option: { enabled: true },
                })
                return Effect.succeed(
                  input.respond(JSON.stringify({ data: [{ b64_json: "AQID" }], output_format: "avif" }), {
                    headers: { "content-type": "application/json" },
                  }),
                )
              }),
            ),
          ),
        ),
      ),
  )

  it.effect("routes OpenAI byte inputs and masks through multipart edits", () =>
    ai.image
      .generate({
        model: openaiImages({ apiKey: "test", baseURL: "https://api.openai.test/v1" }).model("future-model", {
          api: "openai-images",
        }),
        prompt: "Combine these images",
        images: [
          Media.bytes(Uint8Array.from([1, 2, 3]), "image/png"),
          Media.fromDataUrl("data:image/jpeg;base64,BAUG"),
        ],
        native: {
          mask: Media.bytes(Uint8Array.from([7, 8, 9]), "image/png"),
          quality: "high",
          future_option: true,
        },
        headers: { "content-type": "application/json" },
        http: { body: { quality: "low", model: "corrupt", prompt: "corrupt", image: "corrupt", "image[]": "corrupt" } },
      })
      .pipe(
        Effect.provide(
          AI.layer.pipe(
            Layer.provide(
              dynamicResponse((input) =>
                Effect.gen(function* () {
                  const request = yield* HttpClientRequest.toWeb(input.request).pipe(Effect.orDie)
                  expect(request.url).toBe("https://api.openai.test/v1/images/edits")
                  expect(request.headers.get("content-type")).toStartWith("multipart/form-data; boundary=")
                  expect(input.text).toContain('name="model"\r\n\r\nfuture-model')
                  expect(input.text).toContain('name="prompt"\r\n\r\nCombine these images')
                  expect(input.text.match(/name="image\[\]"/g)).toHaveLength(2)
                  expect(input.text).toContain('name="mask"')
                  expect(input.text).toContain('name="quality"\r\n\r\nlow')
                  expect(input.text).not.toContain("corrupt")
                  return input.respond(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
                    headers: { "content-type": "application/json" },
                  })
                }),
              ),
            ),
          ),
        ),
      ),
  )

  it.effect("routes OpenAI URL and file inputs through JSON edits", () =>
    ai.image
      .generate({
        model: openaiImages({ apiKey: "test", baseURL: "https://api.openai.test/v1" }).model("future-model", {
          api: "openai-images",
        }),
        prompt: "Combine these images",
        images: [Media.url("https://example.test/source.png"), Media.ref("openai", "file_123")],
        native: { mask: Media.ref("openai", "file_mask") },
        http: { body: { future_option: true } },
      })
      .pipe(
        Effect.provide(
          AI.layer.pipe(
            Layer.provide(
              dynamicResponse((input) => {
                expect(JSON.parse(input.text)).toEqual({
                  model: "future-model",
                  prompt: "Combine these images",
                  images: [{ image_url: "https://example.test/source.png" }, { file_id: "file_123" }],
                  mask: { file_id: "file_mask" },
                  future_option: true,
                })
                return Effect.succeed(
                  input.respond(JSON.stringify({ data: [{ b64_json: "AQID" }] }), {
                    headers: { "content-type": "application/json" },
                  }),
                )
              }),
            ),
          ),
        ),
      ),
  )

  it.effect("rejects what a route cannot honor before sending anything", () =>
    Effect.gen(function* () {
      const provider = openaiImages({ apiKey: "test" })
      const prompt = "A lighthouse"
      const error = yield* Stream.runCollect(
        ai.image.stream({ model: provider.model("gpt-image-2", { api: "openai-images" }), prompt, n: 2 }),
      ).pipe(Effect.flip)
      expect([error.reason._tag, "operation" in error.reason && error.reason.operation]).toEqual([
        "UnsupportedOperation",
        "media.n",
      ])
    }).pipe(Effect.provide(layer(() => Effect.die("an unsupported request reached the network")))),
  )
})
