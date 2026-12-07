export * as WorkflowHooksPlugin from "./hooks.js"

import fs from "node:fs"
import path from "node:path"
import { ToolFailure } from "@codevista/ai/effect"
import { define } from "@codevista/plugin/effect/plugin"
import { Tool } from "@codevista/schema/tool"
import { Patch } from "@codevista/util/patch"
import { isRecord } from "@codevista/util/record"
import { Effect, Option, Result, Schema } from "effect"
import { Config } from "../../config.js"
import { Environment } from "../../environment/index.js"
import { EnvironmentPath } from "../../environment/path.js"
import { SessionCwd } from "../../session/cwd.js"
import { QualityGate } from "./quality-gate.js"
import { SecretScan } from "./secret-scan.js"
import { SimplifyIgnore } from "./simplify-ignore.js"

export const GATE_TOOL_NAME = "workflow_gate"

interface WorkflowHookFlags {
  readonly secretScan: boolean
  readonly simplifyIgnore: boolean
}

const simplifyGuardSessions = new Set<string>()

export function setSimplifyGuardActive(sessionID: string, active: boolean): void {
  if (active) {
    simplifyGuardSessions.add(sessionID)
    return
  }
  simplifyGuardSessions.delete(sessionID)
}

export function isSimplifyGuardActive(sessionID: string): boolean {
  return simplifyGuardSessions.has(sessionID)
}

export function clearSimplifyGuards(): void {
  simplifyGuardSessions.clear()
}

export const GateInput = Schema.Struct({
  mode: Schema.Literals(["secrets", "semgrep", "axe"]).annotate({
    description: "Gate mode to evaluate: staged git secrets, semgrep JSON report, or axe JSON report",
  }),
  reportPath: Schema.optionalKey(Schema.String).annotate({
    description: "Workspace-relative path to the semgrep or axe JSON report file (required for semgrep and axe modes)",
  }),
  workdir: Schema.optionalKey(Schema.String).annotate({
    description: "Repository directory for staged secret scanning (defaults to active workspace directory)",
  }),
})

export const GateFinding = Schema.Struct({
  file: Schema.String,
  line: Schema.Number,
  rule: Schema.String,
  snippet: Schema.String,
})

export const GateOutput = Schema.Struct({
  status: Schema.Literals(["pass", "fail", "invalid"]),
  exitCode: Schema.Number,
  total: Schema.Number,
  blocking: Schema.Number,
  reason: Schema.String,
  findings: Schema.Array(GateFinding),
})

type GateOutputValue = typeof GateOutput.Type

const readWorkflowHookFlags = (config: Config.Interface | undefined): Effect.Effect<WorkflowHookFlags> =>
  Effect.gen(function* () {
    if (!config) return { secretScan: true, simplifyIgnore: true }
    const entries = yield* config.entries()
    let secretScan = true
    let simplifyIgnore = true
    for (const entry of entries) {
      if (entry.type !== "document") continue
      const info: unknown = entry.info
      const workflows = isRecord(info) ? info.workflows : undefined
      if (!isRecord(workflows)) continue
      const hooksConfig = isRecord(workflows.hooks) ? workflows.hooks : workflows
      if (typeof hooksConfig.secretScan === "boolean") secretScan = hooksConfig.secretScan
      if (typeof hooksConfig.simplifyIgnore === "boolean") simplifyIgnore = hooksConfig.simplifyIgnore
    }
    return { secretScan, simplifyIgnore }
  })

function extractLocalPath(raw: string): { readonly local: boolean; readonly value: string } {
  const parsed = EnvironmentPath.parse(raw)
  if (!parsed) return { local: true, value: raw }
  if (parsed.environment === Environment.localID) return { local: true, value: parsed.path }
  return { local: false, value: raw }
}

function realpathWithNearestAncestor(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  const tail: string[] = []
  let probe = resolved
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe)
    if (parent === probe) return resolved
    tail.unshift(path.basename(probe))
    probe = parent
  }
  const realBase = fs.realpathSync(probe)
  return tail.length > 0 ? path.join(realBase, ...tail) : realBase
}

function resolveContainedPath(rootDir: string, candidate: string): string | undefined {
  const realRoot = realpathWithNearestAncestor(rootDir)
  const target = path.isAbsolute(candidate) ? path.resolve(candidate) : path.resolve(realRoot, candidate)
  const realTarget = realpathWithNearestAncestor(target)
  const relative = path.relative(realRoot, realTarget)
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return undefined
  return realTarget
}

function extractMutationTargets(toolName: string, input: unknown): readonly string[] {
  if (!isRecord(input)) return []
  if (toolName === "edit" || toolName === "write") {
    if (typeof input.path === "string" && input.path.trim()) return [input.path]
    if (typeof input.filePath === "string" && input.filePath.trim()) return [input.filePath]
    return []
  }
  if (toolName !== "patch" || typeof input.patchText !== "string") return []
  const parsed = Patch.parse(input.patchText)
  if (Result.isFailure(parsed)) return []
  const targets: string[] = []
  for (const hunk of parsed.success) {
    targets.push(hunk.path)
    if (hunk.type === "update" && hunk.movePath) targets.push(hunk.movePath)
  }
  return targets
}

function formatGateText(result: GateOutputValue): string {
  const lines = [`workflow_gate (${result.status}, exit=${result.exitCode}): ${result.reason}`]
  for (const finding of result.findings) {
    lines.push(`- ${finding.file}:${finding.line} (${finding.rule}) [${finding.snippet}]`)
  }
  return lines.join("\n")
}

export const Plugin = define({
  id: "codevista.workflow.hooks",
  effect: Effect.fn("WorkflowHooksPlugin")(function* (ctx) {
    const config = Option.getOrUndefined(yield* Effect.serviceOption(Config.Service))
    const locationDirectory = ctx.location.directory

    yield* ctx.tool.hook("execute.before", (event) =>
      Effect.gen(function* () {
        const currentCwd = yield* SessionCwd.current(event.sessionID)
        if (currentCwd && currentCwd.environment.id !== Environment.localID) return
        const sessionDir = currentCwd?.absolute ?? locationDirectory

        if (event.tool === "shell" || event.tool === "bash" || event.tool === "Bash") {
          if (!isRecord(event.input) || typeof event.input.command !== "string") return
          const commitCheck = SecretScan.extractGitCommitDirectories(event.input.command)
          if (!commitCheck.matched) return

          const flags = yield* readWorkflowHookFlags(config)
          if (!flags.secretScan) return

          const rawWorkdir =
            typeof event.input.workdir === "string"
              ? event.input.workdir
              : typeof event.input.cwd === "string"
                ? event.input.cwd
                : undefined
          const localWorkdir = rawWorkdir ? extractLocalPath(rawWorkdir) : { local: true, value: sessionDir }
          if (!localWorkdir.local) return

          const workdir = path.isAbsolute(localWorkdir.value)
            ? path.resolve(localWorkdir.value)
            : path.resolve(sessionDir, localWorkdir.value)
          const targets =
            commitCheck.directories.length > 0
              ? commitCheck.directories.map((dir) => (path.isAbsolute(dir) ? dir : path.resolve(workdir, dir)))
              : [workdir]

          for (const repoDir of targets) {
            const scan = yield* Effect.promise(() => SecretScan.scanStagedGitDiff(repoDir))
            if (scan.findings.length > 0) {
              return yield* new Tool.Error({ message: SecretScan.formatSecretFindings(scan.findings) })
            }
            if (!scan.ok) {
              return yield* new Tool.Error({
                message: `Git commit blocked by CodeVista staged secret scan (fail-closed): ${scan.error ?? "unable to inspect staged git diff"}`,
              })
            }
          }
          return
        }

        if (event.tool !== "edit" && event.tool !== "write" && event.tool !== "patch") return
        if (!isSimplifyGuardActive(event.sessionID)) return

        const flags = yield* readWorkflowHookFlags(config)
        if (!flags.simplifyIgnore) return

        const locationRules = SimplifyIgnore.loadSimplifyIgnore(locationDirectory)
        const sessionRules = sessionDir === locationDirectory ? [] : SimplifyIgnore.loadSimplifyIgnore(sessionDir)
        if (locationRules.length === 0 && sessionRules.length === 0) return

        const rawTargets = extractMutationTargets(event.tool, event.input)
        const blocked: string[] = []
        for (const rawTarget of rawTargets) {
          const parsedTarget = extractLocalPath(rawTarget)
          if (!parsedTarget.local) continue
          const resolvedTarget = path.isAbsolute(parsedTarget.value)
            ? path.resolve(parsedTarget.value)
            : path.resolve(sessionDir, parsedTarget.value)
          const ignored =
            (locationRules.length > 0 &&
              SimplifyIgnore.isPathSimplifyIgnored(locationDirectory, resolvedTarget, locationRules)) ||
            (sessionRules.length > 0 && SimplifyIgnore.isPathSimplifyIgnored(sessionDir, resolvedTarget, sessionRules))
          if (ignored) blocked.push(rawTarget)
        }

        if (blocked.length > 0) {
          return yield* new Tool.Error({
            message: `Simplify guard blocked ${event.tool} on .simplifyignore protected path: ${blocked.join(", ")}`,
          })
        }
      }),
    )

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name: GATE_TOOL_NAME,
          options: { codemode: { idempotent: true } },
          description:
            "Evaluate offline workflow quality gates cleanly across platforms: scan staged git diffs for secrets or validate semgrep/axe JSON scan reports.",
          input: GateInput,
          output: GateOutput,
          execute: (input, context) =>
            Effect.gen(function* () {
              const currentCwd = yield* SessionCwd.current(context.sessionID)
              const sessionDir =
                currentCwd && currentCwd.environment.id === Environment.localID
                  ? currentCwd.absolute
                  : locationDirectory

              if (input.mode === "secrets") {
                const rawWorkdir = input.workdir?.trim()
                const repoDir = rawWorkdir
                  ? path.isAbsolute(rawWorkdir)
                    ? path.resolve(rawWorkdir)
                    : path.resolve(sessionDir, rawWorkdir)
                  : sessionDir
                const containedRepo = resolveContainedPath(locationDirectory, repoDir) ?? resolveContainedPath(sessionDir, repoDir)
                if (!containedRepo) {
                  const output: GateOutputValue = {
                    status: "invalid",
                    exitCode: 2,
                    total: 0,
                    blocking: 0,
                    reason: "workdir must remain inside the active workspace directory",
                    findings: [],
                  }
                  return { output, content: formatGateText(output) }
                }
                const scan = yield* Effect.promise(() => SecretScan.scanStagedGitDiff(containedRepo))
                if (!scan.ok && scan.findings.length === 0) {
                  const output: GateOutputValue = {
                    status: "invalid",
                    exitCode: 2,
                    total: 0,
                    blocking: 0,
                    reason: scan.error ?? "Failed to scan staged git diff",
                    findings: [],
                  }
                  return { output, content: formatGateText(output) }
                }
                const output: GateOutputValue = {
                  status: scan.findings.length > 0 ? "fail" : "pass",
                  exitCode: scan.findings.length > 0 ? 1 : 0,
                  total: scan.scannedFiles.length,
                  blocking: scan.findings.length,
                  reason:
                    scan.findings.length > 0
                      ? `Found ${scan.findings.length} staged secret finding${scan.findings.length === 1 ? "" : "s"}`
                      : `Scanned ${scan.scannedFiles.length} staged file${scan.scannedFiles.length === 1 ? "" : "s"}, 0 findings`,
                  findings: scan.findings,
                }
                return { output, content: formatGateText(output) }
              }

              if (!input.reportPath || !input.reportPath.trim()) {
                const output: GateOutputValue = {
                  status: "invalid",
                  exitCode: 2,
                  total: 0,
                  blocking: 0,
                  reason: `reportPath is required for ${input.mode} mode`,
                  findings: [],
                }
                return { output, content: formatGateText(output) }
              }

              const reportFile = resolveContainedPath(sessionDir, input.reportPath.trim())
              if (!reportFile || !fs.existsSync(reportFile)) {
                const output: GateOutputValue = {
                  status: "invalid",
                  exitCode: 2,
                  total: 0,
                  blocking: 0,
                  reason: `Report file not found or outside workspace: ${input.reportPath}`,
                  findings: [],
                }
                return { output, content: formatGateText(output) }
              }

              const text = yield* Effect.promise(() => Bun.file(reportFile).text()).pipe(
                Effect.mapError((error) => new ToolFailure({ message: `Failed to read report ${input.reportPath}`, error })),
              )
              const parsedJson = Result.try(() => JSON.parse(text) as unknown)
              if (Result.isFailure(parsedJson)) {
                const output: GateOutputValue = {
                  status: "invalid",
                  exitCode: 2,
                  total: 0,
                  blocking: 0,
                  reason: `Invalid JSON in ${input.reportPath}`,
                  findings: [],
                }
                return { output, content: formatGateText(output) }
              }

              const verdict =
                input.mode === "semgrep"
                  ? QualityGate.evaluateSemgrepReport(parsedJson.success)
                  : QualityGate.evaluateAxeReport(parsedJson.success)
              const output: GateOutputValue = {
                status: verdict.status,
                exitCode: verdict.exitCode,
                total: verdict.total,
                blocking: verdict.blocking,
                reason: verdict.reason,
                findings: [],
              }
              return { output, content: formatGateText(output) }
            }),
        }),
      )
      .pipe(Effect.orDie)
  }),
})
