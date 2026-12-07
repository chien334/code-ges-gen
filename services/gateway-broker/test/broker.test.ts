import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { createApp } from "../src/app.ts";
import { loadConfig, type BrokerConfig } from "../src/config.ts";
import { MemoryStore } from "../src/db/memory-store.ts";
import {
  HttpLiteLLMClient,
  type AddModelInput,
  type GenerateKeyInput,
  type GenerateKeyResult,
  type KeyInfoResult,
  type LiteLLMClient,
} from "../src/litellm/client.ts";
import { sha256Hex } from "../src/security/crypto.ts";
import { validateInternalApiBase } from "../src/security/validators.ts";
import type { LiteLLMModelInfo } from "../src/types.ts";

class FakeLiteLLMClient implements LiteLLMClient {
  healthStatus: "ok" | "degraded" = "ok";
  models: LiteLLMModelInfo[] = [
    {
      id: "model-1",
      model_name: "qwen2.5-coder",
      litellm_model: "openai/qwen2.5-coder",
      api_base: "http://mock-llm:9000/v1",
      rpm: null,
      tpm: null,
      model_info: { id: "model-1" },
    },
    {
      id: "model-2",
      model_name: "deepseek-r1",
      litellm_model: "openai/deepseek-r1",
      api_base: "http://192.168.82.50:11434/v1",
      rpm: null,
      tpm: null,
      model_info: { id: "model-2" },
    },
  ];
  ensuredUsers: Array<{ id: string; email: string; name: string }> = [];
  ensuredTeams: string[] = [];
  generatedInputs: GenerateKeyInput[] = [];
  deletedTokenHashes: string[] = [];
  keysByRaw = new Map<
    string,
    {
      token: string;
      user_id: string;
      expires: string | null;
      max_budget: number | null;
      spend: number;
      models: string[];
      metadata: Record<string, unknown>;
    }
  >();
  tokenHashToRaw = new Map<string, string>();
  private keySeq = 0;

  async checkHealth(): Promise<"ok" | "degraded"> {
    return this.healthStatus;
  }

  async ensureUser(user: { id: string; email: string; name: string }): Promise<void> {
    this.ensuredUsers.push(user);
  }

  async ensureTeam(team: { id: string; name: string }): Promise<void> {
    this.ensuredTeams.push(team.id);
  }

  async generateKey(input: GenerateKeyInput): Promise<GenerateKeyResult> {
    this.keySeq++;
    const rawKey = `sk-cvtest-${String(this.keySeq).padStart(4, "0")}-${Math.random().toString(36).slice(2, 10)}`;
    const tokenHash = sha256Hex(`litellm:${rawKey}`);
    const ttlMatch = /^(\d+)s$/.exec(input.duration);
    const ttlSeconds = ttlMatch ? Number.parseInt(ttlMatch[1]!, 10) : 28800;
    const expires = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    this.keysByRaw.set(rawKey, {
      token: tokenHash,
      user_id: input.user_id,
      expires,
      max_budget: input.max_budget ?? null,
      spend: 0.12,
      models: input.models ?? [],
      metadata: input.metadata,
    });
    this.tokenHashToRaw.set(tokenHash, rawKey);
    this.generatedInputs.push(input);

    return {
      key: rawKey,
      token: tokenHash,
      expires,
    };
  }

  async deleteKeys(tokenHashes: string[]): Promise<void> {
    for (const h of tokenHashes) {
      this.deletedTokenHashes.push(h);
      const raw = this.tokenHashToRaw.get(h);
      if (raw) {
        this.keysByRaw.delete(raw);
        this.tokenHashToRaw.delete(h);
      }
    }
  }

  async getKeyInfo(key: string): Promise<KeyInfoResult | null> {
    const rec = this.keysByRaw.get(key);
    if (!rec) return null;
    return {
      token: rec.token,
      user_id: rec.user_id,
      expires: rec.expires,
      max_budget: rec.max_budget,
      spend: rec.spend,
      models: rec.models,
      metadata: rec.metadata,
    };
  }

  async listModels(): Promise<LiteLLMModelInfo[]> {
    return [...this.models];
  }

  async addModel(input: AddModelInput): Promise<LiteLLMModelInfo> {
    const created: LiteLLMModelInfo = {
      id: `model-${this.models.length + 1}`,
      model_name: input.model_name,
      litellm_model: input.litellm_model,
      api_base: input.api_base,
      rpm: input.rpm ?? null,
      tpm: input.tpm ?? null,
      model_info: { id: `model-${this.models.length + 1}` },
    };
    this.models.push(created);
    return created;
  }

  async deleteModel(id: string): Promise<void> {
    this.models = this.models.filter((m) => m.id !== id);
  }
}

function makePkcePair(): { verifier: string; challenge: string } {
  const verifier = "codevista-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  return { verifier, challenge };
}

function extractHiddenInput(html: string, name: string): string {
  const re = new RegExp(`<input[^>]+name="${name}"[^>]+value="([^"]*)"`, "i");
  const match = re.exec(html);
  return match?.[1] ?? "";
}

function extractCookiePair(res: Response, cookieName: string): string {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const first = raw.split(";")[0] ?? "";
    if (first.startsWith(`${cookieName}=`)) {
      return first;
    }
  }
  const single = res.headers.get("set-cookie");
  if (single) {
    const first = single.split(";")[0] ?? "";
    if (first.startsWith(`${cookieName}=`)) return first;
  }
  return "";
}

async function createTestHarness(overrides: Partial<BrokerConfig> = {}) {
  let currentNow = Date.now();
  const baseConfig = loadConfig({
    PORT: "4100",
    PUBLIC_BASE_URL: "http://192.168.82.180:4100",
    PUBLIC_GATEWAY_URL: "http://192.168.82.180:4000",
    LITELLM_URL: "http://litellm:4000",
    LITELLM_MASTER_KEY: "sk-master-test",
    BOOTSTRAP_ADMIN_EMAIL: "admin@codevista.local",
    BOOTSTRAP_ADMIN_PASSWORD: "AdminPassword123!",
    BOOTSTRAP_ADMIN_NAME: "Root Admin",
    LANGFUSE_PUBLIC_URL: "http://192.168.82.180:3000",
    TRUST_PROXY: "true",
  });
  const config: BrokerConfig = {
    ...baseConfig,
    now: () => currentNow,
    ...overrides,
  };
  const store = new MemoryStore();
  const litellm = new FakeLiteLLMClient();
  const app = createApp({ config, store, litellm });
  await app.bootstrapAdmin();

  const advanceTime = (ms: number) => {
    currentNow += ms;
  };

  async function loginAsAdmin(email = "admin@codevista.local", password = "AdminPassword123!") {
    const res = await app.fetch(
      new Request("http://broker.local/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.2" },
        body: JSON.stringify({ email, password }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { csrfToken: string; user: { id: string; email: string } };
    const sessionCookie = extractCookiePair(res, "cv_admin_session");
    const csrfCookie = extractCookiePair(res, "cv_admin_csrf");
    expect(sessionCookie).toContain("cv_admin_session=");
    return {
      cookieHeader: `${sessionCookie}; ${csrfCookie}`,
      csrfToken: data.csrfToken,
      user: data.user,
    };
  }

  async function createUserViaAdmin(
    adminAuth: { cookieHeader: string; csrfToken: string },
    input: {
      email: string;
      name: string;
      password: string;
      role?: "user" | "manager" | "admin";
      team_id?: string | null;
      default_project_id?: string | null;
      allowed_models?: string[];
      max_budget_usd?: number | null;
      rpm_limit?: number | null;
      tpm_limit?: number | null;
    },
  ) {
    const res = await app.fetch(
      new Request("http://broker.local/admin/api/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminAuth.cookieHeader,
          "X-CSRF-Token": adminAuth.csrfToken,
        },
        body: JSON.stringify(input),
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { user: { id: string; email: string } };
    return body.user;
  }

  return {
    config,
    store,
    litellm,
    app,
    advanceTime,
    loginAsAdmin,
    createUserViaAdmin,
  };
}

describe("CodeVista Gateway Broker", () => {
  test("healthz, landing page, strict headers, and branding invariants", async () => {
    const { app, litellm } = await createTestHarness();

    const healthOk = await app.fetch(new Request("http://broker.local/healthz"));
    expect(healthOk.status).toBe(200);
    expect(await healthOk.json()).toEqual({
      ok: true,
      service: "codevista-gateway-broker",
      litellm: "ok",
    });

    litellm.healthStatus = "degraded";
    const healthDeg = await app.fetch(new Request("http://broker.local/healthz"));
    expect(healthDeg.status).toBe(200);
    expect(await healthDeg.json()).toEqual({
      ok: true,
      service: "codevista-gateway-broker",
      litellm: "degraded",
    });

    const landing = await app.fetch(new Request("http://broker.local/"));
    expect(landing.status).toBe(200);
    expect(landing.headers.get("x-frame-options")).toBe("DENY");
    expect(landing.headers.get("x-content-type-options")).toBe("nosniff");
    expect(landing.headers.get("referrer-policy")).toBe("no-referrer");
    expect(landing.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const html = await landing.text();
    expect(html).toContain("CodeVista");
    expect(html.toLowerCase()).not.toContain("antigravity");
    expect(html.toLowerCase()).not.toContain("opencode");
    expect(html).not.toContain("innerHTML");

    const adminPage = await app.fetch(new Request("http://broker.local/admin"));
    expect(adminPage.status).toBe(200);
    const adminHtml = await adminPage.text();
    expect(adminHtml).toContain("CodeVista Admin Console");
    expect(adminHtml.toLowerCase()).not.toContain("antigravity");
    expect(adminHtml.toLowerCase()).not.toContain("opencode");
    expect(adminHtml).not.toContain("innerHTML");
    expect(adminHtml).toContain("TIẾNG VIỆT");
  });

  test("bootstrap admin runs only when zero admins exist", async () => {
    const h = await createTestHarness();
    expect(await h.store.countAdmins()).toBe(1);
    const createdAgain = await h.app.bootstrapAdmin();
    expect(createdAgain).toBe(false);
    expect(await h.store.countAdmins()).toBe(1);
  });

  test("GET /oauth/authorize rejects open-redirect, non-loopback, userinfo, fragment, query, extra path", async () => {
    const { app } = await createTestHarness();
    const { challenge } = makePkcePair();

    const badRedirects = [
      "https://evil.com/callback",
      "http://127.0.0.1.evil.com:8080/callback",
      "http://127.0.0.1:8080/callback/extra",
      "http://127.0.0.1:8080/other",
      "http://127.0.0.1:8080/callback?next=https://evil.com",
      "http://127.0.0.1:8080/callback#frag",
      "http://user@127.0.0.1:8080/callback",
      "http://127.0.0.1/callback",
      "http://127.0.0.1:70000/callback",
    ];

    for (const bad of badRedirects) {
      const url = new URL("http://broker.local/oauth/authorize");
      url.searchParams.set("client_id", "codevista");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("code_challenge", challenge);
      url.searchParams.set("code_challenge_method", "S256");
      url.searchParams.set("state", "state_12345678");
      url.searchParams.set("redirect_uri", bad);

      const res = await app.fetch(new Request(url.toString()));
      expect(res.status).toBe(400);
      expect(res.headers.get("location")).toBeNull();
    }

    // Valid IPv6 loopback and localhost
    for (const good of [
      "http://127.0.0.1:54321/callback",
      "http://localhost:8080/callback",
      "http://[::1]:9000/callback",
    ]) {
      const url = new URL("http://broker.local/oauth/authorize");
      url.searchParams.set("client_id", "codevista");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("code_challenge", challenge);
      url.searchParams.set("code_challenge_method", "S256");
      url.searchParams.set("state", "state_12345678");
      url.searchParams.set("redirect_uri", good);

      const res = await app.fetch(new Request(url.toString()));
      expect(res.status).toBe(200);
    }
  });

  test("OAuth PKCE S256 full flow, CSRF check, disabled user check, mismatch, replay, and expiry", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();
    await h.createUserViaAdmin(admin, {
      email: "dev@codevista.local",
      name: "Dev User",
      password: "DevPassword123!",
      allowed_models: ["qwen2.5-coder"],
      max_budget_usd: 25,
      rpm_limit: 60,
      tpm_limit: 50000,
    });

    const { verifier, challenge } = makePkcePair();
    const redirectUri = "http://127.0.0.1:54321/callback";
    const state = "state-abcdef-1234";

    const authUrl = new URL("http://broker.local/oauth/authorize");
    authUrl.searchParams.set("client_id", "codevista");
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("device_id", "macbook-01");
    authUrl.searchParams.set("client_type", "cli");

    const authRes = await h.app.fetch(new Request(authUrl.toString()));
    expect(authRes.status).toBe(200);
    const authHtml = await authRes.text();
    const csrfToken = extractHiddenInput(authHtml, "csrf_token");
    const nonceCookie = extractCookiePair(authRes, "cv_oauth_nonce");
    expect(csrfToken.length).toBeGreaterThan(10);
    expect(nonceCookie).toContain("cv_oauth_nonce=");

    // Missing CSRF cookie rejected (403)
    const missingCookieRes = await h.app.fetch(
      new Request("http://broker.local/oauth/login", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          csrf_token: csrfToken,
          client_id: "codevista",
          response_type: "code",
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state,
          email: "dev@codevista.local",
          password: "DevPassword123!",
        }),
      }),
    );
    expect(missingCookieRes.status).toBe(403);

    // Note: first attempt burned single-use CSRF token, get a fresh authorize page
    const authRes2 = await h.app.fetch(new Request(authUrl.toString()));
    const csrf2 = extractHiddenInput(await authRes2.text(), "csrf_token");
    const nonceCookie2 = extractCookiePair(authRes2, "cv_oauth_nonce");

    // Wrong password returns 401 and provides fresh CSRF token
    const badPwRes = await h.app.fetch(
      new Request("http://broker.local/oauth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: nonceCookie2,
          "X-Forwarded-For": "10.0.0.50",
        },
        body: new URLSearchParams({
          csrf_token: csrf2,
          client_id: "codevista",
          response_type: "code",
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state,
          device_id: "macbook-01",
          client_type: "cli",
          email: "dev@codevista.local",
          password: "WrongPassword!",
        }),
      }),
    );
    expect(badPwRes.status).toBe(401);
    const csrf3 = extractHiddenInput(await badPwRes.text(), "csrf_token");

    // Valid login succeeds with 302 redirect
    const loginRes = await h.app.fetch(
      new Request("http://broker.local/oauth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: nonceCookie2,
          "X-Forwarded-For": "10.0.0.50",
        },
        body: new URLSearchParams({
          csrf_token: csrf3,
          client_id: "codevista",
          response_type: "code",
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state,
          device_id: "macbook-01",
          client_type: "cli",
          email: "dev@codevista.local",
          password: "DevPassword123!",
        }),
      }),
    );
    expect(loginRes.status).toBe(302);
    const location = new URL(loginRes.headers.get("location")!);
    expect(location.origin).toBe("http://127.0.0.1:54321");
    expect(location.pathname).toBe("/callback");
    expect(location.searchParams.get("state")).toBe(state);
    const code = location.searchParams.get("code")!;
    expect(code).toStartWith("cvac_");

    // Test PKCE mismatch on a separate auth code (burns code)
    const authResBadPkce = await h.app.fetch(new Request(authUrl.toString()));
    const csrfBadPkce = extractHiddenInput(await authResBadPkce.text(), "csrf_token");
    const cookieBadPkce = extractCookiePair(authResBadPkce, "cv_oauth_nonce");
    const loginBadPkce = await h.app.fetch(
      new Request("http://broker.local/oauth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookieBadPkce,
          "X-Forwarded-For": "10.0.0.51",
        },
        body: new URLSearchParams({
          csrf_token: csrfBadPkce,
          client_id: "codevista",
          response_type: "code",
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state,
          device_id: "macbook-01",
          client_type: "cli",
          email: "dev@codevista.local",
          password: "DevPassword123!",
        }),
      }),
    );
    const badCode = new URL(loginBadPkce.headers.get("location")!).searchParams.get("code")!;
    const pkceMismatchRes = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code: badCode,
          redirect_uri: redirectUri,
          code_verifier: "wrong-verifier-0123456789abcdefghijklmnopqrstuvwxyz",
        }),
      }),
    );
    expect(pkceMismatchRes.status).toBe(400);
    expect(await pkceMismatchRes.json()).toEqual({ error: "invalid_grant" });

    // Valid token exchange
    const tokenRes = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      }),
    );
    expect(tokenRes.status).toBe(200);
    const tokenBody = (await tokenRes.json()) as {
      access_token: string;
      token_type: string;
      expires_in: number;
      refresh_token: string;
      gateway_url: string;
      user: { email: string };
      models: string[];
    };
    expect(tokenBody.token_type).toBe("Bearer");
    expect(tokenBody.access_token).toStartWith("sk-cvtest-");
    expect(tokenBody.refresh_token).toStartWith("cvrt_");
    expect(tokenBody.gateway_url).toBe("http://192.168.82.180:4000");
    expect(tokenBody.user.email).toBe("dev@codevista.local");
    // Filtered by user's allowed_models!
    expect(tokenBody.models).toEqual(["qwen2.5-coder"]);

    // Verify plaintext access_token is NEVER stored in DB
    const storedKeys = await h.store.listIssuedKeys({}, new Date());
    expect(storedKeys.length).toBe(1);
    expect(storedKeys[0]!.key_prefix).toBe(tokenBody.access_token.slice(0, 8));
    expect(JSON.stringify(storedKeys)).not.toContain(tokenBody.access_token);

    // Auth code replay rejected!
    const replayRes = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      }),
    );
    expect(replayRes.status).toBe(400);
    expect(await replayRes.json()).toEqual({ error: "invalid_grant" });

    // Auth code expiry rejected
    const authResExp = await h.app.fetch(new Request(authUrl.toString()));
    const csrfExp = extractHiddenInput(await authResExp.text(), "csrf_token");
    const cookieExp = extractCookiePair(authResExp, "cv_oauth_nonce");
    const loginExp = await h.app.fetch(
      new Request("http://broker.local/oauth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookieExp,
          "X-Forwarded-For": "10.0.0.52",
        },
        body: new URLSearchParams({
          csrf_token: csrfExp,
          client_id: "codevista",
          response_type: "code",
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: "S256",
          state,
          device_id: "macbook-01",
          client_type: "cli",
          email: "dev@codevista.local",
          password: "DevPassword123!",
        }),
      }),
    );
    const expCode = new URL(loginExp.headers.get("location")!).searchParams.get("code")!;
    h.advanceTime(65_000);
    const expTokenRes = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code: expCode,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      }),
    );
    expect(expTokenRes.status).toBe(400);
    expect(await expTokenRes.json()).toEqual({ error: "invalid_grant" });
  });

  test("Login rate limiting returns 429 per email and per IP", async () => {
    const h = await createTestHarness({ rateLimitEmailMax: 3, rateLimitIpMax: 5 });
    const { challenge } = makePkcePair();
    const redirectUri = "http://127.0.0.1:54321/callback";
    const state = "state-ratelimit-1";

    for (let i = 0; i < 4; i++) {
      const authUrl = new URL("http://broker.local/oauth/authorize");
      authUrl.searchParams.set("client_id", "codevista");
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("code_challenge", challenge);
      authUrl.searchParams.set("code_challenge_method", "S256");
      authUrl.searchParams.set("state", state);

      const authRes = await h.app.fetch(new Request(authUrl.toString()));
      const csrf = extractHiddenInput(await authRes.text(), "csrf_token");
      const cookie = extractCookiePair(authRes, "cv_oauth_nonce");

      const loginRes = await h.app.fetch(
        new Request("http://broker.local/oauth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Cookie: cookie,
            "X-Forwarded-For": `10.1.0.${i + 1}`,
          },
          body: new URLSearchParams({
            csrf_token: csrf,
            client_id: "codevista",
            response_type: "code",
            redirect_uri: redirectUri,
            code_challenge: challenge,
            code_challenge_method: "S256",
            state,
            email: "victim@codevista.local",
            password: "WrongPassword123",
          }),
        }),
      );
      if (i < 3) {
        expect(loginRes.status).toBe(401);
      } else {
        expect(loginRes.status).toBe(429);
        expect(loginRes.headers.get("retry-after")).toBeTruthy();
      }
    }
  });

  test("Device Authorization Flow: pending -> slow_down -> approve -> exchange -> replay, deny, and expired", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();
    await h.createUserViaAdmin(admin, {
      email: "cli@codevista.local",
      name: "CLI User",
      password: "CliPassword123!",
    });

    // 1. Approve flow
    const dcRes = await h.app.fetch(
      new Request("http://broker.local/oauth/device/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: "codevista", device_id: "ssh-box-1", client_type: "cli" }),
      }),
    );
    expect(dcRes.status).toBe(200);
    const dc = (await dcRes.json()) as {
      device_code: string;
      user_code: string;
      verification_uri: string;
      verification_uri_complete: string;
      expires_in: number;
      interval: number;
    };
    expect(dc.device_code).toStartWith("cvdc_");
    expect(dc.user_code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(dc.verification_uri).toBe("http://192.168.82.180:4100/device");
    expect(dc.expires_in).toBe(600);
    expect(dc.interval).toBe(5);

    // First poll -> authorization_pending
    const poll1 = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dc.device_code,
        }),
      }),
    );
    expect(poll1.status).toBe(400);
    expect(await poll1.json()).toEqual({ error: "authorization_pending" });

    // Immediate second poll -> slow_down
    h.advanceTime(1000);
    const poll2 = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dc.device_code,
        }),
      }),
    );
    expect(poll2.status).toBe(400);
    expect(await poll2.json()).toEqual({ error: "slow_down" });

    // Approve via /device -> /device/approve
    const devPage = await h.app.fetch(new Request(`http://broker.local/device?user_code=${dc.user_code}`));
    expect(devPage.status).toBe(200);
    const devCsrf = extractHiddenInput(await devPage.text(), "csrf_token");
    const devCookie = extractCookiePair(devPage, "cv_device_nonce");

    const approveRes = await h.app.fetch(
      new Request("http://broker.local/device/approve", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: devCookie,
          "X-Forwarded-For": "10.0.0.70",
        },
        body: new URLSearchParams({
          csrf_token: devCsrf,
          user_code: dc.user_code,
          email: "cli@codevista.local",
          password: "CliPassword123!",
          action: "approve",
        }),
      }),
    );
    expect(approveRes.status).toBe(200);

    // Poll after approval -> 200 tokens
    h.advanceTime(5000);
    const pollOk = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dc.device_code,
        }),
      }),
    );
    expect(pollOk.status).toBe(200);
    const okBody = (await pollOk.json()) as { access_token: string; models: string[] };
    expect(okBody.access_token).toStartWith("sk-cvtest-");
    expect(okBody.models).toEqual(["qwen2.5-coder", "deepseek-r1"]);

    // Replay poll rejected
    const pollReplay = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dc.device_code,
        }),
      }),
    );
    expect(pollReplay.status).toBe(400);
    expect(await pollReplay.json()).toEqual({ error: "invalid_grant" });

    // 2. Deny flow
    const dcDenyRes = await h.app.fetch(
      new Request("http://broker.local/oauth/device/code", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: "codevista" }),
      }),
    );
    const dcDeny = (await dcDenyRes.json()) as { device_code: string; user_code: string };
    const devPage2 = await h.app.fetch(new Request("http://broker.local/device"));
    const devCsrf2 = extractHiddenInput(await devPage2.text(), "csrf_token");
    const devCookie2 = extractCookiePair(devPage2, "cv_device_nonce");

    const denyPost = await h.app.fetch(
      new Request("http://broker.local/device/approve", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: devCookie2,
          "X-Forwarded-For": "10.0.0.71",
        },
        body: new URLSearchParams({
          csrf_token: devCsrf2,
          user_code: dcDeny.user_code,
          email: "cli@codevista.local",
          password: "CliPassword123!",
          action: "deny",
        }),
      }),
    );
    expect(denyPost.status).toBe(200);

    const pollDenied = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dcDeny.device_code,
        }),
      }),
    );
    expect(pollDenied.status).toBe(400);
    expect(await pollDenied.json()).toEqual({ error: "access_denied" });

    // 3. Expired flow
    const dcExpRes = await h.app.fetch(
      new Request("http://broker.local/oauth/device/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: "codevista" }),
      }),
    );
    const dcExp = (await dcExpRes.json()) as { device_code: string };
    h.advanceTime(601_000);
    const pollExp = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dcExp.device_code,
        }),
      }),
    );
    expect(pollExp.status).toBe(400);
    expect(await pollExp.json()).toEqual({ error: "expired_token" });
  });

  test("Refresh token rotation deletes old key, and reuse detection revokes entire family + LiteLLM keys", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();
    await h.createUserViaAdmin(admin, {
      email: "rot@codevista.local",
      name: "Rotation User",
      password: "RotPassword123!",
    });

    // Issue initial session via device code
    const dcRes = await h.app.fetch(
      new Request("http://broker.local/oauth/device/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: "codevista" }),
      }),
    );
    const dc = (await dcRes.json()) as { device_code: string; user_code: string };
    const devPage = await h.app.fetch(new Request("http://broker.local/device"));
    const csrf = extractHiddenInput(await devPage.text(), "csrf_token");
    const cookie = extractCookiePair(devPage, "cv_device_nonce");
    await h.app.fetch(
      new Request("http://broker.local/device/approve", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, "X-Forwarded-For": "10.0.0.80" },
        body: new URLSearchParams({
          csrf_token: csrf,
          user_code: dc.user_code,
          email: "rot@codevista.local",
          password: "RotPassword123!",
          action: "approve",
        }),
      }),
    );

    const t1Res = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dc.device_code,
        }),
      }),
    );
    const t1 = (await t1Res.json()) as { access_token: string; refresh_token: string };
    const sk1Info = await h.litellm.getKeyInfo(t1.access_token);
    expect(sk1Info).not.toBeNull();

    // Rotate t1 -> t2
    const t2Res = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: t1.refresh_token }),
      }),
    );
    expect(t2Res.status).toBe(200);
    const t2 = (await t2Res.json()) as { access_token: string; refresh_token: string };
    expect(t2.access_token).not.toBe(t1.access_token);
    expect(t2.refresh_token).not.toBe(t1.refresh_token);
    // Old LiteLLM key deleted
    expect(h.litellm.deletedTokenHashes).toContain(sk1Info!.token!);
    expect(await h.litellm.getKeyInfo(t1.access_token)).toBeNull();

    const sk2Info = await h.litellm.getKeyInfo(t2.access_token);
    expect(sk2Info).not.toBeNull();

    // Replay t1.refresh_token -> REUSE DETECTION!
    const reuseRes = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: t1.refresh_token }),
      }),
    );
    expect(reuseRes.status).toBe(400);
    expect(await reuseRes.json()).toEqual({
      error: "invalid_grant",
      error_description: "Refresh token reuse detected; session revoked",
    });

    // t2's LiteLLM key MUST now be deleted & t2's refresh_token MUST be revoked!
    expect(h.litellm.deletedTokenHashes).toContain(sk2Info!.token!);
    expect(await h.litellm.getKeyInfo(t2.access_token)).toBeNull();

    const t2RefreshAfterReuse = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: t2.refresh_token }),
      }),
    );
    expect(t2RefreshAfterReuse.status).toBe(400);

    const userinfoAfterReuse = await h.app.fetch(
      new Request("http://broker.local/oauth/userinfo", {
        headers: { Authorization: `Bearer ${t2.access_token}` },
      }),
    );
    expect(userinfoAfterReuse.status).toBe(401);
  });

  test("Userinfo, /oauth/revoke, Admin immediate revoke, and disabling user", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();

    // Create team first
    const teamRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/teams", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: admin.cookieHeader,
          "X-CSRF-Token": admin.csrfToken,
        },
        body: JSON.stringify({ name: "Platform", allowed_models: ["qwen2.5-coder"] }),
      }),
    );
    expect(teamRes.status).toBe(201);
    const { team } = (await teamRes.json()) as { team: { id: string; name: string } };

    const user = await h.createUserViaAdmin(admin, {
      email: "eng@codevista.local",
      name: "Engineer",
      password: "EngPassword123!",
      team_id: team.id,
    });

    async function mintDeviceSession() {
      const dcRes = await h.app.fetch(
        new Request("http://broker.local/oauth/device/code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: "codevista", device_id: "laptop", client_type: "cli" }),
        }),
      );
      const dc = (await dcRes.json()) as { device_code: string; user_code: string };
      const dp = await h.app.fetch(new Request("http://broker.local/device"));
      const csrf = extractHiddenInput(await dp.text(), "csrf_token");
      const cookie = extractCookiePair(dp, "cv_device_nonce");
      await h.app.fetch(
        new Request("http://broker.local/device/approve", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, "X-Forwarded-For": "10.0.0.90" },
          body: new URLSearchParams({
            csrf_token: csrf,
            user_code: dc.user_code,
            email: "eng@codevista.local",
            password: "EngPassword123!",
            action: "approve",
          }),
        }),
      );
      const tokRes = await h.app.fetch(
        new Request("http://broker.local/oauth/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
            device_code: dc.device_code,
          }),
        }),
      );
      return (await tokRes.json()) as { access_token: string; refresh_token: string };
    }

    const s1 = await mintDeviceSession();

    // Userinfo valid
    const uiRes = await h.app.fetch(
      new Request("http://broker.local/oauth/userinfo", {
        headers: { Authorization: `Bearer ${s1.access_token}` },
      }),
    );
    expect(uiRes.status).toBe(200);
    const uiBody = (await uiRes.json()) as {
      user: { email: string; team: string | null };
      gateway_url: string;
      models: string[];
      spend_usd: number;
    };
    expect(uiBody.user.email).toBe("eng@codevista.local");
    expect(uiBody.user.team).toBe("Platform");
    expect(uiBody.models).toEqual(["qwen2.5-coder"]);
    expect(JSON.stringify(uiBody)).not.toContain(s1.access_token);

    // Revoke via /oauth/revoke using access_token
    const revRes = await h.app.fetch(
      new Request("http://broker.local/oauth/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: s1.access_token }),
      }),
    );
    expect(revRes.status).toBe(200);
    expect(await revRes.json()).toEqual({ revoked: true });

    const uiAfterRevoke = await h.app.fetch(
      new Request("http://broker.local/oauth/userinfo", {
        headers: { Authorization: `Bearer ${s1.access_token}` },
      }),
    );
    expect(uiAfterRevoke.status).toBe(401);

    // Mint two more sessions, then test immediate admin kill switch
    const s2 = await mintDeviceSession();
    const s3 = await mintDeviceSession();

    // Mutating admin route without CSRF fails 403
    const noCsrfRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/users/${user.id}/revoke`, {
        method: "POST",
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    expect(noCsrfRes.status).toBe(403);

    const killRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/users/${user.id}/revoke`, {
        method: "POST",
        headers: { Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
      }),
    );
    expect(killRes.status).toBe(200);
    const killBody = (await killRes.json()) as { revokedTokens: number; revokedKeys: number };
    expect(killBody.revokedTokens).toBeGreaterThanOrEqual(2);
    expect(killBody.revokedKeys).toBe(2);

    expect(
      (
        await h.app.fetch(
          new Request("http://broker.local/oauth/userinfo", {
            headers: { Authorization: `Bearer ${s2.access_token}` },
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await h.app.fetch(
          new Request("http://broker.local/oauth/token", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ grant_type: "refresh_token", refresh_token: s3.refresh_token }),
          }),
        )
      ).status,
    ).toBe(400);

    // Mint s4 then disable user via PATCH -> auto-revokes s4
    const s4 = await mintDeviceSession();
    const disableRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/users/${user.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: admin.cookieHeader,
          "X-CSRF-Token": admin.csrfToken,
        },
        body: JSON.stringify({ status: "disabled" }),
      }),
    );
    expect(disableRes.status).toBe(200);
    const disableBody = (await disableRes.json()) as { revokedKeys: number; user: { status: string } };
    expect(disableBody.user.status).toBe("disabled");
    expect(disableBody.revokedKeys).toBe(1);

    expect(
      (
        await h.app.fetch(
          new Request("http://broker.local/oauth/userinfo", {
            headers: { Authorization: `Bearer ${s4.access_token}` },
          }),
        )
      ).status,
    ).toBe(401);
  });

  test("/admin/api/models allows internal endpoints and rejects public internet URLs/IPs", async () => {
    // Unit checks on validator
    const validBases = [
      "http://192.168.82.50:11434",
      "http://10.0.0.15:8000/v1",
      "http://172.16.10.2:8000",
      "http://127.0.0.1:11434",
      "http://[::1]:11434/v1",
      "http://[fd12:3456:789a::1]:8000",
      "http://host.docker.internal:11434",
      "http://mock-llm:9000",
      "http://ollama:11434/v1",
      "http://vllm.local:8000",
      "http://gpu.internal:8000",
      "http://llm.lan:8000",
    ];
    for (const u of validBases) {
      expect(validateInternalApiBase(u).ok).toBe(true);
    }

    const invalidBases = [
      "https://api.openai.com/v1",
      "https://openrouter.ai/api/v1",
      "http://8.8.8.8:8000",
      "http://169.254.169.254/latest/meta-data",
      "http://0.0.0.0:8000",
      "http://[::ffff:8.8.8.8]:8000",
      "http://0x08080808:8000",
      "http://user:pass@192.168.1.5:8000",
      "ftp://192.168.1.5:21",
    ];
    for (const u of invalidBases) {
      expect(validateInternalApiBase(u).ok).toBe(false);
    }

    // Integration checks via /admin/api/models
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();

    for (const good of ["http://192.168.82.50:11434", "http://host.docker.internal:11434", "http://mock-llm:9000"]) {
      const res = await h.app.fetch(
        new Request("http://broker.local/admin/api/models", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: admin.cookieHeader,
            "X-CSRF-Token": admin.csrfToken,
          },
          body: JSON.stringify({
            model_name: `model-${Math.random().toString(36).slice(2, 6)}`,
            litellm_model: "openai/local-model",
            api_base: good,
          }),
        }),
      );
      expect(res.status).toBe(201);
    }

    for (const bad of ["https://api.openai.com/v1", "https://openrouter.ai/api/v1", "http://8.8.8.8:8000"]) {
      const res = await h.app.fetch(
        new Request("http://broker.local/admin/api/models", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: admin.cookieHeader,
            "X-CSRF-Token": admin.csrfToken,
          },
          body: JSON.stringify({
            model_name: "evil-cloud",
            litellm_model: "openai/gpt-4o",
            api_base: bad,
          }),
        }),
      );
      expect(res.status).toBe(400);
    }
  });

  test("/admin/api/audit-logs filtering, Langfuse links, /admin/api/stats, and retention cleanup", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();

    const now = new Date(h.config.now());
    await h.store.insertMaskedIoLog({
      id: "log-1",
      created_at: new Date(now.getTime() - 1000 * 60),
      trace_id: "trace-abc",
      status: "success",
      user_id: "u-1",
      user_email: "alice@codevista.local",
      team_id: null,
      key_alias: "cv-u1-1111",
      session_id: "sess-1",
      client_type: "cli",
      model: "qwen2.5-coder",
      prompt_tokens: 100,
      completion_tokens: 50,
      total_tokens: 150,
      cost_usd: 0.0025,
      latency_ms: 420,
      secrets_masked_count: 2,
      secrets_masked_rules: ["AWS_ACCESS_KEY", "BEARER_TOKEN"],
      input_json: { prompt: "check key [REDACTED]" },
      output_json: { answer: "done" },
      error_message: null,
    });

    await h.store.insertMaskedIoLog({
      id: "log-2",
      created_at: new Date(now.getTime() - 40 * 24 * 3600 * 1000), // 40 days old
      trace_id: "trace-old",
      status: "error",
      user_id: "u-2",
      user_email: "bob@codevista.local",
      team_id: null,
      key_alias: "cv-u2-2222",
      session_id: "sess-2",
      client_type: "desktop",
      model: "deepseek-r1",
      prompt_tokens: 20,
      completion_tokens: 0,
      total_tokens: 20,
      cost_usd: 0.0005,
      latency_ms: 150,
      secrets_masked_count: 0,
      secrets_masked_rules: [],
      input_json: { prompt: "old prompt" },
      output_json: null,
      error_message: "upstream timeout",
    });

    // Query with filters
    const auditRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/audit-logs?model=qwen2.5-coder&q=REDACTED&limit=500", {
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      logs: Array<{ id: string; langfuse_url: string | null; secrets_masked_count: number }>;
      total: number;
      limit: number;
    };
    expect(auditBody.limit).toBe(100);
    expect(auditBody.total).toBe(1);
    expect(auditBody.logs[0]!.id).toBe("log-1");
    expect(auditBody.logs[0]!.langfuse_url).toBe("http://192.168.82.180:3000/trace/trace-abc");
    expect(auditBody.logs[0]!.secrets_masked_count).toBe(2);

    // Stats
    const statsRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/stats", {
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as {
      requests_24h: number;
      tokens_24h: number;
      secrets_masked_24h: number;
      total_requests: number;
    };
    expect(stats.requests_24h).toBe(1);
    expect(stats.tokens_24h).toBe(150);
    expect(stats.secrets_masked_24h).toBe(2);
    expect(stats.total_requests).toBe(2);

    // Retention cleanup (30 days)
    const cleanup = await h.store.cleanupRetention(30, now);
    expect(cleanup.deletedLogs).toBe(1);

    const afterCleanup = await h.app.fetch(
      new Request("http://broker.local/admin/api/audit-logs", {
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    const afterBody = (await afterCleanup.json()) as { total: number; logs: Array<{ id: string }> };
    expect(afterBody.total).toBe(1);
    expect(afterBody.logs[0]!.id).toBe("log-1");
  });

  test("End-to-end HTTP Bun.serve with HttpLiteLLMClient, reset-password, session revoke, model delete, and admin events", async () => {
    const fakeKeys = new Map<string, { token: string; user_id: string; metadata: Record<string, unknown> }>();
    const fakeModels: Array<{
      model_name: string;
      litellm_params: { model: string; api_base: string };
      model_info: { id: string };
    }> = [
      {
        model_name: "local-coder",
        litellm_params: { model: "openai/local-coder", api_base: "http://mock-llm:9000/v1" },
        model_info: { id: "m-local-1" },
      },
    ];
    let keyCounter = 0;

    const mockLitellmServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/health/readiness") {
          return Response.json({ status: "healthy" });
        }
        if (req.headers.get("authorization") !== "Bearer sk-real-master") {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }
        if (url.pathname === "/user/new" || url.pathname === "/team/new") {
          return Response.json({ ok: true });
        }
        if (url.pathname === "/key/generate") {
          keyCounter++;
          const body = (await req.json()) as { user_id: string; metadata: Record<string, unknown> };
          const key = `sk-http-${keyCounter}`;
          const token = sha256Hex(`http:${key}`);
          fakeKeys.set(key, { token, user_id: body.user_id, metadata: body.metadata });
          return Response.json({
            key,
            token,
            expires: new Date(Date.now() + 3600_000).toISOString(),
          });
        }
        if (url.pathname === "/key/delete") {
          const body = (await req.json()) as { keys: string[] };
          for (const [k, v] of fakeKeys.entries()) {
            if (body.keys.includes(v.token)) fakeKeys.delete(k);
          }
          return Response.json({ deleted_keys: body.keys });
        }
        if (url.pathname === "/key/info") {
          const key = url.searchParams.get("key") ?? "";
          const found = fakeKeys.get(key);
          if (!found) return Response.json({ error: "not_found" }, { status: 404 });
          return Response.json({
            key: found.token,
            info: {
              token: found.token,
              user_id: found.user_id,
              max_budget: 50,
              spend: 0,
              models: ["local-coder"],
              metadata: found.metadata,
            },
          });
        }
        if (url.pathname === "/model/info") {
          return Response.json({ data: fakeModels });
        }
        if (url.pathname === "/model/new") {
          const body = (await req.json()) as {
            model_name: string;
            litellm_params: { model: string; api_base: string };
          };
          const id = `m-${fakeModels.length + 1}`;
          fakeModels.push({ model_name: body.model_name, litellm_params: body.litellm_params, model_info: { id } });
          return Response.json({ model_id: id, model_info: { id } });
        }
        if (url.pathname === "/model/delete") {
          const body = (await req.json()) as { id: string };
          const idx = fakeModels.findIndex((m) => m.model_info.id === body.id);
          if (idx >= 0) fakeModels.splice(idx, 1);
          return Response.json({ deleted: true });
        }
        return Response.json({ error: "not_found" }, { status: 404 });
      },
    });

    const config = loadConfig({
      PORT: "0",
      PUBLIC_BASE_URL: "http://127.0.0.1:4100",
      PUBLIC_GATEWAY_URL: "http://127.0.0.1:4000",
      LITELLM_URL: `http://127.0.0.1:${mockLitellmServer.port}`,
      LITELLM_MASTER_KEY: "sk-real-master",
      BOOTSTRAP_ADMIN_EMAIL: "admin@codevista.local",
      BOOTSTRAP_ADMIN_PASSWORD: "AdminPassword123!",
    });
    const store = new MemoryStore();
    const litellm = new HttpLiteLLMClient(config.litellmUrl, config.litellmMasterKey);
    const app = createApp({ config, store, litellm });
    await app.bootstrapAdmin();

    const brokerServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req, srv) {
        return app.fetch(req, srv);
      },
    });

    try {
      const baseUrl = `http://127.0.0.1:${brokerServer.port}`;
      const hz = await fetch(`${baseUrl}/healthz`);
      expect(hz.status).toBe(200);
      expect(await hz.json()).toEqual({
        ok: true,
        service: "codevista-gateway-broker",
        litellm: "ok",
      });

      // Login admin
      const loginRes = await fetch(`${baseUrl}/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "admin@codevista.local", password: "AdminPassword123!" }),
      });
      expect(loginRes.status).toBe(200);
      const { csrfToken } = (await loginRes.json()) as { csrfToken: string };
      const cookieHeader = `${extractCookiePair(loginRes, "cv_admin_session")}; ${extractCookiePair(loginRes, "cv_admin_csrf")}`;

      // GET /admin/api/me
      const meRes = await fetch(`${baseUrl}/admin/api/me`, { headers: { Cookie: cookieHeader } });
      expect(meRes.status).toBe(200);

      // Create user + reset password
      const cuRes = await fetch(`${baseUrl}/admin/api/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieHeader, "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ email: "member@codevista.local", name: "Member", password: "OldPassword123!" }),
      });
      expect(cuRes.status).toBe(201);
      const { user } = (await cuRes.json()) as { user: { id: string } };

      const rpRes = await fetch(`${baseUrl}/admin/api/users/${user.id}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieHeader, "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ password: "NewPassword456!" }),
      });
      expect(rpRes.status).toBe(200);

      // Device login with NEW password
      const dcRes = await fetch(`${baseUrl}/oauth/device/code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: "codevista", device_id: "node-1", client_type: "cli" }),
      });
      const dc = (await dcRes.json()) as { device_code: string; user_code: string };

      const devPage = await fetch(`${baseUrl}/device`);
      const devCsrf = extractHiddenInput(await devPage.text(), "csrf_token");
      const devCookie = extractCookiePair(devPage, "cv_device_nonce");
      const appRes = await fetch(`${baseUrl}/device/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: devCookie },
        body: new URLSearchParams({
          csrf_token: devCsrf,
          user_code: dc.user_code,
          email: "member@codevista.local",
          password: "NewPassword456!",
          action: "approve",
        }),
      });
      expect(appRes.status).toBe(200);

      const tokRes = await fetch(`${baseUrl}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: dc.device_code,
        }),
      });
      expect(tokRes.status).toBe(200);
      const tok = (await tokRes.json()) as { access_token: string; models: string[] };
      expect(tok.access_token).toStartWith("sk-http-");
      expect(tok.models).toEqual(["local-coder"]);

      // Userinfo via real HttpLiteLLMClient
      const uiRes = await fetch(`${baseUrl}/oauth/userinfo`, {
        headers: { Authorization: `Bearer ${tok.access_token}` },
      });
      expect(uiRes.status).toBe(200);

      // List sessions & revoke by session id
      const sessRes = await fetch(`${baseUrl}/admin/api/sessions?active=true`, {
        headers: { Cookie: cookieHeader },
      });
      const { sessions } = (await sessRes.json()) as { sessions: Array<{ id: string }> };
      expect(sessions.length).toBe(1);

      const revSess = await fetch(`${baseUrl}/admin/api/sessions/${sessions[0]!.id}/revoke`, {
        method: "POST",
        headers: { Cookie: cookieHeader, "X-CSRF-Token": csrfToken },
      });
      expect(revSess.status).toBe(200);

      expect(
        (await fetch(`${baseUrl}/oauth/userinfo`, { headers: { Authorization: `Bearer ${tok.access_token}` } })).status,
      ).toBe(401);

      // Add and delete internal model
      const addModelRes = await fetch(`${baseUrl}/admin/api/models`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieHeader, "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          model_name: "vllm-qwen",
          litellm_model: "openai/qwen",
          api_base: "http://192.168.82.50:8000/v1",
        }),
      });
      expect(addModelRes.status).toBe(201);
      const addedModel = (await addModelRes.json()) as { model: { id: string } };

      const delModelRes = await fetch(`${baseUrl}/admin/api/models/${addedModel.model.id}`, {
        method: "DELETE",
        headers: { Cookie: cookieHeader, "X-CSRF-Token": csrfToken },
      });
      expect(delModelRes.status).toBe(200);

      // Admin events logged
      const evRes = await fetch(`${baseUrl}/admin/api/admin-events`, { headers: { Cookie: cookieHeader } });
      expect(evRes.status).toBe(200);
      const evBody = (await evRes.json()) as { events: Array<{ action: string }> };
      expect(evBody.events.some((e) => e.action === "model.delete")).toBe(true);
      expect(evBody.events.some((e) => e.action === "session.revoke")).toBe(true);

      // Admin logout invalidates session
      const outRes = await fetch(`${baseUrl}/admin/logout`, {
        method: "POST",
        headers: { Cookie: cookieHeader },
      });
      expect(outRes.status).toBe(200);
      expect((await fetch(`${baseUrl}/admin/api/me`, { headers: { Cookie: cookieHeader } })).status).toBe(401);
    } finally {
      await brokerServer.stop(true);
      await mockLitellmServer.stop(true);
    }
  });

  test("upstream allowlist permits explicit HTTPS domains while keeping defaults & metadata IPs blocked", () => {
    expect(validateInternalApiBase("https://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1").ok).toBe(false);
    expect(
      validateInternalApiBase("https://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1", {
        allowedUpstreamHosts: ["ws-1.ap-southeast-1.maas.aliyuncs.com"],
      }).ok,
    ).toBe(true);
    expect(
      validateInternalApiBase("https://ws-2.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1", {
        allowedUpstreamHosts: ["*.maas.aliyuncs.com"],
      }).ok,
    ).toBe(true);
    // Non-HTTPS external host rejected even when allowlisted
    expect(
      validateInternalApiBase("http://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1", {
        allowedUpstreamHosts: ["ws-1.ap-southeast-1.maas.aliyuncs.com"],
      }).ok,
    ).toBe(false);
    // Unlisted external host still rejected
    expect(
      validateInternalApiBase("https://api.openai.com/v1", {
        allowedUpstreamHosts: ["*.maas.aliyuncs.com"],
      }).ok,
    ).toBe(false);
    // Cloud metadata IPs always blocked even if allowExternalUpstream is true
    expect(
      validateInternalApiBase("http://169.254.169.254/latest/meta-data", {
        allowExternalUpstream: true,
      }).ok,
    ).toBe(false);
    expect(
      validateInternalApiBase("http://100.100.100.200/latest/meta-data", {
        allowExternalUpstream: true,
      }).ok,
    ).toBe(false);
    // 9Router internal Docker service name is always allowed
    expect(validateInternalApiBase("http://9router:20128/v1").ok).toBe(true);
  });

  test("Projects CRUD, member management, model pricing cost fallback, analytics, and formula-safe CSV export", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();

    const pm = await h.createUserViaAdmin(admin, {
      email: "pm@codevista.local",
      name: "Alice Manager",
      password: "PmPassword123!",
      role: "manager",
    });
    const dev1 = await h.createUserViaAdmin(admin, {
      email: "dev1@codevista.local",
      name: "=HYPERLINK(\"http://evil\")",
      password: "DevPassword123!",
    });
    const dev2 = await h.createUserViaAdmin(admin, {
      email: "dev2@codevista.local",
      name: "Bob Dev",
      password: "DevPassword123!",
    });

    // Create project with 1 manager + initial member dev1
    const createRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({
          code: "core-ai",
          name: "Core AI Platform",
          description: "Internal coding assistant rollout",
          manager_user_id: pm.id,
          budget_usd: 10,
          member_user_ids: [dev1.id],
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { project } = (await createRes.json()) as { project: { id: string; code: string; manager_user_id: string } };
    expect(project.code).toBe("CORE-AI");
    expect(project.manager_user_id).toBe(pm.id);

    // Duplicate code returns 409
    const dupRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({ code: "CORE-AI", name: "Another Name", manager_user_id: pm.id }),
      }),
    );
    expect(dupRes.status).toBe(409);

    // Add dev2 as member & default project
    const addMemRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${project.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({ user_id: dev2.id, set_as_default: true }),
      }),
    );
    expect(addMemRes.status).toBe(200);

    // Cannot remove current project manager directly
    const remMgrRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${project.id}/members/${pm.id}`, {
        method: "DELETE",
        headers: { Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
      }),
    );
    expect(remMgrRes.status).toBe(400);

    // Insert logs: dev1 has cost_usd = 0 (upstream didn't report cost), dev2 has explicit cost_usd
    const now = new Date(h.config.now());
    await h.store.insertMaskedIoLog({
      id: "log-proj-1",
      created_at: now,
      trace_id: "trace-p1",
      status: "success",
      user_id: dev1.id,
      user_email: dev1.email,
      team_id: null,
      project_id: null, // Should auto-attribute via dev1.default_project_id!
      key_alias: "dev1-key",
      session_id: "s1",
      client_type: "vscode",
      model: "qwen4-35b-a3b",
      prompt_tokens: 1_000_000,
      completion_tokens: 500_000,
      total_tokens: 1_500_000,
      cost_usd: 0,
      latency_ms: 1200,
      secrets_masked_count: 2,
      secrets_masked_rules: ["generic-secret"],
      input_json: {},
      output_json: {},
      error_message: null,
    });
    await h.store.insertMaskedIoLog({
      id: "log-proj-2",
      created_at: now,
      trace_id: "trace-p2",
      status: "success",
      user_id: dev2.id,
      user_email: dev2.email,
      team_id: null,
      project_id: project.id,
      key_alias: "dev2-key",
      session_id: "s2",
      client_type: "cli",
      model: "deepseek-r1",
      prompt_tokens: 100_000,
      completion_tokens: 50_000,
      total_tokens: 150_000,
      cost_usd: 1.25,
      latency_ms: 800,
      secrets_masked_count: 0,
      secrets_masked_rules: [],
      input_json: {},
      output_json: {},
      error_message: null,
    });

    // Configure model pricing for qwen4-35b-a3b: $0.40/1M in, $1.20/1M out => $0.40 + $0.60 = $1.00
    const priceRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/model-pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({
          model_name: "qwen4-35b-a3b",
          input_cost_per_1m: 0.4,
          output_cost_per_1m: 1.2,
        }),
      }),
    );
    expect(priceRes.status).toBe(200);

    // Project detail analytics computes exact cost, budget utilization, and per-member share
    const detailRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${project.id}/analytics?days=30`, {
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      project: {
        cost_usd: number;
        budget_utilization_pct: number;
        requests: number;
        avg_latency_ms: number;
        secrets_masked: number;
      };
      members: Array<{ user_id: string; is_manager: boolean; cost_usd: number; cost_share_pct: number }>;
    };
    expect(detail.project.cost_usd).toBeCloseTo(2.25, 5);
    expect(detail.project.budget_utilization_pct).toBeCloseTo(22.5, 1);
    expect(detail.project.requests).toBe(2);
    expect(detail.project.avg_latency_ms).toBe(1000);
    expect(detail.project.secrets_masked).toBe(2);
    expect(detail.members[0]!.user_id).toBe(pm.id);
    expect(detail.members[0]!.is_manager).toBe(true);
    const d1Row = detail.members.find((m) => m.user_id === dev1.id)!;
    const d2Row = detail.members.find((m) => m.user_id === dev2.id)!;
    expect(d1Row.cost_usd).toBeCloseTo(1.0, 5);
    expect(d2Row.cost_usd).toBeCloseTo(1.25, 5);
    expect(d1Row.cost_share_pct + d2Row.cost_share_pct).toBeCloseTo(100, 0);

    // Overview zero-double-counting check
    const ovRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/analytics/overview?days=30", {
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as { total_cost_usd: number; unassigned_cost_usd: number; total_projects: number };
    expect(ov.total_cost_usd).toBeCloseTo(2.25, 5);
    expect(ov.unassigned_cost_usd).toBe(0);
    expect(ov.total_projects).toBe(1);

    // CSV export includes UTF-8 BOM and neutralizes formula injection
    const csvRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${project.id}/export.csv?days=30`, {
        headers: { Cookie: admin.cookieHeader },
      }),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText.charCodeAt(0)).toBe(0xfeff);
    expect(csvText).toContain("CORE-AI");
    expect(csvText).toContain("'=HYPERLINK");

    // Adding a model with unit pricing persists model_pricing rule
    const addModelRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({
          model_name: "local-priced-llm",
          litellm_model: "openai/local-priced-llm",
          api_base: "http://192.168.82.50:11434/v1",
          input_cost_per_1m: 0.2,
          output_cost_per_1m: 0.8,
        }),
      }),
    );
    expect(addModelRes.status).toBe(201);
    const pricingList = await h.store.listModelPricing();
    expect(pricingList.some((p) => p.model_name === "local-priced-llm" && p.input_cost_per_1m === 0.2)).toBe(true);

    // Remove dev2 and delete project
    const remDev2 = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${project.id}/members/${dev2.id}`, {
        method: "DELETE",
        headers: { Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
      }),
    );
    expect(remDev2.status).toBe(200);

    const delProj = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${project.id}`, {
        method: "DELETE",
        headers: { Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
      }),
    );
    expect(delProj.status).toBe(200);
  }, 15_000);

  test("Project Manager RBAC scoping, OAuth project metadata, and Admin Console strict CSP & JS syntax", async () => {
    const h = await createTestHarness();
    const admin = await h.loginAsAdmin();

    const pm1 = await h.createUserViaAdmin(admin, {
      email: "pm1@codevista.local",
      name: "PM One",
      password: "Pm1Password123!",
      role: "manager",
    });
    const pm2 = await h.createUserViaAdmin(admin, {
      email: "pm2@codevista.local",
      name: "PM Two",
      password: "Pm2Password123!",
      role: "manager",
    });
    const plain = await h.createUserViaAdmin(admin, {
      email: "plain@codevista.local",
      name: "Plain Dev",
      password: "PlainPassword123!",
      role: "user",
    });

    // Regular non-manager user cannot sign into /admin/login
    const plainLogin = await h.app.fetch(
      new Request("http://broker.local/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.91" },
        body: JSON.stringify({ email: plain.email, password: "PlainPassword123!" }),
      }),
    );
    expect(plainLogin.status).toBe(401);

    // Create Project A (pm1) & Project B (pm2)
    const pARes = await h.app.fetch(
      new Request("http://broker.local/admin/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({ code: "PROJ-A", name: "Alpha", manager_user_id: pm1.id, member_user_ids: [plain.id] }),
      }),
    );
    const { project: projA } = (await pARes.json()) as { project: { id: string } };

    const pBRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
        body: JSON.stringify({ code: "PROJ-B", name: "Beta", manager_user_id: pm2.id }),
      }),
    );
    const { project: projB } = (await pBRes.json()) as { project: { id: string } };

    // Insert 1 log in Project A and 1 log in Project B
    const now = new Date(h.config.now());
    await h.store.insertMaskedIoLog({
      id: "log-a",
      created_at: now,
      trace_id: "trace-a",
      status: "success",
      user_id: plain.id,
      user_email: plain.email,
      team_id: null,
      project_id: projA.id,
      key_alias: "k-a",
      session_id: "sa",
      client_type: "vscode",
      model: "qwen2.5-coder",
      prompt_tokens: 100,
      completion_tokens: 50,
      total_tokens: 150,
      cost_usd: 0.5,
      latency_ms: 300,
      secrets_masked_count: 0,
      secrets_masked_rules: [],
      input_json: {},
      output_json: {},
      error_message: null,
    });
    await h.store.insertMaskedIoLog({
      id: "log-b",
      created_at: now,
      trace_id: "trace-b",
      status: "success",
      user_id: pm2.id,
      user_email: pm2.email,
      team_id: null,
      project_id: projB.id,
      key_alias: "k-b",
      session_id: "sb",
      client_type: "cli",
      model: "qwen2.5-coder",
      prompt_tokens: 200,
      completion_tokens: 100,
      total_tokens: 300,
      cost_usd: 1.5,
      latency_ms: 400,
      secrets_masked_count: 0,
      secrets_masked_rules: [],
      input_json: {},
      output_json: {},
      error_message: null,
    });

    // PM1 signs in to /admin/login
    const pm1Auth = await h.loginAsAdmin(pm1.email, "Pm1Password123!");

    // PM1 sees ONLY Project A in /projects and /analytics/overview
    const pmProjectsRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/projects", { headers: { Cookie: pm1Auth.cookieHeader } }),
    );
    expect(pmProjectsRes.status).toBe(200);
    const pmProjects = (await pmProjectsRes.json()) as { projects: Array<{ id: string }> };
    expect(pmProjects.projects.map((p) => p.id)).toEqual([projA.id]);

    const pmOvRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/analytics/overview?days=30", {
        headers: { Cookie: pm1Auth.cookieHeader },
      }),
    );
    const pmOv = (await pmOvRes.json()) as { scope: string; total_cost_usd: number; total_projects: number };
    expect(pmOv.scope).toBe("manager");
    expect(pmOv.total_projects).toBe(1);
    expect(pmOv.total_cost_usd).toBeCloseTo(0.5, 5);

    // PM1 can update description of Project A, but NOT budget_usd
    const pmDescRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${projA.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: pm1Auth.cookieHeader, "X-CSRF-Token": pm1Auth.csrfToken },
        body: JSON.stringify({ description: "Updated by PM1" }),
      }),
    );
    expect(pmDescRes.status).toBe(200);

    const pmBudgetRes = await h.app.fetch(
      new Request(`http://broker.local/admin/api/projects/${projA.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: pm1Auth.cookieHeader, "X-CSRF-Token": pm1Auth.csrfToken },
        body: JSON.stringify({ budget_usd: 9999 }),
      }),
    );
    expect(pmBudgetRes.status).toBe(403);

    // PM1 is denied (403) on Project B and all admin-only routes
    for (const [method, path] of [
      ["GET", `/admin/api/projects/${projB.id}/analytics`],
      ["GET", `/admin/api/projects/${projB.id}/export.csv`],
      ["GET", `/admin/api/audit-logs?project_id=${projB.id}`],
      ["GET", "/admin/api/users"],
      ["GET", "/admin/api/models"],
      ["GET", "/admin/api/model-pricing"],
      ["GET", "/admin/api/admin-events"],
      ["GET", "/admin/api/stats"],
      ["DELETE", `/admin/api/projects/${projA.id}`],
    ] as const) {
      const r = await h.app.fetch(
        new Request(`http://broker.local${path}`, {
          method,
          headers: { Cookie: pm1Auth.cookieHeader, "X-CSRF-Token": pm1Auth.csrfToken },
        }),
      );
      expect(r.status).toBe(403);
    }

    // PM1 audit-logs without project_id returns ONLY Project A logs
    const pmLogsRes = await h.app.fetch(
      new Request("http://broker.local/admin/api/audit-logs", { headers: { Cookie: pm1Auth.cookieHeader } }),
    );
    expect(pmLogsRes.status).toBe(200);
    const pmLogs = (await pmLogsRes.json()) as { logs: Array<{ id: string }> };
    expect(pmLogs.logs.map((l) => l.id)).toEqual(["log-a"]);

    // OAuth device token for plain embeds codevista_project_id in LiteLLM metadata
    const dcRes = await h.app.fetch(
      new Request("http://broker.local/oauth/device/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: "codevista" }),
      }),
    );
    const dc = (await dcRes.json()) as { device_code: string; user_code: string };
    const devPage = await h.app.fetch(new Request("http://broker.local/device"));
    const devCsrf = extractHiddenInput(await devPage.text(), "csrf_token");
    const devCookie = extractCookiePair(devPage, "cv_device_nonce");
    await h.app.fetch(
      new Request("http://broker.local/device/approve", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: devCookie, "X-Forwarded-For": "10.0.0.92" },
        body: new URLSearchParams({
          csrf_token: devCsrf,
          user_code: dc.user_code,
          email: plain.email,
          password: "PlainPassword123!",
          action: "approve",
        }),
      }),
    );
    const tokRes = await h.app.fetch(
      new Request("http://broker.local/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: dc.device_code }),
      }),
    );
    expect(tokRes.status).toBe(200);
    const tokBody = (await tokRes.json()) as {
      access_token: string;
      user: { project: { id: string; code: string } | null };
    };
    expect(tokBody.user.project?.id).toBe(projA.id);
    expect(tokBody.user.project?.code).toBe("PROJ-A");
    const keyInfo = await h.litellm.getKeyInfo(tokBody.access_token);
    expect(keyInfo?.metadata?.codevista_project_id).toBe(projA.id);

    // GET /admin HTML strict CSP compliance (zero inline style attributes) + valid JS syntax
    const adminPageRes = await h.app.fetch(new Request("http://broker.local/admin"));
    expect(adminPageRes.status).toBe(200);
    const csp = adminPageRes.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("style-src 'nonce-");
    expect(csp).not.toContain("unsafe-inline");
    const html = await adminPageRes.text();
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).toContain("Projects & Costs");
    expect(html).toContain('closedby="any"');
    const scriptMatches = Array.from(html.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g));
    expect(scriptMatches.length).toBeGreaterThanOrEqual(2);
    for (const m of scriptMatches) {
      expect(() => new Function(m[1]!)).not.toThrow();
    }
  }, 15_000);
});
