import { intro, log, outro } from "@clack/prompts"
import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { t } from "../../i18n"
import { handlePromptErrors } from "../../ui/prompt"

export default Runtime.handler(
  Commands.commands.upgrade,
  Effect.fn("cli.upgrade")(
    function* (_input) {
      intro(t("cli.cmd.upgrade.intro"))
      log.warn(t("cli.cmd.upgrade.offlineNotice"))
      log.info(t("cli.cmd.upgrade.offlineDocsHint"))
      outro(t("cli.cmd.upgrade.done"))
    },
    (effect) => handlePromptErrors(effect),
  ),
)
