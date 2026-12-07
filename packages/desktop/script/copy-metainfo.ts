import { resolveChannel } from "./utils"

const arg = process.argv[2]

const channel = arg === "dev" || arg === "beta" || arg === "prod" ? arg : resolveChannel()

const appId = channel === "prod" ? "ai.codevista.desktop" : `ai.codevista.desktop.${channel}`

const productName = channel === "prod" ? "CodeVista" : `CodeVista ${channel.charAt(0).toUpperCase() + channel.slice(1)}`

const summary = `Local-first AI coding agent${channel !== "prod" ? ` (${channel})` : ""}`

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${appId}</id>

  <metadata_license>CC0-1.0</metadata_license>
  <project_license>MIT</project_license>

  <name>${productName}</name>
  <summary>${summary}</summary>

  <developer id="local.codevista">
    <name>CodeVista</name>
  </developer>

  <description>
    <p>
      CodeVista is a local-first AI coding agent that helps you write and run code with local models.
    </p>
  </description>

  <launchable type="desktop-id">${appId}.desktop</launchable>

  <content_rating type="oars-1.1" />

  <url type="bugtracker">https://github.com/chien334/code-ges-gen/issues</url>
  <url type="homepage">https://github.com/chien334/code-ges-gen</url>
  <url type="vcs-browser">https://github.com/chien334/code-ges-gen</url>
</component>
`

await Bun.write(`resources/${appId}.metainfo.xml`, xml)

console.log(`Generated metainfo for ${channel} at resources/${appId}.metainfo.xml`)
