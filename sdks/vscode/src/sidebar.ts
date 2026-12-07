import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { ExtensionToWebviewMessage } from "./bridge.js";
import { getConfig, ResolvedLocale, resolveLocale } from "./config.js";
import { DisposableLike, LocalServerManager, ServerStatusEvent, validateServerUrl } from "./server.js";
import type { HostToWorkbenchMessage } from "./workbench-types.js";

export type OutboundWebviewMessage = ExtensionToWebviewMessage | HostToWorkbenchMessage;

export interface SidebarProviderOptions {
  extensionUri: vscode.Uri;
  serverManager: LocalServerManager;
  onWebviewMessage: (message: unknown) => Promise<void>;
  onAttach?: (postMessage: (message: OutboundWebviewMessage) => Promise<boolean>) => DisposableLike;
}

export interface RenderWorkbenchHtmlOptions {
  webview: vscode.Webview;
  extensionUri: vscode.Uri;
  locale: ResolvedLocale;
  surface: "sidebar" | "panel";
  allowedOrigin?: string;
}

export function buildSidebarCsp(webviewCspSource: string, nonce: string, allowedOrigin?: string): string {
  const frameSources = new Set<string>(["http://127.0.0.1:*", "http://localhost:*"]);

  if (allowedOrigin) {
    try {
      const parsed = new URL(allowedOrigin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        frameSources.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin; keep strict loopback-only CSP.
    }
  }

  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src ${webviewCspSource}`,
    `img-src ${webviewCspSource} data:`,
    `font-src ${webviewCspSource}`,
    `frame-src ${Array.from(frameSources).join(" ")}`,
    "connect-src 'none'",
  ].join("; ");
}

export function resolveAllowedServerOrigin(status: ServerStatusEvent): string | undefined {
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

export function getWebviewLocalResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
  return [
    vscode.Uri.joinPath(extensionUri, "dist"),
    vscode.Uri.joinPath(extensionUri, "images"),
  ];
}

export function renderWorkbenchHtml(options: RenderWorkbenchHtmlOptions): string {
  const { webview, extensionUri, locale, surface, allowedOrigin } = options;
  const nonce = randomBytes(16).toString("hex");
  const csp = buildSidebarCsp(webview.cspSource, nonce, allowedOrigin);
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "dist", "webview.js"));
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "dist", "webview.css"));
  const title = surface === "panel" ? "CodeVista Agent" : "CodeVista";

  return `<!DOCTYPE html>
<html lang="${escapeHtmlAttribute(locale)}" data-surface="${escapeHtmlAttribute(surface)}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttribute(csp)}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="${escapeHtmlAttribute(styleUri.toString())}" />
</head>
<body>
  <div id="workbench-root"></div>
  <script nonce="${escapeHtmlAttribute(nonce)}" src="${escapeHtmlAttribute(scriptUri.toString())}"></script>
</body>
</html>`;
}

export class CodeVistaSidebarProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = "codevista.chatView";

  private readonly extensionUri: vscode.Uri;
  private readonly serverManager: LocalServerManager;
  private readonly onWebviewMessage: (message: unknown) => Promise<void>;
  private readonly onAttach?: (postMessage: (message: OutboundWebviewMessage) => Promise<boolean>) => DisposableLike;
  private readonly disposables: vscode.Disposable[] = [];

  private view: vscode.WebviewView | undefined;
  private sinkDisposable: DisposableLike | undefined;
  private renderedOrigin: string | undefined;
  private renderedLocale: ResolvedLocale | undefined;

  constructor(options: SidebarProviderOptions) {
    this.extensionUri = options.extensionUri;
    this.serverManager = options.serverManager;
    this.onWebviewMessage = options.onWebviewMessage;
    this.onAttach = options.onAttach;

    const statusSub = this.serverManager.onStatusChange((event) => {
      void this.handleServerStatusChange(event);
    });
    this.disposables.push({ dispose: () => statusSub.dispose() });

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration("codevista.locale") ||
          event.affectsConfiguration("codevista.serverUrl") ||
          event.affectsConfiguration("codevista.allowedHosts")
        ) {
          this.refreshHtmlIfNeeded();
        }
      }),
    );
  }

  public isVisible(): boolean {
    return Boolean(this.view && this.view.visible);
  }

  public hasView(): boolean {
    return Boolean(this.view);
  }

  public async reveal(): Promise<void> {
    await vscode.commands.executeCommand("codevista.chatView.focus");
    void this.serverManager.ensureStarted();
  }

  public async postMessage(message: OutboundWebviewMessage): Promise<boolean> {
    if (!this.view) {
      return false;
    }
    return Boolean(await this.view.webview.postMessage(message));
  }

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.sinkDisposable?.dispose();
    this.sinkDisposable = undefined;

    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: getWebviewLocalResourceRoots(this.extensionUri),
    };

    const status = this.serverManager.getStatus();
    this.renderWebview(webviewView.webview, status);

    this.sinkDisposable = this.onAttach?.((message) => this.postMessage(message));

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
      this.sinkDisposable?.dispose();
      this.sinkDisposable = undefined;
      if (this.view === webviewView) {
        this.view = undefined;
        this.renderedOrigin = undefined;
      }
    });

    void this.serverManager.ensureStarted();
  }

  public dispose(): void {
    this.sinkDisposable?.dispose();
    this.sinkDisposable = undefined;
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
  }

  private async handleServerStatusChange(event: ServerStatusEvent): Promise<void> {
    if (!this.view) {
      return;
    }

    const nextOrigin = resolveAllowedServerOrigin(event);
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
    const nextOrigin = resolveAllowedServerOrigin(status);
    if (nextOrigin !== this.renderedOrigin) {
      this.renderWebview(this.view.webview, status);
      return;
    }
    if (nextLocale !== this.renderedLocale) {
      this.renderedLocale = nextLocale;
      void this.postMessage({ type: "localeChanged", locale: nextLocale });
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

  private renderWebview(webview: vscode.Webview, status: ServerStatusEvent): void {
    const config = getConfig();
    const locale = resolveLocale(config.locale);
    const allowedOrigin = resolveAllowedServerOrigin(status);

    this.renderedLocale = locale;
    this.renderedOrigin = allowedOrigin;

    webview.html = renderWorkbenchHtml({
      webview,
      extensionUri: this.extensionUri,
      locale,
      surface: "sidebar",
      allowedOrigin,
    });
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
