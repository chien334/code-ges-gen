// TODO: Keep additional network capabilities inside Schema and Protocol as the client grows; /effect must never import
// Core or Server. Preserve these datatype exports so internal model reorganizations do not require caller migrations.
import type { Effect } from "effect"
import type { OpenCode } from "./client.js"

export * from "./generated/index"
export { OpenCode } from "./client.js"
export type {
  AgentApi,
  AppApi,
  CommandApi,
  ConfigApi,
  EventApi,
  IntegrationApi,
  ModelApi,
  PluginApi,
  ProviderApi,
  ReferenceApi,
  RpcApi,
  RpcClient,
  WebSearchApi,
  SessionApi,
  SkillApi,
} from "./api.js"
export { Agent } from "@codevista/schema/agent"
export { Command } from "@codevista/schema/command"
export { Config } from "@codevista/schema/config"
export { Credential } from "@codevista/schema/credential"
export { Event } from "@codevista/schema/event"
export { EventLog } from "@codevista/schema/event-log"
export { FileSystem } from "@codevista/schema/filesystem"
export { Form } from "@codevista/schema/form"
export { Integration } from "@codevista/schema/integration"
export { Location } from "@codevista/schema/location"
export { Model } from "@codevista/schema/model"
export { Permission } from "@codevista/schema/permission"
export { PermissionSaved } from "@codevista/schema/permission-saved"
export { Project } from "@codevista/schema/project"
export { Worktree } from "@codevista/schema/worktree"
export { Vcs } from "@codevista/schema/vcs"
export { Provider } from "@codevista/schema/provider"
export { Pty } from "@codevista/schema/pty"
export { Question } from "@codevista/schema/question"
export { Reference } from "@codevista/schema/reference"
export { WebSearch } from "@codevista/schema/websearch"
export { AbsolutePath, RelativePath } from "@codevista/schema/schema"
export { Session } from "@codevista/schema/session"
export { SessionInbox } from "@codevista/schema/session-inbox"
export { SessionMessage } from "@codevista/schema/session-message"
export { Skill } from "@codevista/schema/skill"
export { Prompt } from "@codevista/schema/prompt"
export { PromptInput } from "@codevista/schema/prompt-input"
export type { OpenCodeEvent } from "@codevista/protocol/groups/event"
export type OpenCodeClient = Effect.Success<ReturnType<typeof OpenCode.make>>
