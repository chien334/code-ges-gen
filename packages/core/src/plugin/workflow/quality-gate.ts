export * as QualityGate from "./quality-gate.js"

import { isRecord } from "@codevista/util/record"

export interface GateVerdict {
  readonly status: "pass" | "fail" | "invalid"
  readonly exitCode: 0 | 1 | 2
  readonly total: number
  readonly blocking: number
  readonly reason: string
}

export interface FloorMetrics {
  readonly coverage?: number
  readonly lintWarnings?: number
  readonly lintErrors?: number
  readonly typeErrors?: number
}

export interface ConstraintsCheck {
  readonly label: string
  readonly command?: string
}

export interface ConstraintsThresholds {
  readonly coverageMin?: number
  readonly lintWarningsMax?: number
  readonly lintErrorsMax?: number
  readonly typeErrorsMax?: number
}

export interface ConstraintsSummary {
  readonly checks: readonly ConstraintsCheck[]
  readonly thresholds: ConstraintsThresholds
  readonly floorRules: readonly string[]
}

const SEMGREP_ALLOWED = new Set(["INFO", "WARNING", "ERROR", "LOW", "MEDIUM", "HIGH", "CRITICAL"])
const SEMGREP_BLOCKING = new Set(["ERROR", "HIGH", "CRITICAL"])

const AXE_ALLOWED = new Set(["minor", "moderate", "serious", "critical"])
const AXE_BLOCKING = new Set(["serious", "critical"])

export function evaluateSemgrepReport(raw: unknown): GateVerdict {
  if (!isRecord(raw)) {
    return { status: "invalid", exitCode: 2, total: 0, blocking: 0, reason: "Semgrep report is not a JSON object" }
  }
  const results = raw.results
  const errors = raw.errors
  const paths = raw.paths
  if (!Array.isArray(results) || !Array.isArray(errors) || errors.length > 0 || !isRecord(paths)) {
    return { status: "invalid", exitCode: 2, total: 0, blocking: 0, reason: "Incomplete or errored Semgrep scan report" }
  }
  const scanned = paths.scanned
  if (!Array.isArray(scanned) || scanned.length === 0) {
    return { status: "invalid", exitCode: 2, total: 0, blocking: 0, reason: "Semgrep report has no scanned paths" }
  }

  const levels: string[] = []
  for (const finding of results) {
    if (!isRecord(finding) || !isRecord(finding.extra) || typeof finding.extra.severity !== "string") {
      return { status: "invalid", exitCode: 2, total: results.length, blocking: 0, reason: "Unknown Semgrep finding severity" }
    }
    if (!SEMGREP_ALLOWED.has(finding.extra.severity)) {
      return {
        status: "invalid",
        exitCode: 2,
        total: results.length,
        blocking: 0,
        reason: `Unknown Semgrep severity: ${finding.extra.severity}`,
      }
    }
    levels.push(finding.extra.severity)
  }

  const blocking = levels.filter((level) => SEMGREP_BLOCKING.has(level)).length
  if (blocking > 0) {
    return {
      status: "fail",
      exitCode: 1,
      total: levels.length,
      blocking,
      reason: `semgrep: ${levels.length} findings, ${blocking} blocking`,
    }
  }
  return {
    status: "pass",
    exitCode: 0,
    total: levels.length,
    blocking: 0,
    reason: `semgrep: ${levels.length} findings, 0 blocking`,
  }
}

export function evaluateAxeReport(raw: unknown): GateVerdict {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { status: "invalid", exitCode: 2, total: 0, blocking: 0, reason: "Axe report must be a non-empty page array" }
  }

  const levels: string[] = []
  for (const page of raw) {
    if (!isRecord(page) || !Array.isArray(page.violations) || typeof page.url !== "string") {
      return { status: "invalid", exitCode: 2, total: 0, blocking: 0, reason: "Incomplete or malformed Axe page entry" }
    }
    const parsedUrl = URL.parse(page.url)
    if (!parsedUrl || (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:")) {
      return {
        status: "invalid",
        exitCode: 2,
        total: 0,
        blocking: 0,
        reason: `Invalid scanned page URL protocol in Axe report: ${page.url}`,
      }
    }
    for (const violation of page.violations) {
      if (!isRecord(violation) || typeof violation.impact !== "string" || !AXE_ALLOWED.has(violation.impact)) {
        return {
          status: "invalid",
          exitCode: 2,
          total: levels.length,
          blocking: 0,
          reason: "Unknown violation impact in Axe report",
        }
      }
      levels.push(violation.impact)
    }
  }

  const blocking = levels.filter((level) => AXE_BLOCKING.has(level)).length
  if (blocking > 0) {
    return {
      status: "fail",
      exitCode: 1,
      total: levels.length,
      blocking,
      reason: `axe: ${levels.length} findings, ${blocking} blocking`,
    }
  }
  return {
    status: "pass",
    exitCode: 0,
    total: levels.length,
    blocking: 0,
    reason: `axe: ${levels.length} findings, 0 blocking`,
  }
}

function isValidMetric(value: number | undefined): boolean {
  if (value === undefined) return true
  return Number.isFinite(value) && value >= 0
}

export function evaluateFloorGuard(baseline: FloorMetrics, current: FloorMetrics): GateVerdict {
  const all = [
    baseline.coverage,
    baseline.lintWarnings,
    baseline.lintErrors,
    baseline.typeErrors,
    current.coverage,
    current.lintWarnings,
    current.lintErrors,
    current.typeErrors,
  ]
  if (all.some((value) => !isValidMetric(value))) {
    return { status: "invalid", exitCode: 2, total: 0, blocking: 0, reason: "Floor metrics must be finite non-negative numbers" }
  }

  let checked = 0
  const violations: string[] = []

  if (baseline.coverage !== undefined) {
    if (current.coverage === undefined) {
      return { status: "invalid", exitCode: 2, total: checked, blocking: 0, reason: "Missing current coverage metric" }
    }
    checked++
    if (current.coverage < baseline.coverage) {
      violations.push(`coverage regressed (${current.coverage}% < baseline ${baseline.coverage}%)`)
    }
  }

  if (baseline.lintWarnings !== undefined) {
    if (current.lintWarnings === undefined) {
      return { status: "invalid", exitCode: 2, total: checked, blocking: 0, reason: "Missing current lintWarnings metric" }
    }
    checked++
    if (current.lintWarnings > baseline.lintWarnings) {
      violations.push(`lint warnings increased (${current.lintWarnings} > baseline ${baseline.lintWarnings})`)
    }
  }

  if (baseline.lintErrors !== undefined) {
    if (current.lintErrors === undefined) {
      return { status: "invalid", exitCode: 2, total: checked, blocking: 0, reason: "Missing current lintErrors metric" }
    }
    checked++
    if (current.lintErrors > baseline.lintErrors) {
      violations.push(`lint errors increased (${current.lintErrors} > baseline ${baseline.lintErrors})`)
    }
  }

  if (baseline.typeErrors !== undefined) {
    if (current.typeErrors === undefined) {
      return { status: "invalid", exitCode: 2, total: checked, blocking: 0, reason: "Missing current typeErrors metric" }
    }
    checked++
    if (current.typeErrors > baseline.typeErrors) {
      violations.push(`type errors increased (${current.typeErrors} > baseline ${baseline.typeErrors})`)
    }
  }

  if (violations.length > 0) {
    return {
      status: "fail",
      exitCode: 1,
      total: checked,
      blocking: violations.length,
      reason: violations.join("; "),
    }
  }

  return {
    status: "pass",
    exitCode: 0,
    total: checked,
    blocking: 0,
    reason: `floor-guard: ${checked} metric check${checked === 1 ? "" : "s"} passed`,
  }
}

export function parseConstraintsFile(markdown: string): ConstraintsSummary {
  const checks: ConstraintsCheck[] = []
  const floorRules: string[] = []
  let coverageMin: number | undefined
  let lintWarningsMax: number | undefined
  let lintErrorsMax: number | undefined
  let typeErrorsMax: number | undefined

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    const isBullet = line.startsWith("- ") || line.startsWith("* ")
    const isTableRow = line.startsWith("|") && !/^\|[\s:-]+\|/.test(line)
    if (!isBullet && !isTableRow) continue

    const clean = isBullet ? line.slice(2).trim() : line
    floorRules.push(clean)

    const backtick = /`([^`]+)`/.exec(line)
    const label = isBullet
      ? clean.split(":")[0]?.trim() || clean
      : line
          .split("|")
          .map((cell) => cell.trim())
          .filter(Boolean)[0] ?? clean
    if (backtick?.[1]) {
      checks.push({ label, command: backtick[1].trim() })
    }

    const lower = clean.toLowerCase()
    const numMatch = /(\d+(?:\.\d+)?)\s*%?/.exec(clean)
    const num = numMatch ? Number(numMatch[1]) : undefined
    if (num === undefined || !Number.isFinite(num)) continue

    if (lower.includes("coverage")) coverageMin = num
    if (lower.includes("warning")) lintWarningsMax = num
    if (lower.includes("lint") && lower.includes("error")) lintErrorsMax = num
    if (lower.includes("type") && lower.includes("error")) typeErrorsMax = num
  }

  return {
    checks,
    thresholds: {
      ...(coverageMin === undefined ? {} : { coverageMin }),
      ...(lintWarningsMax === undefined ? {} : { lintWarningsMax }),
      ...(lintErrorsMax === undefined ? {} : { lintErrorsMax }),
      ...(typeErrorsMax === undefined ? {} : { typeErrorsMax }),
    },
    floorRules,
  }
}
