import { realpathSync } from "node:fs";
import * as path from "node:path";
import type * as vscode from "vscode";
import type { CodeVistaConfig, ResolvedLocale } from "./config.js";
import { collectDiagnostics, formatDiagnostics } from "./diagnostics.js";
import type { DiffRequest } from "./diff.js";
import type { ServerErrorCode, ServerStatus, ServerStatusEvent } from "./server.js";

export type ContextKind = "selection" | "diagnostics";

export type ExtensionToWebviewMessage =
  | {
      type: "serverStatus";
      status: ServerStatus;
      url?: string;
      origin?: string;
      managed: boolean;
      errorCode?: ServerErrorCode;
      message?: string;
    }
  | {
      type: "insertContext";
      contextType: ContextKind;
      text: string;
      source?: string;
    }
  | {
      type: "localeChanged";
      locale: ResolvedLocale;
    }
  | {
      type: "notification";
      level: "info" | "warning" | "error";
      message: string;
    };

export type WebviewToExtensionMessage =
  | {
      type: "openFile";
      path: string;
      line?: number;
      column?: number;
    }
  | {
      type: "openDiff";
      title?: string;
      filePath?: string;
      before: string;
      after: string;
    }
  | {
      type: "openSettings";
      query?: string;
    }
  | {
      type: "openTerminal";
    }
  | {
      type: "restartServer";
    }
  | {
      type: "requestSelection";
    }
  | {
      type: "requestDiagnostics";
      scope?: "auto" | "active" | "workspace";
    }
  | {
      type: "copyText";
      text: string;
    }
  | {
      type: "webviewReady";
    };

export type DispatchTarget = "sidebar" | "terminal" | "none";

export interface IdeBridgeOptions {
  vscodeApi: typeof vscode;
  getConfig: () => CodeVistaConfig;
  getServerStatus: () => ServerStatusEvent;
  getResolvedLocale: () => ResolvedLocale;
  isSidebarVisible: () => boolean;
  postToSidebar: (message: ExtensionToWebviewMessage) => Promise<boolean>;
  openDiff: (request: DiffRequest) => Promise<unknown>;
  openTerminal: () => Promise<void>;
  openSidebar: () => Promise<void>;
  findCodeVistaTerminal: () => vscode.Terminal | undefined;
  restartServer: () => Promise<ServerStatusEvent>;
  getFileReference: (uri?: vscode.Uri) => string | undefined;
  log?: (message: string) => void;
}

const VALID_SERVER_STATUSES = new Set<ServerStatus>(["stopped", "starting", "ready", "error"]);
const VALID_SERVER_ERROR_CODES = new Set<ServerErrorCode>([
  "missing-binary",
  "invalid-server-url",
  "spawn-failed",
  "readiness-timeout",
  "process-exited",
]);
const VALID_DIAGNOSTIC_SCOPES = new Set(["auto", "active", "workspace"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

export function parseWebviewMessage(raw: unknown): WebviewToExtensionMessage | undefined {
  if (!isRecord(raw) || typeof raw.type !== "string") {
    return undefined;
  }

  switch (raw.type) {
    case "openFile": {
      if (typeof raw.path !== "string" || raw.path.trim().length === 0) {
        return undefined;
      }
      if (raw.line !== undefined && !isPositiveInteger(raw.line)) {
        return undefined;
      }
      if (raw.column !== undefined && !isPositiveInteger(raw.column)) {
        return undefined;
      }
      return {
        type: "openFile",
        path: raw.path,
        line: raw.line,
        column: raw.column,
      };
    }

    case "openDiff": {
      if (typeof raw.before !== "string" || typeof raw.after !== "string") {
        return undefined;
      }
      if (!isOptionalString(raw.title) || !isOptionalString(raw.filePath)) {
        return undefined;
      }
      return {
        type: "openDiff",
        title: raw.title,
        filePath: raw.filePath,
        before: raw.before,
        after: raw.after,
      };
    }

    case "openSettings": {
      if (!isOptionalString(raw.query)) {
        return undefined;
      }
      return {
        type: "openSettings",
        query: raw.query,
      };
    }

    case "openTerminal":
      return { type: "openTerminal" };

    case "restartServer":
      return { type: "restartServer" };

    case "requestSelection":
      return { type: "requestSelection" };

    case "requestDiagnostics": {
      if (raw.scope !== undefined && (typeof raw.scope !== "string" || !VALID_DIAGNOSTIC_SCOPES.has(raw.scope))) {
        return undefined;
      }
      return {
        type: "requestDiagnostics",
        scope: raw.scope as "auto" | "active" | "workspace" | undefined,
      };
    }

    case "copyText": {
      if (typeof raw.text !== "string") {
        return undefined;
      }
      return {
        type: "copyText",
        text: raw.text,
      };
    }

    case "webviewReady":
      return { type: "webviewReady" };

    default:
      return undefined;
  }
}

export function isWebviewToExtensionMessage(raw: unknown): raw is WebviewToExtensionMessage {
  return parseWebviewMessage(raw) !== undefined;
}

export function parseExtensionMessage(raw: unknown): ExtensionToWebviewMessage | undefined {
  if (!isRecord(raw) || typeof raw.type !== "string") {
    return undefined;
  }

  switch (raw.type) {
    case "serverStatus": {
      if (
        typeof raw.status !== "string" ||
        !VALID_SERVER_STATUSES.has(raw.status as ServerStatus) ||
        typeof raw.managed !== "boolean"
      ) {
        return undefined;
      }
      if (!isOptionalString(raw.url) || !isOptionalString(raw.origin) || !isOptionalString(raw.message)) {
        return undefined;
      }
      if (
        raw.errorCode !== undefined &&
        (typeof raw.errorCode !== "string" || !VALID_SERVER_ERROR_CODES.has(raw.errorCode as ServerErrorCode))
      ) {
        return undefined;
      }
      return {
        type: "serverStatus",
        status: raw.status as ServerStatus,
        url: raw.url,
        origin: raw.origin,
        managed: raw.managed,
        errorCode: raw.errorCode as ServerErrorCode | undefined,
        message: raw.message,
      };
    }

    case "insertContext": {
      if (
        (raw.contextType !== "selection" && raw.contextType !== "diagnostics") ||
        typeof raw.text !== "string" ||
        !isOptionalString(raw.source)
      ) {
        return undefined;
      }
      return {
        type: "insertContext",
        contextType: raw.contextType,
        text: raw.text,
        source: raw.source,
      };
    }

    case "localeChanged": {
      if (raw.locale !== "en" && raw.locale !== "vi") {
        return undefined;
      }
      return {
        type: "localeChanged",
        locale: raw.locale,
      };
    }

    case "notification": {
      if (
        (raw.level !== "info" && raw.level !== "warning" && raw.level !== "error") ||
        typeof raw.message !== "string"
      ) {
        return undefined;
      }
      return {
        type: "notification",
        level: raw.level,
        message: raw.message,
      };
    }

    default:
      return undefined;
  }
}

export function resolveSafeWorkspacePath(
  workspaceRoot: string,
  relativeOrAbsPath: string,
): string | undefined {
  if (!workspaceRoot || !relativeOrAbsPath) {
    return undefined;
  }
  if (workspaceRoot.includes("\0") || relativeOrAbsPath.includes("\0")) {
    return undefined;
  }

  const trimmedInput = relativeOrAbsPath.trim();
  if (!trimmedInput) {
    return undefined;
  }

  // Normalize Windows-style backslashes on POSIX hosts to prevent "..\\.." traversal bypasses.
  const normalizedInput = path.sep === "/" ? trimmedInput.replace(/\\/g, "/") : trimmedInput;
  const resolvedRoot = path.resolve(workspaceRoot);
  const resolvedTarget = path.resolve(resolvedRoot, normalizedInput);
  const relative = path.relative(resolvedRoot, resolvedTarget);

  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    relative.startsWith("../") ||
    relative.startsWith("..\\") ||
    path.isAbsolute(relative)
  ) {
    return undefined;
  }

  return resolvedTarget;
}

export class IdeBridge {
  private readonly options: IdeBridgeOptions;

  constructor(options: IdeBridgeOptions) {
    this.options = options;
  }

  public async dispatchContext(
    contextType: ContextKind,
    text: string,
    source?: string,
  ): Promise<DispatchTarget> {
    const config = this.options.getConfig();

    if (config.defaultMode !== "terminal" && this.options.isSidebarVisible()) {
      const delivered = await this.options.postToSidebar({
        type: "insertContext",
        contextType,
        text,
        source,
      });
      if (delivered) {
        return "sidebar";
      }
    }

    const terminal = this.options.findCodeVistaTerminal();
    if (terminal) {
      terminal.sendText(text, false);
      terminal.show();
      return "terminal";
    }

    const { vscodeApi } = this.options;
    const openSidebarLabel = vscodeApi.l10n.t("Open Sidebar");
    const openTerminalLabel = vscodeApi.l10n.t("Open CodeVista");
    const buttons =
      config.defaultMode === "terminal" ? [openTerminalLabel] : [openSidebarLabel, openTerminalLabel];
    const choice = await vscodeApi.window.showWarningMessage(
      vscodeApi.l10n.t("No active CodeVista sidebar or terminal found. Open CodeVista first."),
      ...buttons,
    );

    if (choice === openSidebarLabel) {
      await this.options.openSidebar();
    } else if (choice === openTerminalLabel) {
      await this.options.openTerminal();
    }

    return "none";
  }

  public async sendSelection(uri?: vscode.Uri): Promise<DispatchTarget> {
    const { vscodeApi } = this.options;
    const fileRef = this.options.getFileReference(uri);
    if (!fileRef) {
      vscodeApi.window.showInformationMessage(
        vscodeApi.l10n.t("Select a file inside the current workspace to add its reference."),
      );
      return "none";
    }
    return this.dispatchContext("selection", fileRef, "editor");
  }

  public async sendDiagnostics(scope: "auto" | "active" | "workspace" = "auto"): Promise<DispatchTarget> {
    const { vscodeApi } = this.options;
    const items = collectDiagnostics(vscodeApi, { scope });
    const markdown = formatDiagnostics(items);
    if (!markdown) {
      vscodeApi.window.showInformationMessage(
        vscodeApi.l10n.t("No errors or warnings found to send to CodeVista."),
      );
      return "none";
    }
    return this.dispatchContext("diagnostics", markdown, "diagnostics");
  }

  public async handleWebviewMessage(raw: unknown): Promise<void> {
    const message = parseWebviewMessage(raw);
    if (!message) {
      this.options.log?.("Ignored invalid webview bridge message.");
      return;
    }

    const { vscodeApi } = this.options;

    switch (message.type) {
      case "webviewReady": {
        const status = this.options.getServerStatus();
        await this.options.postToSidebar({
          type: "serverStatus",
          status: status.status,
          url: status.url,
          origin: status.origin,
          managed: status.managed,
          errorCode: status.errorCode,
          message: status.message,
        });
        await this.options.postToSidebar({
          type: "localeChanged",
          locale: this.options.getResolvedLocale(),
        });
        return;
      }

      case "openFile": {
        await this.handleOpenFile(message.path, message.line, message.column);
        return;
      }

      case "openDiff": {
        await this.options.openDiff({
          title: message.title,
          filePath: message.filePath,
          before: message.before,
          after: message.after,
        });
        return;
      }

      case "openSettings": {
        await vscodeApi.commands.executeCommand(
          "workbench.action.openSettings",
          message.query?.trim() || "codevista",
        );
        return;
      }

      case "openTerminal": {
        await this.options.openTerminal();
        return;
      }

      case "restartServer": {
        await this.options.restartServer();
        return;
      }

      case "requestSelection": {
        const fileRef = this.options.getFileReference();
        if (!fileRef) {
          await this.options.postToSidebar({
            type: "notification",
            level: "info",
            message: vscodeApi.l10n.t("Select a file inside the current workspace to add its reference."),
          });
          return;
        }
        await this.options.postToSidebar({
          type: "insertContext",
          contextType: "selection",
          text: fileRef,
          source: "editor",
        });
        return;
      }

      case "requestDiagnostics": {
        const items = collectDiagnostics(vscodeApi, { scope: message.scope ?? "auto" });
        const markdown = formatDiagnostics(items);
        if (!markdown) {
          await this.options.postToSidebar({
            type: "notification",
            level: "info",
            message: vscodeApi.l10n.t("No errors or warnings found to send to CodeVista."),
          });
          return;
        }
        await this.options.postToSidebar({
          type: "insertContext",
          contextType: "diagnostics",
          text: markdown,
          source: "diagnostics",
        });
        return;
      }

      case "copyText": {
        await vscodeApi.env.clipboard.writeText(message.text);
        await this.options.postToSidebar({
          type: "notification",
          level: "info",
          message: vscodeApi.l10n.t("Copied to clipboard."),
        });
        return;
      }
    }
  }

  private async handleOpenFile(filePath: string, line?: number, column?: number): Promise<void> {
    const { vscodeApi } = this.options;
    const folders = vscodeApi.workspace.workspaceFolders ?? [];
    if (folders.length === 0) {
      vscodeApi.window.showWarningMessage(
        vscodeApi.l10n.t("Open a workspace folder before opening files from CodeVista."),
      );
      return;
    }

    let safePath: string | undefined;
    for (const folder of folders) {
      const root = folder.uri.fsPath;
      const candidate = resolveSafeWorkspacePath(root, filePath);
      if (!candidate) {
        continue;
      }
      if (!verifyRealpathWithinRoot(root, candidate)) {
        continue;
      }
      safePath = candidate;
      break;
    }

    if (!safePath) {
      this.options.log?.(`Blocked openFile outside workspace: ${filePath}`);
      vscodeApi.window.showWarningMessage(
        vscodeApi.l10n.t("Blocked opening path outside the current workspace: {0}", filePath),
      );
      return;
    }

    try {
      const doc = await vscodeApi.workspace.openTextDocument(vscodeApi.Uri.file(safePath));
      const editor = await vscodeApi.window.showTextDocument(doc, { preview: false });

      if (line !== undefined) {
        const clampedLine = Math.max(0, Math.min(line - 1, Math.max(0, doc.lineCount - 1)));
        const lineLength = doc.lineAt(clampedLine).text.length;
        const clampedColumn = Math.max(0, Math.min((column ?? 1) - 1, lineLength));
        const pos = new vscodeApi.Position(clampedLine, clampedColumn);
        editor.selection = new vscodeApi.Selection(pos, pos);
        editor.revealRange(new vscodeApi.Range(pos, pos), vscodeApi.TextEditorRevealType.InCenter);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.options.log?.(`Failed to open file "${safePath}": ${detail}`);
      vscodeApi.window.showErrorMessage(
        vscodeApi.l10n.t("Unable to open file \"{0}\": {1}", filePath, detail),
      );
    }
  }
}

function verifyRealpathWithinRoot(workspaceRoot: string, targetPath: string): boolean {
  try {
    const realRoot = realpathSync(workspaceRoot);
    const realTarget = realpathSync(targetPath);
    return resolveSafeWorkspacePath(realRoot, realTarget) !== undefined;
  } catch {
    // If target does not exist yet on disk, lexical containment already succeeded.
    return true;
  }
}
