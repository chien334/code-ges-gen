import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { CLI_VI } from "../src/i18n"

interface CliRunResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

async function runCli(
  args: readonly string[],
  options?: {
    readonly cwd?: string
    readonly env?: Record<string, string | undefined>
  },
): Promise<CliRunResult> {
  const child = Bun.spawn([process.execPath, "run", path.join(import.meta.dir, "../src/index.ts"), ...args], {
    cwd: options?.cwd ?? path.join(import.meta.dir, ".."),
    env: {
      ...process.env,
      CODEVISTA_LOCALE: undefined,
      LC_ALL: undefined,
      LC_MESSAGES: undefined,
      LANG: "en_US.UTF-8",
      ...options?.env,
    },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codevista-workflow-cli-"))
  try {
    return await fn(dir)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

function runGit(cwd: string, args: readonly string[]): void {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`)
  }
}

describe("codevista skills & workflow CLI commands", () => {
  test("skills list --json outputs all 26 skills with full profile by default", async () => {
    const result = await runCli(["skills", "list", "--json"])
    expect(result.exitCode).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      profile: string
      total: number
      activeCount: number
      autoCount: number
      manualCount: number
      skills: Array<{ id: string; active: boolean; autoinvoke: boolean; mode: string; fileCount: number }>
    }
    expect(parsed.profile).toBe("full")
    expect(parsed.total).toBe(26)
    expect(parsed.activeCount).toBe(26)
    expect(parsed.autoCount).toBe(26)
    expect(parsed.manualCount).toBe(0)
    expect(parsed.skills).toHaveLength(26)
    expect(parsed.skills.every((item) => item.active && item.autoinvoke && item.mode === "auto")).toBe(true)
  })

  test("skills list --profile compact --json outputs 10 auto and 16 manual skills", async () => {
    const result = await runCli(["skills", "list", "--profile", "compact", "--json"])
    expect(result.exitCode).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      profile: string
      total: number
      activeCount: number
      autoCount: number
      manualCount: number
      skills: Array<{ id: string; active: boolean; autoinvoke: boolean; mode: string }>
    }
    expect(parsed.profile).toBe("compact")
    expect(parsed.total).toBe(26)
    expect(parsed.activeCount).toBe(26)
    expect(parsed.autoCount).toBe(10)
    expect(parsed.manualCount).toBe(16)
    expect(parsed.skills.filter((item) => item.mode === "auto")).toHaveLength(10)
    expect(parsed.skills.filter((item) => item.mode === "manual")).toHaveLength(16)
  })

  test("skills list --profile off --json reports 0 active skills", async () => {
    const result = await runCli(["skills", "list", "--profile", "off", "--json"])
    expect(result.exitCode).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      profile: string
      total: number
      activeCount: number
      autoCount: number
      manualCount: number
      skills: Array<{ active: boolean; autoinvoke: boolean; mode: string }>
    }
    expect(parsed.profile).toBe("off")
    expect(parsed.total).toBe(26)
    expect(parsed.activeCount).toBe(0)
    expect(parsed.autoCount).toBe(0)
    expect(parsed.manualCount).toBe(0)
    expect(parsed.skills.every((item) => !item.active && !item.autoinvoke && item.mode === "off")).toBe(true)
  })

  test("workflow presets --json outputs 4 pipelines, 10 commands, 5 agents, and 4 cron presets", async () => {
    const result = await runCli(["workflow", "presets", "--json"])
    expect(result.exitCode).toBe(0)
    const parsed = JSON.parse(result.stdout) as {
      pipelines: Array<{ id: string; readOnly: boolean; approvalMode: string }>
      commands: Array<{ name: string; description: string }>
      agents: Array<{ id: string; description: string }>
      cronPresets: Array<{ id: string; readOnly: boolean; enabledByDefault: boolean }>
      configSnippet: { workflows: { profile: string; approvalMode: string } }
    }
    expect(parsed.pipelines).toHaveLength(4)
    expect(parsed.pipelines.map((item) => item.id)).toEqual(["feature", "bugfix", "maintain", "migrate"])
    expect(parsed.pipelines.find((item) => item.id === "maintain")?.readOnly).toBe(true)
    expect(parsed.commands).toHaveLength(10)
    expect(parsed.agents).toHaveLength(5)
    expect(parsed.cronPresets).toHaveLength(4)
    expect(parsed.cronPresets.every((item) => item.readOnly && item.enabledByDefault === false)).toBe(true)
    expect(parsed.configSnippet.workflows.profile).toBe("full")
    expect(parsed.configSnippet.workflows.approvalMode).toBe("semi-auto")
  })

  test("renders localized Vietnamese output for --locale vi on skills and workflow commands", async () => {
    const skillsRes = await runCli(["--locale", "vi", "skills", "list", "--profile", "compact"])
    expect(skillsRes.exitCode).toBe(0)
    expect(skillsRes.stdout).toContain("Kỹ năng ngoại tuyến tích hợp (26)")
    expect(skillsRes.stdout).toContain(`[${CLI_VI["cli.skills.mode.auto"]}]`)
    expect(skillsRes.stdout).toContain(`[${CLI_VI["cli.skills.mode.manual"]}]`)

    const workflowRes = await runCli(["--locale", "vi", "workflow", "presets"])
    expect(workflowRes.exitCode).toBe(0)
    expect(workflowRes.stdout).toContain(CLI_VI["cli.workflow.presets.title"])
    expect(workflowRes.stdout).toContain(CLI_VI["cli.workflow.presets.configSnippet"])
    expect(workflowRes.stdout).toContain(CLI_VI["cli.workflow.pipeline.maintain"])
  })
})

describe("codevista gate exit codes", () => {
  test("returns exit code 0 for clean Semgrep and Axe reports", async () => {
    await withTempDir(async (dir) => {
      const semgrepPath = path.join(dir, "semgrep-clean.json")
      const axePath = path.join(dir, "axe-clean.json")
      await fs.writeFile(
        semgrepPath,
        JSON.stringify({
          results: [{ extra: { severity: "WARNING" } }],
          errors: [],
          paths: { scanned: ["src/index.ts"] },
        }),
      )
      await fs.writeFile(
        axePath,
        JSON.stringify([
          {
            url: "http://127.0.0.1:4173",
            violations: [{ id: "color-contrast-low", impact: "moderate" }],
          },
        ]),
      )

      const result = await runCli(["gate", "--dir", dir, "--semgrep", semgrepPath, "--axe", axePath, "--json"])
      expect(result.exitCode).toBe(0)
      const parsed = JSON.parse(result.stdout) as { status: string; exitCode: number; checks: Array<{ status: string }> }
      expect(parsed.status).toBe("pass")
      expect(parsed.exitCode).toBe(0)
      expect(parsed.checks).toHaveLength(2)
      expect(parsed.checks.every((check) => check.status === "pass")).toBe(true)
    })
  })

  test("returns exit code 1 when Semgrep or staged secret scan detects blocking findings", async () => {
    await withTempDir(async (dir) => {
      const semgrepPath = path.join(dir, "semgrep-blocking.json")
      await fs.writeFile(
        semgrepPath,
        JSON.stringify({
          results: [{ extra: { severity: "ERROR" } }],
          errors: [],
          paths: { scanned: ["src/auth.ts"] },
        }),
      )
      const semgrepRes = await runCli(["gate", "--dir", dir, "--semgrep", semgrepPath, "--json"])
      expect(semgrepRes.exitCode).toBe(1)
      expect(JSON.parse(semgrepRes.stdout).status).toBe("fail")

      runGit(dir, ["init"])
      runGit(dir, ["config", "user.email", "test@codevista.local"])
      runGit(dir, ["config", "user.name", "CodeVista Test"])
      const fakeKey = ["sk", "ant", "api03", "realSecretTokenValue9876543210"].join("-")
      await fs.writeFile(path.join(dir, "leak.ts"), `export const secret = "${fakeKey}"\n`)
      runGit(dir, ["add", "leak.ts"])

      const secretsRes = await runCli(["gate", "--dir", dir])
      expect(secretsRes.exitCode).toBe(1)
      expect(secretsRes.stdout).toContain("FAIL")
    })
  })

  test("returns exit code 0 by default on a clean staged git repository", async () => {
    await withTempDir(async (dir) => {
      runGit(dir, ["init"])
      runGit(dir, ["config", "user.email", "test@codevista.local"])
      runGit(dir, ["config", "user.name", "CodeVista Test"])
      await fs.writeFile(path.join(dir, "clean.ts"), "export const answer = 42\n")
      runGit(dir, ["add", "clean.ts"])

      const result = await runCli(["gate", "--dir", dir, "--json"])
      expect(result.exitCode).toBe(0)
      const parsed = JSON.parse(result.stdout) as { status: string; exitCode: number }
      expect(parsed.status).toBe("pass")
      expect(parsed.exitCode).toBe(0)
    })
  })

  test("returns exit code 2 for missing or malformed scanner reports", async () => {
    await withTempDir(async (dir) => {
      const missingPath = path.join(dir, "does-not-exist.json")
      const missingRes = await runCli(["gate", "--dir", dir, "--semgrep", missingPath, "--json"])
      expect(missingRes.exitCode).toBe(2)
      expect(JSON.parse(missingRes.stdout).status).toBe("invalid")

      const invalidAxePath = path.join(dir, "axe-invalid.json")
      await fs.writeFile(invalidAxePath, JSON.stringify({ malformed: true }))
      const invalidRes = await runCli(["gate", "--dir", dir, "--axe", invalidAxePath, "--json"])
      expect(invalidRes.exitCode).toBe(2)
      expect(JSON.parse(invalidRes.stdout).status).toBe("invalid")
    })
  })
})
