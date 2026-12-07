const SPELLCHECK_LANGUAGE_MAP = new Map<string, string>([
  ["en", "en-US"],
  ["vi", "vi"],
])

const base = (tag: string) => tag.split("-")[0].toLowerCase()

// Restrict spellcheck dictionaries to English (en-US) and Vietnamese (vi).
// US English is added when none of them is English, because prompts mix prose with English code terms.
export function defaultSpellcheckLanguages(available: readonly string[], preferred: readonly string[]) {
  const find = (tag: string) => available.find((language) => language.toLowerCase() === tag.toLowerCase())

  const languages = preferred
    .flatMap((tag) => {
      const mapped = SPELLCHECK_LANGUAGE_MAP.get(base(tag))

      if (!mapped) return []

      return find(mapped) ?? []
    })
    .filter((language, index, all) => all.findIndex((other) => base(other) === base(language)) === index)

  if (languages.some((language) => base(language) === "en") || !available.includes("en-US")) return languages

  return [...languages, "en-US"]
}
