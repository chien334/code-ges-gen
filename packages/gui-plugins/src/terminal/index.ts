import { builtinCatalog } from "@codevista/plugin/gui/builtin"
import { Plugin } from "@codevista/plugin/gui"
import en from "./i18n/en"

/** Published as `terminal.toggle`; the desktop menu names it. */
export const terminalToggleCommand = { id: "toggle", bind: "ctrl+`" }

export default Plugin.define({
  i18n: builtinCatalog({
    en,
    vi: () => import("./i18n/vi"),
  }),
})
