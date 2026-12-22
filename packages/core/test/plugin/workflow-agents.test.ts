import { describe, expect } from "bun:test"
import { Agent } from "@codevista/core/agent"
import { Bus } from "@codevista/core/bus"
import { Config } from "@codevista/core/config"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { Permission } from "@codevista/core/permission"
import { WorkflowAgentsPlugin } from "@codevista/core/plugin/workflow/agents"
import { WORKFLOW_AGENTS } from "@codevista/core/plugin/workflow/generated-agents"
import type { WorkflowSettings } from "@codevista/core/plugin/workflow/profiles"
import { Document, Event, Info } from "@codevista/schema/config"
import { LayerNode } from "@codevista/util/effect/layer-node"
import { Effect, Layer, Stream } from "effect"
import { advance } from "../lib/clock"
import { testEffect } from "../lib/effect"
import { agentHost, host } from "./host"

const READ_ONLY_AUDITORS = [
  "code-reviewer",
  "security-auditor",
  "accessibility-auditor",
  "web-performance-auditor",
] as const

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Agent.node, Bus.node])))

function makeInfo(workflows?: WorkflowSettings): Info {
  return workflows ? Object.assign(new Info({}), { workflows }) : new Info({})
}

function configLayer(getWorkflows: () => WorkflowSettings | undefined) {
  return Layer.succeed(
    Config.Service,
    Config.Service.of({
      entries: () => Effect.succeed([new Document({ type: "document", info: makeInfo(getWorkflows()) })]),
      changes: () => Stream.never,
    }),
  )
}

const registerAgents = Effect.fnUntraced(function* (workflows?: WorkflowSettings) {
  let current = workflows
  let reloads = 0
  const agent = yield* Agent.Service
  const bus = yield* Bus.Service
  const delegate = agentHost(agent)

  yield* WorkflowAgentsPlugin.Plugin.effect(
    host({
      agent: {
        ...delegate,
        reload: () => delegate.reload().pipe(Effect.tap(() => Effect.sync(() => reloads++))),
      },
      event: { subscribe: () => bus.subscribe(Event.Updated) },
    }),
  ).pipe(Effect.provide(configLayer(() => current)))

  const update = (next?: WorkflowSettings) =>
    Effect.gen(function* () {
      const target = reloads + 1
      current = next
      yield* bus.publish(Event.Updated, {})
      yield* advance(() => reloads >= target)
    })

  return { agent, update }
})

describe("WorkflowAgentsPlugin.Plugin", () => {
  it.effect("registers zero specialist subagents by default (profile off)", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents()
      expect(yield* agent.list()).toHaveLength(0)
    }),
  )

  it.effect("registers all 5 specialist subagents under full profile with non-empty metadata and offline directive", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents({ profile: "full" })
      const registered = yield* agent.list()

      expect(registered).toHaveLength(5)
      expect(registered.map((item) => item.id).toSorted()).toEqual(
        WORKFLOW_AGENTS.map((item) => Agent.ID.make(item.id)).toSorted(),
      )

      for (const item of registered) {
        expect(item.mode).toBe("subagent")
        expect(item.name.length).toBeGreaterThan(0)
        expect(item.description?.length).toBeGreaterThan(0)
        expect(item.system).toContain("CodeVista runs strictly offline")
        expect(item.system).not.toContain("tiếng Việt")
      }
    }),
  )

  it.effect("enforces strict read-only permissions on the 4 auditor subagents", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents({ profile: "full" })

      for (const id of READ_ONLY_AUDITORS) {
        const info = yield* agent.get(Agent.ID.make(id))

        expect(info).toBeDefined()
        if (!info) continue

        for (const action of ["read", "grep", "glob", "shell", "skill", "external_directory"]) {
          expect(Permission.evaluate(action, "*", info.permissions).effect).toBe("allow")
        }

        for (const action of ["edit", "write", "patch", "question", "subagent", "webfetch", "websearch"]) {
          expect(Permission.evaluate(action, "*", info.permissions).effect).toBe("deny")
        }

        expect(Permission.evaluate("read", ".env", info.permissions).effect).toBe("ask")
        expect(Permission.evaluate("read", ".env.local", info.permissions).effect).toBe("ask")
        expect(Permission.evaluate("read", ".env.example", info.permissions).effect).toBe("allow")
      }
    }),
  )

  it.effect("allows test-engineer to edit, write, and patch while blocking question, subagent, and web tools", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents({ profile: "full" })
      const info = yield* agent.get(Agent.ID.make("test-engineer"))

      expect(info).toBeDefined()
      if (!info) return

      for (const action of ["read", "grep", "glob", "shell", "skill", "edit", "write", "patch", "external_directory"]) {
        expect(Permission.evaluate(action, "*", info.permissions).effect).toBe("allow")
      }

      for (const action of ["question", "subagent", "webfetch", "websearch"]) {
        expect(Permission.evaluate(action, "*", info.permissions).effect).toBe("deny")
      }

      expect(Permission.evaluate("read", ".env", info.permissions).effect).toBe("ask")
      expect(Permission.evaluate("read", ".env.production", info.permissions).effect).toBe("ask")
      expect(Permission.evaluate("read", ".env.example", info.permissions).effect).toBe("allow")
    }),
  )

  it.effect("registers zero specialist subagents when workflows.profile is off", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents({ profile: "off" })

      expect(yield* agent.list()).toHaveLength(0)
    }),
  )

  it.effect("omits only agents listed in workflows.disabledAgents", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents({
        profile: "full",
        disabledAgents: ["accessibility-auditor", "web-performance-auditor"],
      })
      const ids = new Set((yield* agent.list()).map((item) => item.id as string))

      expect(ids.size).toBe(3)
      expect(ids.has("accessibility-auditor")).toBe(false)
      expect(ids.has("web-performance-auditor")).toBe(false)
      expect(ids.has("code-reviewer")).toBe(true)
      expect(ids.has("security-auditor")).toBe(true)
      expect(ids.has("test-engineer")).toBe(true)
    }),
  )

  it.effect("injects the Vietnamese output directive when workflows.outputLocale is vi", () =>
    Effect.gen(function* () {
      const { agent } = yield* registerAgents({ profile: "full", outputLocale: "vi" })
      const registered = yield* agent.list()

      expect(registered).toHaveLength(5)

      for (const item of registered) {
        expect(item.system).toContain("tiếng Việt")
      }
    }),
  )

  it.effect("reloads registered workflow agents when config.updated changes workflows settings", () =>
    Effect.gen(function* () {
      const { agent, update } = yield* registerAgents({ profile: "full", outputLocale: "en" })

      expect(yield* agent.list()).toHaveLength(5)

      yield* update({ profile: "off" })
      expect(yield* agent.list()).toHaveLength(0)

      yield* update({ profile: "compact", outputLocale: "vi", disabledAgents: ["security-auditor"] })
      const reloaded = yield* agent.list()

      expect(reloaded).toHaveLength(4)
      expect(reloaded.some((item) => item.id === "security-auditor")).toBe(false)

      for (const item of reloaded) {
        expect(item.system).toContain("tiếng Việt")
      }
    }),
  )
})
