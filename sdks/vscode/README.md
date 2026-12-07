# CodeVista VS Code Extension

A Visual Studio Code extension that integrates **CodeVista** directly into your editor workflow with a local-only Sidebar Chat, typed IDE Bridge, native Diff viewer, Diagnostics forwarding, Terminal mode, and ACP launch support.
*(Tiện ích mở rộng Visual Studio Code tích hợp trực tiếp **CodeVista** vào quy trình lập trình với khung trò chuyện thanh bên nội bộ, cầu nối IDE có kiểm soát kiểu, trình xem Diff gốc, gửi chẩn đoán, chế độ Terminal và hỗ trợ khởi chạy ACP.)*

---

## English

### Prerequisites
- Install the `codevista` CLI on your `PATH`, place a bundled binary at `bin/codevista`, or configure `codevista.binaryPath` in VS Code settings.

### Features
- **Sidebar Chat (`codevista.openSidebar`)**: Press `Cmd+Alt+C` (macOS) or `Ctrl+Alt+C` (Windows/Linux), or click the **CodeVista** icon in the Activity Bar. Launches a managed local `codevista serve --hostname 127.0.0.1` instance on an ephemeral localhost port with a generated 32-byte server password and strict local-only Webview CSP (zero public internet origins).
- **Quick Terminal (`codevista.openTerminal` / `codevista.openNewTerminal`)**: Press `Cmd+Esc` / `Ctrl+Esc` to focus or open a CodeVista terminal, or `Cmd+Shift+Esc` / `Ctrl+Shift+Esc` for a fresh session.
- **File & Selection References (`codevista.addFilepathToTerminal`)**: Press `Cmd+Alt+K` / `Ctrl+Alt+K` or right-click in the Editor / Explorer to send `@path/to/file#start-end` to the active Sidebar Chat (or fall back to the CodeVista Terminal when `codevista.defaultMode` is `terminal` or the sidebar is closed).
- **Diagnostics Forwarding (`codevista.sendDiagnostics`)**: Press `Cmd+Alt+D` / `Ctrl+Alt+D` or right-click in the Editor to send Error & Warning diagnostics (active file or workspace, capped at 50 items) as a structured Markdown block.
- **Typed IDE Bridge & Native Diff (`codevista.openDiff`)**: Safely opens workspace files at 1-based line/column (blocking path traversal outside the workspace) and renders before/after diffs in VS Code's native `vscode.diff` editor via the readonly `codevista-diff` scheme.
- **Server Control & ACP (`codevista.restartServer` / `codevista.startAcp`)**: Restart the local CodeVista server from the sidebar toolbar or Command Palette, or launch a `codevista acp` session in an integrated terminal.
- **Bilingual UI (EN / VI)**: Automatically follows VS Code's display language or can be pinned via `codevista.locale`.

### Settings
| Setting | Default | Description |
| --- | --- | --- |
| `codevista.binaryPath` | `""` | Custom path to the `codevista` CLI binary |
| `codevista.serverUrl` | `""` | Optional local or allowlisted server URL (non-loopback hosts require `codevista.allowedHosts`) |
| `codevista.configPath` | `""` | Optional config file path (`CODEVISTA_CONFIG`) |
| `codevista.locale` | `"auto"` | Display language (`auto`, `en`, `vi`) |
| `codevista.allowedHosts` | `[]` | Allowed hostnames for non-loopback connections (`CODEVISTA_ALLOWED_HOSTS`) |
| `codevista.defaultMode` | `"sidebar"` | Default presentation and context routing mode (`sidebar` or `terminal`) |

---

## Tiếng Việt

### Yêu cầu
- Cài đặt `codevista` CLI trong `PATH`, đặt tệp thực thi tại `bin/codevista`, hoặc cấu hình `codevista.binaryPath` trong phần cài đặt VS Code.

### Tính năng chính
- **Khung trò chuyện thanh bên (`codevista.openSidebar`)**: Nhấn `Cmd+Alt+C` (macOS) hoặc `Ctrl+Alt+C` (Windows/Linux), hoặc chọn biểu tượng **CodeVista** trên Activity Bar. Tự động khởi chạy máy chủ cục bộ `codevista serve --hostname 127.0.0.1` trên cổng localhost tạm thời với mật khẩu ngẫu nhiên 32-byte và CSP nội bộ nghiêm ngặt (không kết nối ra internet công cộng).
- **Mở nhanh Terminal (`codevista.openTerminal` / `codevista.openNewTerminal`)**: Nhấn `Cmd+Esc` / `Ctrl+Esc` để chuyển sang terminal CodeVista đang mở hoặc tạo mới; nhấn `Cmd+Shift+Esc` / `Ctrl+Shift+Esc` để mở phiên mới.
- **Gửi đường dẫn tệp & vùng chọn (`codevista.addFilepathToTerminal`)**: Nhấn `Cmd+Alt+K` / `Ctrl+Alt+K` hoặc chuột phải trong trình soạn thảo / Explorer để gửi `@duong/dan/tep#dong-bat-dau-ket-thuc` vào thanh bên CodeVista (hoặc tự động chuyển sang Terminal khi `codevista.defaultMode` là `terminal` hoặc thanh bên đang đóng).
- **Gửi chẩn đoán lỗi/cảnh báo (`codevista.sendDiagnostics`)**: Nhấn `Cmd+Alt+D` / `Ctrl+Alt+D` hoặc chuột phải trong trình soạn thảo để gửi danh sách Error & Warning (tệp đang mở hoặc toàn workspace, tối đa 50 mục) dưới dạng khối Markdown.
- **Cầu nối IDE & Diff gốc (`codevista.openDiff`)**: Mở tệp trong workspace tại đúng dòng/cột (chặn path traversal ra ngoài workspace) và hiển thị so sánh trước/sau trực tiếp bằng trình `vscode.diff` gốc qua scheme chỉ đọc `codevista-diff`.
- **Quản lý máy chủ & ACP (`codevista.restartServer` / `codevista.startAcp`)**: Khởi động lại máy chủ cục bộ từ thanh công cụ hoặc Command Palette, hoặc khởi chạy phiên `codevista acp` trong terminal tích hợp.
- **Hỗ trợ song ngữ (EN / VI)**: Tự động theo ngôn ngữ hiển thị của VS Code hoặc chọn cố định qua `codevista.locale`.

### Cài đặt
| Cài đặt | Mặc định | Mô tả |
| --- | --- | --- |
| `codevista.binaryPath` | `""` | Đường dẫn tùy chỉnh tới tệp thực thi `codevista` CLI |
| `codevista.serverUrl` | `""` | URL máy chủ cục bộ hoặc nằm trong `codevista.allowedHosts` |
| `codevista.configPath` | `""` | Đường dẫn tệp cấu hình (`CODEVISTA_CONFIG`) |
| `codevista.locale` | `"auto"` | Ngôn ngữ hiển thị (`auto`, `en`, `vi`) |
| `codevista.allowedHosts` | `[]` | Danh sách host được phép ngoài loopback (`CODEVISTA_ALLOWED_HOSTS`) |
| `codevista.defaultMode` | `"sidebar"` | Chế độ hiển thị và định tuyến ngữ cảnh mặc định (`sidebar` hoặc `terminal`) |

---

## Development

1. Open `sdks/vscode` in VS Code (`code sdks/vscode`).
2. Run `bun install` inside `sdks/vscode`.
3. Run `bun run package` to typecheck, lint, and bundle `dist/extension.js`.
4. Run `bun test test/unit.test.ts` to execute unit tests for pure helpers.
5. Press `F5` to launch an Extension Development Host window.
