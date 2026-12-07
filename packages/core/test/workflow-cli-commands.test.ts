import { describe, expect } from "bun:test"
import { Bus } from "@codevista/core/bus"
import { Command } from "@codevista/core/command"
import { Config } from "@codevista/core/config"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { CLI_ALIAS_COMMAND_NAMES, formatSkillsSummary } from "@codevista/core/plugin/workflow/cli-commands"
import { WorkflowCommandsPlugin } from "@codevista/core/plugin/workflow/commands"
import { readWorkflowSettings, type WorkflowSettings } from "@codevista/core/plugin/workflow/profiles"
import { Agent } from "@codevista/schema/agent"
import { Automation as AutomationSchema } from "@codevista/schema/automation"
import { Document, Info } from "@codevista/schema/config"
import { Project } from "@codevista/schema/project"
import { Session } from "@codevista/schema/session"
import { SessionInbox } from "@codevista/schema/session-inbox"
import { SessionMessage } from "@codevista/schema/session-message"
import { LayerNode } from "@codevista/util/effect/layer-node"
import { DateTime, Effect, Layer, Stream } from "effect"
import { testEffect } from "./lib/effect"
import { host } from "./plugin/host"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Command.node, Bus.node])))

function configLayer(workflows?: WorkflowSettings) {
  const info = workflows ? Object.assign(new Info({}), { workflows }) : new Info({})
  return Layer.succeed(
    Config.Service,
    Config.Service.of({
      entries: () => Effect.succeed([new Document({ type: "document", info })]),
      changes: () => Stream.never,
    }),
  )
}

function makeHarness(
  command: Command.Interface,
  options?: { readonly failSwitchAgent?: boolean },
) {
  const prompts: { readonly text: string; readonly metadata?: Record<string, unknown> }[] = []
  const synthetics: {
    readonly text: string
    readonly description?: string
    readonly resume?: boolean
  }[] = []
  const switchedAgents: { readonly sessionID: Session.ID; readonly agent: Agent.ID }[] = []
  const createdAutomations: AutomationSchema.CreateInput[] = []
  const baseHost = host({})

  const ctx = host({
    experimental: {
      ...baseHost.experimental,
      automation: {
        ...baseHost.experimental.automation,
        create: (input) =>
          Effect.sync(() => {
            createdAutomations.push(input)
            return {
              id: AutomationSchema.ID.make(`aut_cli_${createdAutomations.length}`),
              name: input.name,
              projectID: Project.ID.make("test"),
              directory: "/tmp/test",
              trigger: { type: "cron", cron: "0 9 * * 1" },
              tz: "UTC",
              action: { type: "prompt", prompt: "audit", to: { session: Session.ID.make("ses_cli_alias") } },
              status: "active",
              runCount: 0,
              time: { created: DateTime.makeUnsafe(0), updated: DateTime.makeUnsafe(0) },
            }
          }),
      },
    },
    command: {
      list: () => Effect.die("unused command.list"),
      transform: command.transform,
      reload: command.reload,
    },
    session: {
      switchAgent: (input) => {
        if (options?.failSwitchAgent) return Effect.die("switchAgent unsupported")
        return Effect.sync(() => {
          switchedAgents.push(input)
        })
      },
      prompt: (input) =>
        Effect.sync(() => {
          prompts.push({ text: input.text, metadata: input.metadata })
          return SessionInbox.User.make({
            id: SessionMessage.ID.make("msg_user"),
            sessionID: input.sessionID,
            time: { created: DateTime.makeUnsafe(0) },
            type: "user",
            payload: { text: input.text },
            delivery: input.delivery ?? "steer",
          })
        }),
      synthetic: (input) =>
        Effect.sync(() => {
          synthetics.push({ text: input.text, description: input.description, resume: input.resume })
          return SessionInbox.Synthetic.make({
            id: SessionMessage.ID.make("msg_syn"),
            sessionID: input.sessionID,
            time: { created: DateTime.makeUnsafe(0) },
            type: "synthetic",
            payload: { text: input.text },
            delivery: input.delivery ?? "steer",
          })
        }),
    },
  })

  return { ctx, prompts, synthetics, switchedAgents, createdAutomations }
}

describe("CLI alias workflow commands", () => {
  it.effect("registers all 9 CLI alias commands without shadowing existing SDLC commands", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "en" })),
      )

      const list = yield* command.list()
      const names = new Set(list.map((item) => item.name))

      expect(list).toHaveLength(20)
      for (const alias of CLI_ALIAS_COMMAND_NAMES) {
        expect(names.has(alias)).toBe(true)
      }
      for (const existing of [
        "spec",
        "planning",
        "constraints",
        "build",
        "test",
        "review",
        "code-simplify",
        "a11y",
        "webperf",
        "ship",
        "workflow",
      ]) {
        expect(names.has(existing)).toBe(true)
      }
    }),
  )

  it.effect("/plan outputs usage hint when empty and switches to plan agent when given an objective", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "en" })),
      )

      const sessionID = Session.ID.make("ses_plan_cmd")
      yield* command.execute({
        name: "plan",
        invocation: { sessionID, prompt: { text: "   " }, delivery: "steer" },
      })

      expect(harness.switchedAgents).toHaveLength(0)
      expect(harness.prompts).toHaveLength(0)
      expect(harness.synthetics.at(-1)?.resume).toBe(false)
      expect(harness.synthetics.at(-1)?.text).toContain("/plan <objective>")

      yield* command.execute({
        name: "plan",
        invocation: { sessionID, prompt: { text: "Add local search index" }, delivery: "steer" },
      })

      expect(harness.switchedAgents).toEqual([{ sessionID, agent: Agent.ID.make("plan") }])
      expect(harness.prompts.at(-1)?.text).toContain("Add local search index")
      expect(harness.prompts.at(-1)?.text).toContain("read-only planning mode")
    }),
  )

  it.effect("/plan falls back gracefully when session.switchAgent is unavailable", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command, { failSwitchAgent: true })
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "vi" })),
      )

      const sessionID = Session.ID.make("ses_plan_fallback")
      yield* command.execute({
        name: "plan",
        invocation: { sessionID, prompt: { text: "Tách module cấu hình" }, delivery: "steer" },
      })

      expect(harness.prompts.at(-1)?.text).toContain("Tách module cấu hình")
      expect(harness.prompts.at(-1)?.text).toContain("Vietnamese")
    }),
  )

  it.effect("prompts /grill-me, /learn, /boost, /teamwork, and /gate with Vietnamese locale directive", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "vi" })),
      )

      const sessionID = Session.ID.make("ses_prompts_vi")

      yield* command.execute({
        name: "grill-me",
        invocation: { sessionID, prompt: { text: "API auth design" }, delivery: "steer" },
      })
      expect(harness.prompts.at(-1)?.text).toContain("clarifying questions")
      expect(harness.prompts.at(-1)?.text).toContain("Vietnamese")

      yield* command.execute({
        name: "learn",
        invocation: { sessionID, prompt: { text: "Effect Layer ordering" }, delivery: "steer" },
      })
      expect(harness.prompts.at(-1)?.text).toContain(".codevista/")
      expect(harness.prompts.at(-1)?.text).toContain("AGENTS.md")
      expect(harness.prompts.at(-1)?.text).toContain("EXPLICIT USER CONFIRMATION")
      expect(harness.prompts.at(-1)?.text).toContain("Vietnamese")

      yield* command.execute({
        name: "boost",
        invocation: { sessionID, prompt: { text: "Refactor storage cache" }, delivery: "steer" },
      })
      expect(harness.prompts.at(-1)?.text).toContain("doubt-driven-development")
      expect(harness.prompts.at(-1)?.text).toContain("Vietnamese")

      yield* command.execute({
        name: "teamwork",
        invocation: { sessionID, prompt: { text: "Audit packages/core and packages/cli" }, delivery: "steer" },
      })
      expect(harness.prompts.at(-1)?.text).toContain("code-reviewer")
      expect(harness.prompts.at(-1)?.text).toContain("security-auditor")
      expect(harness.prompts.at(-1)?.text).toContain("test-engineer")
      expect(harness.prompts.at(-1)?.text).toContain("Vietnamese")

      yield* command.execute({
        name: "gate",
        invocation: { sessionID, prompt: { text: "semgrep.json" }, delivery: "steer" },
      })
      expect(harness.prompts.at(-1)?.text).toContain("workflow_gate")
      expect(harness.prompts.at(-1)?.text).toContain("NEVER print raw secret")
      expect(harness.prompts.at(-1)?.text).toContain("Vietnamese")
    }),
  )

  it.effect("/schedule lists presets, installs presets via experimental.automation, and designs offline crons", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "en" })),
      )

      const sessionID = Session.ID.make("ses_schedule")

      yield* command.execute({
        name: "schedule",
        invocation: { sessionID, prompt: { text: "" }, delivery: "steer" },
      })
      expect(harness.synthetics.at(-1)?.resume).toBe(false)
      expect(harness.synthetics.at(-1)?.text).toContain("weekly-security-audit")
      expect(harness.synthetics.at(-1)?.text).toContain("/schedule install")
      expect(harness.createdAutomations).toHaveLength(0)

      yield* command.execute({
        name: "schedule",
        invocation: { sessionID, prompt: { text: "install weekly-code-hygiene" }, delivery: "steer" },
      })
      expect(harness.createdAutomations).toHaveLength(1)
      expect(harness.createdAutomations[0]?.trigger).toEqual({ type: "cron", cron: "0 10 * * 3" })
      expect(harness.synthetics.at(-1)?.text).toContain("weekly-code-hygiene")

      yield* command.execute({
        name: "schedule",
        invocation: { sessionID, prompt: { text: "install all" }, delivery: "steer" },
      })
      expect(harness.createdAutomations).toHaveLength(5)
      expect(harness.synthetics.at(-1)?.text).toContain("Installed 4 read-only maintenance cron automations")

      const missingTargetErr = yield* command
        .execute({
          name: "schedule",
          invocation: { sessionID, prompt: { text: "install" }, delivery: "steer" },
        })
        .pipe(Effect.flip)
      expect(missingTargetErr.message).toContain("Missing preset ID")

      yield* command.execute({
        name: "schedule",
        invocation: { sessionID, prompt: { text: "run tests every Friday morning" }, delivery: "steer" },
      })
      expect(harness.prompts.at(-1)?.text).toContain("strictly offline")
      expect(harness.prompts.at(-1)?.text).toContain("read-only")
    }),
  )

  it.effect("/skills and /agents emit zero-LLM synthetic summaries accurately", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(
          configLayer({
            profile: "compact",
            outputLocale: "en",
            disabledSkills: ["idea-refine"],
            disabledAgents: ["web-performance-auditor"],
          }),
        ),
      )

      const sessionID = Session.ID.make("ses_summaries")

      yield* command.execute({
        name: "skills",
        invocation: { sessionID, prompt: { text: "" }, delivery: "steer" },
      })
      expect(harness.prompts).toHaveLength(0)
      const skillsText = harness.synthetics.at(-1)?.text ?? ""
      expect(skillsText).toContain("profile: `compact`")
      expect(skillsText).toContain("Bundled skills total: 26")
      expect(skillsText).toContain("Active: 25 (auto-routed: 10, manual: 15")

      yield* command.execute({
        name: "agents",
        invocation: { sessionID, prompt: { text: "" }, delivery: "steer" },
      })
      expect(harness.prompts).toHaveLength(0)
      const agentsText = harness.synthetics.at(-1)?.text ?? ""
      expect(agentsText).toContain("12 built-in agents")
      expect(agentsText).toContain("`build` (primary, writer)")
      expect(agentsText).toContain("`plan` (primary, read-only)")
      expect(agentsText).toContain("`explore` (subagent, read-only)")
      expect(agentsText).toContain("`code-reviewer` (specialist, read-only)")
      expect(agentsText).toContain("`test-engineer` (specialist, writer)")
      expect(agentsText).toContain("`web-performance-auditor` (specialist, read-only) — disabled")

      const offSummary = formatSkillsSummary(readWorkflowSettings({ workflows: { profile: "off" } }), "vi")
      expect(offSummary).toContain("Đang bật: 0")
    }),
  )
})
