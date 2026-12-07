export * as WebSearchParallel from "./parallel.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect } from "effect"

export const endpoint = ""

export const Plugin = define({
  id: "opencode.websearch.parallel",
  effect: Effect.fn("WebSearchParallel.Plugin")(function* (_ctx) {}),
})
