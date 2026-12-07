import { NodeFileSystem } from "@effect/platform-node"
import { compile, emitEffectImported, emitEffectShape, emitPromise, write } from "@codevista/httpapi-codegen"
import {
  ClientApi,
  clientNamespace,
  deprecatedClientPaths,
  effectOmitEndpoints,
  groupNames,
  promiseOmitEndpoints,
} from "@codevista/protocol/client"
import { Agent } from "@codevista/schema/agent"
import { Artifact } from "@codevista/schema/artifact"
import { Automation } from "@codevista/schema/automation"
import { BlobStore } from "@codevista/schema/blob-store"
import { Command } from "@codevista/schema/command"
import { Config } from "@codevista/schema/config"
import { Credential } from "@codevista/schema/credential"
import { Event } from "@codevista/schema/event"
import { EventLog } from "@codevista/schema/event-log"
import { FileDiff } from "@codevista/schema/file-diff"
import { FileSystem } from "@codevista/schema/filesystem"
import { Form } from "@codevista/schema/form"
import { Gateway } from "@codevista/schema/gateway"
import { Generate } from "@codevista/schema/generate"
import { Instruction } from "@codevista/schema/instruction"
import { InstructionEntry } from "@codevista/schema/instruction-entry"
import { Integration } from "@codevista/schema/integration"
import { Job } from "@codevista/schema/job"
import { Location } from "@codevista/schema/location"
import { Mcp } from "@codevista/schema/mcp"
import { Model } from "@codevista/schema/model"
import { Money } from "@codevista/schema/money"
import { Permission } from "@codevista/schema/permission"
import { PermissionSaved } from "@codevista/schema/permission-saved"
import { Plugin } from "@codevista/schema/plugin"
import { Project } from "@codevista/schema/project"
import { Worktree } from "@codevista/schema/worktree"
import { AgentAttachment, FileAttachment, Prompt, PromptMention } from "@codevista/schema/prompt"
import { PromptInput } from "@codevista/schema/prompt-input"
import { Provider } from "@codevista/schema/provider"
import { Pty } from "@codevista/schema/pty"
import { Push } from "@codevista/schema/push"
import { PtyTicket } from "@codevista/schema/pty-ticket"
import { Question } from "@codevista/schema/question"
import { Reference } from "@codevista/schema/reference"
import { AbsolutePath, RelativePath } from "@codevista/schema/schema"
import { Session } from "@codevista/schema/session"
import { SessionMessage } from "@codevista/schema/session-message"
import { SessionInbox } from "@codevista/schema/session-inbox"
import { Shell } from "@codevista/schema/shell"
import { Skill } from "@codevista/schema/skill"
import { Snapshot } from "@codevista/schema/snapshot"
import { UsageLimits } from "@codevista/schema/usage-limits"
import { Vcs } from "@codevista/schema/vcs"
import { WebSearch } from "@codevista/schema/websearch"
import { Workspace } from "@codevista/schema/workspace"
import { Effect, Schema } from "effect"
import { fileURLToPath } from "url"

const promiseContract = compile(ClientApi, {
  groupNames,
  omitEndpoints: promiseOmitEndpoints,
  namespace: clientNamespace,
  aliases: deprecatedClientPaths,
})
const effectContract = compile(ClientApi, {
  groupNames,
  omitEndpoints: effectOmitEndpoints,
  namespace: clientNamespace,
  aliases: deprecatedClientPaths,
})
const effectTypeReferences = [
  ...namespaceTypes("Agent", "@codevista/schema/agent", Agent),
  ...namespaceTypes("Artifact", "@codevista/schema/artifact", Artifact),
  ...namespaceTypes("BlobStore", "@codevista/schema/blob-store", BlobStore),
  ...namespaceTypes("Automation", "@codevista/schema/automation", Automation),
  ...namespaceTypes("Command", "@codevista/schema/command", Command),
  ...namespaceTypes("Config", "@codevista/schema/config", Config),
  ...namespaceTypes("Credential", "@codevista/schema/credential", Credential),
  ...namespaceTypes("Event", "@codevista/schema/event", Event),
  ...namespaceTypes("EventLog", "@codevista/schema/event-log", EventLog),
  ...namespaceTypes("FileDiff", "@codevista/schema/file-diff", FileDiff),
  ...namespaceTypes("FileSystem", "@codevista/schema/filesystem", FileSystem),
  ...namespaceTypes("Form", "@codevista/schema/form", Form),
  ...namespaceTypes("Gateway", "@codevista/schema/gateway", Gateway),
  ...namespaceTypes("Generate", "@codevista/schema/generate", Generate),
  ...namespaceTypes("Instruction", "@codevista/schema/instruction", Instruction),
  ...namespaceTypes("InstructionEntry", "@codevista/schema/instruction-entry", InstructionEntry),
  ...namespaceTypes("Integration", "@codevista/schema/integration", Integration),
  ...namespaceTypes("Job", "@codevista/schema/job", Job),
  typeReference("Location.PublicRef", "@codevista/schema/location", Location.PublicRef),
  typeReference("Location.PublicInfo", "@codevista/schema/location", Location.PublicInfo),
  ...namespaceTypes("Mcp", "@codevista/schema/mcp", Mcp),
  ...namespaceTypes("Model", "@codevista/schema/model", Model),
  ...namespaceTypes("Money", "@codevista/schema/money", Money),
  ...namespaceTypes("Permission", "@codevista/schema/permission", Permission),
  ...namespaceTypes("PermissionSaved", "@codevista/schema/permission-saved", PermissionSaved),
  ...namespaceTypes("Plugin", "@codevista/schema/plugin", Plugin),
  ...namespaceTypes("Project", "@codevista/schema/project", Project),
  ...namespaceTypes("Worktree", "@codevista/schema/worktree", Worktree),
  ...namespaceTypes("PromptInput", "@codevista/schema/prompt-input", PromptInput),
  ...namespaceTypes("Provider", "@codevista/schema/provider", Provider),
  ...namespaceTypes("Pty", "@codevista/schema/pty", Pty),
  ...namespaceTypes("Push", "@codevista/schema/push", Push),
  ...namespaceTypes("PtyTicket", "@codevista/schema/pty-ticket", PtyTicket),
  ...namespaceTypes("Question", "@codevista/schema/question", Question),
  ...namespaceTypes("Reference", "@codevista/schema/reference", Reference),
  ...namespaceTypes("Session", "@codevista/schema/session", Session),
  ...namespaceTypes("SessionMessage", "@codevista/schema/session-message", SessionMessage),
  ...namespaceTypes("SessionInbox", "@codevista/schema/session-inbox", SessionInbox),
  ...namespaceTypes("Shell", "@codevista/schema/shell", Shell),
  ...namespaceTypes("Skill", "@codevista/schema/skill", Skill),
  ...namespaceTypes("Snapshot", "@codevista/schema/snapshot", Snapshot),
  ...namespaceTypes("UsageLimits", "@codevista/schema/usage-limits", UsageLimits),
  ...namespaceTypes("Vcs", "@codevista/schema/vcs", Vcs),
  ...namespaceTypes("WebSearch", "@codevista/schema/websearch", WebSearch),
  ...namespaceTypes("Workspace", "@codevista/schema/workspace", Workspace),
  typeReference("Prompt", "@codevista/schema/prompt", Prompt),
  typeReference("PromptMention", "@codevista/schema/prompt", PromptMention),
  typeReference("FileAttachment", "@codevista/schema/prompt", FileAttachment),
  typeReference("AgentAttachment", "@codevista/schema/prompt", AgentAttachment),
  typeReference("AbsolutePath", "@codevista/schema/schema", AbsolutePath),
  typeReference("RelativePath", "@codevista/schema/schema", RelativePath),
]

await Effect.runPromise(
  Effect.all(
    [
      write(
        emitPromise(promiseContract, {
          mutableOutputs: true,
        }),
        fileURLToPath(new URL("../src/promise/generated", import.meta.url)),
      ),
      write(
        emitEffectImported(effectContract, {
          module: "../../contract",
          api: "ClientApi",
          shapeModule: "../api/api.js",
        }),
        fileURLToPath(new URL("../src/effect/generated", import.meta.url)),
      ),
      write(
        emitEffectShape(effectContract, {
          typeReferences: effectTypeReferences,
          outputTypes: {
            "event.subscribe": {
              name: "OpenCodeEvent",
              import: 'import type { OpenCodeEvent } from "@codevista/protocol/groups/event"',
            },
          },
        }),
        fileURLToPath(new URL("../src/effect/api", import.meta.url)),
      ),
    ],
    { concurrency: 3, discard: true },
  ).pipe(Effect.provide(NodeFileSystem.layer)),
)

function namespaceTypes(namespace: string, module: string, values: object) {
  return Object.entries(values).flatMap(([name, schema]) =>
    Schema.isSchema(schema) ? [typeReference(`${namespace}.${name}`, module, schema)] : [],
  )
}

function typeReference(name: string, module: string, schema: Schema.Top) {
  return {
    schema,
    name,
    import: `import type { ${name.split(".")[0]} } from ${JSON.stringify(module)}`,
  }
}
