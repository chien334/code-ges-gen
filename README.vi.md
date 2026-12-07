# CodeVista

[English](README.md) | [Tiếng Việt](README.vi.md)

**CodeVista** là trợ lý lập trình AI chạy hoàn toàn nội bộ (local-only), được thiết kế cho môi trường cách ly mạng (air-gapped) và mạng nội bộ doanh nghiệp. CodeVista cung cấp CLI/TUI độc lập, ứng dụng Electron Desktop (`ai.codevista.desktop`), giao diện Web cục bộ (`codevista serve`) và tiện ích mở rộng VS Code (`codevista-2.4.5.vsix`).

## Tính năng nổi bật

- **Kiến trúc provider nội bộ tinh gọn:** Loại bỏ hoàn toàn ~35 provider đám mây/OpenLLM từ upstream và danh mục `models.dev` (9,8 MB). Hỗ trợ kết nối máy chủ suy luận cục bộ hoặc trong mạng LAN qua chuẩn OpenAI-compatible, OpenAI Responses API, Anthropic-compatible, cùng các adapter opt-in `ollama` / `vllm` / `lmstudio`.
- **Không tự dò cổng & chặn lưu lượng ra ngoài (Egress Guard):** Không quét cổng localhost khi khởi động. Mặc định chỉ cho phép kết nối loopback; hỗ trợ danh sách CIDR/hostname nội bộ (`network.allowedHosts` / `CODEVISTA_ALLOWED_HOSTS`) và chứng chỉ mTLS cho gateway nội bộ.
- **Sẵn sàng cho môi trường offline:** Bộ cài đặt offline cho `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64` và `win32-x64`, tắt vĩnh viễn tự động cập nhật.
- **Hỗ trợ song ngữ Anh / Việt (EN / VI):** Giao diện tiếng Anh (`en`) và tiếng Việt (`vi`) đầy đủ trên CLI/TUI, Desktop App, Web UI và tiện ích VS Code.

## Tài liệu hướng dẫn

- [Hướng dẫn cài đặt Offline (Air-Gapped)](docs/offline-install.md) — Kiểm tra mã băm SHA-256, cài đặt CLI/TUI, Desktop App, tiện ích VS Code và chuyển đổi ngôn ngữ.
- [Cấu hình Provider nội bộ](docs/local-providers.md) — Các ví dụ `codevista.json` / `codevista.jsonc` cho máy chủ nội bộ, Ollama, vLLM, LM Studio, LiteLLM mạng LAN + mTLS và danh mục mô hình offline.
- [Kỹ năng Agent tích hợp & Quy trình SDLC](docs/workflows.vi.md) — 26 agent-skills tích hợp offline, 5 subagent chuyên gia, lệnh slash SDLC, quy trình `/workflow` và cổng kiểm soát chất lượng cục bộ.
- [Danh mục kiểm thử phát hành Offline (Smoke Checklist)](docs/smoke-checklist.md) — Danh mục kiểm tra chất lượng trước khi phát hành.

## Giấy phép & Ghi nhận nguồn gốc (Upstream Attribution)

CodeVista được phát hành theo giấy phép **MIT License** — xem [LICENSE](LICENSE) và [NOTICE](NOTICE).

Phần mềm này là bản phân phối phái sinh từ [`anomalyco/opencode`](https://github.com/anomalyco/opencode) phiên bản **`v2.4.5`** (commit `891bb1ba27226896e237752663fa4d9e5067ed1d`), Copyright (c) 2025 opencode.
