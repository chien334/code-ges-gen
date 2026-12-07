export * as WebSearchExa from "./exa.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect } from "effect"

export const endpoint = ""

export const Plugin = define({
  id: "opencode.websearch.exa",
  effect: Effect.fn("WebSearchExa.Plugin")(function* (_ctx) {}),
})
