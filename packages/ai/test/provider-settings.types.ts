import { AnthropicMessages } from "../src/protocols/anthropic-messages.js"
import { OpenAIChat } from "../src/protocols/openai-chat.js"
import { OpenAIResponses } from "../src/protocols/openai-responses.js"
import { Provider } from "../src/provider.js"
import { AnthropicCompatible, type AnthropicNativeOptionsInput } from "../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"
import { OpenAICompatibleResponses } from "../src/providers/openai-compatible-responses.js"
import type { OpenAIOptionsInput } from "../src/providers/openai-options.js"

type Equal<A, B> = [A, B] extends [B, A] ? true : false
type Assert<T extends true> = T

const local = Provider.make({
  id: "local",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("LOCAL_API_KEY"),
  apis: { language: OpenAIChat.api },
})

const responses = Provider.make({
  id: "responses",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("LOCAL_API_KEY"),
  apis: { language: OpenAIResponses.api.with<OpenAIOptionsInput>({}), chat: OpenAIChat.api },
})

const anthropic = Provider.make({
  id: "anthropic-local",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("ANTHROPIC_API_KEY"),
  apis: { language: AnthropicMessages.api.with<AnthropicNativeOptionsInput>({}) },
})

// A provider's settings are its connection settings, its default API's declared options and its own settings.
OpenAICompatible.openaiCompatible({
  apiKey: "key",
  baseURL: "https://proxy.test/v1",
  reasoningEffort: "high",
  serviceTier: "priority",
})
OpenAICompatibleResponses.openaiCompatibleResponses({
  apiKey: "key",
  baseURL: "https://proxy.test/v1",
  reasoningEffort: "high",
})
AnthropicCompatible.anthropicCompatible({
  apiKey: "key",
  baseURL: "https://proxy.test/v1",
  effort: "high",
})
responses({ reasoningEffort: "high" })
anthropic({ effort: "high" })

// Options a provider doesn't declare go in `native`.
OpenAICompatible.openaiCompatible({ baseURL: "https://proxy.test/v1", native: { custom: true } })
local({ native: { temperature: 1 } })

// @ts-expect-error `baseURL` is the setting's name.
OpenAICompatible.openaiCompatible({ baseUrl: "https://proxy.test/v1" })
// @ts-expect-error `apiKey` is the setting's name.
OpenAICompatible.openaiCompatible({ baseURL: "https://proxy.test/v1", api_key: "sk-test" })
// @ts-expect-error an index signature on the API's options doesn't open the settings.
anthropic({ custom: true })
// @ts-expect-error a provider made from data takes only the keys it declares.
local({ temperature: 1 })
// @ts-expect-error declared options keep their types.
responses({ reasoningEffort: 1 })
// @ts-expect-error OpenAICompatible needs `baseURL`.
OpenAICompatible.openaiCompatible({ apiKey: "key" })
// @ts-expect-error AnthropicCompatible needs `baseURL`.
AnthropicCompatible.anthropicCompatible({ apiKey: "key" })

// Package paths take settings as config files write them: any other key is sent as a provider option.
OpenAICompatible.model("openai/gpt-oss-120b", {
  baseURL: "https://proxy.test/v1",
  reasoningEffort: "high",
  custom: { nested: true },
})
OpenAICompatible.model("gpt-5.4", { baseURL: "https://proxy.test/v1", api_key: "still a provider option here" })
// @ts-expect-error declared keys keep their types at package paths too.
OpenAICompatible.model("openai/gpt-oss-120b", { baseURL: "https://proxy.test/v1", reasoningEffort: 1 })
// @ts-expect-error package paths keep required settings.
OpenAICompatible.model("deployment", { apiKey: "key" })

// `Settings` is derived from the provider function, so nothing is declared twice.
type CompatibleSettings = Assert<
  Equal<OpenAICompatible.Settings, Provider.SettingsOf<typeof OpenAICompatible.openaiCompatible>>
>
type ResponsesSettings = Assert<
  Equal<
    OpenAICompatibleResponses.Settings,
    Provider.SettingsOf<typeof OpenAICompatibleResponses.openaiCompatibleResponses>
  >
>
type AnthropicSettings = Assert<
  Equal<AnthropicCompatible.Settings, Provider.SettingsOf<typeof AnthropicCompatible.anthropicCompatible>>
>

void (true satisfies CompatibleSettings)
void (true satisfies ResponsesSettings)
void (true satisfies AnthropicSettings)
