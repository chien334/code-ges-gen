import { describe, expect, test } from "bun:test"
import {
  LOCALES,
  clearCookie,
  cookie,
  detectFromAcceptLanguage,
  detectFromLanguages,
  dir,
  fromPathname,
  label,
  localeFromCookieHeader,
  parseLocale,
  strip,
  tag,
} from "../src/index"

describe("locale metadata", () => {
  test("every locale has an endonym, a BCP 47 tag and a direction", () => {
    for (const locale of LOCALES) {
      expect(label(locale).length).toBeGreaterThan(0)
      expect(tag(locale).length).toBeGreaterThan(0)
      expect(["ltr", "rtl"]).toContain(dir(locale))
    }
    expect(LOCALES).toEqual(["en", "vi"])
    expect(label("en")).toBe("English")
    expect(label("vi")).toBe("Tiếng Việt")
    expect(tag("en")).toBe("en")
    expect(tag("vi")).toBe("vi")
    expect(dir("en")).toBe("ltr")
    expect(dir("vi")).toBe("ltr")
  })
})

describe("locale paths", () => {
  test("reads the locale from the first path segment", () => {
    expect(fromPathname("/vi/desktop")).toBe("vi")
    expect(fromPathname("en/docs")).toBe("en")
    expect(fromPathname("/de/desktop")).toBeNull()
    expect(fromPathname("/docs")).toBeNull()
    expect(parseLocale("en")).toBe("en")
    expect(parseLocale("vi")).toBe("vi")
    expect(parseLocale("de")).toBeNull()
    expect(parseLocale("EN")).toBeNull()
    expect(parseLocale(undefined)).toBeNull()
  })

  test("strips the locale prefix and keeps the rest of the address", () => {
    expect(strip("/vi")).toBe("/")
    expect(strip("/vi/desktop?x=1")).toBe("/desktop?x=1")
    expect(strip("en/docs/agents")).toBe("/docs/agents")
    expect(strip("/docs")).toBe("/docs")
  })
})

describe("locale cookies", () => {
  test("round-trips a locale through the shared cookie", () => {
    expect(localeFromCookieHeader(`a=1; ${cookie("vi")}`)).toBe("vi")
    expect(localeFromCookieHeader(`${cookie("en")}`)).toBe("en")
    expect(localeFromCookieHeader("other=1")).toBeNull()
    expect(localeFromCookieHeader(null)).toBeNull()
    expect(clearCookie()).toContain("Max-Age=0")
  })
})

describe("locale detection", () => {
  test("honours quality order and normalizes en/vi variants with en fallback", () => {
    expect(detectFromAcceptLanguage("vi-VN,vi;q=0.9,en;q=0.8")).toBe("vi")
    expect(detectFromAcceptLanguage("en-US;q=0.5,vi;q=0.9")).toBe("vi")
    expect(detectFromAcceptLanguage("vi_VN")).toBe("vi")
    expect(detectFromAcceptLanguage("en-US")).toBe("en")
    expect(detectFromAcceptLanguage("fr-CA,de;q=0.9")).toBe("en")
    expect(detectFromAcceptLanguage("xx, *;q=0.1")).toBe("en")
    expect(detectFromLanguages(["xx", "vi-VN"])).toBe("vi")
    expect(detectFromLanguages(["xx", "vi_VN"])).toBe("vi")
    expect(detectFromLanguages(["xx", "en-US"])).toBe("en")
    expect(detectFromLanguages(["xx"])).toBe("en")
  })
})
