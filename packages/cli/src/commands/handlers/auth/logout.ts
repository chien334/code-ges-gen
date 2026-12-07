import { intro, outro, spinner } from "@clack/prompts"
import { Effect, Option } from "effect"
import { Commands, Server } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { handlePromptErrors, requireInteractive } from "../../../ui/prompt"
import { createClient, loadGatewayStatus, loadIntegrations, location, request } from "./shared"
import { chooseCredential, chooseIntegration } from "./account"

const GATEWAY_INTEGRATION_ID = "codevista-gateway"

export default Runtime.handler(
  Commands.commands.auth.commands.logout,
  Effect.fn("cli.auth.logout")((input) =>
    logout({
      target: Option.getOrUndefined(input.target),
      credential: Option.getOrUndefined(input.credential),
    }).pipe(handlePromptErrors),
  ),
)

const logout = Effect.fn("cli.auth.logout.run")(function* (input: {
  target?: string
  credential?: string
}) {
  const serverFlag = Option.flatten(yield* Effect.serviceOption(Server))
  if (!input.target && Option.isNone(serverFlag))
    yield* requireInteractive("Pass an integration ID or name when running without an interactive terminal")
  intro("Log out of an account")
  const client = yield* createClient()
  const gatewayStatus = yield* loadGatewayStatus(client)

  const targetIsGateway =
    input.target?.toLowerCase() === GATEWAY_INTEGRATION_ID ||
    (!input.target && Boolean(gatewayStatus?.configured && gatewayStatus.lockProviders))

  if (targetIsGateway && !input.credential) {
    const progress = spinner()
    progress.start("Signing out of CodeVista Gateway...")
    const result = yield* request((signal) => client.gateway.logout({ location }, { signal })).pipe(
      Effect.tap((res) =>
        Effect.sync(() =>
          progress.stop(
            res.removed > 0
              ? `Signed out from CodeVista Gateway (removed ${res.removed} credential${res.removed === 1 ? "" : "s"})`
              : "Not signed in to CodeVista Gateway",
          ),
        ),
      ),
      Effect.tapCause(() => Effect.sync(() => progress.stop("Failed to sign out of CodeVista Gateway", 1))),
    )
    void result
    outro("Done")
    return
  }

  if (!input.target)
    yield* requireInteractive("Pass an integration ID or name when running without an interactive terminal")
  if (!input.credential)
    yield* requireInteractive("Pass a credential ID or label when running without an interactive terminal")
  const integrations = yield* loadIntegrations(client)
  const integration = yield* chooseIntegration(integrations, input.target)
  const credentialID = yield* chooseCredential(integration, "log out", input.credential)
  const progress = spinner()
  progress.start("Removing credential...")
  yield* request((signal) => client.credential.remove({ credentialID }, { signal })).pipe(
    Effect.tap(() => Effect.sync(() => progress.stop(`Removed account from ${integration.name}`))),
    Effect.tapCause(() => Effect.sync(() => progress.stop("Failed to remove credential", 1))),
  )
  outro("Done")
})
