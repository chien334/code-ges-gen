import type { FileSystem } from "@codevista/core/filesystem"
import { Bus } from "@codevista/core/bus"
import { Image } from "@codevista/core/image"
import { LocationServiceMap } from "@codevista/core/location-service-map"
import { makeLocationServiceMap } from "./location-service-map"
import type { LocationServices } from "@codevista/core/location-services"
import { Plugin } from "@codevista/core/plugin"
import { PluginHooks } from "@codevista/core/plugin/hooks"
import { Skill } from "@codevista/core/skill"
import type { Location } from "@codevista/schema/location"
import { makeGlobalNode } from "@codevista/util/effect/app-node"
import { LayerNode } from "@codevista/util/effect/layer-node"
import { Effect, Layer } from "effect"

// Plain-prompt unit fixtures use virtual directories.
export const promptLocationNode = makeGlobalNode({
  service: LocationServiceMap.Service,
  layer: Layer.effect(
    LocationServiceMap.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      return yield* makeLocationServiceMap(
        (_ref: Location.Ref) =>
          LayerNode.compile(LayerNode.group([PluginHooks.node, Image.node, Skill.node, Plugin.node]), {
            replacements: [
              Bus.node.replace(Layer.succeed(Bus.Service, bus)),
              Plugin.node.replace(Layer.mock(Plugin.Service, { awaitActivation: Effect.void })),
            ],
          }) as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>,
      )
    }),
  ),
  deps: [Bus.node],
})
