export * as Voice from "./voice.js"

import { makeLocationNode } from "@codevista/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"

export type RealtimeTransportType = "webrtc" | "websocket"

export type RealtimeTransportInput =
  | { readonly type: "webrtc"; readonly sdp: string; readonly dcid?: number }
  | { readonly type: "websocket" }

export type RealtimeTransport =
  | { readonly type: "webrtc"; readonly sdp: string }
  | { readonly type: "websocket"; readonly url: string; readonly token: string; readonly expiresAt: number }

export type RealtimeSession = Record<string, unknown>

export interface ModelInfo {
  readonly model: string
  readonly name: string
  readonly engine: string
  readonly provider: string
  readonly transports: readonly RealtimeTransportType[]
  readonly available: boolean
}

export interface Models {
  readonly models: readonly ModelInfo[]
  readonly default?: string
}

export interface SessionInput {
  readonly model: string
  readonly session?: RealtimeSession
  readonly transport: RealtimeTransportInput
}

export class InvalidRequestError extends Schema.TaggedError<InvalidRequestError>()("Voice.InvalidRequestError", {
  message: Schema.String,
}) {}

export class UnavailableError extends Schema.TaggedError<UnavailableError>()("Voice.UnavailableError", {
  message: Schema.String,
  service: Schema.optional(Schema.String),
}) {}

export type Error = InvalidRequestError | UnavailableError

export interface Interface {
  readonly models: () => Effect.Effect<Models>
  readonly session: (input: SessionInput) => Effect.Effect<RealtimeTransport, Error>
}

export class Service extends Context.Service<Service, Interface>()("@codevista/Voice") {}

export const layer = Layer.succeed(
  Service,
  Service.of({
    models: () => Effect.succeed({ models: [] }),
    session: (input) =>
      Effect.fail(
        new InvalidRequestError({
          message: `Unsupported voice model: ${input.model}. Voice realtime sessions are disabled in local-only mode.`,
        }),
      ),
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [],
})
