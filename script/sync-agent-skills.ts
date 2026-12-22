#!/usr/bin/env bun

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

const REPO_ROOT = path.resolve(import.meta.dir, "..")
const WORKFLOW_DIR = path.join(REPO_ROOT, "packages/core/src/plugin/workflow")
const VENDOR_DIR = path.join(WORKFLOW_DIR, "vendor")

const FORBIDDEN_PATTERNS = [
  ["@", "opencode/"].join(""),
  ["sentry", ".io"].join(""),
  ["@sentry", "/solid"].join(""),
  ["@sentry", "/vite-plugin"].join(""),
  ["@opentunnel", "/client"].join(""),
  ["@number0", "/iroh"].join(""),
  ["opencode.ai", "/update"].join(""),
] as const

const SOURCE_DRIVEN_LOCAL_NOTE = [
  "",
  "## CodeVista Local-Only Note",
  "",
  "Live `webfetch` and `websearch` tools are disabled in CodeVista air-gap / local-only mode. Consult local documentation inside `node_modules/`, cached references in `.codevista/sdd-cache/`, existing repository files/tests, or explicitly allowlisted internal MCP documentation servers instead.",
  "",
].join("\n")

const BROWSER_DEVTOOLS_LOCAL_NOTE = [
  "",
  "## CodeVista Local-Only Note",
  "",
  "Target local loopback servers (`127.0.0.1` / `localhost` / `::1`) or explicitly allowlisted internal hosts configured under `network.allowedHosts` in `codevista.json` (or `CODEVISTA_ALLOWED_HOSTS`). External public internet targets are blocked by CodeVista's local-only egress policy.",
  "",
].join("\n")

const USAGE = [
  "Usage: bun script/sync-agent-skills.ts --source=<path> [--check]",
  "       bun script/sync-agent-skills.ts --check",
  "",
  "Options:",
  "  --source=<path>  Path to local addyosmani/agent-skills checkout",
  "  --check          Verify vendor/ and generated barrels are up to date (exits 1 if out of sync)",
].join("\n")

interface GeneratedFile {
  readonly path: string
  readonly content: string
}

function parseCliArgs(argv: readonly string[]): { readonly source?: string; readonly check: boolean } {
  const check = argv.includes("--check")
  const sourceFlag = argv.find((arg) => arg.startsWith("--source="))
  if (sourceFlag) {
    return { source: path.resolve(sourceFlag.slice("--source=".length)), check }
  }
  const sourceIndex = argv.indexOf("--source")
  if (sourceIndex !== -1 && argv[sourceIndex + 1] && !argv[sourceIndex + 1].startsWith("-")) {
    return { source: path.resolve(argv[sourceIndex + 1]), check }
  }
  return { check }
}

function listFilesRecursive(dir: string): string[] {
  if (!existsSync(dir)) return []
  const entries = readdirSync(dir, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return listFilesRecursive(full)
    if (entry.isFile()) return [full]
    return []
  })
}

function toPosixRelative(baseDir: string, fullPath: string): string {
  return path.relative(baseDir, fullPath).split(path.sep).join("/")
}

function adaptSkillMarkdown(skillId: string, raw: string): string {
  const normalized = raw.endsWith("\n") ? raw : `${raw}\n`
  if (skillId === "source-driven-development" && !normalized.includes("## CodeVista Local-Only Note")) {
    return `${normalized}${SOURCE_DRIVEN_LOCAL_NOTE}`
  }
  if (skillId === "browser-testing-with-devtools" && !normalized.includes("## CodeVista Local-Only Note")) {
    return `${normalized}${BROWSER_DEVTOOLS_LOCAL_NOTE}`
  }
  return normalized
}

function assertNoForbiddenStrings(label: string, content: string): void {
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (content.includes(pattern)) {
      throw new Error(`Forbidden pattern "${pattern}" found in ${label}`)
    }
  }
}

function collectVendorFilesFromSource(sourceDir: string): Map<string, string> {
  const skillsRoot = path.join(sourceDir, "skills")
  const agentsRoot = path.join(sourceDir, "agents")
  const commandsRoot = path.join(sourceDir, "commands")
  if (!existsSync(skillsRoot) || !existsSync(agentsRoot) || !existsSync(commandsRoot)) {
    throw new Error(`Source directory missing skills/, agents/, or commands/: ${sourceDir}`)
  }

  const files = new Map<string, string>()

  const skillDirs = readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted()

  for (const skillId of skillDirs) {
    const skillDir = path.join(skillsRoot, skillId)
    for (const fullPath of listFilesRecursive(skillDir)) {
      const rel = toPosixRelative(skillDir, fullPath)
      const raw = readFileSync(fullPath, "utf8")
      const content = rel === "SKILL.md" ? adaptSkillMarkdown(skillId, raw) : raw
      const vendorRel = `skills/${skillId}/${rel}`
      assertNoForbiddenStrings(vendorRel, content)
      files.set(vendorRel, content)
    }
  }

  for (const fullPath of listFilesRecursive(agentsRoot)) {
    const rel = toPosixRelative(agentsRoot, fullPath)
    if (!rel.endsWith(".md")) continue
    const content = readFileSync(fullPath, "utf8")
    const vendorRel = `agents/${rel}`
    assertNoForbiddenStrings(vendorRel, content)
    files.set(vendorRel, content)
  }

  for (const fullPath of listFilesRecursive(commandsRoot)) {
    const rel = toPosixRelative(commandsRoot, fullPath)
    if (!rel.endsWith(".toml")) continue
    const content = readFileSync(fullPath, "utf8")
    const vendorRel = `commands/${rel}`
    assertNoForbiddenStrings(vendorRel, content)
    files.set(vendorRel, content)
  }

  return files
}

function collectVendorFilesFromDisk(): Map<string, string> {
  const files = new Map<string, string>()
  for (const fullPath of listFilesRecursive(VENDOR_DIR)) {
    const rel = toPosixRelative(VENDOR_DIR, fullPath)
    files.set(rel, readFileSync(fullPath, "utf8"))
  }
  return files
}

function parseMarkdownFrontmatter(raw: string, label: string): {
  readonly name: string
  readonly description: string
  readonly body: string
} {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) {
    throw new Error(`Expected YAML frontmatter in ${label}`)
  }
  const frontmatter = match[1]
  const body = match[2].trim()
  const fields = new Map<string, string>()
  for (const line of frontmatter.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/)
    if (!kv) continue
    const key = kv[1]
    const rawValue = kv[2].trim()
    const unquoted =
      (rawValue.startsWith('"') && rawValue.endsWith('"')) || (rawValue.startsWith("'") && rawValue.endsWith("'"))
        ? rawValue.slice(1, -1)
        : rawValue
    fields.set(key, unquoted)
  }
  const name = fields.get("name")?.trim() ?? ""
  const description = fields.get("description")?.trim() ?? ""
  if (!name || !description) {
    throw new Error(`Missing frontmatter name or description in ${label}`)
  }
  return { name, description, body }
}

function generateSkillsBarrel(vendorFiles: ReadonlyMap<string, string>): string {
  const skillIds = [
    ...new Set(
      Array.from(vendorFiles.keys())
        .filter((rel) => rel.startsWith("skills/") && rel.endsWith("/SKILL.md"))
        .map((rel) => rel.slice("skills/".length, -"/SKILL.md".length)),
    ),
  ].toSorted()

  const imports: string[] = []
  const entries: string[] = []

  skillIds.forEach((skillId, skillIndex) => {
    const skillRel = `skills/${skillId}/SKILL.md`
    const rawSkill = vendorFiles.get(skillRel)
    if (rawSkill === undefined) {
      throw new Error(`Missing ${skillRel}`)
    }
    const parsed = parseMarkdownFrontmatter(rawSkill, skillRel)
    const skillVar = `skill${skillIndex}Raw`
    imports.push(`import ${skillVar} from "./vendor/${skillRel}" with { type: "text" }`)

    const subFileRels = Array.from(vendorFiles.keys())
      .filter((rel) => rel.startsWith(`skills/${skillId}/`) && rel !== skillRel)
      .toSorted()

    const fileEntries: string[] = subFileRels.map((subRel, subIndex) => {
      const localRel = subRel.slice(`skills/${skillId}/`.length)
      if (subRel.endsWith(".md")) {
        const subVar = `skill${skillIndex}File${subIndex}`
        imports.push(`import ${subVar} from "./vendor/${subRel}" with { type: "text" }`)
        return `      ${JSON.stringify(localRel)}: ${subVar},`
      }
      const embedded = vendorFiles.get(subRel) ?? ""
      return `      ${JSON.stringify(localRel)}: ${JSON.stringify(embedded)},`
    })

    const filesProperty =
      fileEntries.length > 0 ? ["    files: {", ...fileEntries, "    },"].join("\n") : undefined

    const entryLines = [
      "  {",
      `    id: ${JSON.stringify(skillId)},`,
      `    name: ${JSON.stringify(parsed.name)},`,
      `    description: ${JSON.stringify(parsed.description)},`,
      `    content: stripFrontmatter(${skillVar}),`,
      ...(filesProperty ? [filesProperty] : []),
      "  },",
    ]
    entries.push(entryLines.join("\n"))
  })

  return [
    '/// <reference path="../../markdown.d.ts" />',
    "// Generated by script/sync-agent-skills.ts — do not edit manually.",
    ...(imports.length > 0 ? ["", ...imports] : []),
    "",
    "export interface BundledSkill {",
    "  readonly id: string",
    "  readonly name: string",
    "  readonly description: string",
    "  readonly content: string",
    "  readonly files?: Readonly<Record<string, string>>",
    "}",
    ...(entries.length > 0
      ? [
          "",
          "function stripFrontmatter(raw: string): string {",
          "  const match = raw.match(/^---\\r?\\n[\\s\\S]*?\\r?\\n---\\r?\\n?([\\s\\S]*)$/)",
          "  return match ? match[1].trim() : raw.trim()",
          "}",
          "",
          "export const WORKFLOW_SKILLS: readonly BundledSkill[] = [",
          ...entries,
          "]",
        ]
      : ["", "export const WORKFLOW_SKILLS: readonly BundledSkill[] = []"]),
    "",
  ].join("\n")
}

function generateAgentsBarrel(vendorFiles: ReadonlyMap<string, string>): string {
  const agentRels = Array.from(vendorFiles.keys())
    .filter((rel) => rel.startsWith("agents/") && rel.endsWith(".md"))
    .toSorted()

  const imports: string[] = []
  const entries: string[] = []

  agentRels.forEach((rel, index) => {
    const raw = vendorFiles.get(rel)
    if (raw === undefined) {
      throw new Error(`Missing ${rel}`)
    }
    const parsed = parseMarkdownFrontmatter(raw, rel)
    const id = path.basename(rel, ".md")
    const agentVar = `agent${index}Raw`
    imports.push(`import ${agentVar} from "./vendor/${rel}" with { type: "text" }`)
    entries.push(
      [
        "  {",
        `    id: ${JSON.stringify(id)},`,
        `    name: ${JSON.stringify(parsed.name)},`,
        `    description: ${JSON.stringify(parsed.description)},`,
        `    system: stripFrontmatter(${agentVar}),`,
        "  },",
      ].join("\n"),
    )
  })

  return [
    '/// <reference path="../../markdown.d.ts" />',
    "// Generated by script/sync-agent-skills.ts — do not edit manually.",
    "",
    ...imports,
    "",
    "export interface BundledAgent {",
    "  readonly id: string",
    "  readonly name: string",
    "  readonly description: string",
    "  readonly system: string",
    "}",
    "",
    "function stripFrontmatter(raw: string): string {",
    "  const match = raw.match(/^---\\r?\\n[\\s\\S]*?\\r?\\n---\\r?\\n?([\\s\\S]*)$/)",
    "  return match ? match[1].trim() : raw.trim()",
    "}",
    "",
    "export const WORKFLOW_AGENTS: readonly BundledAgent[] = [",
    ...entries,
    "]",
    "",
  ].join("\n")
}

function generateCommandsBarrel(vendorFiles: ReadonlyMap<string, string>): string {
  const commandRels = Array.from(vendorFiles.keys())
    .filter((rel) => rel.startsWith("commands/") && rel.endsWith(".toml"))
    .toSorted()

  const entries = commandRels.map((rel) => {
    const raw = vendorFiles.get(rel)
    if (raw === undefined) {
      throw new Error(`Missing ${rel}`)
    }
    const parsed = Bun.TOML.parse(raw) as Record<string, unknown>
    const name = path.basename(rel, ".toml")
    const description = typeof parsed.description === "string" ? parsed.description.trim() : ""
    const prompt = typeof parsed.prompt === "string" ? parsed.prompt.trim() : ""
    if (!description || !prompt) {
      throw new Error(`Missing description or prompt in ${rel}`)
    }
    return [
      "  {",
      `    name: ${JSON.stringify(name)},`,
      `    description: ${JSON.stringify(description)},`,
      `    prompt: ${JSON.stringify(prompt)},`,
      "  },",
    ].join("\n")
  })

  return [
    "// Generated by script/sync-agent-skills.ts — do not edit manually.",
    "",
    "export interface BundledCommand {",
    "  readonly name: string",
    "  readonly description: string",
    "  readonly prompt: string",
    "}",
    "",
    "export const WORKFLOW_COMMANDS: readonly BundledCommand[] = [",
    ...entries,
    "]",
    "",
  ].join("\n")
}

function buildExpectedOutputs(vendorFiles: ReadonlyMap<string, string>): GeneratedFile[] {
  const outputs: GeneratedFile[] = []
  for (const rel of Array.from(vendorFiles.keys()).toSorted()) {
    outputs.push({
      path: path.join(VENDOR_DIR, rel),
      content: vendorFiles.get(rel) ?? "",
    })
  }
  const skillsBarrel = generateSkillsBarrel(vendorFiles)
  const agentsBarrel = generateAgentsBarrel(vendorFiles)
  const commandsBarrel = generateCommandsBarrel(vendorFiles)

  assertNoForbiddenStrings("generated-skills.ts", skillsBarrel)
  assertNoForbiddenStrings("generated-agents.ts", agentsBarrel)
  assertNoForbiddenStrings("generated-commands.ts", commandsBarrel)

  outputs.push(
    { path: path.join(WORKFLOW_DIR, "generated-skills.ts"), content: skillsBarrel },
    { path: path.join(WORKFLOW_DIR, "generated-agents.ts"), content: agentsBarrel },
    { path: path.join(WORKFLOW_DIR, "generated-commands.ts"), content: commandsBarrel },
  )
  return outputs
}

function main(): void {
  const args = parseCliArgs(process.argv.slice(2))
  if (!args.source && !args.check) {
    console.error("Error: --source=<path> is required unless running with --check.\n")
    console.error(USAGE)
    process.exit(1)
  }

  const vendorFiles = args.source ? collectVendorFilesFromSource(args.source) : collectVendorFilesFromDisk()
  const expected = buildExpectedOutputs(vendorFiles)

  if (args.check) {
    const expectedVendorSet = new Set(Array.from(vendorFiles.keys()).map((rel) => path.join(VENDOR_DIR, rel)))
    const existingVendorFiles = listFilesRecursive(VENDOR_DIR)
    const stale = existingVendorFiles.filter((filePath) => !expectedVendorSet.has(filePath))
    const drifted = expected.filter(
      (item) => !existsSync(item.path) || readFileSync(item.path, "utf8") !== item.content,
    )

    if (stale.length > 0 || drifted.length > 0) {
      console.error("Workflow vendor/generated files are out of sync:")
      for (const filePath of stale) console.error(`  stale: ${path.relative(REPO_ROOT, filePath)}`)
      for (const item of drifted) console.error(`  drifted: ${path.relative(REPO_ROOT, item.path)}`)
      process.exit(1)
    }

    console.log(`sync-agent-skills: ${expected.length} files up to date.`)
    return
  }

  if (existsSync(VENDOR_DIR)) {
    rmSync(VENDOR_DIR, { recursive: true, force: true })
  }

  for (const item of expected) {
    mkdirSync(path.dirname(item.path), { recursive: true })
    writeFileSync(item.path, item.content, "utf8")
  }

  const skillCount = Array.from(vendorFiles.keys()).filter((rel) => rel.endsWith("/SKILL.md")).length
  const subfileCount = Array.from(vendorFiles.keys()).filter(
    (rel) => rel.startsWith("skills/") && !rel.endsWith("/SKILL.md"),
  ).length
  const agentCount = Array.from(vendorFiles.keys()).filter((rel) => rel.startsWith("agents/")).length
  const commandCount = Array.from(vendorFiles.keys()).filter((rel) => rel.startsWith("commands/")).length

  console.log(
    `Synced ${skillCount} skills, ${subfileCount} sub-files, ${agentCount} agents, ${commandCount} commands into packages/core/src/plugin/workflow/.`,
  )
}

main()
