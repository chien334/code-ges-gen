import * as vscode from "vscode";
import type { WorkbenchSnapshot } from "./workbench-types.js";

export const SHOW_QUICK_MENU_COMMAND = "codevista.showQuickMenu";
export const SIGN_IN_COMMAND = "codevista.signIn";

export interface FormattedStatusBar {
  readonly text: string;
  readonly tooltip: string;
  readonly severity: "normal" | "warning" | "error";
  readonly command: string;
}

export interface QuickMenuHandlers {
  readonly openSidebar: () => Promise<void> | void;
  readonly openEditorPanel: () => Promise<void> | void;
  readonly runInlineEdit: () => Promise<void> | void;
  readonly runWorkflow: () => Promise<void> | void;
  readonly newChatSession: () => Promise<void> | void;
  readonly compactSession: () => Promise<void> | void;
  readonly switchAgentOrModel: () => Promise<void> | void;
  readonly runSecretGate: () => Promise<void> | void;
  readonly openCliTerminal: () => Promise<void> | void;
  readonly restartLocalServer: () => Promise<void> | void;
  readonly openSettings: () => Promise<void> | void;
  readonly signIn?: () => Promise<void> | void;
  readonly signOut?: () => Promise<void> | void;
  readonly accountStatus?: () => Promise<void> | void;
}

function getShortModelName(snapshot: WorkbenchSnapshot): string | undefined {
  const activeId = snapshot.activeModel?.id?.trim();
  if (!activeId) {
    return undefined;
  }
  const slashIndex = activeId.lastIndexOf("/");
  const short = slashIndex >= 0 ? activeId.slice(slashIndex + 1) : activeId;
  if (short.length <= 28) {
    return short;
  }
  return `${short.slice(0, 25)}...`;
}

function getActiveSessionTokens(snapshot: WorkbenchSnapshot): number | undefined {
  if (!snapshot.activeSessionId) {
    return undefined;
  }
  const active = snapshot.sessions.find((session) => session.id === snapshot.activeSessionId);
  if (!active?.tokens) {
    return undefined;
  }
  return (
    active.tokens.input +
    active.tokens.output +
    active.tokens.reasoning +
    active.tokens.cacheRead +
    active.tokens.cacheWrite
  );
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(1)}k`;
  }
  return String(tokens);
}

export function formatContextPercent(snapshot: WorkbenchSnapshot): number | undefined {
  const totalTokens = getActiveSessionTokens(snapshot);
  if (totalTokens === undefined || !snapshot.activeModel) {
    return undefined;
  }
  const matched = snapshot.models.find(
    (model) =>
      model.modelID === snapshot.activeModel?.id && model.providerID === snapshot.activeModel?.providerID,
  );
  const limit = matched?.contextLimit;
  if (!limit || limit <= 0) {
    return undefined;
  }
  return Math.min(999, Math.round((totalTokens / limit) * 100));
}

export function formatStatusBarText(snapshot: WorkbenchSnapshot): FormattedStatusBar {
  if (snapshot.server.status === "ready" && snapshot.gateway?.requireAuth && !snapshot.gateway.authenticated) {
    const endpoint = snapshot.gateway.brokerBaseUrl ?? snapshot.gateway.apiBaseUrl;
    const reason = snapshot.gateway.reason;
    const reasonText =
      reason === "expired"
        ? vscode.l10n.t("Session expired. Sign in again.")
        : reason === "revoked"
          ? vscode.l10n.t("Session revoked. Sign in again.")
          : reason === "unreachable"
            ? vscode.l10n.t("CodeVista Gateway is unreachable.")
            : vscode.l10n.t("Sign in required to use CodeVista Gateway.");
    const lockedTooltip: string[] = [
      vscode.l10n.t("CodeVista Server: {0}", snapshot.server.status),
      reasonText,
    ];
    if (endpoint) {
      lockedTooltip.push(vscode.l10n.t("Gateway: {0}", endpoint));
    }
    lockedTooltip.push(vscode.l10n.t("Click to sign in to CodeVista Gateway"));
    return {
      text: `$(lock) ${vscode.l10n.t("CodeVista: Sign In")}`,
      tooltip: lockedTooltip.join("\n"),
      severity: "warning",
      command: SIGN_IN_COMMAND,
    };
  }

  const shortModel = getShortModelName(snapshot);
  const totalTokens = getActiveSessionTokens(snapshot);
  const pct = formatContextPercent(snapshot);
  const modelSegment = shortModel ? ` · ${shortModel}` : "";
  const pctSegment = pct !== undefined ? ` (${pct}%)` : "";

  let icon = "$(sparkle)";
  let severity: FormattedStatusBar["severity"] = "normal";

  if (snapshot.server.status === "starting") {
    icon = "$(sync~spin)";
  } else if (snapshot.server.status === "error") {
    icon = "$(warning)";
    severity = "error";
  } else if (snapshot.server.status === "stopped") {
    icon = "$(circle-slash)";
  } else if (snapshot.running) {
    icon = "$(sync~spin)";
  } else if (snapshot.permissions.length > 0 || snapshot.forms.length > 0) {
    icon = "$(warning)";
    severity = "warning";
  }

  const text = `${icon} CodeVista${modelSegment}${pctSegment}`;

  const tooltipLines: string[] = [
    vscode.l10n.t("CodeVista Server: {0}", snapshot.server.status),
    vscode.l10n.t("Agent: {0}", snapshot.activeAgent),
  ];
  if (snapshot.gateway?.configured && snapshot.gateway.authenticated) {
    const accountLabel = snapshot.gateway.user?.email ?? vscode.l10n.t("Signed in");
    tooltipLines.push(vscode.l10n.t("Account: {0}", accountLabel));
  }
  if (shortModel) {
    tooltipLines.push(vscode.l10n.t("Model: {0}", `${snapshot.activeModel?.providerID}/${snapshot.activeModel?.id}`));
  }
  if (totalTokens !== undefined && pct !== undefined) {
    tooltipLines.push(vscode.l10n.t("Context usage: {0} tokens ({1}%)", formatCompactTokens(totalTokens), pct));
  } else if (pct !== undefined) {
    tooltipLines.push(vscode.l10n.t("Context usage: {0}%", pct));
  }
  tooltipLines.push(vscode.l10n.t("Active diagnostics: {0}", snapshot.activeDiagnosticsCount));
  if (snapshot.permissions.length > 0) {
    tooltipLines.push(vscode.l10n.t("Pending approvals: {0}", snapshot.permissions.length));
  }
  tooltipLines.push(vscode.l10n.t("Click for CodeVista quick actions"));

  return {
    text,
    tooltip: tooltipLines.join("\n"),
    severity,
    command: SHOW_QUICK_MENU_COMMAND,
  };
}

export class CodeVistaStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor(initialSnapshot?: WorkbenchSnapshot) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = SHOW_QUICK_MENU_COMMAND;
    if (initialSnapshot) {
      this.update(initialSnapshot);
    } else {
      this.item.text = "$(sparkle) CodeVista";
      this.item.tooltip = vscode.l10n.t("Click for CodeVista quick actions");
    }
    this.item.show();
  }

  public update(snapshot: WorkbenchSnapshot): void {
    const formatted = formatStatusBarText(snapshot);
    this.item.text = formatted.text;
    this.item.tooltip = formatted.tooltip;
    this.item.command = formatted.command;
    if (formatted.severity === "error") {
      this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
      return;
    }
    if (formatted.severity === "warning") {
      this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
      return;
    }
    this.item.backgroundColor = undefined;
  }

  public dispose(): void {
    this.item.dispose();
  }
}

interface QuickMenuItem extends vscode.QuickPickItem {
  readonly run?: () => Promise<void> | void;
}

export async function showQuickMenu(snapshot: WorkbenchSnapshot, handlers: QuickMenuHandlers): Promise<void> {
  const inlineShortcut = process.platform === "darwin" ? "Cmd+I" : "Ctrl+I";
  const modelDetail = snapshot.activeModel
    ? `${snapshot.activeModel.providerID}/${snapshot.activeModel.id}`
    : vscode.l10n.t("none selected");

  const items: QuickMenuItem[] = [
    { kind: vscode.QuickPickItemKind.Separator, label: vscode.l10n.t("Views & Editor") },
    {
      label: `$(sidebar-expand) ${vscode.l10n.t("Open Sidebar")}`,
      description: vscode.l10n.t("Show CodeVista Agent in the sidebar"),
      run: handlers.openSidebar,
    },
    {
      label: `$(layout) ${vscode.l10n.t("Open Full Editor Tab")}`,
      description: vscode.l10n.t("Open CodeVista Agent as a full editor tab"),
      run: handlers.openEditorPanel,
    },
    {
      label: `$(wand) ${vscode.l10n.t("Inline Command ({0})", inlineShortcut)}`,
      description: vscode.l10n.t("Edit selection or generate code at cursor"),
      run: handlers.runInlineEdit,
    },
    { kind: vscode.QuickPickItemKind.Separator, label: vscode.l10n.t("Workflow & Session") },
    {
      label: `$(play) ${vscode.l10n.t("Run Workflow...")}`,
      description: vscode.l10n.t("Launch SDLC pipelines or slash workflows"),
      run: handlers.runWorkflow,
    },
    {
      label: `$(add) ${vscode.l10n.t("New Chat Session")}`,
      description: vscode.l10n.t("Start a fresh CodeVista conversation"),
      run: handlers.newChatSession,
    },
    {
      label: `$(archive) ${vscode.l10n.t("Compact Session")}`,
      description: vscode.l10n.t("Summarize current conversation context"),
      run: handlers.compactSession,
    },
    {
      label: `$(hubot) ${vscode.l10n.t("Switch Agent / Model")}`,
      description: `${snapshot.activeAgent} · ${modelDetail}`,
      run: handlers.switchAgentOrModel,
    },
    {
      label: `$(shield) ${vscode.l10n.t("Run Secret Gate")}`,
      description: vscode.l10n.t("Scan staged diff for exposed secrets"),
      run: handlers.runSecretGate,
    },
    { kind: vscode.QuickPickItemKind.Separator, label: vscode.l10n.t("Runtime & Settings") },
    {
      label: `$(terminal) ${vscode.l10n.t("Open CLI Terminal")}`,
      description: vscode.l10n.t("Launch interactive CodeVista TUI"),
      run: handlers.openCliTerminal,
    },
    {
      label: `$(refresh) ${vscode.l10n.t("Restart Local Server")}`,
      description: vscode.l10n.t("Status: {0}", snapshot.server.status),
      run: handlers.restartLocalServer,
    },
    {
      label: `$(gear) ${vscode.l10n.t("Open Settings")}`,
      description: vscode.l10n.t("Configure CodeVista local providers and features"),
      run: handlers.openSettings,
    },
  ];

  if (snapshot.gateway?.configured) {
    items.push({ kind: vscode.QuickPickItemKind.Separator, label: vscode.l10n.t("Account") });
    if (snapshot.gateway.authenticated) {
      items.push({
        label: `$(account) ${vscode.l10n.t("Account Status")}`,
        description: snapshot.gateway.user?.email ?? vscode.l10n.t("Signed in"),
        run: handlers.accountStatus,
      });
      items.push({
        label: `$(sign-out) ${vscode.l10n.t("Sign Out")}`,
        description: vscode.l10n.t("Sign out of CodeVista Gateway"),
        run: handlers.signOut,
      });
    } else {
      items.push({
        label: `$(sign-in) ${vscode.l10n.t("Sign In")}`,
        description:
          snapshot.gateway.brokerBaseUrl ??
          snapshot.gateway.apiBaseUrl ??
          vscode.l10n.t("Sign in to CodeVista Gateway"),
        run: handlers.signIn,
      });
    }
  }

  const picked = await vscode.window.showQuickPick(items, {
    title: vscode.l10n.t("CodeVista Quick Menu"),
    placeHolder: vscode.l10n.t("Select a CodeVista action"),
    matchOnDescription: true,
  });

  if (picked?.run) {
    await picked.run();
  }
}
