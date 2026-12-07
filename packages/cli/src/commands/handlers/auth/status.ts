import { EOL } from "node:os"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { t } from "../../../i18n"
import { errorMessage } from "../../../util/error"
import { createClient, location, request } from "./shared"

export default Runtime.handler(Commands.commands.auth.commands.status, (input) =>
  status(input).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        process.stderr.write(errorMessage(error) + EOL)
        process.exitCode = 1
      }),
    ),
  ),
)

const status = Effect.fn("cli.auth.status")(function* (input: {
  readonly format: "default" | "json"
  readonly verify: boolean
}) {
  const client = yield* createClient()
  const info = yield* request((signal) =>
    client.gateway.status({ location, ...(input.verify ? { verify: true } : {}) }, { signal }),
  )

  if (input.format === "json") {
    process.stdout.write(JSON.stringify(info, null, 2) + EOL)
    return
  }

  if (!info.configured) {
    process.stdout.write(t("cli.auth.status.unconfigured") + EOL)
    return
  }

  const lines: string[] = []
  if (!info.authenticated) {
    lines.push(t("cli.auth.status.unauthenticated", { reason: info.reason ?? "not_signed_in" }))
    if (info.apiBaseUrl) lines.push(`Gateway URL:   ${info.apiBaseUrl}`)
    if (info.brokerBaseUrl) lines.push(`Auth Broker:   ${info.brokerBaseUrl}`)
    lines.push(
      `Policy:        ${info.lockProviders ? "locked" : info.requireAuth ? "auth-required" : "optional"}${info.managed ? " (managed)" : ""}`,
    )
    lines.push(t("cli.auth.gateway.requiredPrompt"))
    process.stdout.write(lines.join(EOL) + EOL)
    return
  }

  lines.push(t("cli.auth.status.authenticated"))
  if (info.user) {
    const label = info.user.name ? `${info.user.name} <${info.user.email}>` : info.user.email
    lines.push(`User:          ${label}`)
    if (info.user.team) lines.push(`Team:          ${info.user.team}`)
    if (info.user.role) lines.push(`Role:          ${info.user.role}`)
  }
  if (info.apiBaseUrl) lines.push(`Gateway URL:   ${info.apiBaseUrl}`)
  if (info.brokerBaseUrl) lines.push(`Auth Broker:   ${info.brokerBaseUrl}`)
  lines.push(
    `Policy:        ${info.lockProviders ? "locked" : info.requireAuth ? "auth-required" : "optional"}${info.managed ? " (managed)" : ""}`,
  )
  if (info.expiresAt) lines.push(`Expires:       ${new Date(info.expiresAt).toISOString()}`)
  if (info.spendUsd !== undefined && info.spendUsd !== null) {
    const budget = info.maxBudgetUsd !== undefined && info.maxBudgetUsd !== null ? ` / $${info.maxBudgetUsd}` : ""
    lines.push(`Spend:         $${info.spendUsd}${budget}`)
  }
  lines.push(`Models (${info.models.length}):   ${info.models.length > 0 ? info.models.join(", ") : "(none)"}`)
  process.stdout.write(lines.join(EOL) + EOL)
})
