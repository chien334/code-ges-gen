import process from "node:process"
import { TUI_EN } from "./en"
import { TUI_VI } from "./vi"

export type SupportedLocale = "en" | "vi"
export const SUPPORTED_LOCALES = ["en", "vi"] as const
export type TuiMessageKey = keyof typeof TUI_EN

export const LOCALE_LABELS = {
  en: "English",
  vi: "Tiếng Việt",
} as const

const DICTIONARIES: Record<SupportedLocale, Record<TuiMessageKey, string>> = {
  en: TUI_EN,
  vi: TUI_VI,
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

export function resolveTuiLocale(options?: {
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
  for (const [index, arg] of argv.entries()) {
    if (!arg) continue
    if (arg === "--locale") {
      const next = argv[index + 1]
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

export function setTuiLocale(locale: SupportedLocale): void {
  currentLocale = locale
}

export function getTuiLocale(): SupportedLocale {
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
  key: TuiMessageKey,
  params?: Record<string, string | number>,
  locale?: SupportedLocale,
): string {
  const active = locale ?? currentLocale
  const template = DICTIONARIES[active][key] ?? TUI_EN[key]
  return formatMessage(template, params)
}

export { TUI_EN, TUI_VI }
