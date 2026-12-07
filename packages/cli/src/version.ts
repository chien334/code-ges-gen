import { Option, Schema } from "effect"

declare const CODEVISTA_VERSION: string
declare const CODEVISTA_CHANNEL: string
declare const CODEVISTA_ARTIFACT: string
declare const CODEVISTA_RELEASE_HIGHLIGHTS: string

const version = typeof CODEVISTA_VERSION === "string" ? CODEVISTA_VERSION : "local"
const channel = typeof CODEVISTA_CHANNEL === "string" ? CODEVISTA_CHANNEL : "local"
const artifact = typeof CODEVISTA_ARTIFACT === "string" ? CODEVISTA_ARTIFACT : "cli"
// Stable release builds embed the release notes' Highlights; every other build has none.
const highlights =
  typeof CODEVISTA_RELEASE_HIGHLIGHTS === "string"
    ? Option.getOrElse(
        Schema.decodeUnknownOption(
          Schema.fromJsonString(Schema.Array(Schema.Struct({ title: Schema.String, body: Schema.String }))),
        )(CODEVISTA_RELEASE_HIGHLIGHTS),
        () => [],
      )
    : []

export {
  version as CODEVISTA_VERSION,
  channel as CODEVISTA_CHANNEL,
  artifact as CODEVISTA_ARTIFACT,
  highlights as CODEVISTA_HIGHLIGHTS,
}
export const CODEVISTA_LOCAL = channel === "local"
