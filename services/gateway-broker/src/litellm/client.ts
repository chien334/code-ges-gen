import type { LiteLLMModelInfo } from "../types.ts";

export interface GenerateKeyInput {
  user_id: string;
  key_alias: string;
  duration: string;
  models?: string[];
  max_budget?: number;
  rpm_limit?: number;
  tpm_limit?: number;
  team_id?: string;
  metadata: Record<string, unknown>;
}

export interface GenerateKeyResult {
  key: string;
  token: string;
  expires: string | null;
}

export interface KeyInfoResult {
  token: string | null;
  user_id: string | null;
  expires: string | null;
  max_budget: number | null;
  spend: number;
  models: string[];
  metadata: Record<string, unknown>;
}

export interface AddModelInput {
  model_name: string;
  litellm_model: string;
  api_base: string;
  api_key?: string;
  rpm?: number | null;
  tpm?: number | null;
  model_info?: Record<string, unknown>;
}

export interface LiteLLMClient {
  checkHealth(): Promise<"ok" | "degraded">;
  ensureUser(user: { id: string; email: string; name: string }): Promise<void>;
  ensureTeam(team: {
    id: string;
    name: string;
    allowed_models: string[];
    max_budget_usd: number | null;
    rpm_limit: number | null;
    tpm_limit: number | null;
  }): Promise<void>;
  generateKey(input: GenerateKeyInput): Promise<GenerateKeyResult>;
  deleteKeys(tokenHashes: string[]): Promise<void>;
  getKeyInfo(key: string): Promise<KeyInfoResult | null>;
  listModels(): Promise<LiteLLMModelInfo[]>;
  addModel(input: AddModelInput): Promise<LiteLLMModelInfo>;
  deleteModel(id: string): Promise<void>;
}

export class HttpLiteLLMClient implements LiteLLMClient {
  private readonly baseUrl: string;
  private readonly masterKey: string;

  constructor(baseUrl: string, masterKey: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.masterKey = masterKey;
  }

  private authHeaders(contentType = true): Record<string, string> {
    const headers: Record<string, string> = {};
    if (this.masterKey) {
      headers.Authorization = `Bearer ${this.masterKey}`;
    }
    if (contentType) {
      headers["Content-Type"] = "application/json";
    }
    return headers;
  }

  async checkHealth(): Promise<"ok" | "degraded"> {
    const endpoints = ["/health/readiness", "/health/liveliness"];
    for (const path of endpoints) {
      try {
        const res = await fetch(`${this.baseUrl}${path}`, {
          method: "GET",
          headers: this.authHeaders(false),
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) return "ok";
      } catch {
        // try next endpoint or return degraded
      }
    }
    return "degraded";
  }

  async ensureUser(user: { id: string; email: string; name: string }): Promise<void> {
    try {
      const res = await fetch(`${this.baseUrl}/user/new`, {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify({
          user_id: user.id,
          user_email: user.email,
          user_alias: user.name,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok && res.status !== 400 && res.status !== 409) {
        const text = await res.text().catch(() => "");
        if (!text.toLowerCase().includes("already")) {
          console.warn(`LiteLLM /user/new returned ${res.status}`);
        }
      }
    } catch {
      // Non-fatal: /key/generate handles user association or fails directly
    }
  }

  async ensureTeam(team: {
    id: string;
    name: string;
    allowed_models: string[];
    max_budget_usd: number | null;
    rpm_limit: number | null;
    tpm_limit: number | null;
  }): Promise<void> {
    try {
      const payload: Record<string, unknown> = {
        team_id: team.id,
        team_alias: team.name,
      };
      if (team.allowed_models.length > 0) payload.models = team.allowed_models;
      if (team.max_budget_usd !== null) payload.max_budget = team.max_budget_usd;
      if (team.rpm_limit !== null) payload.rpm_limit = team.rpm_limit;
      if (team.tpm_limit !== null) payload.tpm_limit = team.tpm_limit;

      const res = await fetch(`${this.baseUrl}/team/new`, {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok && res.status !== 400 && res.status !== 409) {
        const text = await res.text().catch(() => "");
        if (!text.toLowerCase().includes("already")) {
          console.warn(`LiteLLM /team/new returned ${res.status}`);
        }
      }
    } catch {
      // Non-fatal best-effort team sync
    }
  }

  async generateKey(input: GenerateKeyInput): Promise<GenerateKeyResult> {
    const res = await fetch(`${this.baseUrl}/key/generate`, {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`LiteLLM /key/generate failed (${res.status}): ${detail.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      key?: string;
      token?: string;
      expires?: string | null;
    };
    if (!data.key || !data.token) {
      throw new Error("LiteLLM /key/generate returned incomplete response");
    }
    return {
      key: data.key,
      token: data.token,
      expires: data.expires ?? null,
    };
  }

  async deleteKeys(tokenHashes: string[]): Promise<void> {
    if (tokenHashes.length === 0) return;
    try {
      await fetch(`${this.baseUrl}/key/delete`, {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify({ keys: tokenHashes }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Best-effort cleanup
    }
  }

  async getKeyInfo(key: string): Promise<KeyInfoResult | null> {
    try {
      const res = await fetch(`${this.baseUrl}/key/info?key=${encodeURIComponent(key)}`, {
        method: "GET",
        headers: this.authHeaders(false),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        key?: string;
        info?: {
          token?: string;
          user_id?: string;
          expires?: string | null;
          max_budget?: number | null;
          spend?: number | null;
          models?: string[];
          metadata?: Record<string, unknown>;
        };
        token?: string;
        user_id?: string;
        expires?: string | null;
        max_budget?: number | null;
        spend?: number | null;
        models?: string[];
        metadata?: Record<string, unknown>;
      };
      const info = body.info ?? body;
      return {
        token: info.token ?? body.key ?? null,
        user_id: info.user_id ?? null,
        expires: info.expires ?? null,
        max_budget: typeof info.max_budget === "number" ? info.max_budget : null,
        spend: typeof info.spend === "number" ? info.spend : 0,
        models: Array.isArray(info.models) ? info.models : [],
        metadata: info.metadata && typeof info.metadata === "object" ? info.metadata : {},
      };
    } catch {
      return null;
    }
  }

  async listModels(): Promise<LiteLLMModelInfo[]> {
    try {
      const res = await fetch(`${this.baseUrl}/model/info`, {
        method: "GET",
        headers: this.authHeaders(false),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const payload = (await res.json()) as {
        data?: Array<{
          model_name?: string;
          litellm_params?: {
            model?: string;
            api_base?: string;
            rpm?: number;
            tpm?: number;
          };
          model_info?: Record<string, unknown> & { id?: string };
        }>;
      };
      if (!Array.isArray(payload.data)) return [];
      return payload.data
        .filter((item) => typeof item.model_name === "string" && item.model_name.length > 0)
        .map((item) => {
          const info = item.model_info ?? {};
          const modelName = item.model_name!;
          const id = typeof info.id === "string" && info.id.length > 0 ? info.id : modelName;
          return {
            id,
            model_name: modelName,
            litellm_model: item.litellm_params?.model ?? modelName,
            api_base: item.litellm_params?.api_base ?? null,
            rpm: typeof item.litellm_params?.rpm === "number" ? item.litellm_params.rpm : null,
            tpm: typeof item.litellm_params?.tpm === "number" ? item.litellm_params.tpm : null,
            model_info: info,
          };
        });
    } catch {
      return [];
    }
  }

  async addModel(input: AddModelInput): Promise<LiteLLMModelInfo> {
    const litellmParams: Record<string, unknown> = {
      model: input.litellm_model,
      api_base: input.api_base,
    };
    if (input.api_key) litellmParams.api_key = input.api_key;
    if (input.rpm !== undefined && input.rpm !== null) litellmParams.rpm = input.rpm;
    if (input.tpm !== undefined && input.tpm !== null) litellmParams.tpm = input.tpm;

    const res = await fetch(`${this.baseUrl}/model/new`, {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({
        model_name: input.model_name,
        litellm_params: litellmParams,
        ...(input.model_info ? { model_info: input.model_info } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`LiteLLM /model/new failed (${res.status}): ${detail.slice(0, 200)}`);
    }
    const created = (await res.json().catch(() => ({}))) as {
      model_id?: string;
      model_info?: Record<string, unknown> & { id?: string };
    };
    const id = created.model_id ?? created.model_info?.id ?? input.model_name;
    return {
      id,
      model_name: input.model_name,
      litellm_model: input.litellm_model,
      api_base: input.api_base,
      rpm: input.rpm ?? null,
      tpm: input.tpm ?? null,
      model_info: created.model_info ?? { id },
    };
  }

  async deleteModel(id: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/model/delete`, {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`LiteLLM /model/delete failed (${res.status}): ${detail.slice(0, 200)}`);
    }
  }
}
