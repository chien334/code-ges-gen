export const TUI_EN = {
  // Brand
  "tui.brand": "CodeVista",

  // Prompt placeholder & hints
  "tui.prompt.placeholder": "Ask CodeVista anything...",
  "tui.prompt.placeholderOffline": "Ask CodeVista (local-only mode)...",
  "tui.prompt.hint.send": "Enter to send",
  "tui.prompt.hint.newline": "Shift+Enter for newline",
  "tui.prompt.hint.commands": "Ctrl+P for commands",
  "tui.prompt.hint.interrupt": "Esc to interrupt",
  "tui.prompt.hint.attach": "@ to reference files",

  // Header, footer & status bar
  "tui.header.newSession": "New session",
  "tui.footer.ready": "Ready",
  "tui.footer.thinking": "Thinking...",
  "tui.footer.streaming": "Responding...",
  "tui.footer.reconnecting": "Reconnecting to server...",
  "tui.footer.offline": "Offline · Local only",
  "tui.status.title": "Status",
  "tui.status.connected": "Connected",
  "tui.status.disconnected": "Disconnected",
  "tui.status.model": "Model: {{model}}",
  "tui.status.agent": "Agent: {{agent}}",
  "tui.status.tokens": "{{count}} tokens",

  // Command palette
  "tui.palette.title": "Commands",
  "tui.palette.placeholder": "Search commands, sessions, or settings...",
  "tui.palette.empty": "No matching commands",
  "tui.palette.category.session": "Session",
  "tui.palette.category.settings": "Settings",
  "tui.palette.category.archivedSession": "Archived session",

  // Session list, delete & rename
  "tui.session.list.title": "Sessions",
  "tui.session.list.placeholder": "Search sessions...",
  "tui.session.list.empty": "No sessions found",
  "tui.session.list.allProjects": "All projects",
  "tui.session.list.currentProject": "Current project",
  "tui.session.delete.confirm": "Press delete again to remove '{{title}}'",
  "tui.session.delete.success": "Session deleted",
  "tui.session.rename.title": "Rename session",
  "tui.session.rename.placeholder": "Enter a new session title...",
  "tui.session.rename.success": "Session renamed",

  // Model picker & local-provider empty-state
  "tui.model.title": "Select model",
  "tui.model.placeholder": "Search models...",
  "tui.model.empty.title": "No models available",
  "tui.model.empty.hint": "Configure a local provider in codevista.json with its baseURL (for example, Ollama at http://localhost:11434/v1, vLLM at http://localhost:8000/v1, or LM Studio at http://localhost:1234/v1).",
  "tui.model.favorite": "Favorite",
  "tui.model.recent": "Recent",
  "tui.model.connectProvider": "Connect provider",

  // Provider / auth dialog
  "tui.provider.title": "Providers",
  "tui.provider.placeholder": "Search providers...",
  "tui.provider.apiKey.label": "API key",
  "tui.provider.baseUrl.label": "baseURL",
  "tui.provider.connect": "Connect",
  "tui.provider.disconnect": "Disconnect",
  "tui.provider.connected": "Provider '{{provider}}' connected",
  "tui.provider.disconnected": "Provider '{{provider}}' disconnected",

  // Theme & language picker
  "tui.theme.title": "Themes",
  "tui.theme.placeholder": "Search themes...",
  "tui.theme.applied": "Theme set to {{theme}}",
  "tui.language.title": "Language",
  "tui.language.placeholder": "Select display language...",
  "tui.language.en": "English",
  "tui.language.vi": "Tiếng Việt",
  "tui.language.applied": "Language set to {{language}}",

  // Permissions & approval prompt
  "tui.permission.title": "Permission required",
  "tui.permission.description": "Allow {{tool}} to run {{action}}?",
  "tui.permission.allowOnce": "Allow once",
  "tui.permission.allowAlways": "Always allow",
  "tui.permission.deny": "Deny",

  // Help modal
  "tui.help.title": "Keyboard shortcuts & help",
  "tui.help.close": "Press Esc to close",
  "tui.help.section.navigation": "Navigation",
  "tui.help.section.session": "Session",
  "tui.help.section.prompt": "Prompt",

  // MCP status
  "tui.mcp.title": "MCP servers",
  "tui.mcp.empty": "No MCP servers configured",
  "tui.mcp.count": "{{count}} MCP server(s)",
  "tui.mcp.status.connecting": "Connecting...",
  "tui.mcp.status.connected": "Connected",
  "tui.mcp.status.failed": "Failed",
  "tui.mcp.status.needsAuth": "Sign in required",
  "tui.mcp.status.disabled": "Disabled",
  "tui.mcp.action.connect": "Connect",
  "tui.mcp.action.disconnect": "Disconnect",
  "tui.mcp.action.retry": "Retry",

  // Clipboard & toast notifications
  "tui.toast.copied": "Copied to clipboard",
  "tui.toast.copyFailed": "Failed to copy to clipboard",
  "tui.toast.saved": "Saved",
  "tui.toast.reloaded": "Configuration reloaded",

  // Error banners
  "tui.error.banner.title": "Something went wrong",
  "tui.error.banner.serverUnavailable": "CodeVista server is unavailable. Retrying...",
  "tui.error.banner.egressBlocked": "Outbound request to {{host}} was blocked by local-only policy.",
  "tui.error.banner.details": "Error: {{message}}",

  // Workflow & bundled skills
  "tui.workflow.skills.title": "Bundled skills",
  "tui.workflow.skills.profile": "Profile: {{profile}}",
  "tui.workflow.skills.mode.auto": "Auto-routed",
  "tui.workflow.skills.mode.manual": "Manual only",
  "tui.workflow.skills.mode.off": "Disabled",
  "tui.workflow.gate.pass": "Gate passed",
  "tui.workflow.gate.fail": "Gate blocked",
  "tui.workflow.gate.invalid": "Gate report invalid",
  "tui.workflow.status.label": "Workflow: {{profile}} ({{mode}})",
} as const
