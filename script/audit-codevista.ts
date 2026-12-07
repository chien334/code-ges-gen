#!/usr/bin/env bun

import { existsSync, statSync } from "node:fs"
import { resolve } from "node:path"

type CheckStatus = "pass" | "fail" | "info"

type CheckResult = {
  id: string
  status: CheckStatus
  summary: string
  details: Record<string, unknown>
}

const ROOT = resolve(import.meta.dir, "..")

const FORBIDDEN_TELEMETRY = [
  "sentry.io",
  "@sentry/solid",
  "@sentry/vite-plugin",
  "@opentunnel/client",
  "@number0/iroh",
  "opencode.ai/update",
  "@brendonovich/vite-plugin-opencode",
  "gitlab-ai-provider",
  "@anthropic-ai/claude-agent-sdk",
] as const

const HELP_TEXT = `Usage: bun script/audit-codevista.ts [options]

Offline static audit for CodeVista's workspace, telemetry, snapshot, locales,
license attribution, and branding residuals.

Options:
  --json     Emit machine-readable JSON report to stdout
  --strict   Require branding-residuals count to be 0 for exit code 0
  --help     Show this help message
`

function runGitGrep(args: readonly string[]) {
  const proc = Bun.spawnSync(["git", "grep", ...args], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  })
  const stdout = new TextDecoder().decode(proc.stdout).trim()
  if (proc.exitCode === 1 || !stdout) return []
  return stdout.split("\n").filter((line) => line.length > 0)
}

function topLevelGroup(filePath: string) {
  const slash = filePath.indexOf("/")
  if (slash === -1) return "(root)"
  return filePath.slice(0, slash)
}

async function checkWorkspaceScope(): Promise<CheckResult> {
  const grepHits = runGitGrep([
    "-n",
    "-F",
    "@opencode/",
    "--",
    ".",
    ":(exclude)tasks/",
    ":(exclude)docs/",
    ":(exclude)script/audit-codevista.ts",
    ":(exclude).github/workflows/release-codevista.yml",
  ])

  const lockPath = resolve(ROOT, "bun.lock")
  const lockMatches = existsSync(lockPath)
    ? (await Bun.file(lockPath).text())
        .split("\n")
        .filter((line) => line.includes('"@opencode/'))
    : []

  const passed = grepHits.length === 0 && lockMatches.length === 0
  return {
    id: "workspace-scope",
    status: passed ? "pass" : "fail",
    summary: passed
      ? "No @opencode/ references in tracked files or bun.lock"
      : `Found ${grepHits.length} git grep hit(s) and ${lockMatches.length} bun.lock entry(s) for @opencode/`,
    details: {
      gitGrepCount: grepHits.length,
      gitGrepSample: grepHits.slice(0, 20),
      bunLockCount: lockMatches.length,
    },
  }
}

function checkCloudTelemetry(): CheckResult {
  const matchesByPattern = Object.fromEntries(
    FORBIDDEN_TELEMETRY.map((pattern) => {
      const hits = runGitGrep([
        "-n",
        "-F",
        pattern,
        "--",
        ".",
        ":(exclude)tasks/",
        ":(exclude)docs/",
        ":(exclude).github/release/",
        ":(exclude)script/audit-codevista.ts",
        ":(exclude)LICENSE",
        ":(exclude)NOTICE",
        ":(exclude)UPSTREAM_VERSION",
      ])
      return [pattern, hits]
    }),
  )

  const totalHits = Object.values(matchesByPattern).reduce((sum, hits) => sum + hits.length, 0)
  const flagged = Object.fromEntries(
    Object.entries(matchesByPattern)
      .filter((entry) => entry[1].length > 0)
      .map((entry) => [entry[0], { count: entry[1].length, sample: entry[1].slice(0, 10) }]),
  )

  const passed = totalHits === 0
  return {
    id: "cloud-telemetry",
    status: passed ? "pass" : "fail",
    summary: passed
      ? "No forbidden cloud/telemetry strings found"
      : `Found ${totalHits} forbidden cloud/telemetry match(es) across ${Object.keys(flagged).length} pattern(s)`,
    details: {
      totalHits,
      flagged,
    },
  }
}

function checkModelsSnapshot(): CheckResult {
  const snapshotPath = resolve(ROOT, "packages/core/src/models-dev/snapshot.txt")
  if (!existsSync(snapshotPath)) {
    return {
      id: "models-snapshot",
      status: "pass",
      summary: "packages/core/src/models-dev/snapshot.txt is absent",
      details: { exists: false, bytes: 0, limitBytes: 1024 },
    }
  }

  const bytes = statSync(snapshotPath).size
  const passed = bytes <= 1024
  return {
    id: "models-snapshot",
    status: passed ? "pass" : "fail",
    summary: passed
      ? `snapshot.txt size is ${bytes} bytes (<= 1024)`
      : `snapshot.txt size is ${bytes} bytes (exceeds 1024-byte limit)`,
    details: { exists: true, bytes, limitBytes: 1024 },
  }
}

async function checkLocalesStrict(): Promise<CheckResult> {
  const localePath = resolve(ROOT, "packages/locale/src/index.ts")
  if (!existsSync(localePath)) {
    return {
      id: "locales-strict",
      status: "fail",
      summary: "packages/locale/src/index.ts not found",
      details: { exists: false, locales: [] },
    }
  }

  const content = await Bun.file(localePath).text()
  const match = content.match(/export\s+const\s+LOCALES\s*=\s*\[([\s\S]*?)\]/m)
  if (!match) {
    return {
      id: "locales-strict",
      status: "fail",
      summary: "Could not parse LOCALES array in packages/locale/src/index.ts",
      details: { exists: true, locales: [] },
    }
  }

  const locales = Array.from(match[1].matchAll(/["']([^"']+)["']/g)).map((m) => m[1])
  const expected = ["en", "vi"]
  const sortedActual = [...locales].sort()
  const passed =
    sortedActual.length === expected.length &&
    sortedActual.every((value, idx) => value === expected[idx])

  return {
    id: "locales-strict",
    status: passed ? "pass" : "fail",
    summary: passed
      ? 'LOCALES strictly contains ["en", "vi"]'
      : `LOCALES contains [${locales.join(", ")}] instead of only ["en", "vi"]`,
    details: { locales, expected },
  }
}

async function checkLicenseAttribution(): Promise<CheckResult> {
  const licensePath = resolve(ROOT, "LICENSE")
  const noticePath = resolve(ROOT, "NOTICE")
  const upstreamPath = resolve(ROOT, "UPSTREAM_VERSION")

  const licenseText = existsSync(licensePath) ? await Bun.file(licensePath).text() : ""
  const hasCopyright = licenseText.includes("Copyright (c) 2025 opencode")

  const noticeExists = existsSync(noticePath)
  const noticeNonEmpty = noticeExists && (await Bun.file(noticePath).text()).trim().length > 0

  const upstreamExists = existsSync(upstreamPath)
  const upstreamNonEmpty =
    upstreamExists && (await Bun.file(upstreamPath).text()).trim().length > 0

  const passed = hasCopyright && noticeNonEmpty && upstreamNonEmpty
  return {
    id: "license-attribution",
    status: passed ? "pass" : "fail",
    summary: passed
      ? "LICENSE copyright, NOTICE, and UPSTREAM_VERSION are valid"
      : "Missing or incomplete LICENSE copyright, NOTICE, or UPSTREAM_VERSION",
    details: {
      hasCopyright,
      noticeNonEmpty,
      upstreamNonEmpty,
    },
  }
}

function checkBrandingResiduals(strict: boolean): CheckResult {
  const hits = runGitGrep([
    "-i",
    "-c",
    "opencode",
    "--",
    ".",
    ":(exclude)LICENSE",
    ":(exclude)NOTICE",
    ":(exclude)UPSTREAM_VERSION",
    ":(exclude)packages/process-daemon/README.md",
    ":(exclude)tasks/",
    ":(exclude)docs/",
    ":(exclude)script/audit-codevista.ts",
    ":(exclude)packages/core/src/models-dev/snapshot.txt",
  ])

  const byDirectory: Record<string, number> = {}
  const total = hits.reduce((sum, line) => {
    const colon = line.lastIndexOf(":")
    if (colon === -1) return sum
    const filePath = line.slice(0, colon)
    const count = Number.parseInt(line.slice(colon + 1), 10)
    if (Number.isNaN(count)) return sum
    const group = topLevelGroup(filePath)
    byDirectory[group] = (byDirectory[group] ?? 0) + count
    return sum + count
  }, 0)

  const sortedByDirectory = Object.fromEntries(
    Object.entries(byDirectory).sort((a, b) => b[1] - a[1]),
  )

  const status: CheckStatus = total === 0 ? "pass" : strict ? "fail" : "info"
  return {
    id: "branding-residuals",
    status,
    summary:
      total === 0
        ? "No branding residuals found"
        : `Found ${total} case-insensitive "opencode" hit(s) across ${Object.keys(sortedByDirectory).length} top-level group(s)`,
    details: {
      total,
      strict,
      byDirectory: sortedByDirectory,
    },
  }
}

function printTextReport(checks: readonly CheckResult[], strict: boolean, ok: boolean) {
  console.log(`CodeVista Offline Audit (${strict ? "strict" : "standard"} mode)`)
  console.log("")
  for (const check of checks) {
    const tag = check.status === "pass" ? "PASS" : check.status === "info" ? "INFO" : "FAIL"
    console.log(`[${tag}] ${check.id}: ${check.summary}`)
    if (check.id === "branding-residuals") {
      const dirs = check.details.byDirectory as Record<string, number>
      for (const entry of Object.entries(dirs)) {
        console.log(`       ${entry[0]}: ${entry[1]}`)
      }
    }
  }
  console.log("")
  console.log(`Result: ${ok ? "PASS" : "FAIL"}`)
}

async function main() {
  const args = new Set(Bun.argv.slice(2))
  if (args.has("--help") || args.has("-h")) {
    console.log(HELP_TEXT.trimEnd())
    process.exit(0)
  }

  const jsonMode = args.has("--json")
  const strict = args.has("--strict")

  const checks: CheckResult[] = [
    await checkWorkspaceScope(),
    checkCloudTelemetry(),
    checkModelsSnapshot(),
    await checkLocalesStrict(),
    await checkLicenseAttribution(),
    checkBrandingResiduals(strict),
  ]

  const ok = checks.every((check) => check.status !== "fail")

  if (jsonMode) {
    console.log(
      JSON.stringify(
        {
          ok,
          strict,
          checks,
        },
        null,
        2,
      ),
    )
    process.exit(ok ? 0 : 1)
  }

  printTextReport(checks, strict, ok)
  process.exit(ok ? 0 : 1)
}

await main()
