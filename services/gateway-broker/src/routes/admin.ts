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
  buildSecurityHeaders,
  formatCookie,
  getClientIp,
  htmlResponse,
  jsonResponse,
  parseCookies,
  type ServerIpProvider,
} from "../security/headers.ts";
import type { SlidingWindowRateLimiter } from "../security/rate-limit.ts";
import { validateEmail, validateInternalApiBase } from "../security/validators.ts";
import type { ProjectStatus, User, UserRole } from "../types.ts";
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

const PROJECT_CODE_RE = /^[A-Za-z0-9_-]{2,24}$/;

function parseDaysParam(raw: string | null): number {
  if (!raw || raw.trim() === "") return 30;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "0" || trimmed === "all") return 0;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 30;
  if (parsed === 0) return 0;
  return Math.min(365, Math.max(1, parsed));
}

function parseUserRole(raw: unknown, defaultRole?: UserRole): UserRole | "invalid" {
  if (raw === undefined) return defaultRole ?? "invalid";
  if (raw === "user" || raw === "manager" || raw === "admin") return raw;
  return "invalid";
}

function parseProjectStatus(raw: unknown, defaultStatus?: ProjectStatus): ProjectStatus | "invalid" {
  if (raw === undefined) return defaultStatus ?? "invalid";
  if (raw === "active" || raw === "archived") return raw;
  return "invalid";
}

function serializeConsoleUser(user: User, managedProjectIds: string[]) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    team_id: user.team_id,
    default_project_id: user.default_project_id,
    is_admin: user.role === "admin",
    managed_project_ids: managedProjectIds,
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text) || text.startsWith("'")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvResponse(csvContent: string, filename: string): Response {
  const safeFilename = filename.replace(/[^A-Za-z0-9._-]/g, "_");
  const headers = new Headers({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${safeFilename}"`,
    ...buildSecurityHeaders({ type: "json" }),
  });
  return new Response(`\uFEFF${csvContent}`, { status: 200, headers });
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

    if (!user || !passwordOk || user.status !== "active") {
      return jsonResponse({ error: "invalid_credentials", message: "Invalid credentials" }, 401);
    }

    const managedProjectIds = await store.listManagedProjectIds(user.id);
    const canAccessConsole =
      user.role === "admin" || user.role === "manager" || managedProjectIds.length > 0;
    if (!canAccessConsole) {
      return jsonResponse({ error: "invalid_credentials", message: "Invalid admin or manager credentials" }, 401);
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
      details_json: { ip: clientIp, role: user.role, managed_projects: managedProjectIds.length },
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
      user: serializeConsoleUser(user, managedProjectIds),
      csrfToken,
      langfuse_url: config.langfusePublicUrl,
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
  const isAdmin = adminUser.role === "admin";
  const requireAdmin = (): Response | null =>
    isAdmin ? null : jsonResponse({ error: "forbidden", message: "Administrator privileges required" }, 403);

  // GET /admin/api/me
  if (method === "GET" && path === "/admin/api/me") {
    const managedProjectIds = await store.listManagedProjectIds(adminUser.id);
    return jsonResponse({
      user: serializeConsoleUser(adminUser, managedProjectIds),
      csrfToken: auth.csrfToken,
      langfuse_url: config.langfusePublicUrl,
    });
  }

  // GET /admin/api/directory (admin & manager — lightweight user picker for projects)
  if (method === "GET" && path === "/admin/api/directory") {
    const users = await store.listUserDirectory();
    return jsonResponse({ users });
  }

  // GET /admin/api/analytics/overview (admin: global, manager: managed projects)
  if (method === "GET" && path === "/admin/api/analytics/overview") {
    const days = parseDaysParam(url.searchParams.get("days"));
    const overview = await store.getAnalyticsOverview({
      managerUserId: isAdmin ? undefined : adminUser.id,
      days,
      now,
    });
    return jsonResponse(overview);
  }

  // GET /admin/api/projects
  if (method === "GET" && path === "/admin/api/projects") {
    const days = parseDaysParam(url.searchParams.get("days"));
    const projects = await store.listProjectsWithCost({
      managerUserId: isAdmin ? undefined : adminUser.id,
      days,
      now,
    });
    return jsonResponse({ projects });
  }

  // POST /admin/api/projects (admin only)
  if (method === "POST" && path === "/admin/api/projects") {
    const denied = requireAdmin();
    if (denied) return denied;

    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const rawCode = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const status = parseProjectStatus(body.status, "active");
    const budgetUsd = parseOptionalNullableNumber(body.budget_usd);
    const allowedModels = parseStringArray(body.allowed_models);
    const memberUserIds = parseStringArray(body.member_user_ids);
    const managerUserId =
      typeof body.manager_user_id === "string" && body.manager_user_id.trim()
        ? body.manager_user_id.trim()
        : null;

    if (!PROJECT_CODE_RE.test(rawCode) || !name || status === "invalid") {
      return jsonResponse(
        {
          error: "validation_error",
          message: "Valid project code (2-24 alphanumeric/_/- chars), name, and status are required",
        },
        400,
      );
    }
    if (budgetUsd === "invalid" || allowedModels === "invalid" || memberUserIds === "invalid") {
      return jsonResponse({ error: "validation_error", message: "Invalid budget, allowed_models, or member_user_ids" }, 400);
    }

    if (managerUserId) {
      const mgr = await store.getUserById(managerUserId);
      if (!mgr) return jsonResponse({ error: "not_found", message: "Manager user not found" }, 404);
    }
    for (const uid of memberUserIds) {
      const member = await store.getUserById(uid);
      if (!member) return jsonResponse({ error: "not_found", message: `Member user not found: ${uid}` }, 404);
    }

    try {
      const project = await store.createProject({
        id: newId(),
        code: rawCode,
        name,
        description,
        manager_user_id: managerUserId,
        status,
        budget_usd: budgetUsd,
        allowed_models: allowedModels,
        member_user_ids: memberUserIds,
      });

      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "project.create",
        target_type: "project",
        target_id: project.id,
        details_json: {
          code: project.code,
          name: project.name,
          manager_user_id: project.manager_user_id,
          budget_usd: project.budget_usd,
        },
      });

      return jsonResponse({ project }, 201);
    } catch (err) {
      if (err instanceof ConflictError) {
        return jsonResponse({ error: "conflict", message: err.message }, 409);
      }
      throw err;
    }
  }

  // GET /admin/api/projects/:id/analytics
  const projectAnalyticsMatch = /^\/admin\/api\/projects\/([^/]+)\/analytics$/.exec(path);
  if (method === "GET" && projectAnalyticsMatch) {
    const projectId = decodeURIComponent(projectAnalyticsMatch[1]!);
    const existing = await store.getProjectById(projectId);
    if (!existing) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);
    if (!isAdmin && existing.manager_user_id !== adminUser.id) {
      return jsonResponse({ error: "forbidden", message: "Not authorized to inspect this project" }, 403);
    }
    const days = parseDaysParam(url.searchParams.get("days"));
    const detail = await store.getProjectDetailAnalytics({ projectId, days, now });
    if (!detail) return jsonResponse({ error: "not_found" }, 404);
    return jsonResponse(detail);
  }

  // GET /admin/api/projects/:id/export.csv
  const projectExportMatch = /^\/admin\/api\/projects\/([^/]+)\/export\.csv$/.exec(path);
  if (method === "GET" && projectExportMatch) {
    const projectId = decodeURIComponent(projectExportMatch[1]!);
    const existing = await store.getProjectById(projectId);
    if (!existing) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);
    if (!isAdmin && existing.manager_user_id !== adminUser.id) {
      return jsonResponse({ error: "forbidden", message: "Not authorized to export this project" }, 403);
    }
    const days = parseDaysParam(url.searchParams.get("days"));
    const detail = await store.getProjectDetailAnalytics({ projectId, days, now });
    if (!detail) return jsonResponse({ error: "not_found" }, 404);

    const p = detail.project;
    const periodLabel = days === 0 ? "all" : `${days}d`;
    const lines: string[] = [];
    const pushRow = (cells: unknown[]) => lines.push(cells.map(csvCell).join(","));

    pushRow(["CodeVista Project Cost & Efficiency Report"]);
    pushRow([
      "Project Code",
      "Project Name",
      "Status",
      "Manager Name",
      "Manager Email",
      "Period",
      "Budget USD",
      "Total Cost USD",
      "Budget Utilization %",
      "Requests",
      "Success Rate %",
      "Prompt Tokens",
      "Completion Tokens",
      "Total Tokens",
      "Avg Cost/Req USD",
      "Avg Tokens/Req",
      "Avg Latency ms",
      "Secrets Masked",
    ]);
    pushRow([
      p.code,
      p.name,
      p.status,
      p.manager_name ?? "",
      p.manager_email ?? "",
      periodLabel,
      p.budget_usd ?? "",
      p.cost_usd,
      p.budget_utilization_pct ?? "",
      p.requests,
      p.success_rate,
      p.prompt_tokens,
      p.completion_tokens,
      p.total_tokens,
      p.avg_cost_per_request,
      p.avg_tokens_per_request,
      p.avg_latency_ms,
      p.secrets_masked,
    ]);

    lines.push("");
    pushRow(["Member Cost & Efficiency Breakdown"]);
    pushRow([
      "Member Name",
      "Email",
      "Role",
      "Is Manager",
      "Default Project",
      "Requests",
      "Success Requests",
      "Success Rate %",
      "Prompt Tokens",
      "Completion Tokens",
      "Total Tokens",
      "Cost USD",
      "Cost Share %",
      "Avg Cost/Req USD",
      "Avg Latency ms",
      "Secrets Masked",
    ]);
    for (const m of detail.members) {
      pushRow([
        m.name,
        m.email,
        m.role,
        m.is_manager ? "yes" : "no",
        m.is_default_project ? "yes" : "no",
        m.requests,
        m.success_requests,
        m.success_rate,
        m.prompt_tokens,
        m.completion_tokens,
        m.total_tokens,
        m.cost_usd,
        m.cost_share_pct,
        m.avg_cost_per_request,
        m.avg_latency_ms,
        m.secrets_masked,
      ]);
    }

    lines.push("");
    pushRow(["Model Breakdown"]);
    pushRow([
      "Model",
      "Requests",
      "Prompt Tokens",
      "Completion Tokens",
      "Total Tokens",
      "Cost USD",
      "Cost Share %",
      "Success Rate %",
      "Avg Latency ms",
    ]);
    for (const mod of detail.models) {
      pushRow([
        mod.model,
        mod.requests,
        mod.prompt_tokens,
        mod.completion_tokens,
        mod.total_tokens,
        mod.cost_usd,
        mod.cost_share_pct,
        mod.success_rate,
        mod.avg_latency_ms,
      ]);
    }

    lines.push("");
    pushRow(["Daily Cost Trend"]);
    pushRow(["Day (UTC)", "Requests", "Tokens", "Cost USD", "Errors"]);
    for (const d of detail.daily) {
      pushRow([d.day, d.requests, d.tokens, d.cost_usd, d.errors]);
    }

    return csvResponse(lines.join("\r\n") + "\r\n", `codevista-project-${p.code.toLowerCase()}-${periodLabel}.csv`);
  }

  // POST /admin/api/projects/:id/members
  const projectAddMemberMatch = /^\/admin\/api\/projects\/([^/]+)\/members$/.exec(path);
  if (method === "POST" && projectAddMemberMatch) {
    const projectId = decodeURIComponent(projectAddMemberMatch[1]!);
    const existing = await store.getProjectById(projectId);
    if (!existing) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);
    if (!isAdmin && existing.manager_user_id !== adminUser.id) {
      return jsonResponse({ error: "forbidden", message: "Not authorized to manage members of this project" }, 403);
    }

    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);
    const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
    const setAsDefault = body.set_as_default === true;
    if (!userId) {
      return jsonResponse({ error: "validation_error", message: "user_id is required" }, 400);
    }
    const targetUser = await store.getUserById(userId);
    if (!targetUser) return jsonResponse({ error: "not_found", message: "User not found" }, 404);

    await store.addProjectMember(projectId, userId, true);
    if (setAsDefault) {
      await store.updateUser(userId, { default_project_id: projectId });
    }

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "project.member.add",
      target_type: "project",
      target_id: projectId,
      details_json: { user_id: userId, user_email: targetUser.email, set_as_default: setAsDefault },
    });

    return jsonResponse({ ok: true, project_id: projectId, user_id: userId });
  }

  // DELETE /admin/api/projects/:id/members/:userId
  const projectRemoveMemberMatch = /^\/admin\/api\/projects\/([^/]+)\/members\/([^/]+)$/.exec(path);
  if (method === "DELETE" && projectRemoveMemberMatch) {
    const projectId = decodeURIComponent(projectRemoveMemberMatch[1]!);
    const userId = decodeURIComponent(projectRemoveMemberMatch[2]!);
    const existing = await store.getProjectById(projectId);
    if (!existing) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);
    if (!isAdmin && existing.manager_user_id !== adminUser.id) {
      return jsonResponse({ error: "forbidden", message: "Not authorized to manage members of this project" }, 403);
    }
    if (existing.manager_user_id === userId) {
      return jsonResponse(
        {
          error: "cannot_remove_manager",
          message: "Reassign the project manager before removing this member",
        },
        400,
      );
    }

    const removed = await store.removeProjectMember(projectId, userId);
    if (!removed) return jsonResponse({ error: "not_found", message: "Member not in project" }, 404);

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "project.member.remove",
      target_type: "project",
      target_id: projectId,
      details_json: { user_id: userId },
    });

    return jsonResponse({ removed: true, project_id: projectId, user_id: userId });
  }

  // PATCH /admin/api/projects/:id
  const projectPatchMatch = /^\/admin\/api\/projects\/([^/]+)$/.exec(path);
  if (method === "PATCH" && projectPatchMatch) {
    const projectId = decodeURIComponent(projectPatchMatch[1]!);
    const existing = await store.getProjectById(projectId);
    if (!existing) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);

    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    if (!isAdmin) {
      if (existing.manager_user_id !== adminUser.id) {
        return jsonResponse({ error: "forbidden", message: "Not authorized to update this project" }, 403);
      }
      const forbiddenKeys = ["code", "name", "manager_user_id", "status", "budget_usd", "allowed_models"].filter(
        (k) => body[k] !== undefined,
      );
      if (forbiddenKeys.length > 0) {
        return jsonResponse(
          { error: "forbidden", message: "Project managers may only update project description" },
          403,
        );
      }
      const description = typeof body.description === "string" ? body.description.trim() : existing.description;
      const updated = await store.updateProject(projectId, { description });
      if (!updated) return jsonResponse({ error: "not_found" }, 404);
      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "project.update",
        target_type: "project",
        target_id: projectId,
        details_json: { description_updated: true },
      });
      return jsonResponse({ project: updated });
    }

    let code: string | undefined = undefined;
    if (body.code !== undefined) {
      const candidate = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      if (!PROJECT_CODE_RE.test(candidate)) {
        return jsonResponse({ error: "validation_error", message: "Invalid project code format" }, 400);
      }
      code = candidate;
    }

    let name: string | undefined = undefined;
    if (body.name !== undefined) {
      const candidate = typeof body.name === "string" ? body.name.trim() : "";
      if (!candidate) return jsonResponse({ error: "validation_error", message: "Project name cannot be empty" }, 400);
      name = candidate;
    }

    const description = body.description !== undefined ? (typeof body.description === "string" ? body.description.trim() : "") : undefined;
    const status = body.status !== undefined ? parseProjectStatus(body.status) : undefined;
    if (status === "invalid") return jsonResponse({ error: "validation_error", message: "Invalid project status" }, 400);

    const budgetUsd = body.budget_usd !== undefined ? parseOptionalNullableNumber(body.budget_usd) : undefined;
    const allowedModels = body.allowed_models !== undefined ? parseStringArray(body.allowed_models) : undefined;
    if (budgetUsd === "invalid" || allowedModels === "invalid") {
      return jsonResponse({ error: "validation_error", message: "Invalid budget or allowed_models" }, 400);
    }

    let managerUserId: string | null | undefined = undefined;
    if (body.manager_user_id !== undefined) {
      if (body.manager_user_id === null || body.manager_user_id === "") {
        managerUserId = null;
      } else if (typeof body.manager_user_id === "string") {
        const mgr = await store.getUserById(body.manager_user_id.trim());
        if (!mgr) return jsonResponse({ error: "not_found", message: "Manager user not found" }, 404);
        managerUserId = mgr.id;
      } else {
        return jsonResponse({ error: "validation_error", message: "Invalid manager_user_id" }, 400);
      }
    }

    try {
      const updated = await store.updateProject(projectId, {
        code,
        name,
        description,
        manager_user_id: managerUserId,
        status,
        budget_usd: budgetUsd,
        allowed_models: allowedModels,
      });
      if (!updated) return jsonResponse({ error: "not_found" }, 404);

      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "project.update",
        target_type: "project",
        target_id: projectId,
        details_json: {
          code: updated.code,
          name: updated.name,
          manager_user_id: updated.manager_user_id,
          status: updated.status,
          budget_usd: updated.budget_usd,
        },
      });
      return jsonResponse({ project: updated });
    } catch (err) {
      if (err instanceof ConflictError) {
        return jsonResponse({ error: "conflict", message: err.message }, 409);
      }
      throw err;
    }
  }

  // DELETE /admin/api/projects/:id (admin only)
  if (method === "DELETE" && projectPatchMatch) {
    const denied = requireAdmin();
    if (denied) return denied;

    const projectId = decodeURIComponent(projectPatchMatch[1]!);
    const existing = await store.getProjectById(projectId);
    if (!existing) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);

    await store.deleteProject(projectId);
    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "project.delete",
      target_type: "project",
      target_id: projectId,
      details_json: { code: existing.code, name: existing.name },
    });
    return jsonResponse({ deleted: true, id: projectId });
  }

  // GET /admin/api/model-pricing (admin only)
  if (method === "GET" && path === "/admin/api/model-pricing") {
    const denied = requireAdmin();
    if (denied) return denied;
    const pricing = await store.listModelPricing();
    return jsonResponse({ pricing });
  }

  // PUT /admin/api/model-pricing (admin only)
  if (method === "PUT" && path === "/admin/api/model-pricing") {
    const denied = requireAdmin();
    if (denied) return denied;

    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const modelName = typeof body.model_name === "string" ? body.model_name.trim() : "";
    const inputCost = parseOptionalNullableNumber(body.input_cost_per_1m);
    const outputCost = parseOptionalNullableNumber(body.output_cost_per_1m);
    if (!modelName || inputCost === "invalid" || outputCost === "invalid" || inputCost === null || outputCost === null) {
      return jsonResponse(
        { error: "validation_error", message: "model_name, input_cost_per_1m, and output_cost_per_1m (>= 0) are required" },
        400,
      );
    }

    const pricing = await store.upsertModelPricing({
      model_name: modelName,
      input_cost_per_1m: inputCost,
      output_cost_per_1m: outputCost,
    });

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "model_pricing.upsert",
      target_type: "model_pricing",
      target_id: pricing.model_name,
      details_json: {
        input_cost_per_1m: pricing.input_cost_per_1m,
        output_cost_per_1m: pricing.output_cost_per_1m,
      },
    });
    return jsonResponse({ pricing });
  }

  // DELETE /admin/api/model-pricing/:modelName (admin only)
  const deletePricingMatch = /^\/admin\/api\/model-pricing\/(.+)$/.exec(path);
  if (method === "DELETE" && deletePricingMatch) {
    const denied = requireAdmin();
    if (denied) return denied;

    const modelName = decodeURIComponent(deletePricingMatch[1]!).trim();
    const deleted = await store.deleteModelPricing(modelName);
    if (!deleted) return jsonResponse({ error: "not_found" }, 404);

    await store.insertAdminEvent({
      id: newId(),
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      action: "model_pricing.delete",
      target_type: "model_pricing",
      target_id: modelName,
      details_json: {},
    });
    return jsonResponse({ deleted: true, model_name: modelName });
  }

  // GET /admin/api/users (admin only)
  if (method === "GET" && path === "/admin/api/users") {
    const denied = requireAdmin();
    if (denied) return denied;
    const users = await store.listUsers();
    return jsonResponse({ users });
  }

  // POST /admin/api/users (admin only)
  if (method === "POST" && path === "/admin/api/users") {
    const denied = requireAdmin();
    if (denied) return denied;

    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ error: "invalid_request" }, 400);

    const email = validateEmail(body.email);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role = parseUserRole(body.role, "user");
    const status =
      body.status === "disabled" ? "disabled" : body.status === undefined || body.status === "active" ? "active" : null;
    const allowedModels = parseStringArray(body.allowed_models);
    const maxBudget = parseOptionalNullableNumber(body.max_budget_usd);
    const rpmLimit = parseOptionalNullableInt(body.rpm_limit);
    const tpmLimit = parseOptionalNullableInt(body.tpm_limit);
    const teamId = typeof body.team_id === "string" && body.team_id.trim() ? body.team_id.trim() : null;
    const defaultProjectId =
      typeof body.default_project_id === "string" && body.default_project_id.trim()
        ? body.default_project_id.trim()
        : null;

    if (!email || !name || password.length < 8 || role === "invalid" || !status) {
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
    if (defaultProjectId) {
      const project = await store.getProjectById(defaultProjectId);
      if (!project) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);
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
        default_project_id: defaultProjectId,
        allowed_models: allowedModels,
        max_budget_usd: maxBudget,
        rpm_limit: rpmLimit,
        tpm_limit: tpmLimit,
      });
      if (defaultProjectId) {
        await store.addProjectMember(defaultProjectId, user.id, false);
      }

      await store.insertAdminEvent({
        id: newId(),
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        action: "user.create",
        target_type: "user",
        target_id: user.id,
        details_json: {
          email: user.email,
          role: user.role,
          status: user.status,
          team_id: user.team_id,
          default_project_id: user.default_project_id,
        },
      });

      return jsonResponse({ user }, 201);
    } catch (err) {
      if (err instanceof ConflictError) {
        return jsonResponse({ error: "conflict", message: err.message }, 409);
      }
      throw err;
    }
  }

  // PATCH /admin/api/users/:id (admin only)
  const userPatchMatch = /^\/admin\/api\/users\/([^/]+)$/.exec(path);
  if (method === "PATCH" && userPatchMatch) {
    const denied = requireAdmin();
    if (denied) return denied;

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

    const role = body.role !== undefined ? parseUserRole(body.role) : undefined;
    if (role === "invalid") return jsonResponse({ error: "validation_error", message: "invalid role" }, 400);
    if (userId === adminUser.id && role !== undefined && role !== "admin") {
      return jsonResponse({ error: "cannot_demote_self", message: "Cannot remove admin role from your own account" }, 400);
    }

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

    let defaultProjectId: string | null | undefined = undefined;
    if (body.default_project_id !== undefined) {
      if (body.default_project_id === null || body.default_project_id === "") {
        defaultProjectId = null;
      } else if (typeof body.default_project_id === "string") {
        const project = await store.getProjectById(body.default_project_id.trim());
        if (!project) return jsonResponse({ error: "not_found", message: "Project not found" }, 404);
        defaultProjectId = project.id;
      } else {
        return jsonResponse({ error: "validation_error", message: "invalid default_project_id" }, 400);
      }
    }

    const updated = await store.updateUser(userId, {
      name,
      role,
      status,
      team_id: teamId,
      default_project_id: defaultProjectId,
      allowed_models: allowedModels,
      max_budget_usd: maxBudget,
      rpm_limit: rpmLimit,
      tpm_limit: tpmLimit,
    });
    if (!updated) return jsonResponse({ error: "not_found" }, 404);
    if (defaultProjectId) {
      await store.addProjectMember(defaultProjectId, userId, false);
    }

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
        default_project_id: updated.default_project_id,
        ...(status === "disabled" ? { revokedTokens, revokedKeys } : {}),
      },
    });

    return jsonResponse({
      user: updated,
      ...(status === "disabled" ? { revokedTokens, revokedKeys } : {}),
    });
  }

  // POST /admin/api/users/:id/reset-password (admin only)
  const resetPwMatch = /^\/admin\/api\/users\/([^/]+)\/reset-password$/.exec(path);
  if (method === "POST" && resetPwMatch) {
    const denied = requireAdmin();
    if (denied) return denied;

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

  // POST /admin/api/users/:id/revoke (admin only)
  const revokeUserMatch = /^\/admin\/api\/users\/([^/]+)\/revoke$/.exec(path);
  if (method === "POST" && revokeUserMatch) {
    const denied = requireAdmin();
    if (denied) return denied;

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

  // GET /admin/api/teams (admin only)
  if (method === "GET" && path === "/admin/api/teams") {
    const denied = requireAdmin();
    if (denied) return denied;
    const teams = await store.listTeams();
    return jsonResponse({ teams });
  }

  // POST /admin/api/teams (admin only)
  if (method === "POST" && path === "/admin/api/teams") {
    const denied = requireAdmin();
    if (denied) return denied;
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

  // PATCH /admin/api/teams/:id (admin only)
  const teamPatchMatch = /^\/admin\/api\/teams\/([^/]+)$/.exec(path);
  if (method === "PATCH" && teamPatchMatch) {
    const denied = requireAdmin();
    if (denied) return denied;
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

  // GET /admin/api/sessions (admin only)
  if (method === "GET" && path === "/admin/api/sessions") {
    const denied = requireAdmin();
    if (denied) return denied;
    const userId = url.searchParams.get("user_id") ?? undefined;
    const activeOnly = url.searchParams.get("active") === "true";
    const sessions = await store.listIssuedKeys({ user_id: userId, activeOnly }, now);
    return jsonResponse({ sessions });
  }

  // POST /admin/api/sessions/:id/revoke (admin only)
  const revokeSessionMatch = /^\/admin\/api\/sessions\/([^/]+)\/revoke$/.exec(path);
  if (method === "POST" && revokeSessionMatch) {
    const denied = requireAdmin();
    if (denied) return denied;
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

  // GET /admin/api/models (admin only)
  if (method === "GET" && path === "/admin/api/models") {
    const denied = requireAdmin();
    if (denied) return denied;
    const models = await litellm.listModels();
    return jsonResponse({ models });
  }

  // POST /admin/api/models/discover (admin only — fetch OpenAI-compatible GET /models list without logging/storing key)
  if (method === "POST" && path === "/admin/api/models/discover") {
    const denied = requireAdmin();
    if (denied) return denied;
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

  // POST /admin/api/models (admin only)
  if (method === "POST" && path === "/admin/api/models") {
    const denied = requireAdmin();
    if (denied) return denied;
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
    const inputCostPer1M = parseOptionalNullableNumber(body.input_cost_per_1m);
    const outputCostPer1M = parseOptionalNullableNumber(body.output_cost_per_1m);

    if (
      !modelName ||
      !litellmModel ||
      rpm === "invalid" ||
      tpm === "invalid" ||
      inputCostPer1M === "invalid" ||
      outputCostPer1M === "invalid"
    ) {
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

    const baseModelInfo =
      body.model_info && typeof body.model_info === "object" && !Array.isArray(body.model_info)
        ? { ...(body.model_info as Record<string, unknown>) }
        : {};
    if (inputCostPer1M !== null) {
      baseModelInfo.input_cost_per_token = inputCostPer1M / 1_000_000;
    }
    if (outputCostPer1M !== null) {
      baseModelInfo.output_cost_per_token = outputCostPer1M / 1_000_000;
    }
    const modelInfo = Object.keys(baseModelInfo).length > 0 ? baseModelInfo : undefined;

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

      if (inputCostPer1M !== null || outputCostPer1M !== null) {
        await store.upsertModelPricing({
          model_name: modelName,
          input_cost_per_1m: inputCostPer1M ?? 0,
          output_cost_per_1m: outputCostPer1M ?? 0,
        });
      }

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
          ...(inputCostPer1M !== null || outputCostPer1M !== null
            ? { input_cost_per_1m: inputCostPer1M ?? 0, output_cost_per_1m: outputCostPer1M ?? 0 }
            : {}),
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

  // DELETE /admin/api/models/:id (admin only)
  const deleteModelMatch = /^\/admin\/api\/models\/([^/]+)$/.exec(path);
  if (method === "DELETE" && deleteModelMatch) {
    const denied = requireAdmin();
    if (denied) return denied;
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

  // GET /admin/api/audit-logs (admin: all, manager: managed projects only)
  if (method === "GET" && path === "/admin/api/audit-logs") {
    const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;
    const rawOffset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;
    const requestedProjectId = url.searchParams.get("project_id")?.trim() || undefined;

    let allowedProjectIds: string[] | undefined = undefined;
    if (!isAdmin) {
      const managedIds = await store.listManagedProjectIds(adminUser.id);
      if (requestedProjectId && !managedIds.includes(requestedProjectId)) {
        return jsonResponse({ error: "forbidden", message: "Not authorized to view audit logs for this project" }, 403);
      }
      allowedProjectIds = managedIds;
    }

    const result = await store.queryMaskedIoLogs({
      user_id: url.searchParams.get("user_id")?.trim() || undefined,
      project_id: requestedProjectId,
      allowed_project_ids: allowedProjectIds,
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

  // GET /admin/api/stats (admin only)
  if (method === "GET" && path === "/admin/api/stats") {
    const denied = requireAdmin();
    if (denied) return denied;
    const stats = await store.getStats(now);
    return jsonResponse(stats);
  }

  // GET /admin/api/admin-events (admin only)
  if (method === "GET" && path === "/admin/api/admin-events") {
    const denied = requireAdmin();
    if (denied) return denied;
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
