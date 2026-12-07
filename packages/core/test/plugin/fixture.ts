import { Agent } from "@codevista/core/agent"
import { App } from "@codevista/core/app"
import { Artifact } from "@codevista/core/artifact"
import { BlobStore } from "@codevista/core/blob-store"
import { AISDK } from "@codevista/core/aisdk"
import { Automation } from "@codevista/core/automation"
import { Command } from "@codevista/core/command"
import { Config } from "@codevista/core/config"
import { Credential } from "@codevista/core/credential"
import { Database } from "@codevista/core/database/database"
import { Environment } from "@codevista/core/environment/index"
import { FileAccess } from "@codevista/core/file-access"
import { Flag } from "@codevista/core/flag"
import { LayerNodePlatform } from "@codevista/util/effect/app-node-platform"
import { AppProcess } from "@codevista/util/process"
import { LayerNode } from "@codevista/util/effect/layer-node"
import { Bus } from "@codevista/core/bus"
import { FileSystem } from "@codevista/core/filesystem"
import { FSUtil } from "@codevista/util/fs-util"
import { Global } from "@codevista/util/global"
import { Form } from "@codevista/core/form"
import { Generate } from "@codevista/core/generate"
import { InstructionDiscovery } from "@codevista/core/instruction-discovery"
import { Integration } from "@codevista/core/integration"
import { Job } from "@codevista/core/job"
import { KV } from "@codevista/core/kv"
import { Location } from "@codevista/core/location"
import { Machines } from "@codevista/core/machine/machines"
import { Mcp } from "@codevista/core/mcp/index"
import { Model } from "@codevista/core/model"
import { ModelsDev } from "@codevista/core/models-dev"
import { Npm } from "@codevista/util/npm"
import { Plugin } from "@codevista/core/plugin"
import { PluginHooks } from "@codevista/core/plugin/hooks"
import { Provider } from "@codevista/core/provider"
import { PushList } from "@codevista/core/push/list"
import { PushSender } from "@codevista/core/push/sender"
import { Session } from "@codevista/core/session"
import { SessionInbox } from "@codevista/core/session/inbox"
import { SharedCache } from "@codevista/core/shared-cache"
import { InstructionEntry } from "@codevista/core/session/instruction-entry"
import { PersistentPty } from "@codevista/core/persistent-pty"
import { LocationServiceMap } from "@codevista/core/location-service-map"
import { AppNodeBuilder } from "@codevista/core/effect/app-node-builder"
import { Permission } from "@codevista/core/permission"
import { Reference } from "@codevista/core/reference"
import { Rpc } from "@codevista/core/rpc"
import { Skill } from "@codevista/core/skill"
import { SkillDiscovery } from "@codevista/core/skill/discovery"
import { Watcher } from "@codevista/core/filesystem/watcher"
import { Tool } from "@codevista/core/tool"
import { Vcs } from "@codevista/core/vcs"
import { VideoGeneration } from "@codevista/core/video-generation"
import { WebSearch } from "@codevista/core/websearch"
import { Worktree } from "@codevista/core/worktree"
import { WorktreeStrategies } from "@codevista/core/worktree/strategies"
import { Effect, Layer } from "effect"
import { tempLocationLayer } from "../fixture/location"
import { emptyMcpLayer } from "../fixture/mcp"
import { offlineModels } from "../fixture/models"

const npmLayer = Layer.succeed(
  Npm.Service,
  Npm.Service.of({
    add: (name) => Effect.succeed({ directory: "", name }),
    resolve: (name) => Effect.succeed({ directory: "", name }),
    check: () => Effect.succeed(false),
    update: (name) => Effect.succeed({ directory: "", name }),
    follows: () => Effect.succeed(false),
    reject: () => Effect.succeed(false),
    which: () => Effect.undefined,
  }),
)

const generateLayer = Layer.succeed(
  Generate.Service,
  Generate.Service.of({
    text: () => Effect.succeed(""),
    image: () => Effect.die("unused"),
    decisions: () => Effect.die("unused"),
    video: {
      start: () => Effect.die("unused"),
      status: () => Effect.die("unused"),
      result: () => Effect.die("unused"),
      cancel: () => Effect.die("unused"),
    },
  }),
)

const configLayer = Config.testLayer()

const permissionLayer = Layer.succeed(
  Permission.Service,
  Permission.Service.of({
    close: Effect.void,
    ask: (input) => Effect.succeed({ id: input.id ?? Permission.ID.create(), effect: "ask" }),
    assert: () => Effect.void,
    assertNotDenied: () => Effect.void,
    allows: () => Effect.succeed(false),
    reply: () => Effect.void,
    get: () => Effect.succeed(undefined),
    forSession: () => Effect.succeed([]),
    list: () => Effect.succeed([]),
    nested: () => Effect.void,
  }),
)

export const makePluginTestLayer = (
  permission = permissionLayer,
  generate = generateLayer,
  replacements: LayerNode.Replacements = [],
) =>
  AppNodeBuilder.build(
    LayerNode.group([
      App.node,
      AppProcess.node,
      FileSystem.node,
      FSUtil.node,
      Location.node,
      Npm.node,
      Credential.node,
      Config.node,
      Flag.node,
      Database.node,
      Environment.node,
      FileAccess.node,
      Global.node,
      Bus.node,
      Form.node,
      Generate.node,
      LayerNodePlatform.httpClient,
      Plugin.node,
      Agent.node,
      Artifact.node,
      AISDK.node,
      Automation.node,
      BlobStore.node,
      Provider.node,
      Model.node,
      ModelsDev.node,
      Command.node,
      InstructionDiscovery.node,
      Integration.node,
      Job.node,
      KV.node,
      Machines.node,
      Mcp.node,
      SessionInbox.node,
      Session.node,
      SharedCache.node,
      InstructionEntry.node,
      PersistentPty.node,
      LocationServiceMap.node,
      Permission.node,
      PluginHooks.node,
      PushList.node,
      PushSender.node,
      Reference.node,
      Rpc.node,
      Skill.node,
      SkillDiscovery.node,
      Tool.node,
      Vcs.node,
      VideoGeneration.node,
      Watcher.node,
      WebSearch.node,
      Worktree.node,
      WorktreeStrategies.node,
    ]),
    [
      Location.node.replace(tempLocationLayer),
      Npm.node.replace(npmLayer),
      Config.node.replace(configLayer),
      Mcp.node.replace(emptyMcpLayer),
      Generate.node.replace(generate),
      Permission.node.replace(permission),
      offlineModels,
      ...replacements,
    ],
  ).pipe(Layer.provideMerge(configLayer))

export const PluginTestLayer = makePluginTestLayer()
