import * as vscode from "vscode";
import type { DisposableLike } from "./server.js";
import type { HostToWorkbenchMessage } from "./workbench-types.js";

export const CODEVISTA_EDITOR_PANEL_VIEW_TYPE = "codevista.editorPanel";

export interface CodeVistaEditorPanelOptions {
  readonly extensionUri: vscode.Uri;
  readonly renderHtml: (webview: vscode.Webview) => string;
  readonly onMessage: (raw: unknown) => Promise<void>;
  readonly onAttach: (postMessage: (message: HostToWorkbenchMessage) => Thenable<boolean>) => DisposableLike;
}

export class CodeVistaEditorPanel implements vscode.Disposable {
  private readonly options: CodeVistaEditorPanelOptions;
  private panel: vscode.WebviewPanel | undefined;
  private attachmentDisposable: DisposableLike | undefined;
  private messageDisposable: vscode.Disposable | undefined;
  private disposeSubscription: vscode.Disposable | undefined;

  constructor(options: CodeVistaEditorPanelOptions) {
    this.options = options;
  }

  public isOpen(): boolean {
    return this.panel !== undefined;
  }

  public openOrReveal(viewColumn?: vscode.ViewColumn): vscode.WebviewPanel {
    if (this.panel) {
      this.panel.reveal(viewColumn ?? vscode.ViewColumn.Active, false);
      return this.panel;
    }

    const panel = vscode.window.createWebviewPanel(
      CODEVISTA_EDITOR_PANEL_VIEW_TYPE,
      vscode.l10n.t("CodeVista Agent"),
      viewColumn ?? vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.options.extensionUri, "dist"),
          vscode.Uri.joinPath(this.options.extensionUri, "images"),
        ],
      },
    );

    panel.iconPath = vscode.Uri.joinPath(this.options.extensionUri, "images", "icon.png");
    panel.webview.html = this.options.renderHtml(panel.webview);

    this.panel = panel;
    this.attachmentDisposable = this.options.onAttach((message) => panel.webview.postMessage(message));
    this.messageDisposable = panel.webview.onDidReceiveMessage((raw: unknown) => {
      Promise.resolve(this.options.onMessage(raw)).catch(() => {
        // Host message handler is responsible for surfacing errors.
      });
    });
    this.disposeSubscription = panel.onDidDispose(() => {
      this.cleanupPanelSubscriptions();
      this.panel = undefined;
    });

    return panel;
  }

  public postMessage(message: HostToWorkbenchMessage): Thenable<boolean> {
    if (!this.panel) {
      return Promise.resolve(false);
    }
    return this.panel.webview.postMessage(message);
  }

  public refreshHtml(): void {
    if (!this.panel) {
      return;
    }
    this.panel.webview.html = this.options.renderHtml(this.panel.webview);
  }

  public dispose(): void {
    this.cleanupPanelSubscriptions();
    if (this.panel) {
      this.panel.dispose();
      this.panel = undefined;
    }
  }

  private cleanupPanelSubscriptions(): void {
    if (this.attachmentDisposable) {
      this.attachmentDisposable.dispose();
      this.attachmentDisposable = undefined;
    }
    if (this.messageDisposable) {
      this.messageDisposable.dispose();
      this.messageDisposable = undefined;
    }
    if (this.disposeSubscription) {
      this.disposeSubscription.dispose();
      this.disposeSubscription = undefined;
    }
  }
}
