export * as PluginUpdate from "./update.js"

import { Context, Effect, Layer, PubSub, Stream } from "effect"
import { Npm } from "@codevista/util/npm"
import { EffectFlock } from "@codevista/util/effect-flock"
import { makeGlobalNode } from "@codevista/util/effect/app-node"
import { KeyedMutex } from "../effect/keyed-mutex.js"

/** How often package plugins are checked for newer versions. */
export const interval = 24 * 60 * 60 * 1_000

interface Change {
  readonly target: string
  readonly outdated: boolean
  readonly updating: boolean
}

export interface Interface {
  readonly check: (target: string, options?: { readonly refresh?: boolean }) => Effect.Effect<boolean>
  readonly update: (target: string) => Effect.Effect<void, Npm.InstallFailedError | EffectFlock.LockError>
  readonly changes: () => Stream.Stream<Change>
  /** Emits the number of each new check interval. Checks after it ask the registry or Git remote again. */
  readonly intervals: () => Stream.Stream<number>
}

export class Service extends Context.Service<Service, Interface>()("@codevista/PluginUpdate") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const npm = yield* Npm.Service
    const locks = KeyedMutex.makeUnsafe<string>()
    const status = new Map<string, { readonly outdated: boolean; readonly cycle: number }>()
    const changes = yield* PubSub.unbounded<Change>()
    const intervals = yield* PubSub.unbounded<number>()
    let cycle = 0
    if (npm !== Npm.unsupportedService) {
      yield* Effect.sleep(interval).pipe(
        Effect.andThen(Effect.suspend(() => PubSub.publish(intervals, ++cycle))),
        Effect.forever,
        Effect.forkScoped,
      )
    }

    return Service.of({
      check: (target) =>
        locks.withLock(target)(
          Effect.sync(() => {
            // Runtime npm registry update checks are disabled in CodeVista air-gap mode.
            status.set(target, { outdated: false, cycle })
            return false
          }),
        ),
      // Runtime npm package updates are disabled in CodeVista air-gap mode.
      update: (target) =>
        locks.withLock(target)(
          Effect.gen(function* () {
            yield* PubSub.publish(changes, { target, outdated: false, updating: false })
            return yield* new Npm.InstallFailedError({
              add: [target],
              dir: "",
              cause: new Error(
                `Runtime npm package updates are disabled in CodeVista air-gap mode (blocked "${target}")`,
              ),
            })
          }),
        ),
      changes: () => Stream.fromPubSub(changes),
      intervals: () => Stream.fromPubSub(intervals),
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Npm.node] })
