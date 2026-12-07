import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "CodeVista Dev",
    appID: "ai.codevista.desktop.dev",
    appUserModelID: "ai.codevista.desktop.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "CodeVista Beta",
    appID: "ai.codevista.desktop.beta",
    appUserModelID: "ai.codevista.desktop.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "CodeVista",
    appID: "ai.codevista.desktop",
    appUserModelID: "ai.codevista.desktop",
  },
  {
    channel: "local",
    packaged: false,
    appName: "CodeVista Dev",
    appID: "ai.codevista.desktop.dev",
    appUserModelID: "ai.codevista.desktop.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "CodeVista Dev",
    appID: "ai.codevista.desktop.dev",
    appUserModelID: "ai.codevista.desktop.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe = "C:\\Users\\user\\AppData\\Local\\Programs\\ai.codevista.desktop.dev\\CodeVista Dev.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "ai.codevista.desktop.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "AI.CodeVista.Desktop.Dev", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "ai.codevista.desktop.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "ai.codevista.desktop.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "ai.codevista.desktop.dev", installedExe)).toBe(expected)
})
