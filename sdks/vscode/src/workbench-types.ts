import type { ResolvedLocale } from "./config.js";
import type { ServerErrorCode, ServerStatus } from "./server.js";

export type ApprovalMode = "semi-auto" | "step" | "auto";
export type SidebarViewMode = "native" | "webui";
export type InspectorTab = "changes" | "tasks" | "artifacts" | "skills" | "mcp" | "schedule";
export type SseConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";

export interface ModelRef {
  readonly id: string;
  readonly providerID: string;
  readonly variant?: string;
}

export interface TokenUsageSummary {
  readonly input: number;
  readonly output: number;
  readonly reasoning: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

export interface WorkbenchSession {
  readonly id: string;
  readonly title: string;
  readonly parentID?: string;
  readonly agent?: string;
  readonly model?: ModelRef;
  readonly outcome?: "succeeded" | "failed" | "interrupted";
  readonly tokens?: TokenUsageSummary;
  readonly cost?: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly hasPendingRevert?: boolean;
  readonly archived?: boolean;
}

export interface ContextAttachment {
  readonly id: string;
  readonly kind: "file" | "folder" | "selection" | "diagnostics" | "git-diff" | "image" | "skill" | "agent" | "terminal";
  readonly label: string;
  readonly uri?: string;
  readonly text?: string;
  readonly mimeType?: string;
  readonly preview?: string;
  readonly detail?: string;
}

export type ToolCallStatus = "streaming" | "running" | "completed" | "error";

export interface MessageToolPart {
  readonly kind: "tool";
  readonly id: string;
  readonly name: string;
  readonly status: ToolCallStatus;
  readonly input?: Record<string, unknown>;
  readonly outputText?: string;
  readonly errorText?: string;
  readonly metadata?: Record<string, unknown>;
  readonly startedAt?: number;
  readonly completedAt?: number;
}

export interface MessageReasoningPart {
  readonly kind: "reasoning";
  readonly ordinal: number;
  readonly text: string;
  readonly startedAt?: number;
  readonly completedAt?: number;
}

export interface MessageTextPart {
  readonly kind: "text";
  readonly ordinal: number;
  readonly text: string;
}

export type AssistantPart = MessageTextPart | MessageReasoningPart | MessageToolPart;

export interface WorkbenchMessage {
  readonly id: string;
  readonly role: "user" | "assistant" | "shell" | "system" | "compaction" | "synthetic";
  readonly createdAt: number;
  readonly completedAt?: number;
  readonly text: string;
  readonly parts?: readonly AssistantPart[];
  readonly agent?: string;
  readonly model?: ModelRef;
  readonly attachments?: readonly { readonly name: string; readonly uri?: string; readonly kind?: string }[];
  readonly shellCommand?: string;
  readonly shellStatus?: "running" | "exited" | "timeout" | "killed";
  readonly shellExit?: number | string;
  readonly compactionStatus?: "running" | "completed" | "failed";
  readonly description?: string;
  readonly streaming?: boolean;
  readonly errorText?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface FocusStepItem {
  readonly title: string;
  readonly status: "pending" | "in_progress" | "done" | "skipped" | "failed";
}

export interface WorkflowGateBanner {
  readonly active: boolean;
  readonly pipeline?: string;
  readonly stage?: string;
  readonly summary?: string;
  readonly awaitingApproval: boolean;
  readonly paused?: boolean;
}

export interface PendingPermission {
  readonly id: string;
  readonly sessionID: string;
  readonly action: string;
  readonly resources: readonly string[];
  readonly message?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface PendingFormField {
  readonly name: string;
  readonly label: string;
  readonly kind: "text" | "textarea" | "select" | "multiselect" | "boolean";
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
}

export interface PendingForm {
  readonly id: string;
  readonly sessionID: string;
  readonly title: string;
  readonly fields: readonly PendingFormField[];
}

export interface WorkbenchAgent {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly mode: "primary" | "subagent" | "all";
  readonly hidden?: boolean;
  readonly readOnly?: boolean;
  readonly color?: string;
}

export interface WorkbenchModel {
  readonly id: string;
  readonly modelID: string;
  readonly providerID: string;
  readonly providerName?: string;
  readonly name: string;
  readonly contextLimit?: number;
  readonly outputLimit?: number;
}

export interface WorkbenchCommand {
  readonly name: string;
  readonly description: string;
  readonly category: "workflow" | "sdlc" | "session" | "tools" | "mcp";
  readonly source: "server" | "local";
  readonly argsHint?: string;
  readonly instant?: boolean;
}

export interface WorkbenchSkill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly autoinvoke: boolean;
  readonly path: string;
}

export interface WorkbenchMcpServer {
  readonly name: string;
  readonly title?: string;
  readonly status: "connected" | "pending" | "disabled" | "failed" | "needs_auth";
  readonly error?: string;
}

export interface WorkbenchArtifact {
  readonly id: string;
  readonly title: string;
  readonly provider: string;
  readonly entry: string;
  readonly url: string;
  readonly sessionID?: string;
  readonly createdAt?: number;
}

export interface WorkbenchAutomation {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly triggerLabel: string;
  readonly nextDueAt?: number;
  readonly lastRunAt?: number;
  readonly runCount: number;
  readonly readOnly?: boolean;
}

export interface MaintenancePresetInfo {
  readonly id: string;
  readonly cron: string;
  readonly titleEn: string;
  readonly titleVi: string;
  readonly descriptionEn: string;
  readonly descriptionVi: string;
  readonly readOnly: true;
}

export interface WorkbenchJob {
  readonly id: string;
  readonly kind: "subagent" | "shell" | "image" | "video" | "codemode" | "unknown";
  readonly status: string;
  readonly title: string;
  readonly sessionID: string;
  readonly childSessionID?: string;
  readonly agent?: string;
  readonly command?: string;
  readonly startedAt?: number;
}

export interface WorkbenchFileDiff {
  readonly file: string;
  readonly status: "added" | "deleted" | "modified";
  readonly additions: number;
  readonly deletions: number;
  readonly patch?: string;
  readonly source: "session" | "vcs";
}

export interface GateFinding {
  readonly file: string;
  readonly line?: number;
  readonly rule: string;
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
}

export interface GateRunResult {
  readonly ok: boolean;
  readonly ranAt: number;
  readonly durationMs?: number;
  readonly summary: string;
  readonly findings: readonly GateFinding[];
}

export interface SessionStatsSummary {
  readonly sessions: number;
  readonly subagents: number;
  readonly prompts: number;
  readonly steps: number;
  readonly activeDays: number;
  readonly tokens?: TokenUsageSummary;
}

export interface MentionSearchItem {
  readonly kind: ContextAttachment["kind"];
  readonly label: string;
  readonly detail?: string;
  readonly uri?: string;
  readonly text?: string;
}

export type GatewayAuthReason = "not_signed_in" | "expired" | "revoked" | "unreachable";

export interface GatewayUserInfo {
  readonly id?: string;
  readonly email: string;
  readonly name?: string;
  readonly team?: string;
  readonly role?: string;
}

export interface GatewayStatus {
  readonly configured: boolean;
  readonly authenticated: boolean;
  readonly requireAuth: boolean;
  readonly lockProviders: boolean;
  readonly allowDeviceFlow: boolean;
  readonly managed: boolean;
  readonly apiBaseUrl?: string;
  readonly brokerBaseUrl?: string;
  readonly user?: GatewayUserInfo;
  readonly models: readonly string[];
  readonly expiresAt?: number;
  readonly reason?: GatewayAuthReason;
  readonly credentialID?: string;
  readonly maxBudgetUsd?: number | null;
  readonly spendUsd?: number | null;
}

export type GatewayAuthFlowStatus = "idle" | "pending-browser" | "pending-device" | "error";

export interface GatewayAuthFlowState {
  readonly status: GatewayAuthFlowStatus;
  readonly url?: string;
  readonly instructions?: string;
  readonly userCode?: string;
  readonly attemptID?: string;
  readonly paste?: boolean;
  readonly expiresAt?: number;
  readonly error?: string;
  readonly busy?: boolean;
}

export interface WorkbenchServerState {
  readonly status: ServerStatus;
  readonly url?: string;
  readonly origin?: string;
  readonly managed: boolean;
  readonly errorCode?: ServerErrorCode;
  readonly message?: string;
  readonly version?: string;
}

export interface WorkbenchSnapshot {
  readonly locale: ResolvedLocale;
  readonly surface: "sidebar" | "panel";
  readonly viewMode: SidebarViewMode;
  readonly workspaceName: string;
  readonly workspaceRoot?: string;
  readonly server: WorkbenchServerState;
  readonly sseState: SseConnectionState;
  readonly activeSessionId?: string;
  readonly sessions: readonly WorkbenchSession[];
  readonly messages: readonly WorkbenchMessage[];
  readonly running: boolean;
  readonly focusText?: string;
  readonly steps: readonly FocusStepItem[];
  readonly workflowGate?: WorkflowGateBanner;
  readonly activeAgent: string;
  readonly activeModel?: ModelRef;
  readonly approvalMode: ApprovalMode;
  readonly workflowProfile: "full" | "compact" | "off";
  readonly agents: readonly WorkbenchAgent[];
  readonly models: readonly WorkbenchModel[];
  readonly commands: readonly WorkbenchCommand[];
  readonly skills: readonly WorkbenchSkill[];
  readonly mcpServers: readonly WorkbenchMcpServer[];
  readonly artifacts: readonly WorkbenchArtifact[];
  readonly automations: readonly WorkbenchAutomation[];
  readonly maintenancePresets: readonly MaintenancePresetInfo[];
  readonly jobs: readonly WorkbenchJob[];
  readonly sessionDiffs: readonly WorkbenchFileDiff[];
  readonly vcsDiffs: readonly WorkbenchFileDiff[];
  readonly vcsBranch?: string;
  readonly permissions: readonly PendingPermission[];
  readonly forms: readonly PendingForm[];
  readonly lastGate?: GateRunResult;
  readonly gateRunning: boolean;
  readonly stats?: SessionStatsSummary;
  readonly activeDiagnosticsCount: number;
  readonly openEditorsCount: number;
  readonly gateway: GatewayStatus | null;
  readonly gatewayAuthFlow: GatewayAuthFlowState;
}

export type HostToWorkbenchMessage =
  | { readonly type: "snapshot"; readonly snapshot: WorkbenchSnapshot }
  | {
      readonly type: "serverStatus";
      readonly status: ServerStatus;
      readonly url?: string;
      readonly origin?: string;
      readonly managed: boolean;
      readonly errorCode?: ServerErrorCode;
      readonly message?: string;
    }
  | {
      readonly type: "streamDelta";
      readonly sessionID: string;
      readonly messageID: string;
      readonly kind: "text" | "reasoning";
      readonly ordinal: number;
      readonly delta: string;
    }
  | {
      readonly type: "insertContext";
      readonly contextType: "selection" | "diagnostics";
      readonly text: string;
      readonly source?: string;
      readonly attachment?: ContextAttachment;
    }
  | { readonly type: "prefillComposer"; readonly text: string; readonly submit?: boolean; readonly focus?: boolean }
  | { readonly type: "mentionResults"; readonly requestId: string; readonly items: readonly MentionSearchItem[] }
  | { readonly type: "openInspector"; readonly tab: InspectorTab }
  | { readonly type: "localeChanged"; readonly locale: ResolvedLocale }
  | { readonly type: "notification"; readonly level: "info" | "warning" | "error"; readonly message: string }
  | {
      readonly type: "promptFailed";
      readonly text: string;
      readonly attachments?: readonly ContextAttachment[];
      readonly error: string;
    };

export type WorkbenchToHostMessage =
  | { readonly type: "webviewReady" }
  | { readonly type: "refreshAll" }
  | { readonly type: "refreshInspector"; readonly tab: InspectorTab }
  | { readonly type: "inspectorState"; readonly open: boolean; readonly tab: InspectorTab }
  | { readonly type: "setViewMode"; readonly mode: SidebarViewMode }
  | { readonly type: "openEditorPanel" }
  | { readonly type: "openTerminal" }
  | { readonly type: "restartServer" }
  | { readonly type: "openSettings"; readonly query?: string }
  | { readonly type: "openFile"; readonly path: string; readonly line?: number; readonly column?: number }
  | { readonly type: "openDiff"; readonly title?: string; readonly filePath?: string; readonly before: string; readonly after: string }
  | { readonly type: "openPatchDiff"; readonly file: string; readonly source: "session" | "vcs"; readonly patch?: string }
  | { readonly type: "openArtifact"; readonly id: string; readonly title: string; readonly url?: string; readonly entry?: string }
  | { readonly type: "copyText"; readonly text: string }
  | { readonly type: "insertAtCursor"; readonly text: string }
  | { readonly type: "requestSelection" }
  | { readonly type: "requestDiagnostics"; readonly scope?: "auto" | "active" | "workspace" }
  | { readonly type: "requestGitDiffAttachment" }
  | { readonly type: "pickFilesToAttach" }
  | { readonly type: "searchMentions"; readonly requestId: string; readonly query: string }
  | { readonly type: "createSession"; readonly title?: string }
  | { readonly type: "selectSession"; readonly sessionID: string }
  | { readonly type: "renameSession"; readonly sessionID: string; readonly title?: string }
  | { readonly type: "deleteSession"; readonly sessionID: string }
  | { readonly type: "forkSession"; readonly sessionID: string; readonly beforeMessageID?: string }
  | { readonly type: "compactSession"; readonly sessionID?: string }
  | { readonly type: "revertSession"; readonly sessionID: string; readonly messageID: string; readonly files?: boolean }
  | { readonly type: "commitRevert"; readonly sessionID: string }
  | { readonly type: "clearRevert"; readonly sessionID: string }
  | { readonly type: "exportSession"; readonly sessionID?: string; readonly format?: "markdown" | "json" }
  | { readonly type: "interruptSession"; readonly sessionID?: string }
  | {
      readonly type: "sendPrompt";
      readonly text: string;
      readonly attachments?: readonly ContextAttachment[];
      readonly agent?: string;
      readonly model?: ModelRef;
    }
  | { readonly type: "runCommand"; readonly name: string; readonly args?: string; readonly attachments?: readonly ContextAttachment[] }
  | { readonly type: "runShell"; readonly command: string }
  | { readonly type: "selectAgent"; readonly agent: string }
  | { readonly type: "selectModel"; readonly model: ModelRef }
  | { readonly type: "selectApprovalMode"; readonly mode: ApprovalMode }
  | { readonly type: "replyPermission"; readonly sessionID: string; readonly requestID: string; readonly decision: "once" | "always" | "reject"; readonly message?: string }
  | { readonly type: "replyForm"; readonly sessionID: string; readonly formID: string; readonly answer: Record<string, unknown> }
  | { readonly type: "toggleMcp"; readonly server: string; readonly action: "connect" | "disconnect" }
  | { readonly type: "cancelJob"; readonly jobID: string }
  | { readonly type: "automationAction"; readonly automationID: string; readonly action: "pause" | "resume" | "run" | "delete" }
  | { readonly type: "installPreset"; readonly presetID: string }
  | { readonly type: "runGate" }
  | { readonly type: "openSkillFile"; readonly path: string }
  | { readonly type: "gatewaySignInBrowser" }
  | { readonly type: "gatewaySignInDevice" }
  | { readonly type: "gatewaySubmitRedirect"; readonly redirectUrl: string }
  | { readonly type: "gatewayCancelSignIn" }
  | { readonly type: "gatewaySignOut" }
  | { readonly type: "gatewayRefreshStatus"; readonly verify?: boolean }
  | { readonly type: "gatewayOpenAuthUrl" };
