import { expect } from "bun:test"
import { Voice } from "@codevista/core/voice"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"

const it = testEffect(Voice.layer)

it.effect("returns no cloud voice models in local-only mode", () =>
  Effect.gen(function* () {
    const voice = yield* Voice.Service
    expect(yield* voice.models()).toEqual({ models: [] })
  }),
)

it.effect("rejects realtime voice sessions in local-only mode", () =>
  Effect.gen(function* () {
    const voice = yield* Voice.Service
    const error = yield* voice
      .session({
        model: "gpt-realtime-2.1",
        transport: { type: "websocket" },
      })
      .pipe(Effect.flip)
    expect(error).toMatchObject({
      _tag: "Voice.InvalidRequestError",
      message: "Unsupported voice model: gpt-realtime-2.1. Voice realtime sessions are disabled in local-only mode.",
    })
  }),
)
