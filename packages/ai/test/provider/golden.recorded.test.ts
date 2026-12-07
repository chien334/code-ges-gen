import { LanguageModel } from "../../src/effect.js"
import * as Provider from "../../src/provider.js"
import * as OpenAIResponses from "../../src/protocols/openai-responses.js"
import { openAIDefaultOptions } from "../../src/providers/openai-options.js"
import * as AnthropicCompatible from "../../src/providers/anthropic-compatible.js"
import * as OpenAICompatible from "../../src/providers/openai-compatible.js"
import { describeRecordedGoldenScenarios } from "../recorded-golden.js"

const rawOpenAIResponses = Provider.make({
  id: "openai",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  baseURL: "https://api.openai.com/v1",
  apis: { "openai-responses": OpenAIResponses.api },
})({ apiKey: process.env.OPENAI_API_KEY ?? "fixture" }).model("gpt-5.5")

const openAIResponses = LanguageModel.update(rawOpenAIResponses, {
  api: rawOpenAIResponses.api.with({ options: { native: openAIDefaultOptions("gpt-5.5") } }),
})
const minimax = AnthropicCompatible.anthropicCompatible({
  apiKey: process.env.MINIMAX_API_KEY ?? "fixture",
  baseURL: "https://api.minimax.io/anthropic/v1",
  provider: "minimax",
}).model("MiniMax-M3")
const together = OpenAICompatible.openaiCompatible({
  provider: "togetherai",
  baseURL: "https://api.together.xyz/v1",
  apiKey: process.env.TOGETHER_API_KEY ?? process.env.TOGETHER_AI_API_KEY ?? "fixture",
}).model("meta-llama/Llama-3.3-70B-Instruct-Turbo")

describeRecordedGoldenScenarios([
  {
    name: "OpenAI Responses gpt-5.5",
    prefix: "openai-responses",
    model: openAIResponses,
    requires: ["OPENAI_API_KEY"],
    tags: ["flagship"],
    scenarios: [
      { id: "reasoning", temperature: false },
      { id: "reasoning-continuation", temperature: false },
      { id: "tool-loop", temperature: false },
      { id: "image-tool-result", temperature: false, maxTokens: 40 },
    ],
  },
  {
    name: "MiniMax M3 Anthropic-compatible",
    prefix: "anthropic-compatible-messages",
    protocol: "anthropic-messages",
    model: minimax,
    requires: ["MINIMAX_API_KEY"],
    options: { redact: { allowRequestHeaders: ["anthropic-version"] } },
    scenarios: ["text", "tool-call", "tool-loop"],
  },
  {
    name: "TogetherAI Llama 3.3 70B",
    prefix: "openai-compatible-chat",
    model: together,
    requires: ["TOGETHER_API_KEY"],
    scenarios: [
      {
        id: "text",
        cassette: "openai-compatible-chat/togetherai-streams-text",
        prompt: "Reply with exactly: Hello!",
        maxTokens: 20,
      },
      { id: "tool-call", cassette: "openai-compatible-chat/togetherai-streams-tool-call" },
    ],
  },
])
