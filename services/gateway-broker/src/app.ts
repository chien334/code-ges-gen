import type { BrokerConfig } from "./config.ts";
import type { Store } from "./db/store.ts";
import type { LiteLLMClient } from "./litellm/client.ts";
import { handleAdminRoute } from "./routes/admin.ts";
import { handleOAuthRoute } from "./routes/oauth.ts";
import { hashPassword, newId, randomHex } from "./security/crypto.ts";
import { htmlResponse, jsonResponse, type ServerIpProvider } from "./security/headers.ts";
import { SlidingWindowRateLimiter } from "./security/rate-limit.ts";
import { validateEmail } from "./security/validators.ts";
import { resolveLang } from "./ui/i18n.ts";
import { renderLandingPage } from "./ui/login-page.ts";

export interface BrokerApp {
  fetch(req: Request, server?: ServerIpProvider): Promise<Response>;
  bootstrapAdmin(): Promise<boolean>;
  startMaintenance(): void;
  stopMaintenance(): void;
}

export function createApp(deps: {
  config: BrokerConfig;
  store: Store;
  litellm: LiteLLMClient;
  rateLimiter?: SlidingWindowRateLimiter;
}): BrokerApp {
  const rateLimiter = deps.rateLimiter ?? new SlidingWindowRateLimiter();
  let cleanupTimer: ReturnType<typeof setInterval> | null = null;

  async function bootstrapAdmin(): Promise<boolean> {
    const { bootstrapAdminEmail, bootstrapAdminPassword, bootstrapAdminName } = deps.config;
    if (!bootstrapAdminEmail || !bootstrapAdminPassword) return false;

    const adminCount = await deps.store.countAdmins();
    if (adminCount > 0) return false;

    const validEmail = validateEmail(bootstrapAdminEmail);
    if (!validEmail) {
      throw new Error("BOOTSTRAP_ADMIN_EMAIL is not a valid email address");
    }
    if (bootstrapAdminPassword.length < 8) {
      throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be at least 8 characters");
    }

    const existing = await deps.store.getUserByEmail(validEmail);
    if (existing) return false;

    const adminUser = await deps.store.createUser({
      id: newId(),
      email: validEmail,
      name: bootstrapAdminName,
      password_hash: await hashPassword(bootstrapAdminPassword),
      role: "admin",
      status: "active",
      team_id: null,
      allowed_models: [],
      max_budget_usd: null,
      rpm_limit: null,
      tpm_limit: null,
    });

    await deps.store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "system.bootstrap_admin",
      target_type: "user",
      target_id: adminUser.id,
      details_json: { email: adminUser.email },
    });

    console.log(JSON.stringify({ event: "bootstrap_admin_created", email: adminUser.email }));
    return true;
  }

  function startMaintenance(): void {
    const runCleanup = async () => {
      try {
        await deps.store.cleanupRetention(deps.config.auditRetentionDays, new Date(deps.config.now()));
      } catch (err) {
        console.error("Retention cleanup error:", err instanceof Error ? err.message : "unknown");
      }
    };
    void runCleanup();
    cleanupTimer = setInterval(runCleanup, 6 * 3600 * 1000);
    cleanupTimer.unref();
  }

  function stopMaintenance(): void {
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
  }

  async function fetchHandler(req: Request, server?: ServerIpProvider): Promise<Response> {
    try {
      const url = new URL(req.url);
      const method = req.method.toUpperCase();

      if (method === "GET" && url.pathname === "/healthz") {
        const litellmHealth = await deps.litellm.checkHealth();
        return jsonResponse({
          ok: true,
          service: "codevista-gateway-broker",
          litellm: litellmHealth,
        });
      }

      if (method === "GET" && url.pathname === "/") {
        const cspNonce = randomHex(16);
        const lang = resolveLang(req);
        return htmlResponse(renderLandingPage({ lang, cspNonce }), 200, cspNonce);
      }

      const oauthRes = await handleOAuthRoute(
        req,
        url,
        {
          config: deps.config,
          store: deps.store,
          litellm: deps.litellm,
          rateLimiter,
        },
        server,
      );
      if (oauthRes) return oauthRes;

      const adminRes = await handleAdminRoute(
        req,
        url,
        {
          config: deps.config,
          store: deps.store,
          litellm: deps.litellm,
          rateLimiter,
        },
        server,
      );
      if (adminRes) return adminRes;

      return jsonResponse({ error: "not_found" }, 404);
    } catch (err) {
      console.error("Unhandled request error:", err instanceof Error ? err.message : "unknown");
      return jsonResponse({ error: "internal_error" }, 500);
    }
  }

  return {
    fetch: fetchHandler,
    bootstrapAdmin,
    startMaintenance,
    stopMaintenance,
  };
}
