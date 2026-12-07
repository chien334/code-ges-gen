import { Bus } from "@codevista/core/bus"
import { Credential } from "@codevista/core/credential"
import { Gateway } from "@codevista/core/gateway"
import { Model } from "@codevista/core/model"
import { Effect, Option } from "effect"
import { HttpClient } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"

export const GatewayHandler = HttpApiBuilder.group(Api, "server.gateway", (handlers) =>
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const credentials = yield* Credential.Service
    const http = Option.getOrUndefined(yield* Effect.serviceOption(HttpClient.HttpClient))
    const provide = <A, E, R>(effect: Effect.Effect<A, E, R>) => {
      const withGlobals = effect.pipe(
        Effect.provideService(Bus.Service, bus),
        Effect.provideService(Credential.Service, credentials),
      )
      return http ? withGlobals.pipe(Effect.provideService(HttpClient.HttpClient, http)) : withGlobals
    }

    return handlers
      .handle(
        "gateway.status",
        Effect.fnUntraced(function* (ctx) {
          const result = yield* Gateway.status({ verify: ctx.query.verify === true }).pipe(provide)
          const modelService = yield* Model.Service
          const liveModels: string[] = result.authenticated
            ? (yield* modelService.available())
                .filter((item) => item.providerID === Gateway.GATEWAY_PROVIDER_ID)
                .map((item) => String(item.id))
            : []
          const models =
            result.authenticated && liveModels.length > 0
              ? liveModels
              : result.authenticated
                ? result.models
                : []
          return {
            ...result,
            models,
          }
        }),
      )
      .handle(
        "gateway.logout",
        Effect.fnUntraced(function* () {
          return yield* Gateway.logout().pipe(provide)
        }),
      )
  }),
)
