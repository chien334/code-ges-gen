export * as Gateway from "./gateway.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { NonNegativeInt, optional } from "./schema.js"

export const AuthReason = Schema.Literals(["not_signed_in", "expired", "revoked", "unreachable"])
export type AuthReason = typeof AuthReason.Type

export interface User extends Schema.Schema.Type<typeof User> {}
export const User = Schema.Struct({
  id: optional(Schema.String),
  email: Schema.String,
  name: optional(Schema.String),
  team: optional(Schema.String),
  role: optional(Schema.String),
}).annotate({ identifier: "Gateway.User" })

export interface Status extends Schema.Schema.Type<typeof Status> {}
export const Status = Schema.Struct({
  configured: Schema.Boolean,
  authenticated: Schema.Boolean,
  requireAuth: Schema.Boolean,
  lockProviders: Schema.Boolean,
  allowDeviceFlow: Schema.Boolean,
  managed: Schema.Boolean,
  apiBaseUrl: optional(Schema.String),
  brokerBaseUrl: optional(Schema.String),
  user: optional(User),
  models: Schema.Array(Schema.String),
  expiresAt: optional(NonNegativeInt),
  reason: optional(AuthReason),
  credentialID: optional(Schema.String),
  maxBudgetUsd: optional(Schema.NullOr(Schema.Number)),
  spendUsd: optional(Schema.NullOr(Schema.Number)),
}).annotate({ identifier: "Gateway.Status" })

export interface LogoutResult extends Schema.Schema.Type<typeof LogoutResult> {}
export const LogoutResult = Schema.Struct({
  revoked: Schema.Boolean,
  removed: NonNegativeInt,
}).annotate({ identifier: "Gateway.LogoutResult" })

const AuthRequired = ephemeral({
  type: "gateway.auth_required",
  schema: {
    reason: AuthReason,
    message: Schema.String,
    brokerUrl: optional(Schema.String),
  },
})

const StatusChanged = ephemeral({
  type: "gateway.status_changed",
  schema: {
    authenticated: Schema.Boolean,
    reason: optional(AuthReason),
  },
})

export const Event = {
  AuthRequired,
  StatusChanged,
  Definitions: inventory(AuthRequired, StatusChanged),
}
