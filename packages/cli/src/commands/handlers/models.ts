import { OpenCode } from "@codevista/client"
import { Service } from "@codevista/client/effect/service"
import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServerConnection } from "../../services/server-connection"
import { waitForPlugins } from "../../services/plugin-startup"

const LOCAL_PROVIDER_EMPTY_STATE = [
  "No models configured.",
  "",
  "Configure a local provider (ollama, vllm, lmstudio, openai-compatible, or anthropic-compatible)",
  "with an explicit baseURL in codevista.json, for example:",
  "",
  "{",
  '  "provider": {',
  '    "ollama": {',
  '      "options": { "baseURL": "http://127.0.0.1:11434/v1" },',
  '      "models": { "qwen2.5-coder:7b": {} }',
  "    }",
  "  }",
  "}",
  "",
  "See docs/local-providers.md for vLLM, LM Studio, OpenAI-compatible, and Anthropic-compatible examples.",
].join(EOL)

export default Runtime.handler(
  Commands.commands.models,
  Effect.fn("cli.models")(function* () {
    const server = yield* ServerConnection.resolve()
    const client = OpenCode.make({
      baseUrl: server.endpoint.url,
      headers: Service.headers(server.endpoint),
    })
    yield* waitForPlugins(client, process.cwd())
    const response = yield* Effect.promise(() => client.model.list({ location: { directory: process.cwd() } }))
    const models = response.data
      .map((model) => `${model.providerID}/${model.id}`)
      .toSorted((a, b) => a.localeCompare(b))
    if (models.length === 0) {
      process.stdout.write(LOCAL_PROVIDER_EMPTY_STATE + EOL)
      return
    }
    process.stdout.write(models.join(EOL) + EOL)
  }),
)
