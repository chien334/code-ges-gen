export * as WebSearchTinyFish from "./tinyfish.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect } from "effect"

export const endpoint = ""

export const Plugin = define({
  id: "opencode.websearch.tinyfish",
  effect: Effect.fn("WebSearchTinyFish.Plugin")(function* (_ctx) {}),
})
