import type {
  AdminEvent,
  AdminSession,
  CsrfTokenRecord,
  DeviceCode,
  IssuedKey,
  IssuedKeyView,
  MaskedIoLog,
  MaskedIoLogQuery,
  OAuthCode,
  PublicUser,
  RefreshToken,
  StatsSummary,
  Team,
  User,
} from "../types.ts";
import {
  ConflictError,
  type ClaimRefreshResult,
  type ConsumeOAuthCodeResult,
  type CreateCsrfTokenInput,
  type CreateDeviceCodeInput,
  type CreateIssuedKeyInput,
  type CreateOAuthCodeInput,
  type CreateRefreshTokenInput,
  type CreateTeamInput,
  type CreateUserInput,
  type PollDeviceCodeResult,
  type RevokeUserResult,
  type Store,
  type UpdateTeamPatch,
  type UpdateUserPatch,
} from "./store.ts";

export class MemoryStore implements Store {
  private readonly teams = new Map<string, Team>();
  private readonly users = new Map<string, User>();
  private readonly oauthCodes = new Map<string, OAuthCode>();
  private readonly deviceCodes = new Map<string, DeviceCode>();
  private readonly refreshTokens = new Map<string, RefreshToken>();
  private readonly issuedKeys = new Map<string, IssuedKey>();
  private readonly adminSessions = new Map<string, AdminSession>();
  private readonly csrfTokens = new Map<string, CsrfTokenRecord>();
  private readonly adminEvents: AdminEvent[] = [];
  private readonly maskedIoLogs: MaskedIoLog[] = [];

  async init(): Promise<void> {}
  async close(): Promise<void> {}

  private toPublicUser(user: User): PublicUser {
    const team = user.team_id ? this.teams.get(user.team_id) ?? null : null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      team_id: user.team_id,
      team_name: team ? team.name : null,
      allowed_models: [...user.allowed_models],
      max_budget_usd: user.max_budget_usd,
      rpm_limit: user.rpm_limit,
      tpm_limit: user.tpm_limit,
      last_login_at: user.last_login_at ? user.last_login_at.toISOString() : null,
      created_at: user.created_at.toISOString(),
      updated_at: user.updated_at.toISOString(),
    };
  }

  async countAdmins(): Promise<number> {
    let count = 0;
    for (const user of this.users.values()) {
      if (user.role === "admin") count++;
    }
    return count;
  }

  async getUserById(id: string): Promise<User | null> {
    const u = this.users.get(id);
    return u ? { ...u, allowed_models: [...u.allowed_models] } : null;
  }

  async getUserByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === normalized) {
        return { ...u, allowed_models: [...u.allowed_models] };
      }
    }
    return null;
  }

  async listUsers(): Promise<PublicUser[]> {
    return Array.from(this.users.values())
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
      .map((u) => this.toPublicUser(u));
  }

  async createUser(input: CreateUserInput): Promise<PublicUser> {
    const normalizedEmail = input.email.trim().toLowerCase();
    for (const existing of this.users.values()) {
      if (existing.email === normalizedEmail) {
        throw new ConflictError("Email already exists");
      }
    }
    const now = new Date();
    const user: User = {
      id: input.id,
      email: normalizedEmail,
      name: input.name,
      password_hash: input.password_hash,
      role: input.role,
      status: input.status,
      team_id: input.team_id,
      allowed_models: [...input.allowed_models],
      max_budget_usd: input.max_budget_usd,
      rpm_limit: input.rpm_limit,
      tpm_limit: input.tpm_limit,
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    this.users.set(user.id, user);
    return this.toPublicUser(user);
  }

  async updateUser(id: string, patch: UpdateUserPatch): Promise<PublicUser | null> {
    const user = this.users.get(id);
    if (!user) return null;
    if (patch.name !== undefined) user.name = patch.name;
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.status !== undefined) user.status = patch.status;
    if (patch.team_id !== undefined) user.team_id = patch.team_id;
    if (patch.allowed_models !== undefined) user.allowed_models = [...patch.allowed_models];
    if (patch.max_budget_usd !== undefined) user.max_budget_usd = patch.max_budget_usd;
    if (patch.rpm_limit !== undefined) user.rpm_limit = patch.rpm_limit;
    if (patch.tpm_limit !== undefined) user.tpm_limit = patch.tpm_limit;
    user.updated_at = new Date();
    return this.toPublicUser(user);
  }

  async updateUserPassword(id: string, passwordHash: string): Promise<boolean> {
    const user = this.users.get(id);
    if (!user) return false;
    user.password_hash = passwordHash;
    user.updated_at = new Date();
    return true;
  }

  async updateUserLastLogin(id: string, at: Date): Promise<void> {
    const user = this.users.get(id);
    if (user) {
      user.last_login_at = at;
    }
  }

  async getTeamById(id: string): Promise<Team | null> {
    const t = this.teams.get(id);
    return t ? { ...t, allowed_models: [...t.allowed_models] } : null;
  }

  async getTeamByName(name: string): Promise<Team | null> {
    const target = name.trim().toLowerCase();
    for (const t of this.teams.values()) {
      if (t.name.toLowerCase() === target) {
        return { ...t, allowed_models: [...t.allowed_models] };
      }
    }
    return null;
  }

  async listTeams(): Promise<Team[]> {
    return Array.from(this.teams.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({ ...t, allowed_models: [...t.allowed_models] }));
  }

  async createTeam(input: CreateTeamInput): Promise<Team> {
    for (const existing of this.teams.values()) {
      if (existing.name.toLowerCase() === input.name.trim().toLowerCase()) {
        throw new ConflictError("Team name already exists");
      }
    }
    const now = new Date();
    const team: Team = {
      id: input.id,
      name: input.name.trim(),
      allowed_models: [...input.allowed_models],
      max_budget_usd: input.max_budget_usd,
      rpm_limit: input.rpm_limit,
      tpm_limit: input.tpm_limit,
      created_at: now,
      updated_at: now,
    };
    this.teams.set(team.id, team);
    return { ...team, allowed_models: [...team.allowed_models] };
  }

  async updateTeam(id: string, patch: UpdateTeamPatch): Promise<Team | null> {
    const team = this.teams.get(id);
    if (!team) return null;
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      for (const existing of this.teams.values()) {
        if (existing.id !== id && existing.name.toLowerCase() === trimmed.toLowerCase()) {
          throw new ConflictError("Team name already exists");
        }
      }
      team.name = trimmed;
    }
    if (patch.allowed_models !== undefined) team.allowed_models = [...patch.allowed_models];
    if (patch.max_budget_usd !== undefined) team.max_budget_usd = patch.max_budget_usd;
    if (patch.rpm_limit !== undefined) team.rpm_limit = patch.rpm_limit;
    if (patch.tpm_limit !== undefined) team.tpm_limit = patch.tpm_limit;
    team.updated_at = new Date();
    return { ...team, allowed_models: [...team.allowed_models] };
  }

  async createCsrfToken(input: CreateCsrfTokenInput): Promise<void> {
    this.csrfTokens.set(input.token_hash, {
      token_hash: input.token_hash,
      nonce_hash: input.nonce_hash,
      flow: input.flow,
      context_hash: input.context_hash,
      expires_at: input.expires_at,
      used_at: null,
      created_at: new Date(),
    });
  }

  async consumeCsrfToken(params: {
    tokenHash: string;
    nonceHash: string;
    flow: CsrfTokenRecord["flow"];
    contextHash: string | null;
    now: Date;
  }): Promise<boolean> {
    const rec = this.csrfTokens.get(params.tokenHash);
    if (!rec) return false;
    if (rec.used_at !== null) return false;
    if (rec.expires_at.getTime() <= params.now.getTime()) return false;
    if (rec.flow !== params.flow) return false;
    if (rec.nonce_hash !== params.nonceHash) return false;
    if (params.contextHash !== null && rec.context_hash !== params.contextHash) return false;
    rec.used_at = params.now;
    return true;
  }

  async createOAuthCode(input: CreateOAuthCodeInput): Promise<void> {
    this.oauthCodes.set(input.code_hash, {
      ...input,
      used_at: null,
      created_at: new Date(),
    });
  }

  async consumeOAuthCode(codeHash: string, now: Date): Promise<ConsumeOAuthCodeResult> {
    const rec = this.oauthCodes.get(codeHash);
    if (!rec) return { status: "not_found" };
    if (rec.used_at !== null) return { status: "already_used" };
    rec.used_at = now;
    if (rec.expires_at.getTime() <= now.getTime()) {
      return { status: "expired" };
    }
    return { status: "ok", code: { ...rec } };
  }

  async createDeviceCode(input: CreateDeviceCodeInput): Promise<DeviceCode> {
    const rec: DeviceCode = {
      ...input,
      status: "pending",
      user_id: null,
      last_polled_at: null,
      decided_at: null,
      consumed_at: null,
      created_at: new Date(),
    };
    this.deviceCodes.set(rec.id, rec);
    return { ...rec };
  }

  async getDeviceCodeByUserCode(userCode: string): Promise<DeviceCode | null> {
    for (const rec of this.deviceCodes.values()) {
      if (rec.user_code === userCode) return { ...rec };
    }
    return null;
  }

  async decideDeviceCode(params: {
    userCode: string;
    userId: string;
    action: "approve" | "deny";
    now: Date;
  }): Promise<DeviceCode | null> {
    for (const rec of this.deviceCodes.values()) {
      if (rec.user_code === params.userCode) {
        if (rec.status !== "pending" || rec.consumed_at !== null) return null;
        if (rec.expires_at.getTime() <= params.now.getTime()) return null;
        rec.status = params.action === "approve" ? "approved" : "denied";
        rec.user_id = params.userId;
        rec.decided_at = params.now;
        return { ...rec };
      }
    }
    return null;
  }

  async pollOrConsumeDeviceCode(deviceCodeHash: string, now: Date): Promise<PollDeviceCodeResult> {
    let rec: DeviceCode | undefined;
    for (const item of this.deviceCodes.values()) {
      if (item.device_code_hash === deviceCodeHash) {
        rec = item;
        break;
      }
    }
    if (!rec) return { status: "not_found" };
    if (rec.consumed_at !== null) return { status: "already_consumed" };
    if (rec.expires_at.getTime() <= now.getTime()) return { status: "expired" };
    if (rec.status === "denied") return { status: "denied" };
    if (rec.status === "pending") {
      const minGapMs = Math.max(1, rec.interval_seconds - 1) * 1000;
      const tooFast = rec.last_polled_at !== null && now.getTime() - rec.last_polled_at.getTime() < minGapMs;
      rec.last_polled_at = now;
      return tooFast ? { status: "slow_down" } : { status: "pending" };
    }
    rec.consumed_at = now;
    return { status: "approved", deviceCode: { ...rec } };
  }

  async createSessionTokens(params: {
    refreshToken: CreateRefreshTokenInput;
    issuedKey: CreateIssuedKeyInput;
  }): Promise<void> {
    const now = new Date();
    this.refreshTokens.set(params.refreshToken.id, {
      ...params.refreshToken,
      rotated_at: null,
      revoked_at: null,
      created_at: now,
    });
    this.issuedKeys.set(params.issuedKey.id, {
      ...params.issuedKey,
      revoked_at: null,
      created_at: now,
    });
  }

  private revokeFamilyKeys(familyId: string, now: Date, excludeKeyId?: string): string[] {
    const hashes: string[] = [];
    for (const key of this.issuedKeys.values()) {
      if (key.family_id === familyId && key.revoked_at === null && key.id !== excludeKeyId) {
        key.revoked_at = now;
        hashes.push(key.litellm_token_hash);
      }
    }
    return hashes;
  }

  private revokeFamilyRefreshTokens(familyId: string, now: Date): number {
    let count = 0;
    for (const rt of this.refreshTokens.values()) {
      if (rt.family_id === familyId && rt.revoked_at === null) {
        rt.revoked_at = now;
        count++;
      }
    }
    return count;
  }

  async claimRefreshTokenForRotation(tokenHash: string, now: Date): Promise<ClaimRefreshResult> {
    let target: RefreshToken | undefined;
    for (const rt of this.refreshTokens.values()) {
      if (rt.token_hash === tokenHash) {
        target = rt;
        break;
      }
    }
    if (!target) return { status: "not_found" };

    if (target.rotated_at !== null || target.revoked_at !== null) {
      this.revokeFamilyRefreshTokens(target.family_id, now);
      const revokedKeyTokenHashes = this.revokeFamilyKeys(target.family_id, now);
      return {
        status: "reuse_detected",
        familyId: target.family_id,
        userId: target.user_id,
        revokedKeyTokenHashes,
      };
    }

    const user = this.users.get(target.user_id);
    if (target.expires_at.getTime() <= now.getTime() || !user || user.status !== "active") {
      this.revokeFamilyRefreshTokens(target.family_id, now);
      const revokedKeyTokenHashes = this.revokeFamilyKeys(target.family_id, now);
      return { status: "expired_or_inactive", revokedKeyTokenHashes };
    }

    target.rotated_at = now;
    const team = user.team_id ? this.teams.get(user.team_id) ?? null : null;
    return {
      status: "ok",
      oldToken: { ...target },
      user: { ...user, allowed_models: [...user.allowed_models] },
      team: team ? { ...team, allowed_models: [...team.allowed_models] } : null,
    };
  }

  async completeRefreshRotation(params: {
    oldTokenId: string;
    familyId: string;
    newRefreshToken: CreateRefreshTokenInput;
    newIssuedKey: CreateIssuedKeyInput;
    now: Date;
  }): Promise<string[]> {
    this.refreshTokens.set(params.newRefreshToken.id, {
      ...params.newRefreshToken,
      rotated_at: null,
      revoked_at: null,
      created_at: params.now,
    });
    this.issuedKeys.set(params.newIssuedKey.id, {
      ...params.newIssuedKey,
      revoked_at: null,
      created_at: params.now,
    });
    return this.revokeFamilyKeys(params.familyId, params.now, params.newIssuedKey.id);
  }

  async revokeByRefreshTokenHash(
    tokenHash: string,
    now: Date,
  ): Promise<{ found: boolean; revokedKeyTokenHashes: string[] }> {
    for (const rt of this.refreshTokens.values()) {
      if (rt.token_hash === tokenHash) {
        this.revokeFamilyRefreshTokens(rt.family_id, now);
        const revokedKeyTokenHashes = this.revokeFamilyKeys(rt.family_id, now);
        return { found: true, revokedKeyTokenHashes };
      }
    }
    return { found: false, revokedKeyTokenHashes: [] };
  }

  async revokeIssuedKeyByTokenHash(litellmTokenHash: string, now: Date): Promise<IssuedKey | null> {
    for (const key of this.issuedKeys.values()) {
      if (key.litellm_token_hash === litellmTokenHash) {
        if (key.revoked_at === null) key.revoked_at = now;
        return { ...key };
      }
    }
    return null;
  }

  async revokeIssuedKeyById(
    id: string,
    now: Date,
  ): Promise<{ found: boolean; revokedKeyTokenHashes: string[] }> {
    const key = this.issuedKeys.get(id);
    if (!key) return { found: false, revokedKeyTokenHashes: [] };
    this.revokeFamilyRefreshTokens(key.family_id, now);
    const hashes = this.revokeFamilyKeys(key.family_id, now);
    return { found: true, revokedKeyTokenHashes: hashes };
  }

  async revokeUserAll(userId: string, now: Date): Promise<RevokeUserResult> {
    let revokedTokens = 0;
    for (const rt of this.refreshTokens.values()) {
      if (rt.user_id === userId && rt.revoked_at === null && rt.rotated_at === null) {
        rt.revoked_at = now;
        revokedTokens++;
      } else if (rt.user_id === userId && rt.revoked_at === null) {
        rt.revoked_at = now;
      }
    }
    const revokedKeyTokenHashes: string[] = [];
    for (const key of this.issuedKeys.values()) {
      if (key.user_id === userId && key.revoked_at === null) {
        key.revoked_at = now;
        revokedKeyTokenHashes.push(key.litellm_token_hash);
      }
    }
    for (const [sid, session] of this.adminSessions.entries()) {
      if (session.user_id === userId) {
        this.adminSessions.delete(sid);
      }
    }
    return {
      revokedTokens,
      revokedKeys: revokedKeyTokenHashes.length,
      revokedKeyTokenHashes,
    };
  }

  async getIssuedKeyByTokenHash(litellmTokenHash: string): Promise<IssuedKey | null> {
    for (const key of this.issuedKeys.values()) {
      if (key.litellm_token_hash === litellmTokenHash) return { ...key };
    }
    return null;
  }

  async listIssuedKeys(filter: { user_id?: string; activeOnly?: boolean }, now: Date): Promise<IssuedKeyView[]> {
    const items: IssuedKeyView[] = [];
    for (const key of this.issuedKeys.values()) {
      if (filter.user_id && key.user_id !== filter.user_id) continue;
      const active = key.revoked_at === null && key.expires_at.getTime() > now.getTime();
      if (filter.activeOnly && !active) continue;
      const user = this.users.get(key.user_id);
      const team = user?.team_id ? this.teams.get(user.team_id) ?? null : null;
      items.push({
        id: key.id,
        user_id: key.user_id,
        user_email: user?.email ?? "unknown",
        user_name: user?.name ?? "Unknown",
        team_name: team ? team.name : null,
        family_id: key.family_id,
        key_alias: key.key_alias,
        key_prefix: key.key_prefix,
        device_id: key.device_id,
        client_type: key.client_type,
        expires_at: key.expires_at.toISOString(),
        revoked_at: key.revoked_at ? key.revoked_at.toISOString() : null,
        created_at: key.created_at.toISOString(),
        active,
      });
    }
    items.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return items;
  }

  async createAdminSession(input: {
    id: string;
    session_hash: string;
    csrf_token: string;
    user_id: string;
    expires_at: Date;
  }): Promise<AdminSession> {
    const session: AdminSession = {
      ...input,
      created_at: new Date(),
    };
    this.adminSessions.set(session.id, session);
    return { ...session };
  }

  async getAdminSessionByHash(sessionHash: string, now: Date): Promise<{ session: AdminSession; user: User } | null> {
    for (const session of this.adminSessions.values()) {
      if (session.session_hash === sessionHash) {
        if (session.expires_at.getTime() <= now.getTime()) return null;
        const user = this.users.get(session.user_id);
        if (!user || user.status !== "active" || user.role !== "admin") return null;
        return {
          session: { ...session },
          user: { ...user, allowed_models: [...user.allowed_models] },
        };
      }
    }
    return null;
  }

  async deleteAdminSessionByHash(sessionHash: string): Promise<void> {
    for (const [id, session] of this.adminSessions.entries()) {
      if (session.session_hash === sessionHash) {
        this.adminSessions.delete(id);
      }
    }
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
    const event: AdminEvent = {
      ...input,
      created_at: new Date(),
    };
    this.adminEvents.unshift(event);
    return event;
  }

  async listAdminEvents(limit: number, offset: number): Promise<{ events: AdminEvent[]; total: number }> {
    return {
      events: this.adminEvents.slice(offset, offset + limit),
      total: this.adminEvents.length,
    };
  }

  async insertMaskedIoLog(log: MaskedIoLog): Promise<void> {
    this.maskedIoLogs.push({ ...log, secrets_masked_rules: [...log.secrets_masked_rules] });
  }

  async queryMaskedIoLogs(query: MaskedIoLogQuery): Promise<{ logs: MaskedIoLog[]; total: number }> {
    const needle = query.q?.trim().toLowerCase() ?? "";
    const filtered = this.maskedIoLogs
      .filter((row) => {
        if (query.user_id && row.user_id !== query.user_id) return false;
        if (query.model && row.model !== query.model) return false;
        if (query.session_id && row.session_id !== query.session_id) return false;
        if (query.status && row.status !== query.status) return false;
        if (needle) {
          const hay = [
            row.user_email ?? "",
            row.user_id,
            row.model,
            row.trace_id,
            row.session_id ?? "",
            row.key_alias ?? "",
            row.error_message ?? "",
            JSON.stringify(row.input_json),
            row.output_json ? JSON.stringify(row.output_json) : "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

    return {
      logs: filtered.slice(query.offset, query.offset + query.limit),
      total: filtered.length,
    };
  }

  async getStats(now: Date): Promise<StatsSummary> {
    let activeUsers = 0;
    let disabledUsers = 0;
    let adminUsers = 0;
    for (const user of this.users.values()) {
      if (user.status === "active") activeUsers++;
      else disabledUsers++;
      if (user.role === "admin") adminUsers++;
    }

    let activeSessions = 0;
    for (const key of this.issuedKeys.values()) {
      if (key.revoked_at === null && key.expires_at.getTime() > now.getTime()) {
        activeSessions++;
      }
    }

    const cutoff24h = now.getTime() - 24 * 3600 * 1000;
    const cutoff7d = now.getTime() - 7 * 24 * 3600 * 1000;
    let requests24h = 0;
    let tokens24h = 0;
    let cost24h = 0;
    let masked24h = 0;
    let requests7d = 0;
    let tokens7d = 0;
    let cost7d = 0;
    let masked7d = 0;
    let totalTokens = 0;
    let totalCost = 0;
    let totalMasked = 0;

    for (const log of this.maskedIoLogs) {
      const ts = log.created_at.getTime();
      totalTokens += log.total_tokens;
      totalCost += log.cost_usd;
      totalMasked += log.secrets_masked_count;
      if (ts >= cutoff7d) {
        requests7d++;
        tokens7d += log.total_tokens;
        cost7d += log.cost_usd;
        masked7d += log.secrets_masked_count;
      }
      if (ts >= cutoff24h) {
        requests24h++;
        tokens24h += log.total_tokens;
        cost24h += log.cost_usd;
        masked24h += log.secrets_masked_count;
      }
    }

    return {
      users: {
        total: this.users.size,
        active: activeUsers,
        disabled: disabledUsers,
        admins: adminUsers,
      },
      teams: this.teams.size,
      active_sessions: activeSessions,
      requests_24h: requests24h,
      tokens_24h: tokens24h,
      cost_usd_24h: cost24h,
      secrets_masked_24h: masked24h,
      requests_7d: requests7d,
      tokens_7d: tokens7d,
      cost_usd_7d: cost7d,
      secrets_masked_7d: masked7d,
      total_requests: this.maskedIoLogs.length,
      total_tokens: totalTokens,
      total_cost_usd: totalCost,
      total_secrets_masked: totalMasked,
    };
  }

  async cleanupRetention(
    auditRetentionDays: number,
    now: Date,
  ): Promise<{ deletedLogs: number; deletedAuthRows: number }> {
    const logCutoff = now.getTime() - auditRetentionDays * 24 * 3600 * 1000;
    let deletedLogs = 0;
    for (let i = this.maskedIoLogs.length - 1; i >= 0; i--) {
      if (this.maskedIoLogs[i]!.created_at.getTime() < logCutoff) {
        this.maskedIoLogs.splice(i, 1);
        deletedLogs++;
      }
    }

    let deletedAuthRows = 0;
    const nowMs = now.getTime();
    for (const [k, v] of this.oauthCodes.entries()) {
      if (v.expires_at.getTime() < nowMs) {
        this.oauthCodes.delete(k);
        deletedAuthRows++;
      }
    }
    for (const [k, v] of this.deviceCodes.entries()) {
      if (v.expires_at.getTime() < nowMs) {
        this.deviceCodes.delete(k);
        deletedAuthRows++;
      }
    }
    for (const [k, v] of this.csrfTokens.entries()) {
      if (v.expires_at.getTime() < nowMs) {
        this.csrfTokens.delete(k);
        deletedAuthRows++;
      }
    }
    for (const [k, v] of this.adminSessions.entries()) {
      if (v.expires_at.getTime() < nowMs) {
        this.adminSessions.delete(k);
        deletedAuthRows++;
      }
    }

    return { deletedLogs, deletedAuthRows };
  }
}
