import type { BrokerConfig } from "../config.ts";
import { ConflictError, type Store } from "../db/store.ts";
import type { LiteLLMClient } from "../litellm/client.ts";
import {
  hashPassword,
  newId,
  randomHex,
  randomToken,
  sha256Hex,
  timingSafeEqualStr,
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
import { validateEmail, validateInternalApiBase } from "../security/validators.ts";
import type { User } from "../types.ts";
import { renderAdminPage } from "../ui/admin-page.ts";
import { resolveLang } from "../ui/i18n.ts";

export interface AdminDeps {
  config: BrokerConfig;
  store: Store;
  litellm: LiteLLMClient;
  rateLimiter: SlidingWindowRateLimiter;
}

const ADMIN_SESSION_COOKIE = "cv_admin_session";
const ADMIN_CSRF_COOKIE = "cv_admin_csrf";

async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  const raw = await req.text();
  if (!raw) return {};

  if (ct.includes("application/x-www-form-urlencoded")) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of new URLSearchParams(raw).entries()) {
      out[k] = v;
    }
    return out;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function parseOptionalNullableNumber(raw: unknown): number | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num) || num < 0) return "invalid";
  return num;
}

function parseOptionalNullableInt(raw: unknown): number | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(num) || num < 0) return "invalid";
  return num;
}

function parseStringArray(raw: unknown): string[] | "invalid" {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return "invalid";
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") return "invalid";
    const trimmed = item.trim();
    if (trimmed) out.push(trimmed);
  }
  return Array.from(new Set(out));
}

async function authenticateAdmin(
  req: Request,
  deps: AdminDeps,
  now: Date,
  requireCsrf: boolean,
): Promise<{ ok: true; user: User; csrfToken: string } | { ok: false; response: Response }> {
  const cookies = parseCookies(req.headers.get("cookie"));
  const sessionToken = cookies.get(ADMIN_SESSION_COOKIE);
  if (!sessionToken) {
    return { ok: false, response: jsonResponse({ error: "unauthorized" }, 401) };
  }

  const found = await deps.store.getAdminSessionByHash(sha256Hex(sessionToken), now);
  if (!found) {
    return { ok: false, response: jsonResponse({ error: "unauthorized" }, 401) };
  }

  if (requireCsrf) {
    const headerCsrf = req.headers.get("x-csrf-token") ?? "";
    if (!headerCsrf || !timingSafeEqualStr(headerCsrf, found.session.csrf_token)) {
      return { ok: false, response: jsonResponse({ error: "invalid_csrf" }, 403) };
    }
    const cookieCsrf = cookies.get(ADMIN_CSRF_COOKIE);
    if (cookieCsrf !== undefined && !timingSafeEqualStr(cookieCsrf, found.session.csrf_token)) {
      return { ok: false, response: jsonResponse({ error: "invalid_csrf" }, 403) };
    }
  }

  return { ok: true, user: found.user, csrfToken: found.session.csrf_token };
}

export async function handleAdminRoute(
  req: Request,
  url: URL,
  deps: AdminDeps,
  server?: ServerIpProvider,
): Promise<Response | null> {
  const { config, store, litellm, rateLimiter } = deps;
  const path = url.pathname;
  const method = req.method.toUpperCase();
  const now = new Date(config.now());
  const isSecure = config.publicBaseUrl.startsWith("https://");

  // GET /admin
  if (method === "GET" && (path === "/admin" || path === "/admin/")) {
    const cspNonce = randomHex(16);
    const lang = resolveLang(req);
    return htmlResponse(renderAdminPage({ lang, cspNonce }), 200, cspNonce);
  }

  // POST /admin/login
  if (method === "POST" && path === "/admin/login") {
    const clientIp = getClientIp(req, server, config.trustProxy);
    const ipLimit = rateLimiter.check(
      `admin_login:ip:${clientIp}`,
      config.rateLimitIpMax,
      config.rateLimitWindowMs,
      now.getTime(),
    );
    if (!ipLimit.allowed) {
      return jsonResponse(
        { error: "rate_limited", message: "Too many login attempts" },
        429,
        { "Retry-After": String(ipLimit.retryAfterSeconds) },
      );
    }

    const body = await readJsonBody(req);
    if (!body) {
      return jsonResponse({ error: "invalid_request" }, 400);
    }

    const email = validateEmail(body.email) ?? (typeof body.email === "string" ? body.email.trim().toLowerCase() : "");
    const emailLimit = rateLimiter.check(
      `admin_login:email:${email || "empty"}`,
      config.rateLimitEmailMax,
      config.rateLimitWindowMs,
      now.getTime(),
    );
    if (!emailLimit.allowed) {
      return jsonResponse(
        { error: "rate_limited", message: "Too many login attempts for this email" },
        429,
        { "Retry-After": String(emailLimit.retryAfterSeconds) },
      );
    }

    const password = typeof body.password === "string" ? body.password : "";
    const user = email ? await store.getUserByEmail(email) : null;
    const passwordOk = user
      ? await verifyPassword(password, user.password_hash)
      : await verifyDummyPassword(password);

    if (!user || !passwordOk || user.status !== "active" || user.role !== "admin") {
      return jsonResponse({ error: "invalid_credentials", message: "Invalid admin credentials" }, 401);
    }

    await store.updateUserLastLogin(user.id, now);
    const rawSession = randomToken("cvas_", 32);
    const csrfToken = randomHex(32);

    await store.createAdminSession({
      id: newId(),
      session_hash: sha256Hex(rawSession),
      csrf_token: csrfToken,
      user_id: user.id,
      expires_at: new Date(now.getTime() + config.adminSessionTtlSeconds * 1000),
    });

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: user.id,
      actor_email: user.email,
      action: "admin.login",
      target_type: "admin_session",
      target_id: user.id,
      details_json: { ip: clientIp },
    });

    const sessionCookie = formatCookie(ADMIN_SESSION_COOKIE, rawSession, {
      httpOnly: true,
      secure: isSecure,
      sameSite: "Lax",
      path: "/admin",
      maxAgeSeconds: config.adminSessionTtlSeconds,
    });
    const csrfCookie = formatCookie(ADMIN_CSRF_COOKIE, csrfToken, {
      httpOnly: false,
      secure: isSecure,
      sameSite: "Lax",
      path: "/admin",
      maxAgeSeconds: config.adminSessionTtlSeconds,
    });

    const res = jsonResponse({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        team_id: user.team_id,
      },
      csrfToken,
    });
    res.headers.append("Set-Cookie", sessionCookie);
    res.headers.append("Set-Cookie", csrfCookie);
    return res;
  }

  // POST /admin/logout
  if (method === "POST" && path === "/admin/logout") {
    const cookies = parseCookies(req.headers.get("cookie"));
    const sessionToken = cookies.get(ADMIN_SESSION_COOKIE);
    if (sessionToken) {
      await store.deleteAdminSessionByHash(sha256Hex(sessionToken));
    }
    const clearSession = formatCookie(ADMIN_SESSION_COOKIE, "", {
      httpOnly: true,
      secure: isSecure,
      sameSite: "Lax",
      path: "/admin",
      maxAgeSeconds: 0,
    });
    const clearCsrf = formatCookie(ADMIN_CSRF_COOKIE, "", {
      httpOnly: false,
      secure: isSecure,
      sameSite: "Lax",
      path: "/admin",
      maxAgeSeconds: 0,
    });
    const res = jsonResponse({ ok: true });
    res.headers.append("Set-Cookie", clearSession);
    res.headers.append("Set-Cookie", clearCsrf);
    return res;
  }

  // Everything under /admin/api/* requires authenticated admin session + CSRF on mutations
  if (!path.startsWith("/admin/api/")) {
    return null;
  }

  const isMutation = method !== "GET" && method !== "HEAD";
  const auth = await authenticateAdmin(req, deps, now, isMutation);
  if (!auth.ok) return auth.response;
  const adminUser = auth.user;

  // GET /admin/api/me
  if (method === "GET" && path === "/admin/api/me") {
    return jsonResponse({
      user: {
        id: adminUser.id,
        email: adminUser.email,
        name: adminUser.name,
        role: adminUser.role,
        team_id: adminUser.team_id,
      },
      csrfToken: auth.csrfToken,
    });
  }

  // GET /admin/api/users
  if (method === "GET" && path === "/admin/api/users") {
    const users = await store.listUsers();
    return jsonResponse({ users });
  }

  // POST /admin/api/users
  if (method === "POST" && path === "/admin/api/users") {
    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const email = validateEmail(body.email);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role = body.role === "admin" ? "admin" : body.role === undefined || body.role === "user" ? "user" : null;
    const status =
      body.status === "disabled" ? "disabled" : body.status === undefined || body.status === "active" ? "active" : null;
    const allowedModels = parseStringArray(body.allowed_models);
    const maxBudget = parseOptionalNullableNumber(body.max_budget_usd);
    const rpmLimit = parseOptionalNullableInt(body.rpm_limit);
    const tpmLimit = parseOptionalNullableInt(body.tpm_limit);
    const teamId = typeof body.team_id === "string" && body.team_id.trim() ? body.team_id.trim() : null;

    if (!email || !name || password.length < 8 || !role || !status) {
      return jsonResponse(
        { error: "validation_error", message: "Valid email, name, password (>=8 chars), role, and status are required" },
        400,
      );
    }
    if (allowedModels === "invalid" || maxBudget === "invalid" || rpmLimit === "invalid" || tpmLimit === "invalid") {
      return jsonResponse({ error: "validation_error", message: "Invalid limits or allowed_models format" }, 400);
    }
    if (teamId) {
      const team = await store.getTeamById(teamId);
      if (!team) return jsonResponse({ error: "not_found", message: "Team not found" }, 404);
    }

    const passwordHash = await hashPassword(password);
    try {
      const user = await store.createUser({
        id: newId(),
        email,
        name,
        password_hash: passwordHash,
        role,
        status,
        team_id: teamId,
        allowed_models: allowedModels,
        max_budget_usd: maxBudget,
        rpm_limit: rpmLimit,
        tpm_limit: tpmLimit,
      });

      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "user.create",
        target_type: "user",
        target_id: user.id,
        details_json: { email: user.email, role: user.role, status: user.status, team_id: user.team_id },
      });

      return jsonResponse({ user }, 201);
    } catch (err) {
      if (err instanceof ConflictError) {
        return jsonResponse({ error: "conflict", message: err.message }, 409);
      }
      throw err;
    }
  }

  // PATCH /admin/api/users/:id
  const userPatchMatch = /^\/admin\/api\/users\/([^/]+)$/.exec(path);
  if (method === "PATCH" && userPatchMatch) {
    const userId = decodeURIComponent(userPatchMatch[1]!);
    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const existing = await store.getUserById(userId);
    if (!existing) return jsonResponse({ error: "not_found" }, 404);

    if (userId === adminUser.id && body.status === "disabled") {
      return jsonResponse({ error: "cannot_disable_self", message: "Cannot disable your own active admin account" }, 400);
    }

    const name = body.name !== undefined ? (typeof body.name === "string" ? body.name.trim() : "") : undefined;
    if (name !== undefined && !name) {
      return jsonResponse({ error: "validation_error", message: "name cannot be empty" }, 400);
    }

    const role =
      body.role !== undefined
        ? body.role === "admin" || body.role === "user"
          ? body.role
          : "invalid"
        : undefined;
    if (role === "invalid") return jsonResponse({ error: "validation_error", message: "invalid role" }, 400);

    const status =
      body.status !== undefined
        ? body.status === "active" || body.status === "disabled"
          ? body.status
          : "invalid"
        : undefined;
    if (status === "invalid") return jsonResponse({ error: "validation_error", message: "invalid status" }, 400);

    const allowedModels = body.allowed_models !== undefined ? parseStringArray(body.allowed_models) : undefined;
    const maxBudget = body.max_budget_usd !== undefined ? parseOptionalNullableNumber(body.max_budget_usd) : undefined;
    const rpmLimit = body.rpm_limit !== undefined ? parseOptionalNullableInt(body.rpm_limit) : undefined;
    const tpmLimit = body.tpm_limit !== undefined ? parseOptionalNullableInt(body.tpm_limit) : undefined;
    if (
      allowedModels === "invalid" ||
      maxBudget === "invalid" ||
      rpmLimit === "invalid" ||
      tpmLimit === "invalid"
    ) {
      return jsonResponse({ error: "validation_error", message: "invalid model or limit values" }, 400);
    }

    let teamId: string | null | undefined = undefined;
    if (body.team_id !== undefined) {
      if (body.team_id === null || body.team_id === "") {
        teamId = null;
      } else if (typeof body.team_id === "string") {
        const team = await store.getTeamById(body.team_id.trim());
        if (!team) return jsonResponse({ error: "not_found", message: "Team not found" }, 404);
        teamId = team.id;
      } else {
        return jsonResponse({ error: "validation_error", message: "invalid team_id" }, 400);
      }
    }

    const updated = await store.updateUser(userId, {
      name,
      role,
      status,
      team_id: teamId,
      allowed_models: allowedModels,
      max_budget_usd: maxBudget,
      rpm_limit: rpmLimit,
      tpm_limit: tpmLimit,
    });
    if (!updated) return jsonResponse({ error: "not_found" }, 404);

    let revokedTokens = 0;
    let revokedKeys = 0;
    if (status === "disabled") {
      const revoked = await store.revokeUserAll(userId, now);
      revokedTokens = revoked.revokedTokens;
      revokedKeys = revoked.revokedKeys;
      if (revoked.revokedKeyTokenHashes.length > 0) {
        await litellm.deleteKeys(revoked.revokedKeyTokenHashes);
      }
    }

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: status === "disabled" ? "user.disable" : "user.update",
      target_type: "user",
      target_id: userId,
      details_json: {
        role: updated.role,
        status: updated.status,
        team_id: updated.team_id,
        ...(status === "disabled" ? { revokedTokens, revokedKeys } : {}),
      },
    });

    return jsonResponse({
      user: updated,
      ...(status === "disabled" ? { revokedTokens, revokedKeys } : {}),
    });
  }

  // POST /admin/api/users/:id/reset-password
  const resetPwMatch = /^\/admin\/api\/users\/([^/]+)\/reset-password$/.exec(path);
  if (method === "POST" && resetPwMatch) {
    const userId = decodeURIComponent(resetPwMatch[1]!);
    const body = await readJsonBody(req);
    if (!body || typeof body.password !== "string" || body.password.length < 8) {
      return jsonResponse({ error: "validation_error", message: "Password must be at least 8 characters" }, 400);
    }
    const updated = await store.updateUserPassword(userId, await hashPassword(body.password));
    if (!updated) return jsonResponse({ error: "not_found" }, 404);

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "user.reset_password",
      target_type: "user",
      target_id: userId,
      details_json: {},
    });

    return jsonResponse({ ok: true });
  }

  // POST /admin/api/users/:id/revoke
  const revokeUserMatch = /^\/admin\/api\/users\/([^/]+)\/revoke$/.exec(path);
  if (method === "POST" && revokeUserMatch) {
    const userId = decodeURIComponent(revokeUserMatch[1]!);
    const target = await store.getUserById(userId);
    if (!target) return jsonResponse({ error: "not_found" }, 404);

    const revoked = await store.revokeUserAll(userId, now);
    if (revoked.revokedKeyTokenHashes.length > 0) {
      await litellm.deleteKeys(revoked.revokedKeyTokenHashes);
    }

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "user.revoke_all",
      target_type: "user",
      target_id: userId,
      details_json: {
        email: target.email,
        revokedTokens: revoked.revokedTokens,
        revokedKeys: revoked.revokedKeys,
      },
    });

    return jsonResponse({
      revokedTokens: revoked.revokedTokens,
      revokedKeys: revoked.revokedKeys,
    });
  }

  // GET /admin/api/teams
  if (method === "GET" && path === "/admin/api/teams") {
    const teams = await store.listTeams();
    return jsonResponse({ teams });
  }

  // POST /admin/api/teams
  if (method === "POST" && path === "/admin/api/teams") {
    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const allowedModels = parseStringArray(body.allowed_models);
    const maxBudget = parseOptionalNullableNumber(body.max_budget_usd);
    const rpmLimit = parseOptionalNullableInt(body.rpm_limit);
    const tpmLimit = parseOptionalNullableInt(body.tpm_limit);

    if (!name || allowedModels === "invalid" || maxBudget === "invalid" || rpmLimit === "invalid" || tpmLimit === "invalid") {
      return jsonResponse({ error: "validation_error", message: "Valid team name and limits are required" }, 400);
    }

    try {
      const team = await store.createTeam({
        id: newId(),
        name,
        allowed_models: allowedModels,
        max_budget_usd: maxBudget,
        rpm_limit: rpmLimit,
        tpm_limit: tpmLimit,
      });
      await litellm.ensureTeam(team);
      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "team.create",
        target_type: "team",
        target_id: team.id,
        details_json: { name: team.name },
      });
      return jsonResponse({ team }, 201);
    } catch (err) {
      if (err instanceof ConflictError) {
        return jsonResponse({ error: "conflict", message: err.message }, 409);
      }
      throw err;
    }
  }

  // PATCH /admin/api/teams/:id
  const teamPatchMatch = /^\/admin\/api\/teams\/([^/]+)$/.exec(path);
  if (method === "PATCH" && teamPatchMatch) {
    const teamId = decodeURIComponent(teamPatchMatch[1]!);
    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const name = body.name !== undefined ? (typeof body.name === "string" ? body.name.trim() : "") : undefined;
    if (name !== undefined && !name) {
      return jsonResponse({ error: "validation_error", message: "team name cannot be empty" }, 400);
    }
    const allowedModels = body.allowed_models !== undefined ? parseStringArray(body.allowed_models) : undefined;
    const maxBudget = body.max_budget_usd !== undefined ? parseOptionalNullableNumber(body.max_budget_usd) : undefined;
    const rpmLimit = body.rpm_limit !== undefined ? parseOptionalNullableInt(body.rpm_limit) : undefined;
    const tpmLimit = body.tpm_limit !== undefined ? parseOptionalNullableInt(body.tpm_limit) : undefined;
    if (allowedModels === "invalid" || maxBudget === "invalid" || rpmLimit === "invalid" || tpmLimit === "invalid") {
      return jsonResponse({ error: "validation_error" }, 400);
    }

    try {
      const team = await store.updateTeam(teamId, {
        name,
        allowed_models: allowedModels,
        max_budget_usd: maxBudget,
        rpm_limit: rpmLimit,
        tpm_limit: tpmLimit,
      });
      if (!team) return jsonResponse({ error: "not_found" }, 404);

      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "team.update",
        target_type: "team",
        target_id: team.id,
        details_json: { name: team.name },
      });
      return jsonResponse({ team });
    } catch (err) {
      if (err instanceof ConflictError) {
        return jsonResponse({ error: "conflict", message: err.message }, 409);
      }
      throw err;
    }
  }

  // GET /admin/api/sessions
  if (method === "GET" && path === "/admin/api/sessions") {
    const userId = url.searchParams.get("user_id") ?? undefined;
    const activeOnly = url.searchParams.get("active") === "true";
    const sessions = await store.listIssuedKeys({ user_id: userId, activeOnly }, now);
    return jsonResponse({ sessions });
  }

  // POST /admin/api/sessions/:id/revoke
  const revokeSessionMatch = /^\/admin\/api\/sessions\/([^/]+)\/revoke$/.exec(path);
  if (method === "POST" && revokeSessionMatch) {
    const sessionId = decodeURIComponent(revokeSessionMatch[1]!);
    const res = await store.revokeIssuedKeyById(sessionId, now);
    if (!res.found) return jsonResponse({ error: "not_found" }, 404);

    if (res.revokedKeyTokenHashes.length > 0) {
      await litellm.deleteKeys(res.revokedKeyTokenHashes);
    }
    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "session.revoke",
      target_type: "issued_key",
      target_id: sessionId,
      details_json: { revokedKeys: res.revokedKeyTokenHashes.length },
    });
    return jsonResponse({ revoked: true });
  }

  // GET /admin/api/models
  if (method === "GET" && path === "/admin/api/models") {
    const models = await litellm.listModels();
    return jsonResponse({ models });
  }

  // POST /admin/api/models/discover (fetch OpenAI-compatible GET /models list without logging/storing key)
  if (method === "POST" && path === "/admin/api/models/discover") {
    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const validatedBase = validateInternalApiBase(body.api_base, {
      allowedUpstreamHosts: config.allowedUpstreamHosts,
      allowExternalUpstream: config.allowExternalUpstream,
    });
    if (!validatedBase.ok) {
      return jsonResponse({ error: "invalid_api_base", message: validatedBase.error }, 400);
    }

    const rawApiKey = typeof body.api_key === "string" ? body.api_key.trim() : "";
    const modelsUrl = validatedBase.url.endsWith("/models") ? validatedBase.url : `${validatedBase.url}/models`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (rawApiKey) headers.Authorization = `Bearer ${rawApiKey}`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(modelsUrl, {
          method: "GET",
          headers,
          redirect: "error",
          signal: controller.signal,
        });
        if (!res.ok) {
          return jsonResponse(
            { error: "upstream_error", message: `Upstream /models returned HTTP ${res.status}` },
            502,
          );
        }
        const payload = (await res.json()) as { data?: Array<{ id?: unknown }> };
        const ids = Array.from(
          new Set(
            (Array.isArray(payload?.data) ? payload.data : [])
              .map((item) => (typeof item?.id === "string" ? item.id.trim() : ""))
              .filter((id) => id.length > 0),
          ),
        ).sort();
        return jsonResponse({ models: ids, api_base: validatedBase.url });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reach upstream /models";
      return jsonResponse({ error: "upstream_error", message: msg }, 502);
    }
  }

  // POST /admin/api/models
  if (method === "POST" && path === "/admin/api/models") {
    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const nested =
      body.litellm_params && typeof body.litellm_params === "object" && !Array.isArray(body.litellm_params)
        ? (body.litellm_params as Record<string, unknown>)
        : null;

    const modelName = typeof body.model_name === "string" ? body.model_name.trim() : "";
    const litellmModelRaw = body.litellm_model ?? nested?.model ?? body.model;
    const litellmModel = typeof litellmModelRaw === "string" ? litellmModelRaw.trim() : "";
    const rawApiBase = body.api_base ?? nested?.api_base;
    const rawApiKey = body.api_key ?? nested?.api_key;
    const rpm = parseOptionalNullableInt(body.rpm ?? nested?.rpm);
    const tpm = parseOptionalNullableInt(body.tpm ?? nested?.tpm);

    if (!modelName || !litellmModel || rpm === "invalid" || tpm === "invalid") {
      return jsonResponse(
        { error: "validation_error", message: "model_name, litellm_model (or litellm_params.model), and internal api_base are required" },
        400,
      );
    }

    const validatedBase = validateInternalApiBase(rawApiBase, {
      allowedUpstreamHosts: config.allowedUpstreamHosts,
      allowExternalUpstream: config.allowExternalUpstream,
    });
    if (!validatedBase.ok) {
      return jsonResponse({ error: "invalid_api_base", message: validatedBase.error }, 400);
    }

    const modelInfo =
      body.model_info && typeof body.model_info === "object" && !Array.isArray(body.model_info)
        ? (body.model_info as Record<string, unknown>)
        : undefined;

    try {
      const model = await litellm.addModel({
        model_name: modelName,
        litellm_model: litellmModel,
        api_base: validatedBase.url,
        api_key: typeof rawApiKey === "string" && rawApiKey.length > 0 ? rawApiKey : undefined,
        rpm,
        tpm,
        model_info: modelInfo,
      });

      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "model.add",
        target_type: "model",
        target_id: model.id,
        details_json: {
          model_name: model.model_name,
          litellm_model: model.litellm_model,
          api_base: model.api_base,
        },
      });

      return jsonResponse({ model }, 201);
    } catch (err) {
      return jsonResponse(
        { error: "gateway_error", message: err instanceof Error ? err.message : "Failed to register model" },
        502,
      );
    }
  }

  // DELETE /admin/api/models/:id
  const deleteModelMatch = /^\/admin\/api\/models\/([^/]+)$/.exec(path);
  if (method === "DELETE" && deleteModelMatch) {
    const modelId = decodeURIComponent(deleteModelMatch[1]!);
    try {
      await litellm.deleteModel(modelId);
      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "model.delete",
        target_type: "model",
        target_id: modelId,
        details_json: {},
      });
      return jsonResponse({ deleted: true, id: modelId });
    } catch (err) {
      return jsonResponse(
        { error: "gateway_error", message: err instanceof Error ? err.message : "Failed to delete model" },
        502,
      );
    }
  }

  // GET /admin/api/audit-logs
  if (method === "GET" && path === "/admin/api/audit-logs") {
    const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;
    const rawOffset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

    const result = await store.queryMaskedIoLogs({
      user_id: url.searchParams.get("user_id")?.trim() || undefined,
      model: url.searchParams.get("model")?.trim() || undefined,
      session_id: url.searchParams.get("session_id")?.trim() || undefined,
      status: url.searchParams.get("status")?.trim() || undefined,
      q: url.searchParams.get("q")?.trim() || undefined,
      limit,
      offset,
    });

    const logs = result.logs.map((row) => ({
      ...row,
      created_at: row.created_at.toISOString(),
      langfuse_url: config.langfusePublicUrl
        ? `${config.langfusePublicUrl}/trace/${encodeURIComponent(row.trace_id)}`
        : null,
    }));

    return jsonResponse({
      logs,
      total: result.total,
      limit,
      offset,
    });
  }

  // GET /admin/api/stats
  if (method === "GET" && path === "/admin/api/stats") {
    const stats = await store.getStats(now);
    return jsonResponse(stats);
  }

  // GET /admin/api/admin-events
  if (method === "GET" && path === "/admin/api/admin-events") {
    const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;
    const rawOffset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

    const result = await store.listAdminEvents(limit, offset);
    return jsonResponse({
      events: result.events.map((ev) => ({
        ...ev,
        created_at: ev.created_at.toISOString(),
      })),
      total: result.total,
      limit,
      offset,
    });
  }

  return jsonResponse({ error: "not_found" }, 404);
}
