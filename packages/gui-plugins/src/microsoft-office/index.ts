import { builtinCatalog } from "@codevista/plugin/gui/builtin"
import { Plugin } from "@codevista/plugin/gui"
import en from "./i18n/en"

/** Read-only previews of Word, Excel and PowerPoint files in the file view. */
export default Plugin.define({
  i18n: builtinCatalog({
    en,
    vi: () => import("./i18n/vi"),
  }),
})
