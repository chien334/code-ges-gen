import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import process from "node:process"
import { parse } from "jsonc-parser"
import { parseLocaleArg, resolveCliLocale, setCliLocale, type SupportedLocale } from "./index"

function candidateConfigFiles(cwd: string, env: Record<string, string | undefined>): string[] {
  const candidates: string[] = []
  if (env.CODEVISTA_CONFIG) {
    candidates.push(env.CODEVISTA_CONFIG)
  }

  candidates.push(
    path.join(cwd, "codevista.jsonc"),
    path.join(cwd, "codevista.json"),
    path.join(cwd, ".codevista", "codevista.jsonc"),
    path.join(cwd, ".codevista", "codevista.json"),
  )

  if (env.CODEVISTA_CONFIG_DIR) {
    candidates.push(
      path.join(env.CODEVISTA_CONFIG_DIR, "codevista.jsonc"),
      path.join(env.CODEVISTA_CONFIG_DIR, "codevista.json"),
    )
  }

  const home = env.CODEVISTA_TEST_HOME || os.homedir()
  const configRoot = env.XDG_CONFIG_HOME
    ? path.join(env.XDG_CONFIG_HOME, "codevista")
    : path.join(home, ".config", "codevista")

  candidates.push(path.join(configRoot, "codevista.jsonc"), path.join(configRoot, "codevista.json"))
  return candidates
}

export function readConfigLocale(
  cwd: string = process.cwd(),
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  for (const file of candidateConfigFiles(cwd, env)) {
    if (!fs.existsSync(file)) continue
    try {
      const content = fs.readFileSync(file, "utf8")
      const parsed: unknown = parse(content)
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue
      const locale = (parsed as Record<string, unknown>).locale
      if (typeof locale === "string" && locale.trim().length > 0) return locale
    } catch {
      continue
    }
  }
  return undefined
}

export function initCliLocale(options?: {
  argv?: readonly string[]
  env?: Record<string, string | undefined>
  cwd?: string
}): SupportedLocale {
  const argv = options?.argv ?? process.argv
  const env = options?.env ?? process.env
  const cwd = options?.cwd ?? process.cwd()
  const locale = resolveCliLocale({
    flag: parseLocaleArg(argv),
    env,
    configLocale: readConfigLocale(cwd, env),
  })
  setCliLocale(locale)
  return locale
}

// Initialize immediately on module import so top-level CLI command specs evaluate in the active locale.
initCliLocale()
