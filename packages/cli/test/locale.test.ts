import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { CLI_VI } from "../src/i18n"
import { readConfigLocale } from "../src/i18n/init"

describe("CLI locale wiring", () => {
  test("renders Vietnamese help output with --locale vi", async () => {
    const result = await runCli(["--locale", "vi", "--help"])
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("--locale")
    expect(result.stdout).toContain(CLI_VI["cli.description"])
    expect(result.stdout).toContain(CLI_VI["cli.cmd.models.description"])
    expect(result.stdout).toContain(CLI_VI["cli.flag.locale.description"])
  })

  test("renders Vietnamese help output with CODEVISTA_LOCALE=vi", async () => {
    const result = await runCli(["--help"], { CODEVISTA_LOCALE: "vi" })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(CLI_VI["cli.description"])
    expect(result.stdout).toContain(CLI_VI["cli.cmd.upgrade.description"])
  })

  test("renders Vietnamese help output from LANG=vi_VN.UTF-8", async () => {
    const result = await runCli(["--help"], { LANG: "vi_VN.UTF-8" })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(CLI_VI["cli.description"])
  })

  test("renders Vietnamese help output from codevista.json#locale", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codevista-locale-config-"))
    try {
      const configPath = path.join(dir, "codevista.json")
      await fs.writeFile(configPath, JSON.stringify({ locale: "vi" }))
      expect(readConfigLocale(dir, {})).toBe("vi")
      const result = await runCli(["--help"], { CODEVISTA_CONFIG: configPath })
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(CLI_VI["cli.description"])
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  test("renders Vietnamese upgrade notice with CODEVISTA_LOCALE=vi", async () => {
    const result = await runCli(["upgrade"], { CODEVISTA_LOCALE: "vi" })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(CLI_VI["cli.cmd.upgrade.offlineNotice"])
    expect(result.stdout).toContain(CLI_VI["cli.cmd.upgrade.offlineDocsHint"])
  })
})

async function runCli(args: string[], env: Record<string, string | undefined> = {}) {
  const child = Bun.spawn([process.execPath, "run", path.join(import.meta.dir, "../src/index.ts"), ...args], {
    cwd: path.join(import.meta.dir, ".."),
    env: {
      ...process.env,
      CODEVISTA_LOCALE: undefined,
      LC_ALL: undefined,
      LC_MESSAGES: undefined,
      LANG: "en_US.UTF-8",
      ...env,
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
