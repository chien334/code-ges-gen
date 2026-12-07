export * as WellKnownPlugin from "./plugin.js"

import { define } from "@codevista/plugin/effect/plugin"
import { Effect } from "effect"

export const Plugin = define({
  id: "opencode.wellknown",
  effect: Effect.fn(function* (_ctx) {}),
})
