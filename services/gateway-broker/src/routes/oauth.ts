import type { BrokerConfig } from "../config.ts";
import type { Store } from "../db/store.ts";
import type { LiteLLMClient } from "../litellm/client.ts";
import {
  generateUserCode,
  newId,
  normalizeUserCode,
  randomHex,
  randomToken,
  sha256Hex,
  verifyDummyPassword,
  verifyPassword,
} from "../security/crypto.ts";
import {
  formatCookie,
  getClientIp,
  htmlResponse,
  jsonResponse,
  parseCookies,
  type ServerIpProvider,
} from "../security/headers.ts";
import type { SlidingWindowRateLimiter } from "../security/rate-limit.ts";
import {
  validateAuthorizeParams,
  validateEmail,
  validateOptionalDeviceField,
  verifyPkceS256,
  type ValidatedAuthorizeParams,
} from "../security/validators.ts";
import type { Team, User } from "../types.ts";
import { renderDevicePage, renderDeviceResultPage } from "../ui/device-page.ts";
import { resolveLang, type UiLang } from "../ui/i18n.ts";
import { renderLoginPage, renderOAuthErrorPage } from "../ui/login-page.ts";

export interface OAuthDeps {
  config: BrokerConfig;
  store: Store;
  litellm: LiteLLMClient;
  rateLimiter: SlidingWindowRateLimiter;
}

const OAUTH_NONCE_COOKIE = "cv_oauth_nonce";
const DEVICE_NONCE_COOKIE = "cv_device_nonce";

async function parseJsonOrForm(req: Request): Promise<Record<string, string>> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  const raw = await req.text();
  if (!raw) return {};

  if (ct.includes("application/x-www-form-urlencoded")) {
    const out: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(raw).entries()) {
      out[k] = v;
    }
    return out;
  }

  if (ct.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (v !== undefined && v !== null) out[k] = String(v);
        }
        return out;
      }
    } catch {
      return {};
    }
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (v !== undefined && v !== null) out[k] = String(v);
      }
      return out;
    }
  } catch {
    // Fallback to URLSearchParams
  }

  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(raw).entries()) {
    out[k] = v;
  }
  return out;
}

function authorizeContextHash(params: ValidatedAuthorizeParams): string {
  return sha256Hex(
    JSON.stringify({
      client_id: params.client_id,
      response_type: params.response_type,
      redirect_uri: params.redirect_uri,
      code_challenge: params.code_challenge,
      code_challenge_method: params.code_challenge_method,
      state: params.state,
      device_id: params.device_id,
      client_type: params.client_type,
    }),
  );
}

async function issueCsrfChallenge(params: {
  store: Store;
  flow: "oauth_login" | "device_approve";
  contextHash: string | null;
  now: Date;
  existingNonce?: string;
}): Promise<{ csrfToken: string; nonce: string }> {
  const csrfToken = randomHex(32);
  const nonce = params.existingNonce || randomHex(32);
  await params.store.createCsrfToken({
    token_hash: sha256Hex(csrfToken),
    nonce_hash: sha256Hex(nonce),
    flow: params.flow,
    context_hash: params.contextHash,
    expires_at: new Date(params.now.getTime() + 15 * 60 * 1000),
  });
  return { csrfToken, nonce };
}

function resolveEffectiveModels(user: User, team: Team | null): string[] {
  if (user.allowed_models.length > 0) return user.allowed_models;
  if (team && team.allowed_models.length > 0) return team.allowed_models;
  return [];
}

async function fetchFilteredModelNames(litellm: LiteLLMClient, allowedModels: string[]): Promise<string[]> {
  try {
    const models = await litellm.listModels();
    const filtered =
      allowedModels.length > 0
        ? models.filter((m) => allowedModels.includes(m.model_name) || allowedModels.includes(m.litellm_model))
        : models;
    const unique = new Set<string>();
    for (const m of filtered) {
      unique.add(m.model_name);
    }
    return Array.from(unique);
  } catch {
    return [];
  }
}

async function issueTokenBundle(
  deps: OAuthDeps,
  opts: {
    user: User;
    team: Team | null;
    familyId: string;
    parentRefreshTokenId: string | null;
    oldRefreshTokenId: string | null;
    deviceId: string | null;
    clientType: string | null;
    now: Date;
  },
): Promise<Response> {
  const { config, store, litellm } = deps;
  const { user, team } = opts;

  const effectiveModels = resolveEffectiveModels(user, team);
  const effectiveMaxBudget = user.max_budget_usd ?? team?.max_budget_usd ?? null;
  const effectiveRpm = user.rpm_limit ?? team?.rpm_limit ?? null;
  const effectiveTpm = user.tpm_limit ?? team?.tpm_limit ?? null;
  const primaryProject = await store.getPrimaryProjectForUser(user.id);

  await litellm.ensureUser({ id: user.id, email: user.email, name: user.name });
  if (team) {
    await litellm.ensureTeam(team);
  }

  const keyAlias = `cv-${user.id.slice(0, 8)}-${randomHex(4)}`;
  let generated;
  try {
    generated = await litellm.generateKey({
      user_id: user.id,
      key_alias: keyAlias,
      duration: `${config.accessTokenTtlSeconds}s`,
      ...(effectiveModels.length > 0 ? { models: effectiveModels } : {}),
      ...(effectiveMaxBudget !== null ? { max_budget: effectiveMaxBudget } : {}),
      ...(effectiveRpm !== null ? { rpm_limit: effectiveRpm } : {}),
      ...(effectiveTpm !== null ? { tpm_limit: effectiveTpm } : {}),
      ...(team ? { team_id: team.id } : {}),
      metadata: {
        codevista_user_id: user.id,
        codevista_email: user.email,
        codevista_name: user.name,
        codevista_team: team ? team.name : null,
        codevista_project_id: primaryProject ? primaryProject.id : null,
        codevista_project_code: primaryProject ? primaryProject.code : null,
        codevista_project_name: primaryProject ? primaryProject.name : null,
        codevista_role: user.role,
        device_id: opts.deviceId,
        client_type: opts.clientType,
        family_id: opts.familyId,
      },
    });
  } catch (err) {
    console.error("LiteLLM key generation error:", err instanceof Error ? err.message : "unknown");
    return jsonResponse(
      { error: "server_error", error_description: "Failed to provision gateway key" },
      502,
    );
  }

  const rawRefreshToken = randomToken("cvrt_", 32);
  const newRefreshId = newId();
  const newIssuedKeyId = newId();

  let keyExpiresAt = new Date(opts.now.getTime() + config.accessTokenTtlSeconds * 1000);
  if (generated.expires) {
    const parsedExp = Date.parse(generated.expires);
    if (Number.isFinite(parsedExp)) {
      keyExpiresAt = new Date(parsedExp);
    }
  }
  const refreshExpiresAt = new Date(opts.now.getTime() + config.refreshTokenTtlSeconds * 1000);

  const newRefreshInput = {
    id: newRefreshId,
    token_hash: sha256Hex(rawRefreshToken),
    family_id: opts.familyId,
    parent_id: opts.parentRefreshTokenId,
    user_id: user.id,
    device_id: opts.deviceId,
    client_type: opts.clientType,
    expires_at: refreshExpiresAt,
  };

  const newKeyInput = {
    id: newIssuedKeyId,
    user_id: user.id,
    family_id: opts.familyId,
    refresh_token_id: newRefreshId,
    litellm_token_hash: generated.token,
    key_alias: keyAlias,
    key_prefix: generated.key.slice(0, 8),
    device_id: opts.deviceId,
    client_type: opts.clientType,
    expires_at: keyExpiresAt,
  };

  if (opts.oldRefreshTokenId) {
    const oldHashes = await store.completeRefreshRotation({
      oldTokenId: opts.oldRefreshTokenId,
      familyId: opts.familyId,
      newRefreshToken: newRefreshInput,
      newIssuedKey: newKeyInput,
      now: opts.now,
    });
    if (oldHashes.length > 0) {
      await litellm.deleteKeys(oldHashes);
    }
  } else {
    await store.createSessionTokens({
      refreshToken: newRefreshInput,
      issuedKey: newKeyInput,
    });
  }

  const availableModels = await fetchFilteredModelNames(litellm, effectiveModels);

  return jsonResponse({
    access_token: generated.key,
    token_type: "Bearer",
    expires_in: config.accessTokenTtlSeconds,
    refresh_token: rawRefreshToken,
    gateway_url: config.publicGatewayUrl,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      team: team ? team.name : null,
      project: primaryProject
        ? { id: primaryProject.id, code: primaryProject.code, name: primaryProject.name }
        : null,
      role: user.role,
    },
    models: availableModels,
  });
}

function errMsg(lang: UiLang, en: string, vi: string): string {
  return lang === "vi" ? vi : en;
}

export async function handleOAuthRoute(
  req: Request,
  url: URL,
  deps: OAuthDeps,
  server?: ServerIpProvider,
): Promise<Response | null> {
  const { config, store, litellm, rateLimiter } = deps;
  const path = url.pathname;
  const method = req.method.toUpperCase();
  const now = new Date(config.now());
  const isSecure = config.publicBaseUrl.startsWith("https://");
  const lang = resolveLang(req);

  // 1. GET /oauth/authorize
  if (method === "GET" && path === "/oauth/authorize") {
    const cspNonce = randomHex(16);
    const validated = validateAuthorizeParams({
      client_id: url.searchParams.get("client_id") ?? undefined,
      response_type: url.searchParams.get("response_type") ?? undefined,
      redirect_uri: url.searchParams.get("redirect_uri") ?? undefined,
      code_challenge: url.searchParams.get("code_challenge") ?? undefined,
      code_challenge_method: url.searchParams.get("code_challenge_method") ?? undefined,
      state: url.searchParams.get("state") ?? undefined,
      device_id: url.searchParams.get("device_id") ?? undefined,
      client_type: url.searchParams.get("client_type") ?? undefined,
    });

    if (!validated.ok) {
      return htmlResponse(
        renderOAuthErrorPage({ lang, cspNonce, message: validated.error, code: "invalid_request" }),
        400,
        cspNonce,
      );
    }

    const { csrfToken, nonce } = await issueCsrfChallenge({
      store,
      flow: "oauth_login",
      contextHash: authorizeContextHash(validated.value),
      now,
    });

    const cookie = formatCookie(OAUTH_NONCE_COOKIE, nonce, {
      httpOnly: true,
      secure: isSecure,
      sameSite: "Lax",
      path: "/oauth",
      maxAgeSeconds: 15 * 60,
    });

    return htmlResponse(
      renderLoginPage({ lang, cspNonce, params: validated.value, csrfToken }),
      200,
      cspNonce,
      { "Set-Cookie": cookie },
      [validated.value.redirect_origin],
    );
  }

  // 2. POST /oauth/login
  if (method === "POST" && path === "/oauth/login") {
    const cspNonce = randomHex(16);
    const form = await parseJsonOrForm(req);
    const validated = validateAuthorizeParams({
      client_id: form.client_id,
      response_type: form.response_type,
      redirect_uri: form.redirect_uri,
      code_challenge: form.code_challenge,
      code_challenge_method: form.code_challenge_method,
      state: form.state,
      device_id: form.device_id,
      client_type: form.client_type,
    });

    if (!validated.ok) {
      return htmlResponse(
        renderOAuthErrorPage({ lang, cspNonce, message: validated.error, code: "invalid_request" }),
        400,
        cspNonce,
      );
    }

    const cookies = parseCookies(req.headers.get("cookie"));
    const nonce = cookies.get(OAUTH_NONCE_COOKIE) ?? "";
    const csrfToken = form.csrf_token ?? "";
    const contextHash = authorizeContextHash(validated.value);

    const csrfValid =
      nonce.length > 0 &&
      csrfToken.length > 0 &&
      (await store.consumeCsrfToken({
        tokenHash: sha256Hex(csrfToken),
        nonceHash: sha256Hex(nonce),
        flow: "oauth_login",
        contextHash,
        now,
      }));

    if (!csrfValid) {
      return htmlResponse(
        renderOAuthErrorPage({
          lang,
          cspNonce,
          message: errMsg(
            lang,
            "Invalid or expired CSRF token. Please restart sign-in.",
            "Mã CSRF không hợp lệ hoặc đã hết hạn. Vui lòng thử đăng nhập lại.",
          ),
          code: "invalid_csrf",
        }),
        403,
        cspNonce,
      );
    }

    const clientIp = getClientIp(req, server, config.trustProxy);
    const ipLimit = rateLimiter.check(
      `oauth_login:ip:${clientIp}`,
      config.rateLimitIpMax,
      config.rateLimitWindowMs,
      now.getTime(),
    );
    if (!ipLimit.allowed) {
      return htmlResponse(
        renderOAuthErrorPage({
          lang,
          cspNonce,
          message: errMsg(
            lang,
            "Too many sign-in attempts from this IP. Please try again later.",
            "Quá nhiều lần đăng nhập từ IP này. Vui lòng thử lại sau.",
          ),
          code: "rate_limited",
        }),
        429,
        cspNonce,
        { "Retry-After": String(ipLimit.retryAfterSeconds) },
      );
    }

    const normalizedEmail = validateEmail(form.email) ?? (form.email ?? "").trim().toLowerCase();
    const emailLimit = rateLimiter.check(
      `oauth_login:email:${normalizedEmail || "empty"}`,
      config.rateLimitEmailMax,
      config.rateLimitWindowMs,
      now.getTime(),
    );
    if (!emailLimit.allowed) {
      return htmlResponse(
        renderOAuthErrorPage({
          lang,
          cspNonce,
          message: errMsg(
            lang,
            "Too many sign-in attempts for this account. Please try again later.",
            "Quá nhiều lần đăng nhập cho tài khoản này. Vui lòng thử lại sau.",
          ),
          code: "rate_limited",
        }),
        429,
        cspNonce,
        { "Retry-After": String(emailLimit.retryAfterSeconds) },
      );
    }

    const password = form.password ?? "";
    const user = normalizedEmail ? await store.getUserByEmail(normalizedEmail) : null;
    const passwordValid = user
      ? await verifyPassword(password, user.password_hash)
      : await verifyDummyPassword(password);

    if (!user || !passwordValid || user.status !== "active") {
      const nextCsrf = await issueCsrfChallenge({
        store,
        flow: "oauth_login",
        contextHash,
        now,
        existingNonce: nonce,
      });
      return htmlResponse(
        renderLoginPage({
          lang,
          cspNonce,
          params: validated.value,
          csrfToken: nextCsrf.csrfToken,
          emailPrefill: normalizedEmail,
          error: errMsg(
            lang,
            "Invalid email, password, or account disabled.",
            "Email hoặc mật khẩu không đúng, hoặc tài khoản đã bị vô hiệu hóa.",
          ),
        }),
        401,
        cspNonce,
        undefined,
        [validated.value.redirect_origin],
      );
    }

    await store.updateUserLastLogin(user.id, now);

    const rawCode = randomToken("cvac_", 32);
    await store.createOAuthCode({
      code_hash: sha256Hex(rawCode),
      user_id: user.id,
      client_id: validated.value.client_id,
      redirect_uri: validated.value.redirect_uri,
      code_challenge: validated.value.code_challenge,
      code_challenge_method: "S256",
      device_id: validated.value.device_id,
      client_type: validated.value.client_type,
      expires_at: new Date(now.getTime() + config.authCodeTtlSeconds * 1000),
    });

    const redirectTarget = `${validated.value.redirect_uri}?code=${encodeURIComponent(rawCode)}&state=${encodeURIComponent(validated.value.state)}`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: redirectTarget,
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  // 3. POST /oauth/device/code
  if (method === "POST" && path === "/oauth/device/code") {
    const body = await parseJsonOrForm(req);
    if (body.client_id !== "codevista") {
      return jsonResponse({ error: "invalid_client", error_description: "client_id must be codevista" }, 400);
    }

    const deviceId = validateOptionalDeviceField(body.device_id, 128);
    const clientType = validateOptionalDeviceField(body.client_type, 64);
    const deviceCode = randomToken("cvdc_", 32);
    const userCode = generateUserCode();

    await store.createDeviceCode({
      id: newId(),
      device_code_hash: sha256Hex(deviceCode),
      user_code: userCode,
      client_id: "codevista",
      device_id: deviceId,
      client_type: clientType,
      interval_seconds: config.devicePollIntervalSeconds,
      expires_at: new Date(now.getTime() + config.deviceCodeTtlSeconds * 1000),
    });

    const verificationUri = `${config.publicBaseUrl}/device`;
    return jsonResponse({
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: verificationUri,
      verification_uri_complete: `${verificationUri}?user_code=${encodeURIComponent(userCode)}`,
      expires_in: config.deviceCodeTtlSeconds,
      interval: config.devicePollIntervalSeconds,
    });
  }

  // 4. GET /device
  if (method === "GET" && path === "/device") {
    const cspNonce = randomHex(16);
    const rawCode = url.searchParams.get("user_code") ?? "";
    const normalized = rawCode ? normalizeUserCode(rawCode) ?? "" : "";

    const { csrfToken, nonce } = await issueCsrfChallenge({
      store,
      flow: "device_approve",
      contextHash: null,
      now,
    });

    const cookie = formatCookie(DEVICE_NONCE_COOKIE, nonce, {
      httpOnly: true,
      secure: isSecure,
      sameSite: "Lax",
      path: "/device",
      maxAgeSeconds: 15 * 60,
    });

    return htmlResponse(
      renderDevicePage({ lang, cspNonce, csrfToken, initialUserCode: normalized }),
      200,
      cspNonce,
      { "Set-Cookie": cookie },
    );
  }

  // 5. POST /device/approve
  if (method === "POST" && path === "/device/approve") {
    const cspNonce = randomHex(16);
    const form = await parseJsonOrForm(req);
    const cookies = parseCookies(req.headers.get("cookie"));
    const nonce = cookies.get(DEVICE_NONCE_COOKIE) ?? "";
    const csrfToken = form.csrf_token ?? "";

    const csrfValid =
      nonce.length > 0 &&
      csrfToken.length > 0 &&
      (await store.consumeCsrfToken({
        tokenHash: sha256Hex(csrfToken),
        nonceHash: sha256Hex(nonce),
        flow: "device_approve",
        contextHash: null,
        now,
      }));

    if (!csrfValid) {
      return htmlResponse(
        renderOAuthErrorPage({
          lang,
          cspNonce,
          message: errMsg(
            lang,
            "Invalid or expired CSRF token. Reload /device and try again.",
            "Mã CSRF không hợp lệ hoặc đã hết hạn. Vui lòng tải lại /device.",
          ),
          code: "invalid_csrf",
        }),
        403,
        cspNonce,
      );
    }

    const clientIp = getClientIp(req, server, config.trustProxy);
    const ipLimit = rateLimiter.check(
      `device_approve:ip:${clientIp}`,
      config.rateLimitIpMax,
      config.rateLimitWindowMs,
      now.getTime(),
    );
    if (!ipLimit.allowed) {
      return htmlResponse(
        renderOAuthErrorPage({
          lang,
          cspNonce,
          message: errMsg(lang, "Rate limit exceeded. Try again later.", "Quá số lần thử cho phép. Vui lòng thử lại sau."),
          code: "rate_limited",
        }),
        429,
        cspNonce,
        { "Retry-After": String(ipLimit.retryAfterSeconds) },
      );
    }

    const normalizedEmail = validateEmail(form.email) ?? (form.email ?? "").trim().toLowerCase();
    const emailLimit = rateLimiter.check(
      `device_approve:email:${normalizedEmail || "empty"}`,
      config.rateLimitEmailMax,
      config.rateLimitWindowMs,
      now.getTime(),
    );
    if (!emailLimit.allowed) {
      return htmlResponse(
        renderOAuthErrorPage({
          lang,
          cspNonce,
          message: errMsg(lang, "Rate limit exceeded for account.", "Quá số lần thử cho tài khoản này."),
          code: "rate_limited",
        }),
        429,
        cspNonce,
        { "Retry-After": String(emailLimit.retryAfterSeconds) },
      );
    }

    const action = form.action === "deny" ? "deny" : form.action === "approve" ? "approve" : null;
    const userCode = normalizeUserCode(form.user_code ?? "");
    const password = form.password ?? "";
    const user = normalizedEmail ? await store.getUserByEmail(normalizedEmail) : null;
    const passwordValid = user
      ? await verifyPassword(password, user.password_hash)
      : await verifyDummyPassword(password);

    if (!user || !passwordValid || user.status !== "active") {
      const nextCsrf = await issueCsrfChallenge({
        store,
        flow: "device_approve",
        contextHash: null,
        now,
        existingNonce: nonce,
      });
      return htmlResponse(
        renderDevicePage({
          lang,
          cspNonce,
          csrfToken: nextCsrf.csrfToken,
          initialUserCode: userCode ?? (form.user_code ?? ""),
          emailPrefill: normalizedEmail,
          error: errMsg(
            lang,
            "Invalid email, password, or account disabled.",
            "Email hoặc mật khẩu không đúng, hoặc tài khoản đã bị vô hiệu hóa.",
          ),
        }),
        401,
        cspNonce,
      );
    }

    if (!action || !userCode) {
      const nextCsrf = await issueCsrfChallenge({
        store,
        flow: "device_approve",
        contextHash: null,
        now,
        existingNonce: nonce,
      });
      return htmlResponse(
        renderDevicePage({
          lang,
          cspNonce,
          csrfToken: nextCsrf.csrfToken,
          initialUserCode: form.user_code ?? "",
          emailPrefill: normalizedEmail,
          error: errMsg(lang, "Invalid device code format.", "Định dạng mã thiết bị không hợp lệ."),
        }),
        400,
        cspNonce,
      );
    }

    const updated = await store.decideDeviceCode({
      userCode,
      userId: user.id,
      action,
      now,
    });

    if (!updated) {
      const nextCsrf = await issueCsrfChallenge({
        store,
        flow: "device_approve",
        contextHash: null,
        now,
        existingNonce: nonce,
      });
      return htmlResponse(
        renderDevicePage({
          lang,
          cspNonce,
          csrfToken: nextCsrf.csrfToken,
          initialUserCode: userCode,
          emailPrefill: normalizedEmail,
          error: errMsg(
            lang,
            "Device code not found, already used, or expired.",
            "Mã thiết bị không tồn tại, đã được sử dụng hoặc đã hết hạn.",
          ),
        }),
        400,
        cspNonce,
      );
    }

    if (action === "approve") {
      await store.updateUserLastLogin(user.id, now);
    }

    return htmlResponse(
      renderDeviceResultPage({
        lang,
        cspNonce,
        approved: action === "approve",
        userCode,
        email: user.email,
      }),
      200,
      cspNonce,
    );
  }

  // 6. POST /oauth/token
  if (method === "POST" && path === "/oauth/token") {
    const body = await parseJsonOrForm(req);
    if (body.client_id && body.client_id !== "codevista") {
      return jsonResponse({ error: "invalid_client" }, 400);
    }

    const grantType = body.grant_type;

    if (grantType === "authorization_code") {
      const rawCode = body.code ?? "";
      const redirectUri = body.redirect_uri ?? "";
      const codeVerifier = body.code_verifier ?? "";
      if (!rawCode || !redirectUri || !codeVerifier) {
        return jsonResponse({ error: "invalid_request" }, 400);
      }

      const consumed = await store.consumeOAuthCode(sha256Hex(rawCode), now);
      if (consumed.status !== "ok") {
        return jsonResponse({ error: "invalid_grant" }, 400);
      }
      if (consumed.code.redirect_uri !== redirectUri) {
        return jsonResponse({ error: "invalid_grant" }, 400);
      }
      if (!verifyPkceS256(codeVerifier, consumed.code.code_challenge)) {
        return jsonResponse({ error: "invalid_grant" }, 400);
      }

      const user = await store.getUserById(consumed.code.user_id);
      if (!user || user.status !== "active") {
        return jsonResponse({ error: "invalid_grant" }, 400);
      }
      const team = user.team_id ? await store.getTeamById(user.team_id) : null;

      return issueTokenBundle(deps, {
        user,
        team,
        familyId: newId(),
        parentRefreshTokenId: null,
        oldRefreshTokenId: null,
        deviceId: consumed.code.device_id,
        clientType: consumed.code.client_type,
        now,
      });
    }

    if (grantType === "urn:ietf:params:oauth:grant-type:device_code") {
      const deviceCode = body.device_code ?? "";
      if (!deviceCode) {
        return jsonResponse({ error: "invalid_request" }, 400);
      }

      const poll = await store.pollOrConsumeDeviceCode(sha256Hex(deviceCode), now);
      if (poll.status === "not_found" || poll.status === "already_consumed") {
        return jsonResponse({ error: "invalid_grant" }, 400);
      }
      if (poll.status === "expired") {
        return jsonResponse({ error: "expired_token" }, 400);
      }
      if (poll.status === "denied") {
        return jsonResponse({ error: "access_denied" }, 400);
      }
      if (poll.status === "slow_down") {
        return jsonResponse({ error: "slow_down" }, 400);
      }
      if (poll.status === "pending") {
        return jsonResponse({ error: "authorization_pending" }, 400);
      }

      const userId = poll.deviceCode.user_id;
      const user = userId ? await store.getUserById(userId) : null;
      if (!user || user.status !== "active") {
        return jsonResponse({ error: "access_denied" }, 400);
      }
      const team = user.team_id ? await store.getTeamById(user.team_id) : null;

      return issueTokenBundle(deps, {
        user,
        team,
        familyId: newId(),
        parentRefreshTokenId: null,
        oldRefreshTokenId: null,
        deviceId: poll.deviceCode.device_id,
        clientType: poll.deviceCode.client_type,
        now,
      });
    }

    if (grantType === "refresh_token") {
      const rawRefresh = body.refresh_token ?? "";
      if (!rawRefresh) {
        return jsonResponse({ error: "invalid_request" }, 400);
      }

      const claim = await store.claimRefreshTokenForRotation(sha256Hex(rawRefresh), now);
      if (claim.status === "not_found") {
        return jsonResponse({ error: "invalid_grant" }, 400);
      }
      if (claim.status === "reuse_detected") {
        if (claim.revokedKeyTokenHashes.length > 0) {
          await litellm.deleteKeys(claim.revokedKeyTokenHashes);
        }
        await store.insertAdminEvent({
          id: newId(),
          actor_user_id: claim.userId,
          actor_email: null,
          action: "security.refresh_token_reuse",
          target_type: "token_family",
          target_id: claim.familyId,
          details_json: {
            revoked_keys_count: claim.revokedKeyTokenHashes.length,
          },
        });
        console.warn(
          JSON.stringify({
            event: "refresh_token_reuse_detected",
            family_id: claim.familyId,
            user_id: claim.userId,
            revoked_keys: claim.revokedKeyTokenHashes.length,
          }),
        );
        return jsonResponse(
          {
            error: "invalid_grant",
            error_description: "Refresh token reuse detected; session revoked",
          },
          400,
        );
      }

      if (claim.status === "expired_or_inactive") {
        if (claim.revokedKeyTokenHashes.length > 0) {
          await litellm.deleteKeys(claim.revokedKeyTokenHashes);
        }
        return jsonResponse({ error: "invalid_grant" }, 400);
      }

      return issueTokenBundle(deps, {
        user: claim.user,
        team: claim.team,
        familyId: claim.oldToken.family_id,
        parentRefreshTokenId: claim.oldToken.id,
        oldRefreshTokenId: claim.oldToken.id,
        deviceId: claim.oldToken.device_id,
        clientType: claim.oldToken.client_type,
        now,
      });
    }

    return jsonResponse({ error: "unsupported_grant_type" }, 400);
  }

  // 7. POST /oauth/revoke
  if (method === "POST" && path === "/oauth/revoke") {
    const body = await parseJsonOrForm(req);
    const authHeader = req.headers.get("authorization") ?? "";
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
    const token = body.token || bearerMatch?.[1]?.trim() || "";
    const hint = body.token_type_hint;

    if (!token) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }

    const tokenSha = sha256Hex(token);
    if (hint === "refresh_token" || token.startsWith("cvrt_")) {
      const revoked = await store.revokeByRefreshTokenHash(tokenSha, now);
      if (revoked.revokedKeyTokenHashes.length > 0) {
        await litellm.deleteKeys(revoked.revokedKeyTokenHashes);
      }
      return jsonResponse({ revoked: true });
    }

    const refreshRes = await store.revokeByRefreshTokenHash(tokenSha, now);
    if (refreshRes.found) {
      if (refreshRes.revokedKeyTokenHashes.length > 0) {
        await litellm.deleteKeys(refreshRes.revokedKeyTokenHashes);
      }
      return jsonResponse({ revoked: true });
    }

    const keyInfo = await litellm.getKeyInfo(token);
    const hashesToDelete = new Set<string>();
    if (keyInfo?.token) {
      hashesToDelete.add(keyInfo.token);
      await store.revokeIssuedKeyByTokenHash(keyInfo.token, now);
    }
    hashesToDelete.add(tokenSha);
    await store.revokeIssuedKeyByTokenHash(tokenSha, now);

    await litellm.deleteKeys(Array.from(hashesToDelete));
    return jsonResponse({ revoked: true });
  }

  // 8. GET /oauth/userinfo
  if (method === "GET" && path === "/oauth/userinfo") {
    const authHeader = req.headers.get("authorization") ?? "";
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
    const accessKey = bearerMatch?.[1]?.trim() || "";
    if (!accessKey) {
      return jsonResponse({ error: "invalid_token" }, 401);
    }

    const keyInfo = await litellm.getKeyInfo(accessKey);
    if (!keyInfo) {
      return jsonResponse({ error: "invalid_token" }, 401);
    }

    const candidateHash = keyInfo.token ?? sha256Hex(accessKey);
    let issuedKey = await store.getIssuedKeyByTokenHash(candidateHash);
    if (!issuedKey && candidateHash !== sha256Hex(accessKey)) {
      issuedKey = await store.getIssuedKeyByTokenHash(sha256Hex(accessKey));
    }

    if (!issuedKey || issuedKey.revoked_at !== null || issuedKey.expires_at.getTime() <= now.getTime()) {
      return jsonResponse({ error: "invalid_token" }, 401);
    }

    if (keyInfo.expires) {
      const infoExp = Date.parse(keyInfo.expires);
      if (Number.isFinite(infoExp) && infoExp <= now.getTime()) {
        return jsonResponse({ error: "invalid_token" }, 401);
      }
    }

    const user = await store.getUserById(issuedKey.user_id);
    if (!user || user.status !== "active") {
      return jsonResponse({ error: "invalid_token" }, 401);
    }

    const team = user.team_id ? await store.getTeamById(user.team_id) : null;
    const primaryProject = await store.getPrimaryProjectForUser(user.id);
    const effectiveModels = resolveEffectiveModels(user, team);
    let models = await fetchFilteredModelNames(litellm, effectiveModels);
    if (models.length === 0 && keyInfo.models.length > 0) {
      models = keyInfo.models;
    }

    return jsonResponse({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        team: team ? team.name : null,
        project: primaryProject
          ? { id: primaryProject.id, code: primaryProject.code, name: primaryProject.name }
          : null,
        role: user.role,
      },
      gateway_url: config.publicGatewayUrl,
      models,
      expires_at: issuedKey.expires_at.toISOString(),
      max_budget_usd: keyInfo.max_budget ?? user.max_budget_usd ?? team?.max_budget_usd ?? null,
      spend_usd: keyInfo.spend,
    });
  }

  return null;
}
