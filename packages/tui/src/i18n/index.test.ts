import { describe, expect, test } from "bun:test"
import {
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  TUI_EN,
  TUI_VI,
  formatMessage,
  getTuiLocale,
  normalizeLocale,
  parseLocaleArg,
  resolveTuiLocale,
  setTuiLocale,
  t,
} from "./index"

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{\{(\w+)\}\}/g) ?? []
  return [...new Set(matches)].sort()
}

describe("TUI i18n dictionaries", () => {
  test("TUI_EN and TUI_VI have 100% key parity and no empty values", () => {
    const enKeys = Object.keys(TUI_EN).sort()
    const viKeys = Object.keys(TUI_VI).sort()
    expect(viKeys).toEqual(enKeys)

    for (const key of enKeys) {
      const enVal = TUI_EN[key as keyof typeof TUI_EN]
      const viVal = TUI_VI[key as keyof typeof TUI_VI]
      expect(enVal.trim().length).toBeGreaterThan(0)
      expect(viVal.trim().length).toBeGreaterThan(0)
    }
  })

  test("TUI_EN and TUI_VI have 100% placeholder parity per key", () => {
    for (const key of Object.keys(TUI_EN) as Array<keyof typeof TUI_EN>) {
      expect(extractPlaceholders(TUI_VI[key])).toEqual(extractPlaceholders(TUI_EN[key]))
    }
  })

  test("zero opencode occurrences in EN or VI values", () => {
    for (const value of [...Object.values(TUI_EN), ...Object.values(TUI_VI)]) {
      expect(value.toLowerCase()).not.toContain("opencode")
    }
  })

  test("SUPPORTED_LOCALES and LOCALE_LABELS expose en and vi", () => {
    expect(SUPPORTED_LOCALES).toEqual(["en", "vi"])
    expect(LOCALE_LABELS).toEqual({ en: "English", vi: "Tiếng Việt" })
  })
})

describe("TUI locale normalization and resolution", () => {
  test("normalizeLocale handles standard locale tags and rejects unsupported values", () => {
    expect(normalizeLocale("vi")).toBe("vi")
    expect(normalizeLocale("vi-VN")).toBe("vi")
    expect(normalizeLocale("vi_VN.UTF-8")).toBe("vi")
    expect(normalizeLocale("en")).toBe("en")
    expect(normalizeLocale("en-US")).toBe("en")
    expect(normalizeLocale("en_US.UTF-8")).toBe("en")
    expect(normalizeLocale("ja-JP")).toBeUndefined()
    expect(normalizeLocale("")).toBeUndefined()
    expect(normalizeLocale(undefined)).toBeUndefined()
  })

  test("resolveTuiLocale enforces exact priority order", () => {
    expect(
      resolveTuiLocale({
        flag: "vi",
        env: { CODEVISTA_LOCALE: "en", LC_ALL: "en", LC_MESSAGES: "en", LANG: "en" },
        configLocale: "en",
      }),
    ).toBe("vi")

    expect(
      resolveTuiLocale({
        env: { CODEVISTA_LOCALE: "vi", LC_ALL: "en", LC_MESSAGES: "en", LANG: "en" },
        configLocale: "en",
      }),
    ).toBe("vi")

    expect(
      resolveTuiLocale({
        env: { LC_ALL: "en", LC_MESSAGES: "en", LANG: "en" },
        configLocale: "vi",
      }),
    ).toBe("vi")

    expect(
      resolveTuiLocale({
        env: { LC_ALL: "vi_VN.UTF-8", LC_MESSAGES: "en", LANG: "en" },
      }),
    ).toBe("vi")

    expect(
      resolveTuiLocale({
        env: { LC_MESSAGES: "vi_VN.UTF-8", LANG: "en" },
      }),
    ).toBe("vi")

    expect(
      resolveTuiLocale({
        env: { LANG: "vi_VN.UTF-8" },
      }),
    ).toBe("vi")

    expect(resolveTuiLocale({ env: {} })).toBe("en")
  })

  test("parseLocaleArg parses --locale value and --locale=value", () => {
    expect(parseLocaleArg(["--locale", "vi"])).toBe("vi")
    expect(parseLocaleArg(["--locale=vi-VN"])).toBe("vi-VN")
    expect(parseLocaleArg(["--locale"])).toBeUndefined()
    expect(parseLocaleArg(["--locale="])).toBeUndefined()
    expect(parseLocaleArg(["--locale", "--help"])).toBeUndefined()
  })
})

describe("TUI message formatting and translation", () => {
  test("formatMessage interpolates known placeholders and preserves unknown ones safely", () => {
    expect(formatMessage("Model: {{model}}", { model: "qwen2.5-coder" })).toBe("Model: qwen2.5-coder")
    expect(formatMessage("{{count}} tokens", { count: 420 })).toBe("420 tokens")
    expect(formatMessage("Keep {{missing}}", {})).toBe("Keep {{missing}}")
  })

  test("t translates using active locale or explicit override", () => {
    setTuiLocale("en")
    expect(getTuiLocale()).toBe("en")
    expect(t("tui.prompt.placeholder")).toBe(TUI_EN["tui.prompt.placeholder"])
    expect(t("tui.prompt.placeholder", undefined, "vi")).toBe(TUI_VI["tui.prompt.placeholder"])

    setTuiLocale("vi")
    expect(getTuiLocale()).toBe("vi")
    expect(t("tui.permission.description", { tool: "bash", action: "git status" })).toBe(
      formatMessage(TUI_VI["tui.permission.description"], { tool: "bash", action: "git status" }),
    )
    setTuiLocale("en")
  })
})
