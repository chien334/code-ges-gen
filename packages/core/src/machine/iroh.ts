export * as Iroh from "./iroh.js"

import { Context, Effect, type Scope } from "effect"
import type { Identity } from "./identity.js"
import loadBinding, { type BiStream, type Endpoint } from "./iroh-binding.js"
import { Link } from "./link.js"
import type { Machines } from "./machines.js"

const DISABLED_MESSAGE = "Peer-to-peer Iroh networking is disabled in CodeVista local-only mode."
const CHUNK = 64 * 1024
const STALL = "60 seconds"

export const Testing = Context.Reference<{
  readonly offline: boolean
  readonly load: typeof loadBinding
  readonly watch: (endpoint: Endpoint) => void
}>("@codevista/MachineIroh/Testing", { defaultValue: () => ({ offline: false, load: loadBinding, watch: () => {} }) })

export const listen = Effect.fn("Iroh.listen")(function* (
  _admit: Effect.Effect<boolean>,
): Effect.fn.Return<Endpoint, Error, Identity.Service | Machines.Service | Scope.Scope> {
  return yield* Effect.fail(new Error(DISABLED_MESSAGE))
})

export const carrier = (stream: BiStream, drop: () => void): Link.Carrier => {
  let held = new Uint8Array(0)
  let offset = 0
  let end = 0
  const fill = (length: number) =>
    Effect.gen(function* () {
      while (end - offset < length) {
        const read = new Uint8Array(yield* Effect.tryPromise(() => stream.recv.read(CHUNK)))
        if (read.length === 0) return yield* new Link.Closed()
        if (held.length - end < read.length) {
          const next = new Uint8Array(Math.max(length, end - offset + read.length))
          next.set(held.subarray(offset, end))
          held = next
          end -= offset
          offset = 0
        }
        held.set(read, end)
        end += read.length
      }
    })
  return {
    send: (message) => {
      const framed = new Uint8Array(2 + message.length)
      new DataView(framed.buffer).setUint16(0, message.length)
      framed.set(message, 2)
      return Effect.tryPromise(() => {
        const bytes = new Array<number>(framed.length)
        for (let i = 0; i < framed.length; i++) bytes[i] = framed[i]
        return stream.send.writeAll(bytes)
      }).pipe(
        Effect.timeout(STALL),
        Effect.catchCause(() => Effect.sync(drop)),
      )
    },
    receive: Effect.gen(function* () {
      yield* fill(2)
      const length = (held[offset] << 8) | held[offset + 1]
      yield* fill(2 + length)
      const message = held.slice(offset + 2, offset + 2 + length)
      offset += 2 + length
      return message
    }).pipe(Effect.mapError(() => new Link.Closed())),
  }
}
