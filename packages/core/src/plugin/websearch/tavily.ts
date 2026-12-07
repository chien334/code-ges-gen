export * as WebSearchTavily from "./tavily.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect } from "effect"

export const endpoint = ""

export const Plugin = define({
  id: "opencode.websearch.tavily",
  effect: Effect.fn("WebSearchTavily.Plugin")(function* (_ctx) {}),
})
