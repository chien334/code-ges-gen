import { execFile } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CodeVistaApiClient,
  CodeVistaApiError,
  CodeVistaServerEvent,
  isGatewayAuthRequiredError,
  PromptAgentAttachmentInput,
  PromptFileAttachmentInput,
  PromptSkillAttachmentInput,
  RawAgentInfo,
  RawArtifactInfo,
  RawAutomationInfo,
  RawCommandInfo,
  RawConfigEntry,
  RawFileDiff,
  RawFormInfo,
  RawJobInfo,
  RawMcpServer,
  RawModelInfo,
  RawPermissionRequest,
  RawSessionInfo,
  RawSessionMessage,
  RawSessionStats,
  RawSkillInfo,
  RawTokenUsage,
  AutomationCreateInput,
} from "./api-client.js";
import { resolveSafeWorkspacePath } from "./bridge.js";
import type { CodeVistaConfig, CodeVistaLocale, ResolvedLocale } from "./config.js";
import {
  DisposableLike,
  LocalServerManager,
  redactSecretsFromText,
  ServerStatusEvent,
  validateServerUrl,
} from "./server.js";
import type {
  ApprovalMode,
  AssistantPart,
  ContextAttachment,
  FocusStepItem,
  GateFinding,
  GateRunResult,
  GatewayAuthFlowState,
  GatewayAuthReason,
  GatewayStatus,
  HostToWorkbenchMessage,
  InspectorTab,
  MaintenancePresetInfo,
  MentionSearchItem,
  MessageToolPart,
  ModelRef,
  PendingForm,
  PendingFormField,
  PendingPermission,
  SessionStatsSummary,
  SidebarViewMode,
  SseConnectionState,
  TokenUsageSummary,
  ToolCallStatus,
  WorkbenchAgent,
  WorkbenchArtifact,
  WorkbenchAutomation,
  WorkbenchCommand,
  WorkbenchFileDiff,
  WorkbenchJob,
  WorkbenchMcpServer,
  WorkbenchMessage,
  WorkbenchModel,
  WorkbenchServerState,
  WorkbenchSession,
  WorkbenchSkill,
  WorkbenchSnapshot,
  WorkbenchToHostMessage,
  WorkflowGateBanner,
} from "./workbench-types.js";
import { WORKFLOW_QUICK_ITEMS as workflowQuickItems } from "./workflows.js";

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const SNAPSHOT_DEBOUNCE_MS = 140;
const REFRESH_COALESCE_MS = 350;
const TOOL_PROGRESS_REFRESH_MS = 650;
const VCS_DIFF_COOLDOWN_MS = 3_000;
const STREAM_DELTA_FLUSH_MS = 48;
const DEFAULT_MESSAGES_LIMIT = 100;
export const MAX_TOOL_OUTPUT_CHARS = 12_000;
export const MAX_DIFF_PATCH_CHARS = 24_000;
export const MAX_DIFF_FILES = 120;
const GATE_TIMEOUT_MS = 30_000;
const GATEWAY_INTEGRATION_ID = "codevista-gateway";
const GATEWAY_POLL_INTERVAL_MS = 1_500;
const GATEWAY_POLL_MAX_DURATION_MS = 10 * 60 * 1_000;

function truncateDisplayText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n… [truncated ${omitted} chars for display]`;
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function extractDeviceUserCode(url: string, instructions?: string): string | undefined {
  try {
    const parsed = new URL(url);
    const paramCode = parsed.searchParams.get("user_code")?.trim();
    if (paramCode) {
      return paramCode;
    }
  } catch {
    // Ignore malformed URL and fall back to instructions regex.
  }
  if (instructions) {
    const match = /(?:code|mã)\s*:\s*([A-Z0-9][A-Z0-9-]{3,})/i.exec(instructions);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return undefined;
}

function isValidGatewayReason(value: unknown): value is GatewayAuthReason {
  return value === "not_signed_in" || value === "expired" || value === "revoked" || value === "unreachable";
}

function areGatewayStatusesEqual(a: GatewayStatus | null, b: GatewayStatus | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export const MAINTENANCE_PRESETS: readonly MaintenancePresetInfo[] = [
  {
    id: "weekly-security-audit",
    cron: "0 9 * * 1",
    titleEn: "Weekly Security Audit",
    titleVi: "Kiểm tra bảo mật hàng tuần",
    descriptionEn:
      "Read-only weekly scan of recently changed files for vulnerabilities, hardcoded secrets, input validation gaps, and local-only egress compliance.",
    descriptionVi:
      "Quét chỉ đọc hàng tuần các file mới thay đổi để phát hiện lỗ hổng, khóa bí mật nhúng cứng, thiếu kiểm tra đầu vào và tuân thủ giới hạn kết nối cục bộ.",
    readOnly: true,
  },
  {
    id: "weekly-code-hygiene",
    cron: "0 10 * * 3",
    titleEn: "Weekly Code Hygiene",
    titleVi: "Vệ sinh mã nguồn hàng tuần",
    descriptionEn:
      "Read-only weekly review of recent commits for complexity hotspots, duplication, anti-patterns, and .simplifyignore-respecting refactor proposals.",
    descriptionVi:
      "Đánh giá chỉ đọc hàng tuần các commit gần đây để tìm điểm nóng độ phức tạp, mã trùng lặp, anti-pattern và đề xuất tái cấu trúc tôn trọng .simplifyignore.",
    readOnly: true,
  },
  {
    id: "weekly-test-coverage",
    cron: "0 10 * * 5",
    titleEn: "Weekly Test Coverage",
    titleVi: "Kiểm tra độ phủ test hàng tuần",
    descriptionEn:
      "Read-only weekly analysis identifying untested branches and modules, missing regression tests, and flaky test smells.",
    descriptionVi:
      "Phân tích chỉ đọc hàng tuần để xác định nhánh và module chưa có test, thiếu regression test và dấu hiệu test không ổn định.",
    readOnly: true,
  },
  {
    id: "monthly-deprecation-check",
    cron: "0 9 1 * *",
    titleEn: "Monthly Deprecation Check",
    titleVi: "Kiểm tra mã lỗi thời hàng tháng",
    descriptionEn:
      "Offline monthly read-only audit of local package.json/lockfile deprecated markers, TODO/FIXME/DEPRECATED comments, and migration risks.",
    descriptionVi:
      "Kiểm toán ngoại tuyến chỉ đọc hàng tháng đối với đánh dấu deprecated trong package.json/lockfile cục bộ, ghi chú TODO/FIXME/DEPRECATED và rủi ro nâng cấp.",
    readOnly: true,
  },
];

interface PresetPromptConfig {
  readonly subagent: string;
  readonly promptEn: string;
  readonly promptVi: string;
}

const PRESET_PROMPT_CONFIGS: Readonly<Record<string, PresetPromptConfig>> = {
  "weekly-security-audit": {
    subagent: "security-auditor",
    promptEn: [
      "Run a read-only security audit on recently changed files in the local repository.",
      "STRICT RULES: Strictly read-only, strictly offline, return a concise Markdown report with file paths and line numbers.",
    ].join("\n"),
    promptVi: [
      "Thực hiện kiểm tra bảo mật chỉ đọc trên các file thay đổi gần đây trong repository cục bộ.",
      "QUY TẮC NGHIÊM NGẶT: Chỉ đọc tuyệt đối, hoàn toàn ngoại tuyến, trả về báo cáo Markdown ngắn gọn kèm đường dẫn file và số dòng.",
    ].join("\n"),
  },
  "weekly-code-hygiene": {
    subagent: "code-reviewer",
    promptEn: [
      "Run a read-only code hygiene review on recent commits in the local repository respecting .simplifyignore.",
      "STRICT RULES: Strictly read-only, strictly offline, return a concise Markdown report.",
    ].join("\n"),
    promptVi: [
      "Thực hiện rà soát vệ sinh mã nguồn chỉ đọc trên các commit gần đây trong repository cục bộ, tôn trọng .simplifyignore.",
      "QUY TẮC NGHIÊM NGẶT: Chỉ đọc tuyệt đối, hoàn toàn ngoại tuyến, trả về báo cáo Markdown ngắn gọn.",
    ].join("\n"),
  },
  "weekly-test-coverage": {
    subagent: "test-engineer",
    promptEn: [
      "Run a read-only test coverage and quality analysis on the local repository.",
      "STRICT RULES: Strictly read-only, strictly offline, return a concise Markdown report.",
    ].join("\n"),
    promptVi: [
      "Thực hiện phân tích độ phủ và chất lượng test chỉ đọc trên repository cục bộ.",
      "QUY TẮC NGHIÊM NGẶT: Chỉ đọc tuyệt đối, hoàn toàn ngoại tuyến, trả về báo cáo Markdown ngắn gọn.",
    ].join("\n"),
  },
  "monthly-deprecation-check": {
    subagent: "code-reviewer",
    promptEn: [
      "Run a strictly offline, read-only deprecation audit on the local repository.",
      "STRICT RULES: Strictly read-only, strictly offline (zero remote registry queries), return a concise Markdown report.",
    ].join("\n"),
    promptVi: [
      "Thực hiện kiểm toán mã và phụ thuộc lỗi thời hoàn toàn ngoại tuyến, chỉ đọc trên repository cục bộ.",
      "QUY TẮC NGHIÊM NGẶT: Chỉ đọc tuyệt đối, hoàn toàn ngoại tuyến (không truy vấn registry từ xa), trả về báo cáo Markdown ngắn gọn.",
    ].join("\n"),
  },
};

export interface WorkbenchControllerOptions {
  readonly extensionPath: string;
  readonly serverManager: LocalServerManager;
  readonly getConfig: () => CodeVistaConfig;
  readonly resolveBinaryPath?: (config: CodeVistaConfig, extensionPath: string) => string | undefined;
  readonly resolveLocale?: (configured: CodeVistaLocale) => ResolvedLocale;
  readonly apiClient?: CodeVistaApiClient;
  readonly surface?: "sidebar" | "panel";
  readonly initialViewMode?: SidebarViewMode;
  readonly getWorkspaceRoot?: () => string | undefined;
  readonly getWorkspaceName?: () => string | undefined;
  readonly openDiff: (request: {
    readonly title?: string;
    readonly filePath?: string;
    readonly before: string;
    readonly after: string;
  }) => Promise<unknown>;
  readonly openFile?: (filePath: string, line?: number, column?: number) => Promise<void>;
  readonly openTerminal?: () => Promise<void>;
  readonly openEditorPanel?: () => Promise<void>;
  readonly openSettings?: (query?: string) => Promise<void>;
  readonly copyText?: (text: string) => Promise<void>;
  readonly insertAtCursor?: (text: string) => Promise<void>;
  readonly getSelectionContext?: () =>
    | { readonly text: string; readonly source?: string; readonly attachment?: ContextAttachment }
    | undefined;
  readonly getDiagnosticsContext?: (scope?: "auto" | "active" | "workspace") => {
    readonly text: string;
    readonly source?: string;
    readonly attachment?: ContextAttachment;
    readonly count?: number;
  };
  readonly getActiveDiagnosticsCount?: () => number;
  readonly getOpenEditorsCount?: () => number;
  readonly pickFilesToAttach?: () => Promise<readonly ContextAttachment[]>;
  readonly saveExportFile?: (suggestedFileName: string, content: string) => Promise<boolean>;
  readonly promptRenameSession?: (sessionID: string, currentTitle?: string) => Promise<string | undefined>;
  readonly openModelPicker?: () => Promise<void>;
  readonly openExternalUrl?: (url: string) => Promise<boolean>;
  readonly onViewModeChange?: (mode: SidebarViewMode) => Promise<void> | void;
  readonly runGateCommand?: (binaryPath: string, workspaceRoot: string) => Promise<GateRunResult>;
  readonly log?: (message: string) => void;
}

export interface DirectPromptOptions {
  readonly submit?: boolean;
  readonly focus?: boolean;
  readonly attachments?: readonly ContextAttachment[];
  readonly agent?: string;
  readonly model?: ModelRef;
  readonly newSession?: boolean;
}

export type AttachmentDataUrlValidationResult =
  | { readonly ok: true; readonly mimeType: string; readonly byteLength: number }
  | { readonly ok: false; readonly reason: "invalid-format" | "unsupported-mime" | "too-large"; readonly message: string };

export interface ConvertedAttachmentsResult {
  readonly ok: boolean;
  readonly files: readonly PromptFileAttachmentInput[];
  readonly agents: readonly PromptAgentAttachmentInput[];
  readonly skills: readonly PromptSkillAttachmentInput[];
  readonly inlineContexts: readonly string[];
  readonly error?: string;
}

interface RefreshScopeFlags {
  sessions?: boolean;
  messages?: boolean;
  catalogs?: boolean;
  mcp?: boolean;
  artifacts?: boolean;
  automations?: boolean;
  jobs?: boolean;
  permissionsAndForms?: boolean;
  vcsAndDiffs?: boolean;
  stats?: boolean;
}

type MutablePatch<T> = { -readonly [K in keyof T]?: T[K] };

function computeFocusText(
  steps: readonly FocusStepItem[],
  running: boolean,
  messages: readonly WorkbenchMessage[],
): string | undefined {
  const explicitFocus = extractFocusText(messages);
  if (explicitFocus) {
    return explicitFocus;
  }
  const inProgress = steps.find((step) => step.status === "in_progress");
  if (inProgress) {
    return inProgress.title;
  }
  if (!running) {
    return undefined;
  }
  const last = messages[messages.length - 1];
  if (last?.role === "assistant" && last.parts) {
    for (let i = last.parts.length - 1; i >= 0; i -= 1) {
      const part = last.parts[i];
      if (part.kind === "tool" && (part.status === "running" || part.status === "streaming")) {
        return `Running ${part.name}`;
      }
    }
  }
  return undefined;
}

export function extractFocusText(messages: readonly WorkbenchMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role !== "assistant" || !msg.parts) {
      continue;
    }
    for (let j = msg.parts.length - 1; j >= 0; j -= 1) {
      const part = msg.parts[j];
      if (part.kind !== "tool" || part.status === "error" || part.status === "streaming") {
        continue;
      }
      if (part.name.toLowerCase() === "update_focus") {
        const focus = part.input?.focus ?? part.metadata?.focus;
        if (typeof focus === "string" && focus.trim()) {
          return focus.trim();
        }
      }
    }
  }
  return undefined;
}

function defaultResolveLocale(configured: CodeVistaLocale): ResolvedLocale {
  if (configured === "en" || configured === "vi") {
    return configured;
  }
  const envLocale = (
    process.env.CODEVISTA_LOCALE ||
    process.env.LC_ALL ||
    process.env.LANG ||
    ""
  ).toLowerCase();
  return envLocale.startsWith("vi") ? "vi" : "en";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toEpochMs(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const num = Number(value);
    if (Number.isFinite(num)) {
      return num;
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return 0;
}

function toTokenSummary(tokens: RawTokenUsage | undefined): TokenUsageSummary | undefined {
  if (!tokens) {
    return undefined;
  }
  return {
    input: typeof tokens.input === "number" ? tokens.input : 0,
    output: typeof tokens.output === "number" ? tokens.output : 0,
    reasoning: typeof tokens.reasoning === "number" ? tokens.reasoning : 0,
    cacheRead: typeof tokens.cache?.read === "number" ? tokens.cache.read : 0,
    cacheWrite: typeof tokens.cache?.write === "number" ? tokens.cache.write : 0,
  };
}

function formatErrorValue(err: unknown): string | undefined {
  if (typeof err === "string" && err.trim()) {
    return err;
  }
  if (isRecord(err)) {
    if (typeof err.message === "string" && err.message.trim()) {
      return err.message;
    }
    if (typeof err.name === "string" && err.name.trim()) {
      return err.name;
    }
  }
  return undefined;
}

function formatContentBlocks(blocks: unknown): string {
  if (typeof blocks === "string") {
    return blocks;
  }
  if (!Array.isArray(blocks)) {
    return "";
  }
  const chunks: string[] = [];
  for (const item of blocks) {
    if (!isRecord(item)) {
      continue;
    }
    if (item.type === "text" && typeof item.text === "string") {
      chunks.push(item.text);
      continue;
    }
    if (item.type === "file" && typeof item.uri === "string") {
      const name = typeof item.name === "string" ? item.name : item.uri;
      chunks.push(`[file: ${name}]`);
    }
  }
  return chunks.join("\n");
}

function isWithinDirectory(rootDir: string, targetPath: string): boolean {
  const realRoot = resolveRealpathFallback(rootDir);
  const realTarget = resolveRealpathFallback(targetPath);
  return resolveSafeWorkspacePath(realRoot, realTarget) !== undefined;
}

function resolveRealpathFallback(targetPath: string): string {
  try {
    return realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

export function buildAutomationCreateInputFromPreset(
  presetId: string,
  locale: ResolvedLocale,
  directory?: string,
): AutomationCreateInput | undefined {
  const preset = MAINTENANCE_PRESETS.find((item) => item.id === presetId);
  const promptConfig = PRESET_PROMPT_CONFIGS[presetId];
  if (!preset || !promptConfig) {
    return undefined;
  }
  return {
    ...(directory ? { directory } : {}),
    name: locale === "vi" ? preset.titleVi : preset.titleEn,
    trigger: {
      type: "cron",
      cron: preset.cron,
    },
    action: {
      type: "prompt",
      prompt: locale === "vi" ? promptConfig.promptVi : promptConfig.promptEn,
      to: { subagent: promptConfig.subagent },
    },
  };
}

export function parseSlashInput(rawText: string): { readonly name: string; readonly args: string } | undefined {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("/")) {
    return undefined;
  }
  // Require whitespace or end-of-string after command name so file paths like "/etc/hosts" do not match.
  const match = trimmed.match(/^\/([a-zA-Z0-9][a-zA-Z0-9_-]*)(?:\s+([\s\S]*))?$/);
  if (!match) {
    return undefined;
  }
  return {
    name: match[1].toLowerCase(),
    args: (match[2] ?? "").trim(),
  };
}

export function parseLeadingSlashCommand(rawText: string): { readonly name: string; readonly args: string } | undefined {
  return parseSlashInput(rawText);
}

export function buildLocalSlashCommands(locale: ResolvedLocale = "en"): readonly WorkbenchCommand[] {
  const isVi = locale === "vi";
  const clientCommands: readonly WorkbenchCommand[] = [
    {
      name: "clear",
      description: isVi ? "Làm mới hội thoại (tạo phiên mới)" : "Start a fresh chat session",
      category: "session",
      source: "local",
      instant: true,
    },
    {
      name: "compact",
      description: isVi ? "Tóm tắt ngữ cảnh phiên hiện tại" : "Compact and summarize the active session context",
      category: "session",
      source: "local",
      instant: true,
    },
    {
      name: "fork",
      description: isVi ? "Nhân nhánh phiên hiện tại sang luồng mới" : "Fork the current session into a child thread",
      category: "session",
      source: "local",
      instant: true,
    },
    {
      name: "revert",
      description: isVi ? "Hoàn tác về điểm kiểm tra tin nhắn trước" : "Revert to the previous user checkpoint",
      category: "session",
      source: "local",
      instant: true,
    },
    {
      name: "export",
      description: isVi ? "Xuất lịch sử phiên ra Markdown hoặc JSON" : "Export the current session transcript",
      category: "session",
      source: "local",
      argsHint: "[markdown|json]",
      instant: true,
    },
    {
      name: "models",
      description: isVi ? "Xem hoặc chuyển đổi mô hình AI đang dùng" : "Inspect or switch the active AI model",
      category: "tools",
      source: "local",
      instant: true,
    },
    {
      name: "mcp",
      description: isVi ? "Mở bảng kiểm tra và kết nối máy chủ MCP" : "Open the MCP servers inspector tab",
      category: "mcp",
      source: "local",
      instant: true,
    },
    {
      name: "help",
      description: isVi ? "Hiển thị danh sách lệnh gạch chéo và phím tắt" : "Show available slash commands and shortcuts",
      category: "session",
      source: "local",
      instant: true,
    },
    {
      name: "status",
      description: isVi ? "Hiển thị trạng thái máy chủ, phiên và ngữ cảnh" : "Show server, session, and workspace status",
      category: "session",
      source: "local",
      instant: true,
    },
  ];

  const workflowCommands: WorkbenchCommand[] = [];
  const seen = new Set(clientCommands.map((cmd) => cmd.name));
  for (const item of workflowQuickItems) {
    const parsed = parseSlashInput(item.command);
    if (!parsed || seen.has(parsed.name)) {
      continue;
    }
    seen.add(parsed.name);
    workflowCommands.push({
      name: parsed.name,
      description: item.labelKey,
      category: parsed.name === "workflow" ? "workflow" : "sdlc",
      source: "server",
      argsHint: item.needsInput ? "<objective>" : undefined,
      instant: false,
    });
  }

  return [...clientCommands, ...workflowCommands];
}

export const LOCAL_SLASH_COMMANDS: readonly WorkbenchCommand[] = buildLocalSlashCommands("en").filter(
  (cmd) => cmd.source === "local",
);

export function mergeSlashCommands(
  serverCommands: readonly RawCommandInfo[],
  localeOrLocalCommands: ResolvedLocale | readonly WorkbenchCommand[] = "en",
): readonly WorkbenchCommand[] {
  const locals: readonly WorkbenchCommand[] =
    typeof localeOrLocalCommands === "string"
      ? buildLocalSlashCommands(localeOrLocalCommands)
      : localeOrLocalCommands;
  const byName = new Map<string, WorkbenchCommand>();

  for (const cmd of locals) {
    const key = cmd.name.replace(/^\/+/, "").trim().toLowerCase();
    if (!key) {
      continue;
    }
    byName.set(key, { ...cmd, name: key });
  }

  const workflowNames = new Set([
    "workflow",
    "plan",
    "grill-me",
    "learn",
    "boost",
    "teamwork",
    "schedule",
    "gate",
    "goal",
  ]);
  const sdlcNames = new Set([
    "spec",
    "planning",
    "constraints",
    "build",
    "test",
    "review",
    "code-simplify",
    "a11y",
    "webperf",
    "ship",
  ]);
  const toolNames = new Set(["skills", "agents"]);
  const localInstantNames = new Set(["clear", "compact", "fork", "revert", "export", "models", "mcp", "help", "status"]);

  for (const raw of serverCommands) {
    const name = raw.name.replace(/^\/+/, "").trim();
    if (!name) {
      continue;
    }
    const key = name.toLowerCase();
    const existing = byName.get(key);
    let category: WorkbenchCommand["category"] = existing?.category ?? "tools";
    if (workflowNames.has(key)) {
      category = "workflow";
    } else if (sdlcNames.has(key)) {
      category = "sdlc";
    } else if (key.startsWith("mcp")) {
      category = "mcp";
    } else if (toolNames.has(key)) {
      category = "tools";
    }
    const keepLocal = Boolean(existing?.source === "local" && (existing.instant || localInstantNames.has(key)));
    byName.set(key, {
      name,
      description: raw.description?.trim() || existing?.description || `/${name}`,
      category,
      source: keepLocal ? "local" : "server",
      argsHint: existing?.argsHint,
      instant: keepLocal ? true : false,
    });
  }

  return Array.from(byName.values());
}

export function reconstructDiffFromPatch(
  patch: string,
  status?: "added" | "deleted" | "modified",
): { readonly before: string; readonly after: string } {
  if (!patch) {
    return { before: "", after: "" };
  }

  const normalized = patch.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const beforeLines: string[] = [];
  const afterLines: string[] = [];
  let oldRemaining = 0;
  let newRemaining = 0;
  let inHunk = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Drop single trailing empty element produced by trailing newline at EOF.
    if (i === lines.length - 1 && line === "" && (!inHunk || (oldRemaining === 0 && newRemaining === 0))) {
      continue;
    }

    if (!inHunk) {
      const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (hunkMatch) {
        oldRemaining = hunkMatch[2] !== undefined ? Number.parseInt(hunkMatch[2], 10) : 1;
        newRemaining = hunkMatch[4] !== undefined ? Number.parseInt(hunkMatch[4], 10) : 1;
        inHunk = oldRemaining > 0 || newRemaining > 0;
        continue;
      }
      if (
        line.startsWith("diff --git") ||
        line.startsWith("index ") ||
        line.startsWith("new file mode") ||
        line.startsWith("deleted file mode") ||
        line.startsWith("rename ") ||
        line.startsWith("similarity index") ||
        line.startsWith("--- ") ||
        line.startsWith("+++ ") ||
        line.startsWith("===")
      ) {
        continue;
      }
      if (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) {
        inHunk = true;
      } else {
        continue;
      }
    }

    if (line.startsWith("\\ No newline at end of file")) {
      continue;
    }
    if (oldRemaining === 0 && newRemaining === 0) {
      if (line.startsWith("@@")) {
        const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
        oldRemaining = hunkMatch?.[2] !== undefined ? Number.parseInt(hunkMatch[2], 10) : 1;
        newRemaining = hunkMatch?.[4] !== undefined ? Number.parseInt(hunkMatch[4], 10) : 1;
        inHunk = oldRemaining > 0 || newRemaining > 0;
        continue;
      }
      if (
        line.startsWith("diff --git") ||
        line.startsWith("index ") ||
        line.startsWith("--- ") ||
        line.startsWith("+++ ")
      ) {
        inHunk = false;
        continue;
      }
    }

    if (line.startsWith("+")) {
      afterLines.push(line.slice(1));
      if (newRemaining > 0) {
        newRemaining -= 1;
      }
    } else if (line.startsWith("-")) {
      beforeLines.push(line.slice(1));
      if (oldRemaining > 0) {
        oldRemaining -= 1;
      }
    } else if (line.startsWith(" ")) {
      const content = line.slice(1);
      beforeLines.push(content);
      afterLines.push(content);
      if (oldRemaining > 0) {
        oldRemaining -= 1;
      }
      if (newRemaining > 0) {
        newRemaining -= 1;
      }
    } else {
      beforeLines.push(line);
      afterLines.push(line);
      if (oldRemaining > 0) {
        oldRemaining -= 1;
      }
      if (newRemaining > 0) {
        newRemaining -= 1;
      }
    }

    if (oldRemaining === 0 && newRemaining === 0 && lines.some((l) => l.startsWith("@@"))) {
      inHunk = false;
    }
  }

  const before = status === "added" && beforeLines.length === 0 ? "" : beforeLines.join("\n");
  const after = status === "deleted" && afterLines.length === 0 ? "" : afterLines.join("\n");
  return { before, after };
}

export function normalizeSession(raw: RawSessionInfo): WorkbenchSession {
  const created = toEpochMs(raw.time?.created);
  const updated = toEpochMs(raw.time?.updated) || created;
  return {
    id: raw.id,
    title: raw.title?.trim() || "Untitled session",
    parentID: raw.parentID,
    agent: raw.agent,
    model: raw.model
      ? {
          id: raw.model.id,
          providerID: raw.model.providerID,
          variant: raw.model.variant,
        }
      : undefined,
    outcome: raw.outcome,
    tokens: toTokenSummary(raw.tokens),
    cost: typeof raw.cost === "number" ? raw.cost : undefined,
    createdAt: created,
    updatedAt: updated,
    hasPendingRevert: Boolean(raw.revert),
    archived: Boolean(raw.time?.archived),
  };
}

function normalizeToolStatus(status: unknown): ToolCallStatus {
  if (status === "streaming" || status === "running" || status === "completed" || status === "error") {
    return status;
  }
  return "running";
}

function normalizeAssistantParts(rawContent: unknown): {
  readonly parts: readonly AssistantPart[];
  readonly text: string;
} {
  if (!Array.isArray(rawContent)) {
    return { parts: [], text: "" };
  }

  const parts: AssistantPart[] = [];
  const textSegments: string[] = [];
  let textOrdinal = 0;
  let reasoningOrdinal = 0;

  for (const item of rawContent) {
    if (!isRecord(item) || typeof item.type !== "string") {
      continue;
    }

    if (item.type === "text") {
      const text = typeof item.text === "string" ? item.text : "";
      parts.push({ kind: "text", ordinal: textOrdinal++, text });
      if (text) {
        textSegments.push(text);
      }
      continue;
    }

    if (item.type === "reasoning") {
      const text = typeof item.text === "string" ? item.text : "";
      const timeObj = isRecord(item.time) ? item.time : undefined;
      parts.push({
        kind: "reasoning",
        ordinal: reasoningOrdinal++,
        text,
        startedAt: timeObj ? toEpochMs(timeObj.created) || undefined : undefined,
        completedAt: timeObj && timeObj.completed !== undefined ? toEpochMs(timeObj.completed) || undefined : undefined,
      });
      continue;
    }

    if (item.type === "tool") {
      const stateObj = isRecord(item.state) ? item.state : {};
      const status = normalizeToolStatus(stateObj.status);
      const timeObj = isRecord(item.time) ? item.time : undefined;

      let input: Record<string, unknown> | undefined;
      if (isRecord(stateObj.input)) {
        input = stateObj.input;
      } else if (typeof stateObj.input === "string" && stateObj.input.trim()) {
        try {
          const parsed = JSON.parse(stateObj.input);
          input = isRecord(parsed) ? parsed : { raw: stateObj.input };
        } catch {
          input = { raw: stateObj.input };
        }
      }

      const rawOutputText = stateObj.content !== undefined ? formatContentBlocks(stateObj.content) : undefined;
      const outputText = rawOutputText ? truncateDisplayText(rawOutputText, MAX_TOOL_OUTPUT_CHARS) : undefined;
      const errorText = status === "error" ? formatErrorValue(stateObj.error) : undefined;
      const metadata = isRecord(stateObj.metadata) ? stateObj.metadata : undefined;

      const toolPart: MessageToolPart = {
        kind: "tool",
        id: typeof item.id === "string" ? item.id : `tool-${parts.length}`,
        name: typeof item.name === "string" ? item.name : "tool",
        status,
        input,
        outputText: outputText || undefined,
        errorText,
        metadata,
        startedAt: timeObj ? toEpochMs(timeObj.created) || undefined : undefined,
        completedAt: timeObj && timeObj.completed !== undefined ? toEpochMs(timeObj.completed) || undefined : undefined,
      };
      parts.push(toolPart);
    }
  }

  return {
    parts,
    text: textSegments.join("\n\n"),
  };
}

export function normalizeMessages(rawMessages: readonly RawSessionMessage[]): readonly WorkbenchMessage[] {
  const result: WorkbenchMessage[] = [];

  for (let idx = 0; idx < rawMessages.length; idx += 1) {
    const raw = rawMessages[idx];
    if (!isRecord(raw) || typeof raw.type !== "string") {
      continue;
    }

    const msgType = raw.type;
    if (
      msgType === "idle" ||
      msgType === "agent-switched" ||
      msgType === "model-switched" ||
      msgType === "location-switched"
    ) {
      continue;
    }

    const timeObj = isRecord(raw.time) ? raw.time : undefined;
    const createdAt = timeObj ? toEpochMs(timeObj.created) : 0;
    const completedAt =
      timeObj && timeObj.completed !== undefined ? toEpochMs(timeObj.completed) || undefined : undefined;
    const id = typeof raw.id === "string" ? raw.id : `msg-${idx}`;
    const metadata = isRecord(raw.metadata) ? raw.metadata : undefined;

    if (msgType === "user") {
      const attachments: { readonly name: string; readonly uri?: string; readonly kind?: string }[] = [];
      if (Array.isArray(raw.files)) {
        for (const file of raw.files) {
          if (!isRecord(file)) {
            continue;
          }
          const uri =
            typeof file.uri === "string"
              ? file.uri
              : isRecord(file.source) && typeof file.source.uri === "string"
                ? file.source.uri
                : undefined;
          const name = typeof file.name === "string" ? file.name : uri ?? "file";
          const mime = typeof file.mime === "string" ? file.mime.toLowerCase() : "";
          const kind = mime.startsWith("image/") || (uri?.startsWith("data:image/") ?? false) ? "image" : "file";
          attachments.push({ name, uri, kind });
        }
      }
      if (Array.isArray(raw.agents)) {
        for (const ag of raw.agents) {
          if (isRecord(ag) && typeof ag.name === "string") {
            attachments.push({ name: `@${ag.name}`, kind: "agent" });
          }
        }
      }
      if (Array.isArray(raw.skills)) {
        for (const sk of raw.skills) {
          if (isRecord(sk) && typeof sk.id === "string") {
            attachments.push({ name: typeof sk.name === "string" ? sk.name : sk.id, kind: "skill" });
          }
        }
      }

      result.push({
        id,
        role: "user",
        createdAt,
        text: typeof raw.text === "string" ? raw.text : "",
        attachments: attachments.length > 0 ? attachments : undefined,
        metadata,
      });
      continue;
    }

    if (msgType === "assistant") {
      const { parts, text } = normalizeAssistantParts(raw.content);
      const modelObj = isRecord(raw.model) ? raw.model : undefined;
      const model: ModelRef | undefined =
        modelObj && typeof modelObj.id === "string" && typeof modelObj.providerID === "string"
          ? {
              id: modelObj.id,
              providerID: modelObj.providerID,
              variant: typeof modelObj.variant === "string" ? modelObj.variant : undefined,
            }
          : undefined;
      const errorText = formatErrorValue(raw.error);
      const finish = typeof raw.finish === "string" ? raw.finish : undefined;

      result.push({
        id,
        role: "assistant",
        createdAt,
        completedAt,
        text,
        parts,
        agent: typeof raw.agent === "string" ? raw.agent : undefined,
        model,
        streaming: !completedAt && !finish && !errorText,
        errorText,
        metadata,
      });
      continue;
    }

    if (msgType === "shell") {
      const outputText =
        typeof raw.output === "string"
          ? raw.output
          : isRecord(raw.output) && typeof raw.output.text === "string"
            ? raw.output.text
            : isRecord(raw.output) && typeof raw.output.output === "string"
              ? raw.output.output
              : "";
      const rawStatus = raw.status;
      const shellStatus =
        rawStatus === "running" || rawStatus === "exited" || rawStatus === "timeout" || rawStatus === "killed"
          ? rawStatus
          : completedAt
            ? "exited"
            : "running";

      result.push({
        id,
        role: "shell",
        createdAt,
        completedAt,
        text: outputText ? truncateDisplayText(outputText, MAX_TOOL_OUTPUT_CHARS) : "",
        shellCommand: typeof raw.command === "string" ? raw.command : undefined,
        shellStatus,
        shellExit: typeof raw.exit === "number" || typeof raw.exit === "string" ? raw.exit : undefined,
        metadata,
      });
      continue;
    }

    if (msgType === "compaction") {
      const status =
        raw.status === "running" || raw.status === "completed" || raw.status === "failed" ? raw.status : "completed";
      const summary = typeof raw.summary === "string" ? raw.summary : "";
      const errText = formatErrorValue(raw.error);
      result.push({
        id,
        role: "compaction",
        createdAt,
        completedAt,
        text: summary || errText || "",
        compactionStatus: status,
        errorText: errText,
        metadata,
      });
      continue;
    }

    if (msgType === "synthetic") {
      result.push({
        id,
        role: "synthetic",
        createdAt,
        text: typeof raw.text === "string" ? raw.text : "",
        description: typeof raw.description === "string" ? raw.description : undefined,
        metadata,
      });
      continue;
    }

    if (msgType === "system") {
      result.push({
        id,
        role: "system",
        createdAt,
        text: typeof raw.text === "string" ? raw.text : "",
        description: typeof raw.description === "string" ? raw.description : undefined,
        metadata,
      });
      continue;
    }

    if (msgType === "skill") {
      const skillName = typeof raw.name === "string" ? raw.name : typeof raw.skill === "string" ? raw.skill : "skill";
      result.push({
        id,
        role: "system",
        createdAt,
        text: typeof raw.text === "string" ? raw.text : "",
        description: skillName,
        metadata,
      });
    }
  }

  result.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return result;
}

function normalizeStepStatus(raw: unknown): FocusStepItem["status"] {
  if (raw === "done" || raw === "completed") {
    return "done";
  }
  if (raw === "skipped" || raw === "cancelled") {
    return "skipped";
  }
  if (raw === "in_progress" || raw === "running") {
    return "in_progress";
  }
  if (raw === "failed" || raw === "error") {
    return "failed";
  }
  return "pending";
}

function extractStepItemsFromArray(rawList: unknown): FocusStepItem[] | undefined {
  if (!Array.isArray(rawList)) {
    return undefined;
  }
  const steps: FocusStepItem[] = [];
  for (const item of rawList) {
    if (!isRecord(item)) {
      continue;
    }
    const rawTitle = typeof item.title === "string" ? item.title : typeof item.content === "string" ? item.content : "";
    const title = rawTitle.trim();
    if (!title) {
      continue;
    }
    steps.push({
      title,
      status: normalizeStepStatus(item.status),
    });
  }
  return steps;
}

export function extractProgressSteps(messages: readonly WorkbenchMessage[]): readonly FocusStepItem[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role !== "assistant" || !msg.parts) {
      continue;
    }
    for (let j = msg.parts.length - 1; j >= 0; j -= 1) {
      const part = msg.parts[j];
      if (part.kind !== "tool" || part.status === "error" || part.status === "streaming") {
        continue;
      }
      const toolName = part.name.toLowerCase();
      if (toolName !== "todowrite" && toolName !== "update_steps" && toolName !== "todo_write") {
        continue;
      }
      const fromMeta = part.metadata?.todos ?? part.metadata?.steps;
      const parsedMeta = extractStepItemsFromArray(fromMeta);
      if (parsedMeta !== undefined) {
        return parsedMeta;
      }
      const fromInput = part.input?.todos ?? part.input?.steps;
      const parsedInput = extractStepItemsFromArray(fromInput);
      if (parsedInput !== undefined) {
        return parsedInput;
      }
    }
  }
  return [];
}

function parseWorkflowTextSummary(text: string): Partial<WorkflowGateBanner> | undefined {
  const headerMatch = text.match(/(?:Workflow|Quy trình)\s+\[([^\]]+)\]/i);
  const statusMatch = text.match(/^-\s*(?:Status|Trạng thái):\s*(.+)$/im);
  const stageMatch = text.match(/^-\s*(?:Stage|Bước hiện tại):\s*([^\n(]+)/im);
  const objectiveMatch = text.match(/^-\s*(?:Objective|Mục tiêu):\s*(.+)$/im);

  if (!headerMatch && !statusMatch) {
    return undefined;
  }

  const rawStatus = statusMatch?.[1]?.trim().toLowerCase() ?? "";
  const terminal = rawStatus === "completed" || rawStatus === "aborted" || rawStatus === "failed";
  const awaitingApproval = rawStatus === "awaiting_approval";
  const paused = rawStatus === "paused";

  return {
    active: !terminal,
    pipeline: headerMatch?.[1]?.trim(),
    stage: stageMatch?.[1]?.trim(),
    summary: objectiveMatch?.[1]?.trim(),
    awaitingApproval,
    paused,
  };
}

export function extractWorkflowGate(
  messages: readonly WorkbenchMessage[],
  session?: RawSessionInfo,
): WorkflowGateBanner | undefined {
  if (session?.metadata && isRecord(session.metadata.workflow)) {
    const wf = session.metadata.workflow;
    const status = typeof wf.status === "string" ? wf.status.toLowerCase() : "running";
    const terminal = status === "completed" || status === "aborted" || status === "failed";
    const stages = Array.isArray(wf.stages) ? wf.stages : undefined;
    const idx = typeof wf.stageIndex === "number" ? wf.stageIndex : 0;
    const stageFromArr = stages && typeof stages[idx] === "string" ? stages[idx] : undefined;
    return {
      active: !terminal,
      pipeline: typeof wf.kind === "string" ? wf.kind : undefined,
      stage: typeof wf.stage === "string" ? wf.stage : stageFromArr,
      summary: typeof wf.note === "string" ? wf.note : typeof wf.objective === "string" ? wf.objective : undefined,
      awaitingApproval: status === "awaiting_approval",
      paused: status === "paused",
    };
  }

  let latestBanner: WorkflowGateBanner | undefined;

  for (const msg of messages) {
    if (msg.metadata?.source === "workflow") {
      const kind = typeof msg.metadata.kind === "string" ? msg.metadata.kind : undefined;
      if (kind === "automations.list" || kind === "automations.install" || kind === "help") {
        continue;
      }
      const parsed = parseWorkflowTextSummary(msg.text);
      if (parsed) {
        latestBanner = {
          active: parsed.active ?? true,
          pipeline: parsed.pipeline ?? kind ?? latestBanner?.pipeline,
          stage: parsed.stage ?? (typeof msg.metadata.stage === "string" ? msg.metadata.stage : latestBanner?.stage),
          summary: parsed.summary ?? msg.description ?? latestBanner?.summary,
          awaitingApproval: Boolean(parsed.awaitingApproval),
          paused: parsed.paused,
        };
        continue;
      }

      const stage = typeof msg.metadata.stage === "string" ? msg.metadata.stage : undefined;
      const descLower = msg.description?.toLowerCase() ?? "";
      if (descLower.includes("aborted")) {
        latestBanner = {
          active: false,
          pipeline: latestBanner?.pipeline ?? kind,
          stage: latestBanner?.stage ?? stage,
          summary: msg.description,
          awaitingApproval: false,
          paused: false,
        };
      } else if (descLower.includes("paused")) {
        latestBanner = {
          active: true,
          pipeline: latestBanner?.pipeline ?? kind,
          stage: latestBanner?.stage ?? stage,
          summary: msg.description,
          awaitingApproval: false,
          paused: true,
        };
      } else if (descLower.includes("resumed")) {
        latestBanner = {
          active: true,
          pipeline: latestBanner?.pipeline ?? kind,
          stage: latestBanner?.stage ?? stage,
          summary: msg.description,
          awaitingApproval: false,
          paused: false,
        };
      } else if (msg.text.includes("STOP FOR USER APPROVAL") || msg.text.includes("/workflow approve")) {
        latestBanner = {
          active: true,
          pipeline: kind ?? latestBanner?.pipeline,
          stage: stage ?? latestBanner?.stage ?? "approval",
          summary: msg.description ?? latestBanner?.summary,
          awaitingApproval: true,
          paused: false,
        };
      } else if (kind || stage) {
        latestBanner = {
          active: true,
          pipeline: kind ?? latestBanner?.pipeline,
          stage: stage ?? latestBanner?.stage,
          summary: msg.description ?? latestBanner?.summary,
          awaitingApproval: false,
          paused: false,
        };
      }
      continue;
    }

    if (
      msg.role === "assistant" &&
      latestBanner?.active &&
      !latestBanner.awaitingApproval &&
      (msg.text.includes("/workflow approve") || msg.text.includes("STOP FOR USER APPROVAL"))
    ) {
      latestBanner = {
        ...latestBanner,
        stage: "approval",
        awaitingApproval: true,
      };
    }
  }

  return latestBanner?.active ? latestBanner : undefined;
}

export function extractWorkflowBanner(
  session: RawSessionInfo | undefined,
  messages: readonly WorkbenchMessage[],
): WorkflowGateBanner | undefined {
  return extractWorkflowGate(messages, session);
}

const ALLOWED_IMAGE_DATA_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function validateAttachmentDataUrl(dataUrl: string): AttachmentDataUrlValidationResult {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
    return {
      ok: false,
      reason: "invalid-format",
      message: "Attachment URL is not a valid data URL.",
    };
  }
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    return {
      ok: false,
      reason: "invalid-format",
      message: "Malformed data URL attachment (missing payload separator).",
    };
  }

  const header = dataUrl.slice(5, commaIdx).trim().toLowerCase();
  const segments = header.split(";").map((part) => part.trim()).filter((part) => part.length > 0);
  const mimeType = segments[0] ?? "";
  const isBase64 = segments.slice(1).includes("base64");

  if (!mimeType || !isBase64) {
    return {
      ok: false,
      reason: "invalid-format",
      message: "Only base64-encoded image data URLs are allowed.",
    };
  }

  if (mimeType === "image/svg+xml" || !ALLOWED_IMAGE_DATA_MIMES.has(mimeType)) {
    return {
      ok: false,
      reason: "unsupported-mime",
      message: `Unsupported attachment MIME type "${mimeType}". Allowed: image/png, image/jpeg, image/webp, image/gif.`,
    };
  }

  const payload = dataUrl.slice(commaIdx + 1).trim();
  if (!payload || payload.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
    return {
      ok: false,
      reason: "invalid-format",
      message: "Data URL payload contains invalid base64 encoding.",
    };
  }

  const byteLength = Buffer.byteLength(payload, "base64");
  if (byteLength <= 0) {
    return {
      ok: false,
      reason: "invalid-format",
      message: "Data URL attachment payload is empty.",
    };
  }
  if (byteLength > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      reason: "too-large",
      message: "Attachment exceeds the 20 MB size limit.",
    };
  }

  return {
    ok: true,
    mimeType,
    byteLength,
  };
}

export function validateAttachmentForPrompt(
  attachment: ContextAttachment,
  workspaceRoot?: string,
):
  | {
      readonly ok: true;
      readonly file?: PromptFileAttachmentInput;
      readonly agent?: PromptAgentAttachmentInput;
      readonly skill?: PromptSkillAttachmentInput;
      readonly inlineContext?: string;
    }
  | { readonly ok: false; readonly reason: string } {
  const mimeLower = attachment.mimeType?.trim().toLowerCase().split(";")[0]?.trim() ?? "";
  if (mimeLower === "image/svg+xml") {
    return { ok: false, reason: `SVG attachments are blocked by security policy (${attachment.label}).` };
  }
  if (attachment.kind === "image" && mimeLower && !ALLOWED_IMAGE_DATA_MIMES.has(mimeLower)) {
    return {
      ok: false,
      reason: `Unsupported image attachment MIME type "${mimeLower}" (${attachment.label}).`,
    };
  }

  if (attachment.kind === "agent") {
    const name = attachment.label.replace(/^@+/, "").trim();
    if (!name) {
      return { ok: false, reason: "Agent attachment is missing a valid agent name." };
    }
    return { ok: true, agent: { name } };
  }

  if (attachment.kind === "skill") {
    const skillId = (attachment.detail?.trim() || attachment.label.replace(/^@+/, "").trim());
    if (!skillId) {
      return { ok: false, reason: "Skill attachment is missing a skill ID." };
    }
    return { ok: true, skill: { id: skillId } };
  }

  const rawUri = attachment.uri?.trim();
  if (rawUri) {
    if (rawUri.startsWith("data:")) {
      const checked = validateAttachmentDataUrl(rawUri);
      if (!checked.ok) {
        return { ok: false, reason: `${checked.message} (${attachment.label})` };
      }
      return {
        ok: true,
        file: {
          uri: rawUri,
          source: { type: "inline" },
          name: attachment.label,
        },
      };
    }

    if (rawUri.startsWith("file://")) {
      if (!workspaceRoot?.trim()) {
        return { ok: false, reason: `Cannot verify workspace containment for "${attachment.label}" without an open workspace.` };
      }
      let fsPath: string;
      try {
        fsPath = fileURLToPath(rawUri);
      } catch {
        return { ok: false, reason: `Invalid file URI for "${attachment.label}".` };
      }
      if (path.extname(fsPath).toLowerCase() === ".svg") {
        return { ok: false, reason: `SVG file attachments are blocked by security policy (${attachment.label}).` };
      }
      const contained = resolveSafeWorkspacePath(workspaceRoot, fsPath);
      if (!contained || !isWithinDirectory(workspaceRoot, contained)) {
        return {
          ok: false,
          reason: `Blocked attachment "${attachment.label}" outside the current workspace.`,
        };
      }
      try {
        const stats = statSync(contained);
        if (stats.isFile() && stats.size > MAX_ATTACHMENT_BYTES) {
          return {
            ok: false,
            reason: `Attachment "${attachment.label}" exceeds the 20 MB size limit.`,
          };
        }
      } catch {
        return {
          ok: false,
          reason: `Attachment file "${attachment.label}" does not exist or cannot be read.`,
        };
      }
      return {
        ok: true,
        file: {
          uri: rawUri,
          source: { type: "uri", uri: rawUri },
          name: attachment.label,
        },
      };
    }

    return {
      ok: false,
      reason: `Unsupported attachment URI scheme for "${attachment.label}". Only local workspace file:// and safe data: URLs are allowed.`,
    };
  }

  const inlineText = attachment.text?.trim() || attachment.preview?.trim();
  if (inlineText) {
    if (Buffer.byteLength(inlineText, "utf8") > MAX_ATTACHMENT_BYTES) {
      return { ok: false, reason: `Attachment "${attachment.label}" exceeds the 20 MB size limit.` };
    }
    return {
      ok: true,
      inlineContext: `[${attachment.kind}: ${attachment.label}]\n${inlineText}`,
    };
  }

  return { ok: true };
}

export function validateAndConvertAttachments(
  attachments: readonly ContextAttachment[] | undefined,
  workspaceRoot?: string,
): ConvertedAttachmentsResult {
  if (!attachments || attachments.length === 0) {
    return { ok: true, files: [], agents: [], skills: [], inlineContexts: [] };
  }

  const files: PromptFileAttachmentInput[] = [];
  const agents: PromptAgentAttachmentInput[] = [];
  const skills: PromptSkillAttachmentInput[] = [];
  const inlineContexts: string[] = [];

  for (const item of attachments) {
    const validated = validateAttachmentForPrompt(item, workspaceRoot);
    if (!validated.ok) {
      return {
        ok: false,
        files: [],
        agents: [],
        skills: [],
        inlineContexts: [],
        error: validated.reason,
      };
    }
    if (validated.file) {
      files.push(validated.file);
    }
    if (validated.agent) {
      agents.push(validated.agent);
    }
    if (validated.skill) {
      skills.push(validated.skill);
    }
    if (validated.inlineContext) {
      inlineContexts.push(validated.inlineContext);
    }
  }

  return { ok: true, files, agents, skills, inlineContexts };
}

export function parseWorkbenchMessage(raw: unknown): WorkbenchToHostMessage | undefined {
  if (!isRecord(raw) || typeof raw.type !== "string") {
    return undefined;
  }
  switch (raw.type) {
    case "webviewReady":
    case "refreshAll":
    case "openEditorPanel":
    case "openTerminal":
    case "restartServer":
    case "requestSelection":
    case "requestGitDiffAttachment":
    case "pickFilesToAttach":
    case "runGate":
    case "gatewaySignInBrowser":
    case "gatewaySignInDevice":
    case "gatewayCancelSignIn":
    case "gatewaySignOut":
    case "gatewayOpenAuthUrl":
      return { type: raw.type };

    case "gatewaySubmitRedirect":
      if (typeof raw.redirectUrl === "string") {
        return { type: "gatewaySubmitRedirect", redirectUrl: raw.redirectUrl };
      }
      return undefined;

    case "gatewayRefreshStatus":
      return {
        type: "gatewayRefreshStatus",
        verify: typeof raw.verify === "boolean" ? raw.verify : undefined,
      };

    case "refreshInspector":
      if (
        raw.tab === "changes" ||
        raw.tab === "tasks" ||
        raw.tab === "artifacts" ||
        raw.tab === "skills" ||
        raw.tab === "mcp" ||
        raw.tab === "schedule"
      ) {
        return { type: "refreshInspector", tab: raw.tab };
      }
      return undefined;

    case "inspectorState":
      if (
        typeof raw.open === "boolean" &&
        (raw.tab === "changes" ||
          raw.tab === "tasks" ||
          raw.tab === "artifacts" ||
          raw.tab === "skills" ||
          raw.tab === "mcp" ||
          raw.tab === "schedule")
      ) {
        return { type: "inspectorState", open: raw.open, tab: raw.tab };
      }
      return undefined;

    case "setViewMode":
      if (raw.mode === "native" || raw.mode === "webui") {
        return { type: "setViewMode", mode: raw.mode };
      }
      return undefined;

    case "openSettings":
      return { type: "openSettings", query: typeof raw.query === "string" ? raw.query : undefined };

    case "openFile":
      if (typeof raw.path === "string" && raw.path.trim()) {
        return {
          type: "openFile",
          path: raw.path,
          line: typeof raw.line === "number" ? raw.line : undefined,
          column: typeof raw.column === "number" ? raw.column : undefined,
        };
      }
      return undefined;

    case "openDiff":
      if (typeof raw.before === "string" && typeof raw.after === "string") {
        return {
          type: "openDiff",
          before: raw.before,
          after: raw.after,
          title: typeof raw.title === "string" ? raw.title : undefined,
          filePath: typeof raw.filePath === "string" ? raw.filePath : undefined,
        };
      }
      return undefined;

    case "openPatchDiff":
      if (typeof raw.file === "string" && raw.file.trim() && (raw.source === "session" || raw.source === "vcs")) {
        return {
          type: "openPatchDiff",
          file: raw.file,
          source: raw.source,
          patch: typeof raw.patch === "string" ? raw.patch : undefined,
        };
      }
      return undefined;

    case "openArtifact":
      if (typeof raw.id === "string" && typeof raw.title === "string") {
        return {
          type: "openArtifact",
          id: raw.id,
          title: raw.title,
          url: typeof raw.url === "string" ? raw.url : undefined,
          entry: typeof raw.entry === "string" ? raw.entry : undefined,
        };
      }
      return undefined;

    case "copyText":
    case "insertAtCursor":
      if (typeof raw.text === "string") {
        return { type: raw.type, text: raw.text };
      }
      return undefined;

    case "requestDiagnostics":
      return {
        type: "requestDiagnostics",
        scope: raw.scope === "active" || raw.scope === "workspace" || raw.scope === "auto" ? raw.scope : undefined,
      };

    case "searchMentions":
      if (typeof raw.requestId === "string" && typeof raw.query === "string") {
        return { type: "searchMentions", requestId: raw.requestId, query: raw.query };
      }
      return undefined;

    case "createSession":
      return { type: "createSession", title: typeof raw.title === "string" ? raw.title : undefined };

    case "selectSession":
    case "deleteSession":
    case "commitRevert":
    case "clearRevert":
      if (typeof raw.sessionID === "string" && raw.sessionID.trim()) {
        return { type: raw.type, sessionID: raw.sessionID };
      }
      return undefined;

    case "renameSession":
      if (typeof raw.sessionID === "string" && raw.sessionID.trim()) {
        return {
          type: "renameSession",
          sessionID: raw.sessionID,
          title: typeof raw.title === "string" ? raw.title : undefined,
        };
      }
      return undefined;

    case "forkSession":
      if (typeof raw.sessionID === "string" && raw.sessionID.trim()) {
        return {
          type: "forkSession",
          sessionID: raw.sessionID,
          beforeMessageID: typeof raw.beforeMessageID === "string" ? raw.beforeMessageID : undefined,
        };
      }
      return undefined;

    case "compactSession":
    case "interruptSession":
      return {
        type: raw.type,
        sessionID: typeof raw.sessionID === "string" && raw.sessionID.trim() ? raw.sessionID : undefined,
      };

    case "revertSession":
      if (typeof raw.sessionID === "string" && typeof raw.messageID === "string") {
        return {
          type: "revertSession",
          sessionID: raw.sessionID,
          messageID: raw.messageID,
          files: typeof raw.files === "boolean" ? raw.files : undefined,
        };
      }
      return undefined;

    case "exportSession":
      return {
        type: "exportSession",
        sessionID: typeof raw.sessionID === "string" && raw.sessionID.trim() ? raw.sessionID : undefined,
        format: raw.format === "json" ? "json" : "markdown",
      };

    case "sendPrompt":
      if (typeof raw.text === "string") {
        const model =
          isRecord(raw.model) && typeof raw.model.id === "string" && typeof raw.model.providerID === "string"
            ? {
                id: raw.model.id,
                providerID: raw.model.providerID,
                variant: typeof raw.model.variant === "string" ? raw.model.variant : undefined,
              }
            : undefined;
        return {
          type: "sendPrompt",
          text: raw.text,
          attachments: Array.isArray(raw.attachments) ? (raw.attachments as readonly ContextAttachment[]) : undefined,
          agent: typeof raw.agent === "string" ? raw.agent : undefined,
          model,
        };
      }
      return undefined;

    case "runCommand":
      if (typeof raw.name === "string" && raw.name.trim()) {
        return {
          type: "runCommand",
          name: raw.name.trim(),
          args: typeof raw.args === "string" ? raw.args : undefined,
          attachments: Array.isArray(raw.attachments) ? (raw.attachments as readonly ContextAttachment[]) : undefined,
        };
      }
      return undefined;

    case "runShell":
      if (typeof raw.command === "string" && raw.command.trim()) {
        return { type: "runShell", command: raw.command };
      }
      return undefined;

    case "selectAgent":
      if (typeof raw.agent === "string" && raw.agent.trim()) {
        return { type: "selectAgent", agent: raw.agent.trim() };
      }
      return undefined;

    case "selectModel":
      if (isRecord(raw.model) && typeof raw.model.id === "string" && typeof raw.model.providerID === "string") {
        return {
          type: "selectModel",
          model: {
            id: raw.model.id,
            providerID: raw.model.providerID,
            variant: typeof raw.model.variant === "string" ? raw.model.variant : undefined,
          },
        };
      }
      return undefined;

    case "selectApprovalMode":
      if (raw.mode === "semi-auto" || raw.mode === "step" || raw.mode === "auto") {
        return { type: "selectApprovalMode", mode: raw.mode };
      }
      return undefined;

    case "replyPermission":
      if (
        typeof raw.sessionID === "string" &&
        typeof raw.requestID === "string" &&
        (raw.decision === "once" || raw.decision === "always" || raw.decision === "reject")
      ) {
        return {
          type: "replyPermission",
          sessionID: raw.sessionID,
          requestID: raw.requestID,
          decision: raw.decision,
          message: typeof raw.message === "string" ? raw.message : undefined,
        };
      }
      return undefined;

    case "replyForm":
      if (typeof raw.sessionID === "string" && typeof raw.formID === "string" && isRecord(raw.answer)) {
        return { type: "replyForm", sessionID: raw.sessionID, formID: raw.formID, answer: raw.answer };
      }
      return undefined;

    case "toggleMcp":
      if (typeof raw.server === "string" && (raw.action === "connect" || raw.action === "disconnect")) {
        return { type: "toggleMcp", server: raw.server, action: raw.action };
      }
      return undefined;

    case "cancelJob":
      if (typeof raw.jobID === "string" && raw.jobID.trim()) {
        return { type: "cancelJob", jobID: raw.jobID };
      }
      return undefined;

    case "automationAction":
      if (
        typeof raw.automationID === "string" &&
        (raw.action === "pause" || raw.action === "resume" || raw.action === "run" || raw.action === "delete")
      ) {
        return { type: "automationAction", automationID: raw.automationID, action: raw.action };
      }
      return undefined;

    case "installPreset":
      if (typeof raw.presetID === "string") {
        return { type: "installPreset", presetID: raw.presetID };
      }
      return undefined;

    case "openSkillFile":
      if (typeof raw.path === "string" && raw.path.trim()) {
        return { type: "openSkillFile", path: raw.path.trim() };
      }
      return undefined;

    default:
      return undefined;
  }
}

function normalizeFormFields(fields: readonly RawFormInfo["fields"][number][]): readonly PendingFormField[] {
  return fields.map((field) => {
    let kind: PendingFormField["kind"] = "text";
    if (field.type === "boolean") {
      kind = "boolean";
    } else if (field.type === "multiselect") {
      kind = "multiselect";
    } else if (field.options && field.options.length > 0) {
      kind = "select";
    }
    return {
      name: field.key,
      label: field.title?.trim() || field.key,
      kind,
      required: field.required,
      placeholder: field.placeholder,
      options: field.options?.map((opt) => ({ value: opt.value, label: opt.label })),
    };
  });
}

function normalizeMcpStatus(status: RawMcpServer["status"]): {
  readonly status: WorkbenchMcpServer["status"];
  readonly error?: string;
} {
  if (status.status === "failed" || status.status === "needs_auth") {
    return { status: status.status, error: status.error };
  }
  return { status: status.status };
}

function formatTriggerLabel(raw: RawAutomationInfo): string {
  if (raw.trigger.type === "cron" && raw.trigger.cron) {
    return `cron: ${raw.trigger.cron}`;
  }
  if (raw.trigger.type === "every" && raw.trigger.every) {
    return `every ${raw.trigger.every}`;
  }
  if (raw.trigger.type === "at" && raw.trigger.at) {
    return `at ${raw.trigger.at}`;
  }
  if (raw.trigger.type === "event" && raw.trigger.server && raw.trigger.event) {
    return `event: ${raw.trigger.server}.${raw.trigger.event}`;
  }
  return raw.trigger.type;
}

function formatSessionMarkdownExport(session: RawSessionInfo, messages: readonly WorkbenchMessage[]): string {
  const lines: string[] = [
    `# ${session.title?.trim() || session.id}`,
    "",
    `- Session ID: \`${session.id}\``,
    ...(session.agent ? [`- Agent: \`${session.agent}\``] : []),
    ...(session.model ? [`- Model: \`${session.model.providerID}/${session.model.id}\``] : []),
    "",
  ];

  for (const msg of messages) {
    const heading =
      msg.role === "user"
        ? "## User"
        : msg.role === "assistant"
          ? `## Assistant${msg.agent ? ` (${msg.agent})` : ""}`
          : msg.role === "shell"
            ? `## Shell${msg.shellCommand ? `: \`${msg.shellCommand}\`` : ""}`
            : `## ${msg.role}`;
    lines.push(heading, "");
    if (msg.text.trim()) {
      lines.push(msg.text.trim(), "");
    }
    if (msg.parts) {
      for (const part of msg.parts) {
        if (part.kind === "tool") {
          lines.push(`- Tool \`${part.name}\` [${part.status}]`);
        }
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

function isEphemeralRawSession(raw: RawSessionInfo, trackedIds: ReadonlySet<string>): boolean {
  if (trackedIds.has(raw.id)) {
    return true;
  }
  return Boolean(raw.metadata && raw.metadata.ephemeral === true);
}

interface InlineEditWaiter {
  accumulatedText: string;
  readonly resolve: (text: string) => void;
  readonly reject: (error: Error) => void;
  readonly cleanup: () => void;
}

export class WorkbenchController implements DisposableLike {
  private readonly options: WorkbenchControllerOptions;
  private readonly api: CodeVistaApiClient;
  private readonly sinks = new Set<(message: HostToWorkbenchMessage) => Thenable<boolean> | Promise<boolean> | boolean>();
  private readonly snapshotListeners = new Set<(snapshot: WorkbenchSnapshot) => void>();
  private readonly gatewayStatusListeners = new Set<(status: GatewayStatus | null) => void>();
  private readonly serverStatusSub: DisposableLike;
  private readonly ephemeralSessionIds = new Set<string>();
  private readonly inlineEditWaiters = new Map<string, InlineEditWaiter>();

  private sseSub: DisposableLike | undefined;
  private snapshotDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  private refreshCoalesceTimer: ReturnType<typeof setTimeout> | undefined;
  private streamDeltaFlushTimer: ReturnType<typeof setTimeout> | undefined;
  private gatewayPollTimer: ReturnType<typeof setInterval> | undefined;
  private activeGatewayAttemptId: string | undefined;
  private pendingRefreshFlags: RefreshScopeFlags = {};
  private refreshInFlight = false;
  private refreshAllPromise: Promise<void> | undefined;
  private lastVcsDiffRefreshAt = 0;
  private lastToolProgressRefreshAt = 0;
  private inspectorOpen = false;
  private activeInspectorTab: InspectorTab = "changes";
  private readonly fullDiffPatches = new Map<string, string>();
  private readonly pendingStreamDeltas = new Map<
    string,
    {
      readonly sessionID: string;
      readonly messageID: string;
      readonly kind: "text" | "reasoning";
      readonly ordinal: number;
      delta: string;
    }
  >();
  private disposed = false;

  private snapshot: WorkbenchSnapshot;
  private rawActiveSession: RawSessionInfo | undefined;
  private streamingDrafts = new Map<string, WorkbenchMessage>();

  constructor(options: WorkbenchControllerOptions) {
    this.options = options;
    const serverManager = options.serverManager;
    this.api =
      options.apiClient ??
      new CodeVistaApiClient({
        getBaseUrl: () => serverManager.getServerUrl(),
        getAllowedHosts: () => serverManager.getAllowedHosts(),
        getAuthHeader: () => serverManager.getAuthHeader(),
      });

    const config = options.getConfig();
    const workspaceRoot = options.getWorkspaceRoot?.();
    const workspaceName =
      options.getWorkspaceName?.() || (workspaceRoot ? path.basename(workspaceRoot) : "Workspace");
    const locale = options.resolveLocale ? options.resolveLocale(config.locale) : defaultResolveLocale(config.locale);
    const initialStatus = serverManager.getStatus();

    this.snapshot = {
      locale,
      surface: options.surface ?? "sidebar",
      viewMode: options.initialViewMode ?? config.sidebarViewMode ?? "native",
      workspaceName,
      workspaceRoot,
      server: this.toServerState(initialStatus),
      sseState: "disconnected",
      activeSessionId: undefined,
      sessions: [],
      messages: [],
      running: false,
      focusText: undefined,
      steps: [],
      workflowGate: undefined,
      activeAgent: "build",
      activeModel: undefined,
      approvalMode: config.approvalPolicy ?? "semi-auto",
      workflowProfile: "full",
      agents: [],
      models: [],
      commands: buildLocalSlashCommands(locale),
      skills: [],
      mcpServers: [],
      artifacts: [],
      automations: [],
      maintenancePresets: MAINTENANCE_PRESETS,
      jobs: [],
      sessionDiffs: [],
      vcsDiffs: [],
      vcsBranch: undefined,
      permissions: [],
      forms: [],
      lastGate: undefined,
      gateRunning: false,
      stats: undefined,
      activeDiagnosticsCount: options.getActiveDiagnosticsCount?.() ?? 0,
      openEditorsCount: options.getOpenEditorsCount?.() ?? 0,
      gateway: null,
      gatewayAuthFlow: { status: "idle" },
    };

    this.serverStatusSub = serverManager.onStatusChange((event) => {
      this.handleServerStatusChange(event);
    });

    if (initialStatus.status === "ready" && initialStatus.url) {
      this.startSseAndRefresh();
    }
  }

  public getSnapshot(): WorkbenchSnapshot {
    return this.snapshot;
  }

  public attachSink(
    postMessage: (message: HostToWorkbenchMessage) => Thenable<boolean> | Promise<boolean> | boolean,
  ): DisposableLike {
    this.sinks.add(postMessage);
    this.safeSendToSink(postMessage, { type: "snapshot", snapshot: this.snapshot });
    return {
      dispose: () => {
        this.sinks.delete(postMessage);
      },
    };
  }

  public onSnapshotChange(listener: (snapshot: WorkbenchSnapshot) => void): DisposableLike {
    this.snapshotListeners.add(listener);
    return {
      dispose: () => {
        this.snapshotListeners.delete(listener);
      },
    };
  }

  public onDidChangeGatewayStatus(listener: (status: GatewayStatus | null) => void): DisposableLike {
    this.gatewayStatusListeners.add(listener);
    return {
      dispose: () => {
        this.gatewayStatusListeners.delete(listener);
      },
    };
  }

  public isGatewayLocked(): boolean {
    return Boolean(this.snapshot.gateway?.requireAuth && !this.snapshot.gateway.authenticated);
  }

  public getGatewayStatus(): GatewayStatus | null {
    return this.snapshot.gateway;
  }

  public async refreshGatewayStatus(verify: boolean = false): Promise<GatewayStatus | null> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return null;
    }
    const prevAuthenticated = this.snapshot.gateway?.authenticated ?? false;
    try {
      const next = await this.api.getGatewayStatus(this.snapshot.workspaceRoot, verify);
      if (this.disposed) {
        return null;
      }
      const patch: MutablePatch<WorkbenchSnapshot> = { gateway: next };
      if (next.authenticated && this.snapshot.gatewayAuthFlow.status !== "idle") {
        this.stopGatewayPoll();
        patch.gatewayAuthFlow = { status: "idle" };
      }
      this.updateSnapshot(patch, true);
      if (!prevAuthenticated && next.authenticated) {
        await this.refreshCatalogsAfterAuth(true);
      } else if (prevAuthenticated && !next.authenticated) {
        await this.refreshCatalogsAfterAuth(false);
      }
      return next;
    } catch (error) {
      this.options.log?.(`[gateway] Status check failed: ${this.redactErrorText(error)}`);
      return null;
    }
  }

  public async startGatewaySignIn(mode: "browser" | "device"): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      this.notify("warning", "Start the CodeVista server before signing in.");
      return;
    }
    if (mode === "device" && this.snapshot.gateway && !this.snapshot.gateway.allowDeviceFlow) {
      this.updateSnapshot(
        {
          gatewayAuthFlow: {
            status: "error",
            error: "Device code sign-in is disabled by gateway policy.",
          },
        },
        true,
      );
      return;
    }

    const previousAttemptId = this.snapshot.gatewayAuthFlow.attemptID;
    this.stopGatewayPoll();
    if (previousAttemptId) {
      void this.api
        .cancelIntegrationAttempt(this.snapshot.workspaceRoot, previousAttemptId, GATEWAY_INTEGRATION_ID)
        .catch(() => undefined);
    }

    const pendingStatus = mode === "device" ? "pending-device" : "pending-browser";
    this.updateSnapshot(
      {
        gatewayAuthFlow: {
          status: pendingStatus,
          busy: true,
        },
      },
      true,
    );

    try {
      const attempt = await this.api.startIntegrationOAuth(
        this.snapshot.workspaceRoot,
        GATEWAY_INTEGRATION_ID,
        mode,
      );
      if (this.disposed) {
        return;
      }
      if (!isSafeExternalHttpUrl(attempt.url)) {
        void this.api
          .cancelIntegrationAttempt(this.snapshot.workspaceRoot, attempt.attemptID, GATEWAY_INTEGRATION_ID)
          .catch(() => undefined);
        this.updateSnapshot(
          {
            gatewayAuthFlow: {
              status: "error",
              error: "Blocked unsafe authorization URL returned by server.",
            },
          },
          true,
        );
        return;
      }

      const userCode = mode === "device" ? extractDeviceUserCode(attempt.url, attempt.instructions) : undefined;
      const flowState: GatewayAuthFlowState = {
        status: pendingStatus,
        url: attempt.url,
        instructions: attempt.instructions,
        ...(userCode ? { userCode } : {}),
        attemptID: attempt.attemptID,
        ...(attempt.paste ? { paste: true } : {}),
        expiresAt: attempt.time.expires,
      };
      this.updateSnapshot({ gatewayAuthFlow: flowState }, true);

      if (mode === "browser") {
        void this.options.openExternalUrl?.(attempt.url);
      }

      this.startGatewayAttemptPolling(attempt.attemptID, attempt.time.expires);
    } catch (error) {
      if (this.disposed) {
        return;
      }
      const message = this.redactErrorText(error);
      this.updateSnapshot(
        {
          gatewayAuthFlow: {
            status: "error",
            error: message,
          },
        },
        true,
      );
      this.notify("error", message);
    }
  }

  public async submitGatewayRedirect(redirectUrl: string): Promise<void> {
    const trimmed = redirectUrl.trim();
    const current = this.snapshot.gatewayAuthFlow;
    if (!current.attemptID) {
      this.notify("warning", "No active browser sign-in attempt.");
      return;
    }
    if (!trimmed) {
      this.updateSnapshot(
        {
          gatewayAuthFlow: {
            ...current,
            error: "Paste the full redirect URL from your browser.",
          },
        },
        true,
      );
      return;
    }

    this.updateSnapshot(
      {
        gatewayAuthFlow: {
          ...current,
          busy: true,
          error: undefined,
        },
      },
      true,
    );

    try {
      await this.api.submitIntegrationRedirect(
        this.snapshot.workspaceRoot,
        current.attemptID,
        trimmed,
        GATEWAY_INTEGRATION_ID,
      );
      if (this.disposed) {
        return;
      }
      const latest = this.snapshot.gatewayAuthFlow;
      if (latest.attemptID === current.attemptID) {
        this.updateSnapshot(
          {
            gatewayAuthFlow: {
              ...latest,
              busy: false,
            },
          },
          true,
        );
        await this.pollGatewayAttemptOnce(current.attemptID);
      }
    } catch (error) {
      if (this.disposed) {
        return;
      }
      const latest = this.snapshot.gatewayAuthFlow;
      const safeError = this.redactErrorText(error);
      this.updateSnapshot(
        {
          gatewayAuthFlow: {
            ...latest,
            busy: false,
            error: safeError,
          },
        },
        true,
      );
    }
  }

  public async cancelGatewaySignIn(): Promise<void> {
    const attemptID = this.snapshot.gatewayAuthFlow.attemptID;
    this.stopGatewayPoll();
    this.updateSnapshot({ gatewayAuthFlow: { status: "idle" } }, true);
    if (attemptID && !this.disposed && this.snapshot.server.status === "ready") {
      await this.api
        .cancelIntegrationAttempt(this.snapshot.workspaceRoot, attemptID, GATEWAY_INTEGRATION_ID)
        .catch(() => undefined);
    }
  }

  public async signOutGateway(): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }
    await this.cancelGatewaySignIn();
    await this.api.logoutGateway(this.snapshot.workspaceRoot);
    await this.refreshGatewayStatus(false);
    await this.refreshCatalogsAfterAuth(false);
  }

  public updateWorkspaceStats(update: {
    readonly activeDiagnosticsCount?: number;
    readonly openEditorsCount?: number;
    readonly locale?: ResolvedLocale;
    readonly workspaceRoot?: string;
    readonly workspaceName?: string;
  }): void {
    const patch: MutablePatch<WorkbenchSnapshot> = {};
    let changed = false;
    let localeChanged = false;

    if (
      update.activeDiagnosticsCount !== undefined &&
      update.activeDiagnosticsCount !== this.snapshot.activeDiagnosticsCount
    ) {
      patch.activeDiagnosticsCount = update.activeDiagnosticsCount;
      changed = true;
    }
    if (update.openEditorsCount !== undefined && update.openEditorsCount !== this.snapshot.openEditorsCount) {
      patch.openEditorsCount = update.openEditorsCount;
      changed = true;
    }
    if (update.workspaceRoot !== undefined && update.workspaceRoot !== this.snapshot.workspaceRoot) {
      patch.workspaceRoot = update.workspaceRoot;
      changed = true;
    }
    if (update.workspaceName !== undefined && update.workspaceName !== this.snapshot.workspaceName) {
      patch.workspaceName = update.workspaceName;
      changed = true;
    }
    if (update.locale !== undefined && update.locale !== this.snapshot.locale) {
      patch.locale = update.locale;
      changed = true;
      localeChanged = true;
    }

    if (!changed) {
      return;
    }

    // Debounce noisy diagnostics/tab counter updates so large conversation snapshots are not flooded over IPC.
    this.updateSnapshot(patch, localeChanged);
    if (localeChanged && update.locale !== undefined) {
      this.broadcast({ type: "localeChanged", locale: update.locale });
    }
  }

  public pushComposerContext(
    contextType: "selection" | "diagnostics",
    text: string,
    source?: string,
    attachment?: ContextAttachment,
  ): boolean {
    this.broadcast({
      type: "insertContext",
      contextType,
      text,
      source,
      attachment,
    });
    return this.sinks.size > 0;
  }

  public prefillComposer(text: string, submit: boolean = false, focus: boolean = true): boolean {
    this.broadcast({
      type: "prefillComposer",
      text,
      submit,
      focus,
    });
    return this.sinks.size > 0;
  }

  public openInspector(tab: InspectorTab): boolean {
    this.broadcast({
      type: "openInspector",
      tab,
    });
    return this.sinks.size > 0;
  }

  public async sendDirectPrompt(text: string, options?: DirectPromptOptions): Promise<void> {
    if (options?.submit === false) {
      this.prefillComposer(text, false, options.focus ?? true);
      return;
    }
    if (options?.newSession) {
      await this.createSession();
    }
    await this.dispatchUserPrompt(text, options?.attachments, options?.agent, options?.model);
  }

  public async sendToChat(text: string, options?: DirectPromptOptions): Promise<void> {
    await this.sendDirectPrompt(text, options);
  }

  public async generateInlineEdit(prompt: string, signal?: AbortSignal): Promise<string> {
    if (this.disposed) {
      throw new Error("WorkbenchController has been disposed.");
    }
    if (signal?.aborted) {
      throw new Error("Inline edit aborted.");
    }
    if (this.isGatewayLocked()) {
      throw new Error("Sign in to CodeVista Gateway before running inline edits.");
    }

    const tempSession = await this.api.createSession(
      {
        title: "[inline-edit]",
        agent: this.snapshot.activeAgent,
        model: this.snapshot.activeModel,
        directory: this.snapshot.workspaceRoot,
        metadata: { ephemeral: true, source: "vscode-inline-edit" },
      },
      signal,
    );

    const tempSessionId = tempSession.id;
    this.ephemeralSessionIds.add(tempSessionId);

    try {
      return await new Promise<string>((resolve, reject) => {
        let settled = false;
        let pollTimer: ReturnType<typeof setInterval> | undefined;
        let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

        const cleanup = (): void => {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = undefined;
          }
          if (timeoutTimer) {
            clearTimeout(timeoutTimer);
            timeoutTimer = undefined;
          }
          signal?.removeEventListener("abort", onAbort);
          this.inlineEditWaiters.delete(tempSessionId);
        };

        const finishResolve = (text: string): void => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(text);
        };

        const finishReject = (error: Error): void => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(new Error(this.redactErrorText(error)));
        };

        const onAbort = (): void => {
          void this.api.interruptSession(tempSessionId).catch(() => undefined);
          finishReject(new Error("Inline edit aborted."));
        };

        const waiter: InlineEditWaiter = {
          accumulatedText: "",
          resolve: finishResolve,
          reject: finishReject,
          cleanup,
        };
        this.inlineEditWaiters.set(tempSessionId, waiter);
        signal?.addEventListener("abort", onAbort, { once: true });

        timeoutTimer = setTimeout(() => {
          void this.api.interruptSession(tempSessionId).catch(() => undefined);
          finishReject(new Error("Inline edit generation timed out."));
        }, 120_000);
        timeoutTimer.unref();

        // Fallback poll in case SSE is offline or misses a terminal transition.
        let pollInFlight = false;
        pollTimer = setInterval(() => {
          if (settled || pollInFlight || this.disposed) {
            return;
          }
          pollInFlight = true;
          void (async () => {
            try {
              const [activeMap, messagesRes] = await Promise.all([
                this.api.getActiveSessions(),
                this.api.getSessionMessages(tempSessionId, { limit: 20 }),
              ]);
              if (settled) {
                return;
              }
              const normalized = normalizeMessages(messagesRes.data);
              const latestAssistant = [...normalized].reverse().find((item) => item.role === "assistant");
              const isRunning = Object.prototype.hasOwnProperty.call(activeMap, tempSessionId);
              if (latestAssistant && (!latestAssistant.streaming || !isRunning)) {
                if (latestAssistant.errorText && !latestAssistant.text) {
                  finishReject(new Error(latestAssistant.errorText));
                  return;
                }
                finishResolve(latestAssistant.text || waiter.accumulatedText);
              }
            } catch {
              // Ignore transient poll failures while awaiting SSE or retry poll.
            } finally {
              pollInFlight = false;
            }
          })();
        }, 1_000);
        pollTimer.unref();

        void this.api.sendPrompt(tempSessionId, { text: prompt }, signal).catch((err) => {
          if (isGatewayAuthRequiredError(err)) {
            void this.handleGatewayAuthRequiredError(err);
          }
          finishReject(err instanceof Error ? err : new Error(String(err)));
        });
      });
    } finally {
      this.inlineEditWaiters.delete(tempSessionId);
      await this.api.deleteSession(tempSessionId).catch(() => undefined);
      this.ephemeralSessionIds.delete(tempSessionId);
    }
  }

  public async refreshAll(): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }
    if (this.refreshAllPromise) {
      return this.refreshAllPromise;
    }
    const task = this.executeRefreshAll().finally(() => {
      if (this.refreshAllPromise === task) {
        this.refreshAllPromise = undefined;
      }
    });
    this.refreshAllPromise = task;
    return task;
  }

  private async executeRefreshAll(): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }

    const dir = this.snapshot.workspaceRoot;
    const includeChangesDiff = this.isChangesInspectorVisible();

    const [
      infoRes,
      configRes,
      gatewayRes,
      sessionsRes,
      activeSessionsRes,
      agentsRes,
      modelsRes,
      defaultModelRes,
      commandsRes,
      skillsRes,
      mcpRes,
      artifactsRes,
      automationsRes,
      jobsRes,
      vcsInfoRes,
      vcsDiffRes,
      permissionsRes,
      formsRes,
      statsRes,
    ] = await Promise.allSettled([
      this.api.getServerInfo(),
      this.api.getConfigEntries(dir),
      this.api.getGatewayStatus(dir),
      this.api.listSessions({ directory: dir, limit: 50, order: "desc" }),
      this.api.getActiveSessions(),
      this.api.listAgents(dir),
      this.api.listModels(dir),
      this.api.getDefaultModel(dir),
      this.api.listCommands(dir),
      this.api.listSkills(dir),
      this.api.listMcpServers(dir),
      this.api.listArtifacts(dir),
      this.api.listAutomations({ directory: dir }),
      this.api.listJobs(),
      this.api.getVcsInfo(dir),
      includeChangesDiff ? this.api.getVcsDiff(dir, "working") : Promise.resolve(undefined),
      this.api.listPermissionRequests(dir),
      this.api.listForms(dir),
      this.api.getSessionStats(),
    ]);

    if (this.disposed) {
      return;
    }

    const patch: MutablePatch<WorkbenchSnapshot> = {};

    if (infoRes.status === "fulfilled" && infoRes.value && typeof infoRes.value.version === "string") {
      patch.server = {
        ...this.snapshot.server,
        version: infoRes.value.version,
      };
    }

    if (configRes.status === "fulfilled" && Array.isArray(configRes.value)) {
      const wfConfig = this.extractConfigSettings(configRes.value);
      if (wfConfig.approvalMode) {
        patch.approvalMode = wfConfig.approvalMode;
      }
      if (wfConfig.profile) {
        patch.workflowProfile = wfConfig.profile;
      }
    }

    if (gatewayRes.status === "fulfilled" && gatewayRes.value) {
      patch.gateway = gatewayRes.value;
      if (gatewayRes.value.authenticated && this.snapshot.gatewayAuthFlow.status !== "idle") {
        this.stopGatewayPoll();
        patch.gatewayAuthFlow = { status: "idle" };
      }
    }

    let nextActiveSessionId = this.snapshot.activeSessionId;
    if (sessionsRes.status === "fulfilled" && sessionsRes.value && Array.isArray(sessionsRes.value.data)) {
      const normalizedSessions = sessionsRes.value.data
        .filter((raw) => !isEphemeralRawSession(raw, this.ephemeralSessionIds))
        .map(normalizeSession);
      patch.sessions = normalizedSessions;
      if (!nextActiveSessionId || !normalizedSessions.some((s) => s.id === nextActiveSessionId)) {
        const nonArchived = normalizedSessions.find((s) => !s.archived);
        nextActiveSessionId = nonArchived?.id ?? normalizedSessions[0]?.id;
      }
      patch.activeSessionId = nextActiveSessionId;
    }

    if (agentsRes.status === "fulfilled" && Array.isArray(agentsRes.value)) {
      patch.agents = this.normalizeAgents(agentsRes.value);
    }

    if (modelsRes.status === "fulfilled" && Array.isArray(modelsRes.value)) {
      patch.models = this.normalizeModels(modelsRes.value);
    }

    if (commandsRes.status === "fulfilled" && Array.isArray(commandsRes.value)) {
      patch.commands = mergeSlashCommands(commandsRes.value, this.snapshot.locale);
    }

    if (skillsRes.status === "fulfilled" && Array.isArray(skillsRes.value)) {
      patch.skills = this.normalizeSkills(skillsRes.value);
    }

    if (mcpRes.status === "fulfilled" && Array.isArray(mcpRes.value)) {
      patch.mcpServers = this.normalizeMcpServers(mcpRes.value);
    }

    if (artifactsRes.status === "fulfilled" && Array.isArray(artifactsRes.value)) {
      patch.artifacts = this.normalizeArtifacts(artifactsRes.value);
    }

    if (automationsRes.status === "fulfilled" && Array.isArray(automationsRes.value)) {
      patch.automations = this.normalizeAutomations(automationsRes.value);
    }

    if (jobsRes.status === "fulfilled" && Array.isArray(jobsRes.value)) {
      patch.jobs = this.normalizeJobs(jobsRes.value);
    }

    if (vcsInfoRes.status === "fulfilled" && vcsInfoRes.value?.branch) {
      patch.vcsBranch = vcsInfoRes.value.branch.current ?? vcsInfoRes.value.branch.default;
    }

    if (vcsDiffRes.status === "fulfilled" && Array.isArray(vcsDiffRes.value)) {
      patch.vcsDiffs = this.normalizeDiffs(vcsDiffRes.value, "vcs");
      this.lastVcsDiffRefreshAt = Date.now();
    }

    if (permissionsRes.status === "fulfilled" && Array.isArray(permissionsRes.value)) {
      patch.permissions = this.normalizePermissions(permissionsRes.value);
    }

    if (formsRes.status === "fulfilled" && Array.isArray(formsRes.value)) {
      patch.forms = this.normalizeForms(formsRes.value);
    }

    if (statsRes.status === "fulfilled" && statsRes.value && typeof statsRes.value.sessions === "number") {
      patch.stats = this.normalizeStats(statsRes.value);
    }

    const activeMap = activeSessionsRes.status === "fulfilled" ? activeSessionsRes.value : undefined;
    if (nextActiveSessionId) {
      const [sessionDetailRes, messagesRes, diffRes, sessionPermsRes, sessionFormsRes] = await Promise.allSettled([
        this.api.getSession(nextActiveSessionId),
        this.api.getSessionMessages(nextActiveSessionId, { limit: DEFAULT_MESSAGES_LIMIT }),
        includeChangesDiff ? this.api.getSessionDiff(nextActiveSessionId) : Promise.resolve(undefined),
        this.api.listSessionPermissions(nextActiveSessionId),
        this.api.listSessionForms(nextActiveSessionId),
      ]);

      if (sessionDetailRes.status === "fulfilled" && sessionDetailRes.value) {
        this.rawActiveSession = sessionDetailRes.value;
        if (sessionDetailRes.value.agent) {
          patch.activeAgent = sessionDetailRes.value.agent;
        }
        if (sessionDetailRes.value.model) {
          patch.activeModel = sessionDetailRes.value.model;
        }
      }

      if (messagesRes.status === "fulfilled" && Array.isArray(messagesRes.value?.data)) {
        const normalizedMsgs = this.mergeStreamingDrafts(normalizeMessages(messagesRes.value.data));
        patch.messages = normalizedMsgs;
        patch.steps = extractProgressSteps(normalizedMsgs);
        patch.workflowGate = extractWorkflowGate(normalizedMsgs, this.rawActiveSession);
      }

      if (diffRes.status === "fulfilled" && Array.isArray(diffRes.value)) {
        patch.sessionDiffs = this.normalizeDiffs(diffRes.value, "session");
      }

      if (sessionPermsRes.status === "fulfilled" && Array.isArray(sessionPermsRes.value) && permissionsRes.status !== "fulfilled") {
        patch.permissions = this.normalizePermissions(sessionPermsRes.value);
      }

      if (sessionFormsRes.status === "fulfilled" && Array.isArray(sessionFormsRes.value) && formsRes.status !== "fulfilled") {
        patch.forms = this.normalizeForms(sessionFormsRes.value);
      }

      if (isRecord(activeMap)) {
        patch.running = Object.prototype.hasOwnProperty.call(activeMap, nextActiveSessionId);
      }
      if (patch.messages) {
        patch.focusText = computeFocusText(
          patch.steps ?? this.snapshot.steps,
          patch.running ?? this.snapshot.running,
          patch.messages,
        );
      }
    } else if (defaultModelRes.status === "fulfilled" && defaultModelRes.value) {
      patch.activeModel = {
        id: defaultModelRes.value.modelID,
        providerID: defaultModelRes.value.providerID,
      };
    }

    if (!patch.activeModel && !this.snapshot.activeModel) {
      if (defaultModelRes.status === "fulfilled" && defaultModelRes.value) {
        patch.activeModel = {
          id: defaultModelRes.value.modelID,
          providerID: defaultModelRes.value.providerID,
        };
      } else if (patch.models && patch.models.length > 0) {
        patch.activeModel = {
          id: patch.models[0].modelID,
          providerID: patch.models[0].providerID,
        };
      }
    }

    patch.activeDiagnosticsCount = this.options.getActiveDiagnosticsCount?.() ?? this.snapshot.activeDiagnosticsCount;
    patch.openEditorsCount = this.options.getOpenEditorsCount?.() ?? this.snapshot.openEditorsCount;

    this.updateSnapshot(patch, true);
  }

  public async handleWebviewMessage(raw: unknown): Promise<void> {
    const msg = parseWorkbenchMessage(raw);
    if (!msg) {
      return;
    }

    try {
      switch (msg.type) {
        case "webviewReady": {
          this.broadcast({ type: "snapshot", snapshot: this.snapshot });
          if (this.snapshot.server.status === "ready" && this.snapshot.sessions.length === 0) {
            await this.refreshAll();
          }
          return;
        }

        case "refreshAll": {
          await this.refreshAll();
          return;
        }

        case "refreshInspector": {
          if (typeof msg.tab === "string") {
            this.inspectorOpen = true;
            this.activeInspectorTab = msg.tab;
            await this.refreshInspectorTab(msg.tab, true);
          }
          return;
        }

        case "inspectorState": {
          this.inspectorOpen = msg.open;
          this.activeInspectorTab = msg.tab;
          return;
        }

        case "setViewMode": {
          if (msg.mode === "native" || msg.mode === "webui") {
            this.updateSnapshot({ viewMode: msg.mode }, true);
            await this.options.onViewModeChange?.(msg.mode);
          }
          return;
        }

        case "openEditorPanel": {
          await this.options.openEditorPanel?.();
          return;
        }

        case "openTerminal": {
          await this.options.openTerminal?.();
          return;
        }

        case "restartServer": {
          await this.options.serverManager.restart();
          return;
        }

        case "openSettings": {
          await this.options.openSettings?.(typeof msg.query === "string" ? msg.query : undefined);
          return;
        }

        case "openFile": {
          if (typeof msg.path === "string" && msg.path.trim()) {
            await this.options.openFile?.(
              msg.path,
              typeof msg.line === "number" ? msg.line : undefined,
              typeof msg.column === "number" ? msg.column : undefined,
            );
          }
          return;
        }

        case "openDiff": {
          if (typeof msg.before === "string" && typeof msg.after === "string") {
            await this.options.openDiff({
              title: typeof msg.title === "string" ? msg.title : undefined,
              filePath: typeof msg.filePath === "string" ? msg.filePath : undefined,
              before: msg.before,
              after: msg.after,
            });
          }
          return;
        }

        case "openPatchDiff": {
          if (typeof msg.file === "string" && msg.file.trim()) {
            const matchedDiff = (msg.source === "session" ? this.snapshot.sessionDiffs : this.snapshot.vcsDiffs).find(
              (item) => item.file === msg.file,
            );
            const cachedFullPatch = this.fullDiffPatches.get(`${msg.source}:${msg.file}`);
            const patchText =
              cachedFullPatch ?? (typeof msg.patch === "string" ? msg.patch : matchedDiff?.patch ?? "");
            const { before, after } = reconstructDiffFromPatch(patchText, matchedDiff?.status);
            await this.options.openDiff({
              title: `${msg.file} (${msg.source})`,
              filePath: msg.file,
              before,
              after,
            });
          }
          return;
        }

        case "openArtifact": {
          await this.handleOpenArtifact(msg);
          return;
        }

        case "copyText": {
          if (typeof msg.text === "string") {
            await this.options.copyText?.(msg.text);
          }
          return;
        }

        case "insertAtCursor": {
          if (typeof msg.text === "string") {
            await this.options.insertAtCursor?.(msg.text);
          }
          return;
        }

        case "requestSelection": {
          const selection = this.options.getSelectionContext?.();
          if (!selection) {
            this.notify("info", "Select a file or code range in the editor first.");
            return;
          }
          this.pushComposerContext("selection", selection.text, selection.source ?? "editor", selection.attachment);
          return;
        }

        case "requestDiagnostics": {
          const scope = msg.scope === "active" || msg.scope === "workspace" ? msg.scope : "auto";
          const diag = this.options.getDiagnosticsContext?.(scope);
          if (!diag || !diag.text.trim()) {
            this.notify("info", "No active errors or warnings found.");
            return;
          }
          this.pushComposerContext("diagnostics", diag.text, diag.source ?? "diagnostics", diag.attachment);
          return;
        }

        case "requestGitDiffAttachment": {
          await this.handleGitDiffAttachment();
          return;
        }

        case "pickFilesToAttach": {
          const picked = await this.options.pickFilesToAttach?.();
          if (!picked || picked.length === 0) {
            return;
          }
          for (const item of picked) {
            const check = validateAttachmentForPrompt(item, this.snapshot.workspaceRoot);
            if (!check.ok) {
              this.notify("warning", check.reason);
              continue;
            }
            this.broadcast({
              type: "insertContext",
              contextType: "selection",
              text: item.uri ?? item.text ?? item.label,
              source: "picker",
              attachment: item,
            });
          }
          return;
        }

        case "searchMentions": {
          if (typeof msg.requestId === "string" && typeof msg.query === "string") {
            await this.handleSearchMentions(msg.requestId, msg.query);
          }
          return;
        }

        case "createSession": {
          await this.createSession(typeof msg.title === "string" ? msg.title : undefined);
          return;
        }

        case "selectSession": {
          if (typeof msg.sessionID === "string" && msg.sessionID.trim()) {
            await this.selectSession(msg.sessionID);
          }
          return;
        }

        case "renameSession": {
          const current = this.snapshot.sessions.find((item) => item.id === msg.sessionID);
          const resolvedTitle =
            msg.title?.trim() || (await this.options.promptRenameSession?.(msg.sessionID, current?.title))?.trim();
          if (resolvedTitle) {
            await this.api.renameSession(msg.sessionID, resolvedTitle);
            await this.refreshSessionsList();
          }
          return;
        }

        case "deleteSession": {
          if (typeof msg.sessionID === "string" && msg.sessionID.trim()) {
            await this.deleteSession(msg.sessionID);
          }
          return;
        }

        case "forkSession": {
          if (typeof msg.sessionID === "string" && msg.sessionID.trim()) {
            const forked = await this.api.forkSession(
              msg.sessionID,
              typeof msg.beforeMessageID === "string" ? msg.beforeMessageID : undefined,
            );
            await this.refreshSessionsList();
            await this.selectSession(forked.id);
          }
          return;
        }

        case "compactSession": {
          await this.compactSession(typeof msg.sessionID === "string" ? msg.sessionID : undefined);
          return;
        }

        case "revertSession": {
          if (typeof msg.sessionID === "string" && typeof msg.messageID === "string") {
            await this.api.stageRevert(msg.sessionID, msg.messageID, typeof msg.files === "boolean" ? msg.files : undefined);
            await this.refreshActiveSessionData(msg.sessionID);
          }
          return;
        }

        case "commitRevert": {
          if (typeof msg.sessionID === "string") {
            await this.api.commitRevert(msg.sessionID);
            await this.refreshActiveSessionData(msg.sessionID);
          }
          return;
        }

        case "clearRevert": {
          if (typeof msg.sessionID === "string") {
            await this.api.clearRevert(msg.sessionID);
            await this.refreshActiveSessionData(msg.sessionID);
          }
          return;
        }

        case "exportSession": {
          await this.exportSession(
            typeof msg.sessionID === "string" ? msg.sessionID : undefined,
            msg.format === "json" ? "json" : "markdown",
          );
          return;
        }

        case "interruptSession": {
          const targetId = (typeof msg.sessionID === "string" ? msg.sessionID : undefined) ?? this.snapshot.activeSessionId;
          if (targetId) {
            await this.api.interruptSession(targetId);
            this.updateSnapshot({ running: false }, true);
            await this.refreshActiveSessionData(targetId);
          }
          return;
        }

        case "sendPrompt": {
          if (typeof msg.text === "string") {
            try {
              await this.dispatchUserPrompt(msg.text, msg.attachments, msg.agent, msg.model);
            } catch (error) {
              if (isGatewayAuthRequiredError(error)) {
                await this.handleGatewayAuthRequiredError(error);
                return;
              }
              const safeMsg = this.redactErrorText(error);
              this.options.log?.(`[workbench] Action "sendPrompt" failed: ${safeMsg}`);
              this.broadcast({
                type: "promptFailed",
                text: msg.text,
                ...(msg.attachments && msg.attachments.length > 0 ? { attachments: msg.attachments } : {}),
                error: safeMsg,
              });
              this.notify("error", safeMsg);
              if (this.snapshot.activeSessionId) {
                this.scheduleRefresh({ messages: true });
              }
            }
          }
          return;
        }

        case "runCommand": {
          if (typeof msg.name === "string" && msg.name.trim()) {
            await this.dispatchSlashCommand(msg.name.trim(), typeof msg.args === "string" ? msg.args : "", msg.attachments);
          }
          return;
        }

        case "runShell": {
          if (typeof msg.command === "string" && msg.command.trim()) {
            const sessionId = await this.ensureActiveSessionId();
            await this.api.runSessionShell(sessionId, msg.command);
            await this.refreshActiveSessionData(sessionId);
          }
          return;
        }

        case "selectAgent": {
          if (typeof msg.agent === "string" && msg.agent.trim()) {
            await this.selectAgent(msg.agent.trim());
          }
          return;
        }

        case "selectModel": {
          if (isRecord(msg.model) && typeof msg.model.id === "string" && typeof msg.model.providerID === "string") {
            await this.selectModel(msg.model);
          }
          return;
        }

        case "selectApprovalMode": {
          if (msg.mode === "semi-auto" || msg.mode === "step" || msg.mode === "auto") {
            this.updateSnapshot({ approvalMode: msg.mode }, true);
          }
          return;
        }

        case "replyPermission": {
          if (
            typeof msg.sessionID === "string" &&
            typeof msg.requestID === "string" &&
            (msg.decision === "once" || msg.decision === "always" || msg.decision === "reject")
          ) {
            await this.api.replyPermission(
              msg.sessionID,
              msg.requestID,
              msg.decision,
              typeof msg.message === "string" ? msg.message : undefined,
            );
            this.updateSnapshot(
              { permissions: this.snapshot.permissions.filter((item) => item.id !== msg.requestID) },
              true,
            );
            this.scheduleRefresh({ permissionsAndForms: true });
          }
          return;
        }

        case "replyForm": {
          if (typeof msg.sessionID === "string" && typeof msg.formID === "string" && isRecord(msg.answer)) {
            await this.api.replyForm(msg.sessionID, msg.formID, msg.answer);
            this.updateSnapshot(
              { forms: this.snapshot.forms.filter((item) => item.id !== msg.formID) },
              true,
            );
            this.scheduleRefresh({ permissionsAndForms: true });
          }
          return;
        }

        case "toggleMcp": {
          if (typeof msg.server === "string" && (msg.action === "connect" || msg.action === "disconnect")) {
            if (msg.action === "connect") {
              await this.api.connectMcpServer(msg.server, this.snapshot.workspaceRoot);
            } else {
              await this.api.disconnectMcpServer(msg.server, this.snapshot.workspaceRoot);
            }
            await this.refreshInspectorTab("mcp");
          }
          return;
        }

        case "cancelJob": {
          if (typeof msg.jobID === "string" && msg.jobID.trim()) {
            await this.api.cancelJob(msg.jobID);
            await this.refreshInspectorTab("tasks");
          }
          return;
        }

        case "automationAction": {
          if (typeof msg.automationID === "string") {
            await this.handleAutomationAction(msg.automationID, msg.action);
          }
          return;
        }

        case "installPreset": {
          if (typeof msg.presetID === "string") {
            await this.installPreset(msg.presetID);
          }
          return;
        }

        case "runGate": {
          await this.runGate();
          return;
        }

        case "openSkillFile": {
          if (typeof msg.path === "string" && msg.path.trim()) {
            await this.handleOpenSkillFile(msg.path.trim());
          }
          return;
        }

        case "gatewaySignInBrowser": {
          await this.startGatewaySignIn("browser");
          return;
        }

        case "gatewaySignInDevice": {
          await this.startGatewaySignIn("device");
          return;
        }

        case "gatewaySubmitRedirect": {
          if (typeof msg.redirectUrl === "string") {
            await this.submitGatewayRedirect(msg.redirectUrl);
          }
          return;
        }

        case "gatewayCancelSignIn": {
          await this.cancelGatewaySignIn();
          return;
        }

        case "gatewaySignOut": {
          await this.signOutGateway();
          return;
        }

        case "gatewayRefreshStatus": {
          await this.refreshGatewayStatus(Boolean(msg.verify));
          return;
        }

        case "gatewayOpenAuthUrl": {
          const authUrl = this.snapshot.gatewayAuthFlow.url;
          if (authUrl && isSafeExternalHttpUrl(authUrl)) {
            await this.options.openExternalUrl?.(authUrl);
          }
          return;
        }
      }
    } catch (error) {
      if (isGatewayAuthRequiredError(error)) {
        await this.handleGatewayAuthRequiredError(error);
        return;
      }
      const safeMsg = this.redactErrorText(error);
      this.options.log?.(`[workbench] Action "${msg.type}" failed: ${safeMsg}`);
      this.notify("error", safeMsg);
    }
  }

  public async createSession(title?: string): Promise<WorkbenchSession | undefined> {
    const created = await this.api.createSession({
      title: title?.trim() || undefined,
      agent: this.snapshot.activeAgent,
      model: this.snapshot.activeModel,
      directory: this.snapshot.workspaceRoot,
    });
    const normalized = normalizeSession(created);
    this.rawActiveSession = created;
    this.streamingDrafts.clear();
    const updatedList = [normalized, ...this.snapshot.sessions.filter((item) => item.id !== normalized.id)];
    this.updateSnapshot(
      {
        sessions: updatedList,
        activeSessionId: normalized.id,
        messages: [],
        steps: [],
        workflowGate: undefined,
        sessionDiffs: [],
        running: false,
      },
      true,
    );
    return normalized;
  }

  public async selectSession(sessionID: string): Promise<void> {
    this.streamingDrafts.clear();
    this.updateSnapshot({ activeSessionId: sessionID }, true);
    await this.refreshActiveSessionData(sessionID);
  }

  public async deleteSession(sessionID: string): Promise<void> {
    await this.api.deleteSession(sessionID);
    const remaining = this.snapshot.sessions.filter((item) => item.id !== sessionID);
    const wasActive = this.snapshot.activeSessionId === sessionID;
    const nextActiveId = wasActive ? remaining.find((s) => !s.archived)?.id ?? remaining[0]?.id : this.snapshot.activeSessionId;

    this.updateSnapshot(
      {
        sessions: remaining,
        activeSessionId: nextActiveId,
        ...(wasActive ? { messages: [], steps: [], workflowGate: undefined, sessionDiffs: [], running: false } : {}),
      },
      true,
    );

    if (wasActive && nextActiveId) {
      await this.refreshActiveSessionData(nextActiveId);
    }
  }

  public async compactSession(sessionID?: string): Promise<void> {
    const targetId = sessionID ?? this.snapshot.activeSessionId;
    if (!targetId) {
      this.notify("info", "No active session to compact.");
      return;
    }
    await this.api.compactSession(targetId);
    this.notify("info", "Queued session compaction.");
    await this.refreshActiveSessionData(targetId);
  }

  public async selectAgent(agent: string): Promise<void> {
    this.updateSnapshot({ activeAgent: agent }, true);
    if (this.snapshot.activeSessionId) {
      await this.api.switchSessionAgent(this.snapshot.activeSessionId, agent);
    }
  }

  public async selectModel(model: ModelRef): Promise<void> {
    this.updateSnapshot({ activeModel: model }, true);
    if (this.snapshot.activeSessionId) {
      await this.api.switchSessionModel(this.snapshot.activeSessionId, model);
    }
  }

  public async exportSession(sessionID?: string, format: "markdown" | "json" = "markdown"): Promise<void> {
    const targetId = sessionID ?? this.snapshot.activeSessionId;
    if (!targetId) {
      this.notify("info", "No active session to export.");
      return;
    }
    const exported = await this.api.exportSession(targetId, false);
    const normalizedMsgs = normalizeMessages(exported.messages);
    const content =
      format === "json"
        ? JSON.stringify({ info: exported.info, messages: exported.messages }, null, 2)
        : formatSessionMarkdownExport(exported.info, normalizedMsgs);
    const ext = format === "json" ? "json" : "md";
    const fileName = `codevista-session-${targetId}.${ext}`;

    if (this.options.saveExportFile) {
      const saved = await this.options.saveExportFile(fileName, content);
      if (saved) {
        this.notify("info", `Exported session transcript (${format}).`);
      }
      return;
    }

    await this.options.copyText?.(content);
    this.notify("info", `Copied session transcript (${format}) to clipboard.`);
  }

  public async installPreset(presetId: string): Promise<void> {
    const normalizedId = presetId.trim().toLowerCase();
    const isAll = normalizedId === "all";
    const matched = MAINTENANCE_PRESETS.find((item) => item.id === normalizedId);
    if (!isAll && !matched) {
      this.notify("warning", `Unknown maintenance preset: ${presetId}`);
      return;
    }
    const sessionId = await this.ensureActiveSessionId();
    await this.api.runCommand(sessionId, {
      name: "workflow",
      text: `automations install ${normalizedId}`,
    });
    await Promise.allSettled([
      this.refreshInspectorTab("schedule"),
      this.refreshActiveSessionData(sessionId),
    ]);
    const label = matched
      ? this.snapshot.locale === "vi"
        ? matched.titleVi
        : matched.titleEn
      : "All read-only maintenance presets";
    this.notify("info", `Installed maintenance schedule "${label}".`);
  }

  public async runGate(): Promise<GateRunResult> {
    if (this.snapshot.gateRunning) {
      return (
        this.snapshot.lastGate ?? {
          ok: false,
          ranAt: Date.now(),
          summary: "Secret scan gate is already running.",
          findings: [],
        }
      );
    }

    this.updateSnapshot({ gateRunning: true }, true);
    const startedAt = Date.now();
    const workspaceRoot = this.snapshot.workspaceRoot;

    try {
      if (!workspaceRoot?.trim()) {
        const result: GateRunResult = {
          ok: false,
          ranAt: startedAt,
          durationMs: Date.now() - startedAt,
          summary: "Open a workspace folder before running the secret gate.",
          findings: [],
        };
        this.updateSnapshot({ gateRunning: false, lastGate: result }, true);
        return result;
      }

      const config = this.options.getConfig();
      const binaryPath = this.options.resolveBinaryPath
        ? this.options.resolveBinaryPath(config, this.options.extensionPath)
        : this.options.serverManager.getBinaryPath();

      if (!binaryPath) {
        const result: GateRunResult = {
          ok: false,
          ranAt: startedAt,
          durationMs: Date.now() - startedAt,
          summary: "CodeVista binary not found for running staged secret gate.",
          findings: [],
        };
        this.updateSnapshot({ gateRunning: false, lastGate: result }, true);
        return result;
      }

      const rawResult = this.options.runGateCommand
        ? await this.options.runGateCommand(binaryPath, workspaceRoot)
        : await this.execGateCli(binaryPath, workspaceRoot);

      const safeResult: GateRunResult = {
        ok: rawResult.ok,
        ranAt: rawResult.ranAt,
        durationMs: rawResult.durationMs ?? Date.now() - startedAt,
        summary: this.redactErrorText(rawResult.summary),
        findings: rawResult.findings.map((finding) => ({
          ...finding,
          message: this.redactErrorText(finding.message),
        })),
      };

      this.updateSnapshot({ gateRunning: false, lastGate: safeResult }, true);
      return safeResult;
    } catch (error) {
      const result: GateRunResult = {
        ok: false,
        ranAt: startedAt,
        durationMs: Date.now() - startedAt,
        summary: this.redactErrorText(error),
        findings: [],
      };
      this.updateSnapshot({ gateRunning: false, lastGate: result }, true);
      return result;
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopSse();
    this.stopGatewayPoll();
    this.serverStatusSub.dispose();
    if (this.snapshotDebounceTimer) {
      clearTimeout(this.snapshotDebounceTimer);
      this.snapshotDebounceTimer = undefined;
    }
    if (this.refreshCoalesceTimer) {
      clearTimeout(this.refreshCoalesceTimer);
      this.refreshCoalesceTimer = undefined;
    }
    if (this.streamDeltaFlushTimer) {
      clearTimeout(this.streamDeltaFlushTimer);
      this.streamDeltaFlushTimer = undefined;
    }
    this.pendingStreamDeltas.clear();
    this.fullDiffPatches.clear();
    for (const waiter of Array.from(this.inlineEditWaiters.values())) {
      waiter.reject(new Error("WorkbenchController disposed."));
    }
    this.inlineEditWaiters.clear();
    this.ephemeralSessionIds.clear();
    this.sinks.clear();
    this.snapshotListeners.clear();
    this.gatewayStatusListeners.clear();
  }

  private async dispatchUserPrompt(
    rawText: string,
    attachments?: readonly ContextAttachment[],
    agent?: string,
    model?: ModelRef,
  ): Promise<void> {
    const converted = validateAndConvertAttachments(attachments, this.snapshot.workspaceRoot);
    if (!converted.ok) {
      this.notify("error", converted.error ?? "Invalid attachment rejected by security policy.");
      return;
    }

    const trimmed = rawText.trim();
    if (trimmed.startsWith("!")) {
      const shellCommand = trimmed.slice(1).trim();
      if (!shellCommand) {
        return;
      }
      const sessionId = await this.ensureActiveSessionId();
      await this.api.runShell(sessionId, shellCommand);
      this.updateSnapshot({ running: true }, true);
      this.scheduleRefresh({ messages: true, vcsAndDiffs: true });
      return;
    }

    const slash = parseSlashInput(rawText);
    if (slash) {
      await this.dispatchSlashCommand(slash.name, slash.args, attachments);
      return;
    }

    const promptBodyParts = [...converted.inlineContexts, rawText].filter((segment) => segment.length > 0);
    const fullText = promptBodyParts.join("\n\n");
    if (!fullText.trim() && converted.files.length === 0) {
      return;
    }

    if (!this.ensureGatewayUnlocked()) {
      return;
    }

    const sessionId = await this.ensureActiveSessionId();
    if (agent && agent !== this.snapshot.activeAgent) {
      await this.selectAgent(agent);
    }
    if (model) {
      const sameModel =
        this.snapshot.activeModel &&
        this.snapshot.activeModel.id === model.id &&
        this.snapshot.activeModel.providerID === model.providerID &&
        this.snapshot.activeModel.variant === model.variant;
      if (!sameModel) {
        await this.selectModel(model);
      }
    }

    try {
      await this.api.sendPrompt(sessionId, {
        text: fullText,
        ...(converted.files.length > 0 ? { files: converted.files } : {}),
        ...(converted.agents.length > 0 ? { agents: converted.agents } : {}),
        ...(converted.skills.length > 0 ? { skills: converted.skills } : {}),
      });
    } catch (error) {
      if (isGatewayAuthRequiredError(error)) {
        await this.handleGatewayAuthRequiredError(error);
        return;
      }
      throw error;
    }

    this.updateSnapshot({ running: true }, true);
    void this.refreshActiveSessionData(sessionId, { includeDiff: false }).catch((err) => {
      this.options.log?.(`[workbench] Post-prompt refresh error: ${this.redactErrorText(err)}`);
    });
    this.scheduleRefresh({ sessions: true });
  }

  private async dispatchSlashCommand(
    name: string,
    args: string,
    attachments?: readonly ContextAttachment[],
  ): Promise<void> {
    const lower = name.toLowerCase();

    if (lower === "new" || lower === "clear") {
      await this.createSession();
      return;
    }
    if (lower === "compact") {
      if (!this.ensureGatewayUnlocked()) {
        return;
      }
      await this.compactSession();
      return;
    }
    if (lower === "fork") {
      const sessionId = await this.ensureActiveSessionId();
      const forked = await this.api.forkSession(sessionId, args.trim() || undefined);
      await this.refreshSessionsList();
      await this.selectSession(forked.id);
      this.notify("info", `Forked session "${forked.title?.trim() || forked.id}".`);
      return;
    }
    if (lower === "revert") {
      const targetId = this.snapshot.activeSessionId;
      if (!targetId) {
        this.notify("info", "No active session to revert.");
        return;
      }
      let messageId = args.trim();
      if (!messageId) {
        const lastUserMsg = [...this.snapshot.messages].reverse().find((msg) => msg.role === "user");
        messageId = lastUserMsg?.id ?? "";
      }
      if (!messageId) {
        this.notify("info", "No user checkpoint found to revert.");
        return;
      }
      await this.api.stageRevert(targetId, messageId);
      await this.refreshActiveSessionData(targetId);
      this.notify("info", "Staged revert to the selected checkpoint. Commit or clear in the toolbar.");
      return;
    }
    if (lower === "export") {
      const format = args.trim().toLowerCase() === "json" ? "json" : "markdown";
      await this.exportSession(undefined, format);
      return;
    }
    if (lower === "models") {
      const requested = args.trim().toLowerCase();
      if (requested) {
        const matched = this.snapshot.models.find(
          (item) =>
            item.id.toLowerCase() === requested ||
            item.modelID.toLowerCase() === requested ||
            `${item.providerID}/${item.id}`.toLowerCase() === requested ||
            `${item.providerID}/${item.modelID}`.toLowerCase() === requested,
        );
        if (matched) {
          await this.selectModel({ id: matched.modelID, providerID: matched.providerID });
          this.notify("info", `Switched model to ${matched.providerID}/${matched.modelID}.`);
          return;
        }
      }
      if (this.options.openModelPicker) {
        await this.options.openModelPicker();
        return;
      }
      const current = this.snapshot.activeModel
        ? `${this.snapshot.activeModel.providerID}/${this.snapshot.activeModel.id}`
        : "default";
      const available = this.snapshot.models
        .slice(0, 8)
        .map((m) => `${m.providerID}/${m.modelID}`)
        .join(", ");
      this.notify("info", `Active model: ${current}${available ? ` | Available: ${available}` : ""}`);
      return;
    }
    if (lower === "mcp") {
      this.openInspector("mcp");
      await this.refreshInspectorTab("mcp");
      return;
    }
    if (lower === "help") {
      const list = this.snapshot.commands
        .slice(0, 20)
        .map((cmd) => `/${cmd.name}${cmd.argsHint ? ` ${cmd.argsHint}` : ""}`)
        .join(", ");
      this.notify("info", `Slash commands: ${list}`);
      return;
    }
    if (lower === "status") {
      const activeSession = this.snapshot.sessions.find((item) => item.id === this.snapshot.activeSessionId);
      const modelLabel = this.snapshot.activeModel
        ? `${this.snapshot.activeModel.providerID}/${this.snapshot.activeModel.id}`
        : "default";
      const parts = [
        `Server: ${this.snapshot.server.status}`,
        `SSE: ${this.snapshot.sseState}`,
        `Session: ${activeSession?.title ?? "none"}`,
        `Agent: ${this.snapshot.activeAgent}`,
        `Model: ${modelLabel}`,
        ...(this.snapshot.vcsBranch ? [`Branch: ${this.snapshot.vcsBranch}`] : []),
        `Diagnostics: ${this.snapshot.activeDiagnosticsCount}`,
        `Pending approvals: ${this.snapshot.permissions.length + this.snapshot.forms.length}`,
      ];
      this.notify("info", parts.join(" | "));
      return;
    }

    if (!this.ensureGatewayUnlocked()) {
      return;
    }

    const converted = validateAndConvertAttachments(attachments, this.snapshot.workspaceRoot);
    if (!converted.ok) {
      this.notify("error", converted.error ?? "Invalid attachment rejected by security policy.");
      return;
    }

    const serverKnowsCommand =
      this.snapshot.commands.some((cmd) => cmd.name.toLowerCase() === lower && cmd.source === "server") ||
      lower === "workflow";

    const sessionId = await this.ensureActiveSessionId();
    try {
      if (serverKnowsCommand) {
        await this.api.runCommand(sessionId, {
          name: lower,
          text: args,
          ...(converted.files.length > 0 ? { files: converted.files } : {}),
          ...(converted.agents.length > 0 ? { agents: converted.agents } : {}),
          ...(converted.skills.length > 0 ? { skills: converted.skills } : {}),
        });
      } else {
        const fallbackText = `/${name}${args ? ` ${args}` : ""}`;
        await this.api.sendPrompt(sessionId, {
          text: [...converted.inlineContexts, fallbackText].join("\n\n"),
          ...(converted.files.length > 0 ? { files: converted.files } : {}),
          ...(converted.agents.length > 0 ? { agents: converted.agents } : {}),
          ...(converted.skills.length > 0 ? { skills: converted.skills } : {}),
        });
      }
    } catch (error) {
      if (isGatewayAuthRequiredError(error)) {
        await this.handleGatewayAuthRequiredError(error);
        return;
      }
      throw error;
    }

    this.scheduleRefresh({ messages: true, sessions: true });
  }

  private async ensureActiveSessionId(): Promise<string> {
    if (this.snapshot.activeSessionId) {
      return this.snapshot.activeSessionId;
    }
    const created = await this.createSession();
    if (!created) {
      throw new Error("Unable to create CodeVista session.");
    }
    return created.id;
  }

  private async handleAutomationAction(
    automationID: string,
    action: "pause" | "resume" | "run" | "delete",
  ): Promise<void> {
    if (action === "pause") {
      await this.api.pauseAutomation(automationID);
    } else if (action === "resume") {
      await this.api.resumeAutomation(automationID);
    } else if (action === "run") {
      await this.api.runAutomation(automationID);
    } else if (action === "delete") {
      await this.api.deleteAutomation(automationID);
    }
    await this.refreshInspectorTab("schedule");
  }

  private async handleOpenArtifact(msg: {
    readonly id: string;
    readonly title: string;
    readonly url?: string;
    readonly entry?: string;
  }): Promise<void> {
    const workspaceRoot = this.snapshot.workspaceRoot;
    const content = await this.api.getArtifact(msg.id, workspaceRoot);
    const entryKey = msg.entry ?? content.info.entry;
    const fileBody = content.files[entryKey] ?? Object.values(content.files)[0];

    if (typeof fileBody === "string") {
      await this.options.openDiff({
        title: `Artifact: ${msg.title || content.info.title}`,
        filePath: entryKey || `${msg.id}.txt`,
        before: "",
        after: fileBody,
      });
      return;
    }

    const rawUrl = msg.url ?? content.info.url;
    if (rawUrl) {
      const resolvedUrl =
        rawUrl.startsWith("/") && this.snapshot.server.url
          ? new URL(rawUrl, this.snapshot.server.url).toString()
          : rawUrl;
      const check = validateServerUrl(resolvedUrl, this.options.serverManager.getAllowedHosts());
      if (!check.ok) {
        this.notify("warning", `Blocked unsafe artifact URL: ${check.reason}`);
        return;
      }
      await this.options.copyText?.(check.url);
      this.notify("info", `Validated local artifact URL copied: ${check.url}`);
    }
  }

  private async handleOpenSkillFile(skillPath: string): Promise<void> {
    const knownSkillPath = this.snapshot.skills.some((skill) => path.resolve(skill.path) === path.resolve(skillPath));
    const root = this.snapshot.workspaceRoot;
    const contained = root ? resolveSafeWorkspacePath(root, skillPath) : undefined;
    const inWorkspace = Boolean(root && contained && isWithinDirectory(root, contained));

    if (!knownSkillPath && !inWorkspace) {
      this.notify("warning", `Blocked opening skill file outside known skills and workspace: ${skillPath}`);
      return;
    }
    await this.options.openFile?.(skillPath);
  }

  private async handleGitDiffAttachment(): Promise<void> {
    const diffs = await this.api.getVcsDiff(this.snapshot.workspaceRoot, "working");
    if (diffs.length === 0) {
      this.notify("info", "Working tree has no uncommitted git changes.");
      return;
    }
    const formatted = diffs
      .slice(0, 15)
      .map((item) => `### ${item.file} (${item.status}, +${item.additions}/-${item.deletions})\n\`\`\`diff\n${item.patch.slice(0, 2500)}\n\`\`\``)
      .join("\n\n");

    const attachment: ContextAttachment = {
      id: `git-diff-${Date.now()}`,
      kind: "git-diff",
      label: `Git Diff (${diffs.length} files)`,
      text: formatted,
      preview: `${diffs.length} changed file(s) in working tree`,
    };
    this.broadcast({
      type: "insertContext",
      contextType: "selection",
      text: formatted,
      source: "git-diff",
      attachment,
    });
  }

  private async handleSearchMentions(requestId: string, query: string): Promise<void> {
    const q = query.trim().toLowerCase();
    const items: MentionSearchItem[] = [];

    const builtins: readonly MentionSearchItem[] = [
      { kind: "selection", label: "selection", detail: "Current editor selection" },
      { kind: "diagnostics", label: "diagnostics", detail: "Editor errors & warnings" },
      { kind: "git-diff", label: "git-diff", detail: "Working tree git diff" },
      { kind: "terminal", label: "terminal", detail: "Terminal context" },
    ];
    for (const item of builtins) {
      if (!q || item.label.includes(q)) {
        items.push(item);
      }
    }

    for (const agent of this.snapshot.agents) {
      if (!agent.hidden && (!q || agent.name.toLowerCase().includes(q) || agent.id.toLowerCase().includes(q))) {
        items.push({
          kind: "agent",
          label: agent.id,
          detail: agent.description ?? agent.mode,
        });
      }
    }

    for (const skill of this.snapshot.skills) {
      if (!q || skill.name.toLowerCase().includes(q) || skill.id.toLowerCase().includes(q)) {
        items.push({
          kind: "skill",
          label: skill.id,
          detail: skill.description || skill.name,
        });
      }
    }

    if (this.snapshot.server.status === "ready") {
      try {
        const fsEntries = await this.api.findFiles(this.snapshot.workspaceRoot, query, { limit: 15 });
        const root = this.snapshot.workspaceRoot;
        for (const entry of fsEntries) {
          const uri = root ? `file://${path.resolve(root, entry.path)}` : undefined;
          items.push({
            kind: entry.type === "directory" ? "folder" : "file",
            label: entry.path,
            detail: entry.type,
            uri,
          });
        }
      } catch {
        // Ignore transient mention search failures; built-in and local catalog matches remain available.
      }
    }

    this.broadcast({
      type: "mentionResults",
      requestId,
      items: items.slice(0, 25),
    });
  }

  private isChangesInspectorVisible(): boolean {
    return this.inspectorOpen && this.activeInspectorTab === "changes";
  }

  private async refreshInspectorTab(tab: InspectorTab, immediate: boolean = false): Promise<void> {
    if (this.snapshot.server.status !== "ready") {
      return;
    }
    const dir = this.snapshot.workspaceRoot;
    const patch: MutablePatch<WorkbenchSnapshot> = {};

    if (tab === "changes") {
      this.lastVcsDiffRefreshAt = Date.now();
      const [vcsInfoRes, vcsDiffRes, sessionDiffRes] = await Promise.allSettled([
        this.api.getVcsInfo(dir),
        this.api.getVcsDiff(dir, "working"),
        this.snapshot.activeSessionId ? this.api.getSessionDiff(this.snapshot.activeSessionId) : Promise.resolve([]),
      ]);
      if (vcsInfoRes.status === "fulfilled" && vcsInfoRes.value?.branch) {
        patch.vcsBranch = vcsInfoRes.value.branch.current ?? vcsInfoRes.value.branch.default;
      }
      if (vcsDiffRes.status === "fulfilled" && Array.isArray(vcsDiffRes.value)) {
        patch.vcsDiffs = this.normalizeDiffs(vcsDiffRes.value, "vcs");
      }
      if (sessionDiffRes.status === "fulfilled" && Array.isArray(sessionDiffRes.value)) {
        patch.sessionDiffs = this.normalizeDiffs(sessionDiffRes.value, "session");
      }
    } else if (tab === "tasks") {
      const jobs = await this.api.listJobs();
      patch.jobs = this.normalizeJobs(jobs);
    } else if (tab === "artifacts") {
      const artifacts = await this.api.listArtifacts(dir);
      patch.artifacts = this.normalizeArtifacts(artifacts);
    } else if (tab === "skills") {
      const skills = await this.api.listSkills(dir);
      patch.skills = this.normalizeSkills(skills);
    } else if (tab === "mcp") {
      const servers = await this.api.listMcpServers(dir);
      patch.mcpServers = this.normalizeMcpServers(servers);
    } else if (tab === "schedule") {
      const automations = await this.api.listAutomations({ directory: dir });
      patch.automations = this.normalizeAutomations(automations);
    }

    this.updateSnapshot(patch, immediate);
  }

  private async refreshSessionsList(immediate: boolean = false): Promise<void> {
    const res = await this.api.listSessions({ directory: this.snapshot.workspaceRoot, limit: 50, order: "desc" });
    const filtered = res.data
      .filter((raw) => !isEphemeralRawSession(raw, this.ephemeralSessionIds))
      .map(normalizeSession);
    this.updateSnapshot({ sessions: filtered }, immediate);
  }

  private async refreshActiveSessionData(
    sessionID: string,
    options?: { readonly includeDiff?: boolean },
  ): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }

    const includeDiff = options?.includeDiff ?? this.isChangesInspectorVisible();
    const [sessionRes, messagesRes, diffRes, activeRes] = await Promise.allSettled([
      this.api.getSession(sessionID),
      this.api.getSessionMessages(sessionID, { limit: DEFAULT_MESSAGES_LIMIT }),
      includeDiff ? this.api.getSessionDiff(sessionID) : Promise.resolve(undefined),
      this.api.getActiveSessions(),
    ]);

    if (this.disposed || this.snapshot.activeSessionId !== sessionID) {
      return;
    }

    const patch: MutablePatch<WorkbenchSnapshot> = {};

    if (sessionRes.status === "fulfilled" && sessionRes.value) {
      this.rawActiveSession = sessionRes.value;
      if (sessionRes.value.agent) {
        patch.activeAgent = sessionRes.value.agent;
      }
      if (sessionRes.value.model) {
        patch.activeModel = sessionRes.value.model;
      }
      const updated = normalizeSession(sessionRes.value);
      patch.sessions = this.snapshot.sessions.map((item) => (item.id === updated.id ? updated : item));
    }

    if (messagesRes.status === "fulfilled" && Array.isArray(messagesRes.value?.data)) {
      const msgs = this.mergeStreamingDrafts(normalizeMessages(messagesRes.value.data));
      patch.messages = msgs;
      patch.steps = extractProgressSteps(msgs);
      patch.workflowGate = extractWorkflowGate(msgs, this.rawActiveSession);
    }

    if (diffRes.status === "fulfilled" && Array.isArray(diffRes.value)) {
      patch.sessionDiffs = this.normalizeDiffs(diffRes.value, "session");
    }

    if (activeRes.status === "fulfilled" && isRecord(activeRes.value)) {
      patch.running = Object.prototype.hasOwnProperty.call(activeRes.value, sessionID);
    }

    if (patch.messages) {
      patch.focusText = computeFocusText(
        patch.steps ?? this.snapshot.steps,
        patch.running ?? this.snapshot.running,
        patch.messages,
      );
    }

    this.updateSnapshot(patch, false);
  }

  private handleServerStatusChange(event: ServerStatusEvent): void {
    const serverState = this.toServerState(event);
    this.broadcast({
      type: "serverStatus",
      status: event.status,
      url: event.url,
      origin: event.origin,
      managed: event.managed,
      errorCode: event.errorCode,
      message: event.message,
    });

    if (event.status === "ready" && event.url) {
      this.updateSnapshot({ server: serverState }, true);
      this.startSseAndRefresh();
      return;
    }

    this.stopSse();
    this.stopGatewayPoll();
    this.updateSnapshot(
      {
        server: serverState,
        sseState: "disconnected",
        running: false,
        gateway: null,
        gatewayAuthFlow: { status: "idle" },
      },
      true,
    );
  }

  private startSseAndRefresh(): void {
    this.stopSse();
    if (this.disposed) {
      return;
    }

    this.sseSub = this.api.connectEvents({
      onStateChange: (sseState: SseConnectionState) => {
        this.updateSnapshot({ sseState }, false);
      },
      onEvent: (event: CodeVistaServerEvent) => {
        this.handleServerEvent(event);
      },
      onError: (error: Error) => {
        this.options.log?.(`[sse] ${this.redactErrorText(error)}`);
      },
    });

    void this.refreshAll().catch((err) => {
      this.options.log?.(`[workbench] Initial refresh failed: ${this.redactErrorText(err)}`);
    });
  }

  private stopSse(): void {
    if (this.sseSub) {
      this.sseSub.dispose();
      this.sseSub = undefined;
    }
  }

  private handleServerEvent(event: CodeVistaServerEvent): void {
    if (this.disposed) {
      return;
    }

    const data = event.data ?? {};
    const eventSessionId = typeof data.sessionID === "string" ? data.sessionID : undefined;

    if (eventSessionId && this.inlineEditWaiters.has(eventSessionId)) {
      const waiter = this.inlineEditWaiters.get(eventSessionId)!;
      if (event.type === "session.text.delta" && typeof data.delta === "string") {
        waiter.accumulatedText += data.delta;
        return;
      }
      if (event.type === "session.execution.succeeded" || event.type === "session.idle") {
        void this.resolveInlineEditFromMessages(eventSessionId, waiter);
        return;
      }
      if (event.type === "session.execution.failed") {
        waiter.reject(new Error(formatErrorValue(data.error) ?? "Inline edit failed."));
        return;
      }
      if (event.type === "session.execution.interrupted") {
        waiter.reject(new Error("Inline edit aborted."));
        return;
      }
      return;
    }

    if (eventSessionId && this.ephemeralSessionIds.has(eventSessionId)) {
      return;
    }

    const isActiveSession = Boolean(eventSessionId && eventSessionId === this.snapshot.activeSessionId);

    switch (event.type) {
      case "server.connected": {
        this.scheduleRefresh({ sessions: true, messages: true, permissionsAndForms: true });
        return;
      }

      case "session.text.delta":
      case "session.reasoning.delta": {
        if (
          typeof data.sessionID === "string" &&
          typeof data.assistantMessageID === "string" &&
          typeof data.ordinal === "number" &&
          typeof data.delta === "string"
        ) {
          const kind = event.type === "session.text.delta" ? "text" : "reasoning";
          this.enqueueStreamDelta(data.sessionID, data.assistantMessageID, kind, data.ordinal, data.delta);
        }
        return;
      }

      case "session.execution.started": {
        if (isActiveSession) {
          this.updateSnapshot({ running: true }, false);
        }
        return;
      }

      case "session.status": {
        if (isActiveSession && isRecord(data.status) && typeof data.status.type === "string") {
          const isIdle = data.status.type === "idle";
          if (isIdle) {
            this.flushStreamDeltas(false);
            this.streamingDrafts.clear();
            this.updateSnapshot({ running: false }, false);
            this.scheduleRefresh({
              messages: true,
              sessions: true,
              ...(this.isChangesInspectorVisible() ? { vcsAndDiffs: true } : {}),
              stats: true,
            });
          } else {
            this.updateSnapshot({ running: true }, false);
          }
        }
        return;
      }

      case "session.idle":
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted": {
        if (isActiveSession) {
          this.flushStreamDeltas(false);
          this.streamingDrafts.clear();
          this.updateSnapshot({ running: false }, false);
          this.scheduleRefresh({
            messages: true,
            sessions: true,
            ...(this.isChangesInspectorVisible() ? { vcsAndDiffs: true } : {}),
            stats: true,
          });
        } else {
          this.scheduleRefresh({ sessions: true });
        }
        return;
      }

      case "session.step.ended":
      case "session.step.failed": {
        if (isActiveSession) {
          this.flushStreamDeltas(true);
          this.scheduleRefresh({
            messages: true,
            ...(this.shouldScheduleVcsRefresh() ? { vcsAndDiffs: true } : {}),
          });
        }
        return;
      }

      case "session.text.ended":
      case "session.reasoning.ended": {
        if (isActiveSession && typeof data.assistantMessageID === "string") {
          this.flushStreamDeltas(true);
          this.streamingDrafts.delete(data.assistantMessageID);
        }
        return;
      }

      case "session.tool.progress": {
        if (isActiveSession) {
          const now = Date.now();
          if (now - this.lastToolProgressRefreshAt >= TOOL_PROGRESS_REFRESH_MS) {
            this.lastToolProgressRefreshAt = now;
            this.scheduleRefresh({ messages: true });
          }
        }
        return;
      }

      case "session.tool.called":
      case "session.tool.success":
      case "session.tool.failed":
      case "session.shell.started":
      case "session.shell.ended":
      case "session.synthetic":
      case "session.compaction.started":
      case "session.compaction.ended":
      case "session.compaction.failed": {
        if (isActiveSession) {
          const mayTouchFiles = event.type === "session.tool.success" || event.type === "session.shell.ended";
          this.scheduleRefresh({
            messages: true,
            ...(mayTouchFiles && this.shouldScheduleVcsRefresh() ? { vcsAndDiffs: true } : {}),
          });
        }
        return;
      }

      case "session.agent.selected": {
        if (isActiveSession && typeof data.agent === "string") {
          this.updateSnapshot({ activeAgent: data.agent }, false);
        }
        this.scheduleRefresh({ sessions: true });
        return;
      }

      case "session.model.selected": {
        if (
          isActiveSession &&
          isRecord(data.model) &&
          typeof data.model.id === "string" &&
          typeof data.model.providerID === "string"
        ) {
          this.updateSnapshot(
            {
              activeModel: {
                id: data.model.id,
                providerID: data.model.providerID,
                variant: typeof data.model.variant === "string" ? data.model.variant : undefined,
              },
            },
            false,
          );
        }
        this.scheduleRefresh({ sessions: true });
        return;
      }

      case "session.created":
      case "session.renamed":
      case "session.deleted":
      case "session.archived":
      case "session.unarchived":
      case "session.forked":
      case "session.revert.staged":
      case "session.revert.cleared":
      case "session.revert.committed": {
        this.scheduleRefresh({ sessions: true, messages: isActiveSession, vcsAndDiffs: isActiveSession });
        return;
      }

      case "permission.asked":
      case "permission.replied":
      case "form.created":
      case "form.replied":
      case "form.cancelled": {
        this.scheduleRefresh({ permissionsAndForms: true });
        return;
      }

      case "experimental.job.updated": {
        this.scheduleRefresh({ jobs: true });
        return;
      }

      case "agent.updated":
      case "model.updated":
      case "provider.updated":
      case "command.updated":
      case "skill.updated":
      case "config.updated": {
        this.scheduleRefresh({ catalogs: true });
        return;
      }

      case "artifact.updated": {
        this.scheduleRefresh({ artifacts: true });
        return;
      }

      case "mcp.status.changed":
      case "mcp.tools.changed":
      case "mcp.resources.changed": {
        this.scheduleRefresh({ mcp: true });
        return;
      }

      case "vcs.branch.updated": {
        if (typeof data.branch === "string" || data.branch === undefined) {
          const nextBranch = typeof data.branch === "string" ? data.branch : undefined;
          if (nextBranch !== this.snapshot.vcsBranch) {
            this.updateSnapshot({ vcsBranch: nextBranch }, false);
          }
        }
        if (this.shouldScheduleVcsRefresh()) {
          this.scheduleRefresh({ vcsAndDiffs: true });
        }
        return;
      }

      case "filesystem.changed": {
        if (this.shouldScheduleVcsRefresh()) {
          this.scheduleRefresh({ vcsAndDiffs: true });
        }
        return;
      }

      case "gateway.auth_required": {
        const reason = isValidGatewayReason(data.reason) ? data.reason : "not_signed_in";
        const brokerUrl = typeof data.brokerUrl === "string" ? data.brokerUrl : undefined;
        const currentGateway = this.snapshot.gateway;
        this.updateSnapshot(
          {
            running: false,
            gateway: currentGateway
              ? {
                  ...currentGateway,
                  configured: true,
                  requireAuth: true,
                  authenticated: false,
                  reason,
                  ...(brokerUrl ? { brokerBaseUrl: brokerUrl } : {}),
                }
              : {
                  configured: true,
                  authenticated: false,
                  requireAuth: true,
                  lockProviders: false,
                  allowDeviceFlow: true,
                  managed: false,
                  ...(brokerUrl ? { brokerBaseUrl: brokerUrl } : {}),
                  models: [],
                  reason,
                },
          },
          true,
        );
        if (typeof data.message === "string" && data.message.trim()) {
          this.notify("warning", data.message);
        }
        void this.refreshGatewayStatus(false);
        return;
      }

      case "gateway.status_changed": {
        const authenticated = data.authenticated === true;
        if (authenticated) {
          this.stopGatewayPoll();
          this.updateSnapshot({ gatewayAuthFlow: { status: "idle" } }, true);
        }
        void this.syncGatewayAndCatalogs(authenticated);
        return;
      }

      case "credential.updated": {
        void this.syncGatewayAndCatalogs();
        return;
      }
    }
  }

  private async resolveInlineEditFromMessages(sessionId: string, waiter: InlineEditWaiter): Promise<void> {
    try {
      const messagesRes = await this.api.getSessionMessages(sessionId, { limit: 20 });
      const normalized = normalizeMessages(messagesRes.data);
      const latestAssistant = [...normalized].reverse().find((item) => item.role === "assistant");
      if (latestAssistant?.errorText && !latestAssistant.text) {
        waiter.reject(new Error(latestAssistant.errorText));
        return;
      }
      waiter.resolve(latestAssistant?.text || waiter.accumulatedText);
    } catch {
      if (waiter.accumulatedText) {
        waiter.resolve(waiter.accumulatedText);
      } else {
        waiter.reject(new Error("Failed to read inline edit completion result."));
      }
    }
  }

  private shouldScheduleVcsRefresh(): boolean {
    return this.isChangesInspectorVisible() && Date.now() - this.lastVcsDiffRefreshAt >= VCS_DIFF_COOLDOWN_MS;
  }

  private enqueueStreamDelta(
    sessionID: string,
    messageID: string,
    kind: "text" | "reasoning",
    ordinal: number,
    delta: string,
  ): void {
    if (!delta) {
      return;
    }
    const key = `${sessionID}\0${messageID}\0${kind}\0${ordinal}`;
    const existing = this.pendingStreamDeltas.get(key);
    if (existing) {
      existing.delta += delta;
    } else {
      this.pendingStreamDeltas.set(key, { sessionID, messageID, kind, ordinal, delta });
    }
    if (!this.streamDeltaFlushTimer) {
      this.streamDeltaFlushTimer = setTimeout(() => {
        this.streamDeltaFlushTimer = undefined;
        this.flushStreamDeltas(true);
      }, STREAM_DELTA_FLUSH_MS);
      this.streamDeltaFlushTimer.unref();
    }
  }

  private flushStreamDeltas(emitToWebview: boolean): void {
    if (this.streamDeltaFlushTimer) {
      clearTimeout(this.streamDeltaFlushTimer);
      this.streamDeltaFlushTimer = undefined;
    }
    if (this.pendingStreamDeltas.size === 0 || this.disposed) {
      this.pendingStreamDeltas.clear();
      return;
    }
    const batch = Array.from(this.pendingStreamDeltas.values());
    this.pendingStreamDeltas.clear();

    for (const item of batch) {
      if (emitToWebview) {
        this.broadcast({
          type: "streamDelta",
          sessionID: item.sessionID,
          messageID: item.messageID,
          kind: item.kind,
          ordinal: item.ordinal,
          delta: item.delta,
        });
      }
      if (item.sessionID === this.snapshot.activeSessionId) {
        this.applyStreamingDelta(item.messageID, item.kind, item.ordinal, item.delta);
      }
    }
  }

  private applyStreamingDelta(
    messageID: string,
    kind: "text" | "reasoning",
    ordinal: number,
    delta: string,
  ): void {
    const existing = this.streamingDrafts.get(messageID) ??
      this.snapshot.messages.find((msg) => msg.id === messageID) ?? {
        id: messageID,
        role: "assistant" as const,
        createdAt: Date.now(),
        text: "",
        parts: [],
        agent: this.snapshot.activeAgent,
        model: this.snapshot.activeModel,
        streaming: true,
      };

    const existingParts = [...(existing.parts ?? [])];
    const partIndex = existingParts.findIndex((p) => p.kind === kind && p.ordinal === ordinal);
    if (partIndex >= 0) {
      const target = existingParts[partIndex];
      if (target.kind === "text" || target.kind === "reasoning") {
        existingParts[partIndex] = { ...target, text: target.text + delta };
      }
    } else {
      existingParts.push(
        kind === "text"
          ? { kind: "text", ordinal, text: delta }
          : { kind: "reasoning", ordinal, text: delta },
      );
    }

    const updatedText =
      kind === "text"
        ? existingParts
            .filter((p): p is Extract<AssistantPart, { kind: "text" }> => p.kind === "text")
            .map((p) => p.text)
            .join("\n\n")
        : existing.text;

    const updated: WorkbenchMessage = {
      ...existing,
      text: updatedText,
      parts: existingParts,
      streaming: true,
    };

    this.streamingDrafts.set(messageID, updated);

    const idx = this.snapshot.messages.findIndex((msg) => msg.id === messageID);
    const nextMessages =
      idx >= 0
        ? this.snapshot.messages.map((msg, i) => (i === idx ? updated : msg))
        : [...this.snapshot.messages, updated];

    const wasRunning = this.snapshot.running;
    // Update snapshot in memory without emitting a full-snapshot message per token;
    // live UI consumers consume incremental `streamDelta` messages directly.
    this.snapshot = {
      ...this.snapshot,
      messages: nextMessages,
      running: true,
    };
    if (!wasRunning) {
      this.notifySnapshotListeners();
    }
  }

  private mergeStreamingDrafts(messages: readonly WorkbenchMessage[]): readonly WorkbenchMessage[] {
    if (this.streamingDrafts.size === 0) {
      return messages;
    }
    const merged = messages.map((msg) => {
      if (!msg.streaming) {
        this.streamingDrafts.delete(msg.id);
        return msg;
      }
      const draft = this.streamingDrafts.get(msg.id);
      if (!draft) {
        return msg;
      }
      return draft.text.length >= msg.text.length ? draft : msg;
    });
    const knownIds = new Set(messages.map((msg) => msg.id));
    for (const [draftId, draft] of this.streamingDrafts) {
      if (!knownIds.has(draftId)) {
        merged.push(draft);
      }
    }
    return merged;
  }

  private scheduleRefresh(flags: RefreshScopeFlags): void {
    this.pendingRefreshFlags = {
      ...this.pendingRefreshFlags,
      ...flags,
    };
    if (this.refreshCoalesceTimer) {
      return;
    }
    this.refreshCoalesceTimer = setTimeout(() => {
      this.refreshCoalesceTimer = undefined;
      const toRun = this.pendingRefreshFlags;
      this.pendingRefreshFlags = {};
      void this.executeScheduledRefresh(toRun);
    }, REFRESH_COALESCE_MS);
    this.refreshCoalesceTimer.unref();
  }

  private async executeScheduledRefresh(flags: RefreshScopeFlags): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }

    if (this.refreshInFlight) {
      this.pendingRefreshFlags = {
        ...this.pendingRefreshFlags,
        ...flags,
      };
      return;
    }

    this.refreshInFlight = true;
    const dir = this.snapshot.workspaceRoot;

    try {
      if (flags.sessions) {
        await this.refreshSessionsList(false);
      }
      if (flags.messages && this.snapshot.activeSessionId) {
        await this.refreshActiveSessionData(this.snapshot.activeSessionId, {
          includeDiff: !flags.vcsAndDiffs && this.isChangesInspectorVisible(),
        });
      }
      if (flags.permissionsAndForms) {
        const [perms, forms] = await Promise.all([
          this.api.listPermissionRequests(dir),
          this.api.listForms(dir),
        ]);
        this.updateSnapshot(
          {
            permissions: this.normalizePermissions(perms),
            forms: this.normalizeForms(forms),
          },
          false,
        );
      }
      if (flags.jobs) {
        const jobs = await this.api.listJobs();
        this.updateSnapshot({ jobs: this.normalizeJobs(jobs) }, false);
      }
      if (flags.vcsAndDiffs && this.isChangesInspectorVisible()) {
        await this.refreshInspectorTab("changes", false);
      }
      if (flags.artifacts) {
        await this.refreshInspectorTab("artifacts", false);
      }
      if (flags.mcp) {
        await this.refreshInspectorTab("mcp", false);
      }
      if (flags.catalogs) {
        const [agents, models, commands, skills] = await Promise.all([
          this.api.listAgents(dir),
          this.api.listModels(dir),
          this.api.listCommands(dir),
          this.api.listSkills(dir),
        ]);
        this.updateSnapshot(
          {
            agents: this.normalizeAgents(agents),
            models: this.normalizeModels(models),
            commands: mergeSlashCommands(commands, this.snapshot.locale),
            skills: this.normalizeSkills(skills),
          },
          false,
        );
      }
      if (flags.stats) {
        const stats = await this.api.getSessionStats();
        this.updateSnapshot({ stats: this.normalizeStats(stats) }, false);
      }
    } catch (error) {
      this.options.log?.(`[workbench] Background refresh error: ${this.redactErrorText(error)}`);
    } finally {
      this.refreshInFlight = false;
      if (!this.disposed && Object.keys(this.pendingRefreshFlags).length > 0 && !this.refreshCoalesceTimer) {
        this.scheduleRefresh({});
      }
    }
  }

  private stopGatewayPoll(): void {
    if (this.gatewayPollTimer) {
      clearInterval(this.gatewayPollTimer);
      this.gatewayPollTimer = undefined;
    }
    this.activeGatewayAttemptId = undefined;
  }

  private startGatewayAttemptPolling(attemptID: string, expiresAt: number): void {
    this.stopGatewayPoll();
    this.activeGatewayAttemptId = attemptID;
    const now = Date.now();
    const boundedExpires = expiresAt > now ? expiresAt + 5_000 : now + GATEWAY_POLL_MAX_DURATION_MS;
    const deadline = Math.min(boundedExpires, now + GATEWAY_POLL_MAX_DURATION_MS);
    let inFlight = false;

    this.gatewayPollTimer = setInterval(() => {
      if (this.disposed || this.activeGatewayAttemptId !== attemptID) {
        this.stopGatewayPoll();
        return;
      }
      if (Date.now() > deadline) {
        this.stopGatewayPoll();
        this.updateSnapshot(
          {
            gatewayAuthFlow: {
              status: "error",
              error: "Authorization timed out. Please try again.",
            },
          },
          true,
        );
        return;
      }
      if (inFlight) {
        return;
      }
      inFlight = true;
      void this.pollGatewayAttemptOnce(attemptID).finally(() => {
        inFlight = false;
      });
    }, GATEWAY_POLL_INTERVAL_MS);
    this.gatewayPollTimer.unref();
  }

  private async pollGatewayAttemptOnce(attemptID: string): Promise<void> {
    if (this.disposed || this.activeGatewayAttemptId !== attemptID || this.snapshot.server.status !== "ready") {
      return;
    }
    try {
      const status = await this.api.getIntegrationAttempt(
        this.snapshot.workspaceRoot,
        attemptID,
        GATEWAY_INTEGRATION_ID,
      );
      if (this.disposed || this.activeGatewayAttemptId !== attemptID) {
        return;
      }
      if (status.status === "complete") {
        this.stopGatewayPoll();
        this.updateSnapshot({ gatewayAuthFlow: { status: "idle" } }, true);
        await this.syncGatewayAndCatalogs(true);
        return;
      }
      if (status.status === "failed") {
        this.stopGatewayPoll();
        this.updateSnapshot(
          {
            gatewayAuthFlow: {
              status: "error",
              error: status.message ? this.redactErrorText(status.message) : "Authorization failed.",
            },
          },
          true,
        );
        return;
      }
      if (status.status === "expired") {
        this.stopGatewayPoll();
        this.updateSnapshot(
          {
            gatewayAuthFlow: {
              status: "error",
              error: "Authorization expired. Please try again.",
            },
          },
          true,
        );
      }
    } catch (error) {
      if (this.disposed || this.activeGatewayAttemptId !== attemptID) {
        return;
      }
      if (error instanceof CodeVistaApiError && error.statusCode === 404) {
        this.stopGatewayPoll();
        const latest = await this.refreshGatewayStatus(false);
        if (!latest?.authenticated && this.snapshot.gatewayAuthFlow.attemptID === attemptID) {
          this.updateSnapshot({ gatewayAuthFlow: { status: "idle" } }, true);
        }
      }
    }
  }

  private ensureGatewayUnlocked(): boolean {
    if (!this.isGatewayLocked()) {
      return true;
    }
    const currentGateway = this.snapshot.gateway;
    if (currentGateway && !currentGateway.reason) {
      this.updateSnapshot(
        {
          gateway: {
            ...currentGateway,
            reason: "not_signed_in",
          },
        },
        true,
      );
    } else {
      this.broadcast({ type: "snapshot", snapshot: this.snapshot });
    }
    this.notify("warning", "Sign in to CodeVista Gateway to continue.");
    return false;
  }

  private async handleGatewayAuthRequiredError(
    error: CodeVistaApiError & { readonly gatewayAuthRequired: NonNullable<CodeVistaApiError["gatewayAuthRequired"]> },
  ): Promise<void> {
    const detail = error.gatewayAuthRequired;
    const currentGateway = this.snapshot.gateway;
    this.updateSnapshot(
      {
        running: false,
        gateway: currentGateway
          ? {
              ...currentGateway,
              configured: true,
              requireAuth: true,
              authenticated: false,
              reason: detail.reason,
              ...(detail.brokerUrl ? { brokerBaseUrl: detail.brokerUrl } : {}),
            }
          : {
              configured: true,
              authenticated: false,
              requireAuth: true,
              lockProviders: false,
              allowDeviceFlow: true,
              managed: false,
              ...(detail.brokerUrl ? { brokerBaseUrl: detail.brokerUrl } : {}),
              models: [],
              reason: detail.reason,
            },
      },
      true,
    );
    this.notify("warning", detail.message);
    await this.refreshGatewayStatus(false);
  }

  private async syncGatewayAndCatalogs(authenticatedHint?: boolean): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }
    const prevAuthenticated = this.snapshot.gateway?.authenticated ?? false;
    const status = await this.refreshGatewayStatus(false);
    const isNowAuthenticated = status ? status.authenticated : Boolean(authenticatedHint);
    if (isNowAuthenticated && prevAuthenticated) {
      await this.refreshCatalogsAfterAuth(true);
    }
  }

  private async refreshCatalogsAfterAuth(isAuthenticated: boolean): Promise<void> {
    if (this.disposed || this.snapshot.server.status !== "ready") {
      return;
    }
    const dir = this.snapshot.workspaceRoot;
    const [agentsRes, modelsRes, defaultModelRes, commandsRes, skillsRes] = await Promise.allSettled([
      this.api.listAgents(dir),
      this.api.listModels(dir),
      this.api.getDefaultModel(dir),
      this.api.listCommands(dir),
      this.api.listSkills(dir),
    ]);
    if (this.disposed) {
      return;
    }
    const patch: MutablePatch<WorkbenchSnapshot> = {};
    if (agentsRes.status === "fulfilled" && Array.isArray(agentsRes.value)) {
      patch.agents = this.normalizeAgents(agentsRes.value);
    }
    if (modelsRes.status === "fulfilled" && Array.isArray(modelsRes.value)) {
      const normalizedModels = this.normalizeModels(modelsRes.value);
      patch.models = normalizedModels;
      const currentActive = this.snapshot.activeModel;
      const currentStillAvailable =
        currentActive !== undefined &&
        normalizedModels.some(
          (m) => m.providerID === currentActive.providerID && m.modelID === currentActive.id,
        );
      if (!isAuthenticated && this.snapshot.gateway?.lockProviders) {
        patch.activeModel = undefined;
      } else if (!currentStillAvailable) {
        if (defaultModelRes.status === "fulfilled" && defaultModelRes.value) {
          patch.activeModel = {
            id: defaultModelRes.value.modelID,
            providerID: defaultModelRes.value.providerID,
          };
        } else if (normalizedModels.length > 0) {
          patch.activeModel = {
            id: normalizedModels[0].modelID,
            providerID: normalizedModels[0].providerID,
          };
        } else {
          patch.activeModel = undefined;
        }
      }
    }
    if (commandsRes.status === "fulfilled" && Array.isArray(commandsRes.value)) {
      patch.commands = mergeSlashCommands(commandsRes.value, this.snapshot.locale);
    }
    if (skillsRes.status === "fulfilled" && Array.isArray(skillsRes.value)) {
      patch.skills = this.normalizeSkills(skillsRes.value);
    }
    this.updateSnapshot(patch, true);
  }

  private notifyGatewayStatusListeners(): void {
    for (const listener of this.gatewayStatusListeners) {
      try {
        listener(this.snapshot.gateway);
      } catch (error) {
        this.options.log?.(`[workbench] Gateway status listener error: ${this.redactErrorText(error)}`);
      }
    }
  }

  private notifySnapshotListeners(): void {
    for (const listener of this.snapshotListeners) {
      try {
        listener(this.snapshot);
      } catch (error) {
        this.options.log?.(`[workbench] Snapshot listener error: ${this.redactErrorText(error)}`);
      }
    }
  }

  private updateSnapshot(patch: Partial<WorkbenchSnapshot>, immediateBroadcast: boolean): void {
    const prevGateway = this.snapshot.gateway;
    this.snapshot = {
      ...this.snapshot,
      ...patch,
    };

    this.notifySnapshotListeners();
    if (!areGatewayStatusesEqual(prevGateway, this.snapshot.gateway)) {
      this.notifyGatewayStatusListeners();
    }

    if (immediateBroadcast) {
      if (this.snapshotDebounceTimer) {
        clearTimeout(this.snapshotDebounceTimer);
        this.snapshotDebounceTimer = undefined;
      }
      this.flushStreamDeltas(false);
      this.broadcast({ type: "snapshot", snapshot: this.snapshot });
      return;
    }

    if (this.snapshotDebounceTimer) {
      return;
    }
    this.snapshotDebounceTimer = setTimeout(() => {
      this.snapshotDebounceTimer = undefined;
      if (!this.disposed) {
        this.flushStreamDeltas(false);
        this.broadcast({ type: "snapshot", snapshot: this.snapshot });
      }
    }, SNAPSHOT_DEBOUNCE_MS);
    this.snapshotDebounceTimer.unref();
  }

  private broadcast(message: HostToWorkbenchMessage): void {
    for (const sink of this.sinks) {
      this.safeSendToSink(sink, message);
    }
  }

  private safeSendToSink(
    sink: (message: HostToWorkbenchMessage) => Thenable<boolean> | Promise<boolean> | boolean,
    message: HostToWorkbenchMessage,
  ): void {
    try {
      const res = sink(message);
      if (res && typeof (res as PromiseLike<boolean>).then === "function") {
        void Promise.resolve(res).catch(() => {
          // Ignore disposed webview postMessage failures.
        });
      }
    } catch {
      // Ignore synchronous sink errors.
    }
  }

  private notify(level: "info" | "warning" | "error", message: string): void {
    this.broadcast({
      type: "notification",
      level,
      message: this.redactErrorText(message),
    });
  }

  private toServerState(event: ServerStatusEvent): WorkbenchServerState {
    return {
      status: event.status,
      url: event.url,
      origin: event.origin,
      managed: event.managed,
      errorCode: event.errorCode,
      message: event.message ? this.redactErrorText(event.message) : undefined,
      version: this.snapshot?.server.version,
    };
  }

  private extractConfigSettings(entries: readonly RawConfigEntry[]): {
    readonly approvalMode?: ApprovalMode;
    readonly profile?: "full" | "compact" | "off";
  } {
    let approvalMode: ApprovalMode | undefined;
    let profile: "full" | "compact" | "off" | undefined;

    for (const entry of entries) {
      if (entry.type !== "document" || !entry.info || !isRecord(entry.info.workflows)) {
        continue;
      }
      const wf = entry.info.workflows;
      if (wf.approvalMode === "semi-auto" || wf.approvalMode === "step" || wf.approvalMode === "auto") {
        approvalMode = wf.approvalMode;
      }
      if (wf.profile === "full" || wf.profile === "compact" || wf.profile === "off") {
        profile = wf.profile;
      }
    }

    return { approvalMode, profile };
  }

  private normalizeAgents(agents: readonly RawAgentInfo[]): readonly WorkbenchAgent[] {
    return agents.map((agent) => {
      const denyAll = agent.permissions?.every((rule) => rule.effect !== "allow" || rule.action === "read");
      return {
        id: agent.id,
        name: agent.name,
        description: agent.description,
        mode: agent.mode,
        hidden: agent.hidden,
        readOnly: agent.id === "plan" || agent.id === "explore" || agent.id.includes("reviewer") || agent.id.includes("auditor") || Boolean(denyAll),
        color: agent.color,
      };
    });
  }

  private normalizeModels(models: readonly RawModelInfo[]): readonly WorkbenchModel[] {
    return models
      .filter((model) => model.enabled !== false && (!model.type || model.type === "chat"))
      .map((model) => ({
        id: model.id,
        modelID: model.modelID,
        providerID: model.providerID,
        name: model.name,
        contextLimit: model.limit?.context,
        outputLimit: model.limit?.output,
      }));
  }

  private normalizeSkills(skills: readonly RawSkillInfo[]): readonly WorkbenchSkill[] {
    return skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description ?? "",
      autoinvoke: skill.autoinvoke !== false,
      path: skill.path,
    }));
  }

  private normalizeMcpServers(servers: readonly RawMcpServer[]): readonly WorkbenchMcpServer[] {
    return servers.map((server) => {
      const normalized = normalizeMcpStatus(server.status);
      return {
        name: server.name,
        title: server.title,
        status: normalized.status,
        error: normalized.error ? this.redactErrorText(normalized.error) : undefined,
      };
    });
  }

  private normalizeArtifacts(artifacts: readonly RawArtifactInfo[]): readonly WorkbenchArtifact[] {
    return artifacts.map((item) => ({
      id: item.id,
      title: item.title,
      provider: item.provider,
      entry: item.entry,
      url: item.url,
      sessionID: item.sessionID,
      createdAt: item.time ? toEpochMs(item.time.created) || undefined : undefined,
    }));
  }

  private normalizeAutomations(automations: readonly RawAutomationInfo[]): readonly WorkbenchAutomation[] {
    return automations.map((item) => ({
      id: item.id,
      name: item.name,
      status: item.status,
      triggerLabel: formatTriggerLabel(item),
      nextDueAt: item.nextDueAt !== undefined ? toEpochMs(item.nextDueAt) || undefined : undefined,
      lastRunAt: item.lastRunAt !== undefined ? toEpochMs(item.lastRunAt) || undefined : undefined,
      runCount: item.runCount,
      readOnly: MAINTENANCE_PRESETS.some((p) => p.titleEn === item.name || p.titleVi === item.name),
    }));
  }

  private normalizeJobs(jobs: readonly RawJobInfo[]): readonly WorkbenchJob[] {
    return jobs.map((job) => {
      const kind =
        job.kind === "subagent" ||
        job.kind === "shell" ||
        job.kind === "image" ||
        job.kind === "video" ||
        job.kind === "codemode"
          ? job.kind
          : "unknown";
      return {
        id: job.id,
        kind,
        status: job.status,
        title: job.title ?? job.description ?? job.command ?? job.id,
        sessionID: job.sessionID,
        childSessionID: job.childSessionID,
        agent: job.agent,
        command: job.command,
        startedAt: job.time ? toEpochMs(job.time.started) || undefined : undefined,
      };
    });
  }

  private normalizeDiffs(diffs: readonly RawFileDiff[], source: "session" | "vcs"): readonly WorkbenchFileDiff[] {
    const prefix = `${source}:`;
    for (const key of Array.from(this.fullDiffPatches.keys())) {
      if (key.startsWith(prefix)) {
        this.fullDiffPatches.delete(key);
      }
    }
    const capped = diffs.slice(0, MAX_DIFF_FILES);
    return capped.map((diff) => {
      if (typeof diff.patch === "string") {
        this.fullDiffPatches.set(`${prefix}${diff.file}`, diff.patch);
      }
      return {
        file: diff.file,
        status: diff.status,
        additions: diff.additions,
        deletions: diff.deletions,
        patch: typeof diff.patch === "string" ? truncateDisplayText(diff.patch, MAX_DIFF_PATCH_CHARS) : undefined,
        source,
      };
    });
  }

  private normalizePermissions(reqs: readonly RawPermissionRequest[]): readonly PendingPermission[] {
    return reqs.map((req) => ({
      id: req.id,
      sessionID: req.sessionID,
      action: req.action,
      resources: req.resources,
      message: req.message,
      metadata: req.metadata,
    }));
  }

  private normalizeForms(forms: readonly RawFormInfo[]): readonly PendingForm[] {
    return forms.map((form) => ({
      id: form.id,
      sessionID: form.sessionID,
      title: form.title,
      fields: normalizeFormFields(form.fields),
    }));
  }

  private normalizeStats(stats: RawSessionStats): SessionStatsSummary {
    return {
      sessions: stats.sessions,
      subagents: stats.subagents,
      prompts: stats.prompts,
      steps: stats.steps,
      activeDays: stats.activeDays,
      tokens: toTokenSummary(stats.tokens),
    };
  }

  private execGateCli(binaryPath: string, workspaceRoot: string): Promise<GateRunResult> {
    const startedAt = Date.now();
    return new Promise((resolve) => {
      execFile(
        binaryPath,
        ["gate", "--secrets", "--json", "--dir", workspaceRoot],
        {
          cwd: workspaceRoot,
          shell: false,
          timeout: GATE_TIMEOUT_MS,
          windowsHide: true,
          maxBuffer: 2 * 1024 * 1024,
        },
        (err, stdout, stderr) => {
          const durationMs = Date.now() - startedAt;
          const trimmedStdout = stdout.trim();
          if (trimmedStdout) {
            try {
              const parsed = JSON.parse(trimmedStdout) as unknown;
              if (isRecord(parsed) && Array.isArray(parsed.checks)) {
                const findings: GateFinding[] = [];
                const summaries: string[] = [];
                for (const check of parsed.checks) {
                  if (!isRecord(check)) {
                    continue;
                  }
                  const gateName = typeof check.gate === "string" ? check.gate : "secrets";
                  const checkSeverity: GateFinding["severity"] =
                    check.status === "invalid" ? "warning" : check.status === "pass" ? "info" : "error";
                  if (typeof check.reason === "string" && check.reason.trim()) {
                    summaries.push(this.redactErrorText(check.reason.trim()));
                  }
                  if (Array.isArray(check.findings)) {
                    for (const finding of check.findings) {
                      if (!isRecord(finding)) {
                        continue;
                      }
                      const ruleName = typeof finding.rule === "string" ? finding.rule : gateName;
                      findings.push({
                        file: this.redactErrorText(typeof finding.file === "string" ? finding.file : "unknown"),
                        line: typeof finding.line === "number" ? finding.line : undefined,
                        rule: this.redactErrorText(ruleName),
                        severity: checkSeverity,
                        message:
                          typeof finding.snippet === "string" && finding.snippet
                            ? `[REDACTED secret match] (${gateName}: ${this.redactErrorText(ruleName)})`
                            : `Secret finding (${gateName})`,
                      });
                    }
                  }
                }
                const ok = parsed.status === "pass" && parsed.exitCode === 0;
                resolve({
                  ok,
                  ranAt: startedAt,
                  durationMs,
                  summary: summaries.join("; ") || (ok ? "All gates passed." : "Gate check blocked."),
                  findings,
                });
                return;
              }
            } catch {
              // Fall through to error handling if stdout was not valid gate JSON.
            }
          }

          const fallbackMsg = stderr.trim() || (err instanceof Error ? err.message : "Failed to run secret gate.");
          resolve({
            ok: false,
            ranAt: startedAt,
            durationMs,
            summary: this.redactErrorText(fallbackMsg),
            findings: [],
          });
        },
      );
    });
  }

  private redactErrorText(errorOrText: unknown): string {
    const raw =
      typeof errorOrText === "string"
        ? errorOrText
        : errorOrText instanceof Error
          ? errorOrText.message
          : String(errorOrText);
    return redactSecretsFromText(raw, [
      this.options.serverManager.getAuthHeader(),
      process.env.CODEVISTA_PASSWORD,
      process.env.CODEVISTA_SERVER_PASSWORD,
    ]);
  }
}
