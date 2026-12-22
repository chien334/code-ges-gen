import { describe, expect, test } from "bun:test"
import { Config } from "@codevista/core/config"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { WORKFLOW_AGENTS } from "@codevista/core/plugin/workflow/generated-agents"
import { WORKFLOW_COMMANDS } from "@codevista/core/plugin/workflow/generated-commands"
import { WORKFLOW_SKILLS } from "@codevista/core/plugin/workflow/generated-skills"
import {
  COMPACT_CORE_SKILLS,
  buildLocaleDirective,
  readWorkflowSettings,
  resolveOutputLocale,
  type WorkflowSettings,
} from "@codevista/core/plugin/workflow/profiles"
import { WorkflowSkillsPlugin } from "@codevista/core/plugin/workflow/skills"
import { Skill } from "@codevista/core/skill"
import { Document, Info } from "@codevista/schema/config"
import { Effect, Layer, Stream } from "effect"
import { testEffect } from "../lib/effect"
import { host } from "./host"

const it = testEffect(AppNodeBuilder.build(Skill.node))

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

describe("generated workflow barrels", () => {
  test("contain exact bundled counts: 0 skills, 0 sub-files, 5 agents, 10 commands", () => {
    const subfileCount = WORKFLOW_SKILLS.reduce(
      (sum, skill) => sum + (skill.files ? Object.keys(skill.files).length : 0),
      0,
    )
    expect(WORKFLOW_SKILLS).toHaveLength(0)
    expect(subfileCount).toBe(0)
    expect(WORKFLOW_AGENTS).toHaveLength(5)
    expect(WORKFLOW_COMMANDS).toHaveLength(10)
    expect(COMPACT_CORE_SKILLS.size).toBe(0)
  })

  test("all bundled entries have non-empty metadata/content and zero legacy scope strings", () => {
    const legacyScope = ["@", "opencode/"].join("")

    for (const skill of WORKFLOW_SKILLS) {
      expect(skill.id.length).toBeGreaterThan(0)
      expect(skill.name.length).toBeGreaterThan(0)
      expect(skill.description.length).toBeGreaterThan(0)
      expect(skill.content.length).toBeGreaterThan(0)
      expect(skill.content).not.toContain(legacyScope)
      for (const fileBody of Object.values(skill.files ?? {})) {
        expect(fileBody.length).toBeGreaterThan(0)
        expect(fileBody).not.toContain(legacyScope)
      }
    }

    for (const agent of WORKFLOW_AGENTS) {
      expect(agent.id.length).toBeGreaterThan(0)
      expect(agent.name.length).toBeGreaterThan(0)
      expect(agent.description.length).toBeGreaterThan(0)
      expect(agent.system.length).toBeGreaterThan(0)
      expect(agent.system).not.toContain(legacyScope)
    }

    for (const cmd of WORKFLOW_COMMANDS) {
      expect(cmd.name.length).toBeGreaterThan(0)
      expect(cmd.description.length).toBeGreaterThan(0)
      expect(cmd.prompt.length).toBeGreaterThan(0)
      expect(cmd.prompt).not.toContain(legacyScope)
    }
  })
})

describe("WorkflowSkillsPlugin.Plugin", () => {
  it.effect("registers zero bundled skills under full profile after vendor skill removal", () =>
    Effect.gen(function* () {
      const skills = yield* Skill.Service
      yield* WorkflowSkillsPlugin.Plugin.effect(
        host({
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skills.transform,
            reload: skills.reload,
          },
        }),
      ).pipe(Effect.provide(configLayer({ profile: "full" })))

      const registered = yield* skills.list()
      expect(registered).toHaveLength(0)
    }),
  )

  it.effect("registers zero bundled skills under compact profile with empty COMPACT_CORE_SKILLS", () =>
    Effect.gen(function* () {
      const skills = yield* Skill.Service
      yield* WorkflowSkillsPlugin.Plugin.effect(
        host({
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skills.transform,
            reload: skills.reload,
          },
        }),
      ).pipe(Effect.provide(configLayer({ profile: "compact" })))

      const registered = yield* skills.list()
      expect(registered).toHaveLength(0)
      expect(COMPACT_CORE_SKILLS.size).toBe(0)
    }),
  )

  it.effect("registers zero workflow skills under off profile", () =>
    Effect.gen(function* () {
      const skills = yield* Skill.Service
      yield* WorkflowSkillsPlugin.Plugin.effect(
        host({
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skills.transform,
            reload: skills.reload,
          },
        }),
      ).pipe(Effect.provide(configLayer({ profile: "off" })))

      const registered = yield* skills.list()
      expect(registered).toHaveLength(0)
    }),
  )

  it.effect("handles disabledSkills cleanly when no bundled workflow skills exist", () =>
    Effect.gen(function* () {
      const skills = yield* Skill.Service
      yield* WorkflowSkillsPlugin.Plugin.effect(
        host({
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skills.transform,
            reload: skills.reload,
          },
        }),
      ).pipe(Effect.provide(configLayer({ profile: "full", disabledSkills: ["idea-refine", "interview-me"] })))

      const registered = yield* skills.list()
      expect(registered).toHaveLength(0)
    }),
  )
})

describe("workflow profiles and locale directive helpers", () => {
  test("readWorkflowSettings applies defaults and extracts nested workflows config", () => {
    const defaults = readWorkflowSettings(undefined)
    expect(defaults.profile).toBe("off")
    expect(defaults.approvalMode).toBe("semi-auto")
    expect(defaults.secretScan).toBe(true)
    expect(defaults.simplifyIgnore).toBe(true)
    expect(defaults.sddCache).toBe(true)
    expect(defaults.outputLocale).toBe("auto")
    expect(defaults.disabledSkills.size).toBe(0)
    expect(defaults.disabledAgents.size).toBe(0)

    const custom = readWorkflowSettings({
      workflows: {
        profile: "compact",
        approvalMode: "step",
        secretScan: false,
        outputLocale: "vi",
        disabledSkills: ["idea-refine"],
        disabledAgents: ["web-performance-auditor"],
      },
    })
    expect(custom.profile).toBe("compact")
    expect(custom.approvalMode).toBe("step")
    expect(custom.secretScan).toBe(false)
    expect(custom.outputLocale).toBe("vi")
    expect(custom.disabledSkills.has("idea-refine")).toBe(true)
    expect(custom.disabledAgents.has("web-performance-auditor")).toBe(true)
  })

  test("resolveOutputLocale and buildLocaleDirective support en and vi", () => {
    expect(resolveOutputLocale("en", { CODEVISTA_LOCALE: "vi" })).toBe("en")
    expect(resolveOutputLocale("vi", { LANG: "en_US.UTF-8" })).toBe("vi")
    expect(resolveOutputLocale("auto", { CODEVISTA_LOCALE: "vi-VN" })).toBe("vi")
    expect(resolveOutputLocale("auto", { LANG: "vi_VN.UTF-8" })).toBe("vi")
    expect(resolveOutputLocale("auto", { LANG: "en_US.UTF-8" })).toBe("en")

    expect(buildLocaleDirective("en")).toBe("")
    const viDirective = buildLocaleDirective("vi")
    expect(viDirective).toContain("Vietnamese")
    expect(viDirective).toContain("English")
  })
})
