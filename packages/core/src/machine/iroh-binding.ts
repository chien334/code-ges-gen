// Peer-to-peer Iroh networking is disabled in CodeVista local-only mode.
// Structural types are preserved so callers and tests continue to typecheck without native bindings.

export interface RecvStream {
  read(maxLength: number): Promise<number[]>
  readExact?(size: number): Promise<number[]>
  readToEnd?(maxLength: number): Promise<number[]>
  id?(): bigint
  bytesRead?(): bigint
  stop?(errorCode: bigint): void
  receivedReset?(): Promise<bigint>
}

export interface SendStream {
  write?(bytes: number[]): Promise<number>
  writeAll(bytes: number[]): Promise<void>
  finish(): Promise<void>
  reset?(errorCode: bigint): void
  setPriority?(priority: number): void
  priority?(): number
  stopped(): Promise<void>
  id?(): bigint
}

export interface BiStream {
  readonly recv: RecvStream
  readonly send: SendStream
}

export interface Connection {
  close(code: bigint, reason: number[]): void
  openBi(): Promise<BiStream>
  acceptBi(): Promise<BiStream>
  closed(): Promise<unknown>
}

export interface Endpoint {
  close(): Promise<void>
  boundSockets(): string[]
  connect(addr: EndpointAddr, alpn: number[]): Promise<Connection>
}

export interface EndpointBuilder {
  applyMinimal(): EndpointBuilder
  applyN0(): EndpointBuilder
  bindAddr(addr: string): EndpointBuilder
  secretKey(key: number[]): EndpointBuilder
  alpns(alpns: number[][]): EndpointBuilder
  bind(): Promise<Endpoint>
}

export interface EndpointId {
  toString(): string
}

export interface EndpointAddr {
  readonly id: EndpointId
}

export interface Binding {
  readonly Endpoint: {
    builder(): EndpointBuilder
  }
  readonly EndpointAddr: new (id: EndpointId, relayUrl: string | null, directAddrs: string[]) => EndpointAddr
  readonly EndpointId: {
    fromBytes(bytes: number[]): EndpointId
  }
}

export default async (): Promise<Binding | undefined> => undefined
