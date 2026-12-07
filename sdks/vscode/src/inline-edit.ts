import * as path from "node:path";
import * as vscode from "vscode";
import type { ResolvedLocale } from "./config.js";
import type { DiffRequest, OpenedDiff } from "./diff.js";

export interface InlineEditPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly instruction: string;
}

export interface InlineEditPromptInput {
  readonly instruction: string;
  readonly filePath: string;
  readonly languageId: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly selectedText: string;
  readonly prefixContext: string;
  readonly suffixContext: string;
  readonly mode: "edit" | "generate";
  readonly locale?: ResolvedLocale;
}

export interface InlineEditDeps {
  readonly getLocale: () => ResolvedLocale;
  readonly runInlinePrompt: (prompt: string, signal: AbortSignal) => Promise<string>;
  readonly openDiff: (request: DiffRequest) => Promise<OpenedDiff | void>;
  readonly sendToChat: (prompt: string) => Promise<void>;
  readonly releaseDiffUri?: (uri: vscode.Uri) => void;
  readonly isGatewayLocked?: () => boolean;
  readonly onSignInRequired?: () => Promise<void> | void;
}

const MAX_CONTEXT_LINES = 40;

export function getInlineEditPresets(): readonly InlineEditPreset[] {
  return [
    {
      id: "refactor",
      label: vscode.l10n.t("Refactor"),
      description: vscode.l10n.t("Improve clarity and structure while keeping behavior unchanged"),
      instruction: "Refactor the code for clarity, maintainability, and shallow nesting while preserving exact behavior.",
    },
    {
      id: "fix-bugs",
      label: vscode.l10n.t("Fix bugs"),
      description: vscode.l10n.t("Identify and fix edge cases or logic defects"),
      instruction: "Fix any bugs, edge cases, or incorrect error handling in this code.",
    },
    {
      id: "add-types",
      label: vscode.l10n.t("Add types"),
      description: vscode.l10n.t("Strengthen static type annotations and remove unsafe casts"),
      instruction: "Add accurate, strict type annotations and replace any weak or implicit types.",
    },
    {
      id: "add-docs",
      label: vscode.l10n.t("Add JSDoc / comments"),
      description: vscode.l10n.t("Add concise docstrings and comments explaining non-obvious logic"),
      instruction: "Add concise docstrings and brief comments explaining why for non-obvious behavior.",
    },
    {
      id: "write-tests",
      label: vscode.l10n.t("Write unit tests"),
      description: vscode.l10n.t("Generate unit tests covering normal and edge cases"),
      instruction: "Write focused unit tests covering expected behavior and key edge cases.",
    },
    {
      id: "optimize",
      label: vscode.l10n.t("Optimize"),
      description: vscode.l10n.t("Reduce unnecessary allocations, complexity, or redundant work"),
      instruction: "Optimize performance and remove redundant work without changing semantics or readability.",
    },
  ];
}

export function buildInlineEditPrompt(input: InlineEditPromptInput): string {
  const modeHeader =
    input.mode === "edit"
      ? `Edit ONLY lines ${input.startLine}-${input.endLine} in ${input.filePath} (${input.languageId}).`
      : `Generate code to insert at line ${input.startLine} in ${input.filePath} (${input.languageId}).`;

  const sections: string[] = [
    modeHeader,
    "Return ONLY the resulting replacement code. Do not include explanations or commentary.",
    "Preserve the surrounding indentation and coding conventions.",
    "",
    `Instruction: ${input.instruction.trim()}`,
  ];

  if (input.locale === "vi") {
    sections.push("Note: Keep code identifiers unchanged; if adding new comments or docstrings, write them concisely in Vietnamese unless code style dictates English.");
  }

  if (input.prefixContext.length > 0) {
    sections.push("", "Context before target:", "```" + input.languageId, input.prefixContext, "```");
  }

  if (input.mode === "edit") {
    sections.push("", "Target selection to replace:", "```" + input.languageId, input.selectedText, "```");
  }

  if (input.suffixContext.length > 0) {
    sections.push("", "Context after target:", "```" + input.languageId, input.suffixContext, "```");
  }

  return sections.join("\n");
}

export function extractCodeFromResponse(raw: string, languageId?: string): string {
  if (raw.trim().length === 0) {
    throw new Error(vscode.l10n.t("Model returned an empty inline edit response."));
  }

  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const firstNonEmpty = lines.findIndex((line) => line.trim().length > 0);
  const lastNonEmpty = findLastNonEmptyLine(lines);

  if (firstNonEmpty >= 0 && lastNonEmpty > firstNonEmpty) {
    const openMatch = /^(`{3,}|~{3,})([^\r\n]*)$/.exec(lines[firstNonEmpty].trim());
    if (openMatch) {
      const fenceChar = openMatch[1][0];
      const fenceLen = openMatch[1].length;
      if (isClosingFenceLine(lines[lastNonEmpty], fenceChar, fenceLen)) {
        const inner = lines.slice(firstNonEmpty + 1, lastNonEmpty).join("\n");
        if (inner.trim().length === 0) {
          throw new Error(vscode.l10n.t("Model returned an empty code block."));
        }
        return inner;
      }
    }
  }

  const blocks = extractTopLevelFencedBlocks(lines);
  if (blocks.length > 0) {
    const normalizedLang = languageId?.trim().toLowerCase();
    if (normalizedLang) {
      const langMatch = blocks.find((block) => block.lang === normalizedLang);
      if (langMatch) {
        return langMatch.code;
      }
    }
    const longest = blocks.reduce((best, current) => (current.code.length > best.code.length ? current : best));
    return longest.code;
  }

  const normalized = raw.replace(/\r\n/g, "\n").replace(/^\n+/, "").replace(/\n+$/, "");
  if (normalized.trim().length === 0) {
    throw new Error(vscode.l10n.t("Model returned an empty inline edit response."));
  }
  return normalized;
}

function findLastNonEmptyLine(lines: readonly string[]): number {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].trim().length > 0) {
      return i;
    }
  }
  return -1;
}

function isClosingFenceLine(line: string, fenceChar: string, minLength: number): boolean {
  const trimmed = line.trim();
  if (trimmed.length < minLength) {
    return false;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== fenceChar) {
      return false;
    }
  }
  return true;
}

function extractTopLevelFencedBlocks(lines: readonly string[]): { lang: string; code: string }[] {
  const blocks: { lang: string; code: string }[] = [];
  let i = 0;
  while (i < lines.length) {
    const openMatch = /^(`{3,}|~{3,})([^\r\n]*)$/.exec(lines[i].trim());
    if (!openMatch) {
      i += 1;
      continue;
    }
    const fenceChar = openMatch[1][0];
    const fenceLen = openMatch[1].length;
    const lang = (openMatch[2] ?? "").trim().toLowerCase();

    // Find the matching closing fence at the outer level.
    let closeIndex = -1;
    let nestedDepth = 0;
    for (let j = i + 1; j < lines.length; j += 1) {
      const candidate = lines[j].trim();
      const innerOpen = /^(`{3,}|~{3,})([^\r\n]*)$/.exec(candidate);
      if (isClosingFenceLine(candidate, fenceChar, fenceLen)) {
        if (nestedDepth === 0) {
          closeIndex = j;
          // If there is no further opening fence after this, prefer the outermost closing fence.
          const hasMoreCode = lines.slice(j + 1).some((rest) => /^(`{3,}|~{3,})/.test(rest.trim()));
          if (hasMoreCode) {
            break;
          }
        } else {
          nestedDepth -= 1;
        }
      } else if (innerOpen && innerOpen[1][0] === fenceChar && innerOpen[1].length >= fenceLen) {
        nestedDepth += 1;
      }
    }

    if (closeIndex > i) {
      const code = lines.slice(i + 1, closeIndex).join("\n");
      if (code.trim().length > 0) {
        blocks.push({ lang, code });
      }
      i = closeIndex + 1;
    } else {
      i += 1;
    }
  }
  return blocks;
}

async function promptForInstruction(hasSelection: boolean): Promise<string | undefined> {
  const presets = getInlineEditPresets();
  interface PresetQuickPickItem extends vscode.QuickPickItem {
    readonly instruction?: string;
    readonly isCustom?: boolean;
  }

  const quickPick = vscode.window.createQuickPick<PresetQuickPickItem>();
  quickPick.title = vscode.l10n.t("CodeVista Inline Command");
  quickPick.placeholder = hasSelection
    ? vscode.l10n.t("Type an edit instruction or pick a preset...")
    : vscode.l10n.t("Describe what to generate at cursor or pick a preset...");
  quickPick.matchOnDescription = true;

  const baseItems: PresetQuickPickItem[] = presets.map((preset) => ({
    label: preset.label,
    description: preset.description,
    instruction: preset.instruction,
  }));
  quickPick.items = baseItems;

  return new Promise<string | undefined>((resolve) => {
    let settled = false;
    const finish = (value: string | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      quickPick.dispose();
      resolve(value);
    };

    quickPick.onDidChangeValue((value) => {
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        quickPick.items = baseItems;
        return;
      }
      const customItem: PresetQuickPickItem = {
        label: vscode.l10n.t("Custom: {0}", trimmed),
        description: vscode.l10n.t("Run custom inline instruction"),
        instruction: trimmed,
        isCustom: true,
        alwaysShow: true,
      };
      quickPick.items = [customItem, ...baseItems];
    });

    quickPick.onDidAccept(() => {
      const selected = quickPick.selectedItems[0];
      if (selected?.instruction) {
        finish(selected.instruction);
        return;
      }
      const typed = quickPick.value.trim();
      if (typed.length > 0) {
        finish(typed);
        return;
      }
      finish(undefined);
    });

    quickPick.onDidHide(() => {
      finish(undefined);
    });

    quickPick.show();
  });
}

function resolveRelativePath(uri: vscode.Uri): string {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (folder) {
    return path.relative(folder.uri.fsPath, uri.fsPath) || path.basename(uri.fsPath);
  }
  return path.basename(uri.fsPath);
}

function sliceLineContext(document: vscode.TextDocument, fromLine: number, toLine: number): string {
  if (toLine < fromLine) {
    return "";
  }
  const start = new vscode.Position(fromLine, 0);
  const endLineLength = document.lineAt(toLine).text.length;
  const end = new vscode.Position(toLine, endLineLength);
  return document.getText(new vscode.Range(start, end));
}

async function promptGatewaySignInWarning(onSignInRequired?: () => Promise<void> | void): Promise<void> {
  const signInLabel = vscode.l10n.t("Sign In");
  const choice = await vscode.window.showWarningMessage(
    vscode.l10n.t("Sign in to CodeVista Gateway before running inline edits."),
    signInLabel,
  );
  if (choice === signInLabel) {
    if (onSignInRequired) {
      await onSignInRequired();
      return;
    }
    await vscode.commands.executeCommand("codevista.signIn");
  }
}

export async function runInlineEditCommand(
  deps: InlineEditDeps,
  presetInstruction?: string,
  explicitRange?: vscode.Range,
): Promise<void> {
  if (deps.isGatewayLocked?.()) {
    await promptGatewaySignInWarning(deps.onSignInRequired);
    return;
  }

  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showWarningMessage(vscode.l10n.t("Open a file in the editor to use CodeVista Inline Command."));
    return;
  }

  const document = editor.document;
  const selection = explicitRange ?? editor.selection;
  const hasSelection = !selection.isEmpty;
  const targetRange = hasSelection
    ? new vscode.Range(selection.start, selection.end)
    : new vscode.Range(selection.start, selection.start);
  const mode: "edit" | "generate" = hasSelection ? "edit" : "generate";

  const instruction = presetInstruction?.trim() || (await promptForInstruction(hasSelection));
  if (!instruction) {
    return;
  }

  const relativePath = resolveRelativePath(document.uri);
  const selectedText = hasSelection ? document.getText(targetRange) : "";
  const prefixStartLine = Math.max(0, targetRange.start.line - MAX_CONTEXT_LINES);
  const prefixEndLine = targetRange.start.line - 1;
  const suffixStartLine = Math.min(document.lineCount - 1, targetRange.end.line + 1);
  const suffixEndLine = Math.min(document.lineCount - 1, targetRange.end.line + MAX_CONTEXT_LINES);

  const prefixContext = sliceLineContext(document, prefixStartLine, prefixEndLine);
  const suffixContext =
    targetRange.end.line + 1 < document.lineCount ? sliceLineContext(document, suffixStartLine, suffixEndLine) : "";

  const prompt = buildInlineEditPrompt({
    instruction,
    filePath: relativePath,
    languageId: document.languageId,
    startLine: targetRange.start.line + 1,
    endLine: targetRange.end.line + 1,
    selectedText,
    prefixContext,
    suffixContext,
    mode,
    locale: deps.getLocale(),
  });

  while (true) {
    const controller = new AbortController();
    let rawResponse: string;
    try {
      rawResponse = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: vscode.l10n.t("CodeVista is generating changes..."),
          cancellable: true,
        },
        async (_progress, token) => {
          const sub = token.onCancellationRequested(() => {
            controller.abort();
          });
          try {
            return await deps.runInlinePrompt(prompt, controller.signal);
          } finally {
            sub.dispose();
          }
        },
      );
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      if (deps.isGatewayLocked?.()) {
        await promptGatewaySignInWarning(deps.onSignInRequired);
        return;
      }
      const detail = error instanceof Error ? error.message : String(error);
      const sendAction = vscode.l10n.t("Send to Chat");
      const picked = await vscode.window.showWarningMessage(
        vscode.l10n.t("Inline edit failed: {0}", detail),
        sendAction,
      );
      if (picked === sendAction) {
        await deps.sendToChat(prompt);
      }
      return;
    }

    if (controller.signal.aborted) {
      return;
    }

    let replacement: string;
    try {
      replacement = extractCodeFromResponse(rawResponse, document.languageId);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const sendAction = vscode.l10n.t("Send to Chat");
      const picked = await vscode.window.showWarningMessage(detail, sendAction);
      if (picked === sendAction) {
        await deps.sendToChat(prompt);
      }
      return;
    }

    const beforeText = document.getText();
    const startOffset = document.offsetAt(targetRange.start);
    const endOffset = document.offsetAt(targetRange.end);
    const afterText = beforeText.slice(0, startOffset) + replacement + beforeText.slice(endOffset);

    const opened = await deps.openDiff({
      title: vscode.l10n.t("CodeVista Inline Edit: {0}", relativePath),
      filePath: relativePath,
      before: beforeText,
      after: afterText,
    });

    const applyLabel = vscode.l10n.t("Apply Edit");
    const retryLabel = vscode.l10n.t("Retry");
    const sendToChatLabel = vscode.l10n.t("Send to Chat");
    const discardLabel = vscode.l10n.t("Discard");

    const choice = await vscode.window.showInformationMessage(
      vscode.l10n.t("CodeVista prepared an inline edit for {0}.", relativePath),
      applyLabel,
      retryLabel,
      sendToChatLabel,
      discardLabel,
    );

    if (opened && deps.releaseDiffUri) {
      deps.releaseDiffUri(opened.beforeUri);
      deps.releaseDiffUri(opened.afterUri);
    }

    if (choice === applyLabel) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, targetRange, replacement);
      await vscode.workspace.applyEdit(edit);
      return;
    }

    if (choice === retryLabel) {
      continue;
    }

    if (choice === sendToChatLabel) {
      await deps.sendToChat(prompt);
    }
    return;
  }
}
