import { Effect } from "effect"
import {
  AI,
  ai,
  CompactionPart,
  LanguageModel,
  StreamEvent,
  type LLMRequest,
  Message,
  ProviderID,
} from "../../src/effect.js"
import { OpenAIChat } from "../../src/protocols/openai-chat.js"
import { OpenAIResponses } from "../../src/protocols/openai-responses.js"
import { Provider } from "../../src/provider.js"
import { AnthropicCompatible } from "../../src/providers/anthropic-compatible.js"
import { OpenAICompatibleResponses } from "../../src/providers/openai-compatible-responses.js"
import type { OpenAIOptionsInput } from "../../src/providers/openai-options.js"

const responsesProvider = Provider.make({
  id: "responses-local",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  apis: {
    language: OpenAIResponses.api.with<OpenAIOptionsInput>({}),
    chat: OpenAIChat.api,
  },
})
const responsesModelEntry = Provider.entrypoint(responsesProvider)

const responsesModel = responsesProvider({
  contextManagement: [{ type: "compaction", compactThreshold: 100000 }],
}).model("gpt-5.3-codex")
ai.compact(ai.request({ model: responsesModel, prompt: "hello" }))

for (const model of [
  responsesProvider().model("fixture"),
  responsesModelEntry("fixture", {}),
  LanguageModel.update(responsesModel, { api: responsesModel.api.with({ baseURL: "https://fixture.test" }) }),
  LanguageModel.update(responsesModel, { options: { maxTokens: 100 } }),
  LanguageModel.make(LanguageModel.input(responsesModel)),
]) {
  ai.compact(ai.request({ model, prompt: "hello" }))
}

const anthropicProvider = AnthropicCompatible.anthropicCompatible({ baseURL: "https://example.com" })
const unsupported = {
  anthropic: ai.request({ model: anthropicProvider.model("fixture"), prompt: "Hello" }),
  chat: ai.request({ model: responsesProvider().model("fixture", { api: "chat-completions" }), prompt: "Hello" }),
  compatible: ai.request({
    model: OpenAICompatibleResponses.openaiCompatibleResponses({ baseURL: "https://example.com" }).model("fixture"),
    prompt: "Hello",
  }),
}
// @ts-expect-error Anthropic has no standalone compact endpoint.
ai.compact(unsupported.anthropic)
// @ts-expect-error Chat does not expose Responses compaction.
ai.compact(unsupported.chat)
// @ts-expect-error Protocol compatibility does not guarantee endpoint support.
ai.compact(unsupported.compatible)
AI.Service.use((client) => {
  // @ts-expect-error The service enforces the same capability as the convenience function.
  return client.compact(unsupported.anthropic)
})

const request = ai.request({ model: responsesModel, prompt: "hello" })
ai.compact({ ...request, messages: [Message.user("continue")] })
ai.compact({ ...request })
const switched = { ...request, model: anthropicProvider.model("fixture") }
// @ts-expect-error Switching models replaces, rather than inherits, the capability.
ai.compact(switched)
ai.compact({ ...switched, model: responsesModel })
ai.compact(
  // @ts-expect-error Replacing the API also replaces compaction capability.
  ai.request({
    model: LanguageModel.update(responsesModel, { api: anthropicProvider.model("fixture").api }),
    prompt: "Hello",
  }),
)

declare const dynamicModel: LanguageModel
declare const dynamicPatch: Partial<LLMRequest>
const dynamicRequest = ai.request({ model: dynamicModel, prompt: "hello" })
// @ts-expect-error A dynamically selected model must be narrowed first.
ai.compact(dynamicRequest)
if (ai.canCompact(dynamicRequest)) ai.compact(dynamicRequest)
// @ts-expect-error An optional model override cannot retain the old capability statically.
ai.compact({ ...request, ...dynamicPatch })

const checkpoint = CompactionPart.make({ provider: ProviderID.make("openai"), id: "cmp_1", encrypted: "opaque" })
const provider = ProviderID.make("anthropic")
CompactionPart.make({ provider, text: "summary" })
CompactionPart.make({ provider, text: null })
// @ts-expect-error A checkpoint must have a representation.
CompactionPart.make({ provider })
// @ts-expect-error Encrypted and summary representations are mutually exclusive.
CompactionPart.make({ provider, encrypted: "opaque", text: "summary" })
// @ts-expect-error A failed summary cannot also carry encrypted content.
StreamEvent.compaction({ provider, encrypted: "opaque", text: null })
// @ts-expect-error The canonical message type also enforces the invariant.
Message.assistant({ type: "compaction", provider })
if (checkpoint.encrypted !== undefined) {
  checkpoint.encrypted satisfies string
  checkpoint.text satisfies undefined
}
if (checkpoint.text !== undefined) {
  checkpoint.text satisfies string | null
  checkpoint.encrypted satisfies undefined
}
checkpoint.encrypted
// @ts-expect-error Compaction parts do not contain a generic provider payload.
checkpoint.value
ai.compact(ai.request({ model: responsesModel, prompt: "hello" })).pipe(
  Effect.map((result) => {
    result.replacement satisfies ReadonlyArray<Message>
    // @ts-expect-error The replacement window is named explicitly; the old field is not an alias.
    result.messages
    // @ts-expect-error Compaction returns replacement history, not a synthetic assistant message.
    result.message
  }),
)
ai.request({
  model: responsesModel,
  prompt: "Hello",
  native: {
    // @ts-expect-error A token threshold is numeric.
    contextManagement: [{ type: "compaction", compactThreshold: "100000" }],
  },
})
const anthropic = anthropicProvider.model("claude-opus-4-6")
ai.request({
  model: anthropic,
  prompt: "Hello",
  native: {
    contextManagement: {
      edits: [{ type: "compact_20260112", pauseAfterCompaction: true, instructions: "Summarize without using tools" }],
    },
  },
})
ai.request({
  model: anthropic,
  prompt: "Hello",
  native: {
    // @ts-expect-error A pause setting is boolean.
    contextManagement: { edits: [{ type: "compact_20260112", pauseAfterCompaction: "yes" }] },
  },
})

// Plain inputs compact without `ai.request(...)`, and a model alone can be narrowed.
ai.compact({ model: responsesProvider().model("fixture"), messages: [Message.user("continue")] })
