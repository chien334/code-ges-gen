import { Glob } from "bun"
import path from "path"

const root = path.resolve(import.meta.dir, "..")

const requiredDirs = [
  "packages/app/src/runtime/i18n",
  "packages/ui/src/i18n",
  ...Array.from(new Glob("packages/gui-plugins/src/*/i18n").scanSync({ cwd: root, onlyFiles: false })).sort(),
]

const optionalDirs = ["packages/cli/src/i18n", "packages/tui/src/i18n"]

function extractDict(mod: Record<string, unknown>, filePath: string): Record<string, string> {
  const candidate = mod.dict ?? mod.default ?? mod.CLI_EN ?? mod.CLI_VI ?? mod.TUI_EN ?? mod.TUI_VI
  if (!candidate || typeof candidate !== "object") {
    throw new Error(`Expected 'dict' or default object export in ${filePath}`)
  }
  return candidate as Record<string, string>
}

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{\{([^{}]+)\}\}/g)].map((match) => match[1].trim()).sort()
}

function samePlaceholders(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  return a.every((item, index) => item === b[index])
}

async function collectTargetDirs(): Promise<string[]> {
  const existingOptional = await Promise.all(
    optionalDirs.map(async (dir) => {
      const hasEn = await Bun.file(path.join(root, dir, "en.ts")).exists()
      return hasEn ? dir : undefined
    }),
  )
  return [...requiredDirs, ...existingOptional.filter((dir): dir is string => dir !== undefined)]
}

async function checkDirectory(dir: string): Promise<{ keys: number; errors: string[] }> {
  const errors: string[] = []
  const enPath = path.join(root, dir, "en.ts")
  const viPath = path.join(root, dir, "vi.ts")

  if (!(await Bun.file(enPath).exists())) {
    return { keys: 0, errors: [`[${dir}] missing en.ts`] }
  }

  const enDict = extractDict((await import(enPath)) as Record<string, unknown>, enPath)
  const enKeys = Object.keys(enDict)

  for (const key of enKeys) {
    const value = enDict[key]
    if (/opencode/i.test(value)) {
      errors.push(`[${dir}/en.ts] branding leak in "${key}": ${JSON.stringify(value)}`)
    }
  }

  if (!(await Bun.file(viPath).exists())) {
    errors.push(`[${dir}] missing vi.ts`)
    return { keys: enKeys.length, errors }
  }

  const viDict = extractDict((await import(viPath)) as Record<string, unknown>, viPath)
  const viKeys = Object.keys(viDict)
  const enSet = new Set(enKeys)
  const viSet = new Set(viKeys)

  const missing = enKeys.filter((key) => !viSet.has(key))
  const extra = viKeys.filter((key) => !enSet.has(key))

  for (const key of missing) {
    errors.push(`[${dir}/vi.ts] missing key "${key}"`)
  }
  for (const key of extra) {
    errors.push(`[${dir}/vi.ts] extra orphan key "${key}"`)
  }

  for (const key of enKeys) {
    if (!viSet.has(key)) continue
    const enValue = enDict[key]
    const viValue = viDict[key]
    const enPlaceholders = extractPlaceholders(enValue)
    const viPlaceholders = extractPlaceholders(viValue)
    if (!samePlaceholders(enPlaceholders, viPlaceholders)) {
      errors.push(
        `[${dir}/vi.ts] placeholder mismatch in "${key}": expected [${enPlaceholders.join(", ")}], got [${viPlaceholders.join(", ")}]`,
      )
    }
  }

  for (const key of viKeys) {
    const value = viDict[key]
    if (/opencode/i.test(value)) {
      errors.push(`[${dir}/vi.ts] branding leak in "${key}": ${JSON.stringify(value)}`)
    }
  }

  return { keys: enKeys.length, errors }
}

const dirs = await collectTargetDirs()
const results = await Promise.all(dirs.map(checkDirectory))
const totalKeys = results.reduce((sum, result) => sum + result.keys, 0)
const allErrors = results.flatMap((result) => result.errors)

if (allErrors.length > 0) {
  console.error(`i18n check failed with ${allErrors.length} issue(s) across ${dirs.length} directories:\n`)
  for (const error of allErrors) {
    console.error(`  - ${error}`)
  }
  process.exit(1)
}

console.log(`i18n check passed: ${dirs.length} directories, ${totalKeys} keys verified (en/vi parity, placeholders, branding).`)
