export * as SimplifyIgnore from "./simplify-ignore.js"

import fs from "node:fs"
import path from "node:path"

export interface SimplifyRule {
  readonly raw: string
  readonly negated: boolean
  readonly directoryOnly: boolean
  readonly anchored: boolean
  readonly regex: RegExp
}

function escapeRegexChar(ch: string): string {
  return /[\\^$.*+?()[\]{}|]/.test(ch) ? `\\${ch}` : ch
}

function globToRegexSource(glob: string): string {
  let out = ""
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        const after = glob[i + 2]
        if (after === "/") {
          out += "(?:.+/)?"
          i += 2
          continue
        }
        out += ".*"
        i++
        continue
      }
      out += "[^/]*"
      continue
    }
    if (ch === "?") {
      out += "[^/]"
      continue
    }
    out += escapeRegexChar(ch)
  }
  return out
}

export function parseSimplifyIgnore(content: string): readonly SimplifyRule[] {
  const rules: SimplifyRule[] = []
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue

    const negated = line.startsWith("!")
    let pattern = (negated ? line.slice(1) : line).trim().replaceAll("\\", "/")
    if (!pattern) continue

    const directoryOnly = pattern.endsWith("/")
    if (directoryOnly) pattern = pattern.slice(0, -1)
    if (!pattern) continue

    const anchored = pattern.includes("/")
    if (pattern.startsWith("/")) pattern = pattern.slice(1)
    if (!pattern) continue

    const body = globToRegexSource(pattern)
    const prefix = anchored ? "^" : "^(?:.+/)?"
    const suffix = directoryOnly ? "(?:/.*)?$" : "(?:/.*)?$"
    const regex = new RegExp(`${prefix}${body}${suffix}`)

    rules.push({
      raw: rawLine,
      negated,
      directoryOnly,
      anchored,
      regex,
    })
  }
  return rules
}

export function loadSimplifyIgnore(rootDir: string): readonly SimplifyRule[] {
  const filePath = path.join(rootDir, ".simplifyignore")
  if (!fs.existsSync(filePath)) return []
  return parseSimplifyIgnore(fs.readFileSync(filePath, "utf8"))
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

export function matchesCompiledRule(normalizedRelativePath: string, rule: SimplifyRule): boolean {
  return rule.regex.test(normalizedRelativePath)
}

export function isPathSimplifyIgnored(
  rootDir: string,
  targetPath: string,
  patterns?: readonly SimplifyRule[],
): boolean {
  const rules = patterns ?? loadSimplifyIgnore(rootDir)
  if (rules.length === 0) return false

  const realRoot = realpathWithNearestAncestor(rootDir)
  const resolvedTarget = path.isAbsolute(targetPath) ? path.resolve(targetPath) : path.resolve(realRoot, targetPath)
  const realTarget = realpathWithNearestAncestor(resolvedTarget)

  const relative = path.relative(realRoot, realTarget).replaceAll("\\", "/")
  if (!relative || relative === "." || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) {
    return false
  }

  let ignored = false
  for (const rule of rules) {
    if (matchesCompiledRule(relative, rule)) ignored = !rule.negated
  }
  return ignored
}
