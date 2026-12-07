import { expect, test } from "bun:test"
import { defaultSpellcheckLanguages } from "./spellcheck-languages"

// A slice of Electron's Linux and Windows list, including en-US, vi, and unsupported locales.
const available = ["de", "de-DE", "en", "en-AU", "en-GB", "en-US", "fr", "fr-FR", "vi"]

test.each([
  [["vi-VN"], ["vi", "en-US"]],
  [["vi"], ["vi", "en-US"]],
  [
    ["vi-VN", "vi", "en-US", "en"],
    ["vi", "en-US"],
  ],
  [
    ["en-GB", "vi-VN"],
    ["en-US", "vi"],
  ],
  [["en-NZ"], ["en-US"]],
  [["VI-vn"], ["vi", "en-US"]],
  [["de-DE"], ["en-US"]],
  [["fr-CA", "ja-JP"], ["en-US"]],
  [[], ["en-US"]],
])("system languages %p use dictionaries %p", (preferred, languages) => {
  expect(defaultSpellcheckLanguages(available, preferred)).toEqual(languages)
})
