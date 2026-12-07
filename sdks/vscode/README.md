# CodeVista VS Code Extension (`v2.4.5`)

A local-only, air-gapped Visual Studio Code extension integrating the **CodeVista Agent Workbench**, in-editor AI modalities, native Diff review, 6-tab workspace inspector, Terminal TUI, and ACP support — with zero external network calls and full English/Vietnamese (`en`/`vi`) localization (MIT License).

*(Tiện ích mở rộng Visual Studio Code chạy hoàn toàn nội bộ cho **CodeVista Agent Workbench**, các thao tác AI trực tiếp trong trình soạn thảo, xem Diff gốc, ngăn kiểm tra 6 thẻ, Terminal TUI và ACP — không kết nối Internet, hỗ trợ song ngữ Anh/Việt, giấy phép MIT.)*

---

## English

### Prerequisites & Package Variants
- **Self-contained platform `.vsix` (recommended, zero separate CLI install):** `codevista-2.4.5-<target>.vsix` (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64`) embeds `bin/codevista[.exe]` (with Web UI, ripgrep, 26 offline skills, 12 agents, 29 slash commands, and native `codevista-pty` on CI builds) plus `resources/codevista.schema.json`.
- **Lightweight universal `.vsix` (`codevista-2.4.5.vsix`, ~100 KB):** For hosts where `codevista` CLI or the CodeVista Desktop App is already installed.
- **Smart Binary Discovery Order:** `codevista.binaryPath` → bundled `extension/bin/codevista[.exe]` → Desktop App (`/Applications/CodeVista.app/Contents/Resources/codevista-cli`, `/opt/CodeVista/resources/codevista-cli`, `%LOCALAPPDATA%\Programs\CodeVista\resources\codevista-cli.exe`) → `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin` → `PATH`.

### Capabilities

- **Native Agent Workbench (`codevista.openSidebar` / `codevista.openEditorPanel`):**
  - Open in the **Sidebar** (`Cmd+Alt+C` / `Ctrl+Alt+C`) or as a **Full Agent Tab** (`Cmd+Alt+E` / `Ctrl+Alt+E`), with 1-click toggle back to the Classic Web UI iframe via `codevista.sidebarViewMode` or `codevista.toggleViewMode`.
  - Connects to `codevista serve` exclusively from the Node extension host over authenticated loopback REST + SSE (`CODEVISTA_SERVER_PASSWORD` is never exposed to the webview; strict nonce CSP, `connect-src 'none'`, zero external CDNs).
- **Smart Composer & CLI Parity:**
  - **`/` Slash Commands:** Server commands (`/plan`, `/grill-me`, `/learn`, `/boost`, `/teamwork`, `/schedule`, `/gate`, `/skills`, `/agents`, `/goal`, `/workflow`, plus 10 SDLC commands) and instant local commands (`/clear`, `/compact`, `/fork`, `/revert`, `/export`, `/models`, `/mcp`, `/status`, `/help`).
  - **`@` Context Mentions:** Attach workspace files, folders, active selection, diagnostics, git diff, skills, and agents.
  - **Images & Shell:** Drag-and-drop or paste image attachments (`png`/`jpeg`/`webp`/`gif` `<= 20 MB`; SVG rejected) and run quick commands with `!cmd`.
  - **Controls:** Inline Agent, Model, and Approval Policy pill selectors (`semi-auto`, `step`, `auto`) plus a live context usage meter.
- **6-Tab Auxiliary Inspector Drawer:**
  1. **Changes:** Session + VCS git diff inspection, revert, and commit actions.
  2. **Tasks:** Active subagents and background jobs.
  3. **Artifacts:** Generated reports, previews, and workspace outputs.
  4. **Skills & Agents:** Browse all 26 offline embedded skills and 12 agents.
  5. **MCP Servers:** Connect and disconnect local MCP servers.
  6. **Schedule & Quality Gate:** Cron automations, 4 read-only maintenance presets, 1-click offline `codevista gate --secrets` scan, session stats, and Markdown/JSON export.
- **In-Editor Modalities:**
  - **Inline Edit / Generate (`Cmd+I` / `Ctrl+I`):** Edit a highlighted selection or generate code at the cursor with preset or custom instructions, previewed via native VS Code Diff (`Apply Edit` via undoable `WorkspaceEdit`, `Retry`, `Send to Chat`, `Discard`).
  - **Inline CodeLens (`codevista.enableCodeLens`):** Compact `Explain`, `Refactor`, `Tests`, and `Review` lenses above functions, methods, classes, interfaces, and structs via VS Code's `DocumentSymbolProvider`.
  - **Diagnostic Quick-Fix (`codevista.enableInlineDiagnosticsActions`):** Lightbulb Quick-Fix actions (`CodeVista: Fix with AI`, `CodeVista: Explain error`) on errors and warnings.
  - **Status Bar & Quick Menu (`codevista.showQuickMenu`):** Live server/model/context indicator with quick access to views, workflows, sessions, secret gate, terminal, server restart, and settings.
- **First-Run Auto-Bootstrap & Offline Schema:**
  - Automatically ensures `0755` executable permissions on Unix, injects the CLI directory into the VS Code integrated terminal `PATH` (`environmentVariableCollection`), creates/updates a stable user shim (`~/.local/bin/codevista` on macOS/Linux or `%LOCALAPPDATA%\CodeVista\bin\codevista.cmd` on Windows — never overwriting custom user-installed binaries), initializes missing `~/.config/codevista/codevista.json` (zero idle probing — no providers auto-enabled), `~/.local/share/codevista`, `~/.local/state/codevista`, and `~/.codevista/plan`, and registers offline JSON Schema validation/autocomplete for `codevista.json` / `codevista.jsonc`.
  - Never silently modifies `~/.zshrc`, `~/.bashrc`, or Windows User `PATH`; instead provides 1-click commands: `CodeVista: Install CLI to Shell PATH` (`codevista.installCliToPath`), `CodeVista: Verify / Repair Local Environment` (`codevista.verifyEnvironment`), and `CodeVista: Open Global Config (codevista.json)` (`codevista.openGlobalConfig`).
- **Terminal, Bridge & ACP:** Quick Terminal (`Cmd+Esc` / `Ctrl+Esc`), New Terminal (`Cmd+Shift+Esc` / `Ctrl+Shift+Esc`), safe file/line navigation, diagnostics forwarding (`Cmd+Alt+D` / `Ctrl+Alt+D`), and `codevista acp`.

### Keybindings

| Command | macOS | Windows / Linux | Description |
| --- | --- | --- | --- |
| `codevista.openSidebar` | `Cmd+Alt+C` | `Ctrl+Alt+C` | Open CodeVista Sidebar |
| `codevista.openEditorPanel` | `Cmd+Alt+E` | `Ctrl+Alt+E` | Open Full Agent Tab |
| `codevista.inlineCommand` | `Cmd+I` | `Ctrl+I` | Inline Edit / Generate (`editorTextFocus && !editorReadonly`) |
| `codevista.addFilepathToTerminal` | `Cmd+Alt+K` | `Ctrl+Alt+K` | Send file or selection reference (`@path#start-end`) |
| `codevista.sendDiagnostics` | `Cmd+Alt+D` | `Ctrl+Alt+D` | Send active diagnostics (`editorTextFocus`) |
| `codevista.openTerminal` | `Cmd+Esc` | `Ctrl+Esc` | Focus or open CodeVista Terminal |
| `codevista.openNewTerminal` | `Cmd+Shift+Esc` | `Ctrl+Shift+Esc` | Open a new CodeVista Terminal |

### Settings

| Setting | Default | Description |
| --- | --- | --- |
| `codevista.binaryPath` | `""` | Custom path to the `codevista` CLI binary |
| `codevista.serverUrl` | `""` | Optional local or allowlisted server URL (non-loopback requires `codevista.allowedHosts`) |
| `codevista.configPath` | `""` | Optional config file path (`CODEVISTA_CONFIG`) |
| `codevista.locale` | `"auto"` | Display language (`auto`, `en`, `vi`) |
| `codevista.allowedHosts` | `[]` | Allowed hostnames for non-loopback connections (`CODEVISTA_ALLOWED_HOSTS`) |
| `codevista.defaultMode` | `"sidebar"` | Default presentation and context routing mode (`sidebar` or `terminal`) |
| `codevista.sidebarViewMode` | `"native"` | Sidebar presentation (`native` Agent Workbench or `webui` Classic Web UI iframe) |
| `codevista.approvalPolicy` | `"semi-auto"` | Default tool/workflow approval policy (`semi-auto`, `step`, or `auto`) |
| `codevista.enableCodeLens` | `true` | Show inline `Explain` / `Refactor` / `Tests` / `Review` CodeLenses above symbols |
| `codevista.enableInlineDiagnosticsActions` | `true` | Show lightbulb Quick-Fix AI actions for editor errors and warnings |
| `codevista.autoConfigureEnvironment` | `true` | Auto-initialize `~/.config/codevista/codevista.json`, state dirs, terminal `PATH`, and offline JSON Schema on startup |
| `codevista.autoInstallCliShim` | `true` | Create/update user shim (`~/.local/bin/codevista` or `%LOCALAPPDATA%\CodeVista\bin\codevista.cmd`) without overwriting custom installs |

---

## Tiếng Việt

### Yêu cầu & Các biến thể gói `.vsix`
- **`.vsix` độc lập theo nền tảng (khuyên dùng, không cần cài CLI riêng):** `codevista-2.4.5-<target>.vsix` (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64`) tích hợp sẵn `bin/codevista[.exe]` (gồm Web UI, ripgrep, 26 skill ngoại tuyến, 12 agent, 29 lệnh slash và `codevista-pty` gốc trên bản build CI) cùng `resources/codevista.schema.json`.
- **`.vsix` phổ thông gọn nhẹ (`codevista-2.4.5.vsix`, ~100 KB):** Dành cho máy đã cài sẵn `codevista` CLI hoặc ứng dụng Desktop.
- **Thứ tự tự tìm tệp thực thi:** `codevista.binaryPath` → `extension/bin/codevista[.exe]` tích hợp → Desktop App (`/Applications/CodeVista.app/Contents/Resources/codevista-cli`, `/opt/CodeVista/resources/codevista-cli`, `%LOCALAPPDATA%\Programs\CodeVista\resources\codevista-cli.exe`) → `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin` → `PATH`.

### Tính năng chính

- **Agent Workbench gốc (`codevista.openSidebar` / `codevista.openEditorPanel`):**
  - Mở ở **Thanh bên** (`Cmd+Alt+C` / `Ctrl+Alt+C`) hoặc dưới dạng **Tab Trình soạn thảo đầy đủ** (`Cmd+Alt+E` / `Ctrl+Alt+E`), hỗ trợ chuyển nhanh về Classic Web UI iframe qua `codevista.sidebarViewMode` hoặc `codevista.toggleViewMode`.
  - Kết nối tới `codevista serve` trực tiếp từ Node extension host qua REST + SSE xác thực nội bộ (`CODEVISTA_SERVER_PASSWORD` không bao giờ lộ ra webview; CSP nonce nghiêm ngặt, `connect-src 'none'`, không dùng CDN ngoài).
- **Khung soạn thảo thông minh & tương đương CLI:**
  - **Lệnh `/`:** Hỗ trợ các lệnh máy chủ (`/plan`, `/grill-me`, `/learn`, `/boost`, `/teamwork`, `/schedule`, `/gate`, `/skills`, `/agents`, `/goal`, `/workflow`, cùng 10 lệnh SDLC) và lệnh cục bộ tức thì (`/clear`, `/compact`, `/fork`, `/revert`, `/export`, `/models`, `/mcp`, `/status`, `/help`).
  - **Đính kèm ngữ cảnh `@`:** Đính kèm tệp, thư mục, vùng chọn, chẩn đoán lỗi, git diff, skill và agent.
  - **Ảnh & Shell:** Kéo thả hoặc dán ảnh (`png`/`jpeg`/`webp`/`gif` `<= 20 MB`; từ chối SVG) và chạy nhanh lệnh shell bằng tiền tố `!cmd`.
  - **Điều khiển:** Chọn nhanh Agent, Model, chính sách phê duyệt (`semi-auto`, `step`, `auto`) và thanh đo mức dùng ngữ cảnh trực tiếp.
- **Ngăn kiểm tra 6 thẻ:**
  1. **Thay đổi (Changes):** Diff phiên làm việc & git, hoàn tác (revert) và commit.
  2. **Tác vụ (Tasks):** Subagent và tiến trình nền.
  3. **Sản phẩm (Artifacts):** Báo cáo, bản xem trước và tệp kết quả.
  4. **Kỹ năng & Agent:** 26 skill ngoại tuyến tích hợp và 12 agent.
  5. **Máy chủ MCP:** Kết nối / ngắt kết nối máy chủ MCP cục bộ.
  6. **Lịch trình & Cổng kiểm soát:** Tác vụ cron, 4 mẫu bảo trì chỉ đọc, quét secret `codevista gate --secrets` một chạm, thống kê phiên và xuất Markdown/JSON.
- **Tích hợp trực tiếp trong trình soạn thảo:**
  - **Chỉnh sửa / Sinh mã tại chỗ (`Cmd+I` / `Ctrl+I`):** Sửa vùng chọn hoặc sinh mã tại con trỏ với mẫu sẵn hoặc yêu cầu tùy chỉnh, xem trước bằng Diff gốc (`Apply Edit` qua `WorkspaceEdit` hỗ trợ Undo, `Retry`, `Send to Chat`, `Discard`).
  - **CodeLens (`codevista.enableCodeLens`):** Các liên kết `Explain`, `Refactor`, `Tests`, `Review` trên hàm, phương thức, lớp và interface qua `DocumentSymbolProvider`.
  - **Sửa lỗi nhanh (`codevista.enableInlineDiagnosticsActions`):** Biểu tượng bóng đèn Quick-Fix (`CodeVista: Fix with AI`, `CodeVista: Explain error`) cho lỗi và cảnh báo.
  - **Thanh trạng thái & Menu nhanh (`codevista.showQuickMenu`):** Hiển thị trạng thái máy chủ, model, % ngữ cảnh và mở nhanh mọi chức năng.
- **Tự động khởi tạo môi trường lần đầu & JSON Schema ngoại tuyến:**
  - Tự động cấp quyền thực thi (`0755` trên Unix), đưa thư mục CLI vào `PATH` của terminal tích hợp VS Code (`environmentVariableCollection`), tạo/cập nhật shim người dùng (`~/.local/bin/codevista` trên macOS/Linux hoặc `%LOCALAPPDATA%\CodeVista\bin\codevista.cmd` trên Windows — không bao giờ ghi đè bản cài tùy chỉnh), khởi tạo `~/.config/codevista/codevista.json` (không tự bật provider/dò cổng), `~/.local/share/codevista`, `~/.local/state/codevista`, `~/.codevista/plan` và bật kiểm tra JSON Schema ngoại tuyến cho `codevista.json` / `codevista.jsonc`.
  - Không âm thầm chỉnh sửa `~/.zshrc`, `~/.bashrc` hay `PATH` hệ thống Windows; cung cấp sẵn các lệnh 1 chạm: `CodeVista: Install CLI to Shell PATH` (`codevista.installCliToPath`), `CodeVista: Verify / Repair Local Environment` (`codevista.verifyEnvironment`) và `CodeVista: Open Global Config (codevista.json)` (`codevista.openGlobalConfig`), cấu hình qua `codevista.autoConfigureEnvironment` và `codevista.autoInstallCliShim` (mặc định `true`).

### Phím tắt & Cài đặt

Xem bảng **Keybindings** và **Settings** ở phần tiếng Anh phía trên (`codevista.sidebarViewMode`, `codevista.approvalPolicy`, `codevista.enableCodeLens`, `codevista.enableInlineDiagnosticsActions` cùng các cài đặt kết nối và ngôn ngữ `en` / `vi`).

---

## Development

1. Open `sdks/vscode` in VS Code (`code sdks/vscode`).
2. Run `bun install` inside `sdks/vscode`.
3. Run `bun run package` to typecheck, lint, and bundle `dist/extension.js`.
4. Run `bun test test/unit.test.ts` to execute unit tests.
5. Press `F5` to launch an Extension Development Host window.
