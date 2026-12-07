import { ai } from "../src/index.js"
import { AnthropicCompatible } from "../src/providers/anthropic-compatible.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"
import { OpenAICompatibleResponses } from "../src/providers/openai-compatible-responses.js"

const models = [
  OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" }).model("x"),
  OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:11434/v1" }).model("x", { api: "chat-completions" }),
  OpenAICompatibleResponses.openaiCompatibleResponses({ baseURL: "http://localhost:11434/v1" }).model("x"),
  AnthropicCompatible.anthropicCompatible({ baseURL: "http://localhost:8080/v1" }).model("x"),
]

for (const model of models) {
  void ai.generate({ model, prompt: "Say hi" })
}
