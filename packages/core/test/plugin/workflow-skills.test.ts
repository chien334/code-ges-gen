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
  test("contain exact bundled counts: 26 skills, 29 sub-files, 5 agents, 10 commands", () => {
    const subfileCount = WORKFLOW_SKILLS.reduce(
      (sum, skill) => sum + (skill.files ? Object.keys(skill.files).length : 0),
      0,
    )
    expect(WORKFLOW_SKILLS).toHaveLength(26)
    expect(subfileCount).toBe(29)
    expect(WORKFLOW_AGENTS).toHaveLength(5)
    expect(WORKFLOW_COMMANDS).toHaveLength(10)
    expect(COMPACT_CORE_SKILLS.size).toBe(10)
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

    const sdd = WORKFLOW_SKILLS.find((skill) => skill.id === "source-driven-development")
    const devtools = WORKFLOW_SKILLS.find((skill) => skill.id === "browser-testing-with-devtools")
    expect(sdd?.content).toContain("## CodeVista Local-Only Note")
    expect(devtools?.content).toContain("## CodeVista Local-Only Note")
  })
})

describe("WorkflowSkillsPlugin.Plugin", () => {
  it.effect("registers all 26 skills with autoinvoke=true and attached sub-files under full profile", () =>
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
      expect(registered).toHaveLength(26)
      expect(registered.every((item) => item.autoinvoke === true)).toBe(true)
      expect<string | undefined>(registered[0]?.path).toBe(`skill://${registered[0]?.id}/SKILL.md`)

      const cddFiles = yield* skills.files(Skill.ID.make("constraint-driven-development"))
      expect(cddFiles?.map(String)).toEqual(["references/floor-guard.md", "scripts/quality-gate.mjs"])

      const scriptPath = Skill.parseFilePath("scripts/quality-gate.mjs")
      expect(scriptPath).toBeDefined()
      if (!scriptPath) return
      const bytes = yield* skills.read(Skill.ID.make("constraint-driven-development"), scriptPath)
      expect(new TextDecoder().decode(bytes).length).toBeGreaterThan(0)
    }),
  )

  it.effect("enables autoinvoke only on the 10 compact core skills under compact profile", () =>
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
      expect(registered).toHaveLength(26)

      const enabled = registered.filter((item) => item.autoinvoke === true).map((item) => item.id as string)
      const disabled = registered.filter((item) => item.autoinvoke === false)
      expect(enabled.toSorted()).toEqual(Array.from(COMPACT_CORE_SKILLS).toSorted())
      expect(disabled).toHaveLength(16)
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

  it.effect("excludes skills listed in disabledSkills", () =>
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
      const ids = new Set(registered.map((item) => item.id as string))
      expect(registered).toHaveLength(24)
      expect(ids.has("idea-refine")).toBe(false)
      expect(ids.has("interview-me")).toBe(false)
    }),
  )
})

describe("workflow profiles and locale directive helpers", () => {
  test("readWorkflowSettings applies defaults and extracts nested workflows config", () => {
    const defaults = readWorkflowSettings(undefined)
    expect(defaults.profile).toBe("full")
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
