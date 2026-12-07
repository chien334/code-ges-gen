# CodeVista Offline Release Smoke Checklist

Release Version: `________` | Date: `____-__-__` | QA Owner: `________________`

---

## 1. CLI / TUI

- [ ] `SHA256SUMS.txt` verification passes for all target binaries (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64`).
- [ ] `darwin-arm64` / `darwin-x64`: `codevista-cli-2.4.5-darwin-*.tar.gz` extracts `bin/codevista`, clears quarantine if needed, and runs cleanly (with embedded `codevista-pty` on CI builds or optional `CODEVISTA_PTY_BIN`).
- [ ] `codevista --version` and `codevista --help` execute cleanly with zero network access.
- [ ] Interactive TUI launches, creates a session, and persists state to `~/.local/share/codevista/codevista.db`.
- [ ] Project config (`codevista.json` / `codevista.jsonc`), `.codevista/`, `.agents/`, and `AGENTS.md` are loaded properly.
- [ ] `.claude/` and `CLAUDE.md` are ignored (confirmed disabled).
- [ ] End-to-end prompt + tool call succeeds against a configured local provider (`ollama`, `vllm`, `lmstudio`, or generic `openai-compatible`).

## 2. Electron Desktop App (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64`)

- [ ] `darwin-arm64` / `darwin-x64`: `.dmg` and `.zip` (`ditto -xk`) install `CodeVista.app` to `/Applications`.
- [ ] macOS ad-hoc signature (`codesign --verify --deep --strict /Applications/CodeVista.app`), bundle ID `ai.codevista.desktop` (`CFBundleIdentifier`), and Gatekeeper offline launch (after `xattr -cr /Applications/CodeVista.app` when unsigned/ad-hoc) succeed.
- [ ] `linux-x64`: `.deb`, `.rpm`, and `.AppImage` install and launch offline.
- [ ] `linux-arm64`: `.deb`, `.rpm`, and `.AppImage` install and launch offline.
- [ ] `win32-x64`: NSIS `.exe` installer installs and launches offline.
- [ ] Application metadata reports AppID `ai.codevista.desktop`.
- [ ] Auto-update is disabled (no update prompts, no outbound update checks on startup).
- [ ] Desktop app connects to local CodeVista server, renders streaming responses, and persists sessions across restarts.

## 3. Web UI (`codevista serve`)

- [ ] `codevista serve` binds to loopback (`127.0.0.1`) by default and serves all static assets locally (no external CDN fonts/scripts).
- [ ] Browser DevTools Network tab shows zero failed or external requests when running fully offline.
- [ ] Session creation, prompt streaming, diff viewing, and settings persistence work in the Web UI.

## 4. VS Code Extension (`codevista-2.4.5.vsix`)

- [ ] Offline installation via `code --install-extension codevista-2.4.5.vsix` succeeds without Marketplace access.
- [ ] **Phase A (Terminal Mode):** Launches CodeVista TUI inside an integrated VS Code terminal using `codevista.binaryPath`.
- [ ] **Phase B (Sidebar Chat Webview):** Opens the native sidebar chat panel and connects to the local server (`codevista.serverUrl` or managed instance).
- [ ] **IDE Bridge — Selection:** Active editor selection is captured and sent as context to the chat session.
- [ ] **IDE Bridge — Diagnostics:** Active workspace errors/warnings are readable by the assistant.
- [ ] **IDE Bridge — File Open:** Clicking file references in chat opens the target file and line in VS Code.
- [ ] **IDE Bridge — Native Diff:** Proposed edits open in VS Code's native diff editor for review/apply.
- [ ] **IDE Bridge — ACP:** Agent Client Protocol handshake and tool execution succeed end-to-end.
- [ ] All extension settings (`codevista.binaryPath`, `serverUrl`, `configPath`, `locale`, `allowedHosts`, `defaultMode`) take effect as documented.

## 5. Zero-Egress Air-Gap Verification

- [ ] Run CodeVista on an air-gapped host (or with `tcpdump` / firewall logging enabled).
- [ ] Outbound requests to public internet URLs (e.g., `https://api.openai.com`, `https://api.anthropic.com`, `https://models.dev`, `https://example.com`) are **blocked** by the egress guard.
- [ ] Requests to loopback (`127.0.0.1`, `::1`, `localhost`) are **allowed** by default.
- [ ] Requests to an internal LAN gateway are **blocked** until its host or CIDR is added to `network.allowedHosts` or `CODEVISTA_ALLOWED_HOSTS`, and **allowed** once configured.
- [ ] Zero idle localhost port probing occurs on startup when no local provider `baseURL` is configured.

## 6. Zero-Cloud-Provider Check

- [ ] Provider list contains **zero** cloud/OpenLLM providers (no OpenAI, Anthropic, Google, Bedrock, Azure, OpenRouter, etc.).
- [ ] `models.dev` catalog is absent (no bundled 9.8 MB catalog, no remote fetch).
- [ ] Built-in `ollama`, `vllm`, and `lmstudio` adapters remain inactive until their `settings.baseURL` is explicitly configured.
- [ ] Optional `CODEVISTA_MODELS_PATH` local JSON catalog loads cleanly when set.

## 7. EN / VI i18n Parity Check

- [ ] Switching via `--locale vi`, `CODEVISTA_LOCALE=vi`, `codevista.json#locale`, `LANG=vi_VN.UTF-8`, UI picker, and `codevista.locale` in VS Code all render Vietnamese (`vi`) properly.
- [ ] Switching back to English (`en`) works identically across CLI/TUI, Desktop App, Web UI, and VS Code Extension.
- [ ] No missing translation keys, raw i18n tokens, or truncated labels in either `en` or `vi`.

## 8. Branding Audit

- [ ] Zero `@opencode/` package scope references remain in runtime bundles and user-facing UI.
- [ ] Zero leaked OpenCode branding strings or promotional `opencode.ai` URLs appear in CLI help, TUI, Desktop App, Web UI, or VS Code Extension.
- [ ] Upstream MIT license (`LICENSE`) and attribution (`NOTICE`) are preserved intact in the release bundle.

---

### Sign-Off

| Role | Name | Decision (`PASS` / `FAIL`) | Date |
| --- | --- | --- | --- |
| Engineering | | | |
| QA / Security | | | |
| Release Manager | | | |
