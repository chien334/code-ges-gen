export * as BrowserTunnelGateway from "./browser-tunnel.js"

import { EgressPolicy, StreamWire } from "@codevista/plugin-browser/experimental/stream"
import { BrowserTunnelHost } from "@codevista/plugin-browser/experimental/tunnel-host"
import type { Location } from "@codevista/schema/location"
import type { Session } from "@codevista/schema/session"
import { makeGlobalNode } from "@codevista/util/effect/app-node"
import { Context, Duration, Effect, Layer } from "effect"

export type BinarySocket = BrowserTunnelHost.BinarySocket
export const MAX_WS_FRAME_BYTES = StreamWire.MAX_WS_FRAME_BYTES

const DEFAULT_TTL = Duration.seconds(30)
const DISABLED_MESSAGE = "Browser tunnel is disabled in CodeVista local-only mode."

export interface ConsumeInput {
  readonly ticket: string
  readonly location: Location.Ref
  readonly sessionID: Session.ID
  readonly connectionID: string
  readonly protocol: number
}

export interface Interface {
  readonly issueTicket: (
    binding: BrowserTunnelHost.TicketBinding,
  ) => Effect.Effect<BrowserTunnelHost.IssuedTicket, Error>
  readonly consumeTicket: (input: ConsumeInput) => Effect.Effect<BrowserTunnelHost.TicketBinding | undefined>
  readonly revokeAttachment: (sessionID: Session.ID, connectionID: string, generation: number) => Effect.Effect<void>
  readonly addReservedLocalPort: (port: number) => Effect.Effect<void>
  readonly removeReservedLocalPort: (port: number) => Effect.Effect<void>
  readonly reservedLocalPorts: () => ReadonlySet<number>
  readonly hostForLocation: (enabled: Effect.Effect<boolean>) => BrowserTunnelHost.Interface
}

export class Service extends Context.Service<Service, Interface>()("@codevista/BrowserTunnelGateway") {}

export const make = (_ttl: Duration.Input = DEFAULT_TTL) =>
  Effect.gen(function* () {
    const reservedPorts = new Set<number>()
    const pinStore = EgressPolicy.createPinStore()

    const issueTicket = Effect.fn("BrowserTunnelGateway.issueTicket")(function* (
      _binding: BrowserTunnelHost.TicketBinding,
    ) {
      return yield* Effect.fail(new Error(DISABLED_MESSAGE)) as Effect.Effect<BrowserTunnelHost.IssuedTicket, Error>
    })

    const consumeTicket = Effect.fn("BrowserTunnelGateway.consumeTicket")(function* (_input: ConsumeInput) {
      return undefined as BrowserTunnelHost.TicketBinding | undefined
    })

    const revokeAttachment = Effect.fn("BrowserTunnelGateway.revokeAttachment")(function* (
      _sessionID: Session.ID,
      _connectionID: string,
      _generation: number,
    ) {})

    const gateway: Interface = {
      issueTicket,
      consumeTicket,
      revokeAttachment,
      addReservedLocalPort: (port) =>
        Effect.sync(() => {
          if (Number.isInteger(port) && port >= 1 && port <= 65_535) reservedPorts.add(port)
        }),
      removeReservedLocalPort: (port) =>
        Effect.sync(() => {
          reservedPorts.delete(port)
        }),
      reservedLocalPorts: () => reservedPorts,
      hostForLocation: (_enabled) => ({
        enabled: Effect.succeed(false),
        reservedLocalPorts: () => reservedPorts,
        pinStore,
        issueTicket: (binding) => issueTicket(binding).pipe(Effect.orDie),
        revokeAttachment,
      }),
    }

    return Service.of(gateway)
  })

const layer = Layer.effect(Service, make())

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
