import { randomBytes } from "node:crypto";
import { basename } from "node:path";
import * as vscode from "vscode";

export const CODEVISTA_DIFF_SCHEME = "codevista-diff";

export interface DiffRequest {
  title?: string;
  filePath?: string;
  before: string;
  after: string;
}

export interface OpenedDiff {
  beforeUri: vscode.Uri;
  afterUri: vscode.Uri;
}

const MAX_RETAINED_DOCUMENTS = 80;

export class CodeVistaDiffProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly documents = new Map<string, string>();
  private readonly onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
  private readonly closeSubscription: vscode.Disposable;
  private counter = 0;

  public readonly onDidChange = this.onDidChangeEmitter.event;

  constructor() {
    this.closeSubscription = vscode.workspace.onDidCloseTextDocument((doc) => {
      if (doc.uri.scheme === CODEVISTA_DIFF_SCHEME) {
        this.documents.delete(doc.uri.toString());
      }
    });
  }

  public provideTextDocumentContent(uri: vscode.Uri): string {
    return this.documents.get(uri.toString()) ?? "";
  }

  public async openDiff(request: DiffRequest): Promise<OpenedDiff> {
    const id = `${++this.counter}-${randomBytes(4).toString("hex")}`;
    const safeFileName = sanitizeFileName(request.filePath);

    const beforeUri = vscode.Uri.from({
      scheme: CODEVISTA_DIFF_SCHEME,
      path: `/before/${id}/${safeFileName}`,
    });
    const afterUri = vscode.Uri.from({
      scheme: CODEVISTA_DIFF_SCHEME,
      path: `/after/${id}/${safeFileName}`,
    });

    this.storeDocument(beforeUri, request.before);
    this.storeDocument(afterUri, request.after);

    const title =
      request.title?.trim() ||
      vscode.l10n.t("CodeVista Diff: {0}", request.filePath?.trim() || safeFileName);

    await vscode.commands.executeCommand("vscode.diff", beforeUri, afterUri, title, {
      preview: true,
    });

    return { beforeUri, afterUri };
  }

  public release(uri: vscode.Uri): void {
    this.documents.delete(uri.toString());
  }

  public dispose(): void {
    this.closeSubscription.dispose();
    this.onDidChangeEmitter.dispose();
    this.documents.clear();
  }

  private storeDocument(uri: vscode.Uri, content: string): void {
    this.documents.set(uri.toString(), content);
    this.onDidChangeEmitter.fire(uri);
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    while (this.documents.size > MAX_RETAINED_DOCUMENTS) {
      const oldestKey = this.documents.keys().next().value;
      if (!oldestKey) {
        break;
      }
      this.documents.delete(oldestKey);
    }
  }
}

function sanitizeFileName(filePath?: string): string {
  if (!filePath) {
    return "changes.txt";
  }
  const normalized = filePath.replace(/\\/g, "/");
  const base = basename(normalized).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!base || base === "." || base === "..") {
    return "changes.txt";
  }
  return base;
}
