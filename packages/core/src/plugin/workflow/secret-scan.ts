export * as SecretScan from "./secret-scan.js"

import fs from "node:fs"
import path from "node:path"
import { parseSimplifyIgnore, matchesCompiledRule } from "./simplify-ignore.js"

export interface AddedLine {
  readonly line: number
  readonly text: string
}

export interface SecretFinding {
  readonly file: string
  readonly line: number
  readonly rule: string
  readonly snippet: string
}

export interface SecretScanResult {
  readonly ok: boolean
  readonly findings: readonly SecretFinding[]
  readonly scannedFiles: readonly string[]
  readonly error?: string
}

interface ShellToken {
  readonly value: string
  readonly quoted: boolean
}

const WRAPPER_COMMANDS = new Set([
  "env",
  "command",
  "exec",
  "nohup",
  "nice",
  "time",
  "sudo",
  "doas",
  "ionice",
  "chrt",
  "setsid",
  "stdbuf",
])

const SHELL_EXECUTABLES = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh", "fish", "mksh", "pwsh", "powershell", "cmd"])

const GIT_VALUE_FLAGS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
  "--exec-path",
  "--list-cmds",
])

const ALLOW_LINE_MARKERS = ["# codevista-secret-allow", "// codevista-secret-allow", "/* codevista-secret-allow"] as const

const ALLOWED_ENV_BASENAMES = new Set([".env.example", ".env.sample", ".env.template"])

const FORBIDDEN_EXACT_BASENAMES = new Set(["id_rsa", "id_ed25519", "id_ecdsa", "id_dsa"])

const FORBIDDEN_EXTENSIONS = [".pem", ".key", ".p12", ".pfx"] as const

const PEM_PRIVATE_KEY_RE = /-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----/

const PROVIDER_SECRET_PATTERNS: readonly { readonly rule: string; readonly regex: RegExp }[] = [
  { rule: "aws-access-key", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { rule: "github-token", regex: /\b(?:gh[pous]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,})\b/g },
  { rule: "gitlab-token", regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { rule: "slack-token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { rule: "stripe-live-key", regex: /\bsk_live_[A-Za-z0-9]{16,}\b/g },
  { rule: "provider-sk-key", regex: /\bsk-(?:proj-|svcacct-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/g },
  { rule: "google-api-key", regex: /\bAIza[0-9A-Za-z_-]{35,}\b/g },
]

const BEARER_RE = /\bBearer\s+([A-Za-z0-9._~+/=-]{20,})\b/gi

const CONNECTION_STRING_RE =
  /\b(postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|rediss):\/\/([^:\s/]+):([^\s"'`]{8,})@(?=[A-Za-z0-9.\[\]-]+(?::\d+)?(?:[/?"'`\s]|$))/gi

const HIGH_ENTROPY_ASSIGNMENT_RE =
  /(?:api_?key|secret|password|passwd|token|private_?key|access_?key|client_?secret|auth_?token)\b[^=\n:]{0,24}[=:]\s*(['"`])((?:\\.|[^\\])*?)\1/gi

const ENV_ASSIGNMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*=/

const SHANNON_THRESHOLD = 3.8
const MIN_HIGH_ENTROPY_LEN = 20

export function isGitCommitCommand(command: string): boolean {
  return extractGitCommitDirectories(command).matched
}

export function extractGitCommitDirectories(command: string): {
  readonly matched: boolean
  readonly directories: readonly string[]
} {
  const dirs = new Set<string>()
  const matched = inspectShellString(command, dirs, 0)
  return { matched, directories: [...dirs] }
}

function inspectShellString(source: string, dirs: Set<string>, depth: number): boolean {
  if (depth > 8 || !source.trim()) return false
  const { segments, nested } = parseShellStatements(source)
  let found = false
  for (const snippet of nested) {
    if (inspectShellString(snippet, dirs, depth + 1)) found = true
  }
  for (const tokens of segments) {
    if (inspectSegment(tokens, dirs, depth + 1)) found = true
  }
  return found
}

function parseShellStatements(source: string): {
  readonly segments: readonly (readonly ShellToken[])[]
  readonly nested: readonly string[]
} {
  const segments: ShellToken[][] = []
  const nested: string[] = []
  let currentSegment: ShellToken[] = []
  let currentToken = ""
  let hasToken = false
  let hasUnquoted = false
  let quote: "'" | '"' | undefined

  const pushToken = () => {
    if (!hasToken) return
    currentSegment.push({ value: currentToken, quoted: !hasUnquoted })
    currentToken = ""
    hasToken = false
    hasUnquoted = false
  }

  const pushSegment = () => {
    pushToken()
    if (currentSegment.length === 0) return
    segments.push(currentSegment)
    currentSegment = []
  }

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quote === "'") {
      if (ch === "'") {
        quote = undefined
        continue
      }
      currentToken += ch
      hasToken = true
      continue
    }

    if (ch === "$" && source[i + 1] === "(") {
      const extracted = extractSubshell(source, i + 2)
      nested.push(extracted.body)
      currentToken += " "
      hasToken = true
      i = extracted.endIndex
      continue
    }

    if (ch === "`") {
      const extracted = extractBacktick(source, i + 1)
      nested.push(extracted.body)
      currentToken += " "
      hasToken = true
      i = extracted.endIndex
      continue
    }

    if (quote === '"') {
      if (ch === '"') {
        quote = undefined
        continue
      }
      if (ch === "\\" && i + 1 < source.length) {
        const next = source[i + 1]
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          currentToken += next
          hasToken = true
          i++
          continue
        }
      }
      currentToken += ch
      hasToken = true
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      hasToken = true
      continue
    }

    if (ch === "\\" && i + 1 < source.length) {
      currentToken += source[i + 1]
      hasToken = true
      hasUnquoted = true
      i++
      continue
    }

    if (ch === "\n" || ch === "\r" || ch === ";" || ch === "(" || ch === ")") {
      pushSegment()
      continue
    }

    if ((ch === "&" || ch === "|") && source[i + 1] === ch) {
      pushSegment()
      i++
      continue
    }

    if (ch === "&" || ch === "|") {
      pushSegment()
      continue
    }

    if (ch === " " || ch === "\t") {
      pushToken()
      continue
    }

    currentToken += ch
    hasToken = true
    hasUnquoted = true
  }

  pushSegment()
  return { segments, nested }
}

function extractSubshell(source: string, start: number): { readonly body: string; readonly endIndex: number } {
  let depth = 1
  let quote: "'" | '"' | undefined
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (quote === "'") {
      if (ch === "'") quote = undefined
      continue
    }
    if (quote === '"') {
      if (ch === "\\") {
        i++
        continue
      }
      if (ch === '"') quote = undefined
      continue
    }
    if (ch === "\\") {
      i++
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (ch === "(") {
      depth++
      continue
    }
    if (ch === ")") {
      depth--
      if (depth === 0) return { body: source.slice(start, i), endIndex: i }
    }
  }
  return { body: source.slice(start), endIndex: source.length - 1 }
}

function extractBacktick(source: string, start: number): { readonly body: string; readonly endIndex: number } {
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (ch === "\\") {
      i++
      continue
    }
    if (ch === "`") return { body: source.slice(start, i), endIndex: i }
  }
  return { body: source.slice(start), endIndex: source.length - 1 }
}

function normalizeExecutableName(token: string): string {
  const posixBase = path.posix.basename(token)
  const base = path.win32.basename(posixBase).toLowerCase()
  return base.replace(/\.(?:exe|cmd|bat)$/, "")
}

function inspectSegment(tokens: readonly ShellToken[], dirs: Set<string>, depth: number): boolean {
  let index = 0
  while (index < tokens.length && ENV_ASSIGNMENT_RE.test(tokens[index].value)) {
    index++
  }

  while (index < tokens.length) {
    const execName = normalizeExecutableName(tokens[index].value)
    if (execName === "env") {
      index++
      while (index < tokens.length) {
        const arg = tokens[index].value
        if (arg === "-u" || arg === "-C" || arg === "--chdir" || arg === "--unset") {
          index += 2
          continue
        }
        if ((arg === "-S" || arg === "--split-string") && index + 1 < tokens.length) {
          const splitCmd = tokens[index + 1].value
          index += 2
          if (inspectShellString(splitCmd, dirs, depth + 1)) return true
          continue
        }
        if (arg.startsWith("-") || ENV_ASSIGNMENT_RE.test(arg)) {
          index++
          continue
        }
        break
      }
      continue
    }

    if (execName === "timeout") {
      index++
      while (index < tokens.length && tokens[index].value.startsWith("-")) {
        const arg = tokens[index].value
        if ((arg === "-s" || arg === "-k" || arg === "--signal" || arg === "--kill-after") && !arg.includes("=")) {
          index += 2
          continue
        }
        index++
      }
      if (index < tokens.length) index++
      continue
    }

    if (WRAPPER_COMMANDS.has(execName)) {
      index++
      while (index < tokens.length && tokens[index].value.startsWith("-")) {
        index++
      }
      continue
    }

    break
  }

  if (index >= tokens.length) return false
  const cmdName = normalizeExecutableName(tokens[index].value)

  if (cmdName === "eval") {
    const joined = tokens
      .slice(index + 1)
      .map((token) => token.value)
      .join(" ")
    return inspectShellString(joined, dirs, depth + 1)
  }

  if (SHELL_EXECUTABLES.has(cmdName)) {
    for (let i = index + 1; i < tokens.length; i++) {
      const arg = tokens[i].value
      if ((arg === "-c" || arg === "-lc" || arg === "/c" || arg === "-Command") && i + 1 < tokens.length) {
        return inspectShellString(tokens[i + 1].value, dirs, depth + 1)
      }
    }
    return false
  }

  if (cmdName !== "git") return false

  let subcommand: string | undefined
  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i].value
    if (token === "--") {
      subcommand = tokens[i + 1]?.value
      break
    }
    if (token.startsWith("-C") && token.length > 2) {
      dirs.add(token.slice(2))
      continue
    }
    if (token === "-C" && i + 1 < tokens.length) {
      dirs.add(tokens[i + 1].value)
      i++
      continue
    }
    if (token.startsWith("-c") && token.length > 2) {
      continue
    }
    if (GIT_VALUE_FLAGS.has(token)) {
      i++
      continue
    }
    if (token.startsWith("-")) continue
    subcommand = token
    break
  }

  return subcommand === "commit"
}

export function redactSecret(secret: string): string {
  if (secret.length <= 8) return "********"
  const prefixLength = Math.min(4, Math.floor(secret.length / 4))
  return `${secret.slice(0, prefixLength)}****...****`
}

function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase().trim()
  if (!lower) return true
  if (
    lower.includes("changeme") ||
    lower.includes("example") ||
    lower.includes("placeholder") ||
    lower.includes("dummy") ||
    lower.includes("xxxx") ||
    lower.includes("process.env")
  ) {
    return true
  }
  if (lower.startsWith("test_") || lower.startsWith("your_")) return true
  if (lower.startsWith("<") && lower.endsWith(">")) return true
  if (lower.includes("${")) return true
  if (new Set(lower).size <= 3) return true
  return false
}

export function shannonEntropy(input: string): number {
  if (!input) return 0
  const counts = new Map<string, number>()
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let entropy = 0
  for (const count of counts.values()) {
    const probability = count / input.length
    entropy -= probability * Math.log2(probability)
  }
  return entropy
}

function isForbiddenFilename(filename: string): boolean {
  const normalized = filename.replaceAll("\\", "/")
  const base = path.posix.basename(normalized).toLowerCase()
  if (!base || base.endsWith(".pub")) return false
  if (base === ".env") return true
  if (base.startsWith(".env.") && !ALLOWED_ENV_BASENAMES.has(base)) return true
  if (FORBIDDEN_EXACT_BASENAMES.has(base)) return true
  return FORBIDDEN_EXTENSIONS.some((ext) => base.endsWith(ext))
}

function hasInlineAllowMarker(text: string): boolean {
  return ALLOW_LINE_MARKERS.some((marker) => text.includes(marker))
}

export function scanTextForSecrets(filename: string, addedLines: readonly AddedLine[]): SecretFinding[] {
  const findings: SecretFinding[] = []

  if (isForbiddenFilename(filename)) {
    findings.push({
      file: filename,
      line: addedLines[0]?.line ?? 1,
      rule: "forbidden-secret-file",
      snippet: `forbidden file staged (${path.posix.basename(filename.replaceAll("\\", "/"))})`,
    })
  }

  for (const entry of addedLines) {
    if (hasInlineAllowMarker(entry.text)) continue

    const matchedValues = new Set<string>()

    if (PEM_PRIVATE_KEY_RE.test(entry.text)) {
      findings.push({
        file: filename,
        line: entry.line,
        rule: "pem-private-key",
        snippet: "-----BEGIN PRIVATE KEY----- (redacted)",
      })
      continue
    }

    for (const pattern of PROVIDER_SECRET_PATTERNS) {
      pattern.regex.lastIndex = 0
      let match = pattern.regex.exec(entry.text)
      while (match) {
        const value = match[0]
        if (!isPlaceholder(value)) {
          matchedValues.add(value)
          findings.push({
            file: filename,
            line: entry.line,
            rule: pattern.rule,
            snippet: redactSecret(value),
          })
        }
        match = pattern.regex.exec(entry.text)
      }
    }

    BEARER_RE.lastIndex = 0
    let bearer = BEARER_RE.exec(entry.text)
    while (bearer) {
      const token = bearer[1]
      if (token && !isPlaceholder(token) && !matchedValues.has(token)) {
        matchedValues.add(token)
        findings.push({
          file: filename,
          line: entry.line,
          rule: "bearer-token",
          snippet: `Bearer ${redactSecret(token)}`,
        })
      }
      bearer = BEARER_RE.exec(entry.text)
    }

    CONNECTION_STRING_RE.lastIndex = 0
    let conn = CONNECTION_STRING_RE.exec(entry.text)
    while (conn) {
      const scheme = conn[1]
      const user = conn[2]
      const password = conn[3]
      if (password && !isPlaceholder(password)) {
        matchedValues.add(password)
        findings.push({
          file: filename,
          line: entry.line,
          rule: "connection-string-password",
          snippet: `${scheme}://${user}:${redactSecret(password)}@...`,
        })
      }
      conn = CONNECTION_STRING_RE.exec(entry.text)
    }

    HIGH_ENTROPY_ASSIGNMENT_RE.lastIndex = 0
    let assign = HIGH_ENTROPY_ASSIGNMENT_RE.exec(entry.text)
    while (assign) {
      const literal = assign[2]
      if (
        literal &&
        literal.length >= MIN_HIGH_ENTROPY_LEN &&
        !matchedValues.has(literal) &&
        !isPlaceholder(literal) &&
        shannonEntropy(literal) >= SHANNON_THRESHOLD
      ) {
        findings.push({
          file: filename,
          line: entry.line,
          rule: "high-entropy-secret",
          snippet: redactSecret(literal),
        })
      }
      assign = HIGH_ENTROPY_ASSIGNMENT_RE.exec(entry.text)
    }
  }

  return findings
}

function unquoteGitPath(rawPath: string): string {
  const trimmed = rawPath.endsWith("\t") ? rawPath.slice(0, -1) : rawPath
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replaceAll('\\"', '"')
      .replaceAll("\\\\", "\\")
      .replaceAll("\\t", "\t")
      .replaceAll("\\n", "\n")
  }
  return trimmed
}

function parseUnifiedStagedDiff(diffText: string): ReadonlyMap<string, AddedLine[]> {
  const byFile = new Map<string, AddedLine[]>()
  let currentFile = ""
  let inHeader = false
  let nextLine = 1

  for (const rawLine of diffText.split(/\r?\n/)) {
    if (rawLine.startsWith("diff ")) {
      inHeader = true
      continue
    }
    if (rawLine.startsWith("@@")) {
      inHeader = false
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(rawLine)
      if (hunk) nextLine = Number(hunk[1])
      continue
    }
    if (inHeader) {
      if (rawLine.startsWith("+++ ")) {
        const candidate = unquoteGitPath(rawLine.slice(4))
        currentFile = candidate === "/dev/null" ? "" : candidate.replace(/^[ab]\//, "")
      }
      continue
    }
    if (!currentFile) continue
    if (rawLine.startsWith("+")) {
      const list = byFile.get(currentFile) ?? []
      list.push({ line: nextLine++, text: rawLine.slice(1) })
      byFile.set(currentFile, list)
      continue
    }
    if (rawLine.startsWith(" ")) {
      nextLine++
    }
  }

  return byFile
}

function loadSecretScanAllowlist(cwd: string): readonly ReturnType<typeof parseSimplifyIgnore>[number][] {
  const ignorePath = path.join(cwd, ".codevista", "secret-scan-ignore")
  if (!fs.existsSync(ignorePath)) return []
  return parseSimplifyIgnore(fs.readFileSync(ignorePath, "utf8"))
}

function isFileAllowlisted(relativeFile: string, rules: readonly ReturnType<typeof parseSimplifyIgnore>[number][]): boolean {
  if (rules.length === 0) return false
  const normalized = relativeFile.replaceAll("\\", "/")
  let allowed = false
  for (const rule of rules) {
    if (matchesCompiledRule(normalized, rule)) allowed = !rule.negated
  }
  return allowed
}

export async function scanStagedGitDiff(cwd: string): Promise<SecretScanResult> {
  if (!fs.existsSync(cwd)) {
    return {
      ok: false,
      findings: [],
      scannedFiles: [],
      error: `Repository directory does not exist: ${cwd}`,
    }
  }
  const namesRun = Bun.spawnSync(["git", "diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (namesRun.exitCode !== 0) {
    return {
      ok: false,
      findings: [],
      scannedFiles: [],
      error: namesRun.stderr.toString().trim() || "Failed to list staged git files",
    }
  }

  const diffRun = Bun.spawnSync(["git", "diff", "--cached", "--unified=0", "--no-color", "--diff-filter=ACMR"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (diffRun.exitCode !== 0) {
    return {
      ok: false,
      findings: [],
      scannedFiles: [],
      error: diffRun.stderr.toString().trim() || "Failed to read staged git diff",
    }
  }

  const stagedFiles = namesRun.stdout
    .toString()
    .split("\0")
    .filter((entry) => entry.length > 0)

  const allowlist = loadSecretScanAllowlist(cwd)
  const scannedFiles = stagedFiles.filter((file) => !isFileAllowlisted(file, allowlist))
  const addedByFile = parseUnifiedStagedDiff(diffRun.stdout.toString())

  const findings: SecretFinding[] = []
  for (const file of scannedFiles) {
    const added = addedByFile.get(file) ?? []
    findings.push(...scanTextForSecrets(file, added))
  }

  return {
    ok: findings.length === 0,
    findings,
    scannedFiles,
  }
}

export function formatSecretFindings(findings: readonly SecretFinding[]): string {
  const lines = findings.map((finding) => `- ${finding.file}:${finding.line} (${finding.rule}) [${finding.snippet}]`)
  return [
    `Git commit blocked by CodeVista staged secret scan (${findings.length} finding${findings.length === 1 ? "" : "s"}):`,
    ...lines,
    "Unstage the credential, move secrets into environment variables, or add '// codevista-secret-allow' on a verified non-secret line.",
  ].join("\n")
}
