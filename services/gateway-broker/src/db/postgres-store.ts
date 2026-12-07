import { SQL } from "bun";
import { join } from "node:path";
import type {
  AdminEvent,
  AdminSession,
  AnalyticsOverview,
  DeviceCode,
  DirectoryUser,
  IssuedKey,
  IssuedKeyView,
  MaskedIoLog,
  MaskedIoLogQuery,
  ModelPricing,
  OAuthCode,
  Project,
  ProjectCostSummary,
  ProjectDetailAnalytics,
  ProjectMemberRecord,
  PublicUser,
  RefreshToken,
  StatsSummary,
  Team,
  User,
} from "../types.ts";
import {
  buildAnalyticsOverview,
  buildProjectCostSummary,
  buildProjectDetailAnalytics,
  type UsageBucket,
} from "./analytics-helper.ts";
import {
  ConflictError,
  type ClaimRefreshResult,
  type ConsumeOAuthCodeResult,
  type CreateCsrfTokenInput,
  type CreateDeviceCodeInput,
  type CreateIssuedKeyInput,
  type CreateOAuthCodeInput,
  type CreateProjectInput,
  type CreateRefreshTokenInput,
  type CreateTeamInput,
  type CreateUserInput,
  type PollDeviceCodeResult,
  type RevokeUserResult,
  type Store,
  type UpdateProjectPatch,
  type UpdateTeamPatch,
  type UpdateUserPatch,
} from "./store.ts";

type Row = Record<string, unknown>;

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  return new Date(String(value));
}

function toNullableDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return toDate(value);
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item));
  return [];
}

function toJsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function toJsonValue(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

function mapTeam(row: Row): Team {
  return {
    id: String(row.id),
    name: String(row.name),
    allowed_models: toStringArray(row.allowed_models),
    max_budget_usd: row.max_budget_usd !== null && row.max_budget_usd !== undefined ? Number(row.max_budget_usd) : null,
    rpm_limit: row.rpm_limit !== null && row.rpm_limit !== undefined ? Number(row.rpm_limit) : null,
    tpm_limit: row.tpm_limit !== null && row.tpm_limit !== undefined ? Number(row.tpm_limit) : null,
    created_at: toDate(row.created_at),
    updated_at: toDate(row.updated_at),
  };
}

function mapProject(row: Row): Project {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: typeof row.description === "string" ? row.description : "",
    manager_user_id: row.manager_user_id ? String(row.manager_user_id) : null,
    status: row.status === "archived" ? "archived" : "active",
    budget_usd: row.budget_usd !== null && row.budget_usd !== undefined ? Number(row.budget_usd) : null,
    allowed_models: toStringArray(row.allowed_models),
    created_at: toDate(row.created_at),
    updated_at: toDate(row.updated_at),
  };
}

function mapUser(row: Row): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    password_hash: String(row.password_hash),
    role: row.role === "admin" ? "admin" : row.role === "manager" ? "manager" : "user",
    status: row.status === "disabled" ? "disabled" : "active",
    team_id: row.team_id ? String(row.team_id) : null,
    default_project_id: row.default_project_id ? String(row.default_project_id) : null,
    allowed_models: toStringArray(row.allowed_models),
    max_budget_usd: row.max_budget_usd !== null && row.max_budget_usd !== undefined ? Number(row.max_budget_usd) : null,
    rpm_limit: row.rpm_limit !== null && row.rpm_limit !== undefined ? Number(row.rpm_limit) : null,
    tpm_limit: row.tpm_limit !== null && row.tpm_limit !== undefined ? Number(row.tpm_limit) : null,
    last_login_at: toNullableDate(row.last_login_at),
    created_at: toDate(row.created_at),
    updated_at: toDate(row.updated_at),
  };
}

function mapPublicUser(row: Row): PublicUser {
  const user = mapUser({ ...row, password_hash: "" });
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    team_id: user.team_id,
    team_name: row.team_name ? String(row.team_name) : null,
    default_project_id: user.default_project_id,
    default_project_name: row.default_project_name ? String(row.default_project_name) : null,
    managed_project_count: Number(row.managed_project_count ?? 0),
    project_ids: toStringArray(row.project_ids),
    allowed_models: user.allowed_models,
    max_budget_usd: user.max_budget_usd,
    rpm_limit: user.rpm_limit,
    tpm_limit: user.tpm_limit,
    last_login_at: user.last_login_at ? user.last_login_at.toISOString() : null,
    created_at: user.created_at.toISOString(),
    updated_at: user.updated_at.toISOString(),
  };
}

function mapDeviceCode(row: Row): DeviceCode {
  return {
    id: String(row.id),
    device_code_hash: String(row.device_code_hash),
    user_code: String(row.user_code),
    client_id: String(row.client_id),
    device_id: row.device_id ? String(row.device_id) : null,
    client_type: row.client_type ? String(row.client_type) : null,
    status: row.status === "approved" || row.status === "denied" ? row.status : "pending",
    user_id: row.user_id ? String(row.user_id) : null,
    interval_seconds: Number(row.interval_seconds ?? 5),
    last_polled_at: toNullableDate(row.last_polled_at),
    decided_at: toNullableDate(row.decided_at),
    expires_at: toDate(row.expires_at),
    consumed_at: toNullableDate(row.consumed_at),
    created_at: toDate(row.created_at),
  };
}

function mapRefreshToken(row: Row): RefreshToken {
  return {
    id: String(row.id),
    token_hash: String(row.token_hash),
    family_id: String(row.family_id),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    user_id: String(row.user_id),
    device_id: row.device_id ? String(row.device_id) : null,
    client_type: row.client_type ? String(row.client_type) : null,
    expires_at: toDate(row.expires_at),
    rotated_at: toNullableDate(row.rotated_at),
    revoked_at: toNullableDate(row.revoked_at),
    created_at: toDate(row.created_at),
  };
}

function mapIssuedKey(row: Row): IssuedKey {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    family_id: String(row.family_id),
    refresh_token_id: row.refresh_token_id ? String(row.refresh_token_id) : null,
    litellm_token_hash: String(row.litellm_token_hash),
    key_alias: String(row.key_alias),
    key_prefix: String(row.key_prefix),
    device_id: row.device_id ? String(row.device_id) : null,
    client_type: row.client_type ? String(row.client_type) : null,
    expires_at: toDate(row.expires_at),
    revoked_at: toNullableDate(row.revoked_at),
    created_at: toDate(row.created_at),
  };
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { errno?: string; message?: string };
  if (record.errno === "23505") return true;
  if (typeof record.message === "string" && record.message.toLowerCase().includes("duplicate key")) {
    return true;
  }
  return false;
}

export class PostgresStore implements Store {
  private readonly sql: SQL;

  constructor(databaseUrl: string) {
    this.sql = new SQL(databaseUrl);
  }

  async init(): Promise<void> {
    const schemaPath = join(import.meta.dir, "schema.sql");
    const schemaSql = await Bun.file(schemaPath).text();
    await this.sql.unsafe(schemaSql);
  }

  async close(): Promise<void> {
    await this.sql.close({ timeout: 2 });
  }

  async countAdmins(): Promise<number> {
    const rows = await this.sql<Row[]>`SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'`;
    return Number(rows[0]?.count ?? 0);
  }

  async getUserById(id: string): Promise<User | null> {
    const rows = await this.sql<Row[]>`SELECT * FROM users WHERE id = ${id} LIMIT 1`;
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async getUserByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    const rows = await this.sql<Row[]>`SELECT * FROM users WHERE email = ${normalized} LIMIT 1`;
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async listUsers(): Promise<PublicUser[]> {
    const rows = await this.sql<Row[]>`
      SELECT u.id, u.email, u.name, u.role, u.status, u.team_id, t.name AS team_name,
             u.default_project_id, dp.name AS default_project_name,
             (SELECT COUNT(*)::int FROM projects mp WHERE mp.manager_user_id = u.id) AS managed_project_count,
             COALESCE(
               (SELECT ARRAY_AGG(DISTINCT pid) FROM (
                  SELECT pm.project_id AS pid FROM project_members pm WHERE pm.user_id = u.id
                  UNION
                  SELECT mp.id AS pid FROM projects mp WHERE mp.manager_user_id = u.id
               ) sub),
               '{}'::text[]
             ) AS project_ids,
             u.allowed_models, u.max_budget_usd, u.rpm_limit, u.tpm_limit,
             u.last_login_at, u.created_at, u.updated_at
      FROM users u
      LEFT JOIN teams t ON u.team_id = t.id
      LEFT JOIN projects dp ON u.default_project_id = dp.id
      ORDER BY u.created_at DESC
    `;
    return rows.map(mapPublicUser);
  }

  async createUser(input: CreateUserInput): Promise<PublicUser> {
    const normalizedEmail = input.email.trim().toLowerCase();
    try {
      const rows = await this.sql<Row[]>`
        INSERT INTO users (
          id, email, name, password_hash, role, status, team_id, default_project_id,
          allowed_models, max_budget_usd, rpm_limit, tpm_limit
        )
        VALUES (
          ${input.id},
          ${normalizedEmail},
          ${input.name},
          ${input.password_hash},
          ${input.role},
          ${input.status},
          ${input.team_id},
          ${input.default_project_id ?? null},
          ${this.sql.array(input.allowed_models, "TEXT")},
          ${input.max_budget_usd},
          ${input.rpm_limit},
          ${input.tpm_limit}
        )
        RETURNING *
      `;
      const created = rows[0];
      if (!created) throw new Error("Failed to insert user");
      if (input.default_project_id) {
        await this.addProjectMember(input.default_project_id, String(created.id), false);
      }
      const team = created.team_id ? await this.getTeamById(String(created.team_id)) : null;
      const defProj = created.default_project_id ? await this.getProjectById(String(created.default_project_id)) : null;
      return mapPublicUser({
        ...created,
        team_name: team?.name ?? null,
        default_project_name: defProj?.name ?? null,
        managed_project_count: 0,
        project_ids: defProj ? [defProj.id] : [],
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Email already exists");
      }
      throw err;
    }
  }

  async updateUser(id: string, patch: UpdateUserPatch): Promise<PublicUser | null> {
    const existing = await this.getUserById(id);
    if (!existing) return null;

    const name = patch.name ?? existing.name;
    const role = patch.role ?? existing.role;
    const status = patch.status ?? existing.status;
    const teamId = patch.team_id !== undefined ? patch.team_id : existing.team_id;
    const defaultProjectId =
      patch.default_project_id !== undefined ? patch.default_project_id : existing.default_project_id;
    const allowedModels = patch.allowed_models ?? existing.allowed_models;
    const maxBudget = patch.max_budget_usd !== undefined ? patch.max_budget_usd : existing.max_budget_usd;
    const rpmLimit = patch.rpm_limit !== undefined ? patch.rpm_limit : existing.rpm_limit;
    const tpmLimit = patch.tpm_limit !== undefined ? patch.tpm_limit : existing.tpm_limit;

    const rows = await this.sql<Row[]>`
      UPDATE users
      SET name = ${name},
          role = ${role},
          status = ${status},
          team_id = ${teamId},
          default_project_id = ${defaultProjectId},
          allowed_models = ${this.sql.array(allowedModels, "TEXT")},
          max_budget_usd = ${maxBudget},
          rpm_limit = ${rpmLimit},
          tpm_limit = ${tpmLimit},
          updated_at = NOW()
      WHERE id = ${id}
      RETURNING *
    `;
    const updated = rows[0];
    if (!updated) return null;
    if (defaultProjectId) {
      await this.addProjectMember(defaultProjectId, id, false);
    }
    const all = await this.listUsers();
    return all.find((u) => u.id === id) ?? mapPublicUser({ ...updated, team_name: null, default_project_name: null });
  }

  async updateUserPassword(id: string, passwordHash: string): Promise<boolean> {
    const rows = await this.sql<Row[]>`
      UPDATE users SET password_hash = ${passwordHash}, updated_at = NOW()
      WHERE id = ${id}
      RETURNING id
    `;
    return rows.length > 0;
  }

  async updateUserLastLogin(id: string, at: Date): Promise<void> {
    await this.sql`UPDATE users SET last_login_at = ${at} WHERE id = ${id}`;
  }

  async getTeamById(id: string): Promise<Team | null> {
    const rows = await this.sql<Row[]>`SELECT * FROM teams WHERE id = ${id} LIMIT 1`;
    return rows[0] ? mapTeam(rows[0]) : null;
  }

  async getTeamByName(name: string): Promise<Team | null> {
    const rows = await this.sql<Row[]>`SELECT * FROM teams WHERE LOWER(name) = LOWER(${name.trim()}) LIMIT 1`;
    return rows[0] ? mapTeam(rows[0]) : null;
  }

  async listTeams(): Promise<Team[]> {
    const rows = await this.sql<Row[]>`SELECT * FROM teams ORDER BY name ASC`;
    return rows.map(mapTeam);
  }

  async createTeam(input: CreateTeamInput): Promise<Team> {
    try {
      const rows = await this.sql<Row[]>`
        INSERT INTO teams (id, name, allowed_models, max_budget_usd, rpm_limit, tpm_limit)
        VALUES (
          ${input.id},
          ${input.name.trim()},
          ${this.sql.array(input.allowed_models, "TEXT")},
          ${input.max_budget_usd},
          ${input.rpm_limit},
          ${input.tpm_limit}
        )
        RETURNING *
      `;
      if (!rows[0]) throw new Error("Failed to insert team");
      return mapTeam(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Team name already exists");
      }
      throw err;
    }
  }

  async updateTeam(id: string, patch: UpdateTeamPatch): Promise<Team | null> {
    const existing = await this.getTeamById(id);
    if (!existing) return null;

    try {
      const rows = await this.sql<Row[]>`
        UPDATE teams
        SET name = ${patch.name !== undefined ? patch.name.trim() : existing.name},
            allowed_models = ${this.sql.array(patch.allowed_models ?? existing.allowed_models, "TEXT")},
            max_budget_usd = ${patch.max_budget_usd !== undefined ? patch.max_budget_usd : existing.max_budget_usd},
            rpm_limit = ${patch.rpm_limit !== undefined ? patch.rpm_limit : existing.rpm_limit},
            tpm_limit = ${patch.tpm_limit !== undefined ? patch.tpm_limit : existing.tpm_limit},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
      return rows[0] ? mapTeam(rows[0]) : null;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Team name already exists");
      }
      throw err;
    }
  }

  async listUserDirectory(): Promise<DirectoryUser[]> {
    const rows = await this.sql<Row[]>`
      SELECT id, email, name, role, status, default_project_id
      FROM users
      ORDER BY name ASC, email ASC
    `;
    return rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      role: r.role === "admin" ? "admin" : r.role === "manager" ? "manager" : "user",
      status: r.status === "disabled" ? "disabled" : "active",
      default_project_id: r.default_project_id ? String(r.default_project_id) : null,
    }));
  }

  async listManagedProjectIds(userId: string): Promise<string[]> {
    const rows = await this.sql<Row[]>`SELECT id FROM projects WHERE manager_user_id = ${userId}`;
    return rows.map((r) => String(r.id));
  }

  async getPrimaryProjectForUser(userId: string): Promise<Project | null> {
    const userRows = await this.sql<Row[]>`SELECT default_project_id FROM users WHERE id = ${userId} LIMIT 1`;
    const defId = userRows[0]?.default_project_id ? String(userRows[0].default_project_id) : null;
    if (defId) {
      const defRows = await this.sql<Row[]>`SELECT * FROM projects WHERE id = ${defId} AND status = 'active' LIMIT 1`;
      if (defRows[0]) return mapProject(defRows[0]);
    }
    const managedRows = await this.sql<Row[]>`
      SELECT * FROM projects WHERE manager_user_id = ${userId} AND status = 'active' ORDER BY created_at ASC LIMIT 1
    `;
    if (managedRows[0]) return mapProject(managedRows[0]);
    const memberRows = await this.sql<Row[]>`
      SELECT p.*
      FROM project_members pm
      JOIN projects p ON p.id = pm.project_id
      WHERE pm.user_id = ${userId} AND p.status = 'active'
      ORDER BY pm.joined_at ASC
      LIMIT 1
    `;
    return memberRows[0] ? mapProject(memberRows[0]) : null;
  }

  async getProjectById(id: string): Promise<Project | null> {
    const rows = await this.sql<Row[]>`SELECT * FROM projects WHERE id = ${id} LIMIT 1`;
    return rows[0] ? mapProject(rows[0]) : null;
  }

  private async loadAnalyticsInputs(days: number, now: Date): Promise<{
    projects: Project[];
    usersById: Map<string, User>;
    memberRecords: ProjectMemberRecord[];
    buckets: UsageBucket[];
  }> {
    const cutoff = days > 0 ? new Date(now.getTime() - days * 86_400_000) : null;
    const [projectRows, userRows, memberRows, bucketRows] = await Promise.all([
      this.sql<Row[]>`SELECT * FROM projects ORDER BY name ASC`,
      this.sql<Row[]>`SELECT * FROM users`,
      this.sql<Row[]>`SELECT project_id, user_id, joined_at FROM project_members`,
      cutoff
        ? this.sql<Row[]>`
            SELECT
              COALESCE(l.project_id, u.default_project_id) AS project_id,
              l.user_id,
              l.model,
              TO_CHAR(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS requests,
              COUNT(*) FILTER (WHERE LOWER(l.status) IN ('success', 'ok'))::int AS success_requests,
              COUNT(*) FILTER (WHERE LOWER(l.status) NOT IN ('success', 'ok'))::int AS error_requests,
              COALESCE(SUM(l.prompt_tokens), 0)::bigint AS prompt_tokens,
              COALESCE(SUM(l.completion_tokens), 0)::bigint AS completion_tokens,
              COALESCE(SUM(l.total_tokens), 0)::bigint AS total_tokens,
              COALESCE(SUM(
                CASE WHEN l.cost_usd > 0 THEN l.cost_usd
                ELSE (l.prompt_tokens::double precision / 1000000.0) * COALESCE(mp.input_cost_per_1m, 0)
                   + (l.completion_tokens::double precision / 1000000.0) * COALESCE(mp.output_cost_per_1m, 0)
                END
              ), 0)::double precision AS cost_usd,
              COALESCE(SUM(l.latency_ms), 0)::bigint AS total_latency_ms,
              COALESCE(SUM(l.secrets_masked_count), 0)::bigint AS secrets_masked
            FROM masked_io_logs l
            LEFT JOIN users u ON u.id = l.user_id
            LEFT JOIN model_pricing mp ON mp.model_name = l.model
            WHERE l.created_at >= ${cutoff}
            GROUP BY COALESCE(l.project_id, u.default_project_id), l.user_id, l.model, TO_CHAR(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')
          `
        : this.sql<Row[]>`
            SELECT
              COALESCE(l.project_id, u.default_project_id) AS project_id,
              l.user_id,
              l.model,
              TO_CHAR(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS requests,
              COUNT(*) FILTER (WHERE LOWER(l.status) IN ('success', 'ok'))::int AS success_requests,
              COUNT(*) FILTER (WHERE LOWER(l.status) NOT IN ('success', 'ok'))::int AS error_requests,
              COALESCE(SUM(l.prompt_tokens), 0)::bigint AS prompt_tokens,
              COALESCE(SUM(l.completion_tokens), 0)::bigint AS completion_tokens,
              COALESCE(SUM(l.total_tokens), 0)::bigint AS total_tokens,
              COALESCE(SUM(
                CASE WHEN l.cost_usd > 0 THEN l.cost_usd
                ELSE (l.prompt_tokens::double precision / 1000000.0) * COALESCE(mp.input_cost_per_1m, 0)
                   + (l.completion_tokens::double precision / 1000000.0) * COALESCE(mp.output_cost_per_1m, 0)
                END
              ), 0)::double precision AS cost_usd,
              COALESCE(SUM(l.latency_ms), 0)::bigint AS total_latency_ms,
              COALESCE(SUM(l.secrets_masked_count), 0)::bigint AS secrets_masked
            FROM masked_io_logs l
            LEFT JOIN users u ON u.id = l.user_id
            LEFT JOIN model_pricing mp ON mp.model_name = l.model
            GROUP BY COALESCE(l.project_id, u.default_project_id), l.user_id, l.model, TO_CHAR(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')
          `,
    ]);

    const projects = projectRows.map(mapProject);
    const usersById = new Map<string, User>();
    for (const r of userRows) {
      const u = mapUser(r);
      usersById.set(u.id, u);
    }
    const memberRecords: ProjectMemberRecord[] = memberRows.map((r) => ({
      project_id: String(r.project_id),
      user_id: String(r.user_id),
      joined_at: toDate(r.joined_at),
    }));
    const buckets: UsageBucket[] = bucketRows.map((r) => ({
      project_id: r.project_id ? String(r.project_id) : null,
      user_id: String(r.user_id),
      model: String(r.model),
      day: String(r.day),
      requests: Number(r.requests ?? 0),
      success_requests: Number(r.success_requests ?? 0),
      error_requests: Number(r.error_requests ?? 0),
      prompt_tokens: Number(r.prompt_tokens ?? 0),
      completion_tokens: Number(r.completion_tokens ?? 0),
      total_tokens: Number(r.total_tokens ?? 0),
      cost_usd: Number(r.cost_usd ?? 0),
      total_latency_ms: Number(r.total_latency_ms ?? 0),
      secrets_masked: Number(r.secrets_masked ?? 0),
    }));

    return { projects, usersById, memberRecords, buckets };
  }

  async listProjectsWithCost(opts: { managerUserId?: string; days: number; now: Date }): Promise<ProjectCostSummary[]> {
    const { projects, usersById, memberRecords, buckets } = await this.loadAnalyticsInputs(opts.days, opts.now);
    return projects
      .filter((p) => (!opts.managerUserId ? true : p.manager_user_id === opts.managerUserId))
      .map((project) => buildProjectCostSummary({ project, usersById, memberRecords, buckets }))
      .sort((a, b) => b.cost_usd - a.cost_usd || b.requests - a.requests || a.name.localeCompare(b.name));
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    try {
      const rows = await this.sql<Row[]>`
        INSERT INTO projects (id, code, name, description, manager_user_id, status, budget_usd, allowed_models)
        VALUES (
          ${input.id},
          ${code},
          ${name},
          ${input.description.trim()},
          ${input.manager_user_id},
          ${input.status},
          ${input.budget_usd},
          ${this.sql.array(input.allowed_models, "TEXT")}
        )
        RETURNING *
      `;
      if (!rows[0]) throw new Error("Failed to insert project");
      const created = mapProject(rows[0]);
      const initialMembers = new Set<string>(input.member_user_ids ?? []);
      if (created.manager_user_id) initialMembers.add(created.manager_user_id);
      for (const uid of initialMembers) {
        await this.addProjectMember(created.id, uid, true);
      }
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Project code or name already exists");
      }
      throw err;
    }
  }

  async updateProject(id: string, patch: UpdateProjectPatch): Promise<Project | null> {
    const existing = await this.getProjectById(id);
    if (!existing) return null;

    const code = patch.code !== undefined ? patch.code.trim().toUpperCase() : existing.code;
    const name = patch.name !== undefined ? patch.name.trim() : existing.name;
    const description = patch.description !== undefined ? patch.description.trim() : existing.description;
    const managerUserId = patch.manager_user_id !== undefined ? patch.manager_user_id : existing.manager_user_id;
    const status = patch.status ?? existing.status;
    const budgetUsd = patch.budget_usd !== undefined ? patch.budget_usd : existing.budget_usd;
    const allowedModels = patch.allowed_models ?? existing.allowed_models;

    try {
      const rows = await this.sql<Row[]>`
        UPDATE projects
        SET code = ${code},
            name = ${name},
            description = ${description},
            manager_user_id = ${managerUserId},
            status = ${status},
            budget_usd = ${budgetUsd},
            allowed_models = ${this.sql.array(allowedModels, "TEXT")},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
      if (!rows[0]) return null;
      if (managerUserId) {
        await this.addProjectMember(id, managerUserId, true);
      }
      return mapProject(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Project code or name already exists");
      }
      throw err;
    }
  }

  async deleteProject(id: string): Promise<boolean> {
    const rows = await this.sql<Row[]>`DELETE FROM projects WHERE id = ${id} RETURNING id`;
    return rows.length > 0;
  }

  async addProjectMember(projectId: string, userId: string, setAsDefaultIfUnset = true): Promise<boolean> {
    const [p, u] = await Promise.all([this.getProjectById(projectId), this.getUserById(userId)]);
    if (!p || !u) return false;
    await this.sql`
      INSERT INTO project_members (project_id, user_id)
      VALUES (${projectId}, ${userId})
      ON CONFLICT (project_id, user_id) DO NOTHING
    `;
    if (setAsDefaultIfUnset && !u.default_project_id) {
      await this.sql`
        UPDATE users SET default_project_id = ${projectId}, updated_at = NOW()
        WHERE id = ${userId} AND default_project_id IS NULL
      `;
    }
    return true;
  }

  async removeProjectMember(projectId: string, userId: string): Promise<boolean> {
    const rows = await this.sql<Row[]>`
      DELETE FROM project_members WHERE project_id = ${projectId} AND user_id = ${userId} RETURNING user_id
    `;
    const project = await this.getProjectById(projectId);
    if (project?.manager_user_id !== userId) {
      const fallbackRows = await this.sql<Row[]>`
        SELECT project_id FROM project_members WHERE user_id = ${userId} ORDER BY joined_at ASC LIMIT 1
      `;
      const fallbackId = fallbackRows[0]?.project_id ? String(fallbackRows[0].project_id) : null;
      await this.sql`
        UPDATE users SET default_project_id = ${fallbackId}, updated_at = NOW()
        WHERE id = ${userId} AND default_project_id = ${projectId}
      `;
    }
    return rows.length > 0;
  }

  async getProjectDetailAnalytics(opts: {
    projectId: string;
    days: number;
    now: Date;
  }): Promise<ProjectDetailAnalytics | null> {
    const { projects, usersById, memberRecords, buckets } = await this.loadAnalyticsInputs(opts.days, opts.now);
    const project = projects.find((p) => p.id === opts.projectId);
    if (!project) return null;
    return buildProjectDetailAnalytics({
      project,
      usersById,
      memberRecords,
      buckets,
      days: opts.days,
      now: opts.now,
    });
  }

  async getAnalyticsOverview(opts: { managerUserId?: string; days: number; now: Date }): Promise<AnalyticsOverview> {
    const { projects, usersById, memberRecords, buckets } = await this.loadAnalyticsInputs(opts.days, opts.now);
    return buildAnalyticsOverview({
      projects,
      usersById,
      memberRecords,
      buckets,
      managerUserId: opts.managerUserId,
      days: opts.days,
      now: opts.now,
    });
  }

  async listModelPricing(): Promise<ModelPricing[]> {
    const rows = await this.sql<Row[]>`SELECT * FROM model_pricing ORDER BY model_name ASC`;
    return rows.map((r) => ({
      model_name: String(r.model_name),
      input_cost_per_1m: Number(r.input_cost_per_1m ?? 0),
      output_cost_per_1m: Number(r.output_cost_per_1m ?? 0),
      updated_at: toDate(r.updated_at).toISOString(),
    }));
  }

  async upsertModelPricing(input: {
    model_name: string;
    input_cost_per_1m: number;
    output_cost_per_1m: number;
  }): Promise<ModelPricing> {
    const modelName = input.model_name.trim();
    const rows = await this.sql<Row[]>`
      INSERT INTO model_pricing (model_name, input_cost_per_1m, output_cost_per_1m, updated_at)
      VALUES (${modelName}, ${input.input_cost_per_1m}, ${input.output_cost_per_1m}, NOW())
      ON CONFLICT (model_name)
      DO UPDATE SET
        input_cost_per_1m = EXCLUDED.input_cost_per_1m,
        output_cost_per_1m = EXCLUDED.output_cost_per_1m,
        updated_at = NOW()
      RETURNING *
    `;
    const r = rows[0]!;
    return {
      model_name: String(r.model_name),
      input_cost_per_1m: Number(r.input_cost_per_1m ?? 0),
      output_cost_per_1m: Number(r.output_cost_per_1m ?? 0),
      updated_at: toDate(r.updated_at).toISOString(),
    };
  }

  async deleteModelPricing(modelName: string): Promise<boolean> {
    const rows = await this.sql<Row[]>`DELETE FROM model_pricing WHERE model_name = ${modelName.trim()} RETURNING model_name`;
    return rows.length > 0;
  }

  async createCsrfToken(input: CreateCsrfTokenInput): Promise<void> {
    await this.sql`
      INSERT INTO csrf_tokens (token_hash, nonce_hash, flow, context_hash, expires_at)
      VALUES (${input.token_hash}, ${input.nonce_hash}, ${input.flow}, ${input.context_hash}, ${input.expires_at})
    `;
  }

  async consumeCsrfToken(params: {
    tokenHash: string;
    nonceHash: string;
    flow: string;
    contextHash: string | null;
    now: Date;
  }): Promise<boolean> {
    const rows =
      params.contextHash !== null
        ? await this.sql<Row[]>`
            UPDATE csrf_tokens
            SET used_at = ${params.now}
            WHERE token_hash = ${params.tokenHash}
              AND nonce_hash = ${params.nonceHash}
              AND flow = ${params.flow}
              AND context_hash = ${params.contextHash}
              AND used_at IS NULL
              AND expires_at > ${params.now}
            RETURNING token_hash
          `
        : await this.sql<Row[]>`
            UPDATE csrf_tokens
            SET used_at = ${params.now}
            WHERE token_hash = ${params.tokenHash}
              AND nonce_hash = ${params.nonceHash}
              AND flow = ${params.flow}
              AND used_at IS NULL
              AND expires_at > ${params.now}
            RETURNING token_hash
          `;
    return rows.length > 0;
  }

  async createOAuthCode(input: CreateOAuthCodeInput): Promise<void> {
    await this.sql`
      INSERT INTO oauth_codes (
        code_hash, user_id, client_id, redirect_uri, code_challenge,
        code_challenge_method, device_id, client_type, expires_at
      )
      VALUES (
        ${input.code_hash},
        ${input.user_id},
        ${input.client_id},
        ${input.redirect_uri},
        ${input.code_challenge},
        ${input.code_challenge_method},
        ${input.device_id},
        ${input.client_type},
        ${input.expires_at}
      )
    `;
  }

  async consumeOAuthCode(codeHash: string, now: Date): Promise<ConsumeOAuthCodeResult> {
    return this.sql.begin(async (tx) => {
      const existingRows = await tx<Row[]>`
        SELECT * FROM oauth_codes WHERE code_hash = ${codeHash} FOR UPDATE
      `;
      const row = existingRows[0];
      if (!row) return { status: "not_found" } as const;
      if (row.used_at !== null && row.used_at !== undefined) {
        return { status: "already_used" } as const;
      }
      await tx`UPDATE oauth_codes SET used_at = ${now} WHERE code_hash = ${codeHash}`;
      const expiresAt = toDate(row.expires_at);
      if (expiresAt.getTime() <= now.getTime()) {
        return { status: "expired" } as const;
      }
      const code: OAuthCode = {
        code_hash: String(row.code_hash),
        user_id: String(row.user_id),
        client_id: String(row.client_id),
        redirect_uri: String(row.redirect_uri),
        code_challenge: String(row.code_challenge),
        code_challenge_method: "S256",
        device_id: row.device_id ? String(row.device_id) : null,
        client_type: row.client_type ? String(row.client_type) : null,
        expires_at: expiresAt,
        used_at: now,
        created_at: toDate(row.created_at),
      };
      return { status: "ok", code } as const;
    });
  }

  async createDeviceCode(input: CreateDeviceCodeInput): Promise<DeviceCode> {
    const rows = await this.sql<Row[]>`
      INSERT INTO device_codes (
        id, device_code_hash, user_code, client_id, device_id, client_type, interval_seconds, expires_at
      )
      VALUES (
        ${input.id},
        ${input.device_code_hash},
        ${input.user_code},
        ${input.client_id},
        ${input.device_id},
        ${input.client_type},
        ${input.interval_seconds},
        ${input.expires_at}
      )
      RETURNING *
    `;
    if (!rows[0]) throw new Error("Failed to insert device code");
    return mapDeviceCode(rows[0]);
  }

  async getDeviceCodeByUserCode(userCode: string): Promise<DeviceCode | null> {
    const rows = await this.sql<Row[]>`
      SELECT * FROM device_codes WHERE user_code = ${userCode} LIMIT 1
    `;
    return rows[0] ? mapDeviceCode(rows[0]) : null;
  }

  async decideDeviceCode(params: {
    userCode: string;
    userId: string;
    action: "approve" | "deny";
    now: Date;
  }): Promise<DeviceCode | null> {
    const nextStatus = params.action === "approve" ? "approved" : "denied";
    const rows = await this.sql<Row[]>`
      UPDATE device_codes
      SET status = ${nextStatus},
          user_id = ${params.userId},
          decided_at = ${params.now}
      WHERE user_code = ${params.userCode}
        AND status = 'pending'
        AND consumed_at IS NULL
        AND expires_at > ${params.now}
      RETURNING *
    `;
    return rows[0] ? mapDeviceCode(rows[0]) : null;
  }

  async pollOrConsumeDeviceCode(deviceCodeHash: string, now: Date): Promise<PollDeviceCodeResult> {
    return this.sql.begin(async (tx) => {
      const rows = await tx<Row[]>`
        SELECT * FROM device_codes WHERE device_code_hash = ${deviceCodeHash} FOR UPDATE
      `;
      const row = rows[0];
      if (!row) return { status: "not_found" } as const;
      const rec = mapDeviceCode(row);
      if (rec.consumed_at !== null) return { status: "already_consumed" } as const;
      if (rec.expires_at.getTime() <= now.getTime()) return { status: "expired" } as const;
      if (rec.status === "denied") return { status: "denied" } as const;
      if (rec.status === "pending") {
        const minGapMs = Math.max(1, rec.interval_seconds - 1) * 1000;
        const tooFast = rec.last_polled_at !== null && now.getTime() - rec.last_polled_at.getTime() < minGapMs;
        await tx`UPDATE device_codes SET last_polled_at = ${now} WHERE id = ${rec.id}`;
        return tooFast ? ({ status: "slow_down" } as const) : ({ status: "pending" } as const);
      }
      await tx`UPDATE device_codes SET consumed_at = ${now} WHERE id = ${rec.id}`;
      return { status: "approved", deviceCode: { ...rec, consumed_at: now } } as const;
    });
  }

  async createSessionTokens(params: {
    refreshToken: CreateRefreshTokenInput;
    issuedKey: CreateIssuedKeyInput;
  }): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`
        INSERT INTO refresh_tokens (
          id, token_hash, family_id, parent_id, user_id, device_id, client_type, expires_at
        )
        VALUES (
          ${params.refreshToken.id},
          ${params.refreshToken.token_hash},
          ${params.refreshToken.family_id},
          ${params.refreshToken.parent_id},
          ${params.refreshToken.user_id},
          ${params.refreshToken.device_id},
          ${params.refreshToken.client_type},
          ${params.refreshToken.expires_at}
        )
      `;
      await tx`
        INSERT INTO issued_keys (
          id, user_id, family_id, refresh_token_id, litellm_token_hash,
          key_alias, key_prefix, device_id, client_type, expires_at
        )
        VALUES (
          ${params.issuedKey.id},
          ${params.issuedKey.user_id},
          ${params.issuedKey.family_id},
          ${params.issuedKey.refresh_token_id},
          ${params.issuedKey.litellm_token_hash},
          ${params.issuedKey.key_alias},
          ${params.issuedKey.key_prefix},
          ${params.issuedKey.device_id},
          ${params.issuedKey.client_type},
          ${params.issuedKey.expires_at}
        )
      `;
    });
  }

  async claimRefreshTokenForRotation(tokenHash: string, now: Date): Promise<ClaimRefreshResult> {
    return this.sql.begin(async (tx) => {
      const rtRows = await tx<Row[]>`
        SELECT * FROM refresh_tokens WHERE token_hash = ${tokenHash} FOR UPDATE
      `;
      const rtRow = rtRows[0];
      if (!rtRow) return { status: "not_found" } as const;
      const rt = mapRefreshToken(rtRow);

      if (rt.rotated_at !== null || rt.revoked_at !== null) {
        await tx`
          UPDATE refresh_tokens SET revoked_at = ${now}
          WHERE family_id = ${rt.family_id} AND revoked_at IS NULL
        `;
        const revokedKeys = await tx<Row[]>`
          UPDATE issued_keys SET revoked_at = ${now}
          WHERE family_id = ${rt.family_id} AND revoked_at IS NULL
          RETURNING litellm_token_hash
        `;
        return {
          status: "reuse_detected",
          familyId: rt.family_id,
          userId: rt.user_id,
          revokedKeyTokenHashes: revokedKeys.map((k) => String(k.litellm_token_hash)),
        } as const;
      }

      const userRows = await tx<Row[]>`SELECT * FROM users WHERE id = ${rt.user_id} LIMIT 1`;
      const user = userRows[0] ? mapUser(userRows[0]) : null;
      if (rt.expires_at.getTime() <= now.getTime() || !user || user.status !== "active") {
        await tx`
          UPDATE refresh_tokens SET revoked_at = ${now}
          WHERE family_id = ${rt.family_id} AND revoked_at IS NULL
        `;
        const revokedKeys = await tx<Row[]>`
          UPDATE issued_keys SET revoked_at = ${now}
          WHERE family_id = ${rt.family_id} AND revoked_at IS NULL
          RETURNING litellm_token_hash
        `;
        return {
          status: "expired_or_inactive",
          revokedKeyTokenHashes: revokedKeys.map((k) => String(k.litellm_token_hash)),
        } as const;
      }

      await tx`UPDATE refresh_tokens SET rotated_at = ${now} WHERE id = ${rt.id}`;
      let team: Team | null = null;
      if (user.team_id) {
        const teamRows = await tx<Row[]>`SELECT * FROM teams WHERE id = ${user.team_id} LIMIT 1`;
        team = teamRows[0] ? mapTeam(teamRows[0]) : null;
      }

      return {
        status: "ok",
        oldToken: { ...rt, rotated_at: now },
        user,
        team,
      } as const;
    });
  }

  async completeRefreshRotation(params: {
    oldTokenId: string;
    familyId: string;
    newRefreshToken: CreateRefreshTokenInput;
    newIssuedKey: CreateIssuedKeyInput;
    now: Date;
  }): Promise<string[]> {
    return this.sql.begin(async (tx) => {
      await tx`
        INSERT INTO refresh_tokens (
          id, token_hash, family_id, parent_id, user_id, device_id, client_type, expires_at
        )
        VALUES (
          ${params.newRefreshToken.id},
          ${params.newRefreshToken.token_hash},
          ${params.newRefreshToken.family_id},
          ${params.newRefreshToken.parent_id},
          ${params.newRefreshToken.user_id},
          ${params.newRefreshToken.device_id},
          ${params.newRefreshToken.client_type},
          ${params.newRefreshToken.expires_at}
        )
      `;
      await tx`
        INSERT INTO issued_keys (
          id, user_id, family_id, refresh_token_id, litellm_token_hash,
          key_alias, key_prefix, device_id, client_type, expires_at
        )
        VALUES (
          ${params.newIssuedKey.id},
          ${params.newIssuedKey.user_id},
          ${params.newIssuedKey.family_id},
          ${params.newIssuedKey.refresh_token_id},
          ${params.newIssuedKey.litellm_token_hash},
          ${params.newIssuedKey.key_alias},
          ${params.newIssuedKey.key_prefix},
          ${params.newIssuedKey.device_id},
          ${params.newIssuedKey.client_type},
          ${params.newIssuedKey.expires_at}
        )
      `;
      const oldKeys = await tx<Row[]>`
        UPDATE issued_keys
        SET revoked_at = ${params.now}
        WHERE family_id = ${params.familyId}
          AND id <> ${params.newIssuedKey.id}
          AND revoked_at IS NULL
        RETURNING litellm_token_hash
      `;
      return oldKeys.map((k) => String(k.litellm_token_hash));
    });
  }

  async revokeByRefreshTokenHash(
    tokenHash: string,
    now: Date,
  ): Promise<{ found: boolean; revokedKeyTokenHashes: string[] }> {
    return this.sql.begin(async (tx) => {
      const rtRows = await tx<Row[]>`
        SELECT family_id FROM refresh_tokens WHERE token_hash = ${tokenHash} LIMIT 1
      `;
      if (!rtRows[0]) return { found: false, revokedKeyTokenHashes: [] };
      const familyId = String(rtRows[0].family_id);
      await tx`
        UPDATE refresh_tokens SET revoked_at = ${now}
        WHERE family_id = ${familyId} AND revoked_at IS NULL
      `;
      const revokedKeys = await tx<Row[]>`
        UPDATE issued_keys SET revoked_at = ${now}
        WHERE family_id = ${familyId} AND revoked_at IS NULL
        RETURNING litellm_token_hash
      `;
      return {
        found: true,
        revokedKeyTokenHashes: revokedKeys.map((k) => String(k.litellm_token_hash)),
      };
    });
  }

  async revokeIssuedKeyByTokenHash(litellmTokenHash: string, now: Date): Promise<IssuedKey | null> {
    const rows = await this.sql<Row[]>`
      UPDATE issued_keys
      SET revoked_at = COALESCE(revoked_at, ${now})
      WHERE litellm_token_hash = ${litellmTokenHash}
      RETURNING *
    `;
    return rows[0] ? mapIssuedKey(rows[0]) : null;
  }

  async revokeIssuedKeyById(
    id: string,
    now: Date,
  ): Promise<{ found: boolean; revokedKeyTokenHashes: string[] }> {
    return this.sql.begin(async (tx) => {
      const rows = await tx<Row[]>`SELECT family_id FROM issued_keys WHERE id = ${id} LIMIT 1`;
      if (!rows[0]) return { found: false, revokedKeyTokenHashes: [] };
      const familyId = String(rows[0].family_id);
      await tx`
        UPDATE refresh_tokens SET revoked_at = ${now}
        WHERE family_id = ${familyId} AND revoked_at IS NULL
      `;
      const revokedKeys = await tx<Row[]>`
        UPDATE issued_keys SET revoked_at = ${now}
        WHERE family_id = ${familyId} AND revoked_at IS NULL
        RETURNING litellm_token_hash
      `;
      return {
        found: true,
        revokedKeyTokenHashes: revokedKeys.map((k) => String(k.litellm_token_hash)),
      };
    });
  }

  async revokeUserAll(userId: string, now: Date): Promise<RevokeUserResult> {
    return this.sql.begin(async (tx) => {
      const rtRows = await tx<Row[]>`
        UPDATE refresh_tokens
        SET revoked_at = ${now}
        WHERE user_id = ${userId} AND revoked_at IS NULL
        RETURNING id, rotated_at
      `;
      const activeTokensCount = rtRows.filter((r) => r.rotated_at === null || r.rotated_at === undefined).length;
      const keyRows = await tx<Row[]>`
        UPDATE issued_keys
        SET revoked_at = ${now}
        WHERE user_id = ${userId} AND revoked_at IS NULL
        RETURNING litellm_token_hash
      `;
      await tx`DELETE FROM admin_sessions WHERE user_id = ${userId}`;
      const revokedKeyTokenHashes = keyRows.map((k) => String(k.litellm_token_hash));
      return {
        revokedTokens: activeTokensCount,
        revokedKeys: revokedKeyTokenHashes.length,
        revokedKeyTokenHashes,
      };
    });
  }

  async getIssuedKeyByTokenHash(litellmTokenHash: string): Promise<IssuedKey | null> {
    const rows = await this.sql<Row[]>`
      SELECT * FROM issued_keys WHERE litellm_token_hash = ${litellmTokenHash} LIMIT 1
    `;
    return rows[0] ? mapIssuedKey(rows[0]) : null;
  }

  async listIssuedKeys(filter: { user_id?: string; activeOnly?: boolean }, now: Date): Promise<IssuedKeyView[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.user_id) {
      params.push(filter.user_id);
      conditions.push(`k.user_id = $${params.length}`);
    }
    if (filter.activeOnly) {
      params.push(now);
      conditions.push(`k.revoked_at IS NULL AND k.expires_at > $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const query = `
      SELECT k.id, k.user_id, u.email AS user_email, u.name AS user_name,
             t.name AS team_name, k.family_id, k.key_alias, k.key_prefix,
             k.device_id, k.client_type, k.expires_at, k.revoked_at, k.created_at
      FROM issued_keys k
      LEFT JOIN users u ON k.user_id = u.id
      LEFT JOIN teams t ON u.team_id = t.id
      ${where}
      ORDER BY k.created_at DESC
      LIMIT 500
    `;
    const rows = await this.sql.unsafe<Row[]>(query, params);
    return rows.map((row) => {
      const expiresAt = toDate(row.expires_at);
      const revokedAt = toNullableDate(row.revoked_at);
      return {
        id: String(row.id),
        user_id: String(row.user_id),
        user_email: row.user_email ? String(row.user_email) : "unknown",
        user_name: row.user_name ? String(row.user_name) : "Unknown",
        team_name: row.team_name ? String(row.team_name) : null,
        family_id: String(row.family_id),
        key_alias: String(row.key_alias),
        key_prefix: String(row.key_prefix),
        device_id: row.device_id ? String(row.device_id) : null,
        client_type: row.client_type ? String(row.client_type) : null,
        expires_at: expiresAt.toISOString(),
        revoked_at: revokedAt ? revokedAt.toISOString() : null,
        created_at: toDate(row.created_at).toISOString(),
        active: revokedAt === null && expiresAt.getTime() > now.getTime(),
      };
    });
  }

  async createAdminSession(input: {
    id: string;
    session_hash: string;
    csrf_token: string;
    user_id: string;
    expires_at: Date;
  }): Promise<AdminSession> {
    const rows = await this.sql<Row[]>`
      INSERT INTO admin_sessions (id, session_hash, csrf_token, user_id, expires_at)
      VALUES (${input.id}, ${input.session_hash}, ${input.csrf_token}, ${input.user_id}, ${input.expires_at})
      RETURNING *
    `;
    const row = rows[0]!;
    return {
      id: String(row.id),
      session_hash: String(row.session_hash),
      csrf_token: String(row.csrf_token),
      user_id: String(row.user_id),
      expires_at: toDate(row.expires_at),
      created_at: toDate(row.created_at),
    };
  }

  async getAdminSessionByHash(sessionHash: string, now: Date): Promise<{ session: AdminSession; user: User } | null> {
    const rows = await this.sql<Row[]>`
      SELECT s.id AS s_id, s.session_hash, s.csrf_token, s.user_id, s.expires_at AS s_expires_at,
             s.created_at AS s_created_at,
             u.id, u.email, u.name, u.password_hash, u.role, u.status, u.team_id, u.default_project_id,
             u.allowed_models, u.max_budget_usd, u.rpm_limit, u.tpm_limit,
             u.last_login_at, u.created_at, u.updated_at
      FROM admin_sessions s
      JOIN users u ON s.user_id = u.id
      WHERE s.session_hash = ${sessionHash}
        AND s.expires_at > ${now}
        AND u.status = 'active'
        AND (
          u.role IN ('admin', 'manager')
          OR EXISTS (SELECT 1 FROM projects p WHERE p.manager_user_id = u.id AND p.status = 'active')
        )
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      session: {
        id: String(row.s_id),
        session_hash: String(row.session_hash),
        csrf_token: String(row.csrf_token),
        user_id: String(row.user_id),
        expires_at: toDate(row.s_expires_at),
        created_at: toDate(row.s_created_at),
      },
      user: mapUser(row),
    };
  }

  async deleteAdminSessionByHash(sessionHash: string): Promise<void> {
    await this.sql`DELETE FROM admin_sessions WHERE session_hash = ${sessionHash}`;
  }

  async insertAdminEvent(input: {
    id: string;
    actor_user_id: string | null;
    actor_email: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    details_json: Record<string, unknown>;
  }): Promise<AdminEvent> {
    const rows = await this.sql<Row[]>`
      INSERT INTO admin_events (id, actor_user_id, actor_email, action, target_type, target_id, details_json)
      VALUES (
        ${input.id},
        ${input.actor_user_id},
        ${input.actor_email},
        ${input.action},
        ${input.target_type},
        ${input.target_id},
        ${this.sql.json(input.details_json)}
      )
      RETURNING *
    `;
    const row = rows[0]!;
    return {
      id: String(row.id),
      created_at: toDate(row.created_at),
      actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
      actor_email: row.actor_email ? String(row.actor_email) : null,
      action: String(row.action),
      target_type: row.target_type ? String(row.target_type) : null,
      target_id: row.target_id ? String(row.target_id) : null,
      details_json: toJsonObject(row.details_json),
    };
  }

  async listAdminEvents(limit: number, offset: number): Promise<{ events: AdminEvent[]; total: number }> {
    const countRows = await this.sql<Row[]>`SELECT COUNT(*)::int AS total FROM admin_events`;
    const rows = await this.sql<Row[]>`
      SELECT * FROM admin_events
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    return {
      events: rows.map((row) => ({
        id: String(row.id),
        created_at: toDate(row.created_at),
        actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
        actor_email: row.actor_email ? String(row.actor_email) : null,
        action: String(row.action),
        target_type: row.target_type ? String(row.target_type) : null,
        target_id: row.target_id ? String(row.target_id) : null,
        details_json: toJsonObject(row.details_json),
      })),
      total: Number(countRows[0]?.total ?? 0),
    };
  }

  async insertMaskedIoLog(log: MaskedIoLog): Promise<void> {
    await this.sql`
      INSERT INTO masked_io_logs (
        id, created_at, trace_id, status, user_id, user_email, team_id, project_id,
        key_alias, session_id, client_type, model, prompt_tokens,
        completion_tokens, total_tokens, cost_usd, latency_ms,
        secrets_masked_count, secrets_masked_rules, input_json,
        output_json, error_message
      )
      VALUES (
        ${log.id},
        ${log.created_at},
        ${log.trace_id},
        ${log.status},
        ${log.user_id},
        ${log.user_email},
        ${log.team_id},
        ${log.project_id ?? null},
        ${log.key_alias},
        ${log.session_id},
        ${log.client_type},
        ${log.model},
        ${log.prompt_tokens},
        ${log.completion_tokens},
        ${log.total_tokens},
        ${log.cost_usd},
        ${log.latency_ms},
        ${log.secrets_masked_count},
        ${this.sql.array(log.secrets_masked_rules, "TEXT")},
        ${this.sql.json(log.input_json)},
        ${log.output_json !== null ? this.sql.json(log.output_json) : null},
        ${log.error_message}
      )
    `;
  }

  async queryMaskedIoLogs(query: MaskedIoLogQuery): Promise<{ logs: MaskedIoLog[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.user_id) {
      params.push(query.user_id);
      conditions.push(`l.user_id = $${params.length}`);
    }
    if (query.project_id) {
      params.push(query.project_id);
      conditions.push(`COALESCE(l.project_id, u.default_project_id) = $${params.length}`);
    }
    if (query.allowed_project_ids) {
      if (query.allowed_project_ids.length === 0) {
        return { logs: [], total: 0 };
      }
      const placeholders = query.allowed_project_ids.map((pid) => {
        params.push(pid);
        return `$${params.length}`;
      });
      conditions.push(`COALESCE(l.project_id, u.default_project_id) IN (${placeholders.join(", ")})`);
    }
    if (query.model) {
      params.push(query.model);
      conditions.push(`l.model = $${params.length}`);
    }
    if (query.session_id) {
      params.push(query.session_id);
      conditions.push(`l.session_id = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      conditions.push(`l.status = $${params.length}`);
    }
    if (query.q && query.q.trim().length > 0) {
      params.push(`%${query.q.trim()}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(COALESCE(l.user_email, '') ILIKE ${p} OR l.user_id ILIKE ${p} OR l.model ILIKE ${p} OR l.trace_id ILIKE ${p} OR COALESCE(l.session_id, '') ILIKE ${p} OR COALESCE(l.key_alias, '') ILIKE ${p} OR COALESCE(l.error_message, '') ILIKE ${p} OR l.input_json::text ILIKE ${p} OR COALESCE(l.output_json::text, '') ILIKE ${p})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRows = await this.sql.unsafe<Row[]>(
      `SELECT COUNT(*)::int AS total FROM masked_io_logs l LEFT JOIN users u ON u.id = l.user_id ${where}`,
      params,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const dataParams = [...params, query.limit, query.offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const rows = await this.sql.unsafe<Row[]>(
      `SELECT l.*,
              COALESCE(l.project_id, u.default_project_id) AS effective_project_id,
              CASE WHEN l.cost_usd > 0 THEN l.cost_usd
              ELSE (l.prompt_tokens::double precision / 1000000.0) * COALESCE(mp.input_cost_per_1m, 0)
                 + (l.completion_tokens::double precision / 1000000.0) * COALESCE(mp.output_cost_per_1m, 0)
              END AS effective_cost_usd
       FROM masked_io_logs l
       LEFT JOIN users u ON u.id = l.user_id
       LEFT JOIN model_pricing mp ON mp.model_name = l.model
       ${where}
       ORDER BY l.created_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      dataParams,
    );

    return {
      logs: rows.map((row) => ({
        id: String(row.id),
        created_at: toDate(row.created_at),
        trace_id: String(row.trace_id),
        status: String(row.status),
        user_id: String(row.user_id),
        user_email: row.user_email ? String(row.user_email) : null,
        team_id: row.team_id ? String(row.team_id) : null,
        project_id: row.effective_project_id ? String(row.effective_project_id) : null,
        key_alias: row.key_alias ? String(row.key_alias) : null,
        session_id: row.session_id ? String(row.session_id) : null,
        client_type: row.client_type ? String(row.client_type) : null,
        model: String(row.model),
        prompt_tokens: Number(row.prompt_tokens ?? 0),
        completion_tokens: Number(row.completion_tokens ?? 0),
        total_tokens: Number(row.total_tokens ?? 0),
        cost_usd: Number(row.effective_cost_usd ?? row.cost_usd ?? 0),
        latency_ms: Number(row.latency_ms ?? 0),
        secrets_masked_count: Number(row.secrets_masked_count ?? 0),
        secrets_masked_rules: toStringArray(row.secrets_masked_rules),
        input_json: toJsonValue(row.input_json),
        output_json: row.output_json !== null && row.output_json !== undefined ? toJsonValue(row.output_json) : null,
        error_message: row.error_message ? String(row.error_message) : null,
      })),
      total,
    };
  }

  async getStats(now: Date): Promise<StatsSummary> {
    const cutoff24h = new Date(now.getTime() - 24 * 3600 * 1000);
    const cutoff7d = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

    const [userStatsRows, teamRows, projectRows, activeSessionRows, logStatsRows] = await Promise.all([
      this.sql<Row[]>`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'active')::int AS active,
          COUNT(*) FILTER (WHERE status = 'disabled')::int AS disabled,
          COUNT(*) FILTER (WHERE role = 'admin')::int AS admins,
          COUNT(*) FILTER (WHERE role = 'manager')::int AS managers
        FROM users
      `,
      this.sql<Row[]>`SELECT COUNT(*)::int AS total FROM teams`,
      this.sql<Row[]>`SELECT COUNT(*)::int AS total FROM projects`,
      this.sql<Row[]>`
        SELECT COUNT(*)::int AS active_sessions
        FROM issued_keys
        WHERE revoked_at IS NULL AND expires_at > ${now}
      `,
      this.sql<Row[]>`
        SELECT
          COUNT(*) FILTER (WHERE l.created_at >= ${cutoff24h})::int AS requests_24h,
          COALESCE(SUM(l.total_tokens) FILTER (WHERE l.created_at >= ${cutoff24h}), 0)::bigint AS tokens_24h,
          COALESCE(SUM(
            CASE WHEN l.cost_usd > 0 THEN l.cost_usd
            ELSE (l.prompt_tokens::double precision / 1000000.0) * COALESCE(mp.input_cost_per_1m, 0)
               + (l.completion_tokens::double precision / 1000000.0) * COALESCE(mp.output_cost_per_1m, 0)
            END
          ) FILTER (WHERE l.created_at >= ${cutoff24h}), 0)::double precision AS cost_usd_24h,
          COALESCE(SUM(l.secrets_masked_count) FILTER (WHERE l.created_at >= ${cutoff24h}), 0)::bigint AS secrets_masked_24h,
          COUNT(*) FILTER (WHERE l.created_at >= ${cutoff7d})::int AS requests_7d,
          COALESCE(SUM(l.total_tokens) FILTER (WHERE l.created_at >= ${cutoff7d}), 0)::bigint AS tokens_7d,
          COALESCE(SUM(
            CASE WHEN l.cost_usd > 0 THEN l.cost_usd
            ELSE (l.prompt_tokens::double precision / 1000000.0) * COALESCE(mp.input_cost_per_1m, 0)
               + (l.completion_tokens::double precision / 1000000.0) * COALESCE(mp.output_cost_per_1m, 0)
            END
          ) FILTER (WHERE l.created_at >= ${cutoff7d}), 0)::double precision AS cost_usd_7d,
          COALESCE(SUM(l.secrets_masked_count) FILTER (WHERE l.created_at >= ${cutoff7d}), 0)::bigint AS secrets_masked_7d,
          COUNT(*)::int AS total_requests,
          COALESCE(SUM(l.total_tokens), 0)::bigint AS total_tokens,
          COALESCE(SUM(
            CASE WHEN l.cost_usd > 0 THEN l.cost_usd
            ELSE (l.prompt_tokens::double precision / 1000000.0) * COALESCE(mp.input_cost_per_1m, 0)
               + (l.completion_tokens::double precision / 1000000.0) * COALESCE(mp.output_cost_per_1m, 0)
            END
          ), 0)::double precision AS total_cost_usd,
          COALESCE(SUM(l.secrets_masked_count), 0)::bigint AS total_secrets_masked
        FROM masked_io_logs l
        LEFT JOIN model_pricing mp ON mp.model_name = l.model
      `,
    ]);

    const u = userStatsRows[0] ?? {};
    const l = logStatsRows[0] ?? {};
    return {
      users: {
        total: Number(u.total ?? 0),
        active: Number(u.active ?? 0),
        disabled: Number(u.disabled ?? 0),
        admins: Number(u.admins ?? 0),
        managers: Number(u.managers ?? 0),
      },
      teams: Number(teamRows[0]?.total ?? 0),
      projects: Number(projectRows[0]?.total ?? 0),
      active_sessions: Number(activeSessionRows[0]?.active_sessions ?? 0),
      requests_24h: Number(l.requests_24h ?? 0),
      tokens_24h: Number(l.tokens_24h ?? 0),
      cost_usd_24h: Number(l.cost_usd_24h ?? 0),
      secrets_masked_24h: Number(l.secrets_masked_24h ?? 0),
      requests_7d: Number(l.requests_7d ?? 0),
      tokens_7d: Number(l.tokens_7d ?? 0),
      cost_usd_7d: Number(l.cost_usd_7d ?? 0),
      secrets_masked_7d: Number(l.secrets_masked_7d ?? 0),
      total_requests: Number(l.total_requests ?? 0),
      total_tokens: Number(l.total_tokens ?? 0),
      total_cost_usd: Number(l.total_cost_usd ?? 0),
      total_secrets_masked: Number(l.total_secrets_masked ?? 0),
    };
  }

  async cleanupRetention(
    auditRetentionDays: number,
    now: Date,
  ): Promise<{ deletedLogs: number; deletedAuthRows: number }> {
    const logCutoff = new Date(now.getTime() - auditRetentionDays * 24 * 3600 * 1000);
    const [logsRes, oauthRes, deviceRes, csrfRes, adminRes] = await Promise.all([
      this.sql<Row[]>`DELETE FROM masked_io_logs WHERE created_at < ${logCutoff} RETURNING id`,
      this.sql<Row[]>`DELETE FROM oauth_codes WHERE expires_at < ${now} RETURNING code_hash`,
      this.sql<Row[]>`DELETE FROM device_codes WHERE expires_at < ${now} RETURNING id`,
      this.sql<Row[]>`DELETE FROM csrf_tokens WHERE expires_at < ${now} RETURNING token_hash`,
      this.sql<Row[]>`DELETE FROM admin_sessions WHERE expires_at < ${now} RETURNING id`,
    ]);
    return {
      deletedLogs: logsRes.length,
      deletedAuthRows: oauthRes.length + deviceRes.length + csrfRes.length + adminRes.length,
    };
  }
}
