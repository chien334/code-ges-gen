import process from "node:process"
import { CLI_EN } from "./en"
import { CLI_VI } from "./vi"

export type SupportedLocale = "en" | "vi"
export const SUPPORTED_LOCALES = ["en", "vi"] as const
export type CliMessageKey = keyof typeof CLI_EN

const DICTIONARIES: Record<SupportedLocale, Record<CliMessageKey, string>> = {
  en: CLI_EN,
  vi: CLI_VI,
}

let currentLocale: SupportedLocale = "en"

export function normalizeLocale(input: string | undefined): SupportedLocale | undefined {
  if (!input) return undefined
  const cleaned = input.trim().toLowerCase()
  if (!cleaned) return undefined
  const base = cleaned.split(".")[0]?.split("@")[0]?.split(/[-_]/)[0]
  if (base === "vi") return "vi"
  if (base === "en") return "en"
  return undefined
}

export function resolveCliLocale(options?: {
  flag?: string
  env?: Record<string, string | undefined>
  configLocale?: string
}): SupportedLocale {
  const env = options?.env ?? process.env
  const candidates = [
    options?.flag,
    env.CODEVISTA_LOCALE,
    options?.configLocale,
    env.LC_ALL,
    env.LC_MESSAGES,
    env.LANG,
  ]
  for (const candidate of candidates) {
    const normalized = normalizeLocale(candidate)
    if (normalized) return normalized
  }
  return "en"
}

export function parseLocaleArg(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg) continue
    if (arg === "--locale") {
      const next = argv[i + 1]
      if (next && !next.startsWith("-")) return next
      return undefined
    }
    if (arg.startsWith("--locale=")) {
      const value = arg.slice("--locale=".length)
      return value || undefined
    }
  }
  return undefined
}

export function setCliLocale(locale: SupportedLocale): void {
  currentLocale = locale
}

export function getCliLocale(): SupportedLocale {
  return currentLocale
}

export function formatMessage(template: string, params?: Record<string, string | number>): string {
  if (!params) return template
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return match
    const value = params[key]
    return value === undefined ? match : String(value)
  })
}

export function t(
  key: CliMessageKey,
  params?: Record<string, string | number>,
  locale?: SupportedLocale,
): string {
  const active = locale ?? currentLocale
  const template = DICTIONARIES[active][key] ?? CLI_EN[key]
  return formatMessage(template, params)
}

export { CLI_EN, CLI_VI }
