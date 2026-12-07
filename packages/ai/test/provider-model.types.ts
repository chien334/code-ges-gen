import { AnthropicCompatible } from "../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"
import { OpenAICompatibleResponses } from "../src/providers/openai-compatible-responses.js"

OpenAICompatible.model("gpt-oss-120b", { baseURL: "http://localhost:11434/v1" })
OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" }).model("gpt-image-1", {
  api: "openai-images",
})
OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" }).model("decision", { api: "system-one" })
OpenAICompatibleResponses.model("gpt-oss-120b", { baseURL: "http://localhost:11434/v1" })
AnthropicCompatible.model("claude-sonnet-4-6", { baseURL: "http://localhost:8080/v1" })

OpenAICompatible.model("gpt-oss-120b", { baseURL: "http://localhost:11434/v1", apiKey: "key" })
AnthropicCompatible.model("claude-sonnet-4-6", { baseURL: "http://localhost:8080/v1", apiKey: "key" })

// @ts-expect-error OpenAI-compatible models still require a base URL.
OpenAICompatible.model("model")
// @ts-expect-error OpenAI-compatible responses models still require a base URL.
OpenAICompatibleResponses.model("model")
// @ts-expect-error Anthropic-compatible models still require a base URL.
AnthropicCompatible.model("model")

const compatibleConfig: OpenAICompatible.Settings = { baseURL: "https://example.com/v1" }
const responsesConfig: OpenAICompatibleResponses.Settings = { baseURL: "https://example.com/v1" }
const anthropicConfig: AnthropicCompatible.Settings = { baseURL: "https://example.com/v1" }

OpenAICompatible.openaiCompatible(compatibleConfig)
OpenAICompatibleResponses.openaiCompatibleResponses(responsesConfig)
AnthropicCompatible.anthropicCompatible(anthropicConfig)
