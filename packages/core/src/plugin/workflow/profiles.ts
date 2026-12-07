import process from "node:process"
import { isRecord } from "@codevista/util/record"

export type WorkflowProfile = "full" | "compact" | "off"
export type WorkflowApprovalMode = "semi-auto" | "step" | "auto"
export type WorkflowOutputLocale = "auto" | "en" | "vi"

export interface WorkflowSettings {
  readonly profile?: WorkflowProfile
  readonly approvalMode?: WorkflowApprovalMode
  readonly secretScan?: boolean
  readonly simplifyIgnore?: boolean
  readonly sddCache?: boolean
  readonly outputLocale?: WorkflowOutputLocale
  readonly disabledSkills?: readonly string[]
  readonly disabledAgents?: readonly string[]
}

export interface ResolvedWorkflowSettings {
  readonly profile: WorkflowProfile
  readonly approvalMode: WorkflowApprovalMode
  readonly secretScan: boolean
  readonly simplifyIgnore: boolean
  readonly sddCache: boolean
  readonly outputLocale: WorkflowOutputLocale
  readonly disabledSkills: ReadonlySet<string>
  readonly disabledAgents: ReadonlySet<string>
}

export const COMPACT_CORE_SKILLS: ReadonlySet<string> = new Set([
  "spec-driven-development",
  "planning-and-task-breakdown",
  "incremental-implementation",
  "test-driven-development",
  "debugging-and-error-recovery",
  "code-review-and-quality",
  "code-simplification",
  "security-and-hardening",
  "git-workflow-and-versioning",
  "shipping-and-launch",
])

const DEFAULT_SETTINGS: ResolvedWorkflowSettings = {
  profile: "full",
  approvalMode: "semi-auto",
  secretScan: true,
  simplifyIgnore: true,
  sddCache: true,
  outputLocale: "auto",
  disabledSkills: new Set(),
  disabledAgents: new Set(),
}

function isWorkflowProfile(value: unknown): value is WorkflowProfile {
  return value === "full" || value === "compact" || value === "off"
}

function isWorkflowApprovalMode(value: unknown): value is WorkflowApprovalMode {
  return value === "semi-auto" || value === "step" || value === "auto"
}

function isWorkflowOutputLocale(value: unknown): value is WorkflowOutputLocale {
  return value === "auto" || value === "en" || value === "vi"
}

function toStringSet(value: unknown): ReadonlySet<string> {
  if (!Array.isArray(value)) return new Set()
  return new Set(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0))
}

function extractWorkflowObject(config: unknown): Record<string, unknown> | undefined {
  if (!isRecord(config)) return undefined
  if ("workflows" in config) {
    return isRecord(config.workflows) ? config.workflows : undefined
  }
  if ("info" in config && isRecord(config.info) && "workflows" in config.info) {
    return isRecord(config.info.workflows) ? config.info.workflows : undefined
  }
  return config
}

function applyRawWorkflowSettings(
  current: ResolvedWorkflowSettings,
  raw: Record<string, unknown>,
): ResolvedWorkflowSettings {
  const disabledSkills =
    "disabledSkills" in raw ? new Set([...current.disabledSkills, ...toStringSet(raw.disabledSkills)]) : current.disabledSkills
  const disabledAgents =
    "disabledAgents" in raw ? new Set([...current.disabledAgents, ...toStringSet(raw.disabledAgents)]) : current.disabledAgents
  return {
    profile: isWorkflowProfile(raw.profile) ? raw.profile : current.profile,
    approvalMode: isWorkflowApprovalMode(raw.approvalMode) ? raw.approvalMode : current.approvalMode,
    secretScan: typeof raw.secretScan === "boolean" ? raw.secretScan : current.secretScan,
    simplifyIgnore: typeof raw.simplifyIgnore === "boolean" ? raw.simplifyIgnore : current.simplifyIgnore,
    sddCache: typeof raw.sddCache === "boolean" ? raw.sddCache : current.sddCache,
    outputLocale: isWorkflowOutputLocale(raw.outputLocale) ? raw.outputLocale : current.outputLocale,
    disabledSkills,
    disabledAgents,
  }
}

export function readWorkflowSettings(config: unknown): ResolvedWorkflowSettings {
  if (Array.isArray(config)) {
    return config.reduce<ResolvedWorkflowSettings>((acc, entry) => {
      if (!isRecord(entry)) return acc
      if ("type" in entry && entry.type !== "document") return acc
      const raw = extractWorkflowObject(entry)
      return raw ? applyRawWorkflowSettings(acc, raw) : acc
    }, DEFAULT_SETTINGS)
  }
  const raw = extractWorkflowObject(config)
  if (!raw) return DEFAULT_SETTINGS
  return applyRawWorkflowSettings(DEFAULT_SETTINGS, raw)
}

function normalizeLocaleTag(value: string | undefined): "en" | "vi" | undefined {
  if (!value) return undefined
  const base = value.trim().toLowerCase().split(".")[0]?.split("@")[0]?.split(/[-_]/)[0]
  if (base === "vi") return "vi"
  if (base === "en") return "en"
  return undefined
}

export function resolveOutputLocale(
  outputLocale: WorkflowOutputLocale,
  env: Record<string, string | undefined> = process.env,
): "en" | "vi" {
  if (outputLocale === "en" || outputLocale === "vi") return outputLocale
  const candidates = [env.CODEVISTA_LOCALE, env.LC_ALL, env.LC_MESSAGES, env.LANG]
  for (const candidate of candidates) {
    const normalized = normalizeLocaleTag(candidate)
    if (normalized) return normalized
  }
  return "en"
}

export function buildLocaleDirective(locale: "en" | "vi"): string {
  if (locale === "en") return ""
  return "Respond in natural Vietnamese (tiếng Việt) for prose and explanations while keeping code snippets, symbol identifiers, CLI commands, and file paths in English."
}
