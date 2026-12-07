import { Effect } from "effect"
import {
  ai,
  AI,
  ImageModel,
  type ImageJob,
  type ImageModelOptions,
  type ImageOptions,
  type ImageRequest,
  type ImageResponse,
  type ImageStatus,
  Media,
} from "../src/effect.js"
import { AnthropicCompatible } from "../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"

type Requirements<T> = T extends Effect.Effect<infer _A, infer _E, infer R> ? R : never
type Success<T> = T extends Effect.Effect<infer A, infer _E, infer _R> ? A : never
type Equal<A, B> = [A, B] extends [B, A] ? true : false
type Assert<T extends true> = T

type CustomImageOptions = {
  readonly imageSize?: "1K" | "2K"
  readonly thinkingLevel?: "LOW" | "HIGH"
} & Record<string, unknown>

declare const customImage: ImageModel<CustomImageOptions>
// @ts-expect-error Extracted model options retain known provider fields.
const invalidCustomOptions: ImageModelOptions<typeof customImage> = { imageSize: "8K" }
void invalidCustomOptions

ai.image.generate({
  model: customImage,
  prompt: "A lighthouse",
  images: [
    Media.bytes(Uint8Array.from([1, 2, 3]), "image/png"),
    Media.fromDataUrl("data:image/jpeg;base64,AQID"),
    Media.ref("custom", "https://example.local/files/example", "image/webp"),
  ],
  aspect: "16:9",
  resolution: "2K",
  native: { imageSize: "2K", thinkingLevel: "HIGH", futureOption: true },
})

const compatible = OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" })
const openaiImage = compatible.model("gpt-image-2", { api: "openai-images" })
const futureOpenAIOptions: ImageModelOptions<typeof openaiImage> = { quality: "future-quality" }
void futureOpenAIOptions
ai.image.generate({
  model: openaiImage,
  prompt: "A lighthouse",
  images: [Media.url("https://example.com/source.png"), Media.ref("openai-compatible", "file_123")],
  n: 2,
  native: {
    mask: Media.bytes(Uint8Array.from([1]), "image/png"),
    size: "2048x2048",
    outputFormat: "webp",
    quality: "hd",
    background: "transparent",
    future_option: true,
  },
})
ai.image.generate({
  model: openaiImage,
  prompt: "A lighthouse",
  aspect: "16:9",
  resolution: "4K",
  native: { quality: "future-quality" },
})
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", native: { outputFormat: "future-format" } })
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", native: { native_future_option: true } })
// @ts-expect-error Known OpenAI image string options retain their value kind.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", native: { quality: 1 } })
// @ts-expect-error Known OpenAI image numeric options retain their value kind.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", native: { outputCompression: "80" } })
// @ts-expect-error Partial image counts are numeric.
ai.image.stream({ model: openaiImage, prompt: "A lighthouse", native: { partialImages: "1" } })
// @ts-expect-error Known custom options are inferred from the selected model.
ai.image.generate({ model: customImage, prompt: "A lighthouse", native: { imageSize: "8K" } })

const anthropicLanguage = AnthropicCompatible.anthropicCompatible({ baseURL: "http://localhost:8080/v1" }).model(
  "claude-sonnet-4-5",
)
// @ts-expect-error Language models cannot be used for image requests.
ai.image.generate({ model: anthropicLanguage, prompt: "A lighthouse" })

declare const generic: ImageModel<ImageOptions>
const widenImage = <Options extends ImageOptions>(model: ImageModel<Options>): ImageModel => model
void widenImage
ai.image.generate({ model: generic, prompt: "A lighthouse", native: { arbitrary: true } })
const explicitAsset: Media.Asset = Media.url("https://example.com/image.png")
void explicitAsset

ai.image.generate({
  model: openaiImage,
  prompt: "A lighthouse",
  images: [explicitAsset, new Uint8Array(), new ArrayBuffer(0), new URL("https://example.com/a.png"), "AQID"],
})
// @ts-expect-error Plain source objects must be lifted into `Media.Asset` first.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", images: [{ type: "bytes", data: new Uint8Array() }] })
// @ts-expect-error Masks are media assets, not strings.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", native: { mask: "https://example.com/mask.png" } })

const request = ai.image.request({
  model: customImage,
  prompt: "A lighthouse",
  native: { imageSize: "1K", futureOption: true },
})
const typedRequest: ImageRequest<ImageModel<CustomImageOptions>> = request
void typedRequest
const generated = AI.Service.use((client) => client.image.generate(request))
type GenerateRequirements = Assert<Equal<Requirements<typeof generated>, AI.Service>>
void (true satisfies GenerateRequirements)

type StartSuccess = Assert<Equal<Success<ReturnType<typeof ai.image.start>>, ImageJob>>
type StatusSuccess = Assert<Equal<Success<ReturnType<typeof ai.image.status>>, ImageStatus>>
type ResultSuccess = Assert<Equal<Success<ReturnType<typeof ai.image.result>>, ImageResponse>>
type CancelSuccess = Assert<Equal<Success<ReturnType<typeof ai.image.cancel>>, void>>
void (true satisfies StartSuccess)
void (true satisfies StatusSuccess)
void (true satisfies ResultSuccess)
void (true satisfies CancelSuccess)

// @ts-expect-error Image requests use `n`, not `count`.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", count: 2 })
// @ts-expect-error Exact sizes are provider options, not common fields.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", size: "1024x1024" })
// @ts-expect-error Aspect ratios are `${w}:${h}` strings.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", aspect: "wide" })
// @ts-expect-error Image requests do not expose metadata.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", metadata: { trace: true } })
// @ts-expect-error `options` was renamed to `native`.
ai.image.generate({ model: openaiImage, prompt: "A lighthouse", options: { quality: "hd" } })
