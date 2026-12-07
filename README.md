# CodeVista

[English](README.md) | [Tiếng Việt](README.vi.md)

**CodeVista** is an internal, local-only AI coding assistant built for air-gapped and private-network environments. It ships as a standalone CLI/TUI, an Electron Desktop App (`ai.codevista.desktop`), a local Web UI (`codevista serve`), and a VS Code Extension (`codevista-2.4.5.vsix`).

## Key Features

- **Clean-slate local-only providers:** All ~35 upstream cloud/OpenLLM providers and the 9.8 MB `models.dev` catalog are removed. Connect to local or internal-LAN inference servers via OpenAI-compatible, OpenAI Responses API, Anthropic-compatible, or opt-in `ollama` / `vllm` / `lmstudio` adapters.
- **Zero idle probing & strict egress guard:** No background localhost scanning on startup. Outbound traffic is restricted to loopback by default, with explicit CIDR/hostname allowlisting (`network.allowedHosts` / `CODEVISTA_ALLOWED_HOSTS`) and mTLS support for internal gateways.
- **Air-gapped ready:** Offline installers for `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, and `win32-x64`, with auto-update permanently disabled.
- **Bilingual UI (EN / VI):** Full English (`en`) and Vietnamese (`vi`) localization across CLI/TUI, Desktop App, Web UI, and VS Code Extension.

## Documentation

- [Offline & Air-Gapped Installation](docs/offline-install.md) — SHA-256 verification, CLI/TUI, Desktop App, VS Code Extension, and language switching.
- [Local Providers Configuration](docs/local-providers.md) — `codevista.json` / `codevista.jsonc` examples for local servers, Ollama, vLLM, LM Studio, LAN LiteLLM + mTLS, and offline model catalogs.
- [Built-in Agent Skills & Workflows](docs/workflows.md) — 26 built-in offline agent-skills, 5 specialist subagents, SDLC slash commands, `/workflow` pipelines, and offline quality gates.
- [Offline Release Smoke Checklist](docs/smoke-checklist.md) — Release-gate QA verification checklist.

## License & Upstream Attribution

CodeVista is licensed under the **MIT License** — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

This software is a downstream distribution derived from [`anomalyco/opencode`](https://github.com/anomalyco/opencode) at **`v2.4.5`** (commit `891bb1ba27226896e237752663fa4d9e5067ed1d`), Copyright (c) 2025 opencode.
