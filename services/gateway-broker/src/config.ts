export interface BrokerConfig {
  port: number;
  host: string;
  publicBaseUrl: string;
  publicGatewayUrl: string;
  databaseUrl: string;
  litellmUrl: string;
  litellmMasterKey: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  adminSessionTtlSeconds: number;
  authCodeTtlSeconds: number;
  deviceCodeTtlSeconds: number;
  devicePollIntervalSeconds: number;
  auditRetentionDays: number;
  bootstrapAdminEmail: string | null;
  bootstrapAdminPassword: string | null;
  bootstrapAdminName: string;
  langfusePublicUrl: string | null;
  allowedUpstreamHosts: string[];
  allowExternalUpstream: boolean;
  trustProxy: boolean;
  rateLimitIpMax: number;
  rateLimitEmailMax: number;
  rateLimitWindowMs: number;
  now: () => number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function parseHostList(raw: string | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0),
    ),
  );
}

export function loadConfig(env: Record<string, string | undefined> = process.env): BrokerConfig {
  const port = parsePositiveInt(env.PORT, 4100);
  const host = env.HOST?.trim() || "0.0.0.0";
  const publicBaseUrl = trimTrailingSlash(env.PUBLIC_BASE_URL?.trim() || `http://127.0.0.1:${port}`);
  const publicGatewayUrl = trimTrailingSlash(env.PUBLIC_GATEWAY_URL?.trim() || "http://127.0.0.1:4000");
  const litellmUrl = trimTrailingSlash(env.LITELLM_URL?.trim() || env.LITELLM_INTERNAL_URL?.trim() || "http://litellm:4000");

  return {
    port,
    host,
    publicBaseUrl,
    publicGatewayUrl,
    databaseUrl: env.DATABASE_URL?.trim() || "",
    litellmUrl,
    litellmMasterKey: env.LITELLM_MASTER_KEY?.trim() || "",
    accessTokenTtlSeconds: parsePositiveInt(env.ACCESS_TOKEN_TTL_SECONDS, 28800),
    refreshTokenTtlSeconds: parsePositiveInt(env.REFRESH_TOKEN_TTL_SECONDS, 30 * 24 * 3600),
    adminSessionTtlSeconds: parsePositiveInt(env.ADMIN_SESSION_TTL_SECONDS, 12 * 3600),
    authCodeTtlSeconds: parsePositiveInt(env.AUTH_CODE_TTL_SECONDS, 60),
    deviceCodeTtlSeconds: parsePositiveInt(env.DEVICE_CODE_TTL_SECONDS, 600),
    devicePollIntervalSeconds: parsePositiveInt(env.DEVICE_POLL_INTERVAL_SECONDS, 5),
    auditRetentionDays: parsePositiveInt(env.AUDIT_RETENTION_DAYS, 30),
    bootstrapAdminEmail: env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() || null,
    bootstrapAdminPassword: env.BOOTSTRAP_ADMIN_PASSWORD || null,
    bootstrapAdminName: env.BOOTSTRAP_ADMIN_NAME?.trim() || "CodeVista Admin",
    langfusePublicUrl: env.LANGFUSE_PUBLIC_URL?.trim() ? trimTrailingSlash(env.LANGFUSE_PUBLIC_URL.trim()) : null,
    allowedUpstreamHosts: parseHostList(env.ALLOWED_UPSTREAM_HOSTS),
    allowExternalUpstream: env.ALLOW_EXTERNAL_UPSTREAM === "true" || env.ALLOW_EXTERNAL_UPSTREAM === "1",
    trustProxy: env.TRUST_PROXY === "true" || env.TRUST_PROXY === "1",
    rateLimitIpMax: parsePositiveInt(env.RATE_LIMIT_IP_MAX, 20),
    rateLimitEmailMax: parsePositiveInt(env.RATE_LIMIT_EMAIL_MAX, 10),
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    now: () => Date.now(),
  };
}
