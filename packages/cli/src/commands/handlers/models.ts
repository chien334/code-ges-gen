import { OpenCode } from "@codevista/client"
import { Service } from "@codevista/client/effect/service"
import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { t } from "../../i18n"
import { ServerConnection } from "../../services/server-connection"
import { waitForPlugins } from "../../services/plugin-startup"

function emptyModelsMessage(): string {
  return [
    t("cli.empty.models.title"),
    "",
    t("cli.empty.models.hint"),
    "",
    "{",
    '  "providers": {',
    '    "ollama": {',
    '      "settings": { "baseURL": "http://127.0.0.1:11434/v1" },',
    '      "models": { "qwen2.5-coder:7b": {} }',
    "    }",
    "  }",
    "}",
    "",
    t("cli.empty.models.ollama"),
    t("cli.empty.models.vllm"),
    t("cli.empty.models.lmstudio"),
    t("cli.empty.models.openaiCompatible"),
    t("cli.empty.models.anthropicCompatible"),
    "",
    t("cli.empty.models.docsHint"),
  ].join(EOL)
}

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
      process.stdout.write(emptyModelsMessage() + EOL)
      return
    }
    process.stdout.write(models.join(EOL) + EOL)
  }),
)
