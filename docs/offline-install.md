# Offline & Air-Gapped Installation / Cài đặt Offline (Air-Gapped)

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### Supported Target Platforms

CodeVista offline release bundles are built for:

- `linux-x64` (x86_64 Linux — CLI binary, `.deb`, `.rpm`, `.AppImage`)
- `linux-arm64` (ARM64/aarch64 Linux — CLI binary, `.deb`, `.rpm`, `.AppImage`)
- `win32-x64` (64-bit Windows — `codevista.exe`, NSIS `.exe` installer)
- Cross-platform VS Code Extension (`codevista-2.4.5.vsix`)

---

### 1. Verify Bundle Integrity (`SHA256SUMS.txt`)

Before installing any artifact in an air-gapped environment, verify its SHA-256 checksum against `SHA256SUMS.txt` from the release media.

**Linux (`linux-x64` / `linux-arm64`):**

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

**Windows (PowerShell):**

```powershell
Get-FileHash .\codevista-win32-x64.exe -Algorithm SHA256
# Compare the Hash output with the matching entry in SHA256SUMS.txt
Get-Content .\SHA256SUMS.txt | Select-String "codevista-win32-x64.exe"
```

---

### 2. Standalone CLI Binary (`codevista` / `codevista.exe`)

#### Linux (`linux-x64` / `linux-arm64`)

```bash
# Example for linux-x64 (substitute linux-arm64 on ARM64 hosts)
tar -xzf codevista-linux-x64.tar.gz
sudo install -m 0755 codevista /usr/local/bin/codevista
codevista --version
```

If you prefer a user-local install without `sudo`:

```bash
mkdir -p "$HOME/.local/bin"
install -m 0755 codevista "$HOME/.local/bin/codevista"
export PATH="$HOME/.local/bin:$PATH"
```

#### Windows (`win32-x64`)

```powershell
New-Item -ItemType Directory -Force -Path "$env:LOCALAPPDATA\CodeVista\bin" | Out-Null
Copy-Item .\codevista.exe "$env:LOCALAPPDATA\CodeVista\bin\codevista.exe"

# Add to user PATH (restart terminal afterward)
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*CodeVista\bin*") {
  [Environment]::SetEnvironmentVariable("Path", "$userPath;$env:LOCALAPPDATA\CodeVista\bin", "User")
}

codevista.exe --version
```

#### XDG Data & Configuration Paths

CodeVista follows XDG Base Directory conventions on Linux (and corresponding `%APPDATA%` / `%LOCALAPPDATA%` directories on Windows):

| Purpose | Linux Path |
| --- | --- |
| Global configuration | `~/.config/codevista/codevista.json` (or `codevista.jsonc`) |
| SQLite session database | `~/.local/share/codevista/codevista.db` |
| PTY / runtime state | `~/.local/state/codevista/pty` |

**Project-level files recognized by CodeVista:**

- `codevista.json` / `codevista.jsonc` — project configuration
- `.codevista/` — project-specific rules, agents, skills, and overrides
- `.agents/` — shared agent definitions
- `AGENTS.md` — repository instructions

> **Note:** Legacy `.claude/` directories and `CLAUDE.md` files are **disabled** in CodeVista and are intentionally ignored.

---

### 3. Electron Desktop App Offline Install

- **AppID:** `ai.codevista.desktop`
- **Auto-update:** Permanently **disabled** (zero background update checks or external network calls).

#### Linux (`linux-x64` / `linux-arm64`)

- **Debian / Ubuntu (`.deb`):**
  ```bash
  sudo dpkg -i codevista-desktop-2.4.5-amd64.deb   # or arm64.deb
  ```
- **RHEL / Fedora / Rocky (`.rpm`):**
  ```bash
  sudo rpm -Uvh codevista-desktop-2.4.5.x86_64.rpm # or aarch64.rpm
  ```
- **AppImage (`.AppImage`):**
  ```bash
  chmod +x CodeVista-2.4.5-x86_64.AppImage         # or arm64.AppImage
  ./CodeVista-2.4.5-x86_64.AppImage
  ```

#### Windows (`win32-x64`)

Run the offline NSIS installer:

```powershell
.\CodeVista-Setup-2.4.5-x64.exe
# Optional silent install:
.\CodeVista-Setup-2.4.5-x64.exe /S
```

---

### 4. VS Code Extension Offline Install (`codevista-2.4.5.vsix`)

Install the packaged VSIX directly from local disk (no Marketplace access required):

```bash
code --install-extension codevista-2.4.5.vsix
```

#### Operating Modes

1. **Terminal Mode (Phase A):** Launches the interactive CodeVista TUI inside an integrated VS Code terminal connected to the local CLI binary.
2. **Sidebar Chat Webview Mode (Phase B):** Opens a native VS Code sidebar chat panel backed by the local CodeVista server, with IDE Bridge support (active selection, diagnostics, file open, native diff view, and ACP).

#### Extension Settings Reference

| Setting | Type | Description |
| --- | --- | --- |
| `codevista.binaryPath` | `string` | Absolute path to the `codevista` / `codevista.exe` binary (defaults to `codevista` on `PATH`). |
| `codevista.serverUrl` | `string` | Optional URL of an already-running local `codevista serve` instance (e.g., `http://127.0.0.1:4096`). |
| `codevista.configPath` | `string` | Explicit path to a `codevista.json` / `codevista.jsonc` file. |
| `codevista.locale` | `"en" \| "vi"` | UI language for the extension and launched CodeVista sessions. |
| `codevista.allowedHosts` | `string[]` | Additional internal LAN hostnames or CIDR ranges forwarded to the egress allowlist. |
| `codevista.defaultMode` | `"terminal" \| "sidebar"` | Default launch mode when opening CodeVista (`terminal` for Phase A, `sidebar` for Phase B). |

---

### 5. Switching Language (`en` / `vi`)

CodeVista ships with full English (`en`) and Vietnamese (`vi`) localization. Language precedence (highest to lowest):

1. **CLI flag:** `codevista --locale vi` (or `--locale en`)
2. **Environment variable:** `CODEVISTA_LOCALE=vi`
3. **Config file (`codevista.json#locale`):**
   ```json
   {
     "locale": "vi"
   }
   ```
4. **System locale:** `LANG=vi_VN.UTF-8`
5. **UI picker:** Switch live in the Desktop App, Web UI, or TUI settings menu.
6. **VS Code setting:** Set `"codevista.locale": "vi"` in VS Code `settings.json`.

---

## Tiếng Việt

### Nền tảng hỗ trợ

Gói phát hành offline của CodeVista hỗ trợ các nền tảng sau:

- `linux-x64` (Linux x86_64 — nhị phân CLI, `.deb`, `.rpm`, `.AppImage`)
- `linux-arm64` (Linux ARM64/aarch64 — nhị phân CLI, `.deb`, `.rpm`, `.AppImage`)
- `win32-x64` (Windows 64-bit — `codevista.exe`, bộ cài NSIS `.exe`)
- Tiện ích mở rộng VS Code đa nền tảng (`codevista-2.4.5.vsix`)

---

### 1. Kiểm tra toàn vẹn gói cài đặt (`SHA256SUMS.txt`)

Trước khi cài đặt trong môi trường cách ly mạng, hãy đối chiếu mã băm SHA-256 với tệp `SHA256SUMS.txt`:

**Linux (`linux-x64` / `linux-arm64`):**

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

**Windows (PowerShell):**

```powershell
Get-FileHash .\codevista-win32-x64.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt | Select-String "codevista-win32-x64.exe"
```

---

### 2. Cài đặt CLI độc lập (`codevista` / `codevista.exe`)

#### Linux (`linux-x64` / `linux-arm64`)

```bash
tar -xzf codevista-linux-x64.tar.gz
sudo install -m 0755 codevista /usr/local/bin/codevista
codevista --version
```

Cài đặt không cần `sudo` vào thư mục người dùng:

```bash
mkdir -p "$HOME/.local/bin"
install -m 0755 codevista "$HOME/.local/bin/codevista"
export PATH="$HOME/.local/bin:$PATH"
```

#### Windows (`win32-x64`)

```powershell
New-Item -ItemType Directory -Force -Path "$env:LOCALAPPDATA\CodeVista\bin" | Out-Null
Copy-Item .\codevista.exe "$env:LOCALAPPDATA\CodeVista\bin\codevista.exe"

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*CodeVista\bin*") {
  [Environment]::SetEnvironmentVariable("Path", "$userPath;$env:LOCALAPPDATA\CodeVista\bin", "User")
}

codevista.exe --version
```

#### Đường dẫn XDG & tệp cấu hình

| Mục đích | Đường dẫn trên Linux |
| --- | --- |
| Cấu hình toàn cục | `~/.config/codevista/codevista.json` (hoặc `codevista.jsonc`) |
| Cơ sở dữ liệu phiên SQLite | `~/.local/share/codevista/codevista.db` |
| Trạng thái PTY / runtime | `~/.local/state/codevista/pty` |

**Các tệp cấu hình cấp dự án được CodeVista nhận diện:**

- `codevista.json` / `codevista.jsonc` — cấu hình dự án
- `.codevista/` — quy tắc, agent, skill và tùy biến riêng của dự án
- `.agents/` — định nghĩa agent dùng chung
- `AGENTS.md` — hướng dẫn cho kho mã nguồn

> **Lưu ý:** Thư mục `.claude/` và tệp `CLAUDE.md` đã bị **vô hiệu hóa** trong CodeVista và sẽ không được nạp.

---

### 3. Cài đặt ứng dụng Electron Desktop offline

- **AppID:** `ai.codevista.desktop`
- **Tự động cập nhật (Auto-update):** Đã **tắt hoàn toàn** (không kiểm tra bản cập nhật qua Internet).

#### Linux (`linux-x64` / `linux-arm64`)

- **Debian / Ubuntu (`.deb`):** `sudo dpkg -i codevista-desktop-2.4.5-amd64.deb` (hoặc `arm64.deb`)
- **RHEL / Fedora / Rocky (`.rpm`):** `sudo rpm -Uvh codevista-desktop-2.4.5.x86_64.rpm` (hoặc `aarch64.rpm`)
- **AppImage (`.AppImage`):** `chmod +x CodeVista-2.4.5-x86_64.AppImage && ./CodeVista-2.4.5-x86_64.AppImage`

#### Windows (`win32-x64`)

Chạy tệp cài đặt NSIS offline:

```powershell
.\CodeVista-Setup-2.4.5-x64.exe
# Hoặc cài đặt im lặng:
.\CodeVista-Setup-2.4.5-x64.exe /S
```

---

### 4. Cài đặt tiện ích VS Code offline (`codevista-2.4.5.vsix`)

```bash
code --install-extension codevista-2.4.5.vsix
```

#### Hai chế độ hoạt động

1. **Chế độ Terminal (Phase A):** Mở giao diện TUI của CodeVista ngay trong terminal tích hợp của VS Code.
2. **Chế độ Sidebar Chat Webview (Phase B):** Mở khung chat trực tiếp trên thanh bên VS Code kết nối tới máy chủ CodeVista cục bộ, hỗ trợ IDE Bridge (vùng chọn mã, diagnostics, mở tệp, xem diff gốc và ACP).

#### Bảng tham chiếu cài đặt VS Code

| Cài đặt | Kiểu | Mô tả |
| --- | --- | --- |
| `codevista.binaryPath` | `string` | Đường dẫn tuyệt đối tới tệp thực thi `codevista` / `codevista.exe`. |
| `codevista.serverUrl` | `string` | URL của máy chủ `codevista serve` cục bộ đang chạy (tùy chọn). |
| `codevista.configPath` | `string` | Đường dẫn tường minh tới tệp `codevista.json` / `codevista.jsonc`. |
| `codevista.locale` | `"en" \| "vi"` | Ngôn ngữ giao diện cho tiện ích và các phiên CodeVista. |
| `codevista.allowedHosts` | `string[]` | Danh sách tên miền hoặc dải CIDR nội bộ bổ sung cho egress allowlist. |
| `codevista.defaultMode` | `"terminal" \| "sidebar"` | Chế độ mở mặc định (`terminal` cho Phase A, `sidebar` cho Phase B). |

---

### 5. Chuyển đổi ngôn ngữ (`en` / `vi`)

CodeVista hỗ trợ song ngữ Anh (`en`) và Việt (`vi`) theo thứ tự ưu tiên:

1. **Tham số dòng lệnh:** `codevista --locale vi` (hoặc `--locale en`)
2. **Biến môi trường:** `CODEVISTA_LOCALE=vi`
3. **Tệp cấu hình (`codevista.json#locale`):** `"locale": "vi"`
4. **Biến ngôn ngữ hệ thống:** `LANG=vi_VN.UTF-8`
5. **Bộ chọn trên giao diện:** Chuyển trực tiếp trong phần Cài đặt của Desktop App, Web UI hoặc TUI.
6. **Cài đặt VS Code:** Thiết lập `"codevista.locale": "vi"` trong `settings.json`.
