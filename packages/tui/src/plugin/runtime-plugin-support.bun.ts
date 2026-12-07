import { ensurePluginRuntime, provides } from "@codevista/plugin/runtime"
import { Plugin, PluginContextProvider, usePlugin } from "@codevista/plugin/tui"
import { ensureRuntimePluginSupport } from "@opentui/solid/runtime-plugin-support/configure"

ensurePluginRuntime()
ensureRuntimePluginSupport({
  additional: {
    "@codevista/plugin/tui": { Plugin, PluginContextProvider, usePlugin },
  },
  preserve: provides,
})
