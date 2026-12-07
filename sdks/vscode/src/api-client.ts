import * as http from "node:http";
import * as https from "node:https";
import {
  DisposableLike,
  redactSecretsFromText,
  validateServerUrl,
} from "./server.js";
import type { GatewayAuthReason, GatewayStatus, SseConnectionState } from "./workbench-types.js";

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const DIFF_REQUEST_TIMEOUT_MS = 60_000;
export const LONG_REQUEST_TIMEOUT_MS = 120_000;
const DEFAULT_SSE_MIN_BACKOFF_MS = 500;
const DEFAULT_SSE_MAX_BACKOFF_MS = 8_000;
const MAX_ERROR_BODY_BYTES = 8 * 1024;
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

export interface CodeVistaApiClientOptions {
  readonly baseUrl?: string;
  readonly getBaseUrl?: () => string | undefined;
  readonly allowedHosts?: readonly string[];
  readonly getAllowedHosts?: () => readonly string[];
  readonly getAuthHeader?: () => string | undefined;
  readonly requestTimeoutMs?: number;
  readonly sseReconnectMinMs?: number;
  readonly sseReconnectMaxMs?: number;
}

export interface GatewayAuthRequiredDetail {
  readonly _tag: "GatewayAuthRequiredError";
  readonly reason: GatewayAuthReason;
  readonly message: string;
  readonly brokerUrl?: string;
}

export interface GatewayLogoutResult {
  readonly revoked: boolean;
  readonly removed: number;
}

export class CodeVistaApiError extends Error {
  public readonly statusCode: number;
  public readonly path: string;
  public readonly detail?: string;
  public readonly gatewayAuthRequired?: GatewayAuthRequiredDetail;

  constructor(
    statusCode: number,
    path: string,
    message: string,
    detail?: string,
    gatewayAuthRequired?: GatewayAuthRequiredDetail,
  ) {
    super(message);
    this.name = "CodeVistaApiError";
    this.statusCode = statusCode;
    this.path = path;
    this.detail = detail;
    this.gatewayAuthRequired = gatewayAuthRequired;
  }
}

export function parseGatewayAuthRequiredPayload(rawText: string): GatewayAuthRequiredDetail | undefined {
  if (!rawText.trim()) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!isRecord(parsed) || parsed._tag !== "GatewayAuthRequiredError") {
      return undefined;
    }
    const reason = parsed.reason;
    if (
      reason !== "not_signed_in" &&
      reason !== "expired" &&
      reason !== "revoked" &&
      reason !== "unreachable"
    ) {
      return undefined;
    }
    const message =
      typeof parsed.message === "string" && parsed.message.trim()
        ? parsed.message
        : "CodeVista Gateway authentication required.";
    const brokerUrl = typeof parsed.brokerUrl === "string" && parsed.brokerUrl.trim() ? parsed.brokerUrl : undefined;
    return {
      _tag: "GatewayAuthRequiredError",
      reason,
      message,
      ...(brokerUrl ? { brokerUrl } : {}),
    };
  } catch {
    return undefined;
  }
}

export function isGatewayAuthRequiredError(
  error: unknown,
): error is CodeVistaApiError & { readonly gatewayAuthRequired: GatewayAuthRequiredDetail } {
  if (!(error instanceof CodeVistaApiError)) {
    return false;
  }
  if (error.gatewayAuthRequired) {
    return true;
  }
  if (error.statusCode === 401 && error.detail) {
    return parseGatewayAuthRequiredPayload(error.detail) !== undefined;
  }
  return false;
}

export interface RawServerInfo {
  readonly version: string;
  readonly pid: number;
  readonly hostname?: string;
  readonly urls?: readonly string[];
  readonly paths?: { readonly tmp?: string };
  readonly capabilities?: { readonly persistentPty?: boolean };
}

export interface RawModelRef {
  readonly id: string;
  readonly providerID: string;
  readonly variant?: string;
}

export interface RawTokenUsage {
  readonly input: number;
  readonly output: number;
  readonly reasoning: number;
  readonly cache?: {
    readonly read: number;
    readonly write: number;
  };
}

export interface RawFileDiff {
  readonly file: string;
  readonly patch: string;
  readonly additions: number;
  readonly deletions: number;
  readonly status: "added" | "deleted" | "modified";
  readonly more?: boolean;
}

export interface RawSessionInfo {
  readonly id: string;
  readonly parentID?: string;
  readonly projectID?: string;
  readonly agent?: string;
  readonly model?: RawModelRef;
  readonly cost?: number;
  readonly tokens?: RawTokenUsage;
  readonly outcome?: "succeeded" | "failed" | "interrupted";
  readonly time?: {
    readonly created: number;
    readonly updated: number;
    readonly busy?: number;
    readonly idle?: number;
    readonly viewed?: number;
    readonly archived?: number;
  };
  readonly title?: string;
  readonly location?: { readonly directory: string };
  readonly metadata?: Record<string, unknown>;
  readonly revert?: {
    readonly messageID: string;
    readonly partID?: string;
    readonly snapshot?: string;
    readonly files?: readonly RawFileDiff[];
  };
}

export type RawSessionMessage = Record<string, unknown> & {
  readonly id?: string;
  readonly type?: string;
};

export interface RawAgentInfo {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly mode: "subagent" | "primary" | "all";
  readonly hidden?: boolean;
  readonly color?: string;
  readonly model?: RawModelRef;
  readonly permissions?: readonly {
    readonly action: string;
    readonly resource: string;
    readonly effect: string;
  }[];
}

export interface RawModelInfo {
  readonly id: string;
  readonly modelID: string;
  readonly providerID: string;
  readonly name: string;
  readonly status?: string;
  readonly enabled?: boolean;
  readonly type?: string;
  readonly limit?: {
    readonly context?: number;
    readonly input?: number;
    readonly output?: number;
  };
}

export interface RawProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly activation?: string;
  readonly package?: string;
}

export interface RawCommandInfo {
  readonly name: string;
  readonly description?: string;
}

export interface RawSkillInfo {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly autoinvoke?: boolean;
  readonly path: string;
  readonly content?: string;
}

export interface RawMcpServer {
  readonly name: string;
  readonly title?: string;
  readonly status:
    | { readonly status: "connected" }
    | { readonly status: "pending" }
    | { readonly status: "disabled" }
    | { readonly status: "failed"; readonly error: string }
    | { readonly status: "needs_auth"; readonly error: string };
  readonly integrationID?: string;
}

export interface RawPermissionRequest {
  readonly id: string;
  readonly sessionID: string;
  readonly action: string;
  readonly resources: readonly string[];
  readonly save?: readonly string[];
  readonly metadata?: Record<string, unknown>;
  readonly message?: string;
}

export interface RawFormOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
}

export interface RawFormField {
  readonly key: string;
  readonly type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external";
  readonly title?: string;
  readonly description?: string;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly options?: readonly RawFormOption[];
  readonly url?: string;
}

export interface RawFormInfo {
  readonly id: string;
  readonly sessionID: string;
  readonly title: string;
  readonly metadata?: Record<string, unknown>;
  readonly fields: readonly RawFormField[];
}

export interface RawVcsInfo {
  readonly provider?: string;
  readonly branch: {
    readonly current?: string;
    readonly default?: string;
  };
}

export interface RawVcsFileStatus {
  readonly file: string;
  readonly additions: number;
  readonly deletions: number;
  readonly status: "added" | "deleted" | "modified";
}

export interface RawFsEntry {
  readonly path: string;
  readonly type: "file" | "directory";
}

export interface RawArtifactInfo {
  readonly id: string;
  readonly provider: string;
  readonly sessionID?: string;
  readonly title: string;
  readonly entry: string;
  readonly url: string;
  readonly time?: {
    readonly created: number;
    readonly updated: number;
  };
}

export interface RawArtifactContent {
  readonly info: RawArtifactInfo;
  readonly files: Readonly<Record<string, string>>;
}

export interface RawAutomationTrigger {
  readonly type: "at" | "every" | "cron" | "event";
  readonly at?: string;
  readonly every?: string;
  readonly cron?: string;
  readonly server?: string;
  readonly event?: string;
  readonly tz?: string;
}

export interface RawAutomationInfo {
  readonly id: string;
  readonly name: string;
  readonly projectID: string;
  readonly sessionID?: string;
  readonly directory: string;
  readonly trigger: RawAutomationTrigger;
  readonly tz: string;
  readonly action: {
    readonly type: string;
    readonly prompt?: string;
    readonly command?: string;
  };
  readonly status: "active" | "paused" | "done" | string;
  readonly nextDueAt?: number;
  readonly runCount: number;
  readonly lastRunAt?: number;
  readonly lastOutcome?: string;
  readonly time?: {
    readonly created: number;
    readonly updated: number;
  };
}

export interface RawJobInfo {
  readonly id: string;
  readonly kind: "shell" | "subagent" | "image" | "video" | "codemode" | string;
  readonly sessionID: string;
  readonly status: string;
  readonly title?: string;
  readonly time?: {
    readonly started: number;
    readonly completed?: number;
  };
  readonly childSessionID?: string;
  readonly agent?: string;
  readonly command?: string;
  readonly description?: string;
}

export interface RawSessionStats {
  readonly sessions: number;
  readonly subagents: number;
  readonly prompts: number;
  readonly steps: number;
  readonly activeDays: number;
  readonly streak?: number;
  readonly tokens?: RawTokenUsage;
  readonly cost?: number;
}

export interface RawConfigEntry {
  readonly type: "document" | "directory";
  readonly path?: string;
  readonly info?: Record<string, unknown>;
}

export interface RawIntegrationMethod {
  readonly id?: string;
  readonly type: "oauth" | "command" | "key" | "external" | "env" | string;
  readonly label?: string;
}

export interface RawIntegrationInfo {
  readonly id: string;
  readonly name: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly methods: readonly RawIntegrationMethod[];
  readonly connections: readonly Readonly<Record<string, unknown>>[];
}

export interface RawIntegrationAttempt {
  readonly attemptID: string;
  readonly url: string;
  readonly instructions: string;
  readonly mode: "auto" | "code";
  readonly paste?: true;
  readonly time: {
    readonly created: number;
    readonly expires: number;
  };
}

export interface RawIntegrationAttemptStatus {
  readonly status: "pending" | "complete" | "failed" | "expired";
  readonly message?: string;
  readonly time: {
    readonly created: number;
    readonly expires: number;
  };
}

export interface PromptFileAttachmentInput {
  readonly uri: string;
  readonly source?: { readonly type: "inline" } | { readonly type: "uri"; readonly uri: string };
  readonly name?: string;
  readonly description?: string;
  readonly mention?: { readonly start: number; readonly end: number; readonly text: string };
}

export interface PromptAgentAttachmentInput {
  readonly name: string;
  readonly mention?: { readonly start: number; readonly end: number; readonly text: string };
}

export interface PromptSkillAttachmentInput {
  readonly id: string;
  readonly mention?: { readonly start: number; readonly end: number; readonly text: string };
}

export interface SendPromptInput {
  readonly id?: string;
  readonly text: string;
  readonly files?: readonly PromptFileAttachmentInput[];
  readonly agents?: readonly PromptAgentAttachmentInput[];
  readonly skills?: readonly PromptSkillAttachmentInput[];
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly delivery?: string;
  readonly resume?: boolean;
}

export interface RunCommandInput {
  readonly name: string;
  readonly text: string;
  readonly files?: readonly PromptFileAttachmentInput[];
  readonly agents?: readonly PromptAgentAttachmentInput[];
  readonly skills?: readonly PromptSkillAttachmentInput[];
  readonly delivery?: string;
}

export interface AutomationCreateInput {
  readonly sessionID?: string;
  readonly directory?: string;
  readonly name: string;
  readonly trigger: RawAutomationTrigger;
  readonly action:
    | {
        readonly type: "prompt";
        readonly prompt: string;
        readonly to?: { readonly session: string } | { readonly subagent: string };
      }
    | { readonly type: "code"; readonly code: string; readonly args?: unknown }
    | { readonly type: "shell"; readonly command: string };
  readonly expires?: string;
}

export interface CodeVistaServerEvent {
  readonly id?: string;
  readonly eventName?: string;
  readonly retryMs?: number;
  readonly type: string;
  readonly location?: { readonly directory?: string };
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly data?: Readonly<Record<string, unknown>>;
  readonly created?: number;
  readonly rawData: string;
}

export interface SseParseResult {
  readonly events: readonly CodeVistaServerEvent[];
  readonly remainder: string;
}

export interface SseSubscriptionOptions {
  readonly types?: readonly string[];
  readonly signal?: AbortSignal;
  readonly onEvent: (event: CodeVistaServerEvent) => void;
  readonly onStateChange?: (state: SseConnectionState) => void;
  readonly onError?: (error: Error) => void;
  readonly minBackoffMs?: number;
  readonly maxBackoffMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function appendLocationQuery(params: URLSearchParams, directory?: string): void {
  const trimmed = directory?.trim();
  if (trimmed) {
    params.set("location[directory]", trimmed);
  }
}

function buildQueryString(params: URLSearchParams): string {
  const str = params.toString();
  return str ? `?${str}` : "";
}

function parseSseFrameBlock(block: string): CodeVistaServerEvent | undefined {
  if (!block) {
    return undefined;
  }

  const lines = block.split("\n");
  let id: string | undefined;
  let eventName: string | undefined;
  let retryMs: number | undefined;
  const dataLines: string[] = [];

  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith(":")) {
      continue;
    }

    const colonIdx = rawLine.indexOf(":");
    const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
    let value = colonIdx === -1 ? "" : rawLine.slice(colonIdx + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    if (field === "id") {
      if (!value.includes("\0")) {
        id = value;
      }
      continue;
    }

    if (field === "event") {
      eventName = value;
      continue;
    }

    if (field === "data") {
      dataLines.push(value);
      continue;
    }

    if (field === "retry" && /^\d+$/.test(value)) {
      retryMs = Number.parseInt(value, 10);
    }
  }

  if (dataLines.length === 0) {
    return undefined;
  }

  const rawData = dataLines.join("\n");
  if (!rawData.trim()) {
    return undefined;
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(rawData);
  } catch {
    return {
      id,
      eventName,
      retryMs,
      type: eventName ?? "message",
      rawData,
    };
  }

  if (!isRecord(parsedPayload)) {
    return {
      id,
      eventName,
      retryMs,
      type: eventName ?? "message",
      rawData,
    };
  }

  const resolvedType = typeof parsedPayload.type === "string" ? parsedPayload.type : eventName ?? "message";
  const parsedId = typeof parsedPayload.id === "string" ? parsedPayload.id : id;
  const location = isRecord(parsedPayload.location)
    ? {
        directory: typeof parsedPayload.location.directory === "string" ? parsedPayload.location.directory : undefined,
      }
    : undefined;
  const metadata = isRecord(parsedPayload.metadata) ? parsedPayload.metadata : undefined;
  const data = isRecord(parsedPayload.data)
    ? parsedPayload.data
    : typeof parsedPayload.type === "string"
      ? undefined
      : parsedPayload;
  const created = typeof parsedPayload.created === "number" ? parsedPayload.created : undefined;

  return {
    id: parsedId,
    eventName,
    retryMs,
    type: resolvedType,
    location,
    metadata,
    data,
    created,
    rawData,
  };
}

export function parseSseChunk(raw: string): SseParseResult {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = parts.pop() ?? "";
  const events: CodeVistaServerEvent[] = [];

  for (const part of parts) {
    const parsed = parseSseFrameBlock(part);
    if (parsed) {
      events.push(parsed);
    }
  }

  return { events, remainder };
}

export class SseStreamParser {
  private buffer = "";

  public push(chunk: string): readonly CodeVistaServerEvent[] {
    if (!chunk) {
      return [];
    }
    let combined = this.buffer + chunk;
    let heldCr = "";
    // Hold a trailing CR across chunk boundaries in case LF starts the next chunk.
    if (combined.endsWith("\r")) {
      heldCr = "\r";
      combined = combined.slice(0, -1);
    }
    const result = parseSseChunk(combined);
    this.buffer = result.remainder + heldCr;
    return result.events;
  }

  public reset(): void {
    this.buffer = "";
  }
}

export class CodeVistaApiClient {
  private readonly getBaseUrlFn: () => string | undefined;
  private readonly getAllowedHostsFn: () => readonly string[];
  private readonly getAuthHeaderFn: () => string | undefined;
  private readonly requestTimeoutMs: number;
  private readonly hasCustomTimeout: boolean;
  private readonly sseReconnectMinMs: number;
  private readonly sseReconnectMaxMs: number;

  constructor(options: CodeVistaApiClientOptions) {
    this.getBaseUrlFn = options.getBaseUrl ?? (() => options.baseUrl);
    this.getAllowedHostsFn = options.getAllowedHosts ?? (() => options.allowedHosts ?? []);
    this.getAuthHeaderFn = options.getAuthHeader ?? (() => undefined);
    this.hasCustomTimeout = typeof options.requestTimeoutMs === "number" && options.requestTimeoutMs > 0;
    this.requestTimeoutMs = this.hasCustomTimeout ? options.requestTimeoutMs! : DEFAULT_REQUEST_TIMEOUT_MS;
    this.sseReconnectMinMs = options.sseReconnectMinMs ?? DEFAULT_SSE_MIN_BACKOFF_MS;
    this.sseReconnectMaxMs = options.sseReconnectMaxMs ?? DEFAULT_SSE_MAX_BACKOFF_MS;
  }

  public getEffectiveTimeoutMs(kind: "default" | "diff" | "long" = "default"): number {
    if (this.hasCustomTimeout) {
      return this.requestTimeoutMs;
    }
    if (kind === "long") {
      return Math.max(this.requestTimeoutMs, LONG_REQUEST_TIMEOUT_MS);
    }
    if (kind === "diff") {
      return Math.max(this.requestTimeoutMs, DIFF_REQUEST_TIMEOUT_MS);
    }
    return this.requestTimeoutMs;
  }

  public async getInfo(signal?: AbortSignal): Promise<RawServerInfo> {
    return this.requestJson<RawServerInfo>("GET", "/api/info", undefined, signal);
  }

  public async getServerInfo(signal?: AbortSignal): Promise<RawServerInfo> {
    return this.getInfo(signal);
  }

  public async getConfig(directory?: string, signal?: AbortSignal): Promise<readonly RawConfigEntry[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    return this.requestJson<readonly RawConfigEntry[]>("GET", `/api/config${buildQueryString(params)}`, undefined, signal);
  }

  public async getConfigEntries(directory?: string, signal?: AbortSignal): Promise<readonly RawConfigEntry[]> {
    return this.getConfig(directory, signal);
  }

  public async patchGlobalConfig(
    patch: { readonly shell?: string | null; readonly agents?: { readonly title?: { readonly model?: string | null } } },
    signal?: AbortSignal,
  ): Promise<void> {
    await this.requestNoContent("PATCH", "/api/experimental/config", patch, signal);
  }

  public async getGatewayStatus(directory?: string, verify?: boolean, signal?: AbortSignal): Promise<GatewayStatus> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    if (verify !== undefined) {
      params.set("verify", verify ? "true" : "false");
    }
    return this.requestJson<GatewayStatus>("GET", `/api/gateway/status${buildQueryString(params)}`, undefined, signal);
  }

  public async logoutGateway(directory?: string, signal?: AbortSignal): Promise<GatewayLogoutResult> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    return this.requestJson<GatewayLogoutResult>(
      "POST",
      `/api/gateway/logout${buildQueryString(params)}`,
      undefined,
      signal,
    );
  }

  public async listIntegrations(directory?: string, signal?: AbortSignal): Promise<readonly RawIntegrationInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawIntegrationInfo[] }>(
      "GET",
      `/api/integration${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async startIntegrationOAuth(
    directory: string | undefined,
    integrationID: string,
    methodID: string,
    signal?: AbortSignal,
  ): Promise<RawIntegrationAttempt> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: RawIntegrationAttempt }>(
      "POST",
      `/api/integration/${encodeURIComponent(integrationID)}/connect/oauth${buildQueryString(params)}`,
      { methodID },
      signal,
    );
    return res.data;
  }

  public async getIntegrationAttempt(
    directory: string | undefined,
    attemptID: string,
    integrationID: string = "codevista-gateway",
    signal?: AbortSignal,
  ): Promise<RawIntegrationAttemptStatus> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: RawIntegrationAttemptStatus }>(
      "GET",
      `/api/integration/${encodeURIComponent(integrationID)}/connect/oauth/${encodeURIComponent(attemptID)}${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async submitIntegrationRedirect(
    directory: string | undefined,
    attemptID: string,
    redirectUrl: string,
    integrationID: string = "codevista-gateway",
    signal?: AbortSignal,
  ): Promise<void> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    await this.requestNoContent(
      "POST",
      `/api/integration/${encodeURIComponent(integrationID)}/connect/oauth/${encodeURIComponent(attemptID)}/complete${buildQueryString(params)}`,
      { code: redirectUrl },
      signal,
    );
  }

  public async cancelIntegrationAttempt(
    directory: string | undefined,
    attemptID: string,
    integrationID: string = "codevista-gateway",
    signal?: AbortSignal,
  ): Promise<void> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    await this.requestNoContent(
      "DELETE",
      `/api/integration/${encodeURIComponent(integrationID)}/connect/oauth/${encodeURIComponent(attemptID)}${buildQueryString(params)}`,
      undefined,
      signal,
    );
  }

  public async listAgents(directory?: string, signal?: AbortSignal): Promise<readonly RawAgentInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawAgentInfo[] }>(
      "GET",
      `/api/agent${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listModels(directory?: string, signal?: AbortSignal): Promise<readonly RawModelInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawModelInfo[] }>(
      "GET",
      `/api/model${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async getDefaultModel(directory?: string, signal?: AbortSignal): Promise<RawModelInfo | undefined> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data?: RawModelInfo }>(
      "GET",
      `/api/model/default${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listProviders(directory?: string, signal?: AbortSignal): Promise<readonly RawProviderInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawProviderInfo[] }>(
      "GET",
      `/api/provider${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listCommands(directory?: string, signal?: AbortSignal): Promise<readonly RawCommandInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawCommandInfo[] }>(
      "GET",
      `/api/command${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listSkills(directory?: string, signal?: AbortSignal): Promise<readonly RawSkillInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawSkillInfo[] }>(
      "GET",
      `/api/skill${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listMcpServers(directory?: string, signal?: AbortSignal): Promise<readonly RawMcpServer[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawMcpServer[] }>(
      "GET",
      `/api/mcp${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async connectMcp(server: string, directory?: string, signal?: AbortSignal): Promise<void> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    await this.requestNoContent(
      "POST",
      `/api/experimental/mcp/${encodeURIComponent(server)}/connect${buildQueryString(params)}`,
      undefined,
      signal,
    );
  }

  public async connectMcpServer(server: string, directory?: string, signal?: AbortSignal): Promise<void> {
    await this.connectMcp(server, directory, signal);
  }

  public async disconnectMcp(server: string, directory?: string, signal?: AbortSignal): Promise<void> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    await this.requestNoContent(
      "POST",
      `/api/experimental/mcp/${encodeURIComponent(server)}/disconnect${buildQueryString(params)}`,
      undefined,
      signal,
    );
  }

  public async disconnectMcpServer(server: string, directory?: string, signal?: AbortSignal): Promise<void> {
    await this.disconnectMcp(server, directory, signal);
  }

  public async listPermissions(directory?: string, signal?: AbortSignal): Promise<readonly RawPermissionRequest[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawPermissionRequest[] }>(
      "GET",
      `/api/permission/request${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listPermissionRequests(directory?: string, signal?: AbortSignal): Promise<readonly RawPermissionRequest[]> {
    return this.listPermissions(directory, signal);
  }

  public async listSessionPermissions(sessionID: string, signal?: AbortSignal): Promise<readonly RawPermissionRequest[]> {
    const res = await this.requestJson<{ readonly data: readonly RawPermissionRequest[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/permission`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async replyPermission(
    sessionID: string,
    requestID: string,
    payload: { readonly decision: "once" | "always" | "reject"; readonly message?: string },
    signal?: AbortSignal,
  ): Promise<void>;
  public async replyPermission(
    sessionID: string,
    requestID: string,
    decision: "once" | "always" | "reject",
    message?: string,
    signal?: AbortSignal,
  ): Promise<void>;
  public async replyPermission(
    sessionID: string,
    requestID: string,
    decisionOrPayload:
      | "once"
      | "always"
      | "reject"
      | { readonly decision: "once" | "always" | "reject"; readonly message?: string },
    messageOrSignal?: string | AbortSignal,
    maybeSignal?: AbortSignal,
  ): Promise<void> {
    const body =
      typeof decisionOrPayload === "string"
        ? {
            decision: decisionOrPayload,
            ...(typeof messageOrSignal === "string" ? { message: messageOrSignal } : {}),
          }
        : {
            decision: decisionOrPayload.decision,
            ...(decisionOrPayload.message !== undefined ? { message: decisionOrPayload.message } : {}),
          };
    const signal = typeof decisionOrPayload === "string" ? maybeSignal : (messageOrSignal as AbortSignal | undefined);

    await this.requestNoContent(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/permission/${encodeURIComponent(requestID)}/reply`,
      body,
      signal,
    );
  }

  public async listForms(directory?: string, signal?: AbortSignal): Promise<readonly RawFormInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawFormInfo[] }>(
      "GET",
      `/api/form${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listSessionForms(sessionID: string, signal?: AbortSignal): Promise<readonly RawFormInfo[]> {
    const res = await this.requestJson<{ readonly data: readonly RawFormInfo[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/form`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async replyForm(
    sessionID: string,
    formID: string,
    answerOrPayload: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<void> {
    const keys = Object.keys(answerOrPayload);
    const wrapped =
      keys.length === 1 && keys[0] === "answer" && isRecord(answerOrPayload.answer)
        ? { answer: answerOrPayload.answer }
        : { answer: answerOrPayload };
    await this.requestNoContent(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}/reply`,
      wrapped,
      signal,
    );
  }

  public async cancelForm(sessionID: string, formID: string, message?: string, signal?: AbortSignal): Promise<void> {
    const params = new URLSearchParams();
    if (message !== undefined) {
      params.set("message", message);
    }
    await this.requestNoContent(
      "DELETE",
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}${buildQueryString(params)}`,
      undefined,
      signal,
    );
  }

  public async getVcsInfo(directory?: string, signal?: AbortSignal): Promise<RawVcsInfo> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: RawVcsInfo }>(
      "GET",
      `/api/vcs${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async getVcsBranch(directory?: string, signal?: AbortSignal): Promise<RawVcsInfo["branch"]> {
    const info = await this.getVcsInfo(directory, signal);
    return info.branch;
  }

  public async getVcsBranches(
    directory?: string,
    search?: string,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<readonly string[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    if (search) {
      params.set("search", search);
    }
    if (limit !== undefined) {
      params.set("limit", String(limit));
    }
    const res = await this.requestJson<{ readonly data: readonly string[] }>(
      "GET",
      `/api/vcs/branch${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async getVcsStatus(directory?: string, signal?: AbortSignal): Promise<readonly RawVcsFileStatus[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: readonly RawVcsFileStatus[] }>(
      "GET",
      `/api/vcs/status${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async getVcsDiff(
    directory?: string,
    mode: "working" | "branch" | "committed" = "working",
    options?: { readonly base?: string; readonly context?: number; readonly untracked?: "files" | "folders" },
    signal?: AbortSignal,
  ): Promise<readonly RawFileDiff[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    params.set("mode", mode);
    if (options?.base) {
      params.set("base", options.base);
    }
    if (options?.context !== undefined) {
      params.set("context", String(options.context));
    }
    if (options?.untracked) {
      params.set("untracked", options.untracked);
    }
    const res = await this.requestJson<{ readonly data: readonly RawFileDiff[] }>(
      "GET",
      `/api/vcs/diff${buildQueryString(params)}`,
      undefined,
      signal,
      this.getEffectiveTimeoutMs("diff"),
    );
    return res.data;
  }

  public async findFiles(
    directory: string | undefined,
    query: string,
    options?: { readonly type?: "file" | "directory"; readonly limit?: number },
    signal?: AbortSignal,
  ): Promise<readonly RawFsEntry[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    params.set("query", query);
    if (options?.type) {
      params.set("type", options.type);
    }
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    const res = await this.requestJson<{ readonly data: readonly RawFsEntry[] }>(
      "GET",
      `/api/fs/find${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listArtifacts(
    directory?: string,
    options?: { readonly sessionID?: string; readonly provider?: string },
    signal?: AbortSignal,
  ): Promise<readonly RawArtifactInfo[]> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    if (options?.sessionID) {
      params.set("sessionID", options.sessionID);
    }
    if (options?.provider) {
      params.set("provider", options.provider);
    }
    const res = await this.requestJson<{ readonly data: readonly RawArtifactInfo[] }>(
      "GET",
      `/api/experimental/artifacts${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async getArtifact(artifactID: string, directory?: string, signal?: AbortSignal): Promise<RawArtifactContent> {
    const params = new URLSearchParams();
    appendLocationQuery(params, directory);
    const res = await this.requestJson<{ readonly data: RawArtifactContent }>(
      "GET",
      `/api/experimental/artifacts/${encodeURIComponent(artifactID)}${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async listAutomations(
    options?: { readonly directory?: string; readonly sessionID?: string },
    signal?: AbortSignal,
  ): Promise<readonly RawAutomationInfo[]> {
    const params = new URLSearchParams();
    if (options?.directory) {
      params.set("directory", options.directory);
    }
    if (options?.sessionID) {
      params.set("sessionID", options.sessionID);
    }
    const res = await this.requestJson<{ readonly data: readonly RawAutomationInfo[] }>(
      "GET",
      `/api/experimental/automation${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async createAutomation(input: AutomationCreateInput, signal?: AbortSignal): Promise<RawAutomationInfo> {
    const res = await this.requestJson<{ readonly data: RawAutomationInfo }>(
      "POST",
      "/api/experimental/automation",
      input,
      signal,
    );
    return res.data;
  }

  public async pauseAutomation(automationID: string, signal?: AbortSignal): Promise<RawAutomationInfo> {
    const res = await this.requestJson<{ readonly data: RawAutomationInfo }>(
      "POST",
      `/api/experimental/automation/${encodeURIComponent(automationID)}/pause`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async resumeAutomation(automationID: string, signal?: AbortSignal): Promise<RawAutomationInfo> {
    const res = await this.requestJson<{ readonly data: RawAutomationInfo }>(
      "POST",
      `/api/experimental/automation/${encodeURIComponent(automationID)}/resume`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async runAutomation(automationID: string, signal?: AbortSignal): Promise<RawAutomationInfo> {
    const res = await this.requestJson<{ readonly data: RawAutomationInfo }>(
      "POST",
      `/api/experimental/automation/${encodeURIComponent(automationID)}/run`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async deleteAutomation(automationID: string, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent(
      "DELETE",
      `/api/experimental/automation/${encodeURIComponent(automationID)}`,
      undefined,
      signal,
    );
  }

  public async listJobs(
    options?: {
      readonly sessionID?: string;
      readonly kind?: string;
      readonly status?: string;
      readonly descendants?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<readonly RawJobInfo[]> {
    const params = new URLSearchParams();
    if (options?.sessionID) {
      params.set("sessionID", options.sessionID);
    }
    if (options?.kind) {
      params.set("kind", options.kind);
    }
    if (options?.status) {
      params.set("status", options.status);
    }
    if (options?.descendants !== undefined) {
      params.set("descendants", String(options.descendants));
    }
    const res = await this.requestJson<{ readonly data: readonly RawJobInfo[] }>(
      "GET",
      `/api/experimental/job${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async cancelJob(jobID: string, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent("POST", `/api/experimental/job/${encodeURIComponent(jobID)}/cancel`, undefined, signal);
  }

  public async listSessions(
    options?: {
      readonly directory?: string;
      readonly limit?: number;
      readonly order?: "asc" | "desc";
      readonly search?: string;
      readonly archived?: boolean;
      readonly cursor?: string;
    },
    signal?: AbortSignal,
  ): Promise<{
    readonly data: readonly RawSessionInfo[];
    readonly cursor?: { readonly previous?: string; readonly next?: string };
  }> {
    const params = new URLSearchParams();
    if (options?.directory) {
      params.set("directory", options.directory);
    }
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    if (options?.order) {
      params.set("order", options.order);
    }
    if (options?.search) {
      params.set("search", options.search);
    }
    if (options?.archived !== undefined) {
      params.set("archived", String(options.archived));
    }
    if (options?.cursor) {
      params.set("cursor", options.cursor);
    }
    return this.requestJson<{
      readonly data: readonly RawSessionInfo[];
      readonly cursor?: { readonly previous?: string; readonly next?: string };
    }>("GET", `/api/session${buildQueryString(params)}`, undefined, signal);
  }

  public async getActiveSessions(signal?: AbortSignal): Promise<Readonly<Record<string, { readonly type: string }>>> {
    const res = await this.requestJson<{ readonly data: Readonly<Record<string, { readonly type: string }>> }>(
      "GET",
      "/api/session/active",
      undefined,
      signal,
    );
    return res.data;
  }

  public async createSession(
    input?: {
      readonly id?: string;
      readonly parentID?: string;
      readonly title?: string;
      readonly agent?: string;
      readonly model?: RawModelRef;
      readonly directory?: string;
      readonly location?: { readonly directory: string };
      readonly metadata?: Readonly<Record<string, unknown>>;
    },
    signal?: AbortSignal,
  ): Promise<RawSessionInfo> {
    const payload: Record<string, unknown> = {};
    if (input?.id) {
      payload.id = input.id;
    }
    if (input?.parentID) {
      payload.parentID = input.parentID;
    }
    if (input?.title) {
      payload.title = input.title;
    }
    if (input?.agent) {
      payload.agent = input.agent;
    }
    if (input?.model) {
      payload.model = input.model;
    }
    const dir = input?.location?.directory ?? input?.directory;
    if (dir) {
      payload.location = { directory: dir };
    }
    if (input?.metadata) {
      payload.metadata = input.metadata;
    }
    const res = await this.requestJson<{ readonly data: RawSessionInfo }>("POST", "/api/session", payload, signal);
    return res.data;
  }

  public async getSession(sessionID: string, signal?: AbortSignal): Promise<RawSessionInfo> {
    const res = await this.requestJson<{ readonly data: RawSessionInfo }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async renameSession(sessionID: string, title: string, signal?: AbortSignal): Promise<void> {
    await this.updateSession(sessionID, { title }, signal);
  }

  public async updateSession(
    sessionID: string,
    patch: {
      readonly title?: string;
      readonly metadata?: Readonly<Record<string, unknown>>;
      readonly archived?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<void> {
    await this.requestNoContent("PATCH", `/api/session/${encodeURIComponent(sessionID)}`, patch, signal);
  }

  public async deleteSession(sessionID: string, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent("DELETE", `/api/session/${encodeURIComponent(sessionID)}`, undefined, signal);
  }

  public async forkSession(sessionID: string, before?: string, signal?: AbortSignal): Promise<RawSessionInfo> {
    const res = await this.requestJson<{ readonly data: RawSessionInfo }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/fork`,
      before ? { before } : {},
      signal,
    );
    return res.data;
  }

  public async compactSession(
    sessionID: string,
    options?: { readonly id?: string; readonly delivery?: string },
    signal?: AbortSignal,
  ): Promise<unknown> {
    const res = await this.requestJson<{ readonly data: unknown }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/compact`,
      options ?? {},
      signal,
      this.getEffectiveTimeoutMs("long"),
    );
    return res.data;
  }

  public async interruptSession(
    sessionID: string,
    resume?: boolean,
    signal?: AbortSignal,
  ): Promise<{ readonly interrupted: boolean }> {
    const params = new URLSearchParams();
    if (resume !== undefined) {
      params.set("resume", String(resume));
    }
    return this.requestJson<{ readonly interrupted: boolean }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/interrupt${buildQueryString(params)}`,
      undefined,
      signal,
    );
  }

  public async switchAgent(sessionID: string, agent: string, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/agent`,
      { agent },
      signal,
    );
  }

  public async switchSessionAgent(sessionID: string, agent: string, signal?: AbortSignal): Promise<void> {
    await this.switchAgent(sessionID, agent, signal);
  }

  public async switchModel(sessionID: string, model: RawModelRef, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/model`,
      { model },
      signal,
    );
  }

  public async switchSessionModel(sessionID: string, model: RawModelRef, signal?: AbortSignal): Promise<void> {
    await this.switchModel(sessionID, model, signal);
  }

  public async getSessionMessages(
    sessionID: string,
    options?: { readonly limit?: number; readonly order?: "asc" | "desc"; readonly cursor?: string; readonly type?: string },
    signal?: AbortSignal,
  ): Promise<{
    readonly data: readonly RawSessionMessage[];
    readonly cursor?: { readonly previous?: string; readonly next?: string };
  }> {
    const params = new URLSearchParams();
    const limit = options?.limit ?? 200;
    params.set("limit", String(limit));
    if (options?.order) {
      params.set("order", options.order);
    }
    if (options?.cursor) {
      params.set("cursor", options.cursor);
    }
    if (options?.type) {
      params.set("type", options.type);
    }
    return this.requestJson<{
      readonly data: readonly RawSessionMessage[];
      readonly cursor?: { readonly previous?: string; readonly next?: string };
    }>("GET", `/api/session/${encodeURIComponent(sessionID)}/message${buildQueryString(params)}`, undefined, signal);
  }

  public async listSessionMessages(
    sessionID: string,
    options?: { readonly limit?: number; readonly order?: "asc" | "desc"; readonly cursor?: string; readonly type?: string },
    signal?: AbortSignal,
  ): Promise<{
    readonly data: readonly RawSessionMessage[];
    readonly cursor?: { readonly previous?: string; readonly next?: string };
  }> {
    return this.getSessionMessages(sessionID, options, signal);
  }

  public async listSessionInbox(sessionID: string, signal?: AbortSignal): Promise<readonly Record<string, unknown>[]> {
    const res = await this.requestJson<{ readonly data: readonly Record<string, unknown>[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/inbox`,
      undefined,
      signal,
    );
    return res.data;
  }

  public async sendPrompt(
    sessionID: string,
    input: SendPromptInput,
    signal?: AbortSignal,
    timeoutMs?: number,
  ): Promise<unknown> {
    const res = await this.requestJson<{ readonly data: unknown }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/prompt`,
      input,
      signal,
      timeoutMs ?? this.getEffectiveTimeoutMs("long"),
    );
    return res.data;
  }

  public async runCommand(sessionID: string, input: RunCommandInput, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/command`,
      input,
      signal,
      this.getEffectiveTimeoutMs("long"),
    );
  }

  public async runSessionCommand(sessionID: string, input: RunCommandInput, signal?: AbortSignal): Promise<void> {
    await this.runCommand(sessionID, input, signal);
  }

  public async runShell(
    sessionID: string,
    command: string,
    id?: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.requestNoContent(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/shell`,
      { command, ...(id ? { id } : {}) },
      signal,
      this.getEffectiveTimeoutMs("long"),
    );
  }

  public async runSessionShell(
    sessionID: string,
    command: string,
    id?: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.runShell(sessionID, command, id, signal);
  }

  public async generateSessionText(
    sessionID: string,
    prompt: string,
    signal?: AbortSignal,
  ): Promise<{ readonly text: string; readonly tokens: RawTokenUsage; readonly cost: number }> {
    const res = await this.requestJson<{ readonly data: { readonly text: string; readonly tokens: RawTokenUsage; readonly cost: number } }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/generate`,
      { prompt },
      signal,
      this.getEffectiveTimeoutMs("long"),
    );
    return res.data;
  }

  public async getSessionDiff(
    sessionID: string,
    options?: { readonly from?: string; readonly to?: string; readonly context?: number },
    signal?: AbortSignal,
  ): Promise<readonly RawFileDiff[]> {
    const params = new URLSearchParams();
    if (options?.from) {
      params.set("from", options.from);
    }
    if (options?.to) {
      params.set("to", options.to);
    }
    if (options?.context !== undefined) {
      params.set("context", String(options.context));
    }
    const res = await this.requestJson<{ readonly data: readonly RawFileDiff[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/diff${buildQueryString(params)}`,
      undefined,
      signal,
      this.getEffectiveTimeoutMs("diff"),
    );
    return res.data;
  }

  public async stageRevert(
    sessionID: string,
    messageID: string,
    files?: boolean,
    signal?: AbortSignal,
  ): Promise<RawSessionInfo["revert"]> {
    const res = await this.requestJson<{ readonly data: RawSessionInfo["revert"] }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/revert/stage`,
      { messageID, ...(files !== undefined ? { files } : {}) },
      signal,
    );
    return res.data;
  }

  public async commitRevert(sessionID: string, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent("POST", `/api/session/${encodeURIComponent(sessionID)}/revert/commit`, undefined, signal);
  }

  public async clearRevert(sessionID: string, signal?: AbortSignal): Promise<void> {
    await this.requestNoContent("DELETE", `/api/session/${encodeURIComponent(sessionID)}/revert`, undefined, signal);
  }

  public async exportSession(
    sessionID: string,
    sanitize: boolean = false,
    signal?: AbortSignal,
  ): Promise<{ readonly info: RawSessionInfo; readonly messages: readonly RawSessionMessage[] }> {
    const params = new URLSearchParams();
    params.set("sanitize", sanitize ? "true" : "false");
    const res = await this.requestJson<{
      readonly data: { readonly info: RawSessionInfo; readonly messages: readonly RawSessionMessage[] };
    }>(
      "GET",
      `/api/experimental/session/${encodeURIComponent(sessionID)}/export${buildQueryString(params)}`,
      undefined,
      signal,
      this.getEffectiveTimeoutMs("diff"),
    );
    return res.data;
  }

  public async getSessionStats(
    options?: { readonly from?: number; readonly to?: number; readonly timezone?: string; readonly tools?: "none" | "summary" | "detail" },
    signal?: AbortSignal,
  ): Promise<RawSessionStats> {
    const params = new URLSearchParams();
    if (options?.from !== undefined) {
      params.set("from", String(options.from));
    }
    if (options?.to !== undefined) {
      params.set("to", String(options.to));
    }
    if (options?.timezone) {
      params.set("timezone", options.timezone);
    }
    if (options?.tools) {
      params.set("tools", options.tools);
    }
    const res = await this.requestJson<{ readonly data: RawSessionStats }>(
      "GET",
      `/api/experimental/session/stats${buildQueryString(params)}`,
      undefined,
      signal,
    );
    return res.data;
  }

  public connectEvents(
    onEvent: (event: CodeVistaServerEvent) => void,
    onConnectionChange?: (state: SseConnectionState) => void,
  ): () => void;
  public connectEvents(options: SseSubscriptionOptions): DisposableLike;
  public connectEvents(
    optionsOrOnEvent: SseSubscriptionOptions | ((event: CodeVistaServerEvent) => void),
    onConnectionChange?: (state: SseConnectionState) => void,
  ): DisposableLike | (() => void) {
    const isFnSignature = typeof optionsOrOnEvent === "function";
    const options: SseSubscriptionOptions = isFnSignature
      ? {
          onEvent: optionsOrOnEvent,
          onStateChange: onConnectionChange,
        }
      : optionsOrOnEvent;

    const minBackoff = Math.max(100, options.minBackoffMs ?? this.sseReconnectMinMs);
    const maxBackoff = Math.max(minBackoff, options.maxBackoffMs ?? this.sseReconnectMaxMs);

    let disposed = Boolean(options.signal?.aborted);
    let backoffMs = minBackoff;
    let activeReq: http.ClientRequest | undefined;
    let activeRes: http.IncomingMessage | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let currentState: SseConnectionState = "disconnected";

    const setState = (next: SseConnectionState): void => {
      if (currentState !== next) {
        currentState = next;
        options.onStateChange?.(next);
      }
    };

    const clearTimer = (): void => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
    };

    const cleanupTransport = (): void => {
      if (activeRes) {
        activeRes.removeAllListeners();
        activeRes.socket?.destroy();
        activeRes.destroy();
        activeRes = undefined;
      }
      if (activeReq) {
        activeReq.removeAllListeners();
        activeReq.socket?.destroy();
        activeReq.destroy();
        activeReq = undefined;
      }
    };

    const scheduleReconnect = (err?: Error): void => {
      if (disposed) {
        setState("disconnected");
        return;
      }
      if (err) {
        options.onError?.(err);
      }
      setState("reconnecting");
      const delayMs = backoffMs;
      backoffMs = Math.min(maxBackoff, backoffMs * 2);
      clearTimer();
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        connectAttempt();
      }, delayMs);
      reconnectTimer.unref();
    };

    const connectAttempt = (): void => {
      if (disposed) {
        setState("disconnected");
        return;
      }

      let resolved: { readonly targetUrl: URL; readonly authHeader?: string };
      try {
        const params = new URLSearchParams();
        if (options.types) {
          for (const type of options.types) {
            params.append("types", type);
          }
        }
        resolved = this.resolveValidatedRequestTarget(`/api/event${buildQueryString(params)}`);
      } catch (error) {
        const safeErr = this.toRedactedError(error);
        scheduleReconnect(safeErr);
        return;
      }

      setState(currentState === "reconnecting" ? "reconnecting" : "connecting");

      const parser = new SseStreamParser();
      const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
      const transport = resolved.targetUrl.protocol === "https:" ? https : http;
      const headers: Record<string, string> = {
        Accept: "text/event-stream",
        "Cache-Control": "no-cache",
      };
      if (resolved.authHeader) {
        headers.Authorization = resolved.authHeader;
      }

      let settled = false;
      const onDisconnect = (err?: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanupTransport();
        scheduleReconnect(err);
      };

      const req = transport.request(
        resolved.targetUrl,
        {
          method: "GET",
          headers,
        },
        (res) => {
          activeRes = res;
          const status = res.statusCode ?? 0;

          if (status >= 300 && status < 400) {
            const redirectMessage = this.buildBlockedRedirectMessage(
              status,
              res.headers.location,
              resolved.targetUrl.origin,
              resolved.authHeader,
            );
            res.resume();
            onDisconnect(new CodeVistaApiError(status, "/api/event", redirectMessage));
            return;
          }

          if (status < 200 || status >= 300) {
            const errChunks: Buffer[] = [];
            let errLen = 0;
            res.on("data", (chunk: Buffer | string) => {
              const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
              if (errLen < MAX_ERROR_BODY_BYTES) {
                errChunks.push(buf.subarray(0, MAX_ERROR_BODY_BYTES - errLen));
                errLen += buf.length;
              }
            });
            res.on("end", () => {
              const detail = this.redactText(Buffer.concat(errChunks).toString("utf8").trim(), resolved.authHeader);
              onDisconnect(
                new CodeVistaApiError(
                  status,
                  "/api/event",
                  this.redactText(`SSE subscription failed with HTTP ${status}${detail ? `: ${detail}` : ""}`, resolved.authHeader),
                  detail || undefined,
                ),
              );
            });
            res.on("error", (err) => {
              onDisconnect(this.toRedactedError(err, resolved.authHeader));
            });
            return;
          }

          backoffMs = minBackoff;
          setState("connected");

          res.on("data", (chunk: Buffer | string) => {
            if (disposed) {
              return;
            }
            const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
            const events = parser.push(text);
            for (const event of events) {
              if (disposed) {
                return;
              }
              try {
                options.onEvent(event);
              } catch (callbackErr) {
                options.onError?.(this.toRedactedError(callbackErr, resolved.authHeader));
              }
            }
          });

          res.on("end", () => {
            const tail = decoder.decode();
            if (!disposed && tail) {
              for (const event of parser.push(`${tail}\n\n`)) {
                try {
                  options.onEvent(event);
                } catch (callbackErr) {
                  options.onError?.(this.toRedactedError(callbackErr, resolved.authHeader));
                }
              }
            }
            onDisconnect();
          });

          res.on("error", (err) => {
            onDisconnect(this.toRedactedError(err, resolved.authHeader));
          });
        },
      );

      activeReq = req;
      req.on("error", (err) => {
        onDisconnect(this.toRedactedError(err, resolved.authHeader));
      });
      req.end();
    };

    const dispose = (): void => {
      if (disposed) {
        return;
      }
      disposed = true;
      clearTimer();
      cleanupTransport();
      options.signal?.removeEventListener("abort", dispose);
      setState("disconnected");
    };

    if (disposed) {
      setState("disconnected");
      return isFnSignature ? dispose : { dispose };
    }

    options.signal?.addEventListener("abort", dispose, { once: true });
    connectAttempt();

    return isFnSignature ? dispose : { dispose };
  }

  private resolveValidatedRequestTarget(apiPath: string): {
    readonly targetUrl: URL;
    readonly baseOrigin: string;
    readonly authHeader?: string;
  } {
    const authHeader = this.getAuthHeaderFn();
    const rawBaseUrl = this.getBaseUrlFn()?.trim();
    if (!rawBaseUrl) {
      throw new CodeVistaApiError(0, apiPath, "CodeVista server URL is not available.");
    }

    const allowedHosts = this.getAllowedHostsFn();
    const validation = validateServerUrl(rawBaseUrl, allowedHosts);
    if (!validation.ok) {
      throw new CodeVistaApiError(0, apiPath, this.redactText(validation.reason, authHeader));
    }

    if (!apiPath.startsWith("/") || apiPath.startsWith("//")) {
      throw new CodeVistaApiError(0, apiPath, `Invalid relative API path: "${apiPath}".`);
    }

    const baseParsed = new URL(validation.url);
    const basePath = baseParsed.pathname === "/" ? "" : baseParsed.pathname.replace(/\/+$/, "");
    const targetUrl = new URL(`${basePath}${apiPath}`, validation.origin);

    if (targetUrl.origin !== validation.origin) {
      throw new CodeVistaApiError(0, apiPath, "Target API URL resolved outside validated server origin.");
    }

    return {
      targetUrl,
      baseOrigin: validation.origin,
      authHeader,
    };
  }

  private buildBlockedRedirectMessage(
    statusCode: number,
    locationHeader: string | string[] | undefined,
    baseOrigin: string,
    authHeader?: string,
  ): string {
    const rawLocation = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
    if (!rawLocation) {
      return `Blocked HTTP ${statusCode} redirect without Location header.`;
    }
    try {
      const resolvedRedirect = new URL(rawLocation, baseOrigin);
      const check = validateServerUrl(resolvedRedirect.toString(), this.getAllowedHostsFn());
      if (!check.ok || check.origin !== baseOrigin) {
        return this.redactText(
          `Blocked HTTP ${statusCode} redirect to untrusted or cross-origin target "${resolvedRedirect.origin}".`,
          authHeader,
        );
      }
      return this.redactText(`Blocked unexpected HTTP ${statusCode} redirect to "${resolvedRedirect.pathname}".`, authHeader);
    } catch {
      return `Blocked HTTP ${statusCode} redirect with malformed Location header.`;
    }
  }

  private async requestNoContent(
    method: string,
    apiPath: string,
    body?: unknown,
    signal?: AbortSignal,
    timeoutMs?: number,
  ): Promise<void> {
    await this.performRequest(method, apiPath, body, signal, timeoutMs);
  }

  private async requestJson<T>(
    method: string,
    apiPath: string,
    body?: unknown,
    signal?: AbortSignal,
    timeoutMs?: number,
  ): Promise<T> {
    const raw = await this.performRequest(method, apiPath, body, signal, timeoutMs);
    if (!raw.trim()) {
      throw new CodeVistaApiError(200, apiPath, `Expected JSON response from ${apiPath}, got empty body.`);
    }
    try {
      return JSON.parse(raw) as T;
    } catch (error) {
      const authHeader = this.getAuthHeaderFn();
      throw new CodeVistaApiError(
        200,
        apiPath,
        this.redactText(`Malformed JSON response from ${apiPath}: ${this.formatErrorMessage(error)}`, authHeader),
      );
    }
  }

  private performRequest(
    method: string,
    apiPath: string,
    body?: unknown,
    signal?: AbortSignal,
    timeoutMs?: number,
  ): Promise<string> {
    if (signal?.aborted) {
      return Promise.reject(new CodeVistaApiError(0, apiPath, `Request aborted for ${apiPath}.`));
    }
    const effectiveTimeoutMs = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : this.requestTimeoutMs;

    let resolved: { readonly targetUrl: URL; readonly baseOrigin: string; readonly authHeader?: string };
    try {
      resolved = this.resolveValidatedRequestTarget(apiPath);
    } catch (error) {
      return Promise.reject(error);
    }

    const encodedBody = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (resolved.authHeader) {
      headers.Authorization = resolved.authHeader;
    }
    if (encodedBody !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = String(Buffer.byteLength(encodedBody, "utf8"));
    }

    const transport = resolved.targetUrl.protocol === "https:" ? https : http;

    return new Promise<string>((resolve, reject) => {
      let finished = false;
      let req: http.ClientRequest | undefined;

      const onAbort = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        req?.destroy();
        reject(new CodeVistaApiError(0, apiPath, `Request aborted for ${apiPath}.`));
      };

      const cleanupAbort = (): void => {
        signal?.removeEventListener("abort", onAbort);
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      req = transport.request(
        resolved.targetUrl,
        {
          method,
          timeout: effectiveTimeoutMs,
          headers,
        },
        (res) => {
          const status = res.statusCode ?? 0;

          if (status >= 300 && status < 400) {
            const msg = this.buildBlockedRedirectMessage(
              status,
              res.headers.location,
              resolved.baseOrigin,
              resolved.authHeader,
            );
            res.resume();
            if (!finished) {
              finished = true;
              cleanupAbort();
              reject(new CodeVistaApiError(status, apiPath, msg));
            }
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;
          res.on("data", (chunk: Buffer | string) => {
            if (finished) {
              return;
            }
            const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
            totalBytes += buf.length;
            if (totalBytes > MAX_RESPONSE_BYTES) {
              finished = true;
              cleanupAbort();
              res.destroy();
              req?.destroy();
              reject(new CodeVistaApiError(status, apiPath, `${method} ${apiPath} response exceeded 32 MB safety limit.`));
              return;
            }
            chunks.push(buf);
          });

          res.on("end", () => {
            if (finished) {
              return;
            }
            finished = true;
            cleanupAbort();
            const text = Buffer.concat(chunks).toString("utf8");
            if (status >= 200 && status < 300) {
              resolve(text);
              return;
            }
            const safeBody = this.redactText(text.slice(0, MAX_ERROR_BODY_BYTES).trim(), resolved.authHeader);
            const rawGatewayAuth = status === 401 ? parseGatewayAuthRequiredPayload(text) : undefined;
            const gatewayAuthRequired = rawGatewayAuth
              ? {
                  ...rawGatewayAuth,
                  message: this.redactText(rawGatewayAuth.message, resolved.authHeader),
                  ...(rawGatewayAuth.brokerUrl
                    ? { brokerUrl: this.redactText(rawGatewayAuth.brokerUrl, resolved.authHeader) }
                    : {}),
                }
              : undefined;
            const message = gatewayAuthRequired
              ? gatewayAuthRequired.message
              : this.redactText(
                  `${method} ${apiPath} failed with HTTP ${status}${safeBody ? `: ${safeBody}` : ""}`,
                  resolved.authHeader,
                );
            reject(new CodeVistaApiError(status, apiPath, message, safeBody || undefined, gatewayAuthRequired));
          });

          res.on("error", (err) => {
            if (finished) {
              return;
            }
            finished = true;
            cleanupAbort();
            reject(
              new CodeVistaApiError(
                status,
                apiPath,
                this.redactText(`${method} ${apiPath} response failed: ${this.formatErrorMessage(err)}`, resolved.authHeader),
              ),
            );
          });
        },
      );

      req.on("timeout", () => {
        if (finished) {
          return;
        }
        finished = true;
        cleanupAbort();
        req?.destroy();
        reject(
          new CodeVistaApiError(
            0,
            apiPath,
            `${method} ${apiPath} timed out after ${effectiveTimeoutMs}ms. Try again or refresh the workbench if the server is busy.`,
          ),
        );
      });

      req.on("error", (err) => {
        if (finished) {
          return;
        }
        finished = true;
        cleanupAbort();
        reject(
          new CodeVistaApiError(
            0,
            apiPath,
            this.redactText(`${method} ${apiPath} failed: ${this.formatErrorMessage(err)}`, resolved.authHeader),
          ),
        );
      });

      if (encodedBody !== undefined) {
        req.write(encodedBody, "utf8");
      }
      req.end();
    });
  }

  private redactText(text: string, authHeader?: string): string {
    return redactSecretsFromText(text, [
      authHeader,
      process.env.CODEVISTA_PASSWORD,
      process.env.CODEVISTA_SERVER_PASSWORD,
    ]);
  }

  private toRedactedError(error: unknown, authHeader?: string): Error {
    if (error instanceof CodeVistaApiError) {
      return error;
    }
    const raw = this.formatErrorMessage(error);
    return new Error(this.redactText(raw, authHeader));
  }

  private formatErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }
}
