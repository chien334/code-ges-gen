import { Effect, Option } from "effect"
import fs from "node:fs"
import { EOL } from "node:os"
import path from "node:path"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { t } from "../../i18n"
import { evaluateAxeReport, evaluateSemgrepReport } from "../../../../core/src/plugin/workflow/quality-gate"
import { formatSecretFindings, scanStagedGitDiff, type SecretFinding } from "../../../../core/src/plugin/workflow/secret-scan"

export type GateKind = "secrets" | "semgrep" | "axe"
export type GateStatus = "pass" | "fail" | "invalid"
export type GateExitCode = 0 | 1 | 2

export interface GateCheckReport {
  readonly gate: GateKind
  readonly status: GateStatus
  readonly exitCode: GateExitCode
  readonly total: number
  readonly blocking: number
  readonly reason: string
  readonly path?: string
  readonly scannedFiles?: readonly string[]
  readonly findings?: readonly SecretFinding[]
}

export interface GateSummaryReport {
  readonly status: GateStatus
  readonly exitCode: GateExitCode
  readonly checks: readonly GateCheckReport[]
}

function readJsonReport(filePath: string): { ok: true; data: unknown } | { ok: false; reason: string } {
  if (!fs.existsSync(filePath)) {
    return { ok: false, reason: `file not found: ${filePath}` }
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8")
    return { ok: true, data: JSON.parse(raw) as unknown }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

async function runSecretsCheck(cwd: string): Promise<GateCheckReport> {
  const result = await scanStagedGitDiff(cwd)
  if (result.error) {
    return {
      gate: "secrets",
      status: "invalid",
      exitCode: 2,
      total: 0,
      blocking: 0,
      reason: result.error,
      scannedFiles: result.scannedFiles,
      findings: result.findings,
    }
  }
  if (!result.ok || result.findings.length > 0) {
    return {
      gate: "secrets",
      status: "fail",
      exitCode: 1,
      total: result.findings.length,
      blocking: result.findings.length,
      reason: formatSecretFindings(result.findings),
      scannedFiles: result.scannedFiles,
      findings: result.findings,
    }
  }
  return {
    gate: "secrets",
    status: "pass",
    exitCode: 0,
    total: 0,
    blocking: 0,
    reason: t("cli.gate.secrets.clean", { count: result.scannedFiles.length }),
    scannedFiles: result.scannedFiles,
    findings: [],
  }
}

function runJsonReportCheck(gate: "semgrep" | "axe", targetPath: string, cwd: string): GateCheckReport {
  const resolved = path.resolve(cwd, targetPath)
  const loaded = readJsonReport(resolved)
  if (!loaded.ok) {
    return {
      gate,
      status: "invalid",
      exitCode: 2,
      total: 0,
      blocking: 0,
      reason: loaded.reason,
      path: targetPath,
    }
  }
  const verdict = gate === "semgrep" ? evaluateSemgrepReport(loaded.data) : evaluateAxeReport(loaded.data)
  return {
    gate,
    status: verdict.status,
    exitCode: verdict.exitCode,
    total: verdict.total,
    blocking: verdict.blocking,
    reason: verdict.reason,
    path: targetPath,
  }
}

function combineGateChecks(checks: readonly GateCheckReport[]): GateSummaryReport {
  if (checks.some((check) => check.exitCode === 2)) {
    return { status: "invalid", exitCode: 2, checks }
  }
  if (checks.some((check) => check.exitCode === 1)) {
    return { status: "fail", exitCode: 1, checks }
  }
  return { status: "pass", exitCode: 0, checks }
}

export async function runQualityGates(options: {
  readonly cwd?: string
  readonly secrets?: boolean
  readonly semgrep?: string
  readonly axe?: string
}): Promise<GateSummaryReport> {
  const cwd = options.cwd ?? process.cwd()
  const runSecrets = Boolean(options.secrets) || (options.semgrep === undefined && options.axe === undefined)
  const checks: GateCheckReport[] = []

  if (runSecrets) {
    checks.push(await runSecretsCheck(cwd))
  }
  if (options.semgrep !== undefined) {
    checks.push(runJsonReportCheck("semgrep", options.semgrep, cwd))
  }
  if (options.axe !== undefined) {
    checks.push(runJsonReportCheck("axe", options.axe, cwd))
  }

  return combineGateChecks(checks)
}

function gateLabel(gate: GateKind): string {
  if (gate === "secrets") return t("cli.gate.check.secrets")
  if (gate === "semgrep") return t("cli.gate.check.semgrep")
  return t("cli.gate.check.axe")
}

function statusLabel(status: GateStatus): string {
  if (status === "pass") return t("cli.gate.status.pass")
  if (status === "fail") return t("cli.gate.status.fail")
  return t("cli.gate.status.invalid")
}

function formatGateText(report: GateSummaryReport): string {
  const header = t("cli.gate.header", {
    status: statusLabel(report.status),
    exitCode: report.exitCode,
  })
  const lines = report.checks.map((check) => {
    const label = gateLabel(check.gate)
    const state = statusLabel(check.status)
    if (check.gate === "secrets") {
      if (check.status === "pass") {
        return `- ${label} [${state}]: ${t("cli.gate.secrets.clean", { count: check.scannedFiles?.length ?? 0 })}`
      }
      if (check.status === "fail") {
        const findingLines = (check.findings ?? []).map(
          (finding) => `  * ${finding.file}:${finding.line} (${finding.rule}) [${finding.snippet}]`,
        )
        return [
          `- ${label} [${state}]: ${t("cli.gate.secrets.blocked", { count: check.blocking })}`,
          ...findingLines,
        ].join(EOL)
      }
      return `- ${label} [${state}]: ${check.reason}`
    }
    if (check.status === "invalid") {
      return `- ${label} [${state}]: ${t("cli.gate.report.invalid", { path: check.path ?? "", reason: check.reason })}`
    }
    return `- ${label} [${state}]: ${t("cli.gate.summary", { total: check.total, blocking: check.blocking, reason: check.reason })}`
  })
  return [header, ...lines].join(EOL)
}

export default Runtime.handler(
  Commands.commands.gate,
  Effect.fn("cli.gate")(function* (input: Runtime.Input<typeof Commands.commands.gate>) {
    const report = yield* Effect.promise(() =>
      runQualityGates({
        cwd: Option.getOrUndefined(input.dir),
        secrets: input.secrets,
        semgrep: Option.getOrUndefined(input.semgrep),
        axe: Option.getOrUndefined(input.axe),
      }),
    )
    const output = input.json ? JSON.stringify(report, null, 2) : formatGateText(report)
    process.stdout.write(output + EOL)
    process.exitCode = report.exitCode
  }),
)
