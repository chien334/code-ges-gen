import { describe, expect, test } from "bun:test"
import {
  CLI_EN,
  CLI_VI,
  SUPPORTED_LOCALES,
  formatMessage,
  getCliLocale,
  normalizeLocale,
  parseLocaleArg,
  resolveCliLocale,
  setCliLocale,
  t,
} from "./index"

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{\{(\w+)\}\}/g) ?? []
  return [...new Set(matches)].sort()
}

describe("CLI i18n dictionaries", () => {
  test("CLI_EN and CLI_VI have 100% key parity and no empty values", () => {
    const enKeys = Object.keys(CLI_EN).sort()
    const viKeys = Object.keys(CLI_VI).sort()
    expect(viKeys).toEqual(enKeys)

    for (const key of enKeys) {
      const enVal = CLI_EN[key as keyof typeof CLI_EN]
      const viVal = CLI_VI[key as keyof typeof CLI_VI]
      expect(enVal.trim().length).toBeGreaterThan(0)
      expect(viVal.trim().length).toBeGreaterThan(0)
    }
  })

  test("CLI_EN and CLI_VI have 100% placeholder parity per key", () => {
    for (const key of Object.keys(CLI_EN) as Array<keyof typeof CLI_EN>) {
      expect(extractPlaceholders(CLI_VI[key])).toEqual(extractPlaceholders(CLI_EN[key]))
    }
  })

  test("zero opencode occurrences in EN or VI values", () => {
    for (const value of [...Object.values(CLI_EN), ...Object.values(CLI_VI)]) {
      expect(value.toLowerCase()).not.toContain("opencode")
    }
  })

  test("SUPPORTED_LOCALES exposes en and vi", () => {
    expect(SUPPORTED_LOCALES).toEqual(["en", "vi"])
  })
})

describe("CLI locale normalization and resolution", () => {
  test("normalizeLocale handles standard locale tags and rejects unsupported values", () => {
    expect(normalizeLocale("vi")).toBe("vi")
    expect(normalizeLocale("vi-VN")).toBe("vi")
    expect(normalizeLocale("vi_VN.UTF-8")).toBe("vi")
    expect(normalizeLocale("VI_vn.utf8")).toBe("vi")
    expect(normalizeLocale("en")).toBe("en")
    expect(normalizeLocale("en-US")).toBe("en")
    expect(normalizeLocale("en_US.UTF-8")).toBe("en")
    expect(normalizeLocale("fr-FR")).toBeUndefined()
    expect(normalizeLocale("")).toBeUndefined()
    expect(normalizeLocale(undefined)).toBeUndefined()
  })

  test("resolveCliLocale enforces exact priority order", () => {
    expect(
      resolveCliLocale({
        flag: "vi",
        env: { CODEVISTA_LOCALE: "en", LC_ALL: "en_US.UTF-8", LC_MESSAGES: "en", LANG: "en" },
        configLocale: "en",
      }),
    ).toBe("vi")

    expect(
      resolveCliLocale({
        flag: "fr",
        env: { CODEVISTA_LOCALE: "vi", LC_ALL: "en", LC_MESSAGES: "en", LANG: "en" },
        configLocale: "en",
      }),
    ).toBe("vi")

    expect(
      resolveCliLocale({
        env: { LC_ALL: "en", LC_MESSAGES: "en", LANG: "en" },
        configLocale: "vi-VN",
      }),
    ).toBe("vi")

    expect(
      resolveCliLocale({
        env: { LC_ALL: "vi_VN.UTF-8", LC_MESSAGES: "en", LANG: "en" },
      }),
    ).toBe("vi")

    expect(
      resolveCliLocale({
        env: { LC_MESSAGES: "vi_VN.UTF-8", LANG: "en" },
      }),
    ).toBe("vi")

    expect(
      resolveCliLocale({
        env: { LANG: "vi_VN.UTF-8" },
      }),
    ).toBe("vi")

    expect(resolveCliLocale({ env: {} })).toBe("en")
  })

  test("parseLocaleArg parses --locale value and --locale=value", () => {
    expect(parseLocaleArg(["run", "--locale", "vi"])).toBe("vi")
    expect(parseLocaleArg(["--locale=vi-VN", "models"])).toBe("vi-VN")
    expect(parseLocaleArg(["--locale"])).toBeUndefined()
    expect(parseLocaleArg(["--locale="])).toBeUndefined()
    expect(parseLocaleArg(["--locale", "--help"])).toBeUndefined()
    expect(parseLocaleArg(["models"])).toBeUndefined()
  })
})

describe("CLI message formatting and translation", () => {
  test("formatMessage interpolates known placeholders and preserves unknown ones safely", () => {
    expect(formatMessage("CodeVista v{{version}}", { version: "1.2.3" })).toBe("CodeVista v1.2.3")
    expect(formatMessage("Host {{host}} port {{port}}", { host: "localhost", port: 8080 })).toBe(
      "Host localhost port 8080",
    )
    expect(formatMessage("Missing {{unknown}}", {})).toBe("Missing {{unknown}}")
    expect(formatMessage("No params")).toBe("No params")
  })

  test("t translates using active locale or explicit override", () => {
    setCliLocale("en")
    expect(getCliLocale()).toBe("en")
    expect(t("cli.description")).toBe(CLI_EN["cli.description"])
    expect(t("cli.description", undefined, "vi")).toBe(CLI_VI["cli.description"])

    setCliLocale("vi")
    expect(getCliLocale()).toBe("vi")
    expect(t("cli.error.egressBlocked", { host: "example.com" })).toContain("example.com")
    expect(t("cli.error.egressBlocked", { host: "example.com" })).toBe(
      formatMessage(CLI_VI["cli.error.egressBlocked"], { host: "example.com" }),
    )
    setCliLocale("en")
  })
})
