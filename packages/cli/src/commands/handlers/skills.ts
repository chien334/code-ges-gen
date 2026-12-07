import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { t } from "../../i18n"
import { WORKFLOW_SKILLS } from "../../../../core/src/plugin/workflow/generated-skills"
import { COMPACT_CORE_SKILLS, type WorkflowProfile } from "../../../../core/src/plugin/workflow/profiles"

export type SkillActivationMode = "auto" | "manual" | "off"

export interface SkillListItem {
  readonly id: string
  readonly name: string
  readonly active: boolean
  readonly autoinvoke: boolean
  readonly mode: SkillActivationMode
  readonly fileCount: number
  readonly description: string
}

export interface SkillsListReport {
  readonly profile: WorkflowProfile
  readonly total: number
  readonly activeCount: number
  readonly autoCount: number
  readonly manualCount: number
  readonly skills: readonly SkillListItem[]
}

function resolveMode(profile: WorkflowProfile, id: string): { active: boolean; autoinvoke: boolean; mode: SkillActivationMode } {
  if (profile === "off") {
    return { active: false, autoinvoke: false, mode: "off" }
  }
  if (profile === "compact") {
    const autoinvoke = COMPACT_CORE_SKILLS.has(id)
    return { active: true, autoinvoke, mode: autoinvoke ? "auto" : "manual" }
  }
  return { active: true, autoinvoke: true, mode: "auto" }
}

function summarizeDescription(description: string): string {
  const singleLine = description.replace(/\s+/g, " ").trim()
  if (singleLine.length <= 88) return singleLine
  return `${singleLine.slice(0, 85)}...`
}

export function buildSkillsListReport(profile: WorkflowProfile): SkillsListReport {
  const skills = WORKFLOW_SKILLS.map((skill): SkillListItem => {
    const activation = resolveMode(profile, skill.id)
    return {
      id: skill.id,
      name: skill.name,
      active: activation.active,
      autoinvoke: activation.autoinvoke,
      mode: activation.mode,
      fileCount: Object.keys(skill.files ?? {}).length,
      description: skill.description,
    }
  })

  const activeCount = skills.filter((item) => item.active).length
  const autoCount = skills.filter((item) => item.autoinvoke).length
  const manualCount = activeCount - autoCount

  return {
    profile,
    total: skills.length,
    activeCount,
    autoCount,
    manualCount,
    skills,
  }
}

function modeLabel(mode: SkillActivationMode): string {
  if (mode === "auto") return t("cli.skills.mode.auto")
  if (mode === "manual") return t("cli.skills.mode.manual")
  return t("cli.skills.mode.off")
}

function formatSkillsText(report: SkillsListReport): string {
  const header = t("cli.skills.list.header", {
    count: report.total,
    profile: report.profile,
    activeCount: report.activeCount,
    autoCount: report.autoCount,
    manualCount: report.manualCount,
  })
  const rows = report.skills.map((item) => {
    const filesLabel = t("cli.skills.list.files", { count: item.fileCount })
    return `- ${item.id} [${modeLabel(item.mode)}] (${filesLabel}) — ${summarizeDescription(item.description)}`
  })
  return [header, "", ...rows].join(EOL)
}

export default Runtime.handler(
  Commands.commands.skills.commands.list,
  Effect.fn("cli.skills.list")(function* (input: Runtime.Input<typeof Commands.commands.skills.commands.list>) {
    const report = buildSkillsListReport(input.profile)
    if (input.json) {
      process.stdout.write(JSON.stringify(report, null, 2) + EOL)
      return
    }
    process.stdout.write(formatSkillsText(report) + EOL)
  }),
)
