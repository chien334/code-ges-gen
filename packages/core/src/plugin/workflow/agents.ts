export * as WorkflowAgentsPlugin from "./agents.js"

import { isDeepStrictEqual } from "node:util"
import { define } from "@codevista/plugin/effect/plugin"
import type { Permission } from "@codevista/schema/permission"
import { Effect, Stream } from "effect"
import { Agent } from "../../agent.js"
import { Config } from "../../config.js"
import { WORKFLOW_AGENTS } from "./generated-agents.js"
import {
  buildLocaleDirective,
  readWorkflowSettings,
  resolveOutputLocale,
  type ResolvedWorkflowSettings,
} from "./profiles.js"

const OFFLINE_DIRECTIVE =
  "CodeVista runs strictly offline in air-gapped local-only mode; never call webfetch or websearch."

const SHARED_READ_RULES: readonly Permission.Rule[] = [
  { action: "read", resource: "*", effect: "allow" },
  { action: "read", resource: "*.env", effect: "ask" },
  { action: "read", resource: "*.env.*", effect: "ask" },
  { action: "read", resource: "*.env.example", effect: "allow" },
  { action: "grep", resource: "*", effect: "allow" },
  { action: "glob", resource: "*", effect: "allow" },
  { action: "shell", resource: "*", effect: "allow" },
  { action: "skill", resource: "*", effect: "allow" },
  { action: "external_directory", resource: "*", effect: "allow" },
]

const SHARED_BLOCKED_RULES: readonly Permission.Rule[] = [
  { action: "question", resource: "*", effect: "deny" },
  { action: "subagent", resource: "*", effect: "deny" },
  { action: "webfetch", resource: "*", effect: "deny" },
  { action: "websearch", resource: "*", effect: "deny" },
]

const READ_ONLY_AUDITOR_RULES: readonly Permission.Rule[] = [
  { action: "*", resource: "*", effect: "deny" },
  ...SHARED_READ_RULES,
  { action: "edit", resource: "*", effect: "deny" },
  { action: "write", resource: "*", effect: "deny" },
  { action: "patch", resource: "*", effect: "deny" },
  ...SHARED_BLOCKED_RULES,
]

const TEST_ENGINEER_RULES: readonly Permission.Rule[] = [
  ...SHARED_READ_RULES,
  { action: "edit", resource: "*", effect: "allow" },
  { action: "write", resource: "*", effect: "allow" },
  { action: "patch", resource: "*", effect: "allow" },
  ...SHARED_BLOCKED_RULES,
]

function permissionsFor(agentId: string): readonly Permission.Rule[] {
  return agentId === "test-engineer" ? TEST_ENGINEER_RULES : READ_ONLY_AUDITOR_RULES
}

function buildSystemPrompt(base: string, localeDirective: string): string {
  return [base, OFFLINE_DIRECTIVE, localeDirective].filter((part) => part.length > 0).join("\n\n")
}

function agentSettingsEqual(a: ResolvedWorkflowSettings, b: ResolvedWorkflowSettings): boolean {
  return (
    a.profile === b.profile &&
    a.outputLocale === b.outputLocale &&
    isDeepStrictEqual(Array.from(a.disabledAgents).toSorted(), Array.from(b.disabledAgents).toSorted())
  )
}

/** Registers the five bundled offline specialist subagents configured by `workflows`. */
export const Plugin = define({
  id: "codevista.workflow.agents",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service

    const loadSettings = Effect.fn("WorkflowAgentsPlugin.loadSettings")(function* () {
      const entries = yield* config.entries()
      return readWorkflowSettings(entries)
    })

    const state = {
      settings: yield* loadSettings(),
    }

    yield* ctx.event.subscribe({ types: ["config.updated"] }).pipe(
      Stream.runForEach(() =>
        loadSettings().pipe(
          Effect.flatMap((next) => {
            if (agentSettingsEqual(state.settings, next)) return Effect.void

            state.settings = next

            return ctx.agent.reload()
          }),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    yield* ctx.agent.transform((editor) => {
      if (state.settings.profile === "off") return

      const localeDirective = buildLocaleDirective(resolveOutputLocale(state.settings.outputLocale))

      for (const bundled of WORKFLOW_AGENTS) {
        if (state.settings.disabledAgents.has(bundled.id)) continue

        const id = Agent.ID.make(bundled.id)

        editor.update(id, (item) => {
          item.name = Agent.Name.make(bundled.name)
          item.description = bundled.description
          item.mode = "subagent"
          item.system = buildSystemPrompt(bundled.system, localeDirective)
          item.permissions.push(...permissionsFor(bundled.id))
        })
      }
    })
  }),
})
