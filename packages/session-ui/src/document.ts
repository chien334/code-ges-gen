import type { FileDiffInfo, SessionMessageInfo, SessionStatus } from "@codevista/client/promise"

export type SessionDocument = {
  sessionID: string
  messages: SessionMessageInfo[]
  status: SessionStatus
  diffs: FileDiffInfo[]
}
