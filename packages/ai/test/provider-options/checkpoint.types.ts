import { Effect } from "effect"
import {
  ai,
  CompactionCheckpointResponse,
  CompactionResponse,
  LanguageModel,
  type LLMRequest,
} from "../../src/effect.js"
import { Api } from "../../src/api.js"
import { OpenAIChat } from "../../src/protocols/openai-chat.js"
import { OpenAIResponses } from "../../src/protocols/openai-responses.js"
import { Provider } from "../../src/provider.js"
import { AnthropicCompatible } from "../../src/providers/anthropic-compatible.js"
import { OpenAICompatibleResponses } from "../../src/providers/openai-compatible-responses.js"
import { Service } from "../../src/ai.js"
import { AI } from "../../src/index.js"
import type { WebSocketChannelExecutor } from "../../src/route/transport/index.js"

declare const webSocket: WebSocketChannelExecutor
const responses = {
  name: "responses",
  kind: "language",
  protocol: OpenAIResponses.protocol,
  path: OpenAIResponses.PATH,
  transport: OpenAIResponses.transport,
} as const
const responsesProvider = Provider.make({
  id: "responses-local",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  apis: {
    language: OpenAIResponses.api,
    chat: OpenAIChat.api,
  },
})
const endpointOnlyProvider = Provider.make({
  id: "endpoint-only",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("API_KEY"),
  apis: {
    language: Api.http({ ...responses, compact: { endpoint: OpenAIResponses.api.compact.endpoint } }),
  },
})

const responsesModelEntry = Provider.entrypoint(responsesProvider)
const endpointOnlyEntry = Provider.entrypoint(endpointOnlyProvider)
const model = responsesProvider().model("fixture")
const request = ai.request({ model, prompt: "hello" })
ai.compact(request, { mechanism: "endpoint" }).pipe(Effect.map((result) => result satisfies CompactionResponse))
ai.compact(request, { mechanism: "trigger", webSocket }).pipe(
  Effect.map((result) => {
    result satisfies CompactionCheckpointResponse
    result.checkpoint.encrypted satisfies string
    result.responseID satisfies string
    // @ts-expect-error A trigger does not return replacement history.
    result.replacement
  }),
)
// @ts-expect-error Endpoint compaction does not accept a WebSocket executor.
ai.compact(request, { mechanism: "endpoint", webSocket })
// @ts-expect-error Omitting mechanism selects the HTTP endpoint.
ai.compact(request, { webSocket })
// @ts-expect-error Unknown mechanisms do not have a permissive fallback overload.
ai.compact(request, { mechanism: "other" })

for (const selected of [
  model,
  responsesModelEntry("fixture", {}),
  LanguageModel.make({ id: "fixture", provider: "responses-local", api: model.api.with({ baseURL: "https://fixture.test" }) }),
  LanguageModel.make(LanguageModel.input(model)),
  LanguageModel.update(model, { options: { maxTokens: 100 } }),
]) {
  ai.compact(ai.request({ model: selected, prompt: "Hello" }), { mechanism: "trigger" })
}
ai.compact({ ...request }, { mechanism: "trigger" })
ai.compact({ ...request, messages: [] }, { mechanism: "trigger" })

const endpointOnly = endpointOnlyProvider().model("fixture")
// @ts-expect-error Endpoint-only support must not inherit trigger operation.
ai.compact(ai.request({ model: endpointOnly, prompt: "Hello" }), { mechanism: "trigger" })
ai.compact(ai.request({ model: endpointOnlyEntry("fixture", {}), prompt: "Hello" }), {
  // @ts-expect-error Package entrypoint must preserve narrower capability.
  mechanism: "trigger",
})

const unsupported = {
  anthropic: ai.request({
    model: AnthropicCompatible.anthropicCompatible({ baseURL: "https://example.com" }).model("fixture"),
    prompt: "Hello",
  }),
  chat: ai.request({ model: responsesProvider().model("fixture", { api: "chat-completions" }), prompt: "Hello" }),
  compatible: ai.request({
    model: OpenAICompatibleResponses.openaiCompatibleResponses({ baseURL: "https://example.com" }).model("fixture"),
    prompt: "Hello",
  }),
}
// @ts-expect-error Anthropic does not expose trigger compaction.
ai.compact(unsupported.anthropic, { mechanism: "trigger" })
// @ts-expect-error Chat Completions does not expose trigger compaction.
ai.compact(unsupported.chat, { mechanism: "trigger" })
// @ts-expect-error Generic protocol compatibility does not grant trigger support.
ai.compact(unsupported.compatible, { mechanism: "trigger" })
// @ts-expect-error Changing the model replaces its capability.
ai.compact({ ...request, model: endpointOnly }, { mechanism: "trigger" })
ai.compact(ai.request({ model: LanguageModel.update(model, { api: endpointOnly.api }), prompt: "Hello" }), {
  // @ts-expect-error Changing the API replaces its capability.
  mechanism: "trigger",
})
ai.compact(
  ai.request({
    model: LanguageModel.make({
      id: "fixture",
      provider: "responses-local",
      api: Api.http({ ...responses, compact: { endpoint: OpenAIResponses.api.compact.endpoint } }),
    }),
    prompt: "Hello",
  }),
  // @ts-expect-error Replacing the API's operations does not retain the old trigger capability.
  { mechanism: "trigger" },
)

declare const dynamic: LLMRequest
declare const patch: Partial<LLMRequest>
const withoutOperations = ai.request({
  model: LanguageModel.make({ id: "fixture", provider: "responses-local", api: Api.http(responses) }),
  prompt: "Hello",
})
// @ts-expect-error An API without operations has no trigger support.
ai.compact(withoutOperations, { mechanism: "trigger" })

// @ts-expect-error Dynamic models must be narrowed.
ai.compact(dynamic, { mechanism: "trigger" })
if (ai.canCompact(dynamic, { mechanism: "trigger" })) {
  ai.compact(dynamic, { mechanism: "trigger" })
  Service.use((client) => client.compact(dynamic, { mechanism: "trigger" }))
}
if (ai.canCompact(dynamic)) {
  ai.compact(dynamic)
  // @ts-expect-error Endpoint narrowing does not grant trigger support.
  ai.compact(dynamic, { mechanism: "trigger" })
}
// @ts-expect-error A dynamic model override cannot preserve trigger support.
ai.compact({ ...request, ...patch }, { mechanism: "trigger" })

const client = AI.make()
void client.compact(request).then((result) => result satisfies CompactionResponse)
void client.compact(request, { mechanism: "trigger", signal: AbortSignal.timeout(1) }).then((result) => {
  result satisfies CompactionCheckpointResponse
  // @ts-expect-error A trigger does not return replacement history.
  result.replacement
})
// @ts-expect-error The Promise API takes no Effect-typed WebSocket executor.
void client.compact(request, { mechanism: "trigger", webSocket })
// @ts-expect-error Endpoint-only API must not inherit trigger operation.
void client.compact(ai.request({ model: endpointOnly, prompt: "Hello" }), { mechanism: "trigger" })
// @ts-expect-error Chat Completions does not expose explicit compaction.
void client.compact(unsupported.chat)
// @ts-expect-error Dynamic models must be narrowed.
void client.compact(dynamic)
if (ai.canCompact(dynamic, { mechanism: "trigger" })) void client.compact(dynamic, { mechanism: "trigger" })
