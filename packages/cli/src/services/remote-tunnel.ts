export * as RemoteTunnel from "./remote-tunnel"

import { Effect } from "effect"

const DISABLED_MESSAGE = "Remote tunnels are disabled in CodeVista local-only mode."

export const run = Effect.fnUntraced(function* (input: {
  readonly route: string
  readonly target: string
  readonly onURL: (url: string | undefined) => void
}) {
  input.onURL(undefined)
  yield* Effect.logWarning(DISABLED_MESSAGE)
})

export const ensure = Effect.fnUntraced(function* () {
  return yield* Effect.fail(new Error(DISABLED_MESSAGE)) as Effect.Effect<string, Error>
})

export const hostname = Effect.fnUntraced(function* (_route: string) {
  return undefined as string | undefined
})
