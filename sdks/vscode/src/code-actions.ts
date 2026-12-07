import * as vscode from "vscode";

export type DiagnosticActionKind = "fix" | "explain";

export interface DiagnosticSummaryItem {
  readonly message: string;
  readonly severity: "error" | "warning";
  readonly line: number;
  readonly column: number;
  readonly source?: string;
  readonly code?: string;
}

export interface DiagnosticQuickFixArgs {
  readonly uri: string;
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
  readonly diagnostics: readonly DiagnosticSummaryItem[];
}

export const FIX_DIAGNOSTIC_COMMAND = "codevista.fixDiagnostic";
export const EXPLAIN_DIAGNOSTIC_COMMAND = "codevista.explainDiagnostic";

export function formatDiagnosticPrompt(
  kind: DiagnosticActionKind,
  relativePath: string,
  line: number,
  message: string,
  code?: string,
): string {
  const normalizedPath = relativePath.replace(/\\/g, "/");
  const safeLine = Math.max(1, Math.floor(line));
  const trimmedCode = code?.trim();
  const codeSuffix = trimmedCode ? ` [${trimmedCode}]` : "";
  const location = `@${normalizedPath}#${safeLine}`;
  const cleanMessage = message.replace(/\r?\n+/g, " ").trim();
  if (kind === "fix") {
    return `Fix the diagnostic at ${location}${codeSuffix}: ${cleanMessage}`;
  }
  return `Explain why the diagnostic occurs at ${location}${codeSuffix} and how to resolve it: ${cleanMessage}`;
}

function normalizeDiagnosticCode(code: vscode.Diagnostic["code"]): string | undefined {
  if (typeof code === "string" || typeof code === "number") {
    return String(code);
  }
  if (code && typeof code === "object" && "value" in code) {
    return String(code.value);
  }
  return undefined;
}

export interface DiagnosticQuickFixDeps {
  readonly isGatewayLocked?: () => boolean;
  readonly onSignInRequired?: () => Promise<void> | void;
  readonly sendPrompt: (prompt: string) => Promise<void>;
}

export async function runDiagnosticQuickFix(
  kind: DiagnosticActionKind,
  args: DiagnosticQuickFixArgs | undefined,
  resolveRelativePath: (uri: vscode.Uri) => string,
  deps: DiagnosticQuickFixDeps,
): Promise<void> {
  if (!args || args.diagnostics.length === 0) {
    return;
  }
  if (deps.isGatewayLocked?.()) {
    const signInLabel = vscode.l10n.t("Sign In");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t("Sign in to CodeVista Gateway before running AI quick fixes."),
      signInLabel,
    );
    if (choice === signInLabel) {
      if (deps.onSignInRequired) {
        await deps.onSignInRequired();
      } else {
        await vscode.commands.executeCommand("codevista.signIn");
      }
    }
    return;
  }
  const uri = vscode.Uri.parse(args.uri);
  const relative = resolveRelativePath(uri);
  const lines = args.diagnostics.map((item) =>
    formatDiagnosticPrompt(kind, relative, item.line, item.message, item.code),
  );
  await deps.sendPrompt(lines.join("\n"));
}

export class CodeVistaCodeActionProvider implements vscode.CodeActionProvider {
  public static readonly providedCodeActionKinds = vscode.CodeActionKind ? [vscode.CodeActionKind.QuickFix] : [];

  private readonly isEnabled: () => boolean;

  constructor(options: { readonly isEnabled: () => boolean; readonly isGatewayLocked?: () => boolean }) {
    this.isEnabled = options.isEnabled;
  }

  public provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
    token: vscode.CancellationToken,
  ): vscode.CodeAction[] {
    if (
      token.isCancellationRequested ||
      !this.isEnabled() ||
      (document.uri.scheme !== "file" && document.uri.scheme !== "untitled")
    ) {
      return [];
    }

    const relevant = context.diagnostics.filter(
      (diag) => diag.severity === vscode.DiagnosticSeverity.Error || diag.severity === vscode.DiagnosticSeverity.Warning,
    );
    if (relevant.length === 0) {
      return [];
    }

    const summaries: DiagnosticSummaryItem[] = relevant.map((diag) => ({
      message: diag.message,
      severity: diag.severity === vscode.DiagnosticSeverity.Error ? "error" : "warning",
      line: diag.range.start.line + 1,
      column: diag.range.start.character + 1,
      source: diag.source,
      code: normalizeDiagnosticCode(diag.code),
    }));

    const args: DiagnosticQuickFixArgs = {
      uri: document.uri.toString(),
      startLine: range.start.line,
      startCharacter: range.start.character,
      endLine: range.end.line,
      endCharacter: range.end.character,
      diagnostics: summaries,
    };

    const fixAction = new vscode.CodeAction(
      vscode.l10n.t("CodeVista: Fix with AI"),
      vscode.CodeActionKind.QuickFix,
    );
    fixAction.diagnostics = [...relevant];
    fixAction.command = {
      title: vscode.l10n.t("CodeVista: Fix with AI"),
      command: FIX_DIAGNOSTIC_COMMAND,
      arguments: [args],
    };

    const explainAction = new vscode.CodeAction(
      vscode.l10n.t("CodeVista: Explain error"),
      vscode.CodeActionKind.QuickFix,
    );
    explainAction.diagnostics = [...relevant];
    explainAction.command = {
      title: vscode.l10n.t("CodeVista: Explain error"),
      command: EXPLAIN_DIAGNOSTIC_COMMAND,
      arguments: [args],
    };

    return [fixAction, explainAction];
  }
}
