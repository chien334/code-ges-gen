# Implementation Plan (FINAL): CodeVista (`anomalyco/opencode` v2.4.5 → `codevista`)

## Overview
Customize `https://github.com/anomalyco/opencode` (cloned at `/Users/macbbook/SourceCodes/GPE/codevista`, pinned to stable release tag **`v2.4.5`**, MIT License) into **CodeVista**, a 100% rebranded, local-only AI coding platform providing:
1. Standalone **CLI / TUI** (`codevista`) with embedded Web UI archive (`codevista serve`)
2. **Electron Desktop App** (`packages/desktop` — `CodeVista`, `ai.codevista.desktop`)
3. **Web UI** (`packages/app` + `packages/gui-plugins` + `packages/ui`)
4. **VS Code Extension** (`sdks/vscode` → `.vsix`) with **both Phase A (Terminal integration) and Phase B (Sidebar Chat Webview embedding `@codevista/app` + IDE Bridge)**

All pre-bundled cloud / OpenLLM providers are stripped, leaving a pluggable local-only core (`openai-compatible`, `openai-compatible-responses`, `anthropic-compatible`, `createLocalProviderPlugin`, `ConfigProviderPlugin`, plus **opt-in** `Ollama`, `vLLM`, and `LM Studio` adapters that only poll when `baseURL` is explicitly configured). Outbound network access is locked down to loopback + allowlisted internal hosts/CIDRs. Localization is trimmed strictly to English (`en`) and Vietnamese (`vi`).

> Full 34-task checklist and checkpoints live in `tasks/todo.md`.

## Final Locked-In Decisions
| Area | Decision |
|---|---|
| **Git Baseline** | Stable release tag **`v2.4.5`** on branch `codevista-main`, remote `upstream`, SHA recorded in `UPSTREAM_VERSION` |
| **Rebrand Scope** | **100% full rebrand**: Tier A (binary, paths, DB, env, headers, prompts, logo, icons, Desktop `ai.codevista.desktop`) + Tier B1 (all workspace scopes **`@opencode/*` → `@codevista/*`**) + self-built **`@codevista/pty` / `codevista-pty`** from `packages/process-daemon/` |
| **Dev-only Vite Picker** | Remove `@brendonovich/vite-plugin-opencode@0.1.3`, `packages/desktop/script/picker.ts`, `picker.test.ts`, and patch *(pending final confirm only if user wants to keep it)* |
| **Desktop & Web UI** | **Keep `packages/desktop`** and **`packages/app`** (`gui-plugins`, `ui`, `session-ui`, `locale`) + 2 desktop patches (`app-builder-lib`, `electron-updater`) |
| **VS Code Extension** | **Both Phase A (Terminal + shortcuts + settings + `en`/`vi`) and Phase B (Sidebar Chat Webview + IDE bridge / diff / diagnostics / ACP)** |
| **Config Discovery** | **Option A:** keep `.codevista/`, `.agents/`, `AGENTS.md`; **remove `.claude/` and `CLAUDE.md`** (plus `ClaudeAgentPlugin` & `claude-folder-worker.ts`) |
| **Local Adapters** | **Keep** `Ollama`, `vLLM`, `LM Studio` in **strict opt-in mode** (zero polling unless `baseURL` is explicitly set in `codevista.json`) |
| **Localization** | **Strictly `en` and `vi`** across CLI, TUI, Web UI, Desktop native menus/spellcheck, and VS Code extension |
| **Target Platforms** | **`linux-x64`**, **`linux-arm64`**, **`win32-x64`** |
| **License** | MIT (`Copyright (c) 2025 opencode`) — retain `LICENSE` verbatim and add `NOTICE` |
| **Toolchain** | `bun@1.4.4` (upgrade from local `1.3.4`), plus **Rust `1.90+`** (`libghostty-vt` build deps) for `codevista-pty` |

## Task List Index (34 Tasks across Phases 0–6 — see `tasks/todo.md`)
- **Phase 0 (T1–T3):** Upgrade Bun → `1.4.4`, verify Rust `1.90+` strategy, checkout tag `v2.4.5`, retain MIT `LICENSE` + add `NOTICE`/`UPSTREAM_VERSION`, verify baseline build.
- **Phase 1 (T4–T6):** Prune unused packages (keeping `desktop` + `app` + 2 patches; removing `@brendonovich/vite-plugin-opencode`), clean root `package.json`/`turbo.json`/CI, refresh `bun.lock`.
- **Phase 2 (T7–T13):** Full 100% rebrand — XDG paths/DB + **Option A (drop `.claude`/`CLAUDE.md`, keep `.agents`/`AGENTS.md`)**, env/headers/SDK codegen, CLI binary/build scripts, TUI logo/tools/skills/prompts, Desktop App (`ai.codevista.desktop`), codemod `@opencode/*` → `@codevista/*`, **rebrand & build `packages/process-daemon` → `codevista-pty` / `@codevista/pty`**.
- **Phase 3 (T14–T18):** Strip ~35 cloud providers from `packages/ai`, strip 28 cloud plugins + `claude-folder-worker.ts` from `packages/core`/`cli`, remove `models.dev` 9.8 MB snapshot, switch `Ollama`/`vLLM`/`LM Studio` to strict opt-in (`baseURL`-only), empty-state UX + `docs/local-providers.md`.
- **Phase 4 (T19–T22):** Central HTTP/WS egress guard, disable `DynamicProviderPlugin`, disable tunnel/iroh/websearch/CLI & Desktop auto-updaters, remove Sentry in `app` & `desktop` + gate OTLP.
- **Phase 5 (T23–T26):** Delete ~60 unneeded locales, update `app`/`gui-plugins`/`desktop` native i18n & spellcheck, complete 100% `vi.ts` parity, add CLI/TUI `en`/`vi` i18n layer.
- **Phase 6 (T27–T34):** VS Code Extension **Phase A** (T27–T28) + **Phase B Sidebar Chat Webview & IDE Bridge** (T29–T30), offline CLI builds (`linux-x64`, `linux-arm64`, `win32-x64`), offline Desktop installers (`.deb`/`.rpm`/`.AppImage`/NSIS `.exe`), `.vsix` + `SHA256SUMS.txt`, E2E offline smoke tests & bilingual docs.

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| `codevista-pty` (`packages/process-daemon`) needs Rust `1.90+` + `libghostty-vt` for 3 OS targets | High | Build native binaries via CI matrix (Linux `x64`/`arm64`, Windows `x64`); local macOS dev installs Rust or uses workspace build script |
| Cross-building Electron Desktop (`node-pty`, `ffi-rs`, NSIS, fpm) from macOS | High | Use Linux (`x64`/`arm64`) and Windows (`x64`) CI runners or Docker |
| VS Code Webview CSP & auth against local `codevista serve` (`127.0.0.1`) | Medium | Inject local ticket/token safely via extension host; lock CSP to `127.0.0.1` only |
| Dangling `claude-folder-worker.ts` entrypoint after deleting `ClaudeAgentPlugin` | Medium | Explicitly remove from `packages/cli/script/build.ts` in Task 15 |
| Bun version mismatch (`1.3.4` vs `1.4.4`) | High | Upgrade Bun in Task 1 and pin across CI & docs |
| `models-snapshot.ts` fails when providers < `MINIMUM_PROVIDERS` (100) | Medium | Lower floor to `0` and support `{}` snapshot in Task 16 |
| Stale generated SDK after renaming `x-opencode-*` headers | Medium | Run `bun run generate` in `packages/client` immediately in Task 8 |
| Hidden outbound calls (MCP, npm, `electron-updater`, tunnel, Sentry) | High | Remove outbound plugins & update feeds + central egress guard + offline verification |
| Upstream CVE backport friction after broad `@codevista/*` rename | Medium | Isolate codemod into a dedicated commit (Task 12); track `v2.4.5` in `UPSTREAM_VERSION` |
