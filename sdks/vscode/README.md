# CodeVista VS Code Extension

A Visual Studio Code extension that integrates **CodeVista** directly into your editor workflow.
*(Tiện ích mở rộng Visual Studio Code tích hợp trực tiếp **CodeVista** vào quy trình lập trình của bạn.)*

---

## English

### Prerequisites
- Install the `codevista` CLI on your `PATH`, place a bundled binary at `bin/codevista`, or configure `codevista.binaryPath` in VS Code settings.

### Features
- **Quick Launch**: Press `Cmd+Esc` (macOS) or `Ctrl+Esc` (Windows/Linux) to focus an existing CodeVista terminal or open a new one.
- **New Session**: Press `Cmd+Shift+Esc` / `Ctrl+Shift+Esc` or click the **CV** button in the editor title bar to launch a fresh CodeVista terminal.
- **File & Line References**: Press `Cmd+Alt+K` / `Ctrl+Alt+K` or right-click in the Editor / Explorer to insert `@path/to/file#start-end` into the CodeVista terminal.
- **Bilingual UI (EN / VI)**: Automatically follows VS Code's display language or can be pinned via `codevista.locale`.

### Settings
| Setting | Default | Description |
| --- | --- | --- |
| `codevista.binaryPath` | `""` | Custom path to the `codevista` CLI binary |
| `codevista.serverUrl` | `""` | Optional server URL passed via `--server` |
| `codevista.configPath` | `""` | Optional config file path (`CODEVISTA_CONFIG`) |
| `codevista.locale` | `"auto"` | Display language (`auto`, `en`, `vi`) |
| `codevista.allowedHosts` | `[]` | Allowed hostnames (`CODEVISTA_ALLOWED_HOSTS`) |
| `codevista.defaultMode` | `"sidebar"` | Launch placement (`sidebar` or `terminal`) |

---

## Tiếng Việt

### Yêu cầu
- Cài đặt `codevista` CLI trong `PATH`, đặt tệp thực thi tại `bin/codevista`, hoặc cấu hình `codevista.binaryPath` trong phần cài đặt VS Code.

### Tính năng chính
- **Mở nhanh**: Nhấn `Cmd+Esc` (macOS) hoặc `Ctrl+Esc` (Windows/Linux) để chuyển sang terminal CodeVista đang mở hoặc tạo phiên mới.
- **Tạo phiên mới**: Nhấn `Cmd+Shift+Esc` / `Ctrl+Shift+Esc` hoặc nhấn biểu tượng **CV** trên thanh tiêu đề trình soạn thảo.
- **Chèn đường dẫn tệp**: Nhấn `Cmd+Alt+K` / `Ctrl+Alt+K` hoặc chuột phải trong trình soạn thảo / Explorer để chèn `@duong/dan/tep#dong-bat-dau-ket-thuc` vào terminal CodeVista.
- **Hỗ trợ song ngữ (EN / VI)**: Tự động theo ngôn ngữ hiển thị của VS Code hoặc chọn cố định qua `codevista.locale`.

---

## Development

1. Open `sdks/vscode` in VS Code (`code sdks/vscode`).
2. Run `bun install` inside `sdks/vscode`.
3. Run `bun run package` to typecheck, lint, and bundle `dist/extension.js`.
4. Press `F5` to launch an Extension Development Host window.
