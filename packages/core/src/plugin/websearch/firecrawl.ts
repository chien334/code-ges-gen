export * as WebSearchFirecrawl from "./firecrawl.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect } from "effect"

export const endpoint = ""

export const Plugin = define({
  id: "opencode.websearch.firecrawl",
  effect: Effect.fn("WebSearchFirecrawl.Plugin")(function* (_ctx) {}),
})
