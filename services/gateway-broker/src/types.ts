export type UserRole = "user" | "admin";
export type UserStatus = "active" | "disabled";
export type DeviceCodeStatus = "pending" | "approved" | "denied";
export type CsrfFlow = "oauth_login" | "device_approve";

export interface Team {
  id: string;
  name: string;
  allowed_models: string[];
  max_budget_usd: number | null;
  rpm_limit: number | null;
  tpm_limit: number | null;
  created_at: Date;
  updated_at: Date;
}

export interface User {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  team_id: string | null;
  allowed_models: string[];
  max_budget_usd: number | null;
  rpm_limit: number | null;
  tpm_limit: number | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  team_id: string | null;
  team_name: string | null;
  allowed_models: string[];
  max_budget_usd: number | null;
  rpm_limit: number | null;
  tpm_limit: number | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OAuthCode {
  code_hash: string;
  user_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: "S256";
  device_id: string | null;
  client_type: string | null;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
}

export interface DeviceCode {
  id: string;
  device_code_hash: string;
  user_code: string;
  client_id: string;
  device_id: string | null;
  client_type: string | null;
  status: DeviceCodeStatus;
  user_id: string | null;
  interval_seconds: number;
  last_polled_at: Date | null;
  decided_at: Date | null;
  expires_at: Date;
  consumed_at: Date | null;
  created_at: Date;
}

export interface RefreshToken {
  id: string;
  token_hash: string;
  family_id: string;
  parent_id: string | null;
  user_id: string;
  device_id: string | null;
  client_type: string | null;
  expires_at: Date;
  rotated_at: Date | null;
  revoked_at: Date | null;
  created_at: Date;
}

export interface IssuedKey {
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
  revoked_at: Date | null;
  created_at: Date;
}

export interface IssuedKeyView {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  team_name: string | null;
  family_id: string;
  key_alias: string;
  key_prefix: string;
  device_id: string | null;
  client_type: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  active: boolean;
}

export interface AdminSession {
  id: string;
  session_hash: string;
  csrf_token: string;
  user_id: string;
  expires_at: Date;
  created_at: Date;
}

export interface CsrfTokenRecord {
  token_hash: string;
  nonce_hash: string;
  flow: CsrfFlow;
  context_hash: string | null;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
}

export interface AdminEvent {
  id: string;
  created_at: Date;
  actor_user_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details_json: Record<string, unknown>;
}

export interface MaskedIoLog {
  id: string;
  created_at: Date;
  trace_id: string;
  status: string;
  user_id: string;
  user_email: string | null;
  team_id: string | null;
  key_alias: string | null;
  session_id: string | null;
  client_type: string | null;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  latency_ms: number;
  secrets_masked_count: number;
  secrets_masked_rules: string[];
  input_json: unknown;
  output_json: unknown | null;
  error_message: string | null;
}

export interface MaskedIoLogQuery {
  user_id?: string;
  model?: string;
  session_id?: string;
  status?: string;
  q?: string;
  limit: number;
  offset: number;
}

export interface StatsSummary {
  users: {
    total: number;
    active: number;
    disabled: number;
    admins: number;
  };
  teams: number;
  active_sessions: number;
  requests_24h: number;
  tokens_24h: number;
  cost_usd_24h: number;
  secrets_masked_24h: number;
  requests_7d: number;
  tokens_7d: number;
  cost_usd_7d: number;
  secrets_masked_7d: number;
  total_requests: number;
  total_tokens: number;
  total_cost_usd: number;
  total_secrets_masked: number;
}

export interface LiteLLMModelInfo {
  id: string;
  model_name: string;
  litellm_model: string;
  api_base: string | null;
  rpm: number | null;
  tpm: number | null;
  model_info: Record<string, unknown>;
}
