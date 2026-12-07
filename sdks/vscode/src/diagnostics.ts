import type * as vscode from "vscode";

export const MAX_DIAGNOSTIC_ITEMS = 50;

export type DiagnosticSeverityLabel = "error" | "warning";

export interface DiagnosticItem {
  filePath: string;
  line: number;
  column?: number;
  severity: DiagnosticSeverityLabel;
  message: string;
  source?: string;
  code?: string;
}

export interface CollectDiagnosticsOptions {
  scope?: "auto" | "active" | "workspace";
  maxItems?: number;
}

const SEVERITY_RANK: Record<DiagnosticSeverityLabel, number> = {
  error: 0,
  warning: 1,
};

export function formatDiagnostics(
  items: readonly DiagnosticItem[],
  maxItems = MAX_DIAGNOSTIC_ITEMS,
): string {
  if (items.length === 0) {
    return "";
  }

  const limit = Math.max(1, Math.floor(maxItems));
  const sorted = [...items].sort((a, b) => {
    const severityDelta = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (severityDelta !== 0) {
      return severityDelta;
    }
    const pathDelta = a.filePath.localeCompare(b.filePath);
    if (pathDelta !== 0) {
      return pathDelta;
    }
    const lineDelta = a.line - b.line;
    if (lineDelta !== 0) {
      return lineDelta;
    }
    return (a.column ?? 1) - (b.column ?? 1);
  });

  const capped = sorted.slice(0, limit);
  const errorCount = capped.filter((item) => item.severity === "error").length;
  const warningCount = capped.length - errorCount;

  const summaryParts: string[] = [];
  if (errorCount > 0) {
    summaryParts.push(`${errorCount} ${errorCount === 1 ? "error" : "errors"}`);
  }
  if (warningCount > 0) {
    summaryParts.push(`${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`);
  }

  const truncationNote =
    sorted.length > capped.length ? ` (showing first ${capped.length} of ${sorted.length})` : "";
  const lines: string[] = [`### Diagnostics (${summaryParts.join(", ")})${truncationNote}`];

  for (const item of capped) {
    const tag = item.severity === "error" ? "ERROR" : "WARN";
    const normalizedPath = item.filePath.replace(/\\/g, "/");
    const location =
      item.column !== undefined && item.column > 0
        ? `@${normalizedPath}#${item.line}:${item.column}`
        : `@${normalizedPath}#${item.line}`;
    const metaParts = [item.source?.trim(), item.code?.trim()].filter((part): part is string => Boolean(part));
    const meta = metaParts.length > 0 ? ` (${metaParts.join(" ")})` : "";
    const message = item.message.replace(/\r?\n+/g, " ").trim();
    lines.push(`- [${tag}] \`${location}\`${meta}: ${message}`);
  }

  return lines.join("\n");
}

export function collectDiagnostics(
  vscodeApi: typeof vscode,
  options: CollectDiagnosticsOptions = {},
): DiagnosticItem[] {
  const scope = options.scope ?? "auto";
  const maxItems = Math.max(1, Math.min(options.maxItems ?? MAX_DIAGNOSTIC_ITEMS, MAX_DIAGNOSTIC_ITEMS));

  if (scope === "active") {
    const activeUri = vscodeApi.window.activeTextEditor?.document.uri;
    if (!activeUri) {
      return [];
    }
    return extractFromEntries(vscodeApi, [[activeUri, vscodeApi.languages.getDiagnostics(activeUri)]], maxItems);
  }

  if (scope === "auto") {
    const activeUri = vscodeApi.window.activeTextEditor?.document.uri;
    if (activeUri) {
      const activeItems = extractFromEntries(
        vscodeApi,
        [[activeUri, vscodeApi.languages.getDiagnostics(activeUri)]],
        maxItems,
      );
      if (activeItems.length > 0) {
        return activeItems;
      }
    }
  }

  return extractFromEntries(vscodeApi, vscodeApi.languages.getDiagnostics(), maxItems);
}

function extractFromEntries(
  vscodeApi: typeof vscode,
  entries: ReadonlyArray<[vscode.Uri, readonly vscode.Diagnostic[]]>,
  maxItems: number,
): DiagnosticItem[] {
  const collected: DiagnosticItem[] = [];

  for (const [uri, diagnostics] of entries) {
    if (uri.scheme === "codevista-diff") {
      continue;
    }

    const filePath = vscodeApi.workspace.asRelativePath(uri, false).replace(/\\/g, "/");
    for (const diagnostic of diagnostics) {
      const severity = mapSeverity(vscodeApi, diagnostic.severity);
      if (!severity) {
        continue;
      }

      collected.push({
        filePath,
        line: diagnostic.range.start.line + 1,
        column: diagnostic.range.start.character + 1,
        severity,
        message: diagnostic.message,
        source: diagnostic.source,
        code: extractDiagnosticCode(diagnostic.code),
      });
    }
  }

  collected.sort((a, b) => {
    const severityDelta = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (severityDelta !== 0) {
      return severityDelta;
    }
    const pathDelta = a.filePath.localeCompare(b.filePath);
    if (pathDelta !== 0) {
      return pathDelta;
    }
    return a.line - b.line;
  });

  return collected.slice(0, maxItems);
}

function mapSeverity(
  vscodeApi: typeof vscode,
  severity: vscode.DiagnosticSeverity,
): DiagnosticSeverityLabel | undefined {
  if (severity === vscodeApi.DiagnosticSeverity.Error) {
    return "error";
  }
  if (severity === vscodeApi.DiagnosticSeverity.Warning) {
    return "warning";
  }
  return undefined;
}

function extractDiagnosticCode(code: vscode.Diagnostic["code"]): string | undefined {
  if (typeof code === "string" || typeof code === "number") {
    return String(code);
  }
  if (code && typeof code === "object" && "value" in code) {
    return String(code.value);
  }
  return undefined;
}
