import { describe, expect, test } from "bun:test"
import { Bus } from "@codevista/core/bus"
import { Command } from "@codevista/core/command"
import { Config } from "@codevista/core/config"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { WORKFLOW_COMMANDS } from "@codevista/core/plugin/workflow/generated-commands"
import {
  WorkflowCommandsPlugin,
  parseWorkflowCommand,
} from "@codevista/core/plugin/workflow/commands"
import { WorkflowHooksPlugin } from "@codevista/core/plugin/workflow/hooks"
import { type WorkflowSettings } from "@codevista/core/plugin/workflow/profiles"
import {
  WORKFLOW_PIPELINES,
  abortWorkflow,
  advanceWorkflow,
  approveWorkflow,
  createWorkflowState,
  decodeWorkflowState,
  formatWorkflowStatus,
  pauseWorkflow,
  resumeWorkflow,
  workflowStorageKey,
} from "@codevista/core/plugin/workflow/state"
import { Automation as AutomationSchema } from "@codevista/schema/automation"
import { Document, Info } from "@codevista/schema/config"
import { Project } from "@codevista/schema/project"
import { Session } from "@codevista/schema/session"
import { SessionInbox } from "@codevista/schema/session-inbox"
import { SessionMessage } from "@codevista/schema/session-message"
import { LayerNode } from "@codevista/util/effect/layer-node"
import { DateTime, Effect, Layer, Option, Schema, Stream } from "effect"
import { testEffect } from "../lib/effect"
import { host } from "./host"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Command.node, Bus.node])))

function configLayer(workflows?: WorkflowSettings) {
  const info = workflows ? (Object.assign(new Info({}), { workflows }) as Info) : new Info({})
  return Layer.succeed(
    Config.Service,
    Config.Service.of({
      entries: () => Effect.succeed([new Document({ type: "document", info })]),
      changes: () => Stream.never,
    }),
  )
}

function makeHarness(command: Command.Interface) {
  const store = new Map<string, Schema.Json>()
  const prompts: { readonly text: string; readonly metadata?: Record<string, unknown> }[] = []
  const synthetics: {
    readonly text: string
    readonly description?: string
    readonly resume?: boolean
  }[] = []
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
              id: AutomationSchema.ID.make(`aut_test_${createdAutomations.length}`),
              name: input.name,
              projectID: Project.ID.make("test"),
              directory: "/tmp/test",
              trigger: { type: "cron", cron: "0 9 * * 1" },
              tz: "UTC",
              action: { type: "prompt", prompt: "audit", to: { session: Session.ID.make("ses_wf_test") } },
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
    storage: {
      get: (key) => Effect.sync(() => store.get(key)),
      set: (key, value) => Effect.sync(() => void store.set(key, value)),
      remove: (key) => Effect.sync(() => void store.delete(key)),
      scan: (options) =>
        Effect.sync(() => ({
          entries: Array.from(store.entries())
            .filter(([key]) => key.startsWith(options.prefix))
            .map(([key, value]) => ({ key, value })),
        })),
    },
    session: {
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

  return { ctx, store, prompts, synthetics, createdAutomations }
}

describe("workflow state machine", () => {
  test("creates canonical pipelines and enforces readOnly on maintain", () => {
    const feature = createWorkflowState({
      id: "wf_1",
      kind: "feature",
      objective: "Add OAuth",
      approvalMode: "semi-auto",
      locale: "en",
      now: 100,
    })
    expect(feature.stages).toEqual([...WORKFLOW_PIPELINES.feature])
    expect(feature.status).toBe("awaiting_approval")
    expect(feature.readOnly).toBe(false)

    const bugfix = createWorkflowState({
      id: "wf_2",
      kind: "bugfix",
      objective: "Fix crash",
      approvalMode: "semi-auto",
      locale: "en",
      now: 100,
    })
    expect(bugfix.stages).toEqual([...WORKFLOW_PIPELINES.bugfix])
    expect(bugfix.status).toBe("running")
    expect(bugfix.readOnly).toBe(false)

    const maintain = createWorkflowState({
      id: "wf_3",
      kind: "maintain",
      objective: "Audit repo",
      approvalMode: "semi-auto",
      locale: "en",
      now: 100,
    })
    expect(maintain.stages).toEqual([...WORKFLOW_PIPELINES.maintain])
    expect(maintain.status).toBe("running")
    expect(maintain.readOnly).toBe(true)

    const migrate = createWorkflowState({
      id: "wf_4",
      kind: "migrate",
      objective: "Upgrade v2",
      approvalMode: "semi-auto",
      locale: "vi",
      now: 100,
    })
    expect(migrate.stages).toEqual([...WORKFLOW_PIPELINES.migrate])
    expect(migrate.status).toBe("awaiting_approval")
    expect(migrate.readOnly).toBe(false)
  })

  test("handles approve, invalid approve, pause, resume, abort, and advance to completed", () => {
    const initial = createWorkflowState({
      id: "wf_1",
      kind: "feature",
      objective: "Ship export",
      approvalMode: "semi-auto",
      locale: "en",
      now: 100,
    })
    const approved = approveWorkflow(initial, 200)
    expect(approved.ok).toBe(true)
    if (!approved.ok) return
    expect(approved.state.status).toBe("running")
    expect(approved.state.stages[approved.state.stageIndex]).toBe("build")

    const doubleApprove = approveWorkflow(approved.state, 210)
    expect(doubleApprove.ok).toBe(false)

    const paused = pauseWorkflow(approved.state, 300, "Need coffee")
    expect(paused.ok).toBe(true)
    if (!paused.ok) return
    expect(paused.state.status).toBe("paused")
    expect(paused.state.note).toBe("Need coffee")

    const resumed = resumeWorkflow(paused.state, 400)
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) return
    expect(resumed.state.status).toBe("running")

    const step1 = advanceWorkflow(resumed.state, 500)
    expect(step1.ok).toBe(true)
    if (!step1.ok) return
    expect(step1.state.stages[step1.state.stageIndex]).toBe("gate")

    const step2 = advanceWorkflow(step1.state, 600)
    expect(step2.ok).toBe(true)
    if (!step2.ok) return
    expect(step2.state.stages[step2.state.stageIndex]).toBe("review")

    const step3 = advanceWorkflow(step2.state, 700)
    expect(step3.ok).toBe(true)
    if (!step3.ok) return
    expect(step3.state.stages[step3.state.stageIndex]).toBe("ship")

    const completed = advanceWorkflow(step3.state, 800)
    expect(completed.ok).toBe(true)
    if (!completed.ok) return
    expect(completed.state.status).toBe("completed")

    const abortedAfterComplete = abortWorkflow(completed.state, 900)
    expect(abortedAfterComplete.ok).toBe(false)

    const abortedRunning = abortWorkflow(resumed.state, 450, "Cancel")
    expect(abortedRunning.ok).toBe(true)
    if (!abortedRunning.ok) return
    expect(abortedRunning.state.status).toBe("aborted")
  })

  test("formats bilingual status summaries in en and vi", () => {
    const enState = createWorkflowState({
      id: "wf_en",
      kind: "maintain",
      objective: "Full repo audit",
      approvalMode: "semi-auto",
      locale: "en",
      now: 1,
    })
    const enText = formatWorkflowStatus(enState)
    expect(enText).toContain("Workflow [maintain]")
    expect(enText).toContain("Read-only (no edits)")

    const viState = createWorkflowState({
      id: "wf_vi",
      kind: "feature",
      objective: "Thêm đăng nhập",
      approvalMode: "semi-auto",
      locale: "vi",
      now: 1,
    })
    const viText = formatWorkflowStatus(viState)
    expect(viText).toContain("Quy trình [feature]")
    expect(viText).toContain("Trạng thái: awaiting_approval")
  })
})

describe("parseWorkflowCommand", () => {
  test("parses every subcommand and rejects empty objectives or unknown subcommands", () => {
    expect(parseWorkflowCommand("")).toEqual({ kind: "help" })
    expect(parseWorkflowCommand("  help ")).toEqual({ kind: "help" })
    expect(parseWorkflowCommand("feature Build auth")).toEqual({ kind: "feature", objective: "Build auth" })
    expect(parseWorkflowCommand("bugfix   Fix leak")).toEqual({ kind: "bugfix", objective: "Fix leak" })
    expect(parseWorkflowCommand("maintain")).toEqual({ kind: "maintain", scope: "entire repository" })
    expect(parseWorkflowCommand("maintain packages/core")).toEqual({ kind: "maintain", scope: "packages/core" })
    expect(parseWorkflowCommand("migrate Move to v2")).toEqual({ kind: "migrate", objective: "Move to v2" })
    expect(parseWorkflowCommand("approve")).toEqual({ kind: "approve" })
    expect(parseWorkflowCommand("status")).toEqual({ kind: "status" })
    expect(parseWorkflowCommand("pause waiting on CI")).toEqual({ kind: "pause", reason: "waiting on CI" })
    expect(parseWorkflowCommand("resume")).toEqual({ kind: "resume" })
    expect(parseWorkflowCommand("abort not needed")).toEqual({ kind: "abort", reason: "not needed" })
    expect(parseWorkflowCommand("automations")).toEqual({ kind: "automations", action: "list" })
    expect(parseWorkflowCommand("automations list")).toEqual({ kind: "automations", action: "list" })
    expect(parseWorkflowCommand("automations install weekly-security-audit")).toEqual({
      kind: "automations",
      action: "install",
      target: "weekly-security-audit",
    })
    expect(parseWorkflowCommand("automations install all")).toEqual({
      kind: "automations",
      action: "install",
      target: "all",
    })
    expect(parseWorkflowCommand("automations install")).toEqual({ kind: "missing_automation_target" })
    expect(parseWorkflowCommand("feature   ")).toEqual({ kind: "missing_objective", subcommand: "feature" })
    expect(parseWorkflowCommand("bugfix")).toEqual({ kind: "missing_objective", subcommand: "bugfix" })
    expect(parseWorkflowCommand("migrate")).toEqual({ kind: "missing_objective", subcommand: "migrate" })
    expect(parseWorkflowCommand("bogus")).toEqual({ kind: "unknown", subcommand: "bogus" })
  })
})

describe("WorkflowCommandsPlugin.Plugin", () => {
  it.effect("registers 10 SDLC commands + /workflow, honors vi directive, and runs feature -> approve", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "vi" })),
      )

      const list = yield* command.list()
      expect(list).toHaveLength(11)
      const names = new Set(list.map((item) => item.name))
      for (const cmd of WORKFLOW_COMMANDS) expect(names.has(cmd.name)).toBe(true)
      expect(names.has("workflow")).toBe(true)

      const sessionID = Session.ID.make("ses_wf_test")
      WorkflowHooksPlugin.clearSimplifyGuards()
      expect(WorkflowHooksPlugin.isSimplifyGuardActive(sessionID)).toBe(false)
      yield* command.execute({
        name: "code-simplify",
        invocation: { sessionID, prompt: { text: "src/app.ts" }, delivery: "steer" },
      })
      expect(WorkflowHooksPlugin.isSimplifyGuardActive(sessionID)).toBe(true)
      expect(harness.prompts[0]?.text).toContain(".simplifyignore")
      expect(harness.prompts[0]?.text).toContain("Vietnamese")

      yield* command.execute({
        name: "workflow",
        invocation: { sessionID, prompt: { text: "feature Add offline cache" }, delivery: "steer" },
      })
      const storedAfterFeature = Option.getOrUndefined(
        decodeWorkflowState(harness.store.get(workflowStorageKey(sessionID))),
      )
      expect(storedAfterFeature?.status).toBe("awaiting_approval")
      expect(harness.prompts[1]?.text).toContain("/workflow approve")

      yield* command.execute({
        name: "workflow",
        invocation: { sessionID, prompt: { text: "status" }, delivery: "steer" },
      })
      expect(harness.synthetics.at(-1)?.text).toContain("awaiting_approval")
      expect(harness.synthetics.at(-1)?.resume).toBe(false)

      yield* command.execute({
        name: "workflow",
        invocation: { sessionID, prompt: { text: "approve" }, delivery: "steer" },
      })
      const storedAfterApprove = Option.getOrUndefined(
        decodeWorkflowState(harness.store.get(workflowStorageKey(sessionID))),
      )
      expect(storedAfterApprove?.status).toBe("running")
      expect(storedAfterApprove?.stages[storedAfterApprove.stageIndex]).toBe("build")
      expect(harness.prompts.at(-1)?.text).toContain("workflow_gate")
      expect(harness.prompts.at(-1)?.text).toContain("/goal")
    }),
  )

  it.effect("registers zero commands when profile is off", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "off" })),
      )
      expect(yield* command.list()).toHaveLength(0)
    }),
  )

  it.effect("fails approve when no workflow exists and enforces read-only maintain prompt", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "compact", outputLocale: "en" })),
      )

      const sessionID = Session.ID.make("ses_wf_maintain")
      const err = yield* command
        .execute({
          name: "workflow",
          invocation: { sessionID, prompt: { text: "approve" }, delivery: "steer" },
        })
        .pipe(Effect.flip)
      expect(err.message).toContain("awaiting approval")

      yield* command.execute({
        name: "workflow",
        invocation: { sessionID, prompt: { text: "maintain packages/core" }, delivery: "steer" },
      })
      const stored = Option.getOrUndefined(decodeWorkflowState(harness.store.get(workflowStorageKey(sessionID))))
      expect(stored?.readOnly).toBe(true)
      expect(stored?.status).toBe("running")
      expect(harness.prompts.at(-1)?.text).toContain("STRICT READ-ONLY")
    }),
  )

  it.effect("lists and installs read-only maintenance cron presets via /workflow automations", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const harness = makeHarness(command)
      yield* WorkflowCommandsPlugin.Plugin.effect(harness.ctx).pipe(
        Effect.provide(configLayer({ profile: "full", outputLocale: "en" })),
      )

      const sessionID = Session.ID.make("ses_wf_auto")
      yield* command.execute({
        name: "workflow",
        invocation: { sessionID, prompt: { text: "automations list" }, delivery: "steer" },
      })

      const listOutput = harness.synthetics.at(-1)?.text ?? ""
      expect(listOutput).toContain("weekly-security-audit")
      expect(listOutput).toContain("weekly-code-hygiene")
      expect(listOutput).toContain("weekly-test-coverage")
      expect(listOutput).toContain("monthly-deprecation-check")
      expect(harness.createdAutomations).toHaveLength(0)

      yield* command.execute({
        name: "workflow",
        invocation: { sessionID, prompt: { text: "automations install weekly-security-audit" }, delivery: "steer" },
      })

      expect(harness.createdAutomations).toHaveLength(1)
      expect(harness.createdAutomations[0]?.trigger).toEqual({ type: "cron", cron: "0 9 * * 1" })
      expect(harness.synthetics.at(-1)?.text).toContain("Installed 1 read-only maintenance cron automation")
    }),
  )
})
