import type { ResolvedLocale } from "../config.js";

export interface WorkbenchStrings {
  readonly brand: string;
  readonly newChat: string;
  readonly inspector: string;
  readonly moreActions: string;
  readonly sessionsTitle: string;
  readonly searchSessions: string;
  readonly noSessions: string;
  readonly renameSession: string;
  readonly deleteSession: string;
  readonly switchToWebUi: string;
  readonly switchToNative: string;
  readonly openEditorPanel: string;
  readonly openTerminal: string;
  readonly refreshAll: string;
  readonly restartServer: string;
  readonly openSettings: string;
  readonly exportMarkdown: string;
  readonly exportJson: string;
  readonly focusLabel: string;
  readonly stepsCompleted: string;
  readonly welcomeTagline: string;
  readonly starterFeatureTitle: string;
  readonly starterFeatureDesc: string;
  readonly starterBugfixTitle: string;
  readonly starterBugfixDesc: string;
  readonly starterReviewTitle: string;
  readonly starterReviewDesc: string;
  readonly starterGateTitle: string;
  readonly starterGateDesc: string;
  readonly noModelsTitle: string;
  readonly noModelsBody: string;
  readonly composerPlaceholder: string;
  readonly attachMenu: string;
  readonly attachFiles: string;
  readonly attachSelection: string;
  readonly attachDiagnostics: string;
  readonly attachGitDiff: string;
  readonly dropFilesHint: string;
  readonly agentLabel: string;
  readonly modelLabel: string;
  readonly searchModels: string;
  readonly noMatchingModels: string;
  readonly approvalModeLabel: string;
  readonly approvalSemiAuto: string;
  readonly approvalStep: string;
  readonly approvalAuto: string;
  readonly contextUsageLabel: string;
  readonly compactSession: string;
  readonly sendPrompt: string;
  readonly stopGeneration: string;
  readonly slashCommandsLabel: string;
  readonly mentionsLabel: string;
  readonly noMatches: string;
  readonly reasoningLabel: string;
  readonly toolRunning: string;
  readonly toolCompleted: string;
  readonly toolError: string;
  readonly toolInput: string;
  readonly toolOutput: string;
  readonly shellExit: string;
  readonly compactionRunning: string;
  readonly compactionDone: string;
  readonly compactionFailed: string;
  readonly copy: string;
  readonly copied: string;
  readonly insert: string;
  readonly diff: string;
  readonly fork: string;
  readonly revert: string;
  readonly permissionTitle: string;
  readonly permissionAction: string;
  readonly permissionNotePlaceholder: string;
  readonly allowOnce: string;
  readonly allowAlways: string;
  readonly reject: string;
  readonly formSubmit: string;
  readonly workflowGateTitle: string;
  readonly approveAndContinue: string;
  readonly pause: string;
  readonly resume: string;
  readonly abort: string;
  readonly tabChanges: string;
  readonly tabTasks: string;
  readonly tabArtifacts: string;
  readonly tabSkills: string;
  readonly tabMcp: string;
  readonly tabSchedule: string;
  readonly changesSessionHeading: string;
  readonly changesVcsHeading: string;
  readonly noChanges: string;
  readonly commitRevert: string;
  readonly clearRevert: string;
  readonly tasksSubagentsHeading: string;
  readonly tasksJobsHeading: string;
  readonly noTasks: string;
  readonly cancelJob: string;
  readonly artifactsHeading: string;
  readonly noArtifacts: string;
  readonly skillsSearchPlaceholder: string;
  readonly skillsProfileLabel: string;
  readonly skillsAutoBadge: string;
  readonly skillsManualBadge: string;
  readonly skillsInsertCmd: string;
  readonly skillsOpenFile: string;
  readonly agentsRosterTitle: string;
  readonly noSkills: string;
  readonly mcpHeading: string;
  readonly noMcp: string;
  readonly mcpConnect: string;
  readonly mcpDisconnect: string;
  readonly scheduleAutomationsHeading: string;
  readonly noAutomations: string;
  readonly runNow: string;
  readonly deleteLabel: string;
  readonly maintenancePresetsHeading: string;
  readonly installPreset: string;
  readonly readOnlyBadge: string;
  readonly qualityGateHeading: string;
  readonly runSecretScan: string;
  readonly scanning: string;
  readonly noFindings: string;
  readonly sessionStatsHeading: string;
  readonly statsSessions: string;
  readonly statsPrompts: string;
  readonly statsSteps: string;
  readonly statsTokens: string;
  readonly serverStarting: string;
  readonly serverStartingHint: string;
  readonly serverMissingBinary: string;
  readonly serverMissingBinaryHint: string;
  readonly serverInvalidUrl: string;
  readonly serverInvalidUrlHint: string;
  readonly serverError: string;
  readonly serverStopped: string;
  readonly sseReconnecting: string;
  readonly invalidImageType: string;
  readonly imageTooLarge: string;
  readonly codeLabel: string;
  readonly close: string;
  readonly gatewaySignInTitle: string;
  readonly gatewayEndpointLabel: string;
  readonly gatewayReasonNotSignedIn: string;
  readonly gatewayReasonExpired: string;
  readonly gatewayReasonRevoked: string;
  readonly gatewayReasonUnreachable: string;
  readonly gatewaySignInBrowser: string;
  readonly gatewaySignInDevice: string;
  readonly gatewayWaitingBrowser: string;
  readonly gatewayWaitingDevice: string;
  readonly gatewayReopenLink: string;
  readonly gatewayOpenVerification: string;
  readonly gatewayPasteSummary: string;
  readonly gatewayPasteLabel: string;
  readonly gatewayPastePlaceholder: string;
  readonly gatewaySubmitCallback: string;
  readonly gatewayDeviceCodeLabel: string;
  readonly gatewayCopyCode: string;
  readonly gatewayCancel: string;
  readonly gatewayRefreshStatus: string;
  readonly gatewaySignOut: string;
  readonly gatewaySignInMenu: string;
  readonly gatewayAccountSignedIn: string;
  readonly gatewayTooltipTeam: string;
  readonly gatewayTooltipRole: string;
  readonly gatewayTooltipExpires: string;
}

const EN: WorkbenchStrings = {
  brand: "CodeVista",
  newChat: "New chat",
  inspector: "Inspector",
  moreActions: "More actions",
  sessionsTitle: "Sessions",
  searchSessions: "Filter sessions...",
  noSessions: "No sessions yet",
  renameSession: "Rename",
  deleteSession: "Delete",
  switchToWebUi: "Classic Web UI",
  switchToNative: "Native Workbench",
  openEditorPanel: "Open in Editor Tab",
  openTerminal: "Open Terminal",
  refreshAll: "Refresh",
  restartServer: "Restart Server",
  openSettings: "Settings",
  exportMarkdown: "Export Markdown",
  exportJson: "Export JSON",
  focusLabel: "Focus",
  stepsCompleted: "{{done}}/{{total}}",
  welcomeTagline: "Local-only engineering workbench for specs, implementation, verification, and review.",
  starterFeatureTitle: "Feature Workflow",
  starterFeatureDesc: "Spec, plan, approve, build, and verify",
  starterBugfixTitle: "Prove-It Bugfix",
  starterBugfixDesc: "Reproduce with failing test, then fix",
  starterReviewTitle: "5-Axis Review",
  starterReviewDesc: "Correctness, readability, architecture, security, perf",
  starterGateTitle: "Quality Gate",
  starterGateDesc: "Run offline secret scan and health check",
  noModelsTitle: "No local models configured",
  noModelsBody: "Add Ollama, vLLM, LM Studio, or an OpenAI/Anthropic-compatible endpoint in codevista.json.",
  composerPlaceholder: "Ask CodeVista... (/ for commands, @ for context, ! for shell)",
  attachMenu: "Attach context",
  attachFiles: "Attach files...",
  attachSelection: "Active selection",
  attachDiagnostics: "Workspace diagnostics",
  attachGitDiff: "Git diff",
  dropFilesHint: "Drop files or images to attach",
  agentLabel: "Agent",
  modelLabel: "Model",
  searchModels: "Search models...",
  noMatchingModels: "No matching models",
  approvalModeLabel: "Policy",
  approvalSemiAuto: "Semi-Auto",
  approvalStep: "Step",
  approvalAuto: "Auto",
  contextUsageLabel: "Context usage",
  compactSession: "Compact conversation",
  sendPrompt: "Send",
  stopGeneration: "Stop",
  slashCommandsLabel: "Commands",
  mentionsLabel: "Context mentions",
  noMatches: "No matches",
  reasoningLabel: "Thinking",
  toolRunning: "Running",
  toolCompleted: "Done",
  toolError: "Error",
  toolInput: "Input",
  toolOutput: "Output",
  shellExit: "exit {{code}}",
  compactionRunning: "Compacting conversation...",
  compactionDone: "Conversation compacted",
  compactionFailed: "Compaction failed",
  copy: "Copy",
  copied: "Copied",
  insert: "Insert",
  diff: "Diff",
  fork: "Fork",
  revert: "Revert",
  permissionTitle: "Permission required",
  permissionAction: "Action",
  permissionNotePlaceholder: "Optional guidance note...",
  allowOnce: "Allow once",
  allowAlways: "Always",
  reject: "Reject",
  formSubmit: "Submit",
  workflowGateTitle: "Workflow Checkpoint",
  approveAndContinue: "Approve & Continue",
  pause: "Pause",
  resume: "Resume",
  abort: "Abort",
  tabChanges: "Changes",
  tabTasks: "Tasks",
  tabArtifacts: "Artifacts",
  tabSkills: "Skills",
  tabMcp: "MCP",
  tabSchedule: "Schedule",
  changesSessionHeading: "Session Changes",
  changesVcsHeading: "Working Tree",
  noChanges: "No modified files",
  commitRevert: "Commit Revert",
  clearRevert: "Clear Revert",
  tasksSubagentsHeading: "Subagent Sessions",
  tasksJobsHeading: "Background Jobs",
  noTasks: "No active tasks or jobs",
  cancelJob: "Cancel",
  artifactsHeading: "Artifacts",
  noArtifacts: "No artifacts generated yet",
  skillsSearchPlaceholder: "Filter skills...",
  skillsProfileLabel: "Profile",
  skillsAutoBadge: "auto",
  skillsManualBadge: "manual",
  skillsInsertCmd: "Use",
  skillsOpenFile: "Open",
  agentsRosterTitle: "Agents Roster",
  noSkills: "No matching skills",
  mcpHeading: "MCP Servers",
  noMcp: "No MCP servers configured",
  mcpConnect: "Connect",
  mcpDisconnect: "Disconnect",
  scheduleAutomationsHeading: "Automations",
  noAutomations: "No automations scheduled",
  runNow: "Run",
  deleteLabel: "Delete",
  maintenancePresetsHeading: "Maintenance Presets",
  installPreset: "Install",
  readOnlyBadge: "read-only",
  qualityGateHeading: "Offline Quality Gate",
  runSecretScan: "Run Secret Scan",
  scanning: "Scanning...",
  noFindings: "No findings reported",
  sessionStatsHeading: "Session Stats",
  statsSessions: "Sessions",
  statsPrompts: "Prompts",
  statsSteps: "Steps",
  statsTokens: "Tokens",
  serverStarting: "Starting local CodeVista server...",
  serverStartingHint: "Binding strictly to loopback (127.0.0.1).",
  serverMissingBinary: "CodeVista CLI not found",
  serverMissingBinaryHint: "Install codevista CLI in PATH or configure codevista.binaryPath in Settings.",
  serverInvalidUrl: "Server URL blocked by local-only policy",
  serverInvalidUrlHint: "Add internal hosts to codevista.allowedHosts in Settings.",
  serverError: "Unable to connect to local CodeVista server",
  serverStopped: "CodeVista server is stopped",
  sseReconnecting: "Reconnecting to event stream...",
  invalidImageType: "SVG images are blocked for security.",
  imageTooLarge: "Image exceeds the 20 MB attachment limit.",
  codeLabel: "code",
  close: "Close",
  gatewaySignInTitle: "Sign in to CodeVista",
  gatewayEndpointLabel: "Gateway",
  gatewayReasonNotSignedIn: "Sign in with your organization account to use CodeVista.",
  gatewayReasonExpired: "Your CodeVista Gateway session has expired. Please sign in again.",
  gatewayReasonRevoked: "Your CodeVista Gateway session was revoked or signed out.",
  gatewayReasonUnreachable: "CodeVista Gateway is currently unreachable. Check your connection and try again.",
  gatewaySignInBrowser: "Sign In via Browser",
  gatewaySignInDevice: "Sign In with Device Code",
  gatewayWaitingBrowser: "Waiting for browser sign-in...",
  gatewayWaitingDevice: "Waiting for device authorization...",
  gatewayReopenLink: "Re-open Link",
  gatewayOpenVerification: "Open Verification Page",
  gatewayPasteSummary: "Browser can't reach localhost? Paste callback URL",
  gatewayPasteLabel: "Callback URL",
  gatewayPastePlaceholder: "Paste the full redirect URL from your browser...",
  gatewaySubmitCallback: "Submit Callback URL",
  gatewayDeviceCodeLabel: "Verification Code",
  gatewayCopyCode: "Copy Code",
  gatewayCancel: "Cancel",
  gatewayRefreshStatus: "Refresh Status",
  gatewaySignOut: "Sign Out",
  gatewaySignInMenu: "Sign In",
  gatewayAccountSignedIn: "Signed in",
  gatewayTooltipTeam: "Team",
  gatewayTooltipRole: "Role",
  gatewayTooltipExpires: "Expires",
};

const VI: WorkbenchStrings = {
  brand: "CodeVista",
  newChat: "Phiên mới",
  inspector: "Thanh kiểm tra",
  moreActions: "Tác vụ khác",
  sessionsTitle: "Danh sách phiên",
  searchSessions: "Lọc phiên...",
  noSessions: "Chưa có phiên nào",
  renameSession: "Đổi tên",
  deleteSession: "Xóa",
  switchToWebUi: "Giao diện Web cổ điển",
  switchToNative: "Workbench gốc",
  openEditorPanel: "Mở dạng tab trình soạn thảo",
  openTerminal: "Mở Terminal",
  refreshAll: "Làm mới",
  restartServer: "Khởi động lại máy chủ",
  openSettings: "Cài đặt",
  exportMarkdown: "Xuất Markdown",
  exportJson: "Xuất JSON",
  focusLabel: "Trọng tâm",
  stepsCompleted: "{{done}}/{{total}}",
  welcomeTagline: "Bàn làm việc cục bộ cho đặc tả, triển khai, kiểm chứng và đánh giá mã nguồn.",
  starterFeatureTitle: "Quy trình tính năng",
  starterFeatureDesc: "Đặc tả, lập kế hoạch, duyệt, xây dựng và kiểm chứng",
  starterBugfixTitle: "Sửa lỗi Prove-It",
  starterBugfixDesc: "Tái hiện bằng test lỗi rồi mới sửa",
  starterReviewTitle: "Đánh giá 5 trục",
  starterReviewDesc: "Đúng đắn, dễ đọc, kiến trúc, bảo mật, hiệu năng",
  starterGateTitle: "Cổng chất lượng",
  starterGateDesc: "Quét bí mật ngoại tuyến và kiểm tra nhanh",
  noModelsTitle: "Chưa cấu hình mô hình cục bộ",
  noModelsBody: "Thêm Ollama, vLLM, LM Studio hoặc điểm cuối tương thích OpenAI/Anthropic trong codevista.json.",
  composerPlaceholder: "Hỏi CodeVista... (/ cho lệnh, @ cho ngữ cảnh, ! cho shell)",
  attachMenu: "Đính kèm ngữ cảnh",
  attachFiles: "Chọn tệp...",
  attachSelection: "Vùng chọn hiện tại",
  attachDiagnostics: "Chẩn đoán workspace",
  attachGitDiff: "Git diff",
  dropFilesHint: "Thả tệp hoặc ảnh để đính kèm",
  agentLabel: "Agent",
  modelLabel: "Mô hình",
  searchModels: "Tìm mô hình...",
  noMatchingModels: "Không có mô hình phù hợp",
  approvalModeLabel: "Chế độ",
  approvalSemiAuto: "Bán tự động",
  approvalStep: "Từng bước",
  approvalAuto: "Tự động",
  contextUsageLabel: "Mức dùng ngữ cảnh",
  compactSession: "Nén hội thoại",
  sendPrompt: "Gửi",
  stopGeneration: "Dừng",
  slashCommandsLabel: "Lệnh gạch chéo",
  mentionsLabel: "Nhắc ngữ cảnh",
  noMatches: "Không có kết quả",
  reasoningLabel: "Suy nghĩ",
  toolRunning: "Đang chạy",
  toolCompleted: "Xong",
  toolError: "Lỗi",
  toolInput: "Đầu vào",
  toolOutput: "Đầu ra",
  shellExit: "mã {{code}}",
  compactionRunning: "Đang nén hội thoại...",
  compactionDone: "Đã nén hội thoại",
  compactionFailed: "Nén hội thoại thất bại",
  copy: "Sao chép",
  copied: "Đã chép",
  insert: "Chèn",
  diff: "So sánh",
  fork: "Nhân nhánh",
  revert: "Hoàn tác",
  permissionTitle: "Yêu cầu cấp quyền",
  permissionAction: "Hành động",
  permissionNotePlaceholder: "Ghi chú hướng dẫn (tùy chọn)...",
  allowOnce: "Cho phép 1 lần",
  allowAlways: "Luôn cho phép",
  reject: "Từ chối",
  formSubmit: "Gửi",
  workflowGateTitle: "Điểm kiểm tra quy trình",
  approveAndContinue: "Duyệt & Tiếp tục",
  pause: "Tạm dừng",
  resume: "Tiếp tục",
  abort: "Hủy bỏ",
  tabChanges: "Thay đổi",
  tabTasks: "Tác vụ",
  tabArtifacts: "Tạo phẩm",
  tabSkills: "Kỹ năng",
  tabMcp: "MCP",
  tabSchedule: "Lịch trình",
  changesSessionHeading: "Thay đổi trong phiên",
  changesVcsHeading: "Thư mục làm việc",
  noChanges: "Không có tệp thay đổi",
  commitRevert: "Xác nhận hoàn tác",
  clearRevert: "Hủy hoàn tác",
  tasksSubagentsHeading: "Phiên subagent",
  tasksJobsHeading: "Tác vụ nền",
  noTasks: "Không có tác vụ đang chạy",
  cancelJob: "Hủy",
  artifactsHeading: "Tạo phẩm",
  noArtifacts: "Chưa có tạo phẩm nào",
  skillsSearchPlaceholder: "Lọc kỹ năng...",
  skillsProfileLabel: "Hồ sơ",
  skillsAutoBadge: "tự động",
  skillsManualBadge: "thủ công",
  skillsInsertCmd: "Dùng",
  skillsOpenFile: "Mở",
  agentsRosterTitle: "Danh sách Agent",
  noSkills: "Không tìm thấy kỹ năng",
  mcpHeading: "Máy chủ MCP",
  noMcp: "Chưa cấu hình máy chủ MCP",
  mcpConnect: "Kết nối",
  mcpDisconnect: "Ngắt kết nối",
  scheduleAutomationsHeading: "Tự động hóa",
  noAutomations: "Chưa có lịch trình nào",
  runNow: "Chạy",
  deleteLabel: "Xóa",
  maintenancePresetsHeading: "Mẫu bảo trì",
  installPreset: "Cài đặt",
  readOnlyBadge: "chỉ đọc",
  qualityGateHeading: "Cổng chất lượng ngoại tuyến",
  runSecretScan: "Chạy quét bí mật",
  scanning: "Đang quét...",
  noFindings: "Không phát hiện vấn đề",
  sessionStatsHeading: "Thống kê phiên",
  statsSessions: "Số phiên",
  statsPrompts: "Số lượt hỏi",
  statsSteps: "Số bước",
  statsTokens: "Token",
  serverStarting: "Đang khởi động máy chủ CodeVista cục bộ...",
  serverStartingHint: "Chỉ lắng nghe trên loopback (127.0.0.1).",
  serverMissingBinary: "Không tìm thấy CodeVista CLI",
  serverMissingBinaryHint: "Cài đặt codevista CLI vào PATH hoặc đặt codevista.binaryPath trong Cài đặt.",
  serverInvalidUrl: "URL máy chủ bị chặn bởi chính sách cục bộ",
  serverInvalidUrlHint: "Thêm host nội bộ vào codevista.allowedHosts trong Cài đặt.",
  serverError: "Không thể kết nối máy chủ CodeVista cục bộ",
  serverStopped: "Máy chủ CodeVista đã dừng",
  sseReconnecting: "Đang kết nối lại luồng sự kiện...",
  invalidImageType: "Ảnh SVG bị chặn vì lý do bảo mật.",
  imageTooLarge: "Ảnh vượt quá giới hạn 20 MB.",
  codeLabel: "mã",
  close: "Đóng",
  gatewaySignInTitle: "Đăng nhập CodeVista",
  gatewayEndpointLabel: "Cổng kết nối",
  gatewayReasonNotSignedIn: "Đăng nhập bằng tài khoản tổ chức để sử dụng CodeVista.",
  gatewayReasonExpired: "Phiên CodeVista Gateway của bạn đã hết hạn. Vui lòng đăng nhập lại.",
  gatewayReasonRevoked: "Phiên CodeVista Gateway của bạn đã bị thu hồi hoặc đã đăng xuất.",
  gatewayReasonUnreachable: "Hiện không thể kết nối tới CodeVista Gateway. Vui lòng kiểm tra kết nối và thử lại.",
  gatewaySignInBrowser: "Đăng nhập qua trình duyệt",
  gatewaySignInDevice: "Đăng nhập bằng mã thiết bị",
  gatewayWaitingBrowser: "Đang chờ đăng nhập trên trình duyệt...",
  gatewayWaitingDevice: "Đang chờ xác minh thiết bị...",
  gatewayReopenLink: "Mở lại liên kết",
  gatewayOpenVerification: "Mở trang xác minh",
  gatewayPasteSummary: "Trình duyệt không mở được localhost? Dán URL chuyển hướng",
  gatewayPasteLabel: "URL phản hồi",
  gatewayPastePlaceholder: "Dán toàn bộ URL chuyển hướng từ trình duyệt...",
  gatewaySubmitCallback: "Gửi URL xác thực",
  gatewayDeviceCodeLabel: "Mã xác minh",
  gatewayCopyCode: "Sao chép mã",
  gatewayCancel: "Hủy",
  gatewayRefreshStatus: "Làm mới trạng thái",
  gatewaySignOut: "Đăng xuất",
  gatewaySignInMenu: "Đăng nhập",
  gatewayAccountSignedIn: "Đã đăng nhập",
  gatewayTooltipTeam: "Nhóm",
  gatewayTooltipRole: "Vai trò",
  gatewayTooltipExpires: "Hết hạn",
};

export const WORKBENCH_STRINGS: Readonly<Record<ResolvedLocale, WorkbenchStrings>> = {
  en: EN,
  vi: VI,
};

export function getStrings(locale: ResolvedLocale): WorkbenchStrings {
  return WORKBENCH_STRINGS[locale];
}

export function formatStr(template: string, params: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });
}
