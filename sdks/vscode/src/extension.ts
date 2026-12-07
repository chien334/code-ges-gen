import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import * as vscode from "vscode";
import { buildCliArgs, buildTerminalEnv, formatShellCommand, getBinarySource, resolveBinaryPath } from "./binary.js";
import {
  appendShimDirToShellProfile,
  bootstrapEnvironment,
  BootstrapReport,
  detectShellProfilePath,
  ensureDefaultDirectoriesAndConfig,
  getCodeVistaPaths,
  installCliShim,
} from "./bootstrap.js";
import { IdeBridge } from "./bridge.js";
import {
  CodeVistaCodeActionProvider,
  DiagnosticQuickFixArgs,
  EXPLAIN_DIAGNOSTIC_COMMAND,
  FIX_DIAGNOSTIC_COMMAND,
  runDiagnosticQuickFix,
} from "./code-actions.js";
import {
  CodeVistaCodeLensProvider,
  RUN_SYMBOL_ACTION_COMMAND,
  SymbolActionCommandArgs,
} from "./codelens.js";
import { getConfig, resolveLocale } from "./config.js";
import { collectDiagnostics, formatDiagnostics } from "./diagnostics.js";
import { CODEVISTA_DIFF_SCHEME, CodeVistaDiffProvider, DiffRequest } from "./diff.js";
import { runInlineEditCommand } from "./inline-edit.js";
import { CodeVistaEditorPanel } from "./panel.js";
import { LocalServerManager, validateServerUrl } from "./server.js";
import {
  CodeVistaSidebarProvider,
  renderWorkbenchHtml,
  resolveAllowedServerOrigin,
} from "./sidebar.js";
import { CodeVistaStatusBar, SHOW_QUICK_MENU_COMMAND, showQuickMenu } from "./status-bar.js";
import { WorkbenchController } from "./workbench-controller.js";
import type { ContextAttachment, HostToWorkbenchMessage, SidebarViewMode } from "./workbench-types.js";
import { formatWorkflowCommand, WORKFLOW_QUICK_ITEMS, WorkflowQuickItem } from "./workflows.js";

export const TERMINAL_NAME = "CodeVista";
export const ACP_TERMINAL_NAME = "CodeVista ACP";

let activeServerManager: LocalServerManager | undefined;
let activeController: WorkbenchController | undefined;

export function deactivate() {
  activeController?.dispose();
  activeController = undefined;
  activeServerManager?.dispose();
  activeServerManager = undefined;
}

export function activate(context: vscode.ExtensionContext) {
  const outputChannel = vscode.window.createOutputChannel("CodeVista");

  const getWorkspaceRoot = (): string | undefined => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const getWorkspaceName = (): string => vscode.workspace.workspaceFolders?.[0]?.name ?? "Workspace";

  const countWorkspaceDiagnostics = (): number => {
    const items = collectDiagnostics(vscode, { scope: "workspace" });
    return items.length;
  };

  const countOpenEditors = (): number => {
    let total = 0;
    for (const group of vscode.window.tabGroups.all) {
      total += group.tabs.length;
    }
    return total;
  };

  const applyEnvironmentBootstrap = (reason: string): BootstrapReport | undefined => {
    const config = getConfig();
    if (config.autoConfigureEnvironment === false) {
      context.environmentVariableCollection.clear();
      return undefined;
    }

    try {
      const binaryPath = resolveBinaryPath(config, context.extensionPath);
      const report = bootstrapEnvironment({
        binaryPath,
        extensionPath: context.extensionPath,
        locale: resolveLocale(config.locale),
        autoInstallShim: config.autoInstallCliShim !== false,
      });

      const envCol = context.environmentVariableCollection;
      envCol.persistent = true;
      envCol.description = vscode.l10n.t("Adds the CodeVista CLI directory to PATH for integrated terminals.");
      envCol.clear();
      if (report.terminalPathDir) {
        envCol.prepend("PATH", `${report.terminalPathDir}${path.delimiter}`);
      }
      if (report.bundledPtyPath && !process.env.CODEVISTA_PTY_BIN) {
        envCol.replace("CODEVISTA_PTY_BIN", report.bundledPtyPath);
      }
      if (config.configPath) {
        envCol.replace("CODEVISTA_CONFIG", config.configPath);
      }

      const source = getBinarySource(report.binaryPath, context.extensionPath, config.binaryPath);
      outputChannel.appendLine(
        `[bootstrap:${reason}] binary=${report.binaryPath ?? "missing"} (${source}) shim=${report.shimStatus ?? "none"} pathDir=${report.terminalPathDir ?? "none"} config=${report.paths.activeConfigFile}${report.createdConfig ? " (created)" : ""}`,
      );
      for (const err of report.errors) {
        outputChannel.appendLine(`[bootstrap:${reason}] warning: ${err}`);
      }
      return report;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      outputChannel.appendLine(`[bootstrap:${reason}] failed: ${detail}`);
      return undefined;
    }
  };

  applyEnvironmentBootstrap("activate");

  const serverManager = new LocalServerManager({
    extensionPath: context.extensionPath,
    getConfig,
    resolveBinaryPath,
    buildEnv: (config) => buildTerminalEnv(config, vscode.env.language, context.extensionPath),
    getWorkspaceRoot,
    outputChannel,
  });
  activeServerManager = serverManager;

  const diffProvider = new CodeVistaDiffProvider();
  const diffRegistration = vscode.workspace.registerTextDocumentContentProvider(
    CODEVISTA_DIFF_SCHEME,
    diffProvider,
  );

  let bridge: IdeBridge | undefined;
  let editorPanel: CodeVistaEditorPanel | undefined;
  let sidebarProvider: CodeVistaSidebarProvider | undefined;

  const buildSelectionPayload = (
    uri?: vscode.Uri,
  ): { readonly text: string; readonly source: string; readonly attachment: ContextAttachment } | undefined => {
    const ref = getFileReference(uri);
    if (!ref) {
      return undefined;
    }
    const activeEditor = vscode.window.activeTextEditor;
    const targetUri = uri ?? activeEditor?.document.uri;
    const id = `sel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let attachmentUri: string | undefined;
    let selectedSnippet: string | undefined;

    if (targetUri && targetUri.scheme === "file") {
      const fileUrl = pathToFileURL(targetUri.fsPath).toString();
      if (activeEditor && activeEditor.document.uri.toString() === targetUri.toString() && !activeEditor.selection.isEmpty) {
        const startLine = activeEditor.selection.start.line + 1;
        const endLine =
          activeEditor.selection.end.character === 0 && activeEditor.selection.end.line > activeEditor.selection.start.line
            ? activeEditor.selection.end.line
            : activeEditor.selection.end.line + 1;
        attachmentUri = `${fileUrl}?start=${startLine}&end=${endLine}`;
        selectedSnippet = activeEditor.document.getText(activeEditor.selection).slice(0, 8_000);
      } else {
        attachmentUri = fileUrl;
      }
    }

    const attachment: ContextAttachment = {
      id,
      kind: selectedSnippet ? "selection" : "file",
      label: ref,
      uri: attachmentUri,
      text: selectedSnippet,
      preview: selectedSnippet ? selectedSnippet.slice(0, 200) : undefined,
    };

    return {
      text: ref,
      source: "editor",
      attachment,
    };
  };

  const buildDiagnosticsPayload = (scope: "auto" | "active" | "workspace" = "auto") => {
    const items = collectDiagnostics(vscode, { scope });
    const text = formatDiagnostics(items);
    if (!text) {
      return { text: "", source: "diagnostics", count: 0 };
    }
    const label =
      items.length === 1
        ? vscode.l10n.t("Diagnostics (1 issue)")
        : vscode.l10n.t("Diagnostics ({0} issues)", items.length);
    const attachment: ContextAttachment = {
      id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: "diagnostics",
      label,
      text,
      detail: scope,
      preview: text.slice(0, 240),
    };
    return { text, source: "diagnostics", attachment, count: items.length };
  };

  const openEditorPanel = async (): Promise<void> => {
    editorPanel?.openOrReveal(vscode.ViewColumn.Beside);
    void serverManager.ensureStarted();
  };

  const revealActiveWorkbench = async (): Promise<void> => {
    if (editorPanel?.isOpen()) {
      editorPanel.openOrReveal();
      return;
    }
    await sidebarProvider?.reveal();
  };

  const hasWorkbenchSurface = (): boolean => {
    return Boolean(editorPanel?.isOpen() || sidebarProvider?.isVisible());
  };

  const workbenchController = new WorkbenchController({
    extensionPath: context.extensionPath,
    serverManager,
    getConfig,
    resolveBinaryPath,
    resolveLocale: (configured) => resolveLocale(configured),
    surface: "sidebar",
    initialViewMode: getConfig().sidebarViewMode ?? "native",
    getWorkspaceRoot,
    getWorkspaceName,
    openDiff: (request) => diffProvider.openDiff(request),
    openFile: async (filePath, line, column) => {
      await bridge?.handleWebviewMessage({ type: "openFile", path: filePath, line, column });
    },
    openTerminal,
    openEditorPanel,
    openSettings: async (query) => {
      await vscode.commands.executeCommand("workbench.action.openSettings", query?.trim() || "codevista");
    },
    copyText: async (text) => {
      await vscode.env.clipboard.writeText(text);
    },
    insertAtCursor: async (text) => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        await vscode.env.clipboard.writeText(text);
        vscode.window.showInformationMessage(
          vscode.l10n.t("No active editor found. Copied code to clipboard."),
        );
        return;
      }
      await editor.edit((editBuilder) => {
        if (editor.selection.isEmpty) {
          editBuilder.insert(editor.selection.active, text);
        } else {
          editBuilder.replace(editor.selection, text);
        }
      });
    },
    getSelectionContext: () => buildSelectionPayload(),
    getDiagnosticsContext: (scope) => buildDiagnosticsPayload(scope ?? "auto"),
    getActiveDiagnosticsCount: countWorkspaceDiagnostics,
    getOpenEditorsCount: countOpenEditors,
    pickFilesToAttach: async () => {
      const root = getWorkspaceRoot();
      const defaultUri = root ? vscode.Uri.file(root) : undefined;
      const picked = await vscode.window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: true,
        defaultUri,
        openLabel: vscode.l10n.t("Attach to CodeVista"),
      });
      if (!picked || picked.length === 0) {
        return [];
      }
      const attachments: ContextAttachment[] = [];
      for (const uri of picked) {
        const relative = vscode.workspace.asRelativePath(uri, false);
        attachments.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: "file",
          label: `@${relative}`,
          uri: pathToFileURL(uri.fsPath).toString(),
          detail: path.basename(uri.fsPath),
        });
      }
      return attachments;
    },
    saveExportFile: async (suggestedFileName, content) => {
      const root = getWorkspaceRoot();
      const defaultUri = root ? vscode.Uri.file(path.join(root, suggestedFileName)) : undefined;
      const target = await vscode.window.showSaveDialog({
        defaultUri,
        saveLabel: vscode.l10n.t("Export Session"),
      });
      if (!target) {
        const language = suggestedFileName.endsWith(".json") ? "json" : "markdown";
        const doc = await vscode.workspace.openTextDocument({ content, language });
        await vscode.window.showTextDocument(doc, { preview: true });
        return true;
      }
      await vscode.workspace.fs.writeFile(target, Buffer.from(content, "utf8"));
      vscode.window.showInformationMessage(
        vscode.l10n.t("Exported session to {0}", vscode.workspace.asRelativePath(target, false)),
      );
      return true;
    },
    promptRenameSession: async (_sessionID, currentTitle) => {
      const next = await vscode.window.showInputBox({
        prompt: vscode.l10n.t("Rename CodeVista session"),
        value: currentTitle ?? "",
        placeHolder: vscode.l10n.t("Enter a session title"),
      });
      if (next === undefined) {
        return undefined;
      }
      const trimmed = next.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    },
    openModelPicker: async () => {
      await pickAgentOrModel("model");
    },
    openExternalUrl: async (url) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return false;
        }
        return await vscode.env.openExternal(vscode.Uri.parse(parsed.toString()));
      } catch {
        return false;
      }
    },
    onViewModeChange: async (mode: SidebarViewMode) => {
      const section = vscode.workspace.getConfiguration("codevista");
      await section.update("sidebarViewMode", mode, vscode.ConfigurationTarget.Global);
    },
    log: (message) => outputChannel.appendLine(`[workbench] ${message}`),
  });
  activeController = workbenchController;

  const rewriteSurface = (
    message: HostToWorkbenchMessage,
    surface: "sidebar" | "panel",
  ): HostToWorkbenchMessage => {
    if (message.type === "snapshot" && message.snapshot.surface !== surface) {
      return {
        type: "snapshot",
        snapshot: {
          ...message.snapshot,
          surface,
        },
      };
    }
    return message;
  };

  sidebarProvider = new CodeVistaSidebarProvider({
    extensionUri: context.extensionUri,
    serverManager,
    onWebviewMessage: async (message) => {
      await workbenchController.handleWebviewMessage(message);
    },
    onAttach: (postMessage) =>
      workbenchController.attachSink((msg) => postMessage(rewriteSurface(msg, "sidebar"))),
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

  editorPanel = new CodeVistaEditorPanel({
    extensionUri: context.extensionUri,
    renderHtml: (webview) => {
      const config = getConfig();
      const status = serverManager.getStatus();
      return renderWorkbenchHtml({
        webview,
        extensionUri: context.extensionUri,
        locale: resolveLocale(config.locale),
        surface: "panel",
        allowedOrigin: resolveAllowedServerOrigin(status),
      });
    },
    onMessage: async (raw) => {
      await workbenchController.handleWebviewMessage(raw);
    },
    onAttach: (postMessage) =>
      workbenchController.attachSink((msg) => postMessage(rewriteSurface(msg, "panel"))),
  });

  bridge = new IdeBridge({
    vscodeApi: vscode,
    getConfig,
    getServerStatus: () => serverManager.getStatus(),
    getResolvedLocale: () => resolveLocale(getConfig().locale),
    isSidebarVisible: () => hasWorkbenchSurface(),
    postToSidebar: async (message) => {
      if (message.type === "insertContext") {
        return workbenchController.pushComposerContext(message.contextType, message.text, message.source);
      }
      const sentSidebar = (await sidebarProvider?.postMessage(message)) ?? false;
      const sentPanel = editorPanel?.isOpen() ? Boolean(await editorPanel.postMessage(message)) : false;
      return sentSidebar || sentPanel;
    },
    openDiff: (request) => diffProvider.openDiff(request),
    openTerminal,
    openSidebar: async () => {
      await sidebarProvider?.reveal();
    },
    findCodeVistaTerminal,
    restartServer: () => serverManager.restart(),
    getFileReference,
    log: (message) => outputChannel.appendLine(`[bridge] ${message}`),
  });

  const statusBar = new CodeVistaStatusBar(workbenchController.getSnapshot());
  const statusBarSub = workbenchController.onSnapshotChange((snapshot) => {
    statusBar.update(snapshot);
  });
  const gatewayStatusSub = workbenchController.onDidChangeGatewayStatus(() => {
    statusBar.update(workbenchController.getSnapshot());
  });

  const codeLensProvider = new CodeVistaCodeLensProvider({
    isEnabled: () => getConfig().enableCodeLens !== false,
  });
  const codeLensRegistration = vscode.languages.registerCodeLensProvider(
    [{ scheme: "file" }, { scheme: "untitled" }],
    codeLensProvider,
  );

  const codeActionProvider = new CodeVistaCodeActionProvider({
    isEnabled: () => getConfig().enableInlineDiagnosticsActions !== false,
  });
  const codeActionRegistration = vscode.languages.registerCodeActionsProvider(
    [{ scheme: "file" }, { scheme: "untitled" }],
    codeActionProvider,
    {
      providedCodeActionKinds: CodeVistaCodeActionProvider.providedCodeActionKinds,
    },
  );

  const WORKSPACE_COUNTERS_DEBOUNCE_MS = 350;
  let workspaceCountersTimer: ReturnType<typeof setTimeout> | undefined;
  const pushWorkspaceCounters = () => {
    workbenchController.updateWorkspaceStats({
      activeDiagnosticsCount: countWorkspaceDiagnostics(),
      openEditorsCount: countOpenEditors(),
    });
  };
  const scheduleWorkspaceCounters = () => {
    if (workspaceCountersTimer) {
      clearTimeout(workspaceCountersTimer);
    }
    workspaceCountersTimer = setTimeout(() => {
      workspaceCountersTimer = undefined;
      pushWorkspaceCounters();
    }, WORKSPACE_COUNTERS_DEBOUNCE_MS);
  };
  pushWorkspaceCounters();

  const diagListener = vscode.languages.onDidChangeDiagnostics(() => {
    scheduleWorkspaceCounters();
  });
  const tabsListener = vscode.window.tabGroups.onDidChangeTabs(() => {
    scheduleWorkspaceCounters();
  });
  const configListener = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration("codevista.enableCodeLens")) {
      codeLensProvider.refresh();
    }
    if (
      event.affectsConfiguration("codevista.binaryPath") ||
      event.affectsConfiguration("codevista.configPath") ||
      event.affectsConfiguration("codevista.autoConfigureEnvironment") ||
      event.affectsConfiguration("codevista.autoInstallCliShim")
    ) {
      applyEnvironmentBootstrap("config");
    }
    if (
      event.affectsConfiguration("codevista.serverUrl") ||
      event.affectsConfiguration("codevista.allowedHosts")
    ) {
      editorPanel?.refreshHtml();
    }
    if (event.affectsConfiguration("codevista.sidebarViewMode")) {
      const mode = getConfig().sidebarViewMode ?? "native";
      void workbenchController.handleWebviewMessage({ type: "setViewMode", mode });
    }
    if (event.affectsConfiguration("codevista.approvalPolicy")) {
      const mode = getConfig().approvalPolicy ?? "semi-auto";
      void workbenchController.handleWebviewMessage({ type: "selectApprovalMode", mode });
    }
    if (event.affectsConfiguration("codevista.locale")) {
      const nextLocale = resolveLocale(getConfig().locale);
      if (editorPanel?.isOpen()) {
        void editorPanel.postMessage({ type: "localeChanged", locale: nextLocale });
      }
      void workbenchController.refreshAll();
    }
  });

  const runInlineEdit = async (presetInstruction?: string, explicitRange?: vscode.Range): Promise<void> => {
    const status = await serverManager.ensureStarted();
    if (status.status !== "ready") {
      vscode.window.showErrorMessage(
        vscode.l10n.t(
          "CodeVista server is not ready: {0}",
          status.message ?? status.errorCode ?? status.status,
        ),
      );
      return;
    }
    await runInlineEditCommand(
      {
        getLocale: () => resolveLocale(getConfig().locale),
        runInlinePrompt: (prompt, signal) => workbenchController.generateInlineEdit(prompt, signal),
        openDiff: (request) => diffProvider.openDiff(request),
        releaseDiffUri: (uri) => diffProvider.release(uri),
        isGatewayLocked: () => workbenchController.isGatewayLocked(),
        onSignInRequired: async () => {
          await vscode.commands.executeCommand("codevista.signIn");
        },
        sendToChat: async (prompt) => {
          await revealActiveWorkbench();
          await workbenchController.sendToChat(prompt, { submit: true, focus: true });
        },
      },
      presetInstruction,
      explicitRange,
    );
  };

  async function pickAgentOrModel(only?: "agent" | "model"): Promise<void> {
    const snap = workbenchController.getSnapshot();
    interface PickerItem extends vscode.QuickPickItem {
      readonly kindAction?: "agent" | "model";
      readonly agentId?: string;
      readonly providerID?: string;
      readonly modelID?: string;
    }

    const items: PickerItem[] = [];
    if (only !== "model" && snap.agents.length > 0) {
      items.push({ label: vscode.l10n.t("Agents"), kind: vscode.QuickPickItemKind.Separator });
      for (const agent of snap.agents) {
        if (agent.hidden) {
          continue;
        }
        const active = agent.id === snap.activeAgent;
        items.push({
          label: `${active ? "$(check) " : "$(hubot) "}${agent.name}`,
          description: agent.readOnly ? `${agent.id} · read-only` : agent.id,
          detail: agent.description,
          kindAction: "agent",
          agentId: agent.id,
        });
      }
    }

    if (only !== "agent" && snap.models.length > 0) {
      items.push({ label: vscode.l10n.t("Models"), kind: vscode.QuickPickItemKind.Separator });
      for (const model of snap.models) {
        const active =
          snap.activeModel?.providerID === model.providerID && snap.activeModel?.id === model.modelID;
        const ctxHint = model.contextLimit ? ` · ${Math.round(model.contextLimit / 1024)}k ctx` : "";
        items.push({
          label: `${active ? "$(check) " : "$(chip) "}${model.name}`,
          description: `${model.providerName ?? model.providerID}${ctxHint}`,
          kindAction: "model",
          providerID: model.providerID,
          modelID: model.modelID,
        });
      }
    }

    if (items.length === 0) {
      vscode.window.showInformationMessage(
        vscode.l10n.t(
          "No agents or local models loaded yet. Start the CodeVista server or configure a local provider in codevista.json.",
        ),
      );
      return;
    }

    const picked = await vscode.window.showQuickPick(items, {
      title: vscode.l10n.t("Switch Agent / Model"),
      placeHolder: vscode.l10n.t("Select an agent or local model for the active session"),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked) {
      return;
    }
    if (picked.kindAction === "agent" && picked.agentId) {
      await workbenchController.selectAgent(picked.agentId);
      return;
    }
    if (picked.kindAction === "model" && picked.providerID && picked.modelID) {
      await workbenchController.selectModel({ providerID: picked.providerID, id: picked.modelID });
    }
  }

  const openSidebarDisposable = vscode.commands.registerCommand("codevista.openSidebar", async () => {
    await sidebarProvider?.reveal();
  });

  const openEditorPanelDisposable = vscode.commands.registerCommand("codevista.openEditorPanel", async () => {
    await openEditorPanel();
  });

  const inlineCommandDisposable = vscode.commands.registerCommand("codevista.inlineCommand", async () => {
    await runInlineEdit();
  });

  const newSessionDisposable = vscode.commands.registerCommand("codevista.newSession", async () => {
    await revealActiveWorkbench();
    await workbenchController.createSession();
  });

  const compactSessionDisposable = vscode.commands.registerCommand("codevista.compactSession", async () => {
    await revealActiveWorkbench();
    await workbenchController.compactSession();
  });

  const runGateDisposable = vscode.commands.registerCommand("codevista.runGate", async () => {
    await revealActiveWorkbench();
    workbenchController.openInspector("schedule");
    await workbenchController.runGate();
  });

  const toggleViewModeDisposable = vscode.commands.registerCommand("codevista.toggleViewMode", async () => {
    const current = workbenchController.getSnapshot().viewMode;
    const next: SidebarViewMode = current === "native" ? "webui" : "native";
    await vscode.workspace
      .getConfiguration("codevista")
      .update("sidebarViewMode", next, vscode.ConfigurationTarget.Global);
    await workbenchController.handleWebviewMessage({ type: "setViewMode", mode: next });
  });

  const showQuickMenuDisposable = vscode.commands.registerCommand(SHOW_QUICK_MENU_COMMAND, async () => {
    await showQuickMenu(workbenchController.getSnapshot(), {
      openSidebar: async () => {
        await sidebarProvider?.reveal();
      },
      openEditorPanel: async () => {
        await openEditorPanel();
      },
      runInlineEdit: async () => {
        await runInlineEdit();
      },
      runWorkflow: async () => {
        await runWorkflowCommand();
      },
      newChatSession: async () => {
        await revealActiveWorkbench();
        await workbenchController.createSession();
      },
      compactSession: async () => {
        await revealActiveWorkbench();
        await workbenchController.compactSession();
      },
      switchAgentOrModel: async () => {
        await pickAgentOrModel();
      },
      runSecretGate: async () => {
        await revealActiveWorkbench();
        workbenchController.openInspector("schedule");
        await workbenchController.runGate();
      },
      openCliTerminal: async () => {
        await vscode.commands.executeCommand("codevista.openTerminal");
      },
      restartLocalServer: async () => {
        await vscode.commands.executeCommand("codevista.restartServer");
      },
      openSettings: async () => {
        await vscode.commands.executeCommand("workbench.action.openSettings", "codevista");
      },
      signIn: async () => {
        await vscode.commands.executeCommand("codevista.signIn");
      },
      signOut: async () => {
        await vscode.commands.executeCommand("codevista.signOut");
      },
      accountStatus: async () => {
        await vscode.commands.executeCommand("codevista.accountStatus");
      },
    });
  });

  const runSymbolActionDisposable = vscode.commands.registerCommand(
    RUN_SYMBOL_ACTION_COMMAND,
    async (args?: SymbolActionCommandArgs) => {
      if (!args) {
        return;
      }
      const uri = vscode.Uri.parse(args.uri);
      const relative = vscode.workspace.asRelativePath(uri, false);
      const startLine = args.line + 1;
      const endLine = Math.max(startLine, args.endLine + 1);
      const ref = `@${relative}#${startLine}-${endLine}`;

      if (args.action === "refactor") {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: false });
        const lastLineIdx = Math.min(args.endLine, Math.max(0, doc.lineCount - 1));
        const range = new vscode.Range(
          new vscode.Position(Math.max(0, args.line), 0),
          new vscode.Position(lastLineIdx, doc.lineAt(lastLineIdx).text.length),
        );
        await runInlineEdit(
          `Refactor \`${args.symbolName}\` for clarity and maintainability while preserving exact behavior.`,
          range,
        );
        return;
      }

      const promptByAction: Record<"explain" | "tests" | "review", string> = {
        explain: `Explain \`${args.symbolName}\` in ${ref}: responsibility, inputs/outputs, and edge cases.`,
        tests: `/test Write focused unit tests for \`${args.symbolName}\` in ${ref} covering normal and edge cases.`,
        review: `/review Review \`${args.symbolName}\` in ${ref} for correctness, edge cases, readability, and security.`,
      };

      await revealActiveWorkbench();
      await workbenchController.sendToChat(promptByAction[args.action], { submit: true, focus: true });
    },
  );

  const handleDiagnosticAction = async (kind: "fix" | "explain", args?: DiagnosticQuickFixArgs): Promise<void> => {
    await runDiagnosticQuickFix(
      kind,
      args,
      (uri) => vscode.workspace.asRelativePath(uri, false),
      {
        isGatewayLocked: () => workbenchController.isGatewayLocked(),
        onSignInRequired: async () => {
          await vscode.commands.executeCommand("codevista.signIn");
        },
        sendPrompt: async (prompt) => {
          await revealActiveWorkbench();
          await workbenchController.sendToChat(prompt, { submit: true, focus: true });
        },
      },
    );
  };

  const fixDiagDisposable = vscode.commands.registerCommand(
    FIX_DIAGNOSTIC_COMMAND,
    async (args?: DiagnosticQuickFixArgs) => {
      await handleDiagnosticAction("fix", args);
    },
  );

  const explainDiagDisposable = vscode.commands.registerCommand(
    EXPLAIN_DIAGNOSTIC_COMMAND,
    async (args?: DiagnosticQuickFixArgs) => {
      await handleDiagnosticAction("explain", args);
    },
  );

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
      const config = getConfig();
      if (config.defaultMode !== "terminal" && hasWorkbenchSurface()) {
        const payload = buildSelectionPayload(uri);
        if (!payload) {
          vscode.window.showInformationMessage(
            vscode.l10n.t("Select a file inside the current workspace to add its reference."),
          );
          return;
        }
        workbenchController.pushComposerContext("selection", payload.text, payload.source, payload.attachment);
        await revealActiveWorkbench();
        return;
      }
      await bridge?.sendSelection(uri);
    },
  );

  const sendDiagnosticsDisposable = vscode.commands.registerCommand(
    "codevista.sendDiagnostics",
    async () => {
      const config = getConfig();
      if (config.defaultMode !== "terminal" && hasWorkbenchSurface()) {
        const payload = buildDiagnosticsPayload("auto");
        if (!payload.text) {
          vscode.window.showInformationMessage(
            vscode.l10n.t("No errors or warnings found to send to CodeVista."),
          );
          return;
        }
        workbenchController.pushComposerContext("diagnostics", payload.text, payload.source, payload.attachment);
        await revealActiveWorkbench();
        return;
      }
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

  const openGlobalConfigDisposable = vscode.commands.registerCommand("codevista.openGlobalConfig", async () => {
    const config = getConfig();
    const paths = getCodeVistaPaths();
    const init = ensureDefaultDirectoriesAndConfig(paths, { locale: resolveLocale(config.locale) });
    if (init.error) {
      vscode.window.showErrorMessage(vscode.l10n.t("Unable to prepare global config: {0}", init.error));
      return;
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(init.configPath));
    await vscode.window.showTextDocument(doc, { preview: false });
  });

  const installCliToPathDisposable = vscode.commands.registerCommand("codevista.installCliToPath", async () => {
    const binaryPath = await requireBinaryPath();
    if (!binaryPath) {
      return;
    }
    const paths = getCodeVistaPaths();
    let shimResult = installCliShim(binaryPath, paths, { extensionPath: context.extensionPath });

    if (shimResult.status === "skipped-existing-custom") {
      const replaceLabel = vscode.l10n.t("Replace Existing File");
      const choice = await vscode.window.showWarningMessage(
        vscode.l10n.t(
          "A custom file already exists at {0}. Replace it with a CodeVista symlink?",
          paths.shimPath,
        ),
        replaceLabel,
      );
      if (choice === replaceLabel) {
        shimResult = installCliShim(binaryPath, paths, { extensionPath: context.extensionPath, force: true });
      }
    }

    if (shimResult.status === "error" || shimResult.status === "rejected-unsafe-path") {
      vscode.window.showErrorMessage(
        vscode.l10n.t("Failed to install CLI shim: {0}", shimResult.message ?? shimResult.status),
      );
      return;
    }

    applyEnvironmentBootstrap("installCliToPath");
    const profile = detectShellProfilePath();
    const profileTarget = profile.profilePath ?? "User PATH";
    const addProfileLabel = vscode.l10n.t("Add to {0}", profileTarget);
    const doneChoice = await vscode.window.showInformationMessage(
      vscode.l10n.t(
        "CodeVista CLI shim ready at {0} ({1}). Also add {2} to your external shell PATH?",
        paths.shimPath,
        shimResult.status,
        paths.shimDir,
      ),
      addProfileLabel,
    );
    if (doneChoice !== addProfileLabel) {
      return;
    }

    const appended = appendShimDirToShellProfile(paths.shimDir, { profilePath: profile.profilePath });
    if (appended.status === "added") {
      vscode.window.showInformationMessage(
        vscode.l10n.t(
          "Added {0} to {1}. Restart your external terminal to use `codevista`.",
          paths.shimDir,
          appended.profilePath ?? profileTarget,
        ),
      );
      return;
    }
    if (appended.status === "already-configured") {
      vscode.window.showInformationMessage(
        vscode.l10n.t("{0} is already configured in {1}.", paths.shimDir, appended.profilePath ?? profileTarget),
      );
      return;
    }
    vscode.window.showErrorMessage(
      vscode.l10n.t("Could not update shell profile: {0}", appended.message ?? "unknown"),
    );
  });

  const verifyEnvironmentDisposable = vscode.commands.registerCommand("codevista.verifyEnvironment", async () => {
    const config = getConfig();
    const binaryPath = resolveBinaryPath(config, context.extensionPath);
    const report = bootstrapEnvironment({
      binaryPath,
      extensionPath: context.extensionPath,
      locale: resolveLocale(config.locale),
      autoInstallShim: config.autoInstallCliShim !== false,
    });
    if (config.autoConfigureEnvironment !== false) {
      applyEnvironmentBootstrap("verify");
    }

    let versionText = "not found";
    if (report.binaryPath) {
      try {
        versionText = execFileSync(report.binaryPath, ["--version"], {
          encoding: "utf8",
          timeout: 5_000,
          stdio: ["ignore", "pipe", "pipe"],
        }).trim();
      } catch (error) {
        versionText = `error: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    const source = getBinarySource(report.binaryPath, context.extensionPath, config.binaryPath);
    outputChannel.appendLine("=== CodeVista Environment Verification ===");
    outputChannel.appendLine(`CLI binary : ${report.binaryPath ?? "MISSING"} (source: ${source})`);
    outputChannel.appendLine(`CLI version: ${versionText}`);
    outputChannel.appendLine(`Bundled PTY: ${report.bundledPtyPath ?? "embedded/fallback"}`);
    outputChannel.appendLine(`CLI shim   : ${report.paths.shimPath} (${report.shimStatus ?? "disabled"})`);
    outputChannel.appendLine(`VS Code PATH: ${report.terminalPathDir ?? "not injected"}`);
    outputChannel.appendLine(`Shell PATH : ${report.shimOnProcessPath ? "present" : "not on process PATH"}`);
    outputChannel.appendLine(`Config file: ${report.paths.activeConfigFile}${report.createdConfig ? " (created)" : ""}`);
    outputChannel.appendLine(`Data dir   : ${report.paths.dataDir}`);
    outputChannel.appendLine(`State dir  : ${report.paths.stateDir}`);
    outputChannel.appendLine(`Plan dir   : ${report.paths.planDir}`);
    if (report.errors.length > 0) {
      outputChannel.appendLine(`Warnings   : ${report.errors.join("; ")}`);
    }

    const openConfigLabel = vscode.l10n.t("Open Global Config");
    const installPathLabel = vscode.l10n.t("Add to Shell PATH");
    const viewLogLabel = vscode.l10n.t("View Output");
    const buttons = report.shimOnProcessPath
      ? [openConfigLabel, viewLogLabel]
      : [openConfigLabel, installPathLabel, viewLogLabel];

    const summary = report.binaryPath
      ? vscode.l10n.t("CodeVista ready: {0} ({1}). Config: {2}", versionText, source, report.paths.activeConfigFile)
      : vscode.l10n.t(
          'CodeVista binary not found. Install the CodeVista CLI or set "codevista.binaryPath" in settings.',
        );

    const choice = report.binaryPath
      ? await vscode.window.showInformationMessage(summary, ...buttons)
      : await vscode.window.showWarningMessage(summary, ...buttons);

    if (choice === openConfigLabel) {
      await vscode.commands.executeCommand("codevista.openGlobalConfig");
    } else if (choice === installPathLabel) {
      await vscode.commands.executeCommand("codevista.installCliToPath");
    } else if (choice === viewLogLabel) {
      outputChannel.show(true);
    }
  });

  const signInDisposable = vscode.commands.registerCommand("codevista.signIn", async () => {
    const serverStatus = await serverManager.ensureStarted();
    if (serverStatus.status !== "ready") {
      vscode.window.showErrorMessage(
        vscode.l10n.t(
          "CodeVista server is not ready: {0}",
          serverStatus.message ?? serverStatus.errorCode ?? serverStatus.status,
        ),
      );
      return;
    }

    const gateway = await workbenchController.refreshGatewayStatus(false);
    if (!gateway?.configured) {
      const openConfigLabel = vscode.l10n.t("Open Global Config");
      const choice = await vscode.window.showInformationMessage(
        vscode.l10n.t("CodeVista Gateway is not configured in codevista.json."),
        openConfigLabel,
      );
      if (choice === openConfigLabel) {
        await vscode.commands.executeCommand("codevista.openGlobalConfig");
      }
      return;
    }

    if (gateway.authenticated) {
      const statusLabel = vscode.l10n.t("Account Status");
      const choice = await vscode.window.showInformationMessage(
        vscode.l10n.t(
          "Already signed in to CodeVista Gateway as {0}.",
          gateway.user?.email ?? vscode.l10n.t("Signed in"),
        ),
        statusLabel,
      );
      if (choice === statusLabel) {
        await vscode.commands.executeCommand("codevista.accountStatus");
      }
      return;
    }

    let mode: "browser" | "device" = "browser";
    if (gateway.allowDeviceFlow !== false) {
      interface AuthMethodPick extends vscode.QuickPickItem {
        readonly mode: "browser" | "device";
      }
      const picked = await vscode.window.showQuickPick<AuthMethodPick>(
        [
          {
            label: `$(globe) ${vscode.l10n.t("Sign In via Browser")}`,
            description: vscode.l10n.t("Open your browser to sign in with OAuth (PKCE)"),
            mode: "browser",
          },
          {
            label: `$(key) ${vscode.l10n.t("Sign In with Device Code")}`,
            description: vscode.l10n.t("Get a one-time code for headless or remote environments"),
            mode: "device",
          },
        ],
        {
          title: vscode.l10n.t("CodeVista: Sign In"),
          placeHolder: vscode.l10n.t("Choose how to sign in to CodeVista Gateway"),
        },
      );
      if (!picked) {
        return;
      }
      mode = picked.mode;
    }

    await revealActiveWorkbench();
    await workbenchController.startGatewaySignIn(mode);
  });

  const signOutDisposable = vscode.commands.registerCommand("codevista.signOut", async () => {
    const serverStatus = await serverManager.ensureStarted();
    if (serverStatus.status !== "ready") {
      vscode.window.showErrorMessage(
        vscode.l10n.t(
          "CodeVista server is not ready: {0}",
          serverStatus.message ?? serverStatus.errorCode ?? serverStatus.status,
        ),
      );
      return;
    }

    const gateway = await workbenchController.refreshGatewayStatus(false);
    if (!gateway?.configured || !gateway.authenticated) {
      vscode.window.showInformationMessage(vscode.l10n.t("Not currently signed in to CodeVista Gateway."));
      return;
    }

    await workbenchController.signOutGateway();
    vscode.window.showInformationMessage(vscode.l10n.t("Signed out of CodeVista Gateway."));
  });

  const accountStatusDisposable = vscode.commands.registerCommand("codevista.accountStatus", async () => {
    const serverStatus = await serverManager.ensureStarted();
    if (serverStatus.status !== "ready") {
      vscode.window.showErrorMessage(
        vscode.l10n.t(
          "CodeVista server is not ready: {0}",
          serverStatus.message ?? serverStatus.errorCode ?? serverStatus.status,
        ),
      );
      return;
    }

    const gateway = await workbenchController.refreshGatewayStatus(true);
    if (!gateway || !gateway.configured) {
      vscode.window.showInformationMessage(vscode.l10n.t("CodeVista Gateway is not configured in codevista.json."));
      return;
    }

    const endpoint = gateway.brokerBaseUrl ?? gateway.apiBaseUrl ?? "-";
    const detailLines: string[] = [];
    if (gateway.user?.email) {
      detailLines.push(vscode.l10n.t("Email: {0}", gateway.user.email));
    }
    if (gateway.user?.name) {
      detailLines.push(vscode.l10n.t("Name: {0}", gateway.user.name));
    }
    if (gateway.user?.team) {
      detailLines.push(vscode.l10n.t("Team: {0}", gateway.user.team));
    }
    if (gateway.user?.role) {
      detailLines.push(vscode.l10n.t("Role: {0}", gateway.user.role));
    }
    detailLines.push(vscode.l10n.t("Gateway: {0}", endpoint));
    if (gateway.expiresAt && gateway.expiresAt > 0) {
      detailLines.push(vscode.l10n.t("Expires: {0}", new Date(gateway.expiresAt).toLocaleString()));
    }
    if (gateway.spendUsd !== undefined && gateway.spendUsd !== null) {
      const spendText = `$${gateway.spendUsd.toFixed(2)}`;
      const budgetText =
        gateway.maxBudgetUsd !== undefined && gateway.maxBudgetUsd !== null
          ? `$${gateway.maxBudgetUsd.toFixed(2)}`
          : vscode.l10n.t("Unlimited");
      detailLines.push(vscode.l10n.t("Spend / Budget: {0} / {1}", spendText, budgetText));
    } else if (gateway.maxBudgetUsd !== undefined && gateway.maxBudgetUsd !== null) {
      detailLines.push(vscode.l10n.t("Budget: {0}", `$${gateway.maxBudgetUsd.toFixed(2)}`));
    }
    const modelsText = gateway.models.length > 0 ? gateway.models.join(", ") : vscode.l10n.t("None");
    detailLines.push(vscode.l10n.t("Models: {0}", modelsText));
    if (!gateway.authenticated && gateway.reason) {
      detailLines.push(vscode.l10n.t("Status: {0}", gateway.reason));
    }

    const headline = gateway.authenticated
      ? vscode.l10n.t("CodeVista Account: {0}", gateway.user?.email ?? vscode.l10n.t("Signed in"))
      : vscode.l10n.t("CodeVista Gateway: Sign In Required");
    const actionLabel = gateway.authenticated ? vscode.l10n.t("Sign Out") : vscode.l10n.t("Sign In");
    const choice = await vscode.window.showInformationMessage(
      headline,
      { modal: true, detail: detailLines.join("\n") },
      actionLabel,
    );
    if (choice === actionLabel) {
      await vscode.commands.executeCommand(gateway.authenticated ? "codevista.signOut" : "codevista.signIn");
    }
  });

  context.subscriptions.push(
    outputChannel,
    serverManager,
    workbenchController,
    diffProvider,
    diffRegistration,
    sidebarProvider,
    sidebarRegistration,
    editorPanel,
    statusBar,
    { dispose: () => statusBarSub.dispose() },
    { dispose: () => gatewayStatusSub.dispose() },
    codeLensProvider,
    codeLensRegistration,
    codeActionRegistration,
    diagListener,
    tabsListener,
    {
      dispose: () => {
        if (workspaceCountersTimer) {
          clearTimeout(workspaceCountersTimer);
          workspaceCountersTimer = undefined;
        }
      },
    },
    configListener,
    openSidebarDisposable,
    openEditorPanelDisposable,
    inlineCommandDisposable,
    newSessionDisposable,
    compactSessionDisposable,
    runGateDisposable,
    toggleViewModeDisposable,
    showQuickMenuDisposable,
    runSymbolActionDisposable,
    fixDiagDisposable,
    explainDiagDisposable,
    openNewTerminalDisposable,
    openTerminalDisposable,
    addFilepathDisposable,
    sendDiagnosticsDisposable,
    restartServerDisposable,
    openDiffDisposable,
    startAcpDisposable,
    runWorkflowDisposable,
    openGlobalConfigDisposable,
    installCliToPathDisposable,
    verifyEnvironmentDisposable,
    signInDisposable,
    signOutDisposable,
    accountStatusDisposable,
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
      env: buildTerminalEnv(config, vscode.env.language, context.extensionPath),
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
      env: buildTerminalEnv(config, vscode.env.language, context.extensionPath),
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
    const config = getConfig();

    if (config.defaultMode !== "terminal" && (hasWorkbenchSurface() || serverManager.getStatus().status === "ready")) {
      await revealActiveWorkbench();
      await workbenchController.sendToChat(formatted, { submit: true, focus: true });
      return;
    }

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
