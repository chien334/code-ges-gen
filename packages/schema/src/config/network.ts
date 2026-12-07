export * as ConfigNetwork from "./network.js"

import { Schema } from "effect"
import { optional } from "../schema.js"

export class Info extends Schema.Class<Info>("Config.Network")({
  allowedHosts: Schema.String.pipe(Schema.Array, optional).annotate({
    description:
      "Additional internal hosts, IP addresses, or CIDR ranges (with optional :port) permitted through the local-only egress guard",
  }),
}) {}
