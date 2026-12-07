import type {
  AdminEvent,
  AdminSession,
  AnalyticsOverview,
  CsrfFlow,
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
  ProjectStatus,
  PublicUser,
  RefreshToken,
  StatsSummary,
  Team,
  User,
  UserRole,
  UserStatus,
} from "../types.ts";

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

export interface CreateUserInput {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  team_id: string | null;
  default_project_id?: string | null;
  allowed_models: string[];
  max_budget_usd: number | null;
  rpm_limit: number | null;
  tpm_limit: number | null;
}

export interface UpdateUserPatch {
  name?: string;
  role?: UserRole;
  status?: UserStatus;
  team_id?: string | null;
  default_project_id?: string | null;
  allowed_models?: string[];
  max_budget_usd?: number | null;
  rpm_limit?: number | null;
  tpm_limit?: number | null;
}

export interface CreateTeamInput {
  id: string;
  name: string;
  allowed_models: string[];
  max_budget_usd: number | null;
  rpm_limit: number | null;
  tpm_limit: number | null;
}

export interface UpdateTeamPatch {
  name?: string;
  allowed_models?: string[];
  max_budget_usd?: number | null;
  rpm_limit?: number | null;
  tpm_limit?: number | null;
}

export interface CreateProjectInput {
  id: string;
  code: string;
  name: string;
  description: string;
  manager_user_id: string | null;
  status: ProjectStatus;
  budget_usd: number | null;
  allowed_models: string[];
  member_user_ids?: string[];
}

export interface UpdateProjectPatch {
  code?: string;
  name?: string;
  description?: string;
  manager_user_id?: string | null;
  status?: ProjectStatus;
  budget_usd?: number | null;
  allowed_models?: string[];
}

export interface CreateCsrfTokenInput {
  token_hash: string;
  nonce_hash: string;
  flow: CsrfFlow;
  context_hash: string | null;
  expires_at: Date;
}

export interface CreateOAuthCodeInput {
  code_hash: string;
  user_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: "S256";
  device_id: string | null;
  client_type: string | null;
  expires_at: Date;
}

export type ConsumeOAuthCodeResult =
  | { status: "ok"; code: OAuthCode }
  | { status: "not_found" }
  | { status: "already_used" }
  | { status: "expired" };

export interface CreateDeviceCodeInput {
  id: string;
  device_code_hash: string;
  user_code: string;
  client_id: string;
  device_id: string | null;
  client_type: string | null;
  interval_seconds: number;
  expires_at: Date;
}

export type PollDeviceCodeResult =
  | { status: "not_found" }
  | { status: "already_consumed" }
  | { status: "expired" }
  | { status: "denied" }
  | { status: "slow_down" }
  | { status: "pending" }
  | { status: "approved"; deviceCode: DeviceCode };

export interface CreateRefreshTokenInput {
  id: string;
  token_hash: string;
  family_id: string;
  parent_id: string | null;
  user_id: string;
  device_id: string | null;
  client_type: string | null;
  expires_at: Date;
}

export interface CreateIssuedKeyInput {
  id: string;
  user_id: string;
  family_id: string;
  refresh_token_id: string | null;
  litellm_token_hash: string;
  key_alias: string;
  key_prefix: string;
  device_id: string | null;
  client_type: string | null;
  expires_at: Date;
}

export type ClaimRefreshResult =
  | { status: "not_found" }
  | {
      status: "reuse_detected";
      familyId: string;
      userId: string;
      revokedKeyTokenHashes: string[];
    }
  | { status: "expired_or_inactive"; revokedKeyTokenHashes: string[] }
  | { status: "ok"; oldToken: RefreshToken; user: User; team: Team | null };

export interface RevokeUserResult {
  revokedTokens: number;
  revokedKeys: number;
  revokedKeyTokenHashes: string[];
}

export interface Store {
  init(): Promise<void>;
  close(): Promise<void>;

  // Users
  countAdmins(): Promise<number>;
  getUserById(id: string): Promise<User | null>;
  getUserByEmail(email: string): Promise<User | null>;
  listUsers(): Promise<PublicUser[]>;
  createUser(input: CreateUserInput): Promise<PublicUser>;
  updateUser(id: string, patch: UpdateUserPatch): Promise<PublicUser | null>;
  updateUserPassword(id: string, passwordHash: string): Promise<boolean>;
  updateUserLastLogin(id: string, at: Date): Promise<void>;

  // Teams
  getTeamById(id: string): Promise<Team | null>;
  getTeamByName(name: string): Promise<Team | null>;
  listTeams(): Promise<Team[]>;
  createTeam(input: CreateTeamInput): Promise<Team>;
  updateTeam(id: string, patch: UpdateTeamPatch): Promise<Team | null>;

  // Projects & Cost Analytics
  listUserDirectory(): Promise<DirectoryUser[]>;
  listManagedProjectIds(userId: string): Promise<string[]>;
  getPrimaryProjectForUser(userId: string): Promise<Project | null>;
  getProjectById(id: string): Promise<Project | null>;
  listProjectsWithCost(opts: { managerUserId?: string; days: number; now: Date }): Promise<ProjectCostSummary[]>;
  createProject(input: CreateProjectInput): Promise<Project>;
  updateProject(id: string, patch: UpdateProjectPatch): Promise<Project | null>;
  deleteProject(id: string): Promise<boolean>;
  addProjectMember(projectId: string, userId: string, setAsDefaultIfUnset?: boolean): Promise<boolean>;
  removeProjectMember(projectId: string, userId: string): Promise<boolean>;
  getProjectDetailAnalytics(opts: { projectId: string; days: number; now: Date }): Promise<ProjectDetailAnalytics | null>;
  getAnalyticsOverview(opts: { managerUserId?: string; days: number; now: Date }): Promise<AnalyticsOverview>;

  // Model Pricing
  listModelPricing(): Promise<ModelPricing[]>;
  upsertModelPricing(input: { model_name: string; input_cost_per_1m: number; output_cost_per_1m: number }): Promise<ModelPricing>;
  deleteModelPricing(modelName: string): Promise<boolean>;

  // CSRF
  createCsrfToken(input: CreateCsrfTokenInput): Promise<void>;
  consumeCsrfToken(params: {
    tokenHash: string;
    nonceHash: string;
    flow: CsrfFlow;
    contextHash: string | null;
    now: Date;
  }): Promise<boolean>;

  // OAuth Codes
  createOAuthCode(input: CreateOAuthCodeInput): Promise<void>;
  consumeOAuthCode(codeHash: string, now: Date): Promise<ConsumeOAuthCodeResult>;

  // Device Codes
  createDeviceCode(input: CreateDeviceCodeInput): Promise<DeviceCode>;
  getDeviceCodeByUserCode(userCode: string): Promise<DeviceCode | null>;
  decideDeviceCode(params: {
    userCode: string;
    userId: string;
    action: "approve" | "deny";
    now: Date;
  }): Promise<DeviceCode | null>;
  pollOrConsumeDeviceCode(deviceCodeHash: string, now: Date): Promise<PollDeviceCodeResult>;

  // Refresh Tokens & Issued Keys
  createSessionTokens(params: {
    refreshToken: CreateRefreshTokenInput;
    issuedKey: CreateIssuedKeyInput;
  }): Promise<void>;
  claimRefreshTokenForRotation(tokenHash: string, now: Date): Promise<ClaimRefreshResult>;
  completeRefreshRotation(params: {
    oldTokenId: string;
    familyId: string;
    newRefreshToken: CreateRefreshTokenInput;
    newIssuedKey: CreateIssuedKeyInput;
    now: Date;
  }): Promise<string[]>;
  revokeByRefreshTokenHash(tokenHash: string, now: Date): Promise<{ found: boolean; revokedKeyTokenHashes: string[] }>;
  revokeIssuedKeyByTokenHash(litellmTokenHash: string, now: Date): Promise<IssuedKey | null>;
  revokeIssuedKeyById(id: string, now: Date): Promise<{ found: boolean; revokedKeyTokenHashes: string[] }>;
  revokeUserAll(userId: string, now: Date): Promise<RevokeUserResult>;
  getIssuedKeyByTokenHash(litellmTokenHash: string): Promise<IssuedKey | null>;
  listIssuedKeys(filter: { user_id?: string; activeOnly?: boolean }, now: Date): Promise<IssuedKeyView[]>;

  // Admin Sessions
  createAdminSession(input: {
    id: string;
    session_hash: string;
    csrf_token: string;
    user_id: string;
    expires_at: Date;
  }): Promise<AdminSession>;
  getAdminSessionByHash(sessionHash: string, now: Date): Promise<{ session: AdminSession; user: User } | null>;
  deleteAdminSessionByHash(sessionHash: string): Promise<void>;

  // Admin Events
  insertAdminEvent(input: {
    id: string;
    actor_user_id: string | null;
    actor_email: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    details_json: Record<string, unknown>;
  }): Promise<AdminEvent>;
  listAdminEvents(limit: number, offset: number): Promise<{ events: AdminEvent[]; total: number }>;

  // Masked I/O Logs & Stats & Retention
  insertMaskedIoLog(log: MaskedIoLog): Promise<void>;
  queryMaskedIoLogs(query: MaskedIoLogQuery): Promise<{ logs: MaskedIoLog[]; total: number }>;
  getStats(now: Date): Promise<StatsSummary>;
  cleanupRetention(auditRetentionDays: number, now: Date): Promise<{ deletedLogs: number; deletedAuthRows: number }>;
}
