import * as vscode from "vscode";

export type SymbolActionKind = "explain" | "refactor" | "tests" | "review";

export interface SymbolActionCommandArgs {
  readonly action: SymbolActionKind;
  readonly uri: string;
  readonly line: number;
  readonly endLine: number;
  readonly symbolName: string;
}

export interface ActionableSymbol {
  readonly name: string;
  readonly kind: number;
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
}

export interface RangeLike {
  readonly start: { readonly line: number; readonly character: number };
  readonly end: { readonly line: number; readonly character: number };
}

export interface SymbolLike {
  readonly name: string;
  readonly kind: number;
  readonly range?: RangeLike;
  readonly selectionRange?: RangeLike;
  readonly location?: { readonly range: RangeLike };
  readonly children?: readonly SymbolLike[];
}

export const MAX_CODELENS_SYMBOLS = 40;
export const MAX_CODELENS_DOCUMENT_LINES = 5000;
export const RUN_SYMBOL_ACTION_COMMAND = "codevista.runSymbolAction";

// Numeric values from vscode.SymbolKind: Class (4), Method (5), Constructor (8), Interface (10), Function (11), Struct (22).
const ACTIONABLE_SYMBOL_KINDS = new Set<number>([4, 5, 8, 10, 11, 22]);
// Container kinds whose children should be traversed for top-level & class member symbols:
// File (0), Module (1), Namespace (2), Package (3), Class (4), Interface (10), Struct (22).
const CONTAINER_SYMBOL_KINDS = new Set<number>([0, 1, 2, 3, 4, 10, 22]);

export function isActionableSymbolKind(kind: number): boolean {
  return ACTIONABLE_SYMBOL_KINDS.has(kind);
}

export function collectActionableSymbols(
  symbols: readonly SymbolLike[],
  maxCount: number = MAX_CODELENS_SYMBOLS,
): ActionableSymbol[] {
  if (maxCount <= 0) {
    return [];
  }

  const collected: ActionableSymbol[] = [];
  const visit = (list: readonly SymbolLike[]): void => {
    for (const symbol of list) {
      if (collected.length >= maxCount) {
        return;
      }
      const startRange = symbol.selectionRange ?? symbol.range ?? symbol.location?.range;
      const fullRange = symbol.range ?? symbol.location?.range ?? symbol.selectionRange;
      if (isActionableSymbolKind(symbol.kind) && symbol.name.trim().length > 0 && startRange && fullRange) {
        collected.push({
          name: symbol.name,
          kind: symbol.kind,
          startLine: startRange.start.line,
          startCharacter: startRange.start.character,
          endLine: fullRange.end.line,
          endCharacter: fullRange.end.character,
        });
      }
      if (
        CONTAINER_SYMBOL_KINDS.has(symbol.kind) &&
        symbol.children &&
        symbol.children.length > 0 &&
        collected.length < maxCount
      ) {
        visit(symbol.children);
      }
    }
  };

  visit(symbols);
  return collected;
}

export class CodeVistaCodeLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
  private readonly isEnabled: () => boolean;

  public readonly onDidChangeCodeLenses = this.onDidChangeEmitter.event;

  constructor(options: { readonly isEnabled: () => boolean }) {
    this.isEnabled = options.isEnabled;
  }

  public refresh(): void {
    this.onDidChangeEmitter.fire();
  }

  public async provideCodeLenses(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): Promise<vscode.CodeLens[]> {
    if (!this.isEnabled()) {
      return [];
    }
    if (
      (document.uri.scheme !== "file" && document.uri.scheme !== "untitled") ||
      document.lineCount > MAX_CODELENS_DOCUMENT_LINES
    ) {
      return [];
    }

    let rawSymbols: readonly SymbolLike[] | undefined;
    try {
      rawSymbols = await vscode.commands.executeCommand<
        (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined
      >("vscode.executeDocumentSymbolProvider", document.uri);
    } catch {
      return [];
    }
    if (token.isCancellationRequested || !Array.isArray(rawSymbols) || rawSymbols.length === 0) {
      return [];
    }

    const symbols = collectActionableSymbols(rawSymbols, MAX_CODELENS_SYMBOLS);
    const lenses: vscode.CodeLens[] = [];
    const actions: readonly { readonly kind: SymbolActionKind; readonly title: string }[] = [
      { kind: "explain", title: vscode.l10n.t("Explain") },
      { kind: "refactor", title: vscode.l10n.t("Refactor") },
      { kind: "tests", title: vscode.l10n.t("Tests") },
      { kind: "review", title: vscode.l10n.t("Review") },
    ];

    for (const symbol of symbols) {
      const range = new vscode.Range(
        symbol.startLine,
        symbol.startCharacter,
        symbol.startLine,
        symbol.startCharacter,
      );
      for (const action of actions) {
        const args: SymbolActionCommandArgs = {
          action: action.kind,
          uri: document.uri.toString(),
          line: symbol.startLine + 1,
          endLine: symbol.endLine + 1,
          symbolName: symbol.name,
        };
        lenses.push(
          new vscode.CodeLens(range, {
            title: action.title,
            command: RUN_SYMBOL_ACTION_COMMAND,
            arguments: [args],
          }),
        );
      }
    }

    return lenses;
  }

  public dispose(): void {
    this.onDidChangeEmitter.dispose();
  }
}
