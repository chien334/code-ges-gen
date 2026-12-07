import { parseSessionID } from "@codevista/util/session-mention"

export function looksLikeSessionID(value: string) {
  return parseSessionID(value) !== undefined
}
