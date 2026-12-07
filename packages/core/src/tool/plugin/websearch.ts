export * as WebSearchTool from "./websearch.js"

import type { Context } from "@codevista/plugin/effect/plugin"
import { Effect, Schema } from "effect"

export const name = "websearch"
export const NO_RESULTS = "Web search is disabled in CodeVista local-only mode."

export const description = "Web search is disabled in CodeVista local-only mode."

export const Input = Schema.Struct({
  query: Schema.String.annotate({ description: "Websearch query" }),
})

export const Plugin = {
  id: "opencode.tool.websearch",
  effect: Effect.fn("WebSearchTool.Plugin")(function* (_ctx: Context) {}),
}
