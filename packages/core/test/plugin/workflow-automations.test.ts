import { describe, expect, test } from "bun:test"
import { Cron, Result, Schema } from "effect"
import { Agent } from "@codevista/schema/agent"
import { CreateInput } from "@codevista/schema/automation"
import {
  MAINTENANCE_PRESETS,
  buildAutomationCreateInput,
  formatPresetsSummary,
  getMaintenancePreset,
  type MaintenancePresetID,
} from "../../src/plugin/workflow/automations.js"

const decodeCreateInput = Schema.decodeUnknownSync(CreateInput)

const EXPECTED_IDS: readonly MaintenancePresetID[] = [
  "weekly-security-audit",
  "weekly-code-hygiene",
  "weekly-test-coverage",
  "monthly-deprecation-check",
]

describe("workflow maintenance automation presets", () => {
  test("defines all 4 opt-in read-only presets with unique IDs", () => {
    expect(MAINTENANCE_PRESETS).toHaveLength(4)

    const ids = MAINTENANCE_PRESETS.map((preset) => preset.id)
    expect(new Set(ids).size).toBe(4)
    expect(ids).toEqual([...EXPECTED_IDS])

    for (const preset of MAINTENANCE_PRESETS) {
      expect(preset.readOnly).toBe(true)
      expect(preset.defaultEnabled).toBe(false)
      expect(preset.skills.length).toBeGreaterThan(0)
    }
  })

  test("uses valid 5-field cron expressions accepted by Effect Cron.parse", () => {
    for (const preset of MAINTENANCE_PRESETS) {
      const fields = preset.cron.trim().split(/\s+/)
      expect(fields).toHaveLength(5)

      const parsed = Cron.parse(preset.cron)
      expect(Result.isSuccess(parsed)).toBe(true)
    }
  })

  test("provides non-empty localized titles, descriptions, and read-only offline prompts", () => {
    for (const preset of MAINTENANCE_PRESETS) {
      expect(preset.title.en.trim().length).toBeGreaterThan(0)
      expect(preset.title.vi.trim().length).toBeGreaterThan(0)
      expect(preset.description.en.trim().length).toBeGreaterThan(0)
      expect(preset.description.vi.trim().length).toBeGreaterThan(0)

      const promptEn = preset.buildPrompt("en")
      const promptVi = preset.buildPrompt("vi")

      expect(promptEn.trim().length).toBeGreaterThan(0)
      expect(promptVi.trim().length).toBeGreaterThan(0)

      expect(promptEn.toLowerCase()).toContain("do not modify")
      expect(promptVi.toLowerCase()).toContain("không sửa file")

      expect(promptEn.toLowerCase()).not.toContain("opencode")
      expect(promptVi.toLowerCase()).not.toContain("opencode")
      expect(promptEn.toLowerCase()).not.toContain("websearch")
      expect(promptVi.toLowerCase()).not.toContain("websearch")
      expect(promptEn.toLowerCase()).not.toContain("curl ")
      expect(promptVi.toLowerCase()).not.toContain("curl ")
    }
  })

  test("getMaintenancePreset resolves known IDs and returns undefined for unknown IDs", () => {
    for (const id of EXPECTED_IDS) {
      const preset = getMaintenancePreset(id)
      expect(preset).toBeDefined()
      expect(preset?.id).toBe(id)
    }

    expect(getMaintenancePreset("non-existent-preset")).toBeUndefined()
  })

  test("buildAutomationCreateInput produces schema-valid CreateInput payloads", () => {
    for (const preset of MAINTENANCE_PRESETS) {
      const defaultInput = buildAutomationCreateInput(preset)
      const decodedDefault = decodeCreateInput(defaultInput)

      expect(decodedDefault.name).toBe(preset.title.en)
      expect(decodedDefault.trigger).toEqual({ type: "cron", cron: preset.cron })
      expect(decodedDefault.action.type).toBe("prompt")
      if (decodedDefault.action.type === "prompt") {
        expect(decodedDefault.action.prompt).toBe(preset.buildPrompt("en"))
        expect(decodedDefault.action.to).toEqual({ subagent: Agent.ID.make(preset.subagent) })
      }

      const viWithTz = buildAutomationCreateInput(preset, { locale: "vi", tz: "Asia/Ho_Chi_Minh" })
      const decodedVi = decodeCreateInput(viWithTz)

      expect(decodedVi.name).toBe(preset.title.vi)
      expect(decodedVi.trigger).toEqual({ type: "cron", cron: preset.cron, tz: "Asia/Ho_Chi_Minh" })
      if (decodedVi.action.type === "prompt") {
        expect(decodedVi.action.prompt).toBe(preset.buildPrompt("vi"))
        expect(decodedVi.action.to).toEqual({ subagent: Agent.ID.make(preset.subagent) })
      }
    }
  })

  test("formatPresetsSummary renders all presets in en and vi", () => {
    const enSummary = formatPresetsSummary("en")
    const viSummary = formatPresetsSummary("vi")

    for (const preset of MAINTENANCE_PRESETS) {
      expect(enSummary).toContain(preset.id)
      expect(enSummary).toContain(preset.title.en)
      expect(enSummary).toContain(preset.cron)
      expect(enSummary).toContain(preset.subagent)

      expect(viSummary).toContain(preset.id)
      expect(viSummary).toContain(preset.title.vi)
      expect(viSummary).toContain(preset.cron)
      expect(viSummary).toContain(preset.subagent)
    }
  })
})
