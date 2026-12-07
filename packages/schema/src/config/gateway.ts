export * as ConfigGateway from "./gateway.js"

import { Schema } from "effect"
import { PositiveInt, optional } from "../schema.js"

export const ClientName = Schema.Literals(["cli", "vscode", "desktop", "server"])
export type ClientName = typeof ClientName.Type

export class Info extends Schema.Class<Info>("Config.Gateway")({
  url: Schema.String.pipe(optional).annotate({
    description: "Managed CodeVista LLM Gateway base URL (e.g. http://192.168.82.180:4100 or http://host:4100/v1)",
  }),
  brokerUrl: Schema.String.pipe(optional).annotate({
    description: "Optional separate Auth Broker base URL; defaults to the Gateway origin with trailing /v1 stripped",
  }),
  requireAuth: Schema.Boolean.pipe(optional).annotate({
    description: "Block model execution unless authenticated with the CodeVista Gateway",
  }),
  lockProviders: Schema.Boolean.pipe(optional).annotate({
    description:
      "Deny all providers and integrations except codevista-gateway#*, strip environment API keys, and lock egress to the managed gateway",
  }),
  allowDeviceFlow: Schema.Boolean.pipe(optional).annotate({
    description: "Enable RFC 8628 Device Code sign-in for headless or SSH environments (default: true)",
  }),
  clientName: ClientName.pipe(optional).annotate({
    description: "Optional client label sent in the X-CodeVista-Client header",
  }),
  modelRefreshSeconds: PositiveInt.pipe(optional).annotate({
    description: "Interval in seconds for refreshing discovered gateway models (default: 60)",
  }),
}) {}
