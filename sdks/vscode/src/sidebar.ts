import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { ExtensionToWebviewMessage } from "./bridge.js";
import { getConfig, ResolvedLocale, resolveLocale } from "./config.js";
import { LocalServerManager, ServerStatusEvent, validateServerUrl } from "./server.js";

export interface SidebarProviderOptions {
  serverManager: LocalServerManager;
  onWebviewMessage: (message: unknown) => Promise<void>;
}

interface SidebarStrings {
  title: string;
  selection: string;
  selectionTooltip: string;
  diagnostics: string;
  diagnosticsTooltip: string;
  terminal: string;
  terminalTooltip: string;
  restart: string;
  restartTooltip: string;
  settings: string;
  settingsTooltip: string;
  statusStarting: string;
  statusReady: string;
  statusStopped: string;
  statusError: string;
  startingTitle: string;
  startingHint: string;
  missingBinaryTitle: string;
  missingBinaryBody: string;
  invalidUrlTitle: string;
  invalidUrlBody: string;
  errorTitle: string;
  stoppedTitle: string;
  stoppedBody: string;
  openSettings: string;
  retry: string;
  startServer: string;
  reconnectBanner: string;
  contextSelectionLabel: string;
  contextDiagnosticsLabel: string;
  copy: string;
  dismiss: string;
}

const STRINGS_EN: SidebarStrings = {
  title: "CodeVista",
  selection: "Selection",
  selectionTooltip: "Send active file or selection reference",
  diagnostics: "Diagnostics",
  diagnosticsTooltip: "Send errors and warnings from active file or workspace",
  terminal: "Terminal",
  terminalTooltip: "Open CodeVista Terminal",
  restart: "Restart",
  restartTooltip: "Restart local CodeVista server",
  settings: "Settings",
  settingsTooltip: "Open CodeVista settings",
  statusStarting: "Starting",
  statusReady: "Connected",
  statusStopped: "Stopped",
  statusError: "Disconnected",
  startingTitle: "Starting local CodeVista server...",
  startingHint: "Binding strictly to 127.0.0.1 for local-only access.",
  missingBinaryTitle: "CodeVista CLI not found",
  missingBinaryBody: "Install the codevista CLI on your PATH or configure codevista.binaryPath in settings.",
  invalidUrlTitle: "Server URL blocked by local-only policy",
  invalidUrlBody: "Non-loopback server URLs are blocked unless explicitly added to codevista.allowedHosts.",
  errorTitle: "Unable to connect to CodeVista server",
  stoppedTitle: "CodeVista server is stopped",
  stoppedBody: "Start the local CodeVista server to launch the sidebar chat.",
  openSettings: "Open Settings",
  retry: "Restart Server",
  startServer: "Start Server",
  reconnectBanner: "Disconnected from CodeVista server.",
  contextSelectionLabel: "Selection Context",
  contextDiagnosticsLabel: "Diagnostics Context",
  copy: "Copy",
  dismiss: "Dismiss",
};

const STRINGS_VI: SidebarStrings = {
  title: "CodeVista",
  selection: "Vùng chọn",
  selectionTooltip: "Gửi đường dẫn tệp hoặc đoạn mã đang chọn",
  diagnostics: "Chẩn đoán",
  diagnosticsTooltip: "Gửi danh sách lỗi và cảnh báo từ tệp hoặc workspace",
  terminal: "Terminal",
  terminalTooltip: "Mở Terminal CodeVista",
  restart: "Khởi động lại",
  restartTooltip: "Khởi động lại máy chủ CodeVista cục bộ",
  settings: "Cài đặt",
  settingsTooltip: "Mở cài đặt CodeVista",
  statusStarting: "Đang khởi động",
  statusReady: "Đã kết nối",
  statusStopped: "Đã dừng",
  statusError: "Mất kết nối",
  startingTitle: "Đang khởi động máy chủ CodeVista cục bộ...",
  startingHint: "Chỉ lắng nghe trên 127.0.0.1 để đảm bảo kết nối nội bộ.",
  missingBinaryTitle: "Không tìm thấy tệp thực thi CodeVista CLI",
  missingBinaryBody: "Hãy cài đặt codevista CLI vào PATH hoặc cấu hình codevista.binaryPath trong phần cài đặt.",
  invalidUrlTitle: "URL máy chủ bị chặn theo chính sách nội bộ",
  invalidUrlBody: "Các URL ngoài loopback bị chặn trừ khi được thêm vào codevista.allowedHosts.",
  errorTitle: "Không thể kết nối tới máy chủ CodeVista",
  stoppedTitle: "Máy chủ CodeVista đang dừng",
  stoppedBody: "Khởi động máy chủ CodeVista cục bộ để mở giao diện trò chuyện.",
  openSettings: "Mở Cài đặt",
  retry: "Khởi động lại",
  startServer: "Khởi động máy chủ",
  reconnectBanner: "Đã mất kết nối tới máy chủ CodeVista.",
  contextSelectionLabel: "Ngữ cảnh vùng chọn",
  contextDiagnosticsLabel: "Ngữ cảnh chẩn đoán",
  copy: "Sao chép",
  dismiss: "Đóng",
};

export function buildSidebarCsp(webviewCspSource: string, nonce: string, allowedOrigin?: string): string {
  const frameSources = new Set<string>(["http://127.0.0.1:*", "http://localhost:*"]);
  const connectSources = new Set<string>([
    "http://127.0.0.1:*",
    "ws://127.0.0.1:*",
    "http://localhost:*",
    "ws://localhost:*",
  ]);

  if (allowedOrigin) {
    try {
      const parsed = new URL(allowedOrigin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        frameSources.add(parsed.origin);
        connectSources.add(parsed.origin);
        const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
        connectSources.add(`${wsProtocol}//${parsed.host}`);
      }
    } catch {
      // Ignore malformed origin; keep strict loopback-only CSP.
    }
  }

  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    `img-src ${webviewCspSource} data:`,
    `frame-src ${Array.from(frameSources).join(" ")}`,
    `connect-src ${Array.from(connectSources).join(" ")}`,
  ].join("; ");
}

export class CodeVistaSidebarProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = "codevista.chatView";

  private readonly serverManager: LocalServerManager;
  private readonly onWebviewMessage: (message: unknown) => Promise<void>;
  private readonly disposables: vscode.Disposable[] = [];

  private view: vscode.WebviewView | undefined;
  private renderedOrigin: string | undefined;
  private renderedLocale: ResolvedLocale | undefined;

  constructor(options: SidebarProviderOptions) {
    this.serverManager = options.serverManager;
    this.onWebviewMessage = options.onWebviewMessage;

    const statusSub = this.serverManager.onStatusChange((event) => {
      void this.handleServerStatusChange(event);
    });
    this.disposables.push({ dispose: () => statusSub.dispose() });

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("codevista.locale") || event.affectsConfiguration("codevista.serverUrl") || event.affectsConfiguration("codevista.allowedHosts")) {
          this.refreshHtmlIfNeeded();
        }
      }),
    );
  }

  public isVisible(): boolean {
    return Boolean(this.view && this.view.visible);
  }

  public async reveal(): Promise<void> {
    await vscode.commands.executeCommand("codevista.chatView.focus");
    void this.serverManager.ensureStarted();
  }

  public async postMessage(message: ExtensionToWebviewMessage): Promise<boolean> {
    if (!this.view) {
      return false;
    }
    return this.view.webview.postMessage(message);
  }

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
    };

    const status = this.serverManager.getStatus();
    this.renderWebview(webviewView.webview, status);

    const messageSub = webviewView.webview.onDidReceiveMessage((raw) => {
      void this.onWebviewMessage(raw);
    });

    const visibilitySub = webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        void this.postStatus(this.serverManager.getStatus());
      }
    });

    webviewView.onDidDispose(() => {
      messageSub.dispose();
      visibilitySub.dispose();
      if (this.view === webviewView) {
        this.view = undefined;
        this.renderedOrigin = undefined;
      }
    });

    void this.serverManager.ensureStarted();
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
  }

  private async handleServerStatusChange(event: ServerStatusEvent): Promise<void> {
    if (!this.view) {
      return;
    }

    const nextOrigin = this.resolveAllowedOrigin(event);
    if (nextOrigin !== this.renderedOrigin) {
      this.renderWebview(this.view.webview, event);
      return;
    }

    await this.postStatus(event);
  }

  private refreshHtmlIfNeeded(): void {
    if (!this.view) {
      return;
    }
    const status = this.serverManager.getStatus();
    const nextLocale = resolveLocale(getConfig().locale);
    const nextOrigin = this.resolveAllowedOrigin(status);
    if (nextLocale !== this.renderedLocale || nextOrigin !== this.renderedOrigin) {
      this.renderWebview(this.view.webview, status);
    }
  }

  private async postStatus(event: ServerStatusEvent): Promise<void> {
    await this.postMessage({
      type: "serverStatus",
      status: event.status,
      url: event.url,
      origin: event.origin,
      managed: event.managed,
      errorCode: event.errorCode,
      message: event.message,
    });
  }

  private resolveAllowedOrigin(status: ServerStatusEvent): string | undefined {
    const config = getConfig();
    if (status.origin) {
      const check = validateServerUrl(status.origin, config.allowedHosts);
      if (check.ok) {
        return check.origin;
      }
    }
    if (config.serverUrl) {
      const check = validateServerUrl(config.serverUrl, config.allowedHosts);
      if (check.ok) {
        return check.origin;
      }
    }
    return undefined;
  }

  private renderWebview(webview: vscode.Webview, status: ServerStatusEvent): void {
    const config = getConfig();
    const locale = resolveLocale(config.locale);
    const allowedOrigin = this.resolveAllowedOrigin(status);
    const nonce = randomBytes(16).toString("hex");
    const csp = buildSidebarCsp(webview.cspSource, nonce, allowedOrigin);
    const strings = locale === "vi" ? STRINGS_VI : STRINGS_EN;

    this.renderedLocale = locale;
    this.renderedOrigin = allowedOrigin;

    const initialPayload = serializeForScript({
      locale,
      strings,
      status,
    });

    webview.html = `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttribute(csp)}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(strings.title)}</title>
  <style>
    :root {
      color-scheme: light dark;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      font-family: var(--vscode-font-family, sans-serif);
      font-size: var(--vscode-font-size, 13px);
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
    }
    .shell {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
    }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      padding: 6px 8px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
      background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background));
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.35));
      margin-right: auto;
      white-space: nowrap;
    }
    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--vscode-descriptionForeground);
    }
    .status-dot[data-status="ready"] {
      background: var(--vscode-testing-iconPassed, #3fb950);
    }
    .status-dot[data-status="starting"] {
      background: var(--vscode-editorWarning-foreground, #d29922);
    }
    .status-dot[data-status="error"] {
      background: var(--vscode-errorForeground, #f85149);
    }
    .tool-btn {
      appearance: none;
      border: 1px solid transparent;
      border-radius: 4px;
      padding: 3px 7px;
      font-size: 11px;
      cursor: pointer;
      color: var(--vscode-foreground);
      background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.12));
    }
    .tool-btn:hover {
      background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.22));
      border-color: var(--vscode-focusBorder, transparent);
    }
    .banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 10px;
      font-size: 12px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
    }
    .banner.visible {
      display: flex;
    }
    .banner.reconnect {
      background: var(--vscode-inputValidation-warningBackground, rgba(210, 153, 34, 0.18));
      border-bottom-color: var(--vscode-inputValidation-warningBorder, #d29922);
    }
    .banner.toast {
      background: var(--vscode-inputValidation-infoBackground, rgba(56, 139, 253, 0.16));
      border-bottom-color: var(--vscode-inputValidation-infoBorder, #388bfd);
    }
    .context-tray {
      display: none;
      flex-direction: column;
      gap: 4px;
      padding: 6px 8px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
      background: var(--vscode-editor-background);
    }
    .context-tray.visible {
      display: flex;
    }
    .context-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      color: var(--vscode-descriptionForeground);
    }
    .context-actions {
      display: flex;
      gap: 4px;
    }
    .context-preview {
      margin: 0;
      max-height: 88px;
      overflow: auto;
      padding: 4px 6px;
      border-radius: 4px;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
      white-space: pre-wrap;
      word-break: break-word;
      background: var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.12));
    }
    .content {
      position: relative;
      flex: 1;
      min-height: 0;
      width: 100%;
    }
    .state-panel {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 10px;
      padding: 24px 16px;
      width: 100%;
      height: 100%;
    }
    .state-panel.hidden {
      display: none;
    }
    .state-title {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
    }
    .state-body {
      margin: 0;
      max-width: 340px;
      line-height: 1.45;
      color: var(--vscode-descriptionForeground);
    }
    .state-detail {
      margin: 0;
      max-width: 340px;
      padding: 6px 8px;
      border-radius: 4px;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
      color: var(--vscode-errorForeground);
      background: var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.12));
      word-break: break-word;
    }
    .state-detail.hidden {
      display: none;
    }
    .state-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 4px;
    }
    .primary-btn {
      appearance: none;
      border: none;
      border-radius: 4px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
      color: var(--vscode-button-foreground);
      background: var(--vscode-button-background);
    }
    .primary-btn:hover {
      background: var(--vscode-button-hoverBackground);
    }
    .secondary-btn {
      appearance: none;
      border: 1px solid var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.4));
      border-radius: 4px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
      color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
      background: var(--vscode-button-secondaryBackground, transparent);
    }
    .secondary-btn:hover {
      background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.2));
    }
    .spinner {
      width: 22px;
      height: 22px;
      border: 2px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.3));
      border-top-color: var(--vscode-progressBar-background, #0e70c0);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    .spinner.hidden {
      display: none;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .ui-frame {
      display: none;
      width: 100%;
      height: 100%;
      border: 0;
      background: var(--vscode-editor-background);
    }
    .ui-frame.visible {
      display: block;
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="toolbar">
      <span class="status-pill" id="status-pill">
        <span class="status-dot" id="status-dot" data-status="starting"></span>
        <span id="status-label">${escapeHtml(strings.statusStarting)}</span>
      </span>
      <button class="tool-btn" id="btn-selection" title="${escapeHtmlAttribute(strings.selectionTooltip)}">${escapeHtml(strings.selection)}</button>
      <button class="tool-btn" id="btn-diagnostics" title="${escapeHtmlAttribute(strings.diagnosticsTooltip)}">${escapeHtml(strings.diagnostics)}</button>
      <button class="tool-btn" id="btn-terminal" title="${escapeHtmlAttribute(strings.terminalTooltip)}">${escapeHtml(strings.terminal)}</button>
      <button class="tool-btn" id="btn-restart" title="${escapeHtmlAttribute(strings.restartTooltip)}">${escapeHtml(strings.restart)}</button>
      <button class="tool-btn" id="btn-settings" title="${escapeHtmlAttribute(strings.settingsTooltip)}">${escapeHtml(strings.settings)}</button>
    </header>

    <div class="banner reconnect" id="reconnect-banner">
      <span id="reconnect-text">${escapeHtml(strings.reconnectBanner)}</span>
      <button class="primary-btn" id="btn-banner-restart">${escapeHtml(strings.retry)}</button>
    </div>

    <div class="banner toast" id="toast-banner">
      <span id="toast-text"></span>
    </div>

    <section class="context-tray" id="context-tray">
      <div class="context-header">
        <span id="context-label"></span>
        <div class="context-actions">
          <button class="tool-btn" id="btn-context-copy">${escapeHtml(strings.copy)}</button>
          <button class="tool-btn" id="btn-context-dismiss">${escapeHtml(strings.dismiss)}</button>
        </div>
      </div>
      <pre class="context-preview" id="context-preview"></pre>
    </section>

    <main class="content">
      <section class="state-panel" id="state-panel">
        <div class="spinner" id="state-spinner"></div>
        <h2 class="state-title" id="state-title">${escapeHtml(strings.startingTitle)}</h2>
        <p class="state-body" id="state-body">${escapeHtml(strings.startingHint)}</p>
        <p class="state-detail hidden" id="state-detail"></p>
        <div class="state-actions" id="state-actions"></div>
      </section>
      <iframe
        id="ui-frame"
        class="ui-frame"
        title="${escapeHtmlAttribute(strings.title)}"
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups"
      ></iframe>
    </main>
  </div>

  <script nonce="${nonce}">
    (function () {
      const vscode = acquireVsCodeApi();
      const initial = ${initialPayload};
      const strings = initial.strings;

      const statusDot = document.getElementById("status-dot");
      const statusLabel = document.getElementById("status-label");
      const reconnectBanner = document.getElementById("reconnect-banner");
      const reconnectText = document.getElementById("reconnect-text");
      const toastBanner = document.getElementById("toast-banner");
      const toastText = document.getElementById("toast-text");
      const contextTray = document.getElementById("context-tray");
      const contextLabel = document.getElementById("context-label");
      const contextPreview = document.getElementById("context-preview");
      const statePanel = document.getElementById("state-panel");
      const stateSpinner = document.getElementById("state-spinner");
      const stateTitle = document.getElementById("state-title");
      const stateBody = document.getElementById("state-body");
      const stateDetail = document.getElementById("state-detail");
      const stateActions = document.getElementById("state-actions");
      const uiFrame = document.getElementById("ui-frame");

      let currentUrl = "";
      let currentOrigin = "";
      let hasConnectedOnce = false;
      let latestContextText = "";
      let toastTimer = null;

      function post(msg) {
        vscode.postMessage(msg);
      }

      function showToast(text) {
        if (!text) {
          return;
        }
        toastText.textContent = text;
        toastBanner.classList.add("visible");
        if (toastTimer) {
          clearTimeout(toastTimer);
        }
        toastTimer = setTimeout(() => {
          toastBanner.classList.remove("visible");
        }, 3200);
      }

      function clearActions() {
        while (stateActions.firstChild) {
          stateActions.removeChild(stateActions.firstChild);
        }
      }

      function addActionButton(label, className, onClick) {
        const btn = document.createElement("button");
        btn.className = className;
        btn.textContent = label;
        btn.addEventListener("click", onClick);
        stateActions.appendChild(btn);
      }

      function renderStatus(state) {
        const status = state.status || "stopped";
        statusDot.setAttribute("data-status", status);

        if (status === "ready" && state.url) {
          statusLabel.textContent = strings.statusReady;
          hasConnectedOnce = true;
          reconnectBanner.classList.remove("visible");
          statePanel.classList.add("hidden");
          uiFrame.classList.add("visible");
          currentOrigin = state.origin || "";
          if (currentUrl !== state.url) {
            currentUrl = state.url;
            uiFrame.src = state.url;
          }
          return;
        }

        if (status === "starting") {
          statusLabel.textContent = strings.statusStarting;
          if (hasConnectedOnce && currentUrl) {
            reconnectText.textContent = strings.startingTitle;
            reconnectBanner.classList.add("visible");
            return;
          }
          uiFrame.classList.remove("visible");
          statePanel.classList.remove("hidden");
          stateSpinner.classList.remove("hidden");
          stateTitle.textContent = strings.startingTitle;
          stateBody.textContent = strings.startingHint;
          stateDetail.classList.add("hidden");
          clearActions();
          return;
        }

        if (status === "error") {
          statusLabel.textContent = strings.statusError;
          if (hasConnectedOnce && currentUrl && state.errorCode === "process-exited") {
            reconnectText.textContent = strings.reconnectBanner;
            reconnectBanner.classList.add("visible");
            return;
          }
          reconnectBanner.classList.remove("visible");
          uiFrame.classList.remove("visible");
          statePanel.classList.remove("hidden");
          stateSpinner.classList.add("hidden");
          clearActions();

          if (state.errorCode === "missing-binary") {
            stateTitle.textContent = strings.missingBinaryTitle;
            stateBody.textContent = strings.missingBinaryBody;
            stateDetail.classList.add("hidden");
            addActionButton(strings.openSettings, "primary-btn", () =>
              post({ type: "openSettings", query: "codevista.binaryPath" }),
            );
            addActionButton(strings.retry, "secondary-btn", () => post({ type: "restartServer" }));
            return;
          }

          if (state.errorCode === "invalid-server-url") {
            stateTitle.textContent = strings.invalidUrlTitle;
            stateBody.textContent = strings.invalidUrlBody;
            if (state.message) {
              stateDetail.textContent = state.message;
              stateDetail.classList.remove("hidden");
            } else {
              stateDetail.classList.add("hidden");
            }
            addActionButton(strings.openSettings, "primary-btn", () =>
              post({ type: "openSettings", query: "codevista.allowedHosts" }),
            );
            return;
          }

          stateTitle.textContent = strings.errorTitle;
          stateBody.textContent = strings.startingHint;
          if (state.message) {
            stateDetail.textContent = state.message;
            stateDetail.classList.remove("hidden");
          } else {
            stateDetail.classList.add("hidden");
          }
          addActionButton(strings.retry, "primary-btn", () => post({ type: "restartServer" }));
          addActionButton(strings.openSettings, "secondary-btn", () =>
            post({ type: "openSettings", query: "codevista" }),
          );
          return;
        }

        statusLabel.textContent = strings.statusStopped;
        reconnectBanner.classList.remove("visible");
        uiFrame.classList.remove("visible");
        statePanel.classList.remove("hidden");
        stateSpinner.classList.add("hidden");
        stateTitle.textContent = strings.stoppedTitle;
        stateBody.textContent = strings.stoppedBody;
        stateDetail.classList.add("hidden");
        clearActions();
        addActionButton(strings.startServer, "primary-btn", () => post({ type: "restartServer" }));
      }

      document.getElementById("btn-selection").addEventListener("click", () => post({ type: "requestSelection" }));
      document.getElementById("btn-diagnostics").addEventListener("click", () =>
        post({ type: "requestDiagnostics", scope: "auto" }),
      );
      document.getElementById("btn-terminal").addEventListener("click", () => post({ type: "openTerminal" }));
      document.getElementById("btn-restart").addEventListener("click", () => post({ type: "restartServer" }));
      document.getElementById("btn-banner-restart").addEventListener("click", () => post({ type: "restartServer" }));
      document.getElementById("btn-settings").addEventListener("click", () =>
        post({ type: "openSettings", query: "codevista" }),
      );
      document.getElementById("btn-context-copy").addEventListener("click", () => {
        if (latestContextText) {
          post({ type: "copyText", text: latestContextText });
        }
      });
      document.getElementById("btn-context-dismiss").addEventListener("click", () => {
        contextTray.classList.remove("visible");
      });

      window.addEventListener("message", (event) => {
        // Forward validated messages coming from the local CodeVista Web UI iframe to the extension host.
        if (uiFrame.contentWindow && event.source === uiFrame.contentWindow) {
          if (currentOrigin && event.origin === currentOrigin && event.data && typeof event.data === "object") {
            post(event.data);
          }
          return;
        }

        const msg = event.data;
        if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
          return;
        }

        if (msg.type === "serverStatus") {
          renderStatus(msg);
          return;
        }

        if (msg.type === "insertContext" && typeof msg.text === "string") {
          latestContextText = msg.text;
          contextLabel.textContent =
            msg.contextType === "diagnostics" ? strings.contextDiagnosticsLabel : strings.contextSelectionLabel;
          contextPreview.textContent = msg.text;
          contextTray.classList.add("visible");

          if (uiFrame.contentWindow && currentOrigin) {
            uiFrame.contentWindow.postMessage(
              {
                source: "codevista-vscode",
                type: "insertContext",
                contextType: msg.contextType,
                text: msg.text,
                origin: msg.source || "vscode",
              },
              currentOrigin,
            );
          }
          return;
        }

        if (msg.type === "notification" && typeof msg.message === "string") {
          showToast(msg.message);
        }
      });

      renderStatus(initial.status);
      post({ type: "webviewReady" });
    })();
  </script>
</body>
</html>`;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeHtmlAttribute(value: string): string {
  return escapeHtml(value);
}

function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
