import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect, Exit, Layer } from "effect"
import { Agent } from "@codevista/schema/agent"
import { Document, Info } from "@codevista/schema/config"
import { Session } from "@codevista/schema/session"
import { SessionMessage } from "@codevista/schema/session-message"
import { Tool } from "@codevista/schema/tool"
import { Config } from "@codevista/core/config"
import type { Location } from "@codevista/core/location"
import { Plugin } from "@codevista/core/plugin"
import { PluginHooks } from "@codevista/core/plugin/hooks"
import { PluginHost } from "@codevista/core/plugin/host"
import { QualityGate } from "@codevista/core/plugin/workflow/quality-gate"
import { SddCache } from "@codevista/core/plugin/workflow/sdd-cache"
import { SecretScan } from "@codevista/core/plugin/workflow/secret-scan"
import { SimplifyIgnore } from "@codevista/core/plugin/workflow/simplify-ignore"
import { WorkflowHooksPlugin } from "@codevista/core/plugin/workflow/hooks"
import { execute } from "@codevista/core/tool/runtime"
import { Tool as ToolRegistry } from "@codevista/core/tool"
import { testEffect } from "../lib/effect"
import { noToolCalls } from "../lib/tool"
import { makePluginTestLayer } from "./fixture"

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function runGit(cwd: string, ...args: string[]) {
  const res = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Workflow Hook Test",
      GIT_AUTHOR_EMAIL: "workflow-test@example.invalid",
      GIT_COMMITTER_NAME: "Workflow Hook Test",
      GIT_COMMITTER_EMAIL: "workflow-test@example.invalid",
    },
  })
  if (res.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString()}`)
  }
}

afterEach(() => {
  WorkflowHooksPlugin.clearSimplifyGuards()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Construct synthetic secret fixtures dynamically so test files themselves never hold static credential literals.
const fakeAws = () => ["AKIA", "Z9X8C7V6B5N4M3L2"].join("")
const fakeGithub = () => ["ghp_", "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY"].join("")
const fakeGitlab = () => ["glpat-", "abcDEF1234567890_xyz98"].join("")
const fakeSlack = () => ["xoxb-", "1234567890-abcdefGHIJ"].join("")
const fakeStripe = () => ["sk_live_", "9988776655443322aabbccdd"].join("")
const fakeOpenAI = () => ["sk-proj-", "aBcDeFgHiJkLmNoPqRsTuVwXyZ01"].join("")
const fakeGoogle = () => ["AIza", "SyD9x8c7v6b5n4m3k2j1h0g9f8d7s6a5p4o3i"].join("")
const fakeHighEntropy = () => ["k9M4pQ7xR2vN8tL5wY3zB6cF1jH", "9dG2"].join("")
const fakeDbPass = () => ["P@ssW0rd", "9xK4mZ2qR7"].join("")

describe("SecretScan", () => {
  test("isGitCommitCommand catches bypass variants and avoids benign string false positives", () => {
    const commitCommands = [
      "git commit -m 'feat: update'",
      "git commit --no-verify -m 'bypass attempt'",
      "git -C sub/repo commit -am 'nested'",
      "git -Csub/repo commit -m x",
      "git -c user.name=tester commit -m 'ok'",
      "git --git-dir=/tmp/repo/.git --work-tree=/tmp/repo commit -m ok",
      "env FOO=bar GIT_DIR=.git git commit -m ok",
      "FOO=bar command git commit -m ok",
      "ls -la && git commit --no-verify -m x",
      "false || git commit -m x",
      "echo ready; git commit -m x",
      "true | git commit -m x",
      "echo line1\ngit commit -m x",
      "echo $(git commit -m nested)",
      "echo `git commit -m backtick`",
      'sh -c "git commit -m shell"',
      "bash -c 'git -C repo commit'",
      '"C:\\Program Files\\Git\\cmd\\git.exe" commit -m win',
    ]

    for (const command of commitCommands) {
      expect(SecretScan.isGitCommitCommand(command)).toBe(true)
    }

    const nonCommitCommands = [
      'echo "git commit"',
      "printf '%s\\n' 'git commit -m fake'",
      "git status --short",
      'git log --grep="git commit" -n 5',
      "git show commit",
      "git checkout commit",
      "rg 'git commit' README.md",
      "ls -la",
    ]

    for (const command of nonCommitCommands) {
      expect(SecretScan.isGitCommitCommand(command)).toBe(false)
    }

    const parsed = SecretScan.extractGitCommitDirectories("git -C packages/core commit -m x")
    expect(parsed).toEqual({ matched: true, directories: ["packages/core"] })
  })

  test("scanTextForSecrets catches all secret rules, redacts findings, and honors allow markers and placeholders", () => {
    expect(SecretScan.scanTextForSecrets(".env", [])).toHaveLength(1)
    expect(SecretScan.scanTextForSecrets("config/.env.production", [])).toHaveLength(1)
    expect(SecretScan.scanTextForSecrets("certs/server.pem", [])).toHaveLength(1)
    expect(SecretScan.scanTextForSecrets("keys/id_ed25519", [])).toHaveLength(1)
    expect(SecretScan.scanTextForSecrets("certs/bundle.p12", [])).toHaveLength(1)
    expect(SecretScan.scanTextForSecrets(".env.example", [{ line: 1, text: "API_KEY=your_api_key_here" }])).toEqual([])
    expect(SecretScan.scanTextForSecrets(".env.template", [{ line: 1, text: "TOKEN=${SECRET_TOKEN}" }])).toEqual([])
    expect(SecretScan.scanTextForSecrets("id_rsa.pub", [])).toEqual([])

    const aws = fakeAws()
    const gh = fakeGithub()
    const gl = fakeGitlab()
    const slack = fakeSlack()
    const stripe = fakeStripe()
    const openai = fakeOpenAI()
    const google = fakeGoogle()
    const highEntropy = fakeHighEntropy()
    const dbPass = fakeDbPass()
    const bearerToken = ["mN8kP4qR9vT2xW6yZ1bC5dF7gH", "3jL0"].join("")

    const lines = [
      { line: 1, text: `const aws = "${aws}"` },
      { line: 2, text: `const gh = "${gh}"` },
      { line: 3, text: `const gl = "${gl}"` },
      { line: 4, text: `const slack = "${slack}"` },
      { line: 5, text: `const stripe = "${stripe}"` },
      { line: 6, text: `const google = "${google}"` },
      { line: 7, text: `const header = "Bearer ${bearerToken}"` },
      { line: 8, text: `const db = "postgresql://admin:${dbPass}@db.internal:5432/prod"` },
      { line: 9, text: `const api_key = "${highEntropy}"` },
      { line: 10, text: `-----BEGIN OPENSSH PRIVATE KEY-----` },
      { line: 11, text: `const safeAllowed = "${gh}" // codevista-secret-allow` },
      { line: 12, text: `const alsoAllowed = "${aws}" # codevista-secret-allow` },
      { line: 13, text: 'const placeholder1 = "changeme_please_replace_me"' },
      { line: 14, text: 'const placeholder2 = "example_secret_not_real_1234"' },
      { line: 15, text: 'const placeholder3 = "test_dummy_value_for_local_unit_tests"' },
      { line: 16, text: 'const placeholder4 = "your_secret_value_goes_right_here"' },
      { line: 17, text: 'const placeholder5 = "xxxxxxxxxxxxxxxxxxxxxxxxxxxx"' },
      { line: 18, text: 'const placeholder6 = "<insert-token-here-123456>"' },
      { line: 19, text: 'const placeholder7 = "${MY_API_SECRET_TOKEN_1234}"' },
      { line: 20, text: 'const placeholder8 = "process.env.MY_API_SECRET_TOKEN"' },
      { line: 21, text: `const openai = "${openai}"` },
    ]

    const findings = SecretScan.scanTextForSecrets("src/config.ts", lines)
    expect(findings.map((finding) => finding.line)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 21])
    expect(findings.map((finding) => finding.rule)).toEqual([
      "aws-access-key",
      "github-token",
      "gitlab-token",
      "slack-token",
      "stripe-live-key",
      "google-api-key",
      "bearer-token",
      "connection-string-password",
      "high-entropy-secret",
      "pem-private-key",
      "provider-sk-key",
    ])

    const formatted = SecretScan.formatSecretFindings(findings)
    for (const secret of [aws, gh, gl, slack, stripe, openai, google, highEntropy, dbPass, bearerToken]) {
      expect(formatted).not.toContain(secret)
      for (const finding of findings) {
        expect(finding.snippet).not.toContain(secret)
      }
    }
  })

  test("scanStagedGitDiff inspects real ephemeral git repo and fails closed on staged secrets or unreadable repos", async () => {
    const cleanRepo = makeTempDir("codevista-secret-clean-")
    runGit(cleanRepo, "init", "-q")
    fs.writeFileSync(path.join(cleanRepo, "hello.ts"), "export const greeting = 'hello world'\n")
    runGit(cleanRepo, "add", "hello.ts")

    const cleanScan = await SecretScan.scanStagedGitDiff(cleanRepo)
    expect(cleanScan.ok).toBe(true)
    expect(cleanScan.findings).toEqual([])
    expect(cleanScan.scannedFiles).toEqual(["hello.ts"])

    const dirtyRepo = makeTempDir("codevista-secret-dirty-")
    const stagedSecret = fakeGithub()
    runGit(dirtyRepo, "init", "-q")
    fs.writeFileSync(path.join(dirtyRepo, "client.ts"), `export const token = "${stagedSecret}"\n`)
    runGit(dirtyRepo, "add", "client.ts")

    const dirtyScan = await SecretScan.scanStagedGitDiff(dirtyRepo)
    expect(dirtyScan.ok).toBe(false)
    expect(dirtyScan.scannedFiles).toEqual(["client.ts"])
    expect(dirtyScan.findings).toHaveLength(1)
    expect(dirtyScan.findings[0]?.file).toBe("client.ts")
    expect(dirtyScan.findings[0]?.line).toBe(1)
    expect(dirtyScan.findings[0]?.rule).toBe("github-token")
    expect(dirtyScan.findings[0]?.snippet).not.toContain(stagedSecret)
    expect(SecretScan.formatSecretFindings(dirtyScan.findings)).not.toContain(stagedSecret)

    const nonGitDir = makeTempDir("codevista-non-git-")
    const failedScan = await SecretScan.scanStagedGitDiff(nonGitDir)
    expect(failedScan.ok).toBe(false)
    expect(failedScan.error).toBeDefined()

    const missingDirScan = await SecretScan.scanStagedGitDiff(path.join(nonGitDir, "missing-repo"))
    expect(missingDirScan.ok).toBe(false)
    expect(missingDirScan.error).toContain("does not exist")
  })
})

describe("SimplifyIgnore", () => {
  test("supports globs, directory prefixes, negation, path traversal, and symlinks", () => {
    const root = makeTempDir("codevista-simplify-ignore-")
    fs.mkdirSync(path.join(root, "src/legacy"), { recursive: true })
    fs.mkdirSync(path.join(root, "src/generated/deep"), { recursive: true })
    fs.mkdirSync(path.join(root, "packages/app/vendor"), { recursive: true })
    fs.writeFileSync(
      path.join(root, ".simplifyignore"),
      [
        "# Protected files",
        "",
        "legacy/",
        "!**/legacy/keep.ts",
        "/root-only/",
        "src/generated/**/*.ts",
        "*.snap.ts",
        "docs/spec-?.md",
      ].join("\n"),
    )

    const rules = SimplifyIgnore.loadSimplifyIgnore(root)
    expect(rules).toHaveLength(6)

    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "src/legacy/core.ts", rules)).toBe(true)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "src/legacy/keep.ts", rules)).toBe(false)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "root-only/secret.ts", rules)).toBe(true)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "nested/root-only/ok.ts", rules)).toBe(false)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "src/generated/deep/schema.ts", rules)).toBe(true)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "packages/app/foo.snap.ts", rules)).toBe(true)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "docs/spec-1.md", rules)).toBe(true)
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "docs/spec-10.md", rules)).toBe(false)

    // Path traversal back into protected directory cannot evade ignore rules.
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, "packages/app/../../src/legacy/core.ts", rules)).toBe(true)

    // Symlink pointing inside protected directory is also resolved and blocked.
    const symlinkDir = path.join(root, "alias-dir")
    fs.symlinkSync(path.join(root, "src/legacy"), symlinkDir, "dir")
    expect(SimplifyIgnore.isPathSimplifyIgnored(root, path.join(symlinkDir, "core.ts"), rules)).toBe(true)
  })
})

describe("QualityGate", () => {
  test("evaluateSemgrepReport enforces strict fail-closed status and exit codes", () => {
    expect(
      QualityGate.evaluateSemgrepReport({
        results: [{ extra: { severity: "WARNING" } }, { extra: { severity: "INFO" } }],
        errors: [],
        paths: { scanned: ["src/index.ts"] },
      }),
    ).toMatchObject({ status: "pass", exitCode: 0, total: 2, blocking: 0 })

    expect(
      QualityGate.evaluateSemgrepReport({
        results: [{ extra: { severity: "WARNING" } }, { extra: { severity: "HIGH" } }],
        errors: [],
        paths: { scanned: ["src/index.ts"] },
      }),
    ).toMatchObject({ status: "fail", exitCode: 1, total: 2, blocking: 1 })

    expect(
      QualityGate.evaluateSemgrepReport({
        results: [],
        errors: ["parser failed"],
        paths: { scanned: ["src/index.ts"] },
      }),
    ).toMatchObject({ status: "invalid", exitCode: 2 })

    expect(
      QualityGate.evaluateSemgrepReport({
        results: [],
        errors: [],
        paths: { scanned: [] },
      }),
    ).toMatchObject({ status: "invalid", exitCode: 2 })

    expect(
      QualityGate.evaluateSemgrepReport({
        results: [{ extra: { severity: "MYSTERY" } }],
        errors: [],
        paths: { scanned: ["src/index.ts"] },
      }),
    ).toMatchObject({ status: "invalid", exitCode: 2 })
  })

  test("evaluateAxeReport validates http(s) URLs, impacts, and blocks serious/critical", () => {
    expect(
      QualityGate.evaluateAxeReport([
        { url: "https://localhost:3000/app", violations: [{ impact: "minor" }, { impact: "moderate" }] },
      ]),
    ).toMatchObject({ status: "pass", exitCode: 0, total: 2, blocking: 0 })

    expect(
      QualityGate.evaluateAxeReport([
        { url: "http://127.0.0.1:4173", violations: [{ impact: "serious" }] },
      ]),
    ).toMatchObject({ status: "fail", exitCode: 1, total: 1, blocking: 1 })

    expect(QualityGate.evaluateAxeReport([])).toMatchObject({ status: "invalid", exitCode: 2 })
    expect(QualityGate.evaluateAxeReport([{ url: "about:blank", violations: [] }])).toMatchObject({
      status: "invalid",
      exitCode: 2,
    })
    expect(
      QualityGate.evaluateAxeReport([{ url: "https://localhost:3000", violations: [{ impact: "unknown" }] }]),
    ).toMatchObject({ status: "invalid", exitCode: 2 })
  })

  test("evaluateFloorGuard and parseConstraintsFile check floor thresholds cleanly", () => {
    expect(
      QualityGate.evaluateFloorGuard(
        { coverage: 80, lintWarnings: 2, lintErrors: 0, typeErrors: 0 },
        { coverage: 82, lintWarnings: 1, lintErrors: 0, typeErrors: 0 },
      ),
    ).toMatchObject({ status: "pass", exitCode: 0, blocking: 0 })

    expect(
      QualityGate.evaluateFloorGuard(
        { coverage: 80, lintWarnings: 0, lintErrors: 0, typeErrors: 0 },
        { coverage: 79, lintWarnings: 1, lintErrors: 0, typeErrors: 2 },
      ),
    ).toMatchObject({ status: "fail", exitCode: 1, blocking: 3 })

    expect(QualityGate.evaluateFloorGuard({ coverage: 80 }, {})).toMatchObject({ status: "invalid", exitCode: 2 })
    expect(QualityGate.evaluateFloorGuard({ coverage: -1 }, { coverage: 80 })).toMatchObject({
      status: "invalid",
      exitCode: 2,
    })

    const summary = QualityGate.parseConstraintsFile(
      [
        "# Constraints",
        "- Test suite: `bun test` — coverage >= 85%",
        "- Lint gate: `bun x oxlint` — warnings <= 0, lint errors <= 0",
        "- Typecheck gate: `bun run typecheck` — type errors <= 0",
      ].join("\n"),
    )
    expect(summary.checks).toEqual([
      { label: "Test suite", command: "bun test" },
      { label: "Lint gate", command: "bun x oxlint" },
      { label: "Typecheck gate", command: "bun run typecheck" },
    ])
    expect(summary.thresholds).toEqual({
      coverageMin: 85,
      lintWarningsMax: 0,
      lintErrorsMax: 0,
      typeErrorsMax: 0,
    })
  })
})

describe("SddCache", () => {
  test("stores, retrieves, expires by TTL, and rejects remote URLs or path traversal", async () => {
    const root = makeTempDir("codevista-sdd-cache-")
    const docDir = path.join(root, "node_modules/example-lib")
    fs.mkdirSync(docDir, { recursive: true })
    const docFile = path.join(docDir, "README.md")
    fs.writeFileSync(docFile, "# Local SDK Docs\n")

    const resolved = SddCache.resolveLocalDocSource(root, docFile)
    expect(resolved).toEqual({ sourcePath: "node_modules/example-lib/README.md", sourceKind: "node_modules" })

    const written = await SddCache.writeSddCacheEntry(root, {
      sourcePath: resolved!.sourcePath,
      sourceKind: resolved!.sourceKind,
      title: "Example Lib",
      content: "useFoo()",
      ttlMs: 1_000,
      now: 10_000,
    })

    expect(written.key).toMatch(/^[0-9a-f]{64}$/)
    expect(fs.existsSync(SddCache.resolveSddCachePath(root, written.key))).toBe(true)

    const hit = await SddCache.readSddCacheEntry(root, resolved!.sourcePath, { now: 10_500 })
    expect(hit?.content).toBe("useFoo()")
    expect(hit?.sourceKind).toBe("node_modules")

    const expired = await SddCache.readSddCacheEntry(root, resolved!.sourcePath, { now: 11_001 })
    expect(expired).toBeUndefined()

    expect(() => SddCache.resolveSddCachePath(root, "../../etc/passwd")).toThrow("path traversal")
    expect(() => SddCache.resolveSddCachePath(root, "../secret.json")).toThrow("path traversal")
    await expect(SddCache.readSddCacheEntry(root, "../../etc/passwd")).rejects.toThrow("path traversal")
    await expect(
      SddCache.writeSddCacheEntry(root, {
        sourcePath: "https://docs.example.com/guide",
        sourceKind: "local-file",
        content: "remote",
      }),
    ).rejects.toThrow("forbids remote URLs")
  })
})

const it = testEffect(makePluginTestLayer())

describe("WorkflowHooksPlugin", () => {
  it.live("enforces secret scan, .simplifyignore guard, and registers workflow_gate tool", () =>
    Effect.gen(function* () {
      const repoDir = makeTempDir("codevista-workflow-hooks-")
      runGit(repoDir, "init", "-q")
      fs.writeFileSync(
        path.join(repoDir, ".simplifyignore"),
        ["protected/", "!protected/editable.ts"].join("\n"),
      )
      fs.mkdirSync(path.join(repoDir, "protected"), { recursive: true })
      fs.writeFileSync(path.join(repoDir, "protected/locked.ts"), "export const locked = 1\n")

      const semgrepReportPath = path.join(repoDir, "semgrep.json")
      fs.writeFileSync(
        semgrepReportPath,
        JSON.stringify({
          results: [{ extra: { severity: "ERROR" } }],
          errors: [],
          paths: { scanned: ["src/index.ts"] },
        }),
      )

      const config = yield* Config.Test
      const plugin = yield* Plugin.Service
      const hooks = yield* PluginHooks.Service
      const tools = yield* ToolRegistry.Service

      const host = yield* PluginHost.make(plugin, "workflow-hooks-test")
      yield* WorkflowHooksPlugin.Plugin.effect({
        ...host,
        location: { ...host.location, directory: repoDir as Location.Ref["directory"] },
      })

      const sessionID = Session.ID.make("ses_workflow_hooks")
      const toolContext = {
        sessionID,
        agent: Agent.ID.make("build"),
        messageID: SessionMessage.ID.make("msg_workflow_hooks"),
        id: Tool.CallID.make("call_workflow_hooks"),
        progress: () => Effect.void,
        tool: noToolCalls,
      }

      // 1. Clean staged file allows git commit hook to pass.
      fs.writeFileSync(path.join(repoDir, "clean.ts"), "export const ok = true\n")
      runGit(repoDir, "add", "clean.ts")

      const allowCommit = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "shell",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: { command: "git commit -m 'feat: clean'", workdir: repoDir },
        })
        .pipe(Effect.exit)
      expect(Exit.isSuccess(allowCommit)).toBe(true)

      // 2. Staged secret blocks git commit BEFORE running without leaking raw secret value.
      const stagedSecret = fakeGithub()
      fs.writeFileSync(path.join(repoDir, "secret.ts"), `export const tok = "${stagedSecret}"\n`)
      runGit(repoDir, "add", "secret.ts")

      const blockedCommit = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "shell",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: { command: "git commit --no-verify -m 'feat: leak'", workdir: repoDir },
        })
        .pipe(Effect.flip)
      expect(blockedCommit.message).toContain("secret.ts:1 (github-token)")
      expect(blockedCommit.message).not.toContain(stagedSecret)

      // 3. Disabling workflows.secretScan via Config lets commit check bypass cleanly.
      yield* config.setEntries([
        new Document({
          type: "document",
          info: Object.assign(new Info({}), {
            workflows: { profile: "full", secretScan: false, simplifyIgnore: true },
          }),
        }),
      ])
      const toggledOff = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "shell",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: { command: "git commit -m 'allowed when off'", workdir: repoDir },
        })
        .pipe(Effect.exit)
      expect(Exit.isSuccess(toggledOff)).toBe(true)

      // 4. Simplify guard blocks edit/write/patch only while active for the session.
      const inactiveEdit = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "edit",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: { path: path.join(repoDir, "protected/locked.ts"), oldString: "1", newString: "2" },
        })
        .pipe(Effect.exit)
      expect(Exit.isSuccess(inactiveEdit)).toBe(true)

      WorkflowHooksPlugin.setSimplifyGuardActive(sessionID, true)
      const blockedEdit = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "edit",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: { path: path.join(repoDir, "protected/locked.ts"), oldString: "1", newString: "2" },
        })
        .pipe(Effect.flip)
      expect(blockedEdit.message).toContain(".simplifyignore")

      const blockedPatch = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "patch",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: {
            patchText: [
              "*** Begin Patch",
              `*** Update File: ${path.join(repoDir, "protected/locked.ts")}`,
              "@@",
              "-export const locked = 1",
              "+export const locked = 2",
              "*** End Patch",
            ].join("\n"),
          },
        })
        .pipe(Effect.flip)
      expect(blockedPatch.message).toContain(".simplifyignore")

      const allowedNegatedWrite = yield* hooks
        .trigger("tool", "execute.before", {
          tool: "write",
          codemode: false,
          sessionID,
          agent: toolContext.agent,
          messageID: toolContext.messageID,
          id: toolContext.id,
          input: { path: path.join(repoDir, "protected/editable.ts"), content: "export const ok = 1\n" },
        })
        .pipe(Effect.exit)
      expect(Exit.isSuccess(allowedNegatedWrite)).toBe(true)

      // 5. Built-in workflow_gate tool runs secret and semgrep evaluations without leaking secrets.
      const gateTool = (yield* tools.list()).find((item) => item.id === WorkflowHooksPlugin.GATE_TOOL_NAME)
      expect(gateTool).toBeDefined()
      if (!gateTool) return

      const secretGate = yield* execute(
        gateTool,
        { mode: "secrets", workdir: repoDir },
        toolContext,
      ).pipe(Effect.provide(Layer.empty))
      expect(secretGate.output).toMatchObject({ status: "fail", exitCode: 1, blocking: 1 })
      expect(JSON.stringify(secretGate)).not.toContain(stagedSecret)

      const semgrepGate = yield* execute(
        gateTool,
        { mode: "semgrep", reportPath: semgrepReportPath },
        toolContext,
      )
      expect(semgrepGate.output).toMatchObject({ status: "fail", exitCode: 1, total: 1, blocking: 1 })

      const axeReportPath = path.join(repoDir, "axe.json")
      fs.writeFileSync(
        axeReportPath,
        JSON.stringify([{ url: "http://127.0.0.1:4173", violations: [{ impact: "moderate" }] }]),
      )
      const axeGate = yield* execute(
        gateTool,
        { mode: "axe", reportPath: axeReportPath },
        toolContext,
      )
      expect(axeGate.output).toMatchObject({ status: "pass", exitCode: 0, total: 1, blocking: 0 })

      const traversalGate = yield* execute(
        gateTool,
        { mode: "semgrep", reportPath: "../../etc/passwd" },
        toolContext,
      )
      expect(traversalGate.output).toMatchObject({ status: "invalid", exitCode: 2 })
    }),
  )
})
