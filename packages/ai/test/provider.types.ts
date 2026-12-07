import { Config } from "effect"
import { ChatCompletions } from "../src/apis.js"
import type { DecisionModelRoute } from "../src/internal.js"
import { Auth } from "../src/route/auth.js"
import { DecisionModel, DecisionModelCompatibility } from "../src/decision.js"
import { EmbeddingModel } from "../src/embedding.js"
import type { ImageModel } from "../src/image.js"
import type { SpeechModel } from "../src/speech.js"
import type { VideoModel } from "../src/video.js"
import { OpenAIChat } from "../src/protocols/openai-chat.js"
import { OpenAIDecisions } from "../src/protocols/openai-decisions.js"
import { OpenAIEmbeddings } from "../src/protocols/openai-embeddings.js"
import { OpenAIImages } from "../src/protocols/openai-images.js"
import { OpenAIResponses } from "../src/protocols/openai-responses.js"
import { Provider } from "../src/provider.js"
import { AnthropicCompatible } from "../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"
import type { LanguageModel } from "../src/schema/index.js"

const configApiKey = Config.Redacted("OPENAI_API_KEY")

const local = Provider.make({
  id: "local",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("LOCAL_API_KEY"),
  apis: { language: OpenAIChat.api },
})

const multi = Provider.make({
  id: "multi",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("MULTI_API_KEY"),
  apis: {
    language: OpenAIResponses.api,
    chat: OpenAIChat.api,
    image: OpenAIImages.api,
    embedding: OpenAIEmbeddings.api,
    decision: OpenAIDecisions.api,
  },
})

const chat: LanguageModel = local().model("m")
local({ apiKey: "key" }).model("m", { api: "chat-completions" })
local({ apiKey: configApiKey, headers: { "x-source": "test" }, native: { temperature: 1 } }).model("m")
local({ apiKey: false }).model("m")

// @ts-expect-error the provider serves no API of that name.
local().model("m", { api: "responses" })

// @ts-expect-error apiKey only accepts string, Redacted<string>, Config<string | Redacted<string>>, or false.
local({ apiKey: true })

const image: ImageModel = OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" }).model(
  "gpt-image-2",
  { api: "openai-images" },
)
multi({ headers: { "x-source": "b" } }).model("gpt-5.4", { api: "chat-completions" })

OpenAICompatible.model("gpt-5.4", { baseURL: "http://localhost:8080/v1", apiKey: "sk-test", reasoningEffort: "high" })
OpenAICompatible.model("gpt-5.4", { baseURL: "http://localhost:8080/v1", apiKey: false })

// @ts-expect-error apiKey only accepts a string or false.
OpenAICompatible.model("gpt-5.4", { baseURL: "http://localhost:8080/v1", apiKey: 123 })

// @ts-expect-error OpenAICompatible requires `baseURL`.
OpenAICompatible.model("deployment")
OpenAICompatible.model("deployment", { baseURL: "http://localhost:8080/v1", apiKey: "key" })

// A model's API and a provider's APIs show their name and kind; the codec, transport and host stay internal.
const name: "chat-completions" = local().apis.language.name
void name
// @ts-expect-error
local().apis.language.protocol
// @ts-expect-error
chat.api.transport
// @ts-expect-error
chat.api.metadataKey
// @ts-expect-error
ChatCompletions.path
ChatCompletions.with({ baseURL: "https://example.test", auth: Provider.apiKey("EXAMPLE_API_KEY") })
// @ts-expect-error cache marker placement is internal.
ChatCompletions.with({ cachePolicy: "none" })
// @ts-expect-error per-model base URLs are internal.
ChatCompletions.with({ baseURL: (modelID: string) => `https://example.test/${modelID}` })

// Auth is data: an API key, its variables and header.
Provider.make({
  id: "signed",
  // @ts-expect-error
  auth: Auth.bearer("token"),
  apis: { language: OpenAIChat.api },
})

// Kind accessors exist for the kinds a provider serves, each on that kind's first API unless `api` names another.
const multiImage: ImageModel = multi().image("gpt-image-2")
multi().embedding("text-embedding-3-small") satisfies EmbeddingModel
multi().decision("gpt-6-luna") satisfies DecisionModel
multi().image("gpt-image-2", { api: "openai-images" })
// @ts-expect-error Anthropic-compatible serves no video API.
AnthropicCompatible.anthropicCompatible({ baseURL: "http://localhost:8080/v1" }).video("model")
// @ts-expect-error a language provider has no image accessor.
local().image("m")
// @ts-expect-error `api` names an API of the accessor's kind.
multi().image("gpt-image-2", { api: "unknown-image-api" })
// @ts-expect-error an image model is not a video model.
multi().image("gpt-image-2") satisfies VideoModel

// Every provider is a `Provider`; the plain type's accessors are optional.
const providers: ReadonlyArray<Provider.Provider> = [
  AnthropicCompatible.anthropicCompatible({ baseURL: "http://localhost:8080/v1" }),
  OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" }),
  local(),
]
void providers
const anyVideo = (provider: Provider.Provider) => provider.video?.("model")
void anyVideo
const anySpeech = (provider: Provider.Provider): SpeechModel | undefined => provider.speech?.("model")
void anySpeech
const served: Provider.Provider = multi()
// @ts-expect-error the plain type doesn't promise any kind.
served.video("model")

// A decision or embedding model's route is only ever a built one; a hand-written `{ id }` is not a route.
const decision = multi().decision("gpt-6-luna")
new DecisionModel({ ...decision, compatibility: DecisionModelCompatibility.make({ mediaInput: "state" }) })
// @ts-expect-error
new DecisionModel({ id: decision.id, provider: decision.provider, route: { id: "x" } })
// @ts-expect-error
EmbeddingModel.make({ id: "m", provider: "p", route: { id: "x" } })

// A media model's route shows its name and how it runs; how it encodes requests and reaches its host stays internal.
const routeID: string = multiImage.route.id
const routeKind: "inline" | "stream" | "queued" = multiImage.route.kind
void routeID
void routeKind
void image
void (undefined as unknown as DecisionModelRoute | undefined)
// @ts-expect-error
multiImage.route.generate
// @ts-expect-error
multi().decision("gpt-6-luna").route.generate
