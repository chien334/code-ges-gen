# Task List (FINAL): CodeVista Customization (`opencode` v2.4.5 → `codevista`)

> Companion architecture document: `tasks/plan.md`.
> Locked scope: **Baseline `v2.4.5`** | **100% Full Rebrand (`@codevista/*` + `@codevista/pty`)** | **CLI/TUI + Desktop + Web UI + VS Code Extension (Phase A + B)** | **Discovery Option A (`.codevista/` + `.agents/` + `AGENTS.md`, NO `.claude/`/`CLAUDE.md`)** | **Opt-in `Ollama`/`vLLM`/`LM Studio`** | **i18n `en` + `vi` only** | **Targets: `linux-x64`, `linux-arm64`, `win32-x64`**.
> Per `AGENTS.md`: never run `bun test` from repo root — always run tests inside the target package directory.

---

## Phase 0: Toolchain & Baseline

### Task 1: Upgrade Bun to `1.4.4`, prepare Rust `1.90+`, and checkout tag `v2.4.5`
**Description:** Upgrade local Bun from `1.3.4` to `1.4.4` (matching `packageManager` in root `package.json`), fetch tag `v2.4.5`, rename remote `origin` → `upstream`, and create branch `codevista-main` at `v2.4.5`. Document/verify Rust `1.90+` toolchain requirements for building `codevista-pty` (`packages/process-daemon`).

**Acceptance criteria:**
- [ ] `bun --version` outputs `1.4.4`
- [ ] `git remote -v` lists `upstream` pointing to `https://github.com/anomalyco/opencode.git`
- [ ] Active branch is `codevista-main` pointing at tag `v2.4.5`

**Verification:**
- [ ] Manual check: `bun --version && git branch --show-current && git describe --tags --exact-match`

**Dependencies:** None

**Files likely touched:** None (Git & local toolchain)

**Estimated scope:** Small

---

### Task 2: Retain MIT license and add upstream attribution
**Description:** Preserve upstream `LICENSE` verbatim (`Copyright (c) 2025 opencode`). Add `NOTICE` describing the fork and `UPSTREAM_VERSION` recording `v2.4.5` and full commit SHA.

**Acceptance criteria:**
- [ ] `LICENSE` keeps original MIT notice verbatim
- [ ] `NOTICE` attributes `anomalyco/opencode` clearly
- [ ] `UPSTREAM_VERSION` contains `v2.4.5` and commit hash

**Verification:**
- [ ] Manual check: inspect `LICENSE`, `NOTICE`, `UPSTREAM_VERSION`

**Dependencies:** Task 1

**Files likely touched:** `LICENSE`, `NOTICE` (new), `UPSTREAM_VERSION` (new)

**Estimated scope:** XS

---

### Task 3: Install dependencies and verify baseline build
**Description:** Run `bun install` on unmodified `v2.4.5` and verify baseline typechecks (`core`, `cli`, `app`, `desktop`) plus a single-platform CLI build before making any modifications.

**Acceptance criteria:**
- [ ] `bun install` exits 0
- [ ] Typechecks pass for `packages/core`, `packages/cli`, `packages/app`, `packages/desktop`
- [ ] Single-platform CLI build succeeds

**Verification:**
- [ ] `bun --cwd packages/core run typecheck && bun --cwd packages/cli run typecheck && bun --cwd packages/desktop run typecheck`
- [ ] `bun --cwd packages/cli run build -- --single --skip-web-ui --skip-install`

**Dependencies:** Task 1

**Files likely touched:** None (verification)

**Estimated scope:** Small

---

## Checkpoint 0: After Tasks 1–3
- [ ] `bun@1.4.4` active on tag `v2.4.5` (`codevista-main`)
- [ ] Baseline typechecks and CLI build green before edits

---

## Phase 1: Prune Unused Monorepo Workspaces

### Task 4: Remove unused workspaces and dev-only `vite-plugin-opencode`
**Description:** Delete `services/`, `packages/cli-rs`, `packages/data`, `packages/plugins/figma`, `packages/lab`, `packages/nav-menus`, `salesforce/`, `nix/`, `flake.nix`, `flake.lock`, `screenshot-uk.png`. **Keep** `packages/desktop`, `packages/app`, `packages/gui-plugins`, `packages/ui`, `packages/session-ui`, `packages/locale`, `packages/process-daemon`, and desktop patches `app-builder-lib` + `electron-updater`. Remove dev-only `@brendonovich/vite-plugin-opencode` (`packages/desktop/script/picker.ts`, `picker.test.ts`, `pickerPlugin()` call in `electron.vite.config.ts`, and its patch file).

**Acceptance criteria:**
- [ ] All non-scope directories removed; `desktop`, `app`, `gui-plugins`, `ui`, `session-ui`, `locale`, `process-daemon`, `sdks/vscode` retained
- [ ] `@brendonovich/vite-plugin-opencode` and `script/picker.ts` cleanly removed from `packages/desktop` and `patches/`

**Verification:**
- [ ] `git status --short` shows only intended removals/edits

**Dependencies:** Checkpoint 0

**Files likely touched:** Deleted dirs + `packages/desktop/{package.json,electron.vite.config.ts,script/picker.ts,script/picker.test.ts}`

**Estimated scope:** Medium

---

### Task 5: Clean root `package.json`, `turbo.json`, and CI workflows
**Description:** Update root `package.json` (`workspaces.packages`, remove `dev:site`, `sso`, and removed patch entry; keep `dev:desktop`, `dev:web`), clean `turbo.json`, and remove/disable upstream public `.github/workflows`.

**Acceptance criteria:**
- [ ] Root `package.json` and `turbo.json` have zero dangling references to removed workspaces or patches
- [ ] `dev:desktop` and `dev:web` scripts remain functional
- [ ] Public upstream release workflows removed/disabled

**Verification:**
- [ ] JSON validity check on `package.json` and `turbo.json`

**Dependencies:** Task 4

**Files likely touched:** `package.json`, `turbo.json`, `.github/workflows/*`

**Estimated scope:** Small

---

### Task 6: Refresh `bun.lock` and verify pruned workspace graph
**Description:** Run `bun install` to prune unused lockfile entries and execute `bun run check` to confirm zero broken imports across all kept packages (including `desktop` and `app`).

**Acceptance criteria:**
- [ ] `bun install` succeeds cleanly
- [ ] `bun run check` passes with zero unresolved workspace imports
- [ ] `opencode` match count drops by ~69% vs initial 97,761 baseline

**Verification:**
- [ ] `bun run check`

**Dependencies:** Task 5

**Files likely touched:** `bun.lock`

**Estimated scope:** Small

---

## Checkpoint 1: After Tasks 4–6
- [ ] `bun run check` green across all kept workspaces
- [ ] Focused tests in `core`, `cli`, `desktop` pass

---

## Phase 2: Full 100% Rebrand to CodeVista

### Task 7: Rebrand XDG paths, config discovery (Option A), and SQLite DB name
**Description:** Update `Global` (`app = "codevista"`), `ConfigDiscovery` (`codevista.json`, `codevista.jsonc`, `.codevista/`, system dirs `/etc/codevista`, `/Library/Application Support/codevista`, `%ProgramData%\codevista`, macOS MDM plist `ai.codevista.managed.plist`), and `databasePath` (`codevista.db`). Implement **Option A**: keep `.agents/` and `AGENTS.md`, **remove all `.claude/` and `CLAUDE.md` discovery** in `discovery.ts`, `config/plugin/skill.ts`, `config/plugin/instruction.ts`, and `instruction-discovery.ts`.

**Acceptance criteria:**
- [ ] Default XDG paths resolve to `*/codevista` and DB defaults to `codevista.db`
- [ ] Config/skill/instruction discovery reads `.codevista/`, `codevista.json{,c}`, `.agents/`, and `AGENTS.md`
- [ ] `.claude/` and `CLAUDE.md` (both global and project-level) are ignored and removed from discovery

**Verification:**
- [ ] `bun --cwd packages/util test` and config/instruction/skill discovery tests in `packages/core`

**Dependencies:** Checkpoint 1

**Files likely touched:**
- `packages/util/src/global.ts`
- `packages/core/src/config/{discovery.ts,plugin/skill.ts,plugin/instruction.ts}`
- `packages/core/src/instruction-discovery.ts`
- `packages/cli/src/{database-path.ts,config/schema.ts}`

**Estimated scope:** Medium

---

### Task 8: Rename env vars, HTTP headers, cookies, metrics, and regenerate SDK client
**Description:** Rename `OPENCODE_*` → `CODEVISTA_*`, `x-opencode-*` → `x-codevista-*`, MCP `_meta` `ai.opencode/*` → `ai.codevista/*`, cookie `oc_locale` → `cv_locale`, deep-link `opencode://` → `codevista://`, and metric names `opencode_*` → `codevista_*`. Run `bun run generate` in `packages/client` immediately afterward.

**Acceptance criteria:**
- [ ] Zero `OPENCODE_*` or `x-opencode-*` left in `src/`
- [ ] `packages/client` regenerated cleanly via `bun run generate`

**Verification:**
- [ ] `bun --cwd packages/client run generate && bun --cwd packages/protocol test && bun --cwd packages/server test`

**Dependencies:** Task 7

**Files likely touched:** `packages/{schema,protocol,server,client}/src/**`, `packages/cli/src/{version,env}.ts`

**Estimated scope:** Medium

---

### Task 9: Rebrand CLI binary, wrappers, and build/pack scripts
**Description:** Rename `packages/cli/bin/opencode.cjs` → `codevista.cjs` (drop `opencode2`), update `packages/cli/package.json` `bin`, update `commands.ts` root command & descriptions, set `binary = "codevista"` and `--user-agent=codevista/${channel}/${version}/cli` in `build.ts`, `build-node.ts`, `pack.ts`, and root `install` script.

**Acceptance criteria:**
- [ ] Built binary is `codevista` (`codevista.exe` on Windows)
- [ ] `codevista --help` prints `codevista` / `CodeVista` with zero `opencode` strings
- [ ] Embedded `execArgv` sets `--user-agent=codevista/...`

**Verification:**
- [ ] `bun --cwd packages/cli run build -- --single --skip-web-ui --skip-install`

**Dependencies:** Task 8

**Files likely touched:** `packages/cli/{package.json,bin/codevista.cjs,src/commands/commands.ts,script/build.ts,script/build-node.ts,script/pack.ts}`

**Estimated scope:** Medium

---

### Task 10: Rebrand TUI ASCII logo, identity marks, built-in tools, skills, and system prompts
**Description:** Replace `OPENCODE` ASCII art in `packages/tui/src/logo.ts` with `CODEVISTA`, replace SVG/PNG assets in `packages/identity/`, rename `OpenCodeTools` → `CodeVistaTools`, rename `packages/core/src/plugin/skill/opencode*` → `codevista*`, and rewrite `packages/core/src/plugin/system-prompt/*.txt`, `agent.ts`, `command/initialize.txt`.

**Acceptance criteria:**
- [ ] TUI logo renders `CODEVISTA` cleanly across wide/narrow/compact terminal widths
- [ ] Zero `opencode` mentions in system prompts, built-in skills, command templates, or tool descriptions

**Verification:**
- [ ] `bun --cwd packages/tui test` + grep check on `packages/core/src/plugin/{system-prompt,skill,command,agent.ts}`

**Dependencies:** Task 8

**Files likely touched:** `packages/tui/src/logo.ts`, `packages/identity/*`, `packages/core/src/{tool/plugin/codevista.ts,plugin/skill/codevista*,plugin/system-prompt/*.txt}`

**Estimated scope:** Medium

---

### Task 11: Rebrand Electron Desktop App (`packages/desktop`)
**Description:** Rebrand `packages/desktop`: `package.json`, `electron-builder.config.ts` (`appId: ai.codevista.desktop` / `.dev` / `.beta`, `productName: "CodeVista"`, `rpm.packageName: "codevista"`, Linux `.desktop` & `metainfo.xml`), `src/main/{identity,paths,constants}.ts`, `deep-links/`, `windows/{scheme,headers}.ts`, `native/{install-cli,menu}.ts`, sidecar CLI invocation (`codevista`), `resources/linux/codevista-desktop.desktop`, `resources/windows/installer.nsh`, and `icons/{dev,beta,prod}/`.

**Acceptance criteria:**
- [ ] AppID is `ai.codevista.desktop` (`.dev`/`.beta`), `productName` is `CodeVista`, deep link is `codevista://`
- [ ] Sidecar launches and monitors `codevista` binary

**Verification:**
- [ ] `bun --cwd packages/desktop test && bun --cwd packages/desktop run typecheck && bun run lint:changed`

**Dependencies:** Tasks 8–9

**Files likely touched:** `packages/desktop/{package.json,electron-builder.config.ts,src/main/**,resources/**,icons/**}`

**Estimated scope:** Medium

---

### Task 12: Codemod internal workspace scope `@opencode/*` → `@codevista/*` (Option B1)
**Description:** Run an automated, reproducible codemod script in its own dedicated commit renaming every internal workspace package name, `workspace:*` dependency, TypeScript import, Effect `Context.Service` tag, and `tsconfig` path from `@opencode/*` to `@codevista/*` (and coordinate `@opencode/pty` → `@codevista/pty` with Task 13).

**Acceptance criteria:**
- [ ] Every workspace package uses `@codevista/*`
- [ ] Dedicated isolated commit for maintainability and audit trail

**Verification:**
- [ ] `bun install && bun run check`

**Dependencies:** Tasks 7–11

**Files likely touched:** All kept `packages/*/package.json` and TypeScript imports (scripted codemod)

**Estimated scope:** Large (automated codemod; single commit)

---

### Task 13: Rebrand and build `packages/process-daemon` (`opencode-pty` → `codevista-pty` / `@codevista/pty`)
**Description:** Rename Rust crate in `packages/process-daemon/Cargo.toml` (`name = "codevista-pty"`), update default runtime state directory from `~/.local/state/opencode/pty` to `~/.local/state/codevista/pty`, rename npm wrapper `packages/process-daemon/npm/package.json` → `@codevista/pty` (`@codevista/pty-<platform>-<arch>[-libc]`), rename `packages/cli/script/opencode-pty.ts` → `codevista-pty.ts`, and configure Rust `1.90+` + `libghostty-vt` builds for `linux-x64`, `linux-arm64`, `win32-x64` (plus host dev binary).

**Acceptance criteria:**
- [ ] Zero `@opencode/pty` or `opencode-pty` references remain in `package.json`, `bun.lock`, Rust crate, or CLI build scripts
- [ ] Default runtime directory resolves to `${XDG_STATE_HOME:-~/.local/state}/codevista/pty`
- [ ] `codevista-pty` builds and passes daemon ownership/handoff tests; CI build workflow defined for `linux-x64`, `linux-arm64`, `win32-x64`

**Verification:**
- [ ] `cargo test` in `packages/process-daemon` (requires Rust `1.90+`)
- [ ] `git grep -i '@opencode/'` returns **0 matches** across entire repo

**Dependencies:** Task 12

**Files likely touched:**
- `packages/process-daemon/{Cargo.toml,src/**,npm/package.json,npm/bin/codevista-pty.js,script/**}`
- `packages/cli/script/{codevista-pty.ts,build.ts,stage-windows-helpers.ts}`
- `packages/{core,server,cli}/package.json`

**Estimated scope:** Medium–Large (native Rust build for 3 targets)

---

## Checkpoint 2: After Tasks 7–13
- [ ] `bun run check && bun run lint:changed` pass cleanly
- [ ] `git grep -i '@opencode/'` = 0 hits; zero user-facing `opencode` strings across CLI, TUI, Web UI, Desktop, DB, config, headers, User-Agent, and PTY daemon
- [ ] Stakeholder review before Phase 3

---

## Phase 3: Strip Cloud / OpenLLM Providers & Local-Only Provider Core

### Task 14: Strip cloud providers and unused protocols from `packages/ai`
**Description:** Delete ~35 cloud provider modules under `packages/ai/src/providers/` (keep only `openai-compatible`, `openai-compatible-responses`, `anthropic-compatible`, `index.ts`), remove unused cloud/media protocols, cloud catalog JSONs, and recorded cloud fixtures. Drop `@aws-sdk/credential-providers`, `@smithy/*`, `aws4fetch`, `google-auth-library`.

**Acceptance criteria:**
- [ ] `packages/ai/src/providers/index.ts` exports solely `Provider`, `openaiCompatible`, `openaiCompatibleResponses`, `anthropicCompatible`
- [ ] Cloud SDK dependencies removed from `packages/ai/package.json`

**Verification:**
- [ ] `bun --cwd packages/ai test && bun --cwd packages/ai run typecheck`

**Dependencies:** Checkpoint 2

**Files likely touched:** `packages/ai/{package.json,src/providers/**,src/protocols/**,test/provider/**}`

**Estimated scope:** Medium

---

### Task 15: Strip cloud provider plugins from `packages/core` and remove `claude-folder-worker.ts`
**Description:** Delete all 28 cloud provider plugins from `packages/core/src/plugin/provider/` (including `claude-agent/`), delete `packages/core/src/github-copilot/` and `packages/core/src/modal/`, remove `packages/cli/src/claude-folder-worker.ts` and drop it from `entrypoints` in `packages/cli/script/build.ts`, shrink `builtins` in `provider.ts` & `aisdk-native.ts`, remove `OpencodePlugin` from `guarded` in `internal.ts`, and remove `gitlab-ai-provider` & `@anthropic-ai/claude-agent-sdk`.

**Acceptance criteria:**
- [ ] `Provider.builtinPackages` contains only `@codevista/ai/providers/openai-compatible*` and `anthropic-compatible`
- [ ] `PluginInternal.guarded` contains only `ConfigPolicyPlugin.Plugin.id`
- [ ] `claude-folder-worker.ts` deleted and removed from `Bun.build` entrypoints

**Verification:**
- [ ] `bun --cwd packages/core run typecheck` + provider/plugin tests in `packages/core`

**Dependencies:** Task 14

**Files likely touched:** `packages/core/{package.json,src/provider.ts,src/aisdk-native.ts,src/plugin/provider.ts,src/plugin/internal.ts}`, `packages/cli/{src/claude-folder-worker.ts,script/build.ts}`

**Estimated scope:** Medium

---

### Task 16: Remove `models.dev` snapshot (9.8 MB) and online fetch
**Description:** Delete `packages/core/src/models-dev/snapshot.txt`, unregister `ModelsDevPlugin` (or return `{}` with zero network fetch), lower `MINIMUM_PROVIDERS = 100` → `0` in `packages/core/script/models-snapshot.ts`, and support optional local JSON catalog via `CODEVISTA_MODELS_PATH`.

**Acceptance criteria:**
- [ ] 9.8 MB `snapshot.txt` removed / replaced with `{}`
- [ ] Zero `models.opencode.ai` or `models.dev` fetch calls remain in `src/`
- [ ] Offline CLI build succeeds without network catalog fetch

**Verification:**
- [ ] `bun --cwd packages/cli run build -- --single --skip-web-ui --skip-install`

**Dependencies:** Task 15

**Files likely touched:** `packages/core/src/{models-dev.ts,models-dev/*,plugin/models-dev.ts}`, `packages/core/script/models-snapshot.ts`

**Estimated scope:** Medium

---

### Task 17: Convert `Ollama`, `vLLM`, and `LM Studio` plugins to strict opt-in (`baseURL`-only)
**Description:** Rename plugin IDs `opencode.provider.*` → `codevista.provider.*` and update `createLocalProviderPlugin` in `packages/core/src/plugin/provider/local.ts` so **no default `origin` is polled automatically** — each local plugin activates and polls **only when `providers.<id>.settings.baseURL` is explicitly defined in `codevista.json`**.

**Acceptance criteria:**
- [ ] With empty `codevista.json`, startup lists 0 providers and sends 0 HTTP probes to localhost ports `11434`, `8000`, `1234`
- [ ] Configuring `providers.ollama.settings.baseURL` (or `vllm` / `lmstudio`) immediately activates background model discovery
- [ ] Generic `openai-compatible` / `anthropic-compatible` providers continue working via `ConfigProviderPlugin`

**Verification:**
- [ ] Local provider unit tests in `packages/core` verify both zero-probe default and explicit `baseURL` discovery

**Dependencies:** Task 15

**Files likely touched:** `packages/core/src/plugin/provider/{local,ollama,vllm,lmstudio}.ts`

**Estimated scope:** Small

---

### Task 18: Update empty-state UX (CLI/TUI/Web/Desktop) and write local provider guide
**Description:** Handle zero-provider state cleanly in CLI (`codevista models`, `codevista run`, `codevista auth`), TUI dialogs, Web UI (`packages/app/src/providers`), and Desktop onboarding (`packages/desktop/src/main/lifecycle/onboarding*`). Remove OpenCode Go upsell (`go-upsell-art.ts`) and cloud login flows. Export local `codevista.schema.json` and author `docs/local-providers.md`.

**Acceptance criteria:**
- [ ] Booting CLI, Web UI, or Desktop with empty config displays clear bilingual setup guidance (no crashes or cloud prompts)
- [ ] `docs/local-providers.md` documents verified `codevista.json` configs (Ollama, vLLM, LM Studio, llama.cpp, LiteLLM gateway, mTLS)

**Verification:**
- [ ] Typechecks pass across `tui`, `cli`, `app`, `desktop`; manual empty-config boot verified

**Dependencies:** Tasks 16–17

**Files likely touched:** `packages/tui/src/component/{go-upsell-art.ts,dialog-*.tsx}`, `packages/app/src/providers/**`, `packages/cli/src/commands/handlers/models.ts`, `docs/local-providers.md` (new)

**Estimated scope:** Medium

---

## Checkpoint 3: After Tasks 14–18
- [ ] Zero cloud providers bundled; 9.8 MB snapshot gone; zero idle localhost port polling
- [ ] Chat + streaming + tool calling verified end-to-end against local mock OpenAI-compatible server (`http://127.0.0.1:<port>/v1`)

---

## Phase 4: Local-Only & Air-Gap Hardening

### Task 19: Implement central HTTP & WebSocket egress guard
**Description:** Add outbound host/IP validation middleware in `packages/core/src/effect/app-node-platform.ts` (`HttpClient`) and `packages/core/src/session/model-transport.ts` (WebSocket handshakes). Default allowlist permits solely loopback (`localhost`, `127.0.0.1`, `::1`); extend via `CODEVISTA_ALLOWED_HOSTS` or `codevista.json` (`network.allowedHosts` hostnames/CIDRs). Block cross-host redirects leaving the allowlist and IPv4-mapped IPv6 bypasses (`::ffff:`).

**Acceptance criteria:**
- [ ] Requests to non-allowlisted hosts/IPs fail immediately with a typed local-only policy error
- [ ] Loopback and configured LAN CIDRs/hosts succeed; redirect & `::ffff:` bypasses blocked

**Verification:**
- [ ] `packages/core/test/egress-guard.test.ts` passes

**Dependencies:** Checkpoint 3

**Files likely touched:** `packages/core/src/effect/{egress-guard.ts,app-node-platform.ts}`, `packages/core/src/session/model-transport.ts`, `packages/schema/src/config/`, `packages/core/test/egress-guard.test.ts`

**Estimated scope:** Medium

---

### Task 20: Disable `DynamicProviderPlugin` runtime npm downloads
**Description:** Unregister `DynamicProviderPlugin` from `packages/core/src/plugin/internal.ts` and block `Provider.loadPackage` from executing `npm install` against public registries in default local-only mode.

**Acceptance criteria:**
- [ ] Unknown provider package fails fast with clear local-only error without calling `Npm.Service`
- [ ] Built-in compatible adapters load fully offline

**Verification:**
- [ ] Unit test verifying `Npm.Service` is never invoked

**Dependencies:** Task 19

**Files likely touched:** `packages/core/src/{plugin/internal.ts,plugin/provider/dynamic.ts,provider.ts}`

**Estimated scope:** Small

---

### Task 21: Disable tunnel, P2P Iroh, web search/fetch, CLI & Desktop auto-updaters
**Description:** Remove `@opentunnel/client` (`RemoteTunnel`), disable `@number0/iroh`, unregister `WebSearchPlugins`, `WebFetchTool`, `WellKnownPlugin`, and `BrowserTunnelGateway` in `internal.ts`. Disable background auto-updates in both CLI (`packages/cli/src/services/updater.ts`) and Desktop (`packages/desktop/electron-builder.config.ts` — strip `https://opencode.ai/update/api/...` feed; disable `electron-updater` unless allowlisted internal feed URL is provided).

**Acceptance criteria:**
- [ ] `@opentunnel/client` and `@number0/iroh*` removed
- [ ] Neither CLI nor Desktop contacts external registries/update servers by default

**Verification:**
- [ ] `updater.test.ts` & `electron-builder.config.test.ts` pass

**Dependencies:** Task 19

**Files likely touched:** `packages/{cli,core}/package.json`, `packages/cli/{script/build.ts,src/services/remote-tunnel.ts,src/services/updater.ts}`, `packages/core/src/plugin/internal.ts`, `packages/desktop/electron-builder.config.ts`

**Estimated scope:** Medium

---

### Task 22: Remove Sentry from `packages/app` & `packages/desktop` and gate OTLP
**Description:** Remove `@sentry/solid` and `@sentry/vite-plugin` from root catalog, `packages/app`, and `packages/desktop` (including `src/renderer/startup/sentry.ts`, `electron.vite.config.ts`, `resources/windows/installer.nsh`). Tighten CSP in `packages/cli/src/services/web-ui.ts` & Desktop window headers, and gate `Observability` OTLP exporter to the egress allowlist.

**Acceptance criteria:**
- [ ] Zero `@sentry/*` dependencies, imports, or source map uploads remain
- [ ] OTLP defaults to local file logs only; non-allowlisted endpoints skipped
- [ ] Web UI & Desktop CSP block external `https:` connections by default

**Verification:**
- [ ] `git grep -i sentry` returns 0 hits in `src/` and configs; error/security tests pass

**Dependencies:** Task 19

**Files likely touched:** `packages/app/**`, `packages/desktop/**`, `packages/util/src/observability.ts`, `packages/cli/src/services/web-ui.ts`

**Estimated scope:** Medium

---

## Checkpoint 4: After Tasks 19–22
- [ ] Egress guard tests pass
- [ ] Offline air-gap test (network disabled): CLI, server, TUI, Web UI, Desktop launch with zero public DNS/HTTP attempts

---

## Phase 5: Trim & Complete i18n (`en` + `vi` Only)

### Task 23: Delete unneeded locales and trim `packages/locale` to `["en", "vi"]`
**Description:** Delete all translation files except `en.ts` and `vi.ts` from `packages/app/src/runtime/i18n/`, `packages/ui/src/i18n/`, and `packages/gui-plugins/src/*/i18n/` (>750 files). Keep only `README.md` and `README.vi.md` at root. Update `packages/locale/src/index.ts` (`LOCALES = ["en", "vi"]`, add `"vi"`, drop RTL, cookie `cv_locale`, header `x-codevista-locale`).

**Acceptance criteria:**
- [ ] Only `en.ts` and `vi.ts` remain across every `i18n/` directory
- [ ] `packages/locale` tests pass for `"en"` and `"vi"`

**Verification:**
- [ ] `bun --cwd packages/locale test`

**Dependencies:** Checkpoint 4

**Files likely touched:** `packages/locale/**`, deleted locale files in `app`/`ui`/`gui-plugins`

**Estimated scope:** Medium

---

### Task 24: Update Web UI, `gui-plugins`, and Desktop native locale loaders
**Description:** Restrict `DESKTOP_NATIVE_LOCALES` in `packages/app/src/runtime/i18n/desktop-native.ts` to `["en", "vi"]`, shrink `loaders` and drop `RTL_LOCALES` in `language.tsx`, update dynamic imports in 10 `packages/gui-plugins/src/*/index.ts`, and update `packages/desktop/src/main/native/{translations,spellcheck-languages}.ts`.

**Acceptance criteria:**
- [ ] Language selector in Web UI & Desktop lists solely `English` and `Tiếng Việt`
- [ ] Zero broken dynamic imports referencing deleted locales

**Verification:**
- [ ] `bun --cwd packages/app test` (i18n) & `bun --cwd packages/desktop test` (`spellcheck-languages.test.ts`)

**Dependencies:** Task 23

**Files likely touched:** `packages/app/src/runtime/i18n/{desktop-native.ts,language.tsx}`, `packages/gui-plugins/src/*/index.ts`, `packages/desktop/src/main/native/{translations,spellcheck-languages}.ts`

**Estimated scope:** Medium

---

### Task 25: Complete Vietnamese translations and rebrand `en.ts` / `vi.ts` strings
**Description:** Fill ~355 missing keys in `packages/app/src/runtime/i18n/vi.ts`, ~56 missing keys in `packages/ui/src/i18n/vi.ts`, create `vi.ts` for the 5 `gui-plugins` lacking it (`btw`, `goal`, `microsoft-office`, `pairing`, `sources` — ~82 lines total). Replace all `OpenCode` strings with `CodeVista`. Add `script/check-i18n.ts` key-parity check.

**Acceptance criteria:**
- [ ] 100% key parity between `en.ts` and `vi.ts` everywhere
- [ ] Zero `OpenCode` / `opencode.ai` strings in any `en.ts` or `vi.ts`

**Verification:**
- [ ] `bun script/check-i18n.ts && bun run lint:changed`

**Dependencies:** Task 24

**Files likely touched:** `packages/{app,ui,gui-plugins}/**/i18n/{en,vi}.ts`, `script/check-i18n.ts` (new)

**Estimated scope:** Medium

---

### Task 26: Add lightweight `en`/`vi` i18n layer to CLI and TUI
**Description:** Add flat-dictionary i18n module (`en.ts`, `vi.ts`, `t(key, params)`) for `packages/cli` and `packages/tui`. Resolve locale: `--locale` → `CODEVISTA_LOCALE` → `codevista.json#locale` → `LC_ALL`/`LANG` (`vi*` → `vi`, fallback `en`). Translate primary user-facing surfaces (CLI help/errors, TUI home, empty-provider setup, model/agent picker, permission prompts, status bar, core dialogs).

**Acceptance criteria:**
- [ ] `CODEVISTA_LOCALE=vi codevista --help` outputs Vietnamese; `en` outputs English
- [ ] TUI switches cleanly between `en` and `vi` with correct UTF-8 Vietnamese diacritic alignment

**Verification:**
- [ ] `bun --cwd packages/tui test && bun --cwd packages/cli test && bun script/check-i18n.ts`

**Dependencies:** Task 23

**Files likely touched:** `packages/{cli,tui}/src/i18n/{index,en,vi}.ts` (new), `packages/cli/src/commands/commands.ts`, `packages/tui/src/component/*.tsx`

**Estimated scope:** Medium

---

## Checkpoint 5: After Tasks 23–26
- [ ] `bun script/check-i18n.ts` exits 0 (0 missing keys, 0 `opencode` strings)
- [ ] `en` ↔ `vi` verified across CLI, TUI, Web UI, and Desktop
- [ ] `bun run check && bun run lint:changed` green

---

## Phase 6: VS Code Extension (Phase A + B) & Offline Packaging (`linux-x64`, `linux-arm64`, `win32-x64`)

### Task 27: [VS Code Phase A] Rebrand manifest, commands, keybindings, icons, and menus
**Description:** Rebrand `sdks/vscode/package.json` (`name: "codevista"`, `displayName: "CodeVista"`, internal `publisher`), replace `images/{icon.png,button-dark.svg,button-light.svg}`, rename commands (`codevista.openTerminal`, `codevista.openNewTerminal`, `codevista.addFilepathToTerminal`, `codevista.openSidebar`), set terminal title `CodeVista` and env `CODEVISTA_CALLER=vscode`, add editor & explorer context menus.

**Acceptance criteria:**
- [ ] Zero `opencode` or `sst-dev` strings remain in `sdks/vscode`
- [ ] Terminal commands, shortcuts, and editor/explorer menus function cleanly

**Verification:**
- [ ] `bun --cwd sdks/vscode run package && bun --cwd sdks/vscode run check-types && bun --cwd sdks/vscode run lint`

**Dependencies:** Checkpoint 5

**Files likely touched:** `sdks/vscode/{package.json,README.md,src/extension.ts,images/*}`

**Estimated scope:** Small

---

### Task 28: [VS Code Phase A] Add settings, binary discovery, and `en`/`vi` NLS
**Description:** Add `contributes.configuration` (`codevista.binaryPath`, `codevista.serverUrl`, `codevista.configPath`, `codevista.locale`, `codevista.allowedHosts`, `codevista.defaultMode`: `sidebar` | `terminal`), implement smart binary resolution (setting → bundled binary → `PATH` → localized error with Settings button), and add `package.nls.json`, `package.nls.vi.json`, and `l10n/bundle.l10n.vi.json`.

**Acceptance criteria:**
- [ ] Settings propagate cleanly to both Terminal CLI and Sidebar local server
- [ ] 100% `%key%` placeholder coverage in `package.nls.json` & `package.nls.vi.json`

**Verification:**
- [ ] `bun --cwd sdks/vscode run package` + extension unit tests

**Dependencies:** Task 27

**Files likely touched:** `sdks/vscode/{package.json,package.nls.json,package.nls.vi.json,l10n/bundle.l10n.vi.json,src/config.ts,src/binary.ts}`

**Estimated scope:** Small

---

### Task 29: [VS Code Phase B] Implement Sidebar Chat Webview Panel (`WebviewViewProvider`)
**Description:** Add a `codevista` Activity Bar container & `WebviewViewProvider` (`sdks/vscode/src/sidebar.ts`) plus a local server manager (`sdks/vscode/src/server.ts`) that discovers an active `codevista` background service or spawns `codevista serve --hostname 127.0.0.1` with a private ephemeral password/ticket. Render the built `@codevista/app` UI inside the VS Code Webview with a strict local-only CSP (`connect-src http://127.0.0.1:* ws://127.0.0.1:*`, zero external origins), cleanly tearing down managed processes on deactivate.

**Acceptance criteria:**
- [ ] Clicking the CodeVista Activity Bar icon opens the full `@codevista/app` chat interface in the VS Code sidebar (supporting both `en` and `vi`)
- [ ] Webview reconnects automatically if the local server restarts and cleans up child processes on VS Code exit
- [ ] Webview CSP strictly blocks any external internet resource loads

**Verification:**
- [ ] Extension integration test in `@vscode/test-electron` verifying sidebar activation, server connection, and CSP header
- [ ] Manual check in VS Code Extension Development Host (`en` and `vi`)

**Dependencies:** Task 28

**Files likely touched:**
- `sdks/vscode/package.json` (`viewsContainers`, `views`)
- `sdks/vscode/src/{server.ts,sidebar.ts,extension.ts}`
- `sdks/vscode/esbuild.js`

**Estimated scope:** Medium–Large (split `server.ts` vs `sidebar.ts` during implementation)

---

### Task 30: [VS Code Phase B] Implement IDE Bridge (selection, diagnostics, file open, diff preview, ACP)
**Description:** Add a typed `postMessage` bridge between the VS Code extension host and the Sidebar Webview (plus Terminal fallback): send active editor selection (`@file#start-end`), send active file Diagnostics (Errors/Warnings), open workspace files at target line when clicked in chat, open VS Code's native `vscode.diff` editor for proposed/applied patches, and expose an optional command/entry for `codevista acp`.

**Acceptance criteria:**
- [ ] Sending selection (`Ctrl+Alt+K` / context menu) works in **both** Sidebar mode and Terminal mode
- [ ] Clicking a file link in Sidebar chat opens the file in VS Code at the exact line
- [ ] "View Diff" opens VS Code native side-by-side diff view; sending diagnostics injects structured errors into prompt composer

**Verification:**
- [ ] Unit tests for message protocol & selection/diagnostics serialization
- [ ] Manual check in VS Code Extension Development Host

**Dependencies:** Task 29

**Files likely touched:**
- `sdks/vscode/src/{bridge.ts,diagnostics.ts,diff.ts,sidebar.ts}`
- `packages/app/src/` (small postMessage adapter when hosted inside VS Code Webview)

**Estimated scope:** Medium

---

### Task 31: Package offline CLI binaries (`linux-x64`, `linux-arm64`, `win32-x64`)
**Description:** Build standalone offline `codevista` CLI binaries for `linux-x64`, `linux-arm64`, and `win32-x64` (`codevista.exe`), embedding the built `@codevista/app` Brotli archive, `ripgrep`, and self-built `codevista-pty`.

**Acceptance criteria:**
- [ ] Standalone executables produced for `linux-x64`, `linux-arm64`, `win32-x64`
- [ ] Each boots offline (`codevista --version`, `codevista --help`, `codevista serve`) without downloading anything

**Verification:**
- [ ] `bun script/release-codevista.ts --cli --targets=linux-x64,linux-arm64,win32-x64`

**Dependencies:** Checkpoint 5, Task 13

**Files likely touched:** `script/release-codevista.ts` (new), `packages/cli/script/build.ts`

**Estimated scope:** Medium

---

### Task 32: Package offline Electron Desktop installers (`linux-x64`, `linux-arm64`, `win32-x64`)
**Description:** Build offline Electron Desktop installers bundling `packages/desktop` + matching `codevista` CLI sidecar for `linux-x64` (`.deb`, `.rpm`, `.AppImage`), `linux-arm64` (`.deb`, `.rpm`, `.AppImage`), and `win32-x64` (NSIS `.exe`). Provide internal CI workflow template running on native Linux (`x64`/`arm64`) and Windows (`x64`) runners (handling Rust `codevista-pty`, `@lydell/node-pty`, `ffi-rs`, NSIS, `fpm`).

**Acceptance criteria:**
- [ ] Offline installers emitted for all 3 targets with zero external `publish` or auto-update feeds
- [ ] Installed app shows `CodeVista` branding, `ai.codevista.desktop` appId, `en`/`vi` UI, and local sidecar

**Verification:**
- [ ] Native CI / Docker builds for `linux-x64`, `linux-arm64`, `win32-x64` exit 0

**Dependencies:** Task 31

**Files likely touched:** `packages/desktop/script/{build,pack}.ts`, `.github/workflows/release-codevista.yml` (new)

**Estimated scope:** Medium

---

### Task 33: Package offline VS Code `.vsix` and generate `SHA256SUMS.txt`
**Description:** Package `codevista-<version>.vsix` (both universal requiring `codevista` on `PATH` and optional target-specific `.vsix` bundling `codevista` binary for `linux-x64`, `linux-arm64`, `win32-x64`) via `@vscode/vsce package` and emit `dist/release/SHA256SUMS.txt`.

**Acceptance criteria:**
- [ ] `.vsix` installs cleanly offline via `code --install-extension`
- [ ] `SHA256SUMS.txt` covers every CLI binary, Desktop installer, and `.vsix`

**Verification:**
- [ ] `shasum -a 256 -c dist/release/SHA256SUMS.txt`

**Dependencies:** Tasks 30, 31, 32

**Files likely touched:** `sdks/vscode/{script/release,.vscodeignore}`, `script/release-codevista.ts`

**Estimated scope:** Small

---

### Task 34: Execute offline E2E smoke suite and finalize bilingual docs
**Description:** Rewrite `README.md` (`en`) and `README.vi.md` (`vi`) covering CLI, Desktop App, and VS Code Extension (Terminal + Sidebar Webview) offline setup, air-gap policy, `en`/`vi` switching, MIT attribution, and attaching local LLMs (`docs/local-providers.md`). Execute the complete E2E smoke checklist offline against a local mock OpenAI-compatible server.

**Acceptance criteria:**
- [ ] Bilingual docs (`README.md`, `README.vi.md`, `docs/local-providers.md`, `docs/offline-install.md`) complete and verified
- [ ] Offline smoke checklist passes across CLI/TUI, Web UI, Desktop, and VS Code (Phase A + B) with zero outbound internet traffic
- [ ] Final audit grep shows zero `@opencode/` packages and zero leaked `opencode` branding in user-facing surfaces

**Verification:**
- [ ] `bun run check && bun run lint:changed`
- [ ] Completed `docs/smoke-checklist.md`

**Dependencies:** Task 33

**Files likely touched:** `README.md`, `README.vi.md`, `docs/{offline-install,smoke-checklist}.md` (new)

**Estimated scope:** Medium

---

## Checkpoint 6 (Release Gate): After Tasks 27–34
- [ ] All 34 tasks & acceptance criteria met
- [ ] Clean-machine offline installs verified for `linux-x64`, `linux-arm64`, `win32-x64`
- [ ] Zero public network connections observed
- [ ] Ready for internal security/compliance sign-off and rollout
