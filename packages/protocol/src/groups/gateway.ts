import { Gateway } from "@codevista/schema/gateway"
import { Schema, SchemaGetter } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

const GatewayStatusQuery = Schema.Struct({
  ...LocationQuery.fields,
  verify: Schema.optional(BooleanFromString).annotate({
    description:
      "When true, verifies the active token against the Auth Broker /oauth/userinfo endpoint and attempts refresh if needed.",
  }),
}).annotate({ identifier: "GatewayStatusQuery" })

export const GatewayGroup = HttpApiGroup.make("server.gateway")
  .add(
    HttpApiEndpoint.get("gateway.status", "/api/gateway/status", {
      query: GatewayStatusQuery,
      success: Gateway.Status,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "gateway.status",
          summary: "Get gateway authentication status",
          description:
            "Return effective CodeVista Gateway configuration flags, authentication state, user identity, and available gateway models.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("gateway.logout", "/api/gateway/logout", {
      query: LocationQuery,
      success: Gateway.LogoutResult,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "gateway.logout",
          summary: "Sign out of gateway",
          description:
            "Revoke active CodeVista Gateway refresh/access tokens on the Auth Broker when reachable and remove stored gateway credentials.",
        }),
      ),
  )
  .annotateMerge(OpenApi.annotations({ title: "gateway", description: "Managed CodeVista Gateway authentication routes." }))
