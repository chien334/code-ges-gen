import * as vscode from "vscode";
import { buildCliArgs, buildTerminalEnv, formatShellCommand, resolveBinaryPath } from "./binary.js";
import { getConfig } from "./config.js";

export const TERMINAL_NAME = "CodeVista";

export function deactivate() {}

export function activate(context: vscode.ExtensionContext) {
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
      const fileRef = getFileReference(uri);
      if (!fileRef) {
        vscode.window.showInformationMessage(
          vscode.l10n.t("Select a file inside the current workspace to add its reference."),
        );
        return;
      }

      const terminal = findCodeVistaTerminal();
      if (!terminal) {
        const openLabel = vscode.l10n.t("Open CodeVista");
        const choice = await vscode.window.showWarningMessage(
          vscode.l10n.t("No active CodeVista terminal found. Open CodeVista first."),
          openLabel,
        );
        if (choice === openLabel) {
          await openTerminal();
        }
        return;
      }

      terminal.sendText(fileRef, false);
      terminal.show();
    },
  );

  context.subscriptions.push(openNewTerminalDisposable, openTerminalDisposable, addFilepathDisposable);

  async function openTerminal() {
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
