import { intro, log, outro } from "@clack/prompts"
import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { handlePromptErrors } from "../../ui/prompt"

export default Runtime.handler(
  Commands.commands.upgrade,
  Effect.fn("cli.upgrade")(
    function* (_input) {
      intro("Upgrade")
      log.warn("Online self-updates are disabled in CodeVista local-only mode.")
      log.info("Install updated offline packages per docs/offline-install.md.")
      outro("Done")
    },
    (effect) => handlePromptErrors(effect),
  ),
)
