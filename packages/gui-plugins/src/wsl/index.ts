import { builtinCatalog } from "@codevista/plugin/gui/builtin"
import { Plugin } from "@codevista/plugin/gui"
import en from "./i18n/en"

export default Plugin.define({
  os: ["windows"],
  i18n: builtinCatalog({
    en,
    vi: () => import("./i18n/vi"),
  }),
})
