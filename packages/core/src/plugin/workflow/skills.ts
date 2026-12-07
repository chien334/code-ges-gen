export * as WorkflowSkillsPlugin from "./skills.js"

import { isDeepStrictEqual } from "node:util"
import { define } from "@codevista/plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { Config } from "../../config.js"
import { AbsolutePath } from "../../schema.js"
import { Skill } from "../../skill.js"
import { WORKFLOW_SKILLS } from "./generated-skills.js"
import { COMPACT_CORE_SKILLS, readWorkflowSettings, type ResolvedWorkflowSettings } from "./profiles.js"

function settingsEqual(a: ResolvedWorkflowSettings, b: ResolvedWorkflowSettings): boolean {
  return (
    a.profile === b.profile &&
    a.approvalMode === b.approvalMode &&
    a.secretScan === b.secretScan &&
    a.simplifyIgnore === b.simplifyIgnore &&
    a.sddCache === b.sddCache &&
    a.outputLocale === b.outputLocale &&
    isDeepStrictEqual(Array.from(a.disabledSkills).toSorted(), Array.from(b.disabledSkills).toSorted()) &&
    isDeepStrictEqual(Array.from(a.disabledAgents).toSorted(), Array.from(b.disabledAgents).toSorted())
  )
}

export const Plugin = define({
  id: "codevista.workflow.skills",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const skills = yield* Skill.Service

    const loadSettings = Effect.fn("WorkflowSkillsPlugin.loadSettings")(function* () {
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
            if (settingsEqual(state.settings, next)) return Effect.void
            state.settings = next
            return skills.reload()
          }),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    yield* skills.transform((editor) => {
      if (state.settings.profile === "off") return
      for (const bundled of WORKFLOW_SKILLS) {
        if (state.settings.disabledSkills.has(bundled.id)) continue
        const autoinvoke =
          state.settings.profile === "compact" ? COMPACT_CORE_SKILLS.has(bundled.id) : true
        editor.add(
          Skill.Info.make({
            id: Skill.ID.make(bundled.id),
            name: Skill.Name.make(bundled.name),
            description: bundled.description,
            autoinvoke,
            path: AbsolutePath.make(`skill://${bundled.id}/SKILL.md`),
            content: bundled.content,
          }),
          bundled.files,
        )
      }
    })
  }),
})
