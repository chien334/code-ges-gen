# CodeVista Managed Gateway & Internal Authentication / Gateway Quản lý & Xác thực Nội bộ CodeVista

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### 1. Architecture (`LiteLLM Proxy MIT + CodeVista Auth Broker + Langfuse v3 + Caddy`)

CodeVista Managed Gateway provides a self-hosted, internal-only authentication, routing, and audit layer for teams running CodeVista CLI, VS Code Extension, and Desktop App inside a corporate LAN or air-gapped environment:

- **Single-Origin Reverse Proxy (`Caddy` on `:4100`):** Exposes a single LAN entrypoint (`http://<LAN_IP>:4100`).
  - Routes OpenAI-compatible inference (`/v1/*`) to `litellm:4000` with SSE streaming enabled (`flush_interval -1`) and strips spoofable client headers (`X-User-Id`, `X-Team-Id`, `X-LiteLLM-User-Id`, `X-Auth-User`).
  - Routes authentication, Admin Console, and health routes (`/`, `/healthz`, `/oauth/*`, `/device`, `/device/*`, `/admin`, `/admin/*`) to `gateway-broker:4200`.
  - **Fail-closed blocking:** Explicitly denies direct external access (`404`) to LiteLLM management endpoints (`/key/*`, `/user/*`, `/team/*`, `/master/*`, `/model/*`, `/ui/*`, `/spend/*`, `/config/*`, `/health/*`).
- **CodeVista Auth Broker (`gateway-broker`):** Internal-only Argon2id user accounts (no cloud OIDC/SAML dependencies), OAuth 2.0 Authorization Code + PKCE (`S256`) for RFC 8252 loopback callbacks, RFC 8628 Device Authorization Flow (`/device`) for headless/SSH terminals, refresh-token rotation with reuse detection, LiteLLM virtual-key issuance/revocation, and the Admin Console (`/admin`).
- **LiteLLM Proxy MIT (`litellm`):** Routes authenticated requests strictly to internal-only upstream LLMs (Ollama, vLLM, LM Studio). Public cloud `api_base` URLs are rejected by broker validation (only RFC1918, loopback, IPv6 ULA, or internal single-label/local hostnames are allowed).
- **Observability & Audit (`Langfuse v3` on `:3100` + Postgres):** `masked_langfuse.py` redacts secrets before writing dual audit records to `codevista_broker.masked_io_logs` (PostgreSQL) and Langfuse v3 traces (`langfuse-web` + `langfuse-worker` + ClickHouse + Redis + `cgr.dev/chainguard/minio` S3 event/media storage).

---

### 2. Server Deployment (`deploy/gateway/`)

1. **Generate `.env` with random secrets (`chmod 0600`):**

   ```bash
   cd deploy/gateway
   ./scripts/generate-env.sh \
     --host <LAN_IP> \
     --gateway-port 4100 \
     --langfuse-port 3100 \
     --admin-email admin@codevista.local
   ```

   - Values are written **unquoted** for Langfuse v3 headless initialization compatibility, and file mode is set to `0600`.
   - `BOOTSTRAP_ADMIN_PASSWORD` is written directly to `.env` (never printed to stdout). Read it from `deploy/gateway/.env` for your initial `/admin` and Langfuse `:3100` login.

2. **Start the stack:**

   ```bash
   docker compose up -d --build
   ```

   For offline smoke testing with the built-in `mock-llm` container (`codevista-mock-echo`), start with the `test` profile:

   ```bash
   docker compose --profile test up -d --build
   ```

3. **Ports & Memory Footprint:**

   | Surface | Host Port | Exposure |
   | --- | --- | --- |
   | Caddy (Gateway `/v1/*` + Auth Broker + `/admin` + `/device`) | `4100` | LAN / Internal |
   | Langfuse v3 Web UI | `3100` | LAN / Admin |
   | Postgres, Redis, ClickHouse, MinIO, LiteLLM, Auth Broker, Langfuse Worker | *(none)* | Internal `gateway-internal` Docker bridge only (`0` DB/storage ports exposed) |

   - **Memory footprint:** Combined `mem_limit` across the 9 core services is **6,016 MiB (~6 GB)** (`postgres` 512m, `redis` 256m, `litellm` 1024m, `gateway-broker` 256m, `caddy` 128m, `clickhouse` 1280m, `minio` 256m, `langfuse-worker` 768m, `langfuse-web` 1536m), plus `128m` when enabling the optional `mock-llm` (`--profile test`).

---

### 3. Adding Internal Models & Managing Users (`/admin`)

1. Open `http://<LAN_IP>:4100/admin` in a browser and sign in with `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` from `deploy/gateway/.env`.
2. **Add internal-only models:** In the **Models** tab, register internal inference backends (public cloud `api_base` endpoints are blocked):
   - **Ollama:** `litellm_model: ollama_chat/<model>` (e.g. `ollama_chat/qwen2.5-coder:7b`), `api_base: http://host.docker.internal:11434`
   - **vLLM:** `litellm_model: hosted_vllm/<model>` (e.g. `hosted_vllm/Qwen/Qwen2.5-Coder-32B-Instruct`), `api_base: http://192.168.82.50:8000/v1`
   - **LM Studio:** `litellm_model: openai/<model>` (e.g. `openai/qwen2.5-coder-14b-instruct`), `api_base: http://192.168.82.60:1234/v1`
3. **Create teams & internal users:**
   - Create teams with optional shared `allowed_models`, `max_budget_usd`, `rpm_limit`, and `tpm_limit`.
   - Create users with `role: "admin" | "user"`, assign a team, and set per-user `allowed_models`, `max_budget_usd`, `rpm_limit`, and `tpm_limit`.
4. **Immediate Revocation Kill Switch:**
   - Clicking **Revoke** on a user or session (or setting a user's status to `disabled`) immediately revokes all active refresh tokens in PostgreSQL **and** deletes their LiteLLM virtual keys.
   - Any subsequent inference request from that client fails immediately with **HTTP `401`**.

---

### 4. Input/Output Audit Logging & Secret Masking

- **Race-free masking callback (`deploy/gateway/litellm/masked_langfuse.py`):**
  - LiteLLM runs `callbacks: ["masked_langfuse.handler"]` with `store_prompts_in_spend_logs: false`. Raw `langfuse_otel` is **never** enabled, avoiding any race condition where unmasked prompts could reach Langfuse before redaction.
  - Every request, model parameter, response, and error object is **deep-cloned and masked in-memory** before writing to either sink.
- **Dual audit sink:**
  1. **PostgreSQL (`codevista_broker.masked_io_logs`):** Indexed and searchable directly inside `/admin` (**Audit Logs** tab) with deep links to Langfuse traces.
  2. **Langfuse v3 (`:3100`):** Receives masked trace/generation events via `POST /api/public/ingestion`.
- **Masked secret categories:**
  - PEM private key blocks (`pem-private-key`)
  - Database URI passwords (`db-password` for `postgres://`, `mysql://`, `mongodb://`, `redis://`)
  - AWS access keys (`aws-access-key`: `AKIA*` / `ASIA*`)
  - GitHub tokens (`github-token`: `ghp_*`, `gho_*`, `ghu_*`, `ghs_*`, `github_pat_*`)
  - GitLab tokens (`gitlab-token`: `glpat-*`)
  - Slack tokens (`slack-token`: `xoxb-*`, `xoxa-*`, `xoxp-*`, `xoxr-*`, `xoxs-*`)
  - Stripe live keys (`stripe-live-key`: `sk_live_*`)
  - Provider `sk-*` keys (`provider-sk-key`: `sk-*`, `sk-proj-*`, `sk-svcacct-*`, `sk-ant-api*`)
  - CodeVista tokens (`codevista-token`: `cvrt_*`, `cvac_*`, `cvdc_*`)
  - Google API keys (`google-api-key`: `AIza*`)
  - JSON Web Tokens (`jwt-token`: `eyJ...`)
  - Generic `Bearer` tokens (`bearer-token`)
  - High-entropy secret assignments and sensitive dictionary keys (`high-entropy-secret` via Shannon entropy threshold `>= 3.8`)
- **Hard-blocking & retention:**
  - Set `CODEVISTA_BLOCK_SECRETS=true` in `.env` to reject requests containing PEM private keys or structured provider/cloud/CodeVista tokens pre-call (`HTTP 400`) while still recording a masked `blocked` audit entry.
  - Set `AUDIT_RETENTION_DAYS=30` (default) to automatically prune aged `masked_io_logs` and admin audit records.
- **Identity integrity:** `user_id`, `user_email`, `team_id`, and `key_alias` are derived strictly from the verified LiteLLM virtual key metadata. Spoofed `X-User-Id`, `X-Team-Id`, `X-LiteLLM-User-Id`, and `X-Auth-User` headers are stripped by Caddy and explicitly ignored by `masked_langfuse.py`.

---

### 5. Client Configuration & Lockdown (`codevista.json`)

1. **Standard `gateway` block in `codevista.json`:**

   ```json
   {
     "gateway": {
       "url": "http://192.168.82.180:4100",
       "brokerUrl": "http://192.168.82.180:4100",
       "requireAuth": true,
       "lockProviders": true,
       "allowDeviceFlow": true,
       "modelRefreshSeconds": 60
     }
   }
   ```

   - `brokerUrl` is optional and defaults to the `url` origin with any trailing `/v1` stripped.
   - When `lockProviders: true` is active, CodeVista denies all non-gateway providers/integrations (`codevista-gateway#*` only), strips environment API keys, and locks network egress to the gateway/broker host(s).

2. **System-managed config paths (monotonic lockdown — user/project configs cannot downgrade `requireAuth: true`, `lockProviders: true`, or `allowDeviceFlow: false`):**
   - **macOS:** `/Library/Application Support/codevista/codevista.json` and MDM managed preferences `/Library/Managed Preferences/ai.codevista.managed.plist` (or `/Library/Managed Preferences/<user>/ai.codevista.managed.plist`)
   - **Linux:** `/etc/codevista/codevista.json`
   - **Windows:** `%ProgramData%\codevista\codevista.json`

3. **Compile-time locked release builds:**

   Embed the managed gateway policy directly into the standalone CLI binary (and self-contained `--vsix-bundled` extension):

   ```bash
   bun script/release-codevista.ts \
     --cli \
     --managed-gateway-url=http://192.168.82.180:4100 \
     --require-auth \
     --lock-providers
   ```

   *(Omit `--managed-gateway-url` to produce standard 100% local-only builds.)*

4. **Defense-in-depth note:** Client-side configuration and binary lockdown prevent accidental or casual bypasses, but if developers have local `root` / `sudo` / Administrator privileges on their workstations, always pair client lockdown with a **LAN egress firewall** blocking direct outbound access to external LLM APIs and requiring all traffic to pass through the internal gateway.

---

### 6. Developer Usage (CLI, VS Code, Desktop)

- **CodeVista CLI:**
  - `codevista login` — Opens the browser for OAuth 2.0 + PKCE login against the Auth Broker.
  - `codevista login --device` — Starts RFC 8628 Device Authorization Flow for headless/SSH terminals; displays a short verification code to enter at `http://<LAN_IP>:4100/device`.
  - `codevista whoami` — Shows the currently signed-in user, team, role, gateway policy, and available models.
  - `codevista auth status --verify` — Performs a live check against `/oauth/userinfo` (and refreshes or flags revoked sessions).
  - `codevista logout` — Revokes the gateway token at the broker and removes local credentials.
- **VS Code Extension (`sdks/vscode`):**
  - Open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and run:
    - `CodeVista: Sign In`
    - `CodeVista: Account Status`
    - `CodeVista: Sign Out`
- **CodeVista Desktop App:**
  - Automatically inherits system-managed `codevista.json` / MDM `ai.codevista.managed.plist` gateway settings and prompts users to sign in before model execution when `requireAuth: true` is enforced.

---

## Tiếng Việt

### 1. Kiến trúc (`LiteLLM Proxy MIT + CodeVista Auth Broker + Langfuse v3 + Caddy`)

CodeVista Managed Gateway cung cấp lớp xác thực, định tuyến và kiểm toán (audit) triển khai hoàn toàn nội bộ cho các nhóm dùng CodeVista CLI, VS Code Extension và Desktop App trong mạng LAN doanh nghiệp hoặc môi trường cách ly:

- **Reverse Proxy một cổng duy nhất (`Caddy` tại `:4100`):** Cung cấp một điểm truy cập LAN thống nhất (`http://<LAN_IP>:4100`).
  - Định tuyến lưu lượng suy luận chuẩn OpenAI (`/v1/*`) tới `litellm:4000` với SSE streaming (`flush_interval -1`) và tự động gỡ bỏ các header giả mạo danh tính (`X-User-Id`, `X-Team-Id`, `X-LiteLLM-User-Id`, `X-Auth-User`).
  - Định tuyến các đường dẫn xác thực, Admin Console và kiểm tra trạng thái (`/`, `/healthz`, `/oauth/*`, `/device`, `/device/*`, `/admin`, `/admin/*`) tới `gateway-broker:4200`.
  - **Chặn mặc định (Fail-closed):** Trả về `404` đối với mọi endpoint quản trị nội bộ của LiteLLM (`/key/*`, `/user/*`, `/team/*`, `/master/*`, `/model/*`, `/ui/*`, `/spend/*`, `/config/*`, `/health/*`).
- **CodeVista Auth Broker (`gateway-broker`):** Quản lý tài khoản nội bộ dùng Argon2id (không phụ thuộc OIDC cloud), hỗ trợ OAuth 2.0 Authorization Code + PKCE (`S256`) cho loopback RFC 8252, RFC 8628 Device Flow (`/device`) cho SSH/headless, xoay vòng refresh token kèm phát hiện tái sử dụng, cấp/thu hồi LiteLLM virtual key và giao diện quản trị `/admin`.
- **LiteLLM Proxy MIT (`litellm`):** Chỉ chuyển tiếp yêu cầu đã xác thực tới các LLM nội bộ (Ollama, vLLM, LM Studio). Broker tự động chặn `api_base` cloud công cộng (chỉ cho phép RFC1918, loopback, IPv6 ULA hoặc hostname nội bộ).
- **Giám sát & Kiểm toán (`Langfuse v3` tại `:3100` + Postgres):** Callback `masked_langfuse.py` che giấu bí mật trước khi ghi song song vào PostgreSQL (`codevista_broker.masked_io_logs`) và Langfuse v3 (`langfuse-web` + `langfuse-worker` + ClickHouse + Redis + `cgr.dev/chainguard/minio` cho lưu trữ sự kiện/media S3).

---

### 2. Triển khai Máy chủ (`deploy/gateway/`)

1. **Khởi tạo tệp `.env` với khóa bí mật ngẫu nhiên (`chmod 0600`):**

   ```bash
   cd deploy/gateway
   ./scripts/generate-env.sh \
     --host <LAN_IP> \
     --gateway-port 4100 \
     --langfuse-port 3100 \
     --admin-email admin@codevista.local
   ```

   - Các giá trị được ghi **không bọc ngoặc kép** để tương thích với cơ chế khởi tạo không giao diện của Langfuse v3 và tự đặt quyền `0600`.
   - `BOOTSTRAP_ADMIN_PASSWORD` được lưu trực tiếp trong `.env` (không in ra màn hình). Hãy đọc từ `deploy/gateway/.env` cho lần đăng nhập `/admin` và Langfuse `:3100` đầu tiên.

2. **Khởi chạy hệ thống:**

   ```bash
   docker compose up -d --build
   ```

   Để kiểm thử offline bằng mô hình giả lập `mock-llm` (`codevista-mock-echo`), dùng profile `test`:

   ```bash
   docker compose --profile test up -d --build
   ```

3. **Cổng mạng & Mức tiêu thụ bộ nhớ:**

   | Thành phần | Cổng máy chủ | Phạm vi truy cập |
   | --- | --- | --- |
   | Caddy (Gateway `/v1/*` + Auth Broker + `/admin` + `/device`) | `4100` | LAN / Nội bộ |
   | Langfuse v3 Web UI | `3100` | LAN / Quản trị viên |
   | Postgres, Redis, ClickHouse, MinIO, LiteLLM, Auth Broker, Langfuse Worker | *(không mở)* | Chỉ giao tiếp nội bộ qua mạng Docker `gateway-internal` (không mở cổng DB/lưu trữ ra host) |

   - **Bộ nhớ tiêu thụ:** Tổng `mem_limit` của 9 service cốt lõi là **6.016 MiB (~6 GB)** (`postgres` 512m, `redis` 256m, `litellm` 1024m, `gateway-broker` 256m, `caddy` 128m, `clickhouse` 1280m, `minio` 256m, `langfuse-worker` 768m, `langfuse-web` 1536m), cộng thêm `128m` nếu bật `--profile test` (`mock-llm`).

---

### 3. Thêm Mô hình Nội bộ & Quản lý Người dùng (`/admin`)

1. Truy cập `http://<LAN_IP>:4100/admin` và đăng nhập bằng `BOOTSTRAP_ADMIN_EMAIL` cùng `BOOTSTRAP_ADMIN_PASSWORD` trong `deploy/gateway/.env`.
2. **Thêm mô hình nội bộ:** Trong mục **Models**, khai báo các backend suy luận nội bộ (mọi `api_base` cloud công cộng đều bị từ chối):
   - **Ollama:** `litellm_model: ollama_chat/<model>` (ví dụ `ollama_chat/qwen2.5-coder:7b`), `api_base: http://host.docker.internal:11434`
   - **vLLM:** `litellm_model: hosted_vllm/<model>` (ví dụ `hosted_vllm/Qwen/Qwen2.5-Coder-32B-Instruct`), `api_base: http://192.168.82.50:8000/v1`
   - **LM Studio:** `litellm_model: openai/<model>` (ví dụ `openai/qwen2.5-coder-14b-instruct`), `api_base: http://192.168.82.60:1234/v1`
3. **Tạo nhóm (Team) & Người dùng nội bộ:**
   - Tạo team với `allowed_models`, `max_budget_usd`, `rpm_limit`, `tpm_limit`.
   - Tạo user với quyền `role: "admin" | "user"`, gán team và cấu hình hạn mức riêng (`allowed_models`, `max_budget_usd`, `rpm_limit`, `tpm_limit`).
4. **Cơ chế ngắt quyền tức thì (Kill Switch):**
   - Nhấn **Revoke** trên user/phiên hoặc chuyển trạng thái user sang `disabled` sẽ lập tức thu hồi toàn bộ refresh token trong PostgreSQL **và** xóa mọi LiteLLM virtual key tương ứng.
   - Mọi yêu cầu gọi mô hình tiếp theo từ máy khách sẽ nhận lỗi **HTTP `401`** ngay lập tức.

---

### 4. Ghi nhật ký Kiểm toán I/O & Che giấu Bí mật

- **Callback che giấu không race-condition (`deploy/gateway/litellm/masked_langfuse.py`):**
  - LiteLLM chỉ gắn `callbacks: ["masked_langfuse.handler"]` và đặt `store_prompts_in_spend_logs: false`. Tuyệt đối không bật `langfuse_otel` thô để tránh tình trạng dữ liệu chưa che giấu bị gửi ra ngoài trước khi xử lý.
  - Mọi input, tham số mô hình, output và thông báo lỗi được **deep-clone và che giấu trong bộ nhớ** trước khi ghi xuống đĩa/mạng.
- **Lưu trữ song song hai đích (Dual Sink):**
  1. **PostgreSQL (`codevista_broker.masked_io_logs`):** Tra cứu và lọc trực tiếp ngay trong `/admin` (mục **Audit Logs**) kèm liên kết thẳng sang trace Langfuse.
  2. **Langfuse v3 (`:3100`):** Nhận trace/generation đã được che giấu qua `POST /api/public/ingestion`.
- **Các nhóm bí mật được tự động che giấu:**
  - Khóa riêng tư PEM (`pem-private-key`)
  - Mật khẩu trong URI cơ sở dữ liệu (`db-password`)
  - Khóa truy cập AWS (`aws-access-key`: `AKIA*` / `ASIA*`)
  - Token GitHub (`github-token`), GitLab (`gitlab-token`), Slack (`slack-token`)
  - Khóa Stripe live (`stripe-live-key`: `sk_live_*`)
  - Khóa `sk-*` của các nhà cung cấp (`provider-sk-key`)
  - Token nội bộ CodeVista (`codevista-token`: `cvrt_*`, `cvac_*`, `cvdc_*`)
  - Khóa Google API (`google-api-key`: `AIza*`)
  - Chuỗi JWT (`jwt-token`) và header `Bearer` (`bearer-token`)
  - Các biến/khóa có entropy cao (`high-entropy-secret` theo ngưỡng Shannon entropy `>= 3.8`)
- **Chặn cứng & Lưu trữ có thời hạn:**
  - Đặt `CODEVISTA_BLOCK_SECRETS=true` trong `.env` để từ chối ngay yêu cầu chứa khóa PEM hoặc token cấu trúc (`HTTP 400`) trước khi gọi LLM, đồng thời vẫn ghi bản ghi audit trạng thái `blocked`.
  - `AUDIT_RETENTION_DAYS=30` (mặc định) tự động dọn các bản ghi `masked_io_logs` và sự kiện quản trị quá hạn.
- **Toàn vẹn danh tính:** `user_id`, `user_email`, `team_id` và `key_alias` được lấy hoàn toàn từ metadata của LiteLLM virtual key đã xác thực. Mọi header giả mạo (`X-User-Id`, `X-Team-Id`, `X-LiteLLM-User-Id`, `X-Auth-User`) đều bị Caddy gỡ bỏ và bị `masked_langfuse.py` bỏ qua.

---

### 5. Cấu hình & Khóa cứng trên Máy khách (`codevista.json`)

1. **Cấu hình khối `gateway` trong `codevista.json`:**

   ```json
   {
     "gateway": {
       "url": "http://192.168.82.180:4100",
       "brokerUrl": "http://192.168.82.180:4100",
       "requireAuth": true,
       "lockProviders": true,
       "allowDeviceFlow": true,
       "modelRefreshSeconds": 60
     }
   }
   ```

   - `brokerUrl` là tùy chọn; mặc định lấy origin của `url` (bỏ hậu tố `/v1` nếu có).
   - Khi bật `lockProviders: true`, CodeVista chặn toàn bộ provider/tích hợp ngoài `codevista-gateway#*`, xóa bỏ API key từ biến môi trường và khóa egress chỉ cho phép kết nối tới gateway/broker.

2. **Đường dẫn cấu hình quản trị cấp hệ thống (khóa đơn điệu — cấu hình người dùng/dự án không thể hạ cấp `requireAuth: true`, `lockProviders: true` hay `allowDeviceFlow: false`):**
   - **macOS:** `/Library/Application Support/codevista/codevista.json` và cấu hình MDM `/Library/Managed Preferences/ai.codevista.managed.plist` (hoặc `/Library/Managed Preferences/<user>/ai.codevista.managed.plist`)
   - **Linux:** `/etc/codevista/codevista.json`
   - **Windows:** `%ProgramData%\codevista\codevista.json`

3. **Đóng gói bản build khóa cứng tại thời điểm biên dịch:**

   Nhúng thẳng chính sách gateway quản trị vào tệp nhị phân CLI (và gói `.vsix` tích hợp `--vsix-bundled`):

   ```bash
   bun script/release-codevista.ts \
     --cli \
     --managed-gateway-url=http://192.168.82.180:4100 \
     --require-auth \
     --lock-providers
   ```

   *(Bỏ qua `--managed-gateway-url` để giữ nguyên bản build cục bộ 100% như mặc định.)*

4. **Lưu ý phòng vệ theo chiều sâu:** Khóa cấu hình và nhúng thông số ở máy khách giúp ngăn cấu hình sai ngoài ý muốn; tuy nhiên nếu lập trình viên có quyền `root` / `sudo` / Administrator trên máy trạm, hãy luôn kết hợp thêm **tường lửa kiểm soát egress mạng LAN** để chặn truy cập trực tiếp ra API LLM bên ngoài và bắt buộc lưu lượng đi qua gateway nội bộ.

---

### 6. Hướng dẫn Sử dụng cho Lập trình viên (CLI, VS Code, Desktop)

- **CodeVista CLI:**
  - `codevista login` — Mở trình duyệt đăng nhập OAuth 2.0 + PKCE với Auth Broker.
  - `codevista login --device` — Dùng luồng Device Authorization (RFC 8628) cho môi trường SSH/không có trình duyệt; nhập mã xác nhận tại `http://<LAN_IP>:4100/device`.
  - `codevista whoami` — Hiển thị thông tin tài khoản, nhóm, vai trò, chính sách gateway và danh sách mô hình được cấp.
  - `codevista auth status --verify` — Kiểm tra trực tiếp phiên làm việc với `/oauth/userinfo` (tự làm mới token hoặc báo phiên đã bị thu hồi).
  - `codevista logout` — Thu hồi token tại Auth Broker và xóa thông tin đăng nhập cục bộ.
- **Tiện ích VS Code (`sdks/vscode`):**
  - Mở Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) và chạy:
    - `CodeVista: Sign In`
    - `CodeVista: Account Status`
    - `CodeVista: Sign Out`
- **Ứng dụng CodeVista Desktop:**
  - Tự động đọc cấu hình hệ thống `codevista.json` / MDM `ai.codevista.managed.plist` và yêu cầu đăng nhập trước khi chạy mô hình khi `requireAuth: true` được bật.
