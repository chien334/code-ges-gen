# CodeVista Gateway Broker

Standalone internal authentication broker, LiteLLM virtual-key issuer, and Admin Console for CodeVista.

## Features

- Internal Argon2id accounts (`Bun.password`) with constant-time dummy verification
- OAuth 2.0 Authorization Code + PKCE (`S256`) for RFC 8252 loopback callbacks (`127.0.0.1`, `localhost`, `[::1]`)
- OAuth 2.0 Device Authorization Grant (RFC 8628) for headless/SSH CLI logins
- Refresh token rotation with reuse detection and immediate family revocation
- LiteLLM virtual key provisioning & immediate kill-switch revocation
- Admin Console (`/admin`) with Users, Teams, Active Sessions/Keys, Internal Models (RFC1918/internal-only validation), Masked I/O Audit Logs, and Admin Events
- Bilingual **EN / VI** UI and Light / Dark theme support with strict CSP (`frame-ancestors 'none'`)

## Environment Variables

- `PORT` (default `4100`)
- `HOST` (default `0.0.0.0`)
- `PUBLIC_BASE_URL` (e.g. `http://192.168.82.180:4100`)
- `PUBLIC_GATEWAY_URL` (e.g. `http://192.168.82.180:4000`)
- `DATABASE_URL` (PostgreSQL connection string)
- `LITELLM_URL` (internal LiteLLM URL, default `http://litellm:4000`)
- `LITELLM_MASTER_KEY`
- `ACCESS_TOKEN_TTL_SECONDS` (default `28800`)
- `REFRESH_TOKEN_TTL_SECONDS` (default `2592000`)
- `AUDIT_RETENTION_DAYS` (default `30`)
- `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ADMIN_NAME` (used only when 0 admin users exist)
- `LANGFUSE_PUBLIC_URL` (optional; enables Langfuse trace deep-links in Audit Logs)
- `TRUST_PROXY` (`true` to read `X-Forwarded-For` for rate limiting behind a reverse proxy)

## Scripts

```sh
bun test
bun run typecheck
bun run start
```
