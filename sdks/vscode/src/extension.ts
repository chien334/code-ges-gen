import * as vscode from "vscode";
import { buildCliArgs, buildTerminalEnv, formatShellCommand, resolveBinaryPath } from "./binary.js";
import { IdeBridge } from "./bridge.js";
import { getConfig, resolveLocale } from "./config.js";
import { CODEVISTA_DIFF_SCHEME, CodeVistaDiffProvider, DiffRequest } from "./diff.js";
import { LocalServerManager, validateServerUrl } from "./server.js";
import { CodeVistaSidebarProvider } from "./sidebar.js";
import { formatWorkflowCommand, WORKFLOW_QUICK_ITEMS, WorkflowQuickItem } from "./workflows.js";

export const TERMINAL_NAME = "CodeVista";
export const ACP_TERMINAL_NAME = "CodeVista ACP";

let activeServerManager: LocalServerManager | undefined;

export function deactivate() {
  activeServerManager?.dispose();
  activeServerManager = undefined;
}

export function activate(context: vscode.ExtensionContext) {
  const outputChannel = vscode.window.createOutputChannel("CodeVista");

  const serverManager = new LocalServerManager({
    extensionPath: context.extensionPath,
    getConfig,
    resolveBinaryPath,
    buildEnv: (config) => buildTerminalEnv(config),
    getWorkspaceRoot: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
    outputChannel,
  });
  activeServerManager = serverManager;

  const diffProvider = new CodeVistaDiffProvider();
  const diffRegistration = vscode.workspace.registerTextDocumentContentProvider(
    CODEVISTA_DIFF_SCHEME,
    diffProvider,
  );

  let bridge: IdeBridge | undefined;

  const sidebarProvider = new CodeVistaSidebarProvider({
    serverManager,
    onWebviewMessage: async (message) => {
      await bridge?.handleWebviewMessage(message);
    },
  });

  const sidebarRegistration = vscode.window.registerWebviewViewProvider(
    CodeVistaSidebarProvider.viewType,
    sidebarProvider,
    {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
    },
  );

  bridge = new IdeBridge({
    vscodeApi: vscode,
    getConfig,
    getServerStatus: () => serverManager.getStatus(),
    getResolvedLocale: () => resolveLocale(getConfig().locale),
    isSidebarVisible: () => sidebarProvider.isVisible(),
    postToSidebar: (message) => sidebarProvider.postMessage(message),
    openDiff: (request) => diffProvider.openDiff(request),
    openTerminal,
    openSidebar: () => sidebarProvider.reveal(),
    findCodeVistaTerminal,
    restartServer: () => serverManager.restart(),
    getFileReference,
    log: (message) => outputChannel.appendLine(`[bridge] ${message}`),
  });

  const openSidebarDisposable = vscode.commands.registerCommand("codevista.openSidebar", async () => {
    await sidebarProvider.reveal();
  });

  const openNewTerminalDisposable = vscode.commands.registerCommand("codevista.openNewTerminal", async () => {
    await openTerminal();
  });

  const openTerminalDisposable = vscode.commands.registerCommand("codevista.openTerminal", async () => {
    const existingTerminal = vscode.window.terminals.find((t) => t.name === TERMINAL_NAME);
    if (existingTerminal) {
      existingTerminal.show();
      return;
    }

    await openTerminal();
  });

  const addFilepathDisposable = vscode.commands.registerCommand(
    "codevista.addFilepathToTerminal",
    async (uri?: vscode.Uri) => {
      await bridge?.sendSelection(uri);
    },
  );

  const sendDiagnosticsDisposable = vscode.commands.registerCommand(
    "codevista.sendDiagnostics",
    async () => {
      await bridge?.sendDiagnostics("auto");
    },
  );

  const restartServerDisposable = vscode.commands.registerCommand("codevista.restartServer", async () => {
    const status = await serverManager.restart();
    if (status.status === "ready") {
      vscode.window.showInformationMessage(vscode.l10n.t("CodeVista server restarted."));
      return;
    }
    if (status.status === "error") {
      vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to restart CodeVista server: {0}", status.message ?? status.errorCode ?? "unknown"),
      );
    }
  });

  const openDiffDisposable = vscode.commands.registerCommand(
    "codevista.openDiff",
    async (request?: Partial<DiffRequest>) => {
      if (!request || typeof request.before !== "string" || typeof request.after !== "string") {
        vscode.window.showInformationMessage(
          vscode.l10n.t("No diff payload provided. Open a diff from the CodeVista sidebar or pass before/after content."),
        );
        return;
      }

      await diffProvider.openDiff({
        title: typeof request.title === "string" ? request.title : undefined,
        filePath: typeof request.filePath === "string" ? request.filePath : undefined,
        before: request.before,
        after: request.after,
      });
    },
  );

  const startAcpDisposable = vscode.commands.registerCommand("codevista.startAcp", async () => {
    await startAcpSession();
  });

  const runWorkflowDisposable = vscode.commands.registerCommand("codevista.runWorkflow", async () => {
    await runWorkflowCommand();
  });

  context.subscriptions.push(
    outputChannel,
    serverManager,
    diffProvider,
    diffRegistration,
    sidebarProvider,
    sidebarRegistration,
    openSidebarDisposable,
    openNewTerminalDisposable,
    openTerminalDisposable,
    addFilepathDisposable,
    sendDiagnosticsDisposable,
    restartServerDisposable,
    openDiffDisposable,
    startAcpDisposable,
    runWorkflowDisposable,
  );

  async function requireBinaryPath(): Promise<string | undefined> {
    const config = getConfig();
    const binaryPath = resolveBinaryPath(config, context.extensionPath);

    if (!binaryPath) {
      const openSettingsLabel = vscode.l10n.t("Open Settings");
      const choice = await vscode.window.showErrorMessage(
        vscode.l10n.t(
          'CodeVista binary not found. Install the CodeVista CLI or set "codevista.binaryPath" in settings.',
        ),
        openSettingsLabel,
      );
      if (choice === openSettingsLabel) {
        await vscode.commands.executeCommand("workbench.action.openSettings", "codevista.binaryPath");
      }
      return undefined;
    }

    return binaryPath;
  }

  async function openTerminal() {
    const config = getConfig();
    if (config.serverUrl) {
      const check = validateServerUrl(config.serverUrl, config.allowedHosts);
      if (!check.ok) {
        const openSettingsLabel = vscode.l10n.t("Open Settings");
        const choice = await vscode.window.showErrorMessage(
          vscode.l10n.t("Invalid CodeVista server URL: {0}", check.reason),
          openSettingsLabel,
        );
        if (choice === openSettingsLabel) {
          await vscode.commands.executeCommand("workbench.action.openSettings", "codevista.allowedHosts");
        }
        return;
      }
    }

    const binaryPath = await requireBinaryPath();
    if (!binaryPath) {
      return;
    }

    const location: vscode.TerminalOptions["location"] =
      config.defaultMode === "terminal"
        ? vscode.TerminalLocation.Panel
        : {
            viewColumn: vscode.ViewColumn.Beside,
            preserveFocus: false,
          };

    const terminal = vscode.window.createTerminal({
      name: TERMINAL_NAME,
      iconPath: {
        light: vscode.Uri.file(context.asAbsolutePath("images/button-dark.svg")),
        dark: vscode.Uri.file(context.asAbsolutePath("images/button-light.svg")),
      },
      location,
      env: buildTerminalEnv(config),
    });

    terminal.show();
    terminal.sendText(formatShellCommand(binaryPath, buildCliArgs(config)));
  }

  async function startAcpSession() {
    const config = getConfig();
    const binaryPath = await requireBinaryPath();
    if (!binaryPath) {
      return;
    }

    const existing = vscode.window.terminals.find((t) => t.name === ACP_TERMINAL_NAME);
    if (existing) {
      existing.show();
      return;
    }

    const terminal = vscode.window.createTerminal({
      name: ACP_TERMINAL_NAME,
      iconPath: {
        light: vscode.Uri.file(context.asAbsolutePath("images/button-dark.svg")),
        dark: vscode.Uri.file(context.asAbsolutePath("images/button-light.svg")),
      },
      location: vscode.TerminalLocation.Panel,
      env: buildTerminalEnv(config),
    });

    terminal.show();
    terminal.sendText(formatShellCommand(binaryPath, ["acp"]));
    vscode.window.showInformationMessage(vscode.l10n.t("Started CodeVista ACP server in terminal."));
  }

  async function runWorkflowCommand() {
    const picks: Array<vscode.QuickPickItem & { readonly item: WorkflowQuickItem }> = WORKFLOW_QUICK_ITEMS.map(
      (item) => ({
        label: vscode.l10n.t(item.labelKey),
        description: item.command,
        detail: vscode.l10n.t(item.descriptionKey),
        item,
      }),
    );

    const selected = await vscode.window.showQuickPick(picks, {
      placeHolder: vscode.l10n.t("Select a CodeVista workflow or SDLC command"),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!selected) {
      return;
    }

    const userInput = selected.item.needsInput
      ? await vscode.window.showInputBox({
          prompt: vscode.l10n.t(selected.item.inputPromptKey ?? "Describe the task or target (optional)"),
          placeHolder: vscode.l10n.t(selected.item.inputPlaceholderKey ?? "e.g., Add OAuth2 login flow"),
        })
      : "";
    if (selected.item.needsInput && userInput === undefined) {
      return;
    }

    const formatted = formatWorkflowCommand(selected.item.command, userInput);
    const existingTerminal = findCodeVistaTerminal();
    if (existingTerminal) {
      existingTerminal.show(false);
      existingTerminal.sendText(formatted, true);
      return;
    }

    await openTerminal();
    const createdTerminal = findCodeVistaTerminal();
    if (!createdTerminal) {
      return;
    }
    createdTerminal.show(false);
    createdTerminal.sendText(formatted, true);
  }
}

function findCodeVistaTerminal(): vscode.Terminal | undefined {
  const active = vscode.window.activeTerminal;
  if (active && active.name === TERMINAL_NAME) {
    return active;
  }
  return vscode.window.terminals.find((t) => t.name === TERMINAL_NAME);
}

function getFileReference(uri?: vscode.Uri): string | undefined {
  const activeEditor = vscode.window.activeTextEditor;
  const targetUri = uri ?? activeEditor?.document.uri;
  if (!targetUri) {
    return undefined;
  }

  const workspaceFolder = vscode.workspace.getWorkspaceFolder(targetUri);
  if (!workspaceFolder) {
    return undefined;
  }

  const relativePath = vscode.workspace.asRelativePath(targetUri, false);
  const baseRef = `@${relativePath}`;

  if (!activeEditor || activeEditor.document.uri.toString() !== targetUri.toString()) {
    return baseRef;
  }

  const selection = activeEditor.selection;
  if (selection.isEmpty) {
    return baseRef;
  }

  const startLine = selection.start.line + 1;
  const endLine =
    selection.end.character === 0 && selection.end.line > selection.start.line
      ? selection.end.line
      : selection.end.line + 1;

  if (startLine === endLine) {
    return `${baseRef}#${startLine}`;
  }

  return `${baseRef}#${startLine}-${endLine}`;
}
