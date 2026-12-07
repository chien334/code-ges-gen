/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

import type { ResolvedLocale } from "../config.js";
import type {
  ApprovalMode,
  AssistantPart,
  ContextAttachment,
  GateFinding,
  GatewayAuthFlowState,
  GatewayStatus,
  HostToWorkbenchMessage,
  InspectorTab,
  MaintenancePresetInfo,
  MentionSearchItem,
  MessageToolPart,
  ModelRef,
  PendingForm,
  PendingPermission,
  WorkbenchAgent,
  WorkbenchCommand,
  WorkbenchFileDiff,
  WorkbenchMessage,
  WorkbenchModel,
  WorkbenchServerState,
  WorkbenchSession,
  WorkbenchSnapshot,
  WorkbenchToHostMessage,
} from "../workbench-types.js";
import { getStrings, formatStr, type WorkbenchStrings } from "./i18n.js";
import { createIcon, createLogoSvg, type IconName } from "./icons.js";
import { parseFileReference, renderMarkdown, type MarkdownRenderOptions } from "./markdown.js";

interface VsCodeApi<State = unknown> {
  postMessage(message: WorkbenchToHostMessage): void;
  getState(): State | undefined;
  setState(state: State): void;
}

declare function acquireVsCodeApi<State = unknown>(): VsCodeApi<State>;

interface PersistedState {
  draft: string;
  inspectorOpen: boolean;
  activeTab: InspectorTab;
  promptHistory: string[];
  agentsRosterOpen: boolean;
}

type PopupKind = "sessions" | "more" | "attach" | "agent" | "model" | "approval";

interface AutocompleteItem {
  readonly id: string;
  readonly kind: "command" | ContextAttachment["kind"];
  readonly title: string;
  readonly desc: string;
  readonly tag?: string;
  readonly command?: WorkbenchCommand;
  readonly mention?: MentionSearchItem;
  readonly quickAction?: "selection" | "diagnostics" | "git-diff";
}

interface AutocompleteState {
  mode: "slash" | "mention";
  startIndex: number;
  query: string;
  activeIndex: number;
  items: AutocompleteItem[];
  loading: boolean;
  requestId?: string;
}

interface StreamingPartEntry {
  container: HTMLElement;
  kind: "text" | "reasoning";
  text: string;
  summaryMeta?: HTMLElement;
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_HISTORY_ITEMS = 50;
const STREAM_RENDER_INTERVAL_MS = 80;
const MAX_TOOL_INPUT_PREVIEW_CHARS = 8_000;
const INSPECTOR_TABS: readonly InspectorTab[] = ["changes", "tasks", "artifacts", "skills", "mcp", "schedule"];

const vscode: VsCodeApi<PersistedState> =
  typeof acquireVsCodeApi === "function"
    ? acquireVsCodeApi<PersistedState>()
    : {
        postMessage: () => {},
        getState: () => undefined,
        setState: () => {},
      };

const initialPersisted = vscode.getState();

const state: {
  snapshot: WorkbenchSnapshot | undefined;
  earlyServer: WorkbenchServerState | undefined;
  localeOverride: ResolvedLocale | undefined;
  draft: string;
  attachments: ContextAttachment[];
  inspectorOpen: boolean;
  activeTab: InspectorTab;
  promptHistory: string[];
  historyIndex: number;
  savedDraftBeforeHistory: string;
  agentsRosterOpen: boolean;
  sessionSearchQuery: string;
  modelSearchQuery: string;
  skillSearchQuery: string;
  pendingRenameSessionId: string | null;
  confirmDeleteSessionId: string | null;
  openPopup: PopupKind | null;
  popupTrigger: HTMLElement | null;
  autocomplete: AutocompleteState | null;
  mentionTimer: number | undefined;
  toastTimer: number | undefined;
  autoScrollPinned: boolean;
  dragDepth: number;
  gatewayRedirectDraft: string;
  gatewayPasteOpen: boolean;
  gatewayGateRenderKey: string;
} = {
  snapshot: undefined,
  earlyServer: undefined,
  localeOverride: undefined,
  draft: initialPersisted?.draft ?? "",
  attachments: [],
  inspectorOpen: initialPersisted?.inspectorOpen ?? false,
  activeTab: initialPersisted?.activeTab ?? "changes",
  promptHistory: Array.isArray(initialPersisted?.promptHistory) ? initialPersisted.promptHistory.slice(0, MAX_HISTORY_ITEMS) : [],
  historyIndex: -1,
  savedDraftBeforeHistory: "",
  agentsRosterOpen: initialPersisted?.agentsRosterOpen ?? false,
  sessionSearchQuery: "",
  modelSearchQuery: "",
  skillSearchQuery: "",
  pendingRenameSessionId: null,
  confirmDeleteSessionId: null,
  openPopup: null,
  popupTrigger: null,
  autocomplete: null,
  mentionTimer: undefined,
  toastTimer: undefined,
  autoScrollPinned: true,
  dragDepth: 0,
  gatewayRedirectDraft: "",
  gatewayPasteOpen: false,
  gatewayGateRenderKey: "",
};

const expandedDetails = new Set<string>();
const permissionNotes = new Map<string, string>();
const formValues = new Map<string, Record<string, unknown>>();
const partDomMap = new Map<string, StreamingPartEntry>();
const renderedMessages = new Map<string, { sig: string; node: HTMLElement }>();
const dirtyStreamEntries = new Set<string>();
let streamFlushTimer: number | undefined;
let scrollScheduled = false;
let showingWelcome = false;
let lastWelcomeKey = "";
let lastStreamSignature = "";
let lastFocusStripKey = "";
let lastInlineCardsKey = "";
let lastInspectorRenderKey = "";
let lastChipsLocale: ResolvedLocale | undefined;

let rootEl!: HTMLElement;
let headerBrandEl!: HTMLElement;
let sessionTriggerBtn!: HTMLButtonElement;
let sessionTriggerTitle!: HTMLElement;
let sessionRunningDot!: HTMLElement;
let newChatBtn!: HTMLButtonElement;
let inspectorToggleBtn!: HTMLButtonElement;
let inspectorBadge!: HTMLElement;
let moreBtn!: HTMLButtonElement;
let sseStripEl!: HTMLElement;
let sseStripText!: HTMLElement;
let serverStateEl!: HTMLElement;
let gatewayGateEl!: HTMLElement;
let webuiWrapEl!: HTMLElement;
let webuiBarTitle!: HTMLElement;
let webuiSwitchBtn!: HTMLButtonElement;
let webuiFrameEl!: HTMLIFrameElement;
let workbenchBodyEl!: HTMLElement;
let gatewayBarEl!: HTMLElement;
let gatewayChipEl!: HTMLElement;
let gatewayChipText!: HTMLElement;
let gatewaySignOutBtn!: HTMLButtonElement;
let gatewaySignOutLabel!: HTMLElement;
let focusStripDetails!: HTMLDetailsElement;
let focusPulseDot!: HTMLElement;
let focusTextEl!: HTMLElement;
let focusCountEl!: HTMLElement;
let focusStepsEl!: HTMLElement;
let streamEl!: HTMLElement;
let inlineCardsEl!: HTMLElement;
let composerZoneEl!: HTMLElement;
let composerEl!: HTMLElement;
let dropOverlayEl!: HTMLElement;
let chipsEl!: HTMLElement;
let textareaEl!: HTMLTextAreaElement;
let attachBtn!: HTMLButtonElement;
let agentBtn!: HTMLButtonElement;
let agentBtnDot!: HTMLElement;
let agentBtnText!: HTMLElement;
let modelBtn!: HTMLButtonElement;
let modelBtnText!: HTMLElement;
let approvalBtn!: HTMLButtonElement;
let approvalBtnText!: HTMLElement;
let ctxMeterBtn!: HTMLButtonElement;
let stopBtn!: HTMLButtonElement;
let sendBtn!: HTMLButtonElement;
let floatingMenuEl!: HTMLElement;
let inspectorEl!: HTMLElement;
let inspectorCloseBtn!: HTMLButtonElement;
let tabButtons = new Map<InspectorTab, HTMLButtonElement>();
let tabPanels = new Map<InspectorTab, { outer: HTMLElement; inner: HTMLElement }>();
let popoverEl!: HTMLElement;
let toastEl!: HTMLElement;

function post(message: WorkbenchToHostMessage): void {
  vscode.postMessage(message);
}

function persistState(): void {
  vscode.setState({
    draft: state.draft,
    inspectorOpen: state.inspectorOpen,
    activeTab: state.activeTab,
    promptHistory: state.promptHistory,
    agentsRosterOpen: state.agentsRosterOpen,
  });
}

function currentLocale(): ResolvedLocale {
  return state.localeOverride ?? state.snapshot?.locale ?? "en";
}

function S(): WorkbenchStrings {
  return getStrings(currentLocale());
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function showToast(message: string, level: "info" | "warning" | "error" = "info"): void {
  if (state.toastTimer !== undefined) {
    window.clearTimeout(state.toastTimer);
  }
  toastEl.textContent = message;
  toastEl.dataset.level = level;
  toastEl.hidden = false;
  state.toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
    state.toastTimer = undefined;
  }, 3400);
}

function getMarkdownOptions(): MarkdownRenderOptions {
  const s = S();
  return {
    labels: {
      copy: s.copy,
      copied: s.copied,
      insert: s.insert,
      diff: s.diff,
      code: s.codeLabel,
    },
    onOpenFile: (path, line, column) => {
      post({ type: "openFile", path, line, column });
    },
    onCopyCode: (code, button) => {
      post({ type: "copyText", text: code });
      const labelSpan = button.querySelector("span");
      if (labelSpan) {
        labelSpan.textContent = s.copied;
        window.setTimeout(() => {
          labelSpan.textContent = S().copy;
        }, 1500);
      }
    },
    onInsertCode: (code) => {
      post({ type: "insertAtCursor", text: code });
    },
    onDiffCode: (code, language) => {
      post({
        type: "openDiff",
        title: language ? `${s.diff} (${language})` : s.diff,
        before: "",
        after: code,
      });
    },
  };
}

function formatCompactTokens(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(value);
}

function formatDurationMs(ms: number | undefined): string {
  if (ms === undefined || ms < 0) {
    return "";
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  return `${(ms / 1000).toFixed(1)}s`;
}

function getActiveSession(): WorkbenchSession | undefined {
  const snap = state.snapshot;
  if (!snap || !snap.activeSessionId) {
    return undefined;
  }
  return snap.sessions.find((item) => item.id === snap.activeSessionId);
}

function getActiveModelInfo(): WorkbenchModel | undefined {
  const snap = state.snapshot;
  if (!snap || !snap.activeModel) {
    return undefined;
  }
  return snap.models.find(
    (m) => m.modelID === snap.activeModel?.id && m.providerID === snap.activeModel?.providerID,
  );
}

function extractFirstPathArg(input: Record<string, unknown> | undefined): string | undefined {
  if (!input) {
    return undefined;
  }
  for (const key of ["filePath", "path", "AbsolutePath", "TargetFile", "file", "dir", "DirectoryPath"]) {
    const val = input[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function basenameOf(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function formatToolHeading(part: MessageToolPart): { label: string; target?: string; filePath?: string } {
  const raw = part.name.toLowerCase();
  const input = part.input ?? {};
  const filePath = extractFirstPathArg(input);
  const shortFile = filePath ? basenameOf(filePath) : undefined;

  if (raw === "read" || raw === "read_file" || raw === "view_file") {
    return { label: "Read", target: shortFile, filePath };
  }
  if (raw === "edit" || raw === "edit_file" || raw === "write_to_file" || raw === "replace_file_content") {
    return { label: "Edit", target: shortFile, filePath };
  }
  if (raw === "write" || raw === "write_file" || raw === "create_file") {
    return { label: "Write", target: shortFile, filePath };
  }
  if (raw === "bash" || raw === "shell" || raw === "run_command" || raw === "terminal") {
    const cmd = typeof input.command === "string" ? input.command : typeof input.CommandLine === "string" ? input.CommandLine : "";
    const snippet = cmd.trim().split("\n")[0]?.slice(0, 48);
    return { label: "Run", target: snippet || undefined };
  }
  if (raw === "glob" || raw === "grep" || raw === "search" || raw === "find_by_name" || raw === "grep_search") {
    const pattern =
      typeof input.pattern === "string"
        ? input.pattern
        : typeof input.query === "string"
          ? input.query
          : typeof input.Query === "string"
            ? input.Query
            : shortFile;
    return { label: "Search", target: pattern };
  }
  if (raw === "task" || raw === "subagent" || raw === "invoke_subagent") {
    const desc =
      typeof input.description === "string"
        ? input.description
        : typeof input.Role === "string"
          ? input.Role
          : typeof input.subagent_type === "string"
            ? input.subagent_type
            : "";
    return { label: "Delegate", target: desc || undefined };
  }
  if (raw === "webfetch" || raw === "web_search" || raw === "search_web") {
    const q = typeof input.url === "string" ? input.url : typeof input.query === "string" ? input.query : "";
    return { label: "Web", target: q || undefined };
  }
  return { label: part.name, target: shortFile, filePath };
}

function getTabLabel(tab: InspectorTab, s: WorkbenchStrings): string {
  if (tab === "changes") {
    return s.tabChanges;
  }
  if (tab === "tasks") {
    return s.tabTasks;
  }
  if (tab === "artifacts") {
    return s.tabArtifacts;
  }
  if (tab === "skills") {
    return s.tabSkills;
  }
  if (tab === "mcp") {
    return s.tabMcp;
  }
  return s.tabSchedule;
}

function getApprovalLabel(mode: ApprovalMode, s: WorkbenchStrings): string {
  if (mode === "step") {
    return s.approvalStep;
  }
  if (mode === "auto") {
    return s.approvalAuto;
  }
  return s.approvalSemiAuto;
}

function closePopover(): void {
  if (!state.openPopup) {
    return;
  }
  state.openPopup = null;
  state.popupTrigger = null;
  popoverEl.classList.remove(":popover-open");
  popoverEl.hidden = true;
  if ("hidePopover" in popoverEl && typeof popoverEl.hidePopover === "function") {
    try {
      popoverEl.hidePopover();
    } catch {
      // Ignore if not currently in top-layer
    }
  }
  syncHeaderStates();
}

function openPopoverFor(kind: PopupKind, trigger: HTMLElement): void {
  if (state.openPopup === kind) {
    closePopover();
    return;
  }
  state.openPopup = kind;
  state.popupTrigger = trigger;
  state.pendingRenameSessionId = null;
  state.confirmDeleteSessionId = null;
  renderPopoverContent();
  popoverEl.hidden = false;

  if ("showPopover" in popoverEl && typeof popoverEl.showPopover === "function") {
    try {
      popoverEl.showPopover();
    } catch {
      popoverEl.classList.add(":popover-open");
    }
  } else {
    popoverEl.classList.add(":popover-open");
  }

  positionPopover(trigger);
  syncHeaderStates();

  const searchInput = popoverEl.querySelector<HTMLInputElement>("input[type='search']");
  if (searchInput) {
    window.requestAnimationFrame(() => {
      searchInput.focus();
    });
  }
}

function positionPopover(trigger: HTMLElement): void {
  const anchor = trigger.getBoundingClientRect();
  const rect = popoverEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;

  let left = anchor.left;
  if (left + rect.width > vw - margin) {
    left = Math.max(margin, anchor.right - rect.width);
  }
  if (left + rect.width > vw - margin) {
    left = Math.max(margin, vw - rect.width - margin);
  }

  let top = anchor.bottom + 4;
  if (top + rect.height > vh - margin) {
    const above = anchor.top - rect.height - 4;
    top = above >= margin ? above : Math.max(margin, vh - rect.height - margin);
  }

  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.top = `${Math.round(top)}px`;
}

function renderPopoverContent(): void {
  popoverEl.replaceChildren();
  const snap = state.snapshot;
  const s = S();
  const kind = state.openPopup;
  if (!kind) {
    return;
  }

  if (kind === "sessions") {
    const searchWrap = el("div", "cv-search-wrap");
    const searchInput = el("input", "cv-input");
    searchInput.type = "search";
    searchInput.placeholder = s.searchSessions;
    searchInput.value = state.sessionSearchQuery;
    searchInput.addEventListener("input", () => {
      state.sessionSearchQuery = searchInput.value;
      renderSessionListItems(listContainer);
    });
    searchWrap.appendChild(searchInput);
    popoverEl.appendChild(searchWrap);

    const listContainer = el("div", "cv-stack-sm");
    renderSessionListItems(listContainer);
    popoverEl.appendChild(listContainer);

    popoverEl.appendChild(el("hr", "cv-popover-divider"));
    const newItem = createPopoverItem("plus", s.newChat, () => {
      closePopover();
      post({ type: "createSession" });
    });
    popoverEl.appendChild(newItem);
    return;
  }

  if (kind === "more") {
    if (snap && snap.server.url) {
      popoverEl.appendChild(
        createPopoverItem("globe", snap.viewMode === "webui" ? s.switchToNative : s.switchToWebUi, () => {
          closePopover();
          post({ type: "setViewMode", mode: snap.viewMode === "webui" ? "native" : "webui" });
        }),
      );
    }
    if (!snap || snap.surface !== "panel") {
      popoverEl.appendChild(
        createPopoverItem("externalLink", s.openEditorPanel, () => {
          closePopover();
          post({ type: "openEditorPanel" });
        }),
      );
    }
    popoverEl.appendChild(
      createPopoverItem("terminal", s.openTerminal, () => {
        closePopover();
        post({ type: "openTerminal" });
      }),
    );
    popoverEl.appendChild(el("hr", "cv-popover-divider"));
    popoverEl.appendChild(
      createPopoverItem("refresh", s.refreshAll, () => {
        closePopover();
        post({ type: "refreshAll" });
      }),
    );
    popoverEl.appendChild(
      createPopoverItem("play", s.restartServer, () => {
        closePopover();
        post({ type: "restartServer" });
      }),
    );
    popoverEl.appendChild(
      createPopoverItem("settings", s.openSettings, () => {
        closePopover();
        post({ type: "openSettings" });
      }),
    );
    if (snap?.activeSessionId) {
      popoverEl.appendChild(el("hr", "cv-popover-divider"));
      popoverEl.appendChild(
        createPopoverItem("file", s.exportMarkdown, () => {
          closePopover();
          post({ type: "exportSession", sessionID: snap.activeSessionId, format: "markdown" });
        }),
      );
      popoverEl.appendChild(
        createPopoverItem("file", s.exportJson, () => {
          closePopover();
          post({ type: "exportSession", sessionID: snap.activeSessionId, format: "json" });
        }),
      );
    }
    if (snap?.gateway?.configured) {
      popoverEl.appendChild(el("hr", "cv-popover-divider"));
      if (snap.gateway.authenticated) {
        popoverEl.appendChild(
          createPopoverItem("logOut", s.gatewaySignOut, () => {
            closePopover();
            post({ type: "gatewaySignOut" });
          }),
        );
      } else {
        popoverEl.appendChild(
          createPopoverItem("lock", s.gatewaySignInMenu, () => {
            closePopover();
            post({ type: "gatewaySignInBrowser" });
          }),
        );
      }
    }
    return;
  }

  if (kind === "attach") {
    popoverEl.appendChild(
      createPopoverItem("file", s.attachFiles, () => {
        closePopover();
        post({ type: "pickFilesToAttach" });
      }),
    );
    popoverEl.appendChild(
      createPopoverItem("insert", s.attachSelection, () => {
        closePopover();
        post({ type: "requestSelection" });
      }),
    );
    popoverEl.appendChild(
      createPopoverItem("diagnostics", s.attachDiagnostics, () => {
        closePopover();
        post({ type: "requestDiagnostics", scope: "auto" });
      }),
    );
    popoverEl.appendChild(
      createPopoverItem("gitDiff", s.attachGitDiff, () => {
        closePopover();
        post({ type: "requestGitDiffAttachment" });
      }),
    );
    return;
  }

  if (kind === "agent" && snap) {
    const primaryAgents = snap.agents.filter((a) => !a.hidden && a.mode !== "subagent");
    const list = primaryAgents.length > 0 ? primaryAgents : snap.agents;
    for (const agent of list) {
      const btn = el("button", "cv-popover-item");
      btn.type = "button";
      btn.setAttribute("role", "menuitemradio");
      const selected = agent.id === snap.activeAgent;
      btn.setAttribute("aria-checked", String(selected));

      const dot = el("span", "cv-dot-swatch");
      if (agent.color) {
        dot.style.background = agent.color;
      }
      btn.appendChild(dot);

      const main = el("span", "cv-popover-item-grow", agent.name);
      if (agent.description) {
        btn.title = agent.description;
      }
      btn.appendChild(main);

      if (selected) {
        btn.appendChild(createIcon("check", 12));
      }
      btn.addEventListener("click", () => {
        closePopover();
        post({ type: "selectAgent", agent: agent.id });
      });
      popoverEl.appendChild(btn);
    }
    return;
  }

  if (kind === "model" && snap) {
    const searchWrap = el("div", "cv-search-wrap");
    const searchInput = el("input", "cv-input");
    searchInput.type = "search";
    searchInput.placeholder = s.searchModels;
    searchInput.value = state.modelSearchQuery;
    searchInput.addEventListener("input", () => {
      state.modelSearchQuery = searchInput.value;
      renderModelListItems(modelList);
    });
    searchWrap.appendChild(searchInput);
    popoverEl.appendChild(searchWrap);

    const modelList = el("div", "cv-stack-sm");
    renderModelListItems(modelList);
    popoverEl.appendChild(modelList);
    return;
  }

  if (kind === "approval" && snap) {
    const modes: readonly { readonly value: ApprovalMode; readonly label: string }[] = [
      { value: "semi-auto", label: s.approvalSemiAuto },
      { value: "step", label: s.approvalStep },
      { value: "auto", label: s.approvalAuto },
    ];
    for (const item of modes) {
      const btn = el("button", "cv-popover-item");
      btn.type = "button";
      btn.setAttribute("role", "menuitemradio");
      const selected = snap.approvalMode === item.value;
      btn.setAttribute("aria-checked", String(selected));
      btn.appendChild(el("span", "cv-popover-item-grow", item.label));
      if (selected) {
        btn.appendChild(createIcon("check", 12));
      }
      btn.addEventListener("click", () => {
        closePopover();
        post({ type: "selectApprovalMode", mode: item.value });
      });
      popoverEl.appendChild(btn);
    }
  }
}

function createPopoverItem(icon: IconName, label: string, onClick: () => void): HTMLButtonElement {
  const btn = el("button", "cv-popover-item");
  btn.type = "button";
  btn.appendChild(createIcon(icon, 13));
  btn.appendChild(el("span", "cv-popover-item-grow", label));
  btn.addEventListener("click", onClick);
  return btn;
}

function renderSessionListItems(container: HTMLElement): void {
  container.replaceChildren();
  const snap = state.snapshot;
  const s = S();
  if (!snap || snap.sessions.length === 0) {
    container.appendChild(el("div", "cv-popover-item cv-muted", s.noSessions));
    return;
  }

  const query = state.sessionSearchQuery.trim().toLowerCase();
  const topSessions = snap.sessions
    .filter((item) => !item.archived && !item.parentID)
    .filter((item) => !query || (item.title || item.id).toLowerCase().includes(query));

  if (topSessions.length === 0) {
    container.appendChild(el("div", "cv-popover-item cv-muted", s.noMatches));
    return;
  }

  for (const session of topSessions) {
    const row = el("div", "cv-session-row");
    const isSelected = session.id === snap.activeSessionId;
    if (isSelected) {
      row.dataset.selected = "true";
    }

    if (state.pendingRenameSessionId === session.id) {
      const input = el("input", "cv-input");
      input.type = "text";
      input.value = session.title;
      const commitRename = (): void => {
        const nextTitle = input.value.trim();
        state.pendingRenameSessionId = null;
        if (nextTitle && nextTitle !== session.title) {
          post({ type: "renameSession", sessionID: session.id, title: nextTitle });
        }
        renderSessionListItems(container);
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commitRename();
        } else if (event.key === "Escape") {
          event.preventDefault();
          state.pendingRenameSessionId = null;
          renderSessionListItems(container);
        }
      });
      row.appendChild(input);

      const saveBtn = el("button", "cv-btn cv-btn-primary cv-btn-sm", s.renameSession);
      saveBtn.type = "button";
      saveBtn.addEventListener("click", commitRename);
      row.appendChild(saveBtn);
      container.appendChild(row);
      window.requestAnimationFrame(() => input.focus());
      continue;
    }

    const selectBtn = el("button", "cv-session-row-btn");
    selectBtn.type = "button";
    if (isSelected) {
      selectBtn.appendChild(createIcon("check", 12));
    }
    selectBtn.appendChild(el("span", "cv-popover-item-grow", session.title || session.id));
    selectBtn.addEventListener("click", () => {
      closePopover();
      post({ type: "selectSession", sessionID: session.id });
    });
    row.appendChild(selectBtn);

    if (state.confirmDeleteSessionId === session.id) {
      const confirmBtn = el("button", "cv-btn cv-btn-danger cv-btn-sm", s.deleteSession);
      confirmBtn.type = "button";
      confirmBtn.addEventListener("click", () => {
        state.confirmDeleteSessionId = null;
        closePopover();
        post({ type: "deleteSession", sessionID: session.id });
      });
      const cancelBtn = el("button", "cv-icon-btn");
      cancelBtn.type = "button";
      cancelBtn.title = s.close;
      cancelBtn.appendChild(createIcon("x", 12));
      cancelBtn.addEventListener("click", () => {
        state.confirmDeleteSessionId = null;
        renderSessionListItems(container);
      });
      row.appendChild(confirmBtn);
      row.appendChild(cancelBtn);
    } else {
      const renameBtn = el("button", "cv-icon-btn");
      renameBtn.type = "button";
      renameBtn.title = s.renameSession;
      renameBtn.setAttribute("aria-label", s.renameSession);
      renameBtn.appendChild(createIcon("insert", 11));
      renameBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        state.pendingRenameSessionId = session.id;
        renderSessionListItems(container);
      });

      const delBtn = el("button", "cv-icon-btn");
      delBtn.type = "button";
      delBtn.title = s.deleteSession;
      delBtn.setAttribute("aria-label", s.deleteSession);
      delBtn.appendChild(createIcon("trash", 11));
      delBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        state.confirmDeleteSessionId = session.id;
        renderSessionListItems(container);
      });

      row.appendChild(renameBtn);
      row.appendChild(delBtn);
    }

    container.appendChild(row);
  }
}

function renderModelListItems(container: HTMLElement): void {
  container.replaceChildren();
  const snap = state.snapshot;
  const s = S();
  if (!snap || snap.models.length === 0) {
    container.appendChild(el("div", "cv-popover-item cv-muted", s.noModelsTitle));
    return;
  }

  const query = state.modelSearchQuery.trim().toLowerCase();
  const filtered = snap.models.filter((m) => {
    if (!query) {
      return true;
    }
    const hay = `${m.name} ${m.modelID} ${m.providerName ?? m.providerID}`.toLowerCase();
    return hay.includes(query);
  });

  if (filtered.length === 0) {
    container.appendChild(el("div", "cv-popover-item cv-muted", s.noMatchingModels));
    return;
  }

  const grouped = new Map<string, WorkbenchModel[]>();
  for (const model of filtered) {
    const groupName = model.providerName || model.providerID;
    const list = grouped.get(groupName);
    if (list) {
      list.push(model);
    } else {
      grouped.set(groupName, [model]);
    }
  }

  for (const [providerLabel, models] of grouped.entries()) {
    container.appendChild(el("div", "cv-popover-group", providerLabel));
    for (const model of models) {
      const btn = el("button", "cv-popover-item");
      btn.type = "button";
      const isSelected =
        snap.activeModel?.id === model.modelID && snap.activeModel?.providerID === model.providerID;
      btn.dataset.selected = String(isSelected);
      btn.appendChild(el("span", "cv-popover-item-grow", model.name || model.modelID));
      if (model.contextLimit) {
        btn.appendChild(el("span", "cv-tag", formatCompactTokens(model.contextLimit)));
      }
      if (isSelected) {
        btn.appendChild(createIcon("check", 12));
      }
      btn.addEventListener("click", () => {
        closePopover();
        const modelRef: ModelRef = { id: model.modelID, providerID: model.providerID };
        post({ type: "selectModel", model: modelRef });
      });
      container.appendChild(btn);
    }
  }
}

function syncHeaderStates(): void {
  const s = S();
  const snap = state.snapshot;
  const locked = Boolean(snap?.gateway?.requireAuth && !snap.gateway.authenticated);
  const activeSession = getActiveSession();

  headerBrandEl.hidden = !locked;
  const brandTextNode = headerBrandEl.querySelector(".cv-header-brand-text");
  if (brandTextNode) {
    brandTextNode.textContent = s.brand;
  }

  sessionTriggerBtn.hidden = locked;
  newChatBtn.hidden = locked;
  inspectorToggleBtn.hidden = locked;

  sessionTriggerTitle.textContent = activeSession?.title || s.brand;
  sessionTriggerBtn.setAttribute("aria-expanded", String(state.openPopup === "sessions"));
  sessionRunningDot.hidden = !(snap?.running ?? false);

  newChatBtn.title = s.newChat;
  newChatBtn.setAttribute("aria-label", s.newChat);

  inspectorToggleBtn.title = s.inspector;
  inspectorToggleBtn.setAttribute("aria-label", s.inspector);
  inspectorToggleBtn.setAttribute("aria-pressed", String(state.inspectorOpen));

  const badgeCount = snap
    ? snap.sessionDiffs.length + snap.permissions.length + snap.forms.length
    : 0;
  inspectorBadge.hidden = badgeCount === 0;
  inspectorBadge.textContent = String(badgeCount);

  moreBtn.title = s.moreActions;
  moreBtn.setAttribute("aria-label", s.moreActions);
  moreBtn.setAttribute("aria-expanded", String(state.openPopup === "more"));
}

function getGatewayReasonText(gateway: GatewayStatus, s: WorkbenchStrings): string {
  if (gateway.reason === "expired") {
    return s.gatewayReasonExpired;
  }
  if (gateway.reason === "revoked") {
    return s.gatewayReasonRevoked;
  }
  if (gateway.reason === "unreachable") {
    return s.gatewayReasonUnreachable;
  }
  return s.gatewayReasonNotSignedIn;
}

function renderGatewayFooterBar(snap: WorkbenchSnapshot | undefined): void {
  const gateway = snap?.gateway;
  if (!gateway || !gateway.configured || !gateway.authenticated) {
    gatewayBarEl.hidden = true;
    return;
  }
  const s = S();
  const email = gateway.user?.email || s.gatewayAccountSignedIn;
  const displayTitle = gateway.user?.name ? `${gateway.user.name} <${email}>` : email;
  const tooltipLines: string[] = [displayTitle];
  if (gateway.user?.team) {
    tooltipLines.push(`${s.gatewayTooltipTeam}: ${gateway.user.team}`);
  }
  if (gateway.user?.role) {
    tooltipLines.push(`${s.gatewayTooltipRole}: ${gateway.user.role}`);
  }
  if (gateway.expiresAt && gateway.expiresAt > 0) {
    tooltipLines.push(`${s.gatewayTooltipExpires}: ${new Date(gateway.expiresAt).toLocaleString()}`);
  }
  const endpoint = gateway.brokerBaseUrl || gateway.apiBaseUrl;
  if (endpoint) {
    tooltipLines.push(`${s.gatewayEndpointLabel}: ${endpoint}`);
  }

  gatewayChipText.textContent = email;
  gatewayChipEl.title = tooltipLines.join("\n");
  gatewaySignOutLabel.textContent = s.gatewaySignOut;
  gatewaySignOutBtn.title = s.gatewaySignOut;
  gatewaySignOutBtn.setAttribute("aria-label", s.gatewaySignOut);
  gatewayBarEl.hidden = false;
}

function renderGatewayGate(gateway: GatewayStatus, flow: GatewayAuthFlowState): void {
  const s = S();
  const renderKey = JSON.stringify([currentLocale(), gateway, flow]);
  if (renderKey === state.gatewayGateRenderKey) {
    return;
  }
  state.gatewayGateRenderKey = renderKey;
  gatewayGateEl.replaceChildren();

  const card = el("section", "cv-gateway-card");
  card.setAttribute("aria-label", s.gatewaySignInTitle);

  const iconWrap = el("div", "cv-gateway-logo-wrap");
  iconWrap.appendChild(createLogoSvg(28));
  const lockBadge = el("span", "cv-gateway-lock-badge");
  lockBadge.appendChild(createIcon("lock", 11));
  iconWrap.appendChild(lockBadge);
  card.appendChild(iconWrap);

  card.appendChild(el("h2", "cv-gateway-title", s.gatewaySignInTitle));
  card.appendChild(el("p", "cv-gateway-reason", getGatewayReasonText(gateway, s)));

  const endpoint = gateway.brokerBaseUrl || gateway.apiBaseUrl;
  if (endpoint) {
    const endpointBox = el("div", "cv-gateway-endpoint");
    endpointBox.appendChild(el("span", "cv-gateway-endpoint-label", `${s.gatewayEndpointLabel}:`));
    endpointBox.appendChild(el("code", "cv-inline-code cv-gateway-endpoint-url", endpoint));
    card.appendChild(endpointBox);
  }

  if (flow.error) {
    const errBox = el("div", "cv-gateway-error", flow.error);
    errBox.setAttribute("role", "alert");
    card.appendChild(errBox);
  }

  if (flow.status === "pending-browser") {
    const progressRow = el("div", "cv-gateway-progress");
    progressRow.appendChild(createIcon("spinner", 14));
    progressRow.appendChild(el("span", undefined, s.gatewayWaitingBrowser));
    card.appendChild(progressRow);

    if (flow.instructions) {
      card.appendChild(el("p", "cv-gateway-instructions", flow.instructions));
    }

    const actions = el("div", "cv-gateway-actions");
    const reopenBtn = el("button", "cv-btn cv-btn-secondary cv-gateway-btn");
    reopenBtn.type = "button";
    reopenBtn.disabled = Boolean(flow.busy) || !flow.url;
    reopenBtn.appendChild(createIcon("externalLink", 13));
    reopenBtn.appendChild(el("span", undefined, s.gatewayReopenLink));
    reopenBtn.addEventListener("click", () => post({ type: "gatewayOpenAuthUrl" }));
    actions.appendChild(reopenBtn);

    const cancelBtn = el("button", "cv-btn cv-btn-danger cv-gateway-btn", s.gatewayCancel);
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      state.gatewayRedirectDraft = "";
      state.gatewayPasteOpen = false;
      post({ type: "gatewayCancelSignIn" });
    });
    actions.appendChild(cancelBtn);
    card.appendChild(actions);

    if (flow.paste !== false && flow.attemptID) {
      const pasteDetails = el("details", "cv-gateway-paste");
      pasteDetails.open = state.gatewayPasteOpen || Boolean(flow.error);
      pasteDetails.addEventListener("toggle", () => {
        state.gatewayPasteOpen = pasteDetails.open;
      });
      const summary = el("summary", "cv-gateway-paste-summary", s.gatewayPasteSummary);
      pasteDetails.appendChild(summary);

      const pasteForm = el("form", "cv-gateway-paste-form");
      const label = el("label", "cv-form-label", s.gatewayPasteLabel);
      const inputId = "cv-gateway-redirect-input";
      label.setAttribute("for", inputId);
      pasteForm.appendChild(label);

      const input = el("input", "cv-input");
      input.id = inputId;
      input.type = "url";
      input.placeholder = s.gatewayPastePlaceholder;
      input.value = state.gatewayRedirectDraft;
      input.disabled = Boolean(flow.busy);
      input.addEventListener("input", () => {
        state.gatewayRedirectDraft = input.value;
      });
      pasteForm.appendChild(input);

      const submitBtn = el("button", "cv-btn cv-btn-primary cv-btn-sm", s.gatewaySubmitCallback);
      submitBtn.type = "submit";
      submitBtn.disabled = Boolean(flow.busy);
      pasteForm.appendChild(submitBtn);

      pasteForm.addEventListener("submit", (event) => {
        event.preventDefault();
        post({ type: "gatewaySubmitRedirect", redirectUrl: state.gatewayRedirectDraft });
      });
      pasteDetails.appendChild(pasteForm);
      card.appendChild(pasteDetails);
    }
  } else if (flow.status === "pending-device") {
    const progressRow = el("div", "cv-gateway-progress");
    progressRow.appendChild(createIcon("spinner", 14));
    progressRow.appendChild(el("span", undefined, s.gatewayWaitingDevice));
    card.appendChild(progressRow);

    if (flow.userCode) {
      const codePanel = el("div", "cv-gateway-code-panel");
      codePanel.appendChild(el("div", "cv-gateway-code-label", s.gatewayDeviceCodeLabel));
      const codeRow = el("div", "cv-gateway-code-row");
      codeRow.appendChild(el("code", "cv-gateway-user-code", flow.userCode));

      const copyBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm");
      copyBtn.type = "button";
      copyBtn.appendChild(createIcon("copy", 12));
      const copyLabel = el("span", undefined, s.gatewayCopyCode);
      copyBtn.appendChild(copyLabel);
      const codeToCopy = flow.userCode;
      copyBtn.addEventListener("click", () => {
        post({ type: "copyText", text: codeToCopy });
        copyLabel.textContent = s.copied;
        window.setTimeout(() => {
          copyLabel.textContent = S().gatewayCopyCode;
        }, 1500);
      });
      codeRow.appendChild(copyBtn);
      codePanel.appendChild(codeRow);
      card.appendChild(codePanel);
    }

    if (flow.instructions) {
      card.appendChild(el("p", "cv-gateway-instructions", flow.instructions));
    }

    const actions = el("div", "cv-gateway-actions");
    const verifyBtn = el("button", "cv-btn cv-btn-primary cv-gateway-btn");
    verifyBtn.type = "button";
    verifyBtn.disabled = Boolean(flow.busy) || !flow.url;
    verifyBtn.appendChild(createIcon("externalLink", 13));
    verifyBtn.appendChild(el("span", undefined, s.gatewayOpenVerification));
    verifyBtn.addEventListener("click", () => post({ type: "gatewayOpenAuthUrl" }));
    actions.appendChild(verifyBtn);

    const cancelBtn = el("button", "cv-btn cv-btn-danger cv-gateway-btn", s.gatewayCancel);
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => post({ type: "gatewayCancelSignIn" }));
    actions.appendChild(cancelBtn);
    card.appendChild(actions);
  } else {
    const actions = el("div", "cv-gateway-actions cv-gateway-actions-col");
    const browserBtn = el("button", "cv-btn cv-btn-primary cv-gateway-btn");
    browserBtn.type = "button";
    browserBtn.appendChild(createIcon("globe", 13));
    browserBtn.appendChild(el("span", undefined, s.gatewaySignInBrowser));
    browserBtn.addEventListener("click", () => post({ type: "gatewaySignInBrowser" }));
    actions.appendChild(browserBtn);

    if (gateway.allowDeviceFlow !== false) {
      const deviceBtn = el("button", "cv-btn cv-btn-secondary cv-gateway-btn");
      deviceBtn.type = "button";
      deviceBtn.appendChild(createIcon("key", 13));
      deviceBtn.appendChild(el("span", undefined, s.gatewaySignInDevice));
      deviceBtn.addEventListener("click", () => post({ type: "gatewaySignInDevice" }));
      actions.appendChild(deviceBtn);
    }
    card.appendChild(actions);
  }

  const footerRow = el("div", "cv-gateway-footer");
  const refreshBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm");
  refreshBtn.type = "button";
  refreshBtn.appendChild(createIcon("refresh", 12));
  refreshBtn.appendChild(el("span", undefined, s.gatewayRefreshStatus));
  refreshBtn.addEventListener("click", () => post({ type: "gatewayRefreshStatus", verify: true }));
  footerRow.appendChild(refreshBtn);
  card.appendChild(footerRow);

  gatewayGateEl.appendChild(card);
}

function renderSseAndServerOrWebUi(): boolean {
  const snap = state.snapshot;
  const s = S();
  const server: WorkbenchServerState | undefined = snap?.server ?? state.earlyServer;

  if (snap && snap.server.status === "ready" && (snap.sseState === "connecting" || snap.sseState === "reconnecting")) {
    sseStripEl.hidden = false;
    sseStripText.textContent = s.sseReconnecting;
  } else {
    sseStripEl.hidden = true;
  }

  if (server && server.status !== "ready") {
    serverStateEl.hidden = false;
    gatewayGateEl.hidden = true;
    webuiWrapEl.hidden = true;
    workbenchBodyEl.hidden = true;
    gatewayBarEl.hidden = true;
    state.gatewayGateRenderKey = "";
    renderServerState(server);
    return false;
  }

  serverStateEl.hidden = true;

  if (snap && snap.gateway?.requireAuth && !snap.gateway.authenticated) {
    gatewayGateEl.hidden = false;
    webuiWrapEl.hidden = true;
    workbenchBodyEl.hidden = true;
    gatewayBarEl.hidden = true;
    renderGatewayGate(snap.gateway, snap.gatewayAuthFlow);
    return false;
  }

  gatewayGateEl.hidden = true;
  state.gatewayGateRenderKey = "";
  state.gatewayRedirectDraft = "";
  state.gatewayPasteOpen = false;
  renderGatewayFooterBar(snap);

  if (snap && snap.viewMode === "webui" && snap.server.url) {
    webuiWrapEl.hidden = false;
    workbenchBodyEl.hidden = true;
    webuiBarTitle.textContent = s.switchToWebUi;
    webuiSwitchBtn.textContent = s.switchToNative;
    if (webuiFrameEl.src !== snap.server.url) {
      webuiFrameEl.src = snap.server.url;
    }
    return false;
  }

  webuiWrapEl.hidden = true;
  workbenchBodyEl.hidden = false;
  return true;
}

function renderServerState(server: WorkbenchServerState): void {
  serverStateEl.replaceChildren();
  const s = S();

  let iconName: IconName = "info";
  let titleText = s.serverStopped;
  let bodyText = server.message || "";

  if (server.status === "starting") {
    iconName = "spinner";
    titleText = s.serverStarting;
    bodyText = server.message || s.serverStartingHint;
  } else if (server.errorCode === "missing-binary") {
    iconName = "warning";
    titleText = s.serverMissingBinary;
    bodyText = server.message || s.serverMissingBinaryHint;
  } else if (server.errorCode === "invalid-server-url") {
    iconName = "shield";
    titleText = s.serverInvalidUrl;
    bodyText = server.message || s.serverInvalidUrlHint;
  } else if (server.status === "error") {
    iconName = "warning";
    titleText = s.serverError;
    bodyText = server.message || "";
  }

  serverStateEl.appendChild(createIcon(iconName, 26));
  serverStateEl.appendChild(el("h2", "cv-state-title", titleText));
  if (bodyText) {
    serverStateEl.appendChild(el("p", "cv-state-body", bodyText));
  }

  const actions = el("div", "cv-card-actions");
  const settingsBtn = el("button", "cv-btn cv-btn-secondary", s.openSettings);
  settingsBtn.type = "button";
  settingsBtn.addEventListener("click", () => {
    const query =
      server.errorCode === "missing-binary"
        ? "codevista.binaryPath"
        : server.errorCode === "invalid-server-url"
          ? "codevista.allowedHosts"
          : "codevista";
    post({ type: "openSettings", query });
  });
  actions.appendChild(settingsBtn);

  const restartBtn = el("button", "cv-btn cv-btn-primary", s.restartServer);
  restartBtn.type = "button";
  restartBtn.addEventListener("click", () => {
    post({ type: "restartServer" });
  });
  actions.appendChild(restartBtn);

  serverStateEl.appendChild(actions);
}

function renderFocusStrip(): void {
  const snap = state.snapshot;
  const s = S();
  if (!snap || (!snap.focusText && snap.steps.length === 0)) {
    if (lastFocusStripKey !== "hidden") {
      lastFocusStripKey = "hidden";
      focusStripDetails.hidden = true;
    }
    return;
  }
  const focusKey = `${currentLocale()}|${snap.running ? 1 : 0}|${snap.focusText ?? ""}|${snap.steps.map((st) => `${st.status}:${st.title}`).join("|")}`;
  if (focusKey === lastFocusStripKey) {
    return;
  }
  lastFocusStripKey = focusKey;
  focusStripDetails.hidden = false;
  focusStripDetails.open = expandedDetails.has("focus-strip");

  focusPulseDot.hidden = !snap.running;
  focusTextEl.textContent = snap.focusText || s.focusLabel;

  const doneCount = snap.steps.filter((step) => step.status === "done").length;
  if (snap.steps.length > 0) {
    focusCountEl.hidden = false;
    focusCountEl.textContent = formatStr(s.stepsCompleted, { done: doneCount, total: snap.steps.length });
  } else {
    focusCountEl.hidden = true;
  }

  focusStepsEl.replaceChildren();
  focusStepsEl.hidden = snap.steps.length === 0;
  for (const step of snap.steps) {
    const li = el("li", "cv-step-item");
    li.dataset.status = step.status;
    let icon: IconName = "chevronRight";
    if (step.status === "done") {
      icon = "check";
    } else if (step.status === "in_progress") {
      icon = "spinner";
    } else if (step.status === "failed") {
      icon = "x";
    }
    li.appendChild(createIcon(icon, 12));
    li.appendChild(el("span", undefined, step.title));
    focusStepsEl.appendChild(li);
  }
}

function renderWelcomeView(): HTMLElement {
  const snap = state.snapshot;
  const s = S();
  const wrap = el("div", "cv-welcome");

  const logoWrap = el("div", "cv-welcome-logo");
  logoWrap.appendChild(createLogoSvg(28));
  wrap.appendChild(logoWrap);

  const titleRow = el("div", "cv-welcome-title-row");
  titleRow.appendChild(el("h1", "cv-welcome-title", s.brand));
  if (snap?.workspaceName) {
    titleRow.appendChild(el("span", "cv-workspace-pill", snap.workspaceName));
  }
  wrap.appendChild(titleRow);
  wrap.appendChild(el("p", "cv-welcome-tagline", s.welcomeTagline));

  const grid = el("div", "cv-starter-grid");
  const starters: readonly { readonly title: string; readonly desc: string; readonly onClick: () => void }[] = [
    {
      title: s.starterFeatureTitle,
      desc: s.starterFeatureDesc,
      onClick: () => prefillDraft("/workflow feature "),
    },
    {
      title: s.starterBugfixTitle,
      desc: s.starterBugfixDesc,
      onClick: () => prefillDraft("/workflow bugfix "),
    },
    {
      title: s.starterReviewTitle,
      desc: s.starterReviewDesc,
      onClick: () => prefillDraft("/review "),
    },
    {
      title: s.starterGateTitle,
      desc: s.starterGateDesc,
      onClick: () => {
        setInspectorState(true, "schedule");
        post({ type: "runGate" });
      },
    },
  ];

  for (const cardDef of starters) {
    const card = el("button", "cv-starter-card");
    card.type = "button";
    card.appendChild(el("span", "cv-starter-title", cardDef.title));
    card.appendChild(el("span", "cv-starter-desc", cardDef.desc));
    card.addEventListener("click", cardDef.onClick);
    grid.appendChild(card);
  }
  wrap.appendChild(grid);

  if (snap && snap.models.length === 0) {
    const emptyCard = el("div", "cv-empty-models-card");
    emptyCard.appendChild(el("div", "cv-empty-models-title", s.noModelsTitle));
    emptyCard.appendChild(el("p", "cv-empty-models-body", s.noModelsBody));
    const actions = el("div", "cv-card-actions");
    const openBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm", s.openSettings);
    openBtn.type = "button";
    openBtn.addEventListener("click", () => post({ type: "openSettings", query: "codevista" }));
    actions.appendChild(openBtn);
    emptyCard.appendChild(actions);
    wrap.appendChild(emptyCard);
  }

  return wrap;
}

function createMessageActions(msg: WorkbenchMessage): HTMLElement {
  const s = S();
  const snap = state.snapshot;
  const bar = el("div", "cv-msg-actions");

  const copyBtn = el("button", "cv-msg-action-btn");
  copyBtn.type = "button";
  copyBtn.appendChild(createIcon("copy", 11));
  copyBtn.appendChild(el("span", undefined, s.copy));
  copyBtn.addEventListener("click", () => {
    const text =
      msg.text ||
      (msg.parts ?? [])
        .filter((p): p is Extract<AssistantPart, { kind: "text" }> => p.kind === "text")
        .map((p) => p.text)
        .join("\n\n");
    post({ type: "copyText", text });
  });
  bar.appendChild(copyBtn);

  if (snap?.activeSessionId) {
    const forkBtn = el("button", "cv-msg-action-btn");
    forkBtn.type = "button";
    forkBtn.appendChild(createIcon("fork", 11));
    forkBtn.appendChild(el("span", undefined, s.fork));
    forkBtn.addEventListener("click", () => {
      post({ type: "forkSession", sessionID: snap.activeSessionId!, beforeMessageID: msg.id });
    });
    bar.appendChild(forkBtn);

    const revertBtn = el("button", "cv-msg-action-btn");
    revertBtn.type = "button";
    revertBtn.appendChild(createIcon("revert", 11));
    revertBtn.appendChild(el("span", undefined, s.revert));
    revertBtn.addEventListener("click", () => {
      post({
        type: "revertSession",
        sessionID: snap.activeSessionId!,
        messageID: msg.id,
        files: msg.role === "user",
      });
    });
    bar.appendChild(revertBtn);
  }

  return bar;
}

function renderToolPartCard(messageId: string, part: MessageToolPart): HTMLDetailsElement {
  const s = S();
  const detailsKey = `msg:${messageId}:tool:${part.id}`;
  const details = el("details", "cv-details-card");
  details.dataset.partKey = `tool:${part.id}`;
  details.open = expandedDetails.has(detailsKey);
  details.addEventListener("toggle", () => {
    if (details.open) {
      expandedDetails.add(detailsKey);
    } else {
      expandedDetails.delete(detailsKey);
    }
  });

  const summary = el("summary", "cv-details-summary");
  const statusSpan = el("span", "cv-tool-status");
  statusSpan.dataset.status = part.status;
  const statusIcon: IconName =
    part.status === "completed" ? "check" : part.status === "error" ? "x" : "spinner";
  statusSpan.appendChild(createIcon(statusIcon, 13));
  summary.appendChild(statusSpan);

  const heading = formatToolHeading(part);
  const titleText = heading.target ? `${heading.label} ${heading.target}` : heading.label;
  summary.appendChild(el("span", "cv-details-title", titleText));

  const duration =
    part.startedAt !== undefined && part.completedAt !== undefined
      ? formatDurationMs(part.completedAt - part.startedAt)
      : part.status === "running" || part.status === "streaming"
        ? s.toolRunning
        : part.status === "error"
          ? s.toolError
          : "";
  if (duration) {
    summary.appendChild(el("span", "cv-details-meta", duration));
  }
  details.appendChild(summary);

  const body = el("div", "cv-details-body cv-stack-sm");
  if (heading.filePath) {
    const fileBtn = el("button", "cv-file-link cv-file-link-code", heading.filePath);
    fileBtn.type = "button";
    fileBtn.addEventListener("click", () => {
      post({ type: "openFile", path: heading.filePath! });
    });
    body.appendChild(fileBtn);
  }
  if (part.input && Object.keys(part.input).length > 0) {
    body.appendChild(el("div", "cv-section-title", s.toolInput));
    const rawInput = JSON.stringify(part.input, null, 2);
    const previewInput =
      rawInput.length > MAX_TOOL_INPUT_PREVIEW_CHARS
        ? `${rawInput.slice(0, MAX_TOOL_INPUT_PREVIEW_CHARS)}\n… [truncated ${rawInput.length - MAX_TOOL_INPUT_PREVIEW_CHARS} chars]`
        : rawInput;
    body.appendChild(el("pre", "cv-pre-compact", previewInput));
  }
  if (part.errorText) {
    body.appendChild(el("div", "cv-section-title", s.toolError));
    body.appendChild(el("pre", "cv-pre-compact", part.errorText));
  } else if (part.outputText) {
    body.appendChild(el("div", "cv-section-title", s.toolOutput));
    body.appendChild(el("pre", "cv-pre-compact", part.outputText));
  }
  details.appendChild(body);
  return details;
}

function renderReasoningPartCard(
  messageId: string,
  ordinal: number,
  text: string,
  durationMs?: number,
): HTMLDetailsElement {
  const s = S();
  const detailsKey = `msg:${messageId}:reasoning:${ordinal}`;
  const details = el("details", "cv-details-card");
  details.dataset.partKey = `reasoning:${ordinal}`;
  details.open = expandedDetails.has(detailsKey);
  details.addEventListener("toggle", () => {
    if (details.open) {
      expandedDetails.add(detailsKey);
    } else {
      expandedDetails.delete(detailsKey);
    }
  });

  const summary = el("summary", "cv-details-summary");
  summary.appendChild(createIcon("sparkles", 13));
  summary.appendChild(el("span", "cv-details-title", s.reasoningLabel));
  const metaText = durationMs ? formatDurationMs(durationMs) : `${text.length} ch`;
  const meta = el("span", "cv-details-meta", metaText);
  summary.appendChild(meta);
  details.appendChild(summary);

  const body = el("div", "cv-details-body");
  const pre = el("pre", "cv-pre-compact", text);
  body.appendChild(pre);
  details.appendChild(body);

  partDomMap.set(`${messageId}:reasoning:${ordinal}`, {
    container: pre,
    kind: "reasoning",
    text,
    summaryMeta: meta,
  });

  return details;
}

function renderMessageArticle(msg: WorkbenchMessage): HTMLElement {
  const s = S();
  const mdOptions = getMarkdownOptions();

  if (msg.role === "compaction") {
    const pill = el("div", "cv-msg cv-msg-compaction");
    pill.dataset.messageId = msg.id;
    pill.appendChild(createIcon(msg.compactionStatus === "running" ? "spinner" : "check", 12));
    const label =
      msg.compactionStatus === "running"
        ? s.compactionRunning
        : msg.compactionStatus === "failed"
          ? s.compactionFailed
          : s.compactionDone;
    pill.appendChild(el("span", undefined, label));
    return pill;
  }

  if (msg.role === "shell") {
    const card = el("div", "cv-msg cv-msg-shell");
    card.dataset.messageId = msg.id;
    const head = el("div", "cv-msg-shell-head");
    head.appendChild(el("span", undefined, `$ ${msg.shellCommand || ""}`));
    const exitLabel =
      msg.shellStatus === "running"
        ? s.toolRunning
        : msg.shellExit !== undefined
          ? formatStr(s.shellExit, { code: msg.shellExit })
          : msg.shellStatus || "";
    head.appendChild(el("span", "cv-tag", exitLabel));
    card.appendChild(head);
    if (msg.text) {
      card.appendChild(el("pre", "cv-pre-compact", msg.text));
    }
    return card;
  }

  if (msg.role === "synthetic" || msg.role === "system") {
    const box = el("div", "cv-msg cv-msg-synthetic");
    box.dataset.messageId = msg.id;
    const mdWrap = el("div", "cv-md");
    mdWrap.appendChild(renderMarkdown(msg.text, mdOptions));
    box.appendChild(mdWrap);
    return box;
  }

  if (msg.role === "user") {
    const article = el("article", "cv-msg cv-msg-user");
    article.dataset.messageId = msg.id;
    const mdWrap = el("div", "cv-md");
    mdWrap.appendChild(renderMarkdown(msg.text, mdOptions));
    article.appendChild(mdWrap);

    if (msg.attachments && msg.attachments.length > 0) {
      const chips = el("div", "cv-msg-attachments");
      const imageWrap = el("div", "cv-msg-images");
      let hasImages = false;
      for (const att of msg.attachments) {
        if (att.uri && att.uri.startsWith("data:image/")) {
          hasImages = true;
          const img = document.createElement("img");
          img.className = "cv-msg-thumb";
          img.src = att.uri;
          img.alt = att.name;
          imageWrap.appendChild(img);
        } else {
          const chip = el("span", "cv-chip");
          chip.appendChild(createIcon("file", 11));
          chip.appendChild(el("span", "cv-chip-label", att.name));
          chips.appendChild(chip);
        }
      }
      if (chips.childElementCount > 0) {
        article.appendChild(chips);
      }
      if (hasImages) {
        article.appendChild(imageWrap);
      }
    }

    article.appendChild(createMessageActions(msg));
    return article;
  }

  const article = el("article", "cv-msg cv-msg-assistant");
  article.dataset.messageId = msg.id;

  const parts = msg.parts && msg.parts.length > 0 ? msg.parts : msg.text ? [{ kind: "text" as const, ordinal: 0, text: msg.text }] : [];
  for (const part of parts) {
    if (part.kind === "reasoning") {
      const dur =
        part.startedAt !== undefined && part.completedAt !== undefined ? part.completedAt - part.startedAt : undefined;
      article.appendChild(renderReasoningPartCard(msg.id, part.ordinal, part.text, dur));
    } else if (part.kind === "tool") {
      article.appendChild(renderToolPartCard(msg.id, part));
    } else {
      const mdWrap = el("div", "cv-md");
      mdWrap.dataset.partKey = `text:${part.ordinal}`;
      mdWrap.appendChild(renderMarkdown(part.text, mdOptions));
      partDomMap.set(`${msg.id}:text:${part.ordinal}`, {
        container: mdWrap,
        kind: "text",
        text: part.text,
      });
      article.appendChild(mdWrap);
    }
  }

  if (msg.errorText) {
    article.appendChild(el("div", "cv-msg-error", msg.errorText));
  }

  article.appendChild(createMessageActions(msg));
  return article;
}

function purgeMessageStreamState(messageId: string): void {
  const prefix = `${messageId}:`;
  for (const key of Array.from(partDomMap.keys())) {
    if (key.startsWith(prefix)) {
      partDomMap.delete(key);
    }
  }
  for (const key of Array.from(dirtyStreamEntries.values())) {
    if (key.startsWith(prefix)) {
      dirtyStreamEntries.delete(key);
    }
  }
}

function computeMessageSignature(
  msg: WorkbenchMessage,
  locale: ResolvedLocale,
  activeSessionId: string | undefined,
): string {
  const textSig = `${msg.text.length}:${msg.text.slice(0, 24)}:${msg.text.slice(-32)}`;
  const partsSig = msg.parts
    ? msg.parts
        .map((part) => {
          if (part.kind === "tool") {
            const inputKeys = part.input ? Object.keys(part.input).length : 0;
            return `t:${part.id}:${part.name}:${part.status}:${part.completedAt ?? ""}:${part.outputText?.length ?? 0}:${part.errorText?.length ?? 0}:${inputKeys}`;
          }
          if (part.kind === "reasoning") {
            return `r:${part.ordinal}:${part.text.length}:${part.text.slice(-24)}:${part.completedAt ?? ""}`;
          }
          return `x:${part.ordinal}:${part.text.length}:${part.text.slice(0, 16)}:${part.text.slice(-24)}`;
        })
        .join("|")
    : "";
  return [
    locale,
    activeSessionId ?? "",
    msg.id,
    msg.role,
    msg.streaming ? "1" : "0",
    msg.completedAt ?? "",
    msg.errorText ?? "",
    msg.shellCommand ?? "",
    msg.shellStatus ?? "",
    msg.shellExit ?? "",
    msg.compactionStatus ?? "",
    msg.attachments?.length ?? 0,
    textSig,
    partsSig,
  ].join("\u0001");
}

function flushDirtyStreamEntries(): void {
  if (streamFlushTimer !== undefined) {
    window.clearTimeout(streamFlushTimer);
    streamFlushTimer = undefined;
  }
  if (dirtyStreamEntries.size === 0) {
    return;
  }
  const mdOptions = getMarkdownOptions();
  for (const key of Array.from(dirtyStreamEntries.values())) {
    const entry = partDomMap.get(key);
    if (!entry) {
      continue;
    }
    if (entry.kind === "reasoning") {
      entry.container.textContent = entry.text;
      if (entry.summaryMeta) {
        entry.summaryMeta.textContent = `${entry.text.length} ch`;
      }
    } else {
      entry.container.replaceChildren(renderMarkdown(entry.text, mdOptions));
    }
  }
  dirtyStreamEntries.clear();

  if (state.autoScrollPinned) {
    scrollToBottom();
  }
}

function scheduleStreamFlush(): void {
  if (streamFlushTimer !== undefined) {
    return;
  }
  streamFlushTimer = window.setTimeout(() => {
    streamFlushTimer = undefined;
    flushDirtyStreamEntries();
  }, STREAM_RENDER_INTERVAL_MS);
}

function renderStream(): void {
  const snap = state.snapshot;
  const locale = currentLocale();

  if (!snap || snap.messages.length === 0) {
    const welcomeKey = `${locale}|${snap?.workspaceName ?? ""}|${snap?.models.length ?? -1}`;
    if (showingWelcome && welcomeKey === lastWelcomeKey) {
      return;
    }
    if (streamFlushTimer !== undefined) {
      window.clearTimeout(streamFlushTimer);
      streamFlushTimer = undefined;
    }
    dirtyStreamEntries.clear();
    partDomMap.clear();
    renderedMessages.clear();
    streamEl.replaceChildren(renderWelcomeView());
    showingWelcome = true;
    lastWelcomeKey = welcomeKey;
    lastStreamSignature = "";
    return;
  }

  const activeSessionId = snap.activeSessionId;
  const sigs = snap.messages.map((msg) => computeMessageSignature(msg, locale, activeSessionId));
  const combinedSig = sigs.join("\u0002");

  if (!showingWelcome && combinedSig === lastStreamSignature && dirtyStreamEntries.size === 0) {
    return;
  }

  if (showingWelcome) {
    streamEl.replaceChildren();
    renderedMessages.clear();
    partDomMap.clear();
    showingWelcome = false;
    lastWelcomeKey = "";
  }

  const nextIds = new Set<string>();
  for (const msg of snap.messages) {
    nextIds.add(msg.id);
  }

  for (const [oldId, cached] of Array.from(renderedMessages.entries())) {
    if (!nextIds.has(oldId)) {
      cached.node.remove();
      renderedMessages.delete(oldId);
      purgeMessageStreamState(oldId);
    }
  }

  // Remove any untracked nodes left over in streamEl (e.g. welcome banner).
  for (const child of Array.from(streamEl.children)) {
    const msgId = (child as HTMLElement).dataset?.messageId;
    if (!msgId || !nextIds.has(msgId)) {
      child.remove();
    }
  }

  let mutated = false;
  for (let i = 0; i < snap.messages.length; i += 1) {
    const msg = snap.messages[i];
    const sig = sigs[i];
    const cached = renderedMessages.get(msg.id);

    if (cached && cached.sig === sig) {
      const currentAtIndex = streamEl.children[i];
      if (currentAtIndex !== cached.node) {
        streamEl.insertBefore(cached.node, currentAtIndex ?? null);
        mutated = true;
      }
      continue;
    }

    purgeMessageStreamState(msg.id);
    const freshNode = renderMessageArticle(msg);
    if (cached && cached.node.parentElement === streamEl) {
      streamEl.replaceChild(freshNode, cached.node);
    } else {
      const refNode = streamEl.children[i] ?? null;
      streamEl.insertBefore(freshNode, refNode);
    }
    renderedMessages.set(msg.id, { sig, node: freshNode });
    mutated = true;
  }

  lastStreamSignature = combinedSig;

  if (mutated && state.autoScrollPinned) {
    scrollToBottom();
  }
}

function applyStreamDelta(
  sessionID: string,
  messageID: string,
  kind: "text" | "reasoning",
  ordinal: number,
  delta: string,
): void {
  if (!state.snapshot || state.snapshot.activeSessionId !== sessionID || !delta) {
    return;
  }

  if (showingWelcome) {
    streamEl.replaceChildren();
    renderedMessages.clear();
    partDomMap.clear();
    showingWelcome = false;
    lastWelcomeKey = "";
  }

  let cached = renderedMessages.get(messageID);
  let article: HTMLElement | null = cached?.node ?? null;
  if (!article || article.parentElement !== streamEl) {
    article = el("article", "cv-msg cv-msg-assistant");
    article.dataset.messageId = messageID;
    streamEl.appendChild(article);
    cached = { sig: "", node: article };
    renderedMessages.set(messageID, cached);
  } else if (cached) {
    // Mark cached signature stale so the next snapshot reconciles cleanly once streaming finishes.
    cached.sig = "";
  }
  lastStreamSignature = "";

  const key = `${messageID}:${kind}:${ordinal}`;
  let entry = partDomMap.get(key);
  if (!entry) {
    if (kind === "reasoning") {
      const card = renderReasoningPartCard(messageID, ordinal, "");
      const actions = article.querySelector(".cv-msg-actions");
      if (actions) {
        article.insertBefore(card, actions);
      } else {
        article.appendChild(card);
      }
      entry = partDomMap.get(key);
    } else {
      const mdWrap = el("div", "cv-md");
      mdWrap.dataset.partKey = `text:${ordinal}`;
      const actions = article.querySelector(".cv-msg-actions");
      if (actions) {
        article.insertBefore(mdWrap, actions);
      } else {
        article.appendChild(mdWrap);
      }
      entry = { container: mdWrap, kind: "text", text: "" };
      partDomMap.set(key, entry);
    }
  }

  if (!entry) {
    return;
  }

  entry.text += delta;
  dirtyStreamEntries.add(key);
  scheduleStreamFlush();
}

function scrollToBottom(): void {
  if (scrollScheduled) {
    return;
  }
  scrollScheduled = true;
  window.requestAnimationFrame(() => {
    scrollScheduled = false;
    streamEl.scrollTop = streamEl.scrollHeight;
  });
}

function renderInlineCards(): void {
  const snap = state.snapshot;
  const s = S();
  if (!snap) {
    if (lastInlineCardsKey !== "empty") {
      lastInlineCardsKey = "empty";
      inlineCardsEl.replaceChildren();
      inlineCardsEl.hidden = true;
    }
    return;
  }

  const inlineKey = JSON.stringify([
    currentLocale(),
    snap.permissions.map((p) => [p.id, p.action, p.message, p.resources]),
    snap.forms.map((f) => [f.id, f.title, f.fields.length]),
    snap.workflowGate ?? null,
  ]);
  if (inlineKey === lastInlineCardsKey) {
    return;
  }
  lastInlineCardsKey = inlineKey;
  inlineCardsEl.replaceChildren();

  for (const perm of snap.permissions) {
    inlineCardsEl.appendChild(renderPermissionCard(perm, s));
  }

  for (const form of snap.forms) {
    inlineCardsEl.appendChild(renderFormCard(form, s));
  }

  if (snap.workflowGate?.active) {
    const gate = snap.workflowGate;
    const card = el("div", "cv-inline-card");
    card.dataset.kind = "gate";

    const title = el("div", "cv-card-title");
    title.appendChild(createIcon("shield", 14));
    const headingParts = [s.workflowGateTitle, gate.pipeline, gate.stage].filter(Boolean);
    title.appendChild(el("span", undefined, headingParts.join(" — ")));
    card.appendChild(title);

    if (gate.summary) {
      const md = el("div", "cv-md");
      md.appendChild(renderMarkdown(gate.summary, getMarkdownOptions()));
      card.appendChild(md);
    }

    const actions = el("div", "cv-card-actions");
    if (gate.awaitingApproval) {
      const approveBtn = el("button", "cv-btn cv-btn-primary", s.approveAndContinue);
      approveBtn.type = "button";
      approveBtn.addEventListener("click", () => post({ type: "runCommand", name: "workflow", args: "approve" }));
      actions.appendChild(approveBtn);
    }
    const pauseResumeBtn = el("button", "cv-btn cv-btn-secondary", gate.paused ? s.resume : s.pause);
    pauseResumeBtn.type = "button";
    pauseResumeBtn.addEventListener("click", () =>
      post({ type: "runCommand", name: "workflow", args: gate.paused ? "resume" : "pause" }),
    );
    actions.appendChild(pauseResumeBtn);

    const abortBtn = el("button", "cv-btn cv-btn-danger", s.abort);
    abortBtn.type = "button";
    abortBtn.addEventListener("click", () => post({ type: "runCommand", name: "workflow", args: "abort" }));
    actions.appendChild(abortBtn);

    card.appendChild(actions);
    inlineCardsEl.appendChild(card);
  }

  inlineCardsEl.hidden = inlineCardsEl.childElementCount === 0;
}

function renderPermissionCard(perm: PendingPermission, s: WorkbenchStrings): HTMLElement {
  const card = el("div", "cv-inline-card");
  card.dataset.kind = "permission";

  const title = el("div", "cv-card-title");
  title.appendChild(createIcon("warning", 14));
  title.appendChild(el("span", undefined, `${s.permissionTitle}: ${perm.action}`));
  card.appendChild(title);

  if (perm.message) {
    card.appendChild(el("div", "cv-muted", perm.message));
  }

  if (perm.resources.length > 0) {
    const resList = el("div", "cv-chips");
    for (const res of perm.resources) {
      resList.appendChild(el("code", "cv-inline-code", res));
    }
    card.appendChild(resList);
  }

  const noteInput = el("input", "cv-input");
  noteInput.type = "text";
  noteInput.placeholder = s.permissionNotePlaceholder;
  noteInput.value = permissionNotes.get(perm.id) ?? "";
  noteInput.addEventListener("input", () => {
    permissionNotes.set(perm.id, noteInput.value);
  });
  card.appendChild(noteInput);

  const actions = el("div", "cv-card-actions");
  const sendReply = (decision: "once" | "always" | "reject"): void => {
    const note = permissionNotes.get(perm.id)?.trim();
    permissionNotes.delete(perm.id);
    post({
      type: "replyPermission",
      sessionID: perm.sessionID,
      requestID: perm.id,
      decision,
      ...(note ? { message: note } : {}),
    });
  };

  const onceBtn = el("button", "cv-btn cv-btn-primary", s.allowOnce);
  onceBtn.type = "button";
  onceBtn.addEventListener("click", () => sendReply("once"));
  actions.appendChild(onceBtn);

  const alwaysBtn = el("button", "cv-btn cv-btn-secondary", s.allowAlways);
  alwaysBtn.type = "button";
  alwaysBtn.addEventListener("click", () => sendReply("always"));
  actions.appendChild(alwaysBtn);

  const rejectBtn = el("button", "cv-btn cv-btn-danger", s.reject);
  rejectBtn.type = "button";
  rejectBtn.addEventListener("click", () => sendReply("reject"));
  actions.appendChild(rejectBtn);

  card.appendChild(actions);
  return card;
}

function renderFormCard(form: PendingForm, s: WorkbenchStrings): HTMLElement {
  const card = el("form", "cv-inline-card");
  card.dataset.kind = "form";

  const values = formValues.get(form.id) ?? {};
  formValues.set(form.id, values);

  const title = el("div", "cv-card-title");
  title.appendChild(createIcon("info", 14));
  title.appendChild(el("span", undefined, form.title));
  card.appendChild(title);

  for (const field of form.fields) {
    const wrap = el("div", "cv-form-field");
    if (field.kind === "boolean") {
      const label = el("label", "cv-checkbox-label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(values[field.name]);
      input.addEventListener("change", () => {
        values[field.name] = input.checked;
      });
      label.appendChild(input);
      label.appendChild(el("span", undefined, field.label));
      wrap.appendChild(label);
    } else if (field.kind === "select") {
      wrap.appendChild(el("label", "cv-form-label", field.label));
      const select = el("select", "cv-select");
      select.required = Boolean(field.required);
      const currentVal = typeof values[field.name] === "string" ? String(values[field.name]) : "";
      for (const opt of field.options ?? []) {
        const option = document.createElement("option");
        option.value = opt.value;
        option.textContent = opt.label;
        if (currentVal === opt.value) {
          option.selected = true;
        }
        select.appendChild(option);
      }
      if (values[field.name] === undefined && field.options && field.options.length > 0) {
        values[field.name] = field.options[0].value;
      }
      select.addEventListener("change", () => {
        values[field.name] = select.value;
      });
      wrap.appendChild(select);
    } else if (field.kind === "multiselect") {
      wrap.appendChild(el("span", "cv-form-label", field.label));
      const selectedSet = new Set<string>(Array.isArray(values[field.name]) ? (values[field.name] as string[]) : []);
      for (const opt of field.options ?? []) {
        const label = el("label", "cv-checkbox-label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = selectedSet.has(opt.value);
        cb.addEventListener("change", () => {
          if (cb.checked) {
            selectedSet.add(opt.value);
          } else {
            selectedSet.delete(opt.value);
          }
          values[field.name] = Array.from(selectedSet);
        });
        label.appendChild(cb);
        label.appendChild(el("span", undefined, opt.label));
        wrap.appendChild(label);
      }
    } else if (field.kind === "textarea") {
      wrap.appendChild(el("label", "cv-form-label", field.label));
      const area = el("textarea", "cv-input");
      area.rows = 3;
      area.required = Boolean(field.required);
      area.placeholder = field.placeholder ?? "";
      area.value = typeof values[field.name] === "string" ? String(values[field.name]) : "";
      area.addEventListener("input", () => {
        values[field.name] = area.value;
      });
      wrap.appendChild(area);
    } else {
      wrap.appendChild(el("label", "cv-form-label", field.label));
      const input = el("input", "cv-input");
      input.type = "text";
      input.required = Boolean(field.required);
      input.placeholder = field.placeholder ?? "";
      input.value = typeof values[field.name] === "string" ? String(values[field.name]) : "";
      input.addEventListener("input", () => {
        values[field.name] = input.value;
      });
      wrap.appendChild(input);
    }
    card.appendChild(wrap);
  }

  const actions = el("div", "cv-card-actions");
  const submitBtn = el("button", "cv-btn cv-btn-primary", s.formSubmit);
  submitBtn.type = "submit";
  actions.appendChild(submitBtn);
  card.appendChild(actions);

  card.addEventListener("submit", (event) => {
    event.preventDefault();
    const answer = { ...values };
    formValues.delete(form.id);
    post({ type: "replyForm", sessionID: form.sessionID, formID: form.id, answer });
  });

  return card;
}

function renderComposerChips(): void {
  chipsEl.replaceChildren();
  chipsEl.hidden = state.attachments.length === 0;
  const s = S();

  for (const att of state.attachments) {
    const chip = el("span", "cv-chip");
    if (att.kind === "image" && (att.preview || att.text)) {
      const img = document.createElement("img");
      img.className = "cv-chip-thumb";
      img.src = att.preview || att.text || "";
      img.alt = att.label;
      chip.appendChild(img);
    } else {
      const icon: IconName =
        att.kind === "folder"
          ? "folder"
          : att.kind === "diagnostics"
            ? "diagnostics"
            : att.kind === "git-diff"
              ? "gitDiff"
              : att.kind === "terminal"
                ? "terminal"
                : att.kind === "agent"
                  ? "bot"
                  : att.kind === "skill"
                    ? "sparkles"
                    : "file";
      chip.appendChild(createIcon(icon, 12));
    }

    const label = el("span", "cv-chip-label", att.label);
    if (att.detail || att.uri) {
      label.title = att.detail || att.uri || att.label;
    }
    chip.appendChild(label);

    const removeBtn = el("button", "cv-chip-remove");
    removeBtn.type = "button";
    removeBtn.setAttribute("aria-label", s.close);
    removeBtn.appendChild(createIcon("x", 11));
    removeBtn.addEventListener("click", () => {
      state.attachments = state.attachments.filter((item) => item.id !== att.id);
      renderComposerChips();
      syncComposerControls();
    });
    chip.appendChild(removeBtn);
    chipsEl.appendChild(chip);
  }
}

function syncComposerControls(): void {
  const s = S();
  const snap = state.snapshot;
  textareaEl.placeholder = s.composerPlaceholder;

  attachBtn.title = s.attachMenu;
  attachBtn.setAttribute("aria-label", s.attachMenu);

  const activeAgentObj = snap?.agents.find((a) => a.id === snap.activeAgent);
  agentBtn.title = s.agentLabel;
  agentBtnText.textContent = activeAgentObj?.name || snap?.activeAgent || s.agentLabel;
  agentBtnDot.style.background = activeAgentObj?.color || "var(--cv-focus)";

  const activeModelObj = getActiveModelInfo();
  modelBtn.title = s.modelLabel;
  modelBtnText.textContent = activeModelObj?.name || snap?.activeModel?.id || s.modelLabel;

  const mode = snap?.approvalMode ?? "semi-auto";
  approvalBtn.title = s.approvalModeLabel;
  approvalBtnText.textContent = getApprovalLabel(mode, s);

  const usedTokens = computeContextTokensUsed();
  const limit = activeModelObj?.contextLimit;
  if (usedTokens > 0 && limit && limit > 0) {
    const pct = Math.min(100, Math.round((usedTokens / limit) * 100));
    ctxMeterBtn.textContent = `${pct}%`;
    ctxMeterBtn.hidden = false;
    ctxMeterBtn.title = `${s.contextUsageLabel}: ${formatCompactTokens(usedTokens)} / ${formatCompactTokens(limit)} (${s.compactSession})`;
  } else if (usedTokens > 0) {
    ctxMeterBtn.textContent = formatCompactTokens(usedTokens);
    ctxMeterBtn.hidden = false;
    ctxMeterBtn.title = `${s.contextUsageLabel}: ${formatCompactTokens(usedTokens)} (${s.compactSession})`;
  } else {
    ctxMeterBtn.hidden = true;
  }

  const running = snap?.running ?? false;
  const gatewayLocked = Boolean(snap?.gateway?.requireAuth && !snap.gateway.authenticated);
  const serverReady = snap?.server.status === undefined || snap.server.status === "ready";
  const hasContent = state.draft.trim().length > 0 || state.attachments.length > 0;

  stopBtn.hidden = !running;
  stopBtn.disabled = !running;
  stopBtn.title = s.stopGeneration;
  stopBtn.setAttribute("aria-label", s.stopGeneration);

  sendBtn.dataset.mode = "send";
  sendBtn.disabled = !hasContent || !serverReady || gatewayLocked;
  sendBtn.title = s.sendPrompt;
  sendBtn.setAttribute("aria-label", s.sendPrompt);
}

function computeContextTokensUsed(): number {
  const session = getActiveSession();
  if (session?.tokens) {
    return session.tokens.input + session.tokens.cacheRead;
  }
  return 0;
}

function autoResizeTextarea(): void {
  textareaEl.style.height = "auto";
  const nextHeight = Math.min(148, Math.max(22, textareaEl.scrollHeight));
  textareaEl.style.height = `${nextHeight}px`;
}

function prefillDraft(text: string, submit = false, focus = true): void {
  state.draft = text;
  textareaEl.value = text;
  autoResizeTextarea();
  persistState();
  syncComposerControls();
  if (submit) {
    submitComposer();
    return;
  }
  updateAutocompleteFromCursor();
  if (focus) {
    textareaEl.focus();
    const len = textareaEl.value.length;
    textareaEl.setSelectionRange(len, len);
  }
}

function submitComposer(): void {
  const snap = state.snapshot;
  if (snap?.server.status !== undefined && snap.server.status !== "ready") {
    return;
  }
  if (snap?.gateway?.requireAuth && !snap.gateway.authenticated) {
    return;
  }

  const rawText = state.draft.trim();
  const attachments = [...state.attachments];
  if (!rawText && attachments.length === 0) {
    return;
  }

  closeAutocomplete();
  state.autoScrollPinned = true;

  if (rawText) {
    state.promptHistory = [rawText, ...state.promptHistory.filter((item) => item !== rawText)].slice(0, MAX_HISTORY_ITEMS);
  }
  state.historyIndex = -1;
  state.savedDraftBeforeHistory = "";

  if (rawText.startsWith("!") && rawText.slice(1).trim()) {
    post({ type: "runShell", command: rawText.slice(1).trim() });
  } else if (rawText.startsWith("/")) {
    const spaceIdx = rawText.indexOf(" ");
    const name = (spaceIdx === -1 ? rawText.slice(1) : rawText.slice(1, spaceIdx)).trim();
    const args = spaceIdx === -1 ? "" : rawText.slice(spaceIdx + 1).trim();
    if (name) {
      post({
        type: "runCommand",
        name,
        ...(args ? { args } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      });
    }
  } else {
    post({
      type: "sendPrompt",
      text: rawText,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(snap?.activeAgent ? { agent: snap.activeAgent } : {}),
      ...(snap?.activeModel ? { model: snap.activeModel } : {}),
    });
  }

  state.draft = "";
  state.attachments = [];
  textareaEl.value = "";
  autoResizeTextarea();
  renderComposerChips();
  persistState();
  syncComposerControls();
}

function updateAutocompleteFromCursor(): void {
  const value = textareaEl.value;
  const cursor = textareaEl.selectionStart ?? value.length;
  const before = value.slice(0, cursor);

  const slashMatch = /^\s*(\/([^\s]*))$/.exec(before);
  if (slashMatch) {
    const query = slashMatch[2].toLowerCase();
    const commands = state.snapshot?.commands ?? [];
    const items: AutocompleteItem[] = commands
      .filter((cmd) => !query || cmd.name.toLowerCase().includes(query) || cmd.description.toLowerCase().includes(query))
      .slice(0, 30)
      .map((cmd) => ({
        id: `cmd:${cmd.name}`,
        kind: "command",
        title: `/${cmd.name}${cmd.argsHint ? ` ${cmd.argsHint}` : ""}`,
        desc: cmd.description,
        tag: cmd.category,
        command: cmd,
      }));

    state.autocomplete = {
      mode: "slash",
      startIndex: before.lastIndexOf("/"),
      query,
      activeIndex: 0,
      items,
      loading: false,
    };
    renderFloatingMenu();
    return;
  }

  const mentionMatch = /(?:^|\s)(@([^\s]*))$/.exec(before);
  if (mentionMatch) {
    const token = mentionMatch[1];
    const query = mentionMatch[2];
    const startIndex = cursor - token.length;
    const lowerQ = query.toLowerCase();
    const s = S();

    const staticItems: AutocompleteItem[] = [
      {
        id: "quick:selection",
        kind: "selection",
        title: "@selection",
        desc: s.attachSelection,
        quickAction: "selection",
      },
      {
        id: "quick:diagnostics",
        kind: "diagnostics",
        title: "@diagnostics",
        desc: s.attachDiagnostics,
        quickAction: "diagnostics",
      },
      {
        id: "quick:git-diff",
        kind: "git-diff",
        title: "@git-diff",
        desc: s.attachGitDiff,
        quickAction: "git-diff",
      },
    ];

    const skillItems: AutocompleteItem[] = (state.snapshot?.skills ?? []).map((sk) => ({
      id: `skill:${sk.id}`,
      kind: "skill",
      title: `@${sk.name}`,
      desc: sk.description,
      tag: "skill",
      mention: { kind: "skill", label: sk.name, detail: sk.path },
    }));

    const agentItems: AutocompleteItem[] = (state.snapshot?.agents ?? []).map((ag) => ({
      id: `agent:${ag.id}`,
      kind: "agent",
      title: `@${ag.id}`,
      desc: ag.description || ag.name,
      tag: "agent",
      mention: { kind: "agent", label: ag.name, detail: ag.id },
    }));

    const localItems = [...staticItems, ...agentItems, ...skillItems].filter(
      (item) => !lowerQ || item.title.toLowerCase().includes(lowerQ) || item.desc.toLowerCase().includes(lowerQ),
    );

    const requestId = `mention-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    state.autocomplete = {
      mode: "mention",
      startIndex,
      query,
      activeIndex: 0,
      items: localItems,
      loading: true,
      requestId,
    };
    renderFloatingMenu();

    if (state.mentionTimer !== undefined) {
      window.clearTimeout(state.mentionTimer);
    }
    state.mentionTimer = window.setTimeout(() => {
      post({ type: "searchMentions", requestId, query });
    }, 150);
    return;
  }

  closeAutocomplete();
}

function closeAutocomplete(): void {
  if (state.mentionTimer !== undefined) {
    window.clearTimeout(state.mentionTimer);
    state.mentionTimer = undefined;
  }
  state.autocomplete = null;
  floatingMenuEl.hidden = true;
  floatingMenuEl.replaceChildren();
}

function applyAutocompleteSelection(item: AutocompleteItem): void {
  const ac = state.autocomplete;
  if (!ac) {
    return;
  }

  if (ac.mode === "slash" && item.command) {
    const cmd = item.command;
    closeAutocomplete();
    if (cmd.instant && !cmd.argsHint) {
      state.draft = "";
      textareaEl.value = "";
      autoResizeTextarea();
      persistState();
      syncComposerControls();
      post({
        type: "runCommand",
        name: cmd.name,
        ...(state.attachments.length > 0 ? { attachments: [...state.attachments] } : {}),
      });
      state.attachments = [];
      renderComposerChips();
      syncComposerControls();
      return;
    }
    prefillDraft(`/${cmd.name} `);
    return;
  }

  const cursor = textareaEl.selectionStart ?? state.draft.length;
  const nextText = `${state.draft.slice(0, ac.startIndex)}${state.draft.slice(cursor)}`.replace(/\s{2,}/g, " ");
  state.draft = nextText;
  textareaEl.value = nextText;
  autoResizeTextarea();
  persistState();
  closeAutocomplete();

  if (item.quickAction === "selection") {
    post({ type: "requestSelection" });
  } else if (item.quickAction === "diagnostics") {
    post({ type: "requestDiagnostics", scope: "auto" });
  } else if (item.quickAction === "git-diff") {
    post({ type: "requestGitDiffAttachment" });
  } else if (item.mention) {
    const m = item.mention;
    addAttachment({
      id: `${m.kind}:${m.uri ?? m.label}`,
      kind: m.kind,
      label: m.label,
      detail: m.detail,
      uri: m.uri,
      text: m.text,
    });
  }
  syncComposerControls();
  textareaEl.focus();
}

function renderFloatingMenu(): void {
  const ac = state.autocomplete;
  const s = S();
  floatingMenuEl.replaceChildren();
  if (!ac) {
    floatingMenuEl.hidden = true;
    return;
  }

  floatingMenuEl.hidden = false;
  floatingMenuEl.appendChild(
    el("div", "cv-menu-header", ac.mode === "slash" ? s.slashCommandsLabel : s.mentionsLabel),
  );

  if (ac.items.length === 0) {
    floatingMenuEl.appendChild(el("div", "cv-menu-item cv-muted", ac.loading ? "..." : s.noMatches));
    return;
  }

  ac.items.forEach((item, index) => {
    const btn = el("button", "cv-menu-item");
    btn.type = "button";
    btn.dataset.active = String(index === ac.activeIndex);
    const main = el("div", "cv-menu-item-main");
    main.appendChild(el("span", "cv-menu-item-title", item.title));
    if (item.desc) {
      main.appendChild(el("span", "cv-menu-item-desc", item.desc));
    }
    btn.appendChild(main);
    if (item.tag) {
      btn.appendChild(el("span", "cv-tag", item.tag));
    }
    btn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      applyAutocompleteSelection(item);
    });
    floatingMenuEl.appendChild(btn);
  });

  const activeEl = floatingMenuEl.querySelector<HTMLElement>('.cv-menu-item[data-active="true"]');
  activeEl?.scrollIntoView({ block: "nearest" });
}

function addAttachment(att: ContextAttachment): void {
  const existingIdx = state.attachments.findIndex((item) => item.id === att.id);
  if (existingIdx !== -1) {
    state.attachments[existingIdx] = att;
  } else {
    state.attachments.push(att);
  }
  renderComposerChips();
  syncComposerControls();
}

function handleImageFile(file: File): void {
  const s = S();
  if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
    showToast(s.invalidImageType, "error");
    return;
  }
  if (!file.type.startsWith("image/")) {
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    showToast(s.imageTooLarge, "error");
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    const dataUrl = typeof reader.result === "string" ? reader.result : undefined;
    if (!dataUrl) {
      return;
    }
    const label = file.name || "pasted-image.png";
    addAttachment({
      id: `image:${label}:${Date.now()}`,
      kind: "image",
      label,
      mimeType: file.type,
      preview: dataUrl,
      text: dataUrl,
    });
  });
  reader.readAsDataURL(file);
}

function setInspectorState(open: boolean, tab?: InspectorTab): void {
  state.inspectorOpen = open;
  if (tab) {
    state.activeTab = tab;
  }
  lastInspectorRenderKey = "";
  persistState();
  syncInspectorLayout();
  renderInspectorTabContent();
  syncHeaderStates();
  post({ type: "inspectorState", open: state.inspectorOpen, tab: state.activeTab });
  if (state.inspectorOpen) {
    post({ type: "refreshInspector", tab: state.activeTab });
  }
}

function syncInspectorLayout(): void {
  workbenchBodyEl.dataset.inspectorOpen = String(state.inspectorOpen);
  inspectorEl.dataset.open = String(state.inspectorOpen);

  const s = S();
  inspectorCloseBtn.title = s.close;
  inspectorCloseBtn.setAttribute("aria-label", s.close);

  for (const tab of INSPECTOR_TABS) {
    const selected = tab === state.activeTab;
    const btn = tabButtons.get(tab);
    const panel = tabPanels.get(tab);
    if (btn) {
      btn.textContent = getTabLabel(tab, s);
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }
    if (panel) {
      if (selected) {
        panel.outer.removeAttribute("hidden");
      } else {
        panel.outer.setAttribute("hidden", "until-found");
      }
    }
  }
}

function renderDiffRow(diff: WorkbenchFileDiff): HTMLElement {
  const row = el("div", "cv-row-card cv-row-clickable");
  row.tabIndex = 0;
  const left = el("div", "cv-row-main");
  const titleLine = el("div", "cv-card-title");
  const dot = el("span", "cv-status-dot");
  dot.dataset.status = diff.status;
  titleLine.appendChild(dot);
  titleLine.appendChild(el("span", "cv-row-title", basenameOf(diff.file)));
  left.appendChild(titleLine);
  left.appendChild(el("div", "cv-row-sub", diff.file));
  row.appendChild(left);

  const stats = el("div", "cv-diff-stats");
  stats.appendChild(el("span", "cv-diff-add", `+${diff.additions}`));
  stats.appendChild(el("span", "cv-diff-del", `-${diff.deletions}`));
  row.appendChild(stats);

  const openDiff = (): void => {
    post({ type: "openPatchDiff", file: diff.file, source: diff.source, patch: diff.patch });
  };
  row.addEventListener("click", openDiff);
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDiff();
    }
  });
  return row;
}

function renderGateFindingRow(finding: GateFinding): HTMLElement {
  const row = el("div", "cv-row-card cv-row-clickable");
  row.tabIndex = 0;
  const main = el("div", "cv-row-main");
  main.appendChild(
    el("div", "cv-row-title", `${finding.rule} (${finding.file}${finding.line ? `:${finding.line}` : ""})`),
  );
  main.appendChild(el("div", "cv-row-sub", finding.message));
  row.appendChild(main);
  row.appendChild(el("span", "cv-tag", finding.severity));
  const open = (): void => post({ type: "openFile", path: finding.file, line: finding.line });
  row.addEventListener("click", open);
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open();
    }
  });
  return row;
}

function renderPresetCard(preset: MaintenancePresetInfo, s: WorkbenchStrings): HTMLElement {
  const locale = currentLocale();
  const row = el("div", "cv-row-card");
  const main = el("div", "cv-row-main");
  const titleRow = el("div", "cv-card-title");
  titleRow.appendChild(el("span", "cv-row-title", locale === "vi" ? preset.titleVi : preset.titleEn));
  titleRow.appendChild(el("span", "cv-badge-muted", s.readOnlyBadge));
  main.appendChild(titleRow);
  main.appendChild(
    el("div", "cv-row-sub", `${preset.cron} — ${locale === "vi" ? preset.descriptionVi : preset.descriptionEn}`),
  );
  row.appendChild(main);

  const installBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm", s.installPreset);
  installBtn.type = "button";
  installBtn.addEventListener("click", () => post({ type: "installPreset", presetID: preset.id }));
  row.appendChild(installBtn);
  return row;
}

function computeInspectorTabKey(snap: WorkbenchSnapshot | undefined): string {
  const locale = currentLocale();
  if (!snap) {
    return `${locale}|${state.activeTab}|empty`;
  }
  switch (state.activeTab) {
    case "changes": {
      const activeSession = getActiveSession();
      return [
        locale,
        "changes",
        activeSession?.id ?? "",
        activeSession?.hasPendingRevert ? "1" : "0",
        snap.vcsBranch ?? "",
        snap.sessionDiffs.map((d) => `${d.file}:${d.status}:${d.additions}:${d.deletions}`).join("|"),
        snap.vcsDiffs.map((d) => `${d.file}:${d.status}:${d.additions}:${d.deletions}`).join("|"),
      ].join("\u0001");
    }
    case "tasks": {
      const childIds = snap.sessions
        .filter((item) => item.parentID === snap.activeSessionId)
        .map((c) => `${c.id}:${c.title}:${c.outcome ?? ""}`)
        .join("|");
      const jobIds = snap.jobs.map((j) => `${j.id}:${j.status}:${j.title}`).join("|");
      return `${locale}|tasks|${childIds}|${jobIds}`;
    }
    case "artifacts":
      return `${locale}|artifacts|${snap.artifacts.map((a) => `${a.id}:${a.title}:${a.createdAt ?? 0}`).join("|")}`;
    case "skills":
      return `${locale}|skills|${snap.workflowProfile}|${state.agentsRosterOpen ? 1 : 0}|${snap.skills.length}|${snap.agents.length}`;
    case "mcp":
      return `${locale}|mcp|${snap.mcpServers.map((m) => `${m.name}:${m.status}:${m.error ?? ""}`).join("|")}`;
    case "schedule":
      return `${locale}|schedule|${snap.gateRunning ? 1 : 0}|${snap.lastGate?.ranAt ?? 0}|${snap.automations.map((a) => `${a.id}:${a.status}:${a.runCount}`).join("|")}|${snap.stats?.prompts ?? 0}:${snap.stats?.steps ?? 0}`;
  }
}

function renderInspectorTabContent(): void {
  const snap = state.snapshot;
  const s = S();
  const activePanel = tabPanels.get(state.activeTab);
  if (!activePanel) {
    return;
  }
  const nextKey = computeInspectorTabKey(snap);
  if (nextKey === lastInspectorRenderKey) {
    return;
  }
  lastInspectorRenderKey = nextKey;
  const inner = activePanel.inner;
  inner.replaceChildren();

  if (!snap) {
    inner.appendChild(el("div", "cv-muted", "..."));
    return;
  }

  if (state.activeTab === "changes") {
    const activeSession = getActiveSession();
    if (activeSession?.hasPendingRevert) {
      const revertActions = el("div", "cv-card-actions");
      const commitBtn = el("button", "cv-btn cv-btn-primary cv-btn-sm", s.commitRevert);
      commitBtn.type = "button";
      commitBtn.addEventListener("click", () => post({ type: "commitRevert", sessionID: activeSession.id }));
      const clearBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm", s.clearRevert);
      clearBtn.type = "button";
      clearBtn.addEventListener("click", () => post({ type: "clearRevert", sessionID: activeSession.id }));
      revertActions.appendChild(commitBtn);
      revertActions.appendChild(clearBtn);
      inner.appendChild(revertActions);
    }

    inner.appendChild(el("h3", "cv-section-title", s.changesSessionHeading));
    if (snap.sessionDiffs.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noChanges));
    } else {
      for (const diff of snap.sessionDiffs) {
        inner.appendChild(renderDiffRow(diff));
      }
    }

    const vcsTitle = el("h3", "cv-section-title");
    vcsTitle.appendChild(el("span", undefined, s.changesVcsHeading));
    if (snap.vcsBranch) {
      vcsTitle.appendChild(el("span", "cv-badge-muted", snap.vcsBranch));
    }
    inner.appendChild(vcsTitle);
    if (snap.vcsDiffs.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noChanges));
    } else {
      for (const diff of snap.vcsDiffs) {
        inner.appendChild(renderDiffRow(diff));
      }
    }
    return;
  }

  if (state.activeTab === "tasks") {
    const childSessions = snap.sessions.filter((item) => item.parentID === snap.activeSessionId);
    inner.appendChild(el("h3", "cv-section-title", s.tasksSubagentsHeading));
    if (childSessions.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noTasks));
    } else {
      for (const child of childSessions) {
        const row = el("div", "cv-row-card cv-row-clickable");
        const main = el("div", "cv-row-main");
        main.appendChild(el("div", "cv-row-title", child.title || child.id));
        main.appendChild(el("div", "cv-row-sub", [child.agent, child.outcome].filter(Boolean).join(" • ")));
        row.appendChild(main);
        row.addEventListener("click", () => post({ type: "selectSession", sessionID: child.id }));
        inner.appendChild(row);
      }
    }

    inner.appendChild(el("h3", "cv-section-title", s.tasksJobsHeading));
    if (snap.jobs.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noTasks));
    } else {
      for (const job of snap.jobs) {
        const row = el("div", "cv-row-card");
        const main = el("div", "cv-row-main");
        main.appendChild(el("div", "cv-row-title", job.title || job.id));
        main.appendChild(el("div", "cv-row-sub", `${job.kind} • ${job.status}`));
        row.appendChild(main);
        if (job.status === "running" || job.status === "queued" || job.status === "pending") {
          const cancelBtn = el("button", "cv-btn cv-btn-danger cv-btn-sm", s.cancelJob);
          cancelBtn.type = "button";
          cancelBtn.addEventListener("click", () => post({ type: "cancelJob", jobID: job.id }));
          row.appendChild(cancelBtn);
        }
        inner.appendChild(row);
      }
    }
    return;
  }

  if (state.activeTab === "artifacts") {
    inner.appendChild(el("h3", "cv-section-title", s.artifactsHeading));
    if (snap.artifacts.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noArtifacts));
    } else {
      for (const art of snap.artifacts) {
        const row = el("div", "cv-row-card cv-row-clickable");
        const main = el("div", "cv-row-main");
        main.appendChild(el("div", "cv-row-title", art.title));
        main.appendChild(el("div", "cv-row-sub", `${art.provider} • ${art.entry}`));
        row.appendChild(main);
        row.appendChild(createIcon("externalLink", 13));
        row.addEventListener("click", () =>
          post({ type: "openArtifact", id: art.id, title: art.title, url: art.url, entry: art.entry }),
        );
        inner.appendChild(row);
      }
    }
    return;
  }

  if (state.activeTab === "skills") {
    const header = el("div", "cv-section-title");
    header.appendChild(el("span", undefined, s.tabSkills));
    header.appendChild(el("span", "cv-tag", `${s.skillsProfileLabel}: ${snap.workflowProfile}`));
    inner.appendChild(header);

    const searchInput = el("input", "cv-input");
    searchInput.type = "search";
    searchInput.placeholder = s.skillsSearchPlaceholder;
    searchInput.value = state.skillSearchQuery;
    const skillsContainer = el("div", "cv-stack-sm");
    searchInput.addEventListener("input", () => {
      state.skillSearchQuery = searchInput.value;
      renderSkillCards(skillsContainer, snap.skills, s);
    });
    inner.appendChild(searchInput);

    renderSkillCards(skillsContainer, snap.skills, s);
    inner.appendChild(skillsContainer);

    const rosterDetails = el("details", "cv-details-card");
    rosterDetails.open = state.agentsRosterOpen;
    rosterDetails.addEventListener("toggle", () => {
      state.agentsRosterOpen = rosterDetails.open;
      persistState();
    });
    const rosterSummary = el("summary", "cv-details-summary");
    rosterSummary.appendChild(createIcon("bot", 13));
    rosterSummary.appendChild(el("span", "cv-details-title", s.agentsRosterTitle));
    rosterSummary.appendChild(el("span", "cv-details-meta", String(snap.agents.length)));
    rosterDetails.appendChild(rosterSummary);

    const rosterBody = el("div", "cv-details-body cv-stack-sm");
    for (const agent of snap.agents) {
      rosterBody.appendChild(renderAgentRow(agent, s));
    }
    rosterDetails.appendChild(rosterBody);
    inner.appendChild(rosterDetails);
    return;
  }

  if (state.activeTab === "mcp") {
    inner.appendChild(el("h3", "cv-section-title", s.mcpHeading));
    if (snap.mcpServers.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noMcp));
    } else {
      for (const srv of snap.mcpServers) {
        const row = el("div", "cv-row-card");
        const main = el("div", "cv-row-main");
        const titleRow = el("div", "cv-card-title");
        const dot = el("span", "cv-status-dot");
        dot.dataset.status = srv.status;
        titleRow.appendChild(dot);
        titleRow.appendChild(el("span", "cv-row-title", srv.title || srv.name));
        main.appendChild(titleRow);
        main.appendChild(el("div", "cv-row-sub", srv.error ? `${srv.status}: ${srv.error}` : srv.status));
        row.appendChild(main);

        const connected = srv.status === "connected";
        const toggleBtn = el(
          "button",
          "cv-btn cv-btn-secondary cv-btn-sm",
          connected ? s.mcpDisconnect : s.mcpConnect,
        );
        toggleBtn.type = "button";
        toggleBtn.addEventListener("click", () =>
          post({ type: "toggleMcp", server: srv.name, action: connected ? "disconnect" : "connect" }),
        );
        row.appendChild(toggleBtn);
        inner.appendChild(row);
      }
    }
    return;
  }

  // Schedule & Gate Tab
  inner.appendChild(el("h3", "cv-section-title", s.scheduleAutomationsHeading));
  if (snap.automations.length === 0) {
    inner.appendChild(el("div", "cv-muted", s.noAutomations));
  } else {
    for (const auto of snap.automations) {
      const row = el("div", "cv-row-card");
      const main = el("div", "cv-row-main");
      const titleLine = el("div", "cv-card-title");
      titleLine.appendChild(el("span", "cv-row-title", auto.name));
      if (auto.readOnly) {
        titleLine.appendChild(el("span", "cv-badge-muted", s.readOnlyBadge));
      }
      main.appendChild(titleLine);
      main.appendChild(el("div", "cv-row-sub", `${auto.triggerLabel} • ${auto.status} (${auto.runCount})`));
      row.appendChild(main);

      const actions = el("div", "cv-row-actions");
      const runBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm", s.runNow);
      runBtn.type = "button";
      runBtn.addEventListener("click", () =>
        post({ type: "automationAction", automationID: auto.id, action: "run" }),
      );
      actions.appendChild(runBtn);

      const isPaused = auto.status === "paused";
      const toggleBtn = el("button", "cv-icon-btn");
      toggleBtn.type = "button";
      toggleBtn.title = isPaused ? s.resume : s.pause;
      toggleBtn.appendChild(createIcon(isPaused ? "play" : "pause", 12));
      toggleBtn.addEventListener("click", () =>
        post({ type: "automationAction", automationID: auto.id, action: isPaused ? "resume" : "pause" }),
      );
      actions.appendChild(toggleBtn);

      const delBtn = el("button", "cv-icon-btn");
      delBtn.type = "button";
      delBtn.title = s.deleteLabel;
      delBtn.appendChild(createIcon("trash", 12));
      delBtn.addEventListener("click", () =>
        post({ type: "automationAction", automationID: auto.id, action: "delete" }),
      );
      actions.appendChild(delBtn);

      row.appendChild(actions);
      inner.appendChild(row);
    }
  }

  if (snap.maintenancePresets.length > 0) {
    inner.appendChild(el("h3", "cv-section-title", s.maintenancePresetsHeading));
    for (const preset of snap.maintenancePresets) {
      inner.appendChild(renderPresetCard(preset, s));
    }
  }

  inner.appendChild(el("h3", "cv-section-title", s.qualityGateHeading));
  const scanBtn = el(
    "button",
    "cv-btn cv-btn-primary cv-btn-sm",
    snap.gateRunning ? s.scanning : s.runSecretScan,
  );
  scanBtn.type = "button";
  scanBtn.disabled = snap.gateRunning;
  scanBtn.addEventListener("click", () => post({ type: "runGate" }));
  inner.appendChild(scanBtn);

  if (snap.lastGate) {
    inner.appendChild(el("div", "cv-muted", snap.lastGate.summary));
    if (snap.lastGate.findings.length === 0) {
      inner.appendChild(el("div", "cv-muted", s.noFindings));
    } else {
      for (const finding of snap.lastGate.findings) {
        inner.appendChild(renderGateFindingRow(finding));
      }
    }
  }

  if (snap.stats) {
    inner.appendChild(el("h3", "cv-section-title", s.sessionStatsHeading));
    const grid = el("div", "cv-stats-grid");
    const totalTokens = snap.stats.tokens
      ? snap.stats.tokens.input + snap.stats.tokens.output + snap.stats.tokens.reasoning
      : 0;
    const boxes: readonly { readonly val: string; readonly label: string }[] = [
      { val: String(snap.stats.sessions), label: s.statsSessions },
      { val: String(snap.stats.prompts), label: s.statsPrompts },
      { val: String(snap.stats.steps), label: s.statsSteps },
      { val: formatCompactTokens(totalTokens), label: s.statsTokens },
    ];
    for (const b of boxes) {
      const box = el("div", "cv-stat-box");
      box.appendChild(el("div", "cv-stat-val", b.val));
      box.appendChild(el("div", "cv-stat-label", b.label));
      grid.appendChild(box);
    }
    inner.appendChild(grid);
  }
}

function renderSkillCards(container: HTMLElement, skills: WorkbenchSnapshot["skills"], s: WorkbenchStrings): void {
  container.replaceChildren();
  const query = state.skillSearchQuery.trim().toLowerCase();
  const filtered = skills.filter(
    (sk) => !query || sk.name.toLowerCase().includes(query) || sk.description.toLowerCase().includes(query),
  );
  if (filtered.length === 0) {
    container.appendChild(el("div", "cv-muted", s.noSkills));
    return;
  }
  for (const sk of filtered) {
    const row = el("div", "cv-row-card");
    const main = el("div", "cv-row-main");
    const titleRow = el("div", "cv-card-title");
    titleRow.appendChild(el("span", "cv-row-title", sk.name));
    titleRow.appendChild(el("span", "cv-tag", sk.autoinvoke ? s.skillsAutoBadge : s.skillsManualBadge));
    main.appendChild(titleRow);
    main.appendChild(el("div", "cv-row-sub", sk.description));
    row.appendChild(main);

    const actions = el("div", "cv-row-actions");
    const useBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm", s.skillsInsertCmd);
    useBtn.type = "button";
    useBtn.addEventListener("click", () => prefillDraft(`/${sk.name} `));
    const openBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm", s.skillsOpenFile);
    openBtn.type = "button";
    openBtn.addEventListener("click", () => post({ type: "openSkillFile", path: sk.path }));
    actions.appendChild(useBtn);
    actions.appendChild(openBtn);
    row.appendChild(actions);
    container.appendChild(row);
  }
}

function renderAgentRow(agent: WorkbenchAgent, s: WorkbenchStrings): HTMLElement {
  const row = el("div", "cv-row-card");
  const main = el("div", "cv-row-main");
  const titleLine = el("div", "cv-card-title");
  const dot = el("span", "cv-dot-swatch");
  if (agent.color) {
    dot.style.background = agent.color;
  }
  titleLine.appendChild(dot);
  titleLine.appendChild(el("span", "cv-row-title", agent.name));
  titleLine.appendChild(el("span", "cv-tag", agent.mode));
  if (agent.readOnly) {
    titleLine.appendChild(el("span", "cv-badge-muted", s.readOnlyBadge));
  }
  main.appendChild(titleLine);
  if (agent.description) {
    main.appendChild(el("div", "cv-row-sub", agent.description));
  }
  row.appendChild(main);
  return row;
}

function renderAll(): void {
  syncHeaderStates();
  const showWorkbench = renderSseAndServerOrWebUi();
  if (!showWorkbench) {
    return;
  }
  renderFocusStrip();
  renderStream();
  renderInlineCards();
  const locale = currentLocale();
  if (locale !== lastChipsLocale) {
    lastChipsLocale = locale;
    renderComposerChips();
  }
  syncComposerControls();
  syncInspectorLayout();
  if (state.inspectorOpen) {
    renderInspectorTabContent();
  }
  if (state.openPopup) {
    renderPopoverContent();
  }
}

function mountShell(): void {
  const host = document.getElementById("workbench-root") ?? document.getElementById("root") ?? document.body;
  host.replaceChildren();

  rootEl = el("div", "cv-shell");

  // Sticky Header
  const header = el("header", "cv-header");
  const headerLeft = el("div", "cv-header-left");
  headerBrandEl = el("div", "cv-header-brand");
  headerBrandEl.hidden = true;
  headerBrandEl.appendChild(createIcon("lock", 13));
  headerBrandEl.appendChild(el("span", "cv-header-brand-text", S().brand));
  headerLeft.appendChild(headerBrandEl);

  sessionTriggerBtn = el("button", "cv-session-trigger");
  sessionTriggerBtn.type = "button";
  sessionRunningDot = el("span", "cv-pulse-dot");
  sessionRunningDot.hidden = true;
  sessionTriggerTitle = el("span", "cv-session-trigger-title", S().brand);
  sessionTriggerBtn.appendChild(sessionRunningDot);
  sessionTriggerBtn.appendChild(sessionTriggerTitle);
  sessionTriggerBtn.appendChild(createIcon("chevronDown", 12));
  sessionTriggerBtn.addEventListener("click", () => openPopoverFor("sessions", sessionTriggerBtn));
  headerLeft.appendChild(sessionTriggerBtn);

  const headerRight = el("div", "cv-header-right");
  newChatBtn = el("button", "cv-icon-btn");
  newChatBtn.type = "button";
  newChatBtn.appendChild(createIcon("plus", 14));
  newChatBtn.addEventListener("click", () => {
    closePopover();
    post({ type: "createSession" });
  });

  inspectorToggleBtn = el("button", "cv-icon-btn");
  inspectorToggleBtn.type = "button";
  inspectorToggleBtn.appendChild(createIcon("panelRight", 14));
  inspectorBadge = el("span", "cv-badge");
  inspectorBadge.hidden = true;
  inspectorToggleBtn.appendChild(inspectorBadge);
  inspectorToggleBtn.addEventListener("click", () => {
    setInspectorState(!state.inspectorOpen);
  });

  moreBtn = el("button", "cv-icon-btn");
  moreBtn.type = "button";
  moreBtn.appendChild(createIcon("moreVertical", 14));
  moreBtn.addEventListener("click", () => openPopoverFor("more", moreBtn));

  headerRight.appendChild(newChatBtn);
  headerRight.appendChild(inspectorToggleBtn);
  headerRight.appendChild(moreBtn);
  header.appendChild(headerLeft);
  header.appendChild(headerRight);
  rootEl.appendChild(header);

  // SSE status strip
  sseStripEl = el("div", "cv-sse-strip");
  sseStripEl.hidden = true;
  sseStripEl.appendChild(createIcon("spinner", 12));
  sseStripText = el("span");
  sseStripEl.appendChild(sseStripText);
  rootEl.appendChild(sseStripEl);

  // Server startup / error view
  serverStateEl = el("div", "cv-state-view");
  serverStateEl.hidden = true;
  rootEl.appendChild(serverStateEl);

  // Managed Gateway Sign-In gate
  gatewayGateEl = el("div", "cv-gateway-gate");
  gatewayGateEl.hidden = true;
  rootEl.appendChild(gatewayGateEl);

  // Classic Web UI wrapper
  webuiWrapEl = el("div", "cv-webui-wrap");
  webuiWrapEl.hidden = true;
  const webuiBar = el("div", "cv-webui-bar");
  webuiBarTitle = el("span");
  webuiSwitchBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm");
  webuiSwitchBtn.type = "button";
  webuiSwitchBtn.addEventListener("click", () => post({ type: "setViewMode", mode: "native" }));
  webuiBar.appendChild(webuiBarTitle);
  webuiBar.appendChild(webuiSwitchBtn);
  webuiFrameEl = document.createElement("iframe");
  webuiFrameEl.className = "cv-webui-frame";
  webuiFrameEl.setAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups",
  );
  webuiWrapEl.appendChild(webuiBar);
  webuiWrapEl.appendChild(webuiFrameEl);
  rootEl.appendChild(webuiWrapEl);

  // Workbench Body
  workbenchBodyEl = el("div", "cv-workbench-body");
  const mainCol = el("div", "cv-main-column");

  // Pinned Focus Strip
  focusStripDetails = el("details", "cv-focus-strip");
  focusStripDetails.hidden = true;
  focusStripDetails.addEventListener("toggle", () => {
    if (focusStripDetails.open) {
      expandedDetails.add("focus-strip");
    } else {
      expandedDetails.delete("focus-strip");
    }
  });
  const focusSummary = el("summary", "cv-focus-summary");
  focusPulseDot = el("span", "cv-pulse-dot");
  focusTextEl = el("span", "cv-focus-text");
  focusCountEl = el("span", "cv-focus-count");
  focusSummary.appendChild(focusPulseDot);
  focusSummary.appendChild(focusTextEl);
  focusSummary.appendChild(focusCountEl);
  focusStripDetails.appendChild(focusSummary);
  focusStepsEl = el("ul", "cv-steps-list");
  focusStripDetails.appendChild(focusStepsEl);
  mainCol.appendChild(focusStripDetails);

  // Stream Canvas
  streamEl = el("main", "cv-stream");
  streamEl.addEventListener("scroll", () => {
    const distanceFromBottom = streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight;
    state.autoScrollPinned = distanceFromBottom <= 56;
  });
  mainCol.appendChild(streamEl);

  // Inline Cards Zone
  inlineCardsEl = el("div", "cv-stack-sm");
  inlineCardsEl.hidden = true;
  mainCol.appendChild(inlineCardsEl);

  // Composer Zone (mounted once so focus and text selection never reset on snapshot)
  composerZoneEl = el("div", "cv-composer-zone");
  floatingMenuEl = el("div", "cv-floating-menu");
  floatingMenuEl.hidden = true;
  composerZoneEl.appendChild(floatingMenuEl);

  composerEl = el("div", "cv-composer");
  dropOverlayEl = el("div", "cv-drop-overlay", S().dropFilesHint);
  dropOverlayEl.hidden = true;
  composerEl.appendChild(dropOverlayEl);

  chipsEl = el("div", "cv-chips");
  chipsEl.hidden = true;
  composerEl.appendChild(chipsEl);

  textareaEl = el("textarea", "cv-textarea");
  textareaEl.rows = 1;
  textareaEl.value = state.draft;
  textareaEl.addEventListener("input", () => {
    state.draft = textareaEl.value;
    state.historyIndex = -1;
    autoResizeTextarea();
    persistState();
    syncComposerControls();
    updateAutocompleteFromCursor();
  });
  textareaEl.addEventListener("keydown", handleComposerKeydown);
  textareaEl.addEventListener("paste", handleComposerPaste);
  composerEl.appendChild(textareaEl);

  const composerBar = el("div", "cv-composer-bar");
  const pillsLeft = el("div", "cv-composer-pills");

  attachBtn = el("button", "cv-icon-btn");
  attachBtn.type = "button";
  attachBtn.appendChild(createIcon("plus", 14));
  attachBtn.addEventListener("click", () => openPopoverFor("attach", attachBtn));
  pillsLeft.appendChild(attachBtn);

  agentBtn = el("button", "cv-pill-btn");
  agentBtn.type = "button";
  agentBtnDot = el("span", "cv-dot-swatch");
  agentBtnText = el("span", "cv-pill-text");
  agentBtn.appendChild(agentBtnDot);
  agentBtn.appendChild(agentBtnText);
  agentBtn.appendChild(createIcon("chevronDown", 11));
  agentBtn.addEventListener("click", () => openPopoverFor("agent", agentBtn));
  pillsLeft.appendChild(agentBtn);

  modelBtn = el("button", "cv-pill-btn");
  modelBtn.type = "button";
  modelBtn.appendChild(createIcon("cpu", 12));
  modelBtnText = el("span", "cv-pill-text");
  modelBtn.appendChild(modelBtnText);
  modelBtn.appendChild(createIcon("chevronDown", 11));
  modelBtn.addEventListener("click", () => openPopoverFor("model", modelBtn));
  pillsLeft.appendChild(modelBtn);

  approvalBtn = el("button", "cv-pill-btn");
  approvalBtn.type = "button";
  approvalBtnText = el("span", "cv-pill-text");
  approvalBtn.appendChild(approvalBtnText);
  approvalBtn.appendChild(createIcon("chevronDown", 11));
  approvalBtn.addEventListener("click", () => openPopoverFor("approval", approvalBtn));
  pillsLeft.appendChild(approvalBtn);

  const pillsRight = el("div", "cv-composer-right");
  ctxMeterBtn = el("button", "cv-ctx-meter");
  ctxMeterBtn.type = "button";
  ctxMeterBtn.hidden = true;
  ctxMeterBtn.addEventListener("click", () => {
    post({ type: "compactSession", sessionID: state.snapshot?.activeSessionId });
  });
  pillsRight.appendChild(ctxMeterBtn);

  stopBtn = el("button", "cv-stop-btn");
  stopBtn.type = "button";
  stopBtn.hidden = true;
  stopBtn.appendChild(createIcon("stop", 13));
  stopBtn.addEventListener("click", () => {
    const snap = state.snapshot;
    if (snap?.running) {
      post({ type: "interruptSession", sessionID: snap.activeSessionId });
    }
  });
  pillsRight.appendChild(stopBtn);

  sendBtn = el("button", "cv-send-btn");
  sendBtn.type = "button";
  sendBtn.appendChild(createIcon("send", 14));
  sendBtn.addEventListener("click", submitComposer);
  pillsRight.appendChild(sendBtn);

  composerBar.appendChild(pillsLeft);
  composerBar.appendChild(pillsRight);
  composerEl.appendChild(composerBar);

  setupComposerDragDrop();
  composerZoneEl.appendChild(composerEl);
  mainCol.appendChild(composerZoneEl);
  workbenchBodyEl.appendChild(mainCol);

  // Auxiliary Inspector Drawer
  inspectorEl = el("aside", "cv-inspector");
  const inspectorHead = el("div", "cv-inspector-head");
  const tablist = el("div", "cv-tablist");
  tablist.setAttribute("role", "tablist");
  tablist.setAttribute("aria-label", S().inspector);

  const panelsWrap = el("div", "cv-inspector-panels");
  tabButtons.clear();
  tabPanels.clear();

  for (const tab of INSPECTOR_TABS) {
    const tabId = `cv-tab-${tab}`;
    const panelId = `cv-panel-${tab}`;
    const btn = el("button", "cv-tab");
    btn.type = "button";
    btn.id = tabId;
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-controls", panelId);
    btn.addEventListener("click", () => setInspectorState(true, tab));
    btn.addEventListener("keydown", (event) => handleTabKeydown(event, tab));
    tablist.appendChild(btn);
    tabButtons.set(tab, btn);

    const outer = el("div");
    outer.id = panelId;
    outer.setAttribute("role", "tabpanel");
    outer.setAttribute("aria-labelledby", tabId);
    outer.addEventListener("beforematch", () => {
      setInspectorState(true, tab);
    });
    const inner = el("div", "cv-panel-inner");
    outer.appendChild(inner);
    panelsWrap.appendChild(outer);
    tabPanels.set(tab, { outer, inner });
  }

  inspectorCloseBtn = el("button", "cv-icon-btn");
  inspectorCloseBtn.type = "button";
  inspectorCloseBtn.appendChild(createIcon("x", 13));
  inspectorCloseBtn.addEventListener("click", () => setInspectorState(false));

  inspectorHead.appendChild(tablist);
  inspectorHead.appendChild(inspectorCloseBtn);
  inspectorEl.appendChild(inspectorHead);
  inspectorEl.appendChild(panelsWrap);
  workbenchBodyEl.appendChild(inspectorEl);

  rootEl.appendChild(workbenchBodyEl);

  // Subtle Managed Gateway account bar (hidden unless gateway configured & authenticated)
  gatewayBarEl = el("footer", "cv-gateway-bar");
  gatewayBarEl.hidden = true;
  gatewayChipEl = el("div", "cv-gateway-chip");
  gatewayChipEl.appendChild(createIcon("user", 12));
  gatewayChipText = el("span", "cv-gateway-chip-email");
  gatewayChipEl.appendChild(gatewayChipText);
  gatewaySignOutBtn = el("button", "cv-btn cv-btn-secondary cv-btn-sm cv-gateway-signout");
  gatewaySignOutBtn.type = "button";
  gatewaySignOutBtn.appendChild(createIcon("logOut", 11));
  gatewaySignOutLabel = el("span", undefined, S().gatewaySignOut);
  gatewaySignOutBtn.appendChild(gatewaySignOutLabel);
  gatewaySignOutBtn.addEventListener("click", () => {
    post({ type: "gatewaySignOut" });
  });
  gatewayBarEl.appendChild(gatewayChipEl);
  gatewayBarEl.appendChild(gatewaySignOutBtn);
  rootEl.appendChild(gatewayBarEl);

  // Shared Popover & Toast
  popoverEl = el("div", "cv-popover-menu");
  popoverEl.setAttribute("popover", "manual");
  popoverEl.hidden = true;
  rootEl.appendChild(popoverEl);

  toastEl = el("div", "cv-toast");
  toastEl.hidden = true;
  toastEl.setAttribute("role", "status");
  rootEl.appendChild(toastEl);

  host.appendChild(rootEl);
  autoResizeTextarea();
  renderAll();
}

function handleTabKeydown(event: KeyboardEvent, current: InspectorTab): void {
  const index = INSPECTOR_TABS.indexOf(current);
  let targetIndex = -1;
  if (event.key === "ArrowRight") {
    targetIndex = (index + 1) % INSPECTOR_TABS.length;
  } else if (event.key === "ArrowLeft") {
    targetIndex = (index - 1 + INSPECTOR_TABS.length) % INSPECTOR_TABS.length;
  } else if (event.key === "Home") {
    targetIndex = 0;
  } else if (event.key === "End") {
    targetIndex = INSPECTOR_TABS.length - 1;
  } else {
    return;
  }
  event.preventDefault();
  const nextTab = INSPECTOR_TABS[targetIndex];
  setInspectorState(true, nextTab);
  tabButtons.get(nextTab)?.focus();
}

function handleComposerKeydown(event: KeyboardEvent): void {
  const ac = state.autocomplete;
  if (ac) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (ac.items.length > 0) {
        ac.activeIndex = (ac.activeIndex + 1) % ac.items.length;
        renderFloatingMenu();
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (ac.items.length > 0) {
        ac.activeIndex = (ac.activeIndex - 1 + ac.items.length) % ac.items.length;
        renderFloatingMenu();
      }
      return;
    }
    if (event.key === "Home" && ac.items.length > 0) {
      event.preventDefault();
      ac.activeIndex = 0;
      renderFloatingMenu();
      return;
    }
    if (event.key === "End" && ac.items.length > 0) {
      event.preventDefault();
      ac.activeIndex = ac.items.length - 1;
      renderFloatingMenu();
      return;
    }
    if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
      const selected = ac.items[ac.activeIndex];
      if (selected) {
        event.preventDefault();
        applyAutocompleteSelection(selected);
        return;
      }
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeAutocomplete();
      return;
    }
  }

  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submitComposer();
    return;
  }

  const cursor = textareaEl.selectionStart ?? 0;
  const end = textareaEl.selectionEnd ?? cursor;
  if (cursor === end && state.promptHistory.length > 0) {
    if (event.key === "ArrowUp" && !textareaEl.value.slice(0, cursor).includes("\n")) {
      event.preventDefault();
      if (state.historyIndex === -1) {
        state.savedDraftBeforeHistory = state.draft;
      }
      if (state.historyIndex + 1 < state.promptHistory.length) {
        state.historyIndex += 1;
        state.draft = state.promptHistory[state.historyIndex];
        textareaEl.value = state.draft;
        autoResizeTextarea();
        syncComposerControls();
      }
      return;
    }
    if (
      event.key === "ArrowDown" &&
      state.historyIndex !== -1 &&
      !textareaEl.value.slice(cursor).includes("\n")
    ) {
      event.preventDefault();
      state.historyIndex -= 1;
      state.draft = state.historyIndex === -1 ? state.savedDraftBeforeHistory : state.promptHistory[state.historyIndex];
      textareaEl.value = state.draft;
      autoResizeTextarea();
      syncComposerControls();
    }
  }
}

function handleComposerPaste(event: ClipboardEvent): void {
  const items = event.clipboardData?.items;
  if (!items) {
    return;
  }
  let handledImage = false;
  for (const item of items) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file && (file.type.startsWith("image/") || file.name.toLowerCase().endsWith(".svg"))) {
        handleImageFile(file);
        handledImage = true;
      }
    }
  }
  if (handledImage) {
    event.preventDefault();
  }
}

function setupComposerDragDrop(): void {
  composerEl.addEventListener("dragenter", (event) => {
    event.preventDefault();
    state.dragDepth += 1;
    dropOverlayEl.textContent = S().dropFilesHint;
    dropOverlayEl.hidden = false;
  });
  composerEl.addEventListener("dragover", (event) => {
    event.preventDefault();
  });
  composerEl.addEventListener("dragleave", () => {
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) {
      dropOverlayEl.hidden = true;
    }
  });
  composerEl.addEventListener("drop", (event) => {
    event.preventDefault();
    state.dragDepth = 0;
    dropOverlayEl.hidden = true;

    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      for (const file of files) {
        if (file.type.startsWith("image/") || file.name.toLowerCase().endsWith(".svg")) {
          handleImageFile(file);
        } else {
          const maybeRef = parseFileReference(file.name);
          addAttachment({
            id: `file:${file.name}:${Date.now()}`,
            kind: "file",
            label: file.name,
            uri: maybeRef?.path ?? file.name,
          });
        }
      }
      return;
    }

    const uriList = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain");
    if (uriList) {
      for (const line of uriList.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) {
          continue;
        }
        const parsed = parseFileReference(trimmed);
        const pathValue = parsed?.path ?? trimmed;
        addAttachment({
          id: `file:${pathValue}`,
          kind: "file",
          label: basenameOf(pathValue),
          uri: pathValue,
        });
      }
    }
  });
}

function handleHostMessage(message: HostToWorkbenchMessage): void {
  if (message.type === "snapshot") {
    state.snapshot = message.snapshot;
    renderAll();
    return;
  }

  if (message.type === "serverStatus") {
    const nextServer: WorkbenchServerState = {
      status: message.status,
      url: message.url,
      origin: message.origin,
      managed: message.managed,
      errorCode: message.errorCode,
      message: message.message,
      version: state.snapshot?.server.version,
    };
    if (state.snapshot) {
      state.snapshot = { ...state.snapshot, server: nextServer };
      renderAll();
    } else {
      state.earlyServer = nextServer;
      renderSseAndServerOrWebUi();
    }
    return;
  }

  if (message.type === "streamDelta") {
    applyStreamDelta(message.sessionID, message.messageID, message.kind, message.ordinal, message.delta);
    return;
  }

  if (message.type === "insertContext") {
    const att: ContextAttachment = message.attachment ?? {
      id: `${message.contextType}:${message.source ?? Date.now()}`,
      kind: message.contextType,
      label: message.source || (message.contextType === "selection" ? S().attachSelection : S().attachDiagnostics),
      text: message.text,
    };
    addAttachment(att);
    textareaEl.focus();
    return;
  }

  if (message.type === "prefillComposer") {
    prefillDraft(message.text, Boolean(message.submit), message.focus !== false);
    return;
  }

  if (message.type === "mentionResults") {
    const ac = state.autocomplete;
    if (!ac || ac.mode !== "mention" || ac.requestId !== message.requestId) {
      return;
    }
    const localPrefix = ac.items.filter((item) => item.quickAction || item.kind === "agent" || item.kind === "skill");
    const remoteItems: AutocompleteItem[] = message.items.map((m) => ({
      id: `remote:${m.kind}:${m.uri ?? m.label}`,
      kind: m.kind,
      title: m.label,
      desc: m.detail || m.uri || "",
      tag: m.kind,
      mention: m,
    }));
    ac.items = [...localPrefix, ...remoteItems];
    ac.loading = false;
    ac.activeIndex = 0;
    renderFloatingMenu();
    return;
  }

  if (message.type === "openInspector") {
    setInspectorState(true, message.tab);
    return;
  }

  if (message.type === "localeChanged") {
    state.localeOverride = message.locale;
    if (state.snapshot) {
      state.snapshot = { ...state.snapshot, locale: message.locale };
    }
    renderAll();
    return;
  }

  if (message.type === "notification") {
    showToast(message.message, message.level);
    return;
  }

  if (message.type === "promptFailed") {
    let restored = false;
    if (!state.draft.trim() && message.text) {
      state.draft = message.text;
      textareaEl.value = message.text;
      autoResizeTextarea();
      restored = true;
    }
    if (state.attachments.length === 0 && message.attachments && message.attachments.length > 0) {
      state.attachments = [...message.attachments];
      renderComposerChips();
      restored = true;
    }
    if (restored) {
      persistState();
      syncComposerControls();
      textareaEl.focus();
    }
  }
}

window.addEventListener("message", (event: MessageEvent<HostToWorkbenchMessage>) => {
  const data = event.data;
  if (!data || typeof data !== "object" || typeof data.type !== "string") {
    return;
  }
  handleHostMessage(data);
});

window.addEventListener("pointerdown", (event: PointerEvent) => {
  if (!state.openPopup) {
    return;
  }
  const target = event.target as Node | null;
  if (target && (popoverEl.contains(target) || state.popupTrigger?.contains(target))) {
    return;
  }
  closePopover();
});

window.addEventListener("keydown", (event: KeyboardEvent) => {
  if (event.key === "Escape") {
    if (state.openPopup) {
      closePopover();
    } else if (state.autocomplete) {
      closeAutocomplete();
    }
  }
});

window.addEventListener("resize", () => {
  if (state.openPopup && state.popupTrigger) {
    positionPopover(state.popupTrigger);
  }
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    mountShell();
    post({ type: "webviewReady" });
    post({ type: "inspectorState", open: state.inspectorOpen, tab: state.activeTab });
  });
} else {
  mountShell();
  post({ type: "webviewReady" });
  post({ type: "inspectorState", open: state.inspectorOpen, tab: state.activeTab });
}
