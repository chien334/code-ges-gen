import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CodeVistaApiClient,
  CodeVistaApiError,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DIFF_REQUEST_TIMEOUT_MS,
  isGatewayAuthRequiredError,
  LONG_REQUEST_TIMEOUT_MS,
  parseSseChunk,
  SseStreamParser,
} from "../src/api-client.js";
import { buildTerminalEnv, getBinarySource, getFallbackBinaryCandidates } from "../src/binary.js";
import {
  appendShimDirToShellProfile,
  bootstrapEnvironment,
  buildDefaultGlobalConfig,
  ensureDefaultDirectoriesAndConfig,
  getCodeVistaPaths,
  installCliShim,
  isDirOnPath,
  MANAGED_WIN_SHIM_MARKER,
  SHELL_PROFILE_MARKER,
} from "../src/bootstrap.js";
import {
  isWebviewToExtensionMessage,
  parseExtensionMessage,
  parseWebviewMessage,
  resolveSafeWorkspacePath,
} from "../src/bridge.js";
import { DiagnosticItem, formatDiagnostics, MAX_DIAGNOSTIC_ITEMS } from "../src/diagnostics.js";
import {
  buildBasicAuthHeader,
  LocalServerManager,
  redactSecretsFromText,
  ServerStatusEvent,
  validateServerUrl,
} from "../src/server.js";
import { WORKBENCH_STRINGS } from "../src/webview/i18n.js";
import { parseFileReference, renderMarkdown, sanitizeLinkHref } from "../src/webview/markdown.js";
import {
  extractDeviceUserCode,
  extractProgressSteps,
  extractWorkflowGate,
  isSafeExternalHttpUrl,
  MAINTENANCE_PRESETS,
  MAX_DIFF_PATCH_CHARS,
  MAX_TOOL_OUTPUT_CHARS,
  mergeSlashCommands,
  normalizeMessages,
  parseSlashInput,
  parseWorkbenchMessage,
  reconstructDiffFromPatch,
  validateAttachmentDataUrl,
  WorkbenchController,
} from "../src/workbench-controller.js";
import { formatWorkflowCommand, WORKFLOW_QUICK_ITEMS } from "../src/workflows.js";

describe("validateServerUrl", () => {
  test("accepts loopback URLs without allowedHosts", () => {
    const ipv4 = validateServerUrl("http://127.0.0.1:4096/");
    expect(ipv4.ok).toBe(true);
    if (ipv4.ok) {
      expect(ipv4.url).toBe("http://127.0.0.1:4096");
      expect(ipv4.origin).toBe("http://127.0.0.1:4096");
      expect(ipv4.isLoopback).toBe(true);
    }

    const localhost = validateServerUrl("http://localhost:3000/ui/");
    expect(localhost.ok).toBe(true);
    if (localhost.ok) {
      expect(localhost.url).toBe("http://localhost:3000/ui");
      expect(localhost.isLoopback).toBe(true);
    }

    const ipv6 = validateServerUrl("http://[::1]:8080");
    expect(ipv6.ok).toBe(true);
    if (ipv6.ok) {
      expect(ipv6.hostname).toBe("::1");
      expect(ipv6.isLoopback).toBe(true);
    }
  });

  test("rejects non-loopback hosts unless explicitly allowlisted", () => {
    expect(validateServerUrl("http://0.0.0.0:4096").ok).toBe(false);
    expect(validateServerUrl("https://codevista.example.com").ok).toBe(false);
    expect(validateServerUrl("http://192.168.1.20:8080").ok).toBe(false);
  });

  test("accepts non-loopback hosts present in allowedHosts", () => {
    const byHostname = validateServerUrl("https://codevista.internal:8443", ["codevista.internal"]);
    expect(byHostname.ok).toBe(true);
    if (byHostname.ok) {
      expect(byHostname.isLoopback).toBe(false);
      expect(byHostname.origin).toBe("https://codevista.internal:8443");
    }

    const byHostPort = validateServerUrl("http://10.0.0.8:9000", ["10.0.0.8:9000"]);
    expect(byHostPort.ok).toBe(true);

    const wrongPort = validateServerUrl("http://10.0.0.8:9001", ["10.0.0.8:9000"]);
    expect(wrongPort.ok).toBe(false);

    const byOrigin = validateServerUrl("https://ai.corp.local:8443/chat", ["https://ai.corp.local:8443"]);
    expect(byOrigin.ok).toBe(true);

    const wrongProtocol = validateServerUrl("http://ai.corp.local:8443/chat", ["https://ai.corp.local:8443"]);
    expect(wrongProtocol.ok).toBe(false);
  });

  test("rejects wildcards, invalid schemes, credentials, and malformed URLs", () => {
    expect(validateServerUrl("https://evil.example.com", ["*", "*.example.com"]).ok).toBe(false);
    expect(validateServerUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateServerUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateServerUrl("ws://127.0.0.1:4096").ok).toBe(false);
    expect(validateServerUrl("http://user:secret@127.0.0.1:4096").ok).toBe(false);
    expect(validateServerUrl("").ok).toBe(false);
    expect(validateServerUrl("not a url").ok).toBe(false);
  });
});

describe("resolveSafeWorkspacePath", () => {
  const root = path.resolve("/tmp/codevista-workspace");

  test("resolves relative and nested paths within workspace", () => {
    expect(resolveSafeWorkspacePath(root, "src/extension.ts")).toBe(path.join(root, "src/extension.ts"));
    expect(resolveSafeWorkspacePath(root, "./src/../src/server.ts")).toBe(path.join(root, "src/server.ts"));
    expect(resolveSafeWorkspacePath(root, path.join(root, "README.md"))).toBe(path.join(root, "README.md"));
  });

  test("rejects path traversal, sibling prefix tricks, outside absolute paths, and NUL bytes", () => {
    expect(resolveSafeWorkspacePath(root, "../secret.env")).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, "../../etc/passwd")).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, "src/../../outside.txt")).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, "..\\..\\etc\\passwd")).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, `${root}-evil/secret.txt`)).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, "/etc/passwd")).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, "src/index.ts\0.png")).toBeUndefined();
    expect(resolveSafeWorkspacePath(root, "")).toBeUndefined();
    expect(resolveSafeWorkspacePath("", "src/index.ts")).toBeUndefined();
  });
});

describe("formatDiagnostics", () => {
  test("returns empty string when no diagnostics exist", () => {
    expect(formatDiagnostics([])).toBe("");
  });

  test("formats errors before warnings with source, code, and single-line messages", () => {
    const items: DiagnosticItem[] = [
      {
        filePath: "src\\warn.ts",
        line: 4,
        column: 2,
        severity: "warning",
        message: "Unused variable 'x'",
        source: "eslint",
        code: "no-unused-vars",
      },
      {
        filePath: "src/app.ts",
        line: 12,
        column: 5,
        severity: "error",
        message: "Type 'string' is not assignable\nto type 'number'.",
        source: "ts",
        code: "2322",
      },
    ];

    const formatted = formatDiagnostics(items);
    const lines = formatted.split("\n");
    expect(lines[0]).toBe("### Diagnostics (1 error, 1 warning)");
    expect(lines[1]).toBe(
      "- [ERROR] `@src/app.ts#12:5` (ts 2322): Type 'string' is not assignable to type 'number'.",
    );
    expect(lines[2]).toBe(
      "- [WARN] `@src/warn.ts#4:2` (eslint no-unused-vars): Unused variable 'x'",
    );
  });

  test("caps diagnostics at 50 items and notes truncation", () => {
    const many: DiagnosticItem[] = Array.from({ length: 65 }, (_, idx) => ({
      filePath: `src/file-${String(idx).padStart(2, "0")}.ts`,
      line: idx + 1,
      severity: idx % 2 === 0 ? "error" : "warning",
      message: `Issue ${idx}`,
    }));

    const formatted = formatDiagnostics(many);
    const lines = formatted.split("\n");
    expect(lines[0]).toContain(`showing first ${MAX_DIAGNOSTIC_ITEMS} of 65`);
    expect(lines.length).toBe(MAX_DIAGNOSTIC_ITEMS + 1);
  });
});

describe("bridge postMessage validation", () => {
  test("accepts valid WebviewToExtensionMessage payloads", () => {
    expect(parseWebviewMessage({ type: "openFile", path: "src/index.ts", line: 10, column: 3 })).toEqual({
      type: "openFile",
      path: "src/index.ts",
      line: 10,
      column: 3,
    });
    expect(
      parseWebviewMessage({
        type: "openDiff",
        title: "Preview",
        filePath: "src/app.ts",
        before: "const a = 1;",
        after: "const a = 2;",
      }),
    ).toEqual({
      type: "openDiff",
      title: "Preview",
      filePath: "src/app.ts",
      before: "const a = 1;",
      after: "const a = 2;",
    });
    expect(isWebviewToExtensionMessage({ type: "openSettings", query: "codevista.locale" })).toBe(true);
    expect(isWebviewToExtensionMessage({ type: "openTerminal" })).toBe(true);
    expect(isWebviewToExtensionMessage({ type: "restartServer" })).toBe(true);
    expect(isWebviewToExtensionMessage({ type: "requestSelection" })).toBe(true);
    expect(isWebviewToExtensionMessage({ type: "requestDiagnostics", scope: "workspace" })).toBe(true);
    expect(isWebviewToExtensionMessage({ type: "copyText", text: "hello" })).toBe(true);
    expect(isWebviewToExtensionMessage({ type: "webviewReady" })).toBe(true);
  });

  test("rejects malformed or unknown WebviewToExtensionMessage payloads", () => {
    expect(parseWebviewMessage(null)).toBeUndefined();
    expect(parseWebviewMessage("openTerminal")).toBeUndefined();
    expect(parseWebviewMessage(["openTerminal"])).toBeUndefined();
    expect(parseWebviewMessage({ type: "execArbitraryCommand" })).toBeUndefined();
    expect(parseWebviewMessage({ type: "openFile", path: "   " })).toBeUndefined();
    expect(parseWebviewMessage({ type: "openFile", path: "a.ts", line: 0 })).toBeUndefined();
    expect(parseWebviewMessage({ type: "openFile", path: "a.ts", line: 1.5 })).toBeUndefined();
    expect(parseWebviewMessage({ type: "openFile", path: "a.ts", column: -2 })).toBeUndefined();
    expect(parseWebviewMessage({ type: "openDiff", before: 123, after: "ok" })).toBeUndefined();
    expect(parseWebviewMessage({ type: "requestDiagnostics", scope: "global" })).toBeUndefined();
    expect(parseWebviewMessage({ type: "copyText", text: 42 })).toBeUndefined();
  });

  test("validates ExtensionToWebviewMessage payloads", () => {
    expect(
      parseExtensionMessage({
        type: "serverStatus",
        status: "ready",
        url: "http://127.0.0.1:41234",
        origin: "http://127.0.0.1:41234",
        managed: true,
      }),
    ).toBeDefined();
    expect(
      parseExtensionMessage({
        type: "insertContext",
        contextType: "selection",
        text: "@src/app.ts#1-5",
      }),
    ).toBeDefined();
    expect(parseExtensionMessage({ type: "localeChanged", locale: "vi" })).toBeDefined();
    expect(parseExtensionMessage({ type: "localeChanged", locale: "fr" })).toBeUndefined();
    expect(parseExtensionMessage({ type: "serverStatus", status: "unknown", managed: true })).toBeUndefined();
  });
});

describe("LocalServerManager", () => {
  test("rejects non-loopback external serverUrl and emits error status", async () => {
    const events: ServerStatusEvent[] = [];
    const manager = new LocalServerManager({
      extensionPath: "/tmp",
      getConfig: () => ({
        binaryPath: "",
        serverUrl: "https://untrusted.example.com",
        configPath: "",
        locale: "en",
        allowedHosts: [],
        defaultMode: "sidebar",
      }),
      resolveBinaryPath: () => undefined,
      buildEnv: () => ({}),
    });

    const sub = manager.onStatusChange((evt) => events.push(evt));
    const result = await manager.start();
    sub.dispose();
    manager.dispose();

    expect(result.status).toBe("error");
    expect(result.errorCode).toBe("invalid-server-url");
    expect(events.some((e) => e.status === "error" && e.errorCode === "invalid-server-url")).toBe(true);
  });

  test("probes local loopback server readiness and emits ready status", async () => {
    const probeServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
    });

    await new Promise<void>((resolve) => {
      probeServer.listen(0, "127.0.0.1", () => resolve());
    });

    const { port } = probeServer.address() as AddressInfo;
    const serverUrl = `http://127.0.0.1:${port}`;
    const events: ServerStatusEvent[] = [];

    const manager = new LocalServerManager({
      extensionPath: "/tmp",
      getConfig: () => ({
        binaryPath: "",
        serverUrl,
        configPath: "",
        locale: "en",
        allowedHosts: [],
        defaultMode: "sidebar",
      }),
      resolveBinaryPath: () => undefined,
      buildEnv: () => ({}),
      readinessTimeoutMs: 3_000,
      pollIntervalMs: 50,
    });

    const sub = manager.onStatusChange((evt) => events.push(evt));
    try {
      const result = await manager.start();
      expect(result.status).toBe("ready");
      expect(result.url).toBe(serverUrl);
      expect(events.map((e) => e.status)).toEqual(["starting", "ready"]);
    } finally {
      sub.dispose();
      await manager.stop();
      manager.dispose();
      await new Promise<void>((resolve) => probeServer.close(() => resolve()));
    }
  });
});

describe("WORKFLOW_QUICK_ITEMS and formatWorkflowCommand", () => {
  test("exposes all 18 workflow and SDLC items with unique IDs and zero legacy branding", () => {
    expect(WORKFLOW_QUICK_ITEMS.length).toBe(18);

    const ids = new Set(WORKFLOW_QUICK_ITEMS.map((item) => item.id));
    expect(ids.size).toBe(WORKFLOW_QUICK_ITEMS.length);

    const commands = WORKFLOW_QUICK_ITEMS.map((item) => item.command);
    expect(commands).toContain("/workflow feature");
    expect(commands).toContain("/workflow bugfix");
    expect(commands).toContain("/workflow maintain");
    expect(commands).toContain("/workflow migrate");
    expect(commands).toContain("/workflow approve");
    expect(commands).toContain("/workflow status");
    expect(commands).toContain("/workflow automations list");
    expect(commands).toContain("/spec");
    expect(commands).toContain("/planning");
    expect(commands).toContain("/constraints");
    expect(commands).toContain("/build");
    expect(commands).toContain("/build auto");
    expect(commands).toContain("/test");
    expect(commands).toContain("/review");
    expect(commands).toContain("/code-simplify");
    expect(commands).toContain("/a11y");
    expect(commands).toContain("/webperf");
    expect(commands).toContain("/ship");

    const serialized = JSON.stringify(WORKFLOW_QUICK_ITEMS).toLowerCase();
    expect(serialized).not.toContain("opencode");
  });

  test("formats workflow commands with and without user input", () => {
    expect(formatWorkflowCommand("/workflow feature", "Add bilingual audit export")).toBe(
      "/workflow feature Add bilingual audit export",
    );
    expect(formatWorkflowCommand("  /spec  ", "  OAuth2 login flow  ")).toBe("/spec OAuth2 login flow");
    expect(formatWorkflowCommand("/workflow status")).toBe("/workflow status");
    expect(formatWorkflowCommand("/workflow status", "   ")).toBe("/workflow status");
  });
});

describe("NLS and l10n key parity", () => {
  const extensionRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  function readJsonRecord(relativePath: string): Record<string, string> {
    const raw = readFileSync(path.join(extensionRoot, relativePath), "utf8");
    return JSON.parse(raw) as Record<string, string>;
  }

  test("package.nls.json and package.nls.vi.json have identical key sets", () => {
    const en = readJsonRecord("package.nls.json");
    const vi = readJsonRecord("package.nls.vi.json");
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    expect(en["command.runWorkflow.title"]).toBeDefined();
    expect(vi["command.runWorkflow.title"]).toBeDefined();
    expect(en["cmd.signIn.title"]).toBe("CodeVista: Sign In");
    expect(vi["cmd.signIn.title"]).toBe("CodeVista: Đăng nhập");
    expect(en["cmd.signOut.title"]).toBe("CodeVista: Sign Out");
    expect(vi["cmd.signOut.title"]).toBe("CodeVista: Đăng xuất");
    expect(en["cmd.accountStatus.title"]).toBe("CodeVista: Account Status");
    expect(vi["cmd.accountStatus.title"]).toBe("CodeVista: Trạng thái tài khoản");
  });

  test("l10n/bundle.l10n.json and l10n/bundle.l10n.vi.json have identical key sets and cover all workflow items", () => {
    const en = readJsonRecord("l10n/bundle.l10n.json");
    const vi = readJsonRecord("l10n/bundle.l10n.vi.json");
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());

    const requiredKeys = [
      ...WORKFLOW_QUICK_ITEMS.flatMap((item) => [
        item.labelKey,
        item.descriptionKey,
        ...(item.inputPromptKey ? [item.inputPromptKey] : []),
        ...(item.inputPlaceholderKey ? [item.inputPlaceholderKey] : []),
      ]),
      "CodeVista: Sign In",
      "Sign In",
      "Sign Out",
      "Account Status",
      "Sign In via Browser",
      "Sign In with Device Code",
      "Sign in to CodeVista Gateway before running inline edits.",
      "Sign in to CodeVista Gateway before running AI quick fixes.",
    ];
    for (const key of requiredKeys) {
      expect(en[key]).toBeDefined();
      expect(vi[key]).toBeDefined();
    }
  });

  test("webview i18n dictionary has identical EN/VI keys and strictly CodeVista branding", () => {
    const enKeys = Object.keys(WORKBENCH_STRINGS.en).sort();
    const viKeys = Object.keys(WORKBENCH_STRINGS.vi).sort();
    expect(enKeys).toEqual(viKeys);
    expect(enKeys.length).toBeGreaterThanOrEqual(100);
    expect(WORKBENCH_STRINGS.en.gatewaySignInTitle).toBe("Sign in to CodeVista");
    expect(WORKBENCH_STRINGS.vi.gatewaySignInTitle).toBe("Đăng nhập CodeVista");
    const combined = `${JSON.stringify(WORKBENCH_STRINGS.en)}${JSON.stringify(WORKBENCH_STRINGS.vi)}`.toLowerCase();
    expect(combined).not.toContain("opencode");
    expect(combined).not.toContain("antigravity");
  });

  test("src/webview contains zero innerHTML usage and zero legacy branding", () => {
    const webviewDir = path.join(extensionRoot, "src", "webview");
    const entries = readdirSync(webviewDir).filter((name) => name.endsWith(".ts") || name.endsWith(".css"));
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const content = readFileSync(path.join(webviewDir, entry), "utf8");
      expect(content).not.toContain("innerHTML");
      expect(content.toLowerCase()).not.toContain("antigravity");
      expect(content.toLowerCase()).not.toContain("opencode");
    }
  });
});

describe("Basic auth header & secret redaction", () => {
  test("builds opencode Basic header and redacts raw + base64 tokens", () => {
    const secret = "s3cr3t-token-9f8e7d6c";
    const header = buildBasicAuthHeader(secret);
    expect(header.startsWith("Basic ")).toBe(true);
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    expect(decoded).toBe(`opencode:${secret}`);

    const sample = `Failed call with ${header} and password=${secret}`;
    const redacted = redactSecretsFromText(sample, [secret, header]);
    expect(redacted).not.toContain(secret);
    expect(redacted).not.toContain(header.slice(6));
    expect(redacted).toContain("[REDACTED]");
  });
});

describe("SSE parser & CodeVistaApiClient security", () => {
  test("parses CRLF, comments, multi-line data, and split chunks", () => {
    const first = parseSseChunk(": heartbeat\r\nid: 1\r\nevent: msg\r\ndata: line1\r\ndata: line2\r\n\r\ndata: part");
    expect(first.events.length).toBe(1);
    expect(first.events[0].id).toBe("1");
    expect(first.events[0].eventName).toBe("msg");
    expect(first.events[0].rawData).toBe("line1\nline2");
    expect(first.remainder).toBe("data: part");

    const parser = new SseStreamParser();
    expect(parser.push("data: {\"type\":\"session.idle\"}\n")).toEqual([]);
    const flushed = parser.push("\n");
    expect(flushed.length).toBe(1);
    expect(flushed[0].rawData).toBe("{\"type\":\"session.idle\"}");
    expect(flushed[0].type).toBe("session.idle");
  });

  test("enforces Basic auth, location[directory], egress allowlist, and blocks 3xx redirects", async () => {
    const secret = "loopback-test-pass-1234";
    const expectedAuth = buildBasicAuthHeader(secret);
    let seenAuth = "";
    let seenUrl = "";

    const mockServer = http.createServer((req, res) => {
      seenAuth = String(req.headers.authorization ?? "");
      seenUrl = req.url ?? "";
      if (seenUrl.startsWith("/api/agent")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "build", name: "Build", mode: "primary" }] }));
        return;
      }
      if (seenUrl.startsWith("/api/info")) {
        res.writeHead(302, { Location: "https://evil.example.com/steal" });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
    const { port } = mockServer.address() as AddressInfo;

    try {
      const client = new CodeVistaApiClient({
        getBaseUrl: () => `http://127.0.0.1:${port}`,
        getAllowedHosts: () => [],
        getAuthHeader: () => expectedAuth,
      });

      const agents = await client.listAgents("/tmp/demo-ws");
      expect(agents.length).toBe(1);
      expect(agents[0].id).toBe("build");
      expect(seenAuth).toBe(expectedAuth);
      expect(decodeURIComponent(seenUrl)).toContain("location[directory]=/tmp/demo-ws");

      await expect(client.getInfo()).rejects.toThrow(/redirect/i);

      const blockedClient = new CodeVistaApiClient({
        getBaseUrl: () => "https://blocked.example.com",
        getAllowedHosts: () => [],
        getAuthHeader: () => expectedAuth,
      });
      await expect(blockedClient.listAgents()).rejects.toThrow();
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });
});

describe("WorkbenchController helpers & XSS-safe markdown", () => {
  test("sanitizes unsafe URL schemes and parses file references", () => {
    expect(sanitizeLinkHref("https://example.com/docs")).toBe("https://example.com/docs");
    expect(sanitizeLinkHref("http://127.0.0.1:4096")).toBe("http://127.0.0.1:4096/");
    expect(sanitizeLinkHref("file:///Users/dev/app.ts")).toBe("file:///Users/dev/app.ts");
    expect(sanitizeLinkHref("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeLinkHref("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(sanitizeLinkHref("vbscript:msgbox(1)")).toBeUndefined();

    expect(parseFileReference("src/extension.ts#L42-50")).toEqual({ path: "src/extension.ts", line: 42 });
    expect(parseFileReference("packages/core/src/index.ts:12:5")).toEqual({
      path: "packages/core/src/index.ts",
      line: 12,
      column: 5,
    });
  });

  test("validates image attachments (allows png, rejects svg and >20MB)", () => {
    const tinyPng = "data:image/png;base64,iVBORw0KGgo=";
    expect(validateAttachmentDataUrl(tinyPng).ok).toBe(true);
    expect(validateAttachmentDataUrl("data:image/svg+xml;base64,PHN2Zz4=").ok).toBe(false);
    expect(validateAttachmentDataUrl("data:text/html;base64,PGI+aGk8L2I+").ok).toBe(false);
    const oversized = `data:image/png;base64,${"A".repeat(28 * 1024 * 1024)}`;
    expect(validateAttachmentDataUrl(oversized).ok).toBe(false);
  });

  test("parses slash commands, merges catalogs without duplicates, and keeps 4 read-only presets", () => {
    expect(parseSlashInput("/plan build auth")).toEqual({ name: "plan", args: "build auth" });
    expect(parseSlashInput("/grill-me")).toEqual({ name: "grill-me", args: "" });
    expect(parseSlashInput("plain text")).toBeUndefined();

    const merged = mergeSlashCommands(
      [
        { name: "plan", description: "Server plan" },
        { name: "workflow", description: "Workflow runner" },
        { name: "compact", description: "Server compact" },
      ],
      "en",
    );
    const names = merged.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("plan");
    expect(names).toContain("compact");
    expect(names).toContain("workflow");
    expect(MAINTENANCE_PRESETS.length).toBe(4);
    expect(MAINTENANCE_PRESETS.every((p) => p.readOnly)).toBe(true);
  });

  test("sorts messages chronologically, reconstructs unified diff, and extracts steps/gate", () => {
    const msgs = normalizeMessages([
      { id: "m2", type: "user", time: { created: 200 }, text: "second" },
      { id: "m1", type: "user", time: { created: 100 }, text: "first" },
      {
        id: "m3",
        type: "assistant",
        time: { created: 300 },
        metadata: { source: "workflow" },
        content: [
          {
            type: "tool",
            id: "t1",
            name: "update_steps",
            state: {
              status: "completed",
              input: {
                steps: [
                  { title: "Write spec", status: "done" },
                  { title: "Build module", status: "in_progress" },
                ],
              },
              content: [{ type: "text", text: "ok" }],
              metadata: {},
            },
          },
          {
            type: "text",
            text: "Plan complete. Run `/workflow approve` to continue.",
          },
        ],
      },
    ]);
    expect(msgs.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    const steps = extractProgressSteps(msgs);
    expect(steps.length).toBe(2);
    expect(steps[0].status).toBe("done");
    expect(steps[1].status).toBe("in_progress");
    const gate = extractWorkflowGate(msgs);
    expect(gate?.awaitingApproval).toBe(true);

    const diff = reconstructDiffFromPatch("@@ -1,2 +1,2 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n");
    expect(diff.before).toContain("const b = 2;");
    expect(diff.after).toContain("const b = 3;");

    expect(parseWorkbenchMessage({ type: "runGate" })).toEqual({ type: "runGate" });
    expect(parseWorkbenchMessage({ type: "notARealMessage" })).toBeUndefined();
  });
});

describe("auto-bootstrap, PATH shim, and fallback binary discovery", () => {
  test("computes POSIX XDG and Windows paths and emits schema-valid default config without idle providers", () => {
    const posixPaths = getCodeVistaPaths({ platform: "darwin", homeDir: "/Users/demo", env: {} });
    expect(posixPaths.configDir).toBe("/Users/demo/.config/codevista");
    expect(posixPaths.dataDir).toBe("/Users/demo/.local/share/codevista");
    expect(posixPaths.stateDir).toBe("/Users/demo/.local/state/codevista");
    expect(posixPaths.planDir).toBe("/Users/demo/.codevista/plan");
    expect(posixPaths.shimPath).toBe("/Users/demo/.local/bin/codevista");

    const winPaths = getCodeVistaPaths({
      platform: "win32",
      homeDir: "C:\\Users\\demo",
      env: { APPDATA: "C:\\Users\\demo\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\demo\\AppData\\Local" },
    });
    expect(winPaths.configFile).toBe("C:\\Users\\demo\\AppData\\Roaming\\codevista\\codevista.json");
    expect(winPaths.shimPath).toBe("C:\\Users\\demo\\AppData\\Local\\CodeVista\\bin\\codevista.cmd");

    const parsed = JSON.parse(buildDefaultGlobalConfig("vi")) as Record<string, unknown>;
    expect(parsed.locale).toBeUndefined();
    expect(parsed.providers).toBeUndefined();
    expect((parsed.workflows as Record<string, unknown>).profile).toBe("full");
    expect((parsed.workflows as Record<string, unknown>).outputLocale).toBe("vi");
  });

  test("creates missing directories & config non-destructively and respects existing codevista.jsonc", () => {
    const root = mkdtempSync(path.join(tmpdir(), "cv-boot-cfg-"));
    try {
      const paths = getCodeVistaPaths({ platform: "linux", homeDir: root, env: {} });
      const first = ensureDefaultDirectoriesAndConfig(paths, { locale: "en" });
      expect(first.createdConfig).toBe(true);
      expect(existsSync(paths.configFile)).toBe(true);
      expect(existsSync(paths.dataDir)).toBe(true);
      expect(existsSync(paths.stateDir)).toBe(true);
      expect(existsSync(paths.planDir)).toBe(true);

      writeFileSync(paths.configFile, "{\"custom\":true}\n", "utf8");
      const second = ensureDefaultDirectoriesAndConfig(paths, { locale: "vi" });
      expect(second.createdConfig).toBe(false);
      expect(readFileSync(paths.configFile, "utf8")).toBe("{\"custom\":true}\n");

      rmSync(paths.configFile);
      writeFileSync(paths.configJsoncFile, "{ /* jsonc */ }\n", "utf8");
      const jsoncPaths = getCodeVistaPaths({ platform: "linux", homeDir: root, env: {} });
      expect(jsoncPaths.activeConfigFile).toBe(paths.configJsoncFile);
      const third = ensureDefaultDirectoriesAndConfig(jsoncPaths, { locale: "en" });
      expect(third.createdConfig).toBe(false);
      expect(existsSync(paths.configFile)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("manages CLI symlink/cmd shim safely without overwriting custom user binaries or allowing injection", () => {
    const root = mkdtempSync(path.join(tmpdir(), "cv-boot-shim-"));
    try {
      const extDir = path.join(root, ".vscode", "extensions", "codevista.codevista-2.4.5");
      const binPath = path.join(extDir, "bin", "codevista");
      const nextBin = path.join(root, ".vscode", "extensions", "codevista.codevista-2.4.6", "bin", "codevista");
      const paths = getCodeVistaPaths({ platform: "darwin", homeDir: root, env: {} });

      const installed = installCliShim(binPath, paths, { platform: "darwin", extensionPath: extDir });
      expect(installed.status).toBe("installed");
      expect(lstatSync(paths.shimPath).isSymbolicLink()).toBe(true);
      expect(readlinkSync(paths.shimPath)).toBe(binPath);

      expect(installCliShim(binPath, paths, { platform: "darwin" }).status).toBe("up-to-date");
      expect(installCliShim(nextBin, paths, { platform: "darwin" }).status).toBe("updated");
      expect(readlinkSync(paths.shimPath)).toBe(nextBin);

      rmSync(paths.shimPath);
      writeFileSync(paths.shimPath, "#!/bin/sh\necho custom\n", "utf8");
      expect(installCliShim(binPath, paths, { platform: "darwin" }).status).toBe("skipped-existing-custom");
      expect(readFileSync(paths.shimPath, "utf8")).toContain("custom");

      expect(installCliShim("relative/codevista", paths, { platform: "darwin" }).status).toBe("rejected-unsafe-path");
      expect(installCliShim("/bad/path\nwhoami", paths, { platform: "darwin" }).status).toBe("rejected-unsafe-path");

      const winPaths = {
        ...paths,
        shimPath: path.join(paths.shimDir, "codevista.cmd"),
      };
      expect(installCliShim("C:\\safe\\&whoami.exe", winPaths, { platform: "win32" }).status).toBe(
        "rejected-unsafe-path",
      );
      const winOk = installCliShim("/opt/codevista/codevista.exe", winPaths, { platform: "win32" });
      expect(winOk.status).toBe("installed");
      expect(readFileSync(winPaths.shimPath, "utf8")).toContain(MANAGED_WIN_SHIM_MARKER);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("appends shell PATH snippet idempotently and orders fallback binary candidates", () => {
    const root = mkdtempSync(path.join(tmpdir(), "cv-boot-rc-"));
    try {
      const shimDir = path.join(root, ".local", "bin");
      const first = appendShimDirToShellProfile(shimDir, { platform: "darwin", homeDir: root, shell: "/bin/zsh" });
      expect(first.status).toBe("added");
      const rcText = readFileSync(path.join(root, ".zshrc"), "utf8");
      expect(rcText).toContain(SHELL_PROFILE_MARKER);

      const second = appendShimDirToShellProfile(shimDir, { platform: "darwin", homeDir: root, shell: "/bin/zsh" });
      expect(second.status).toBe("already-configured");

      expect(isDirOnPath("/Users/demo/.local/bin", "/usr/bin:/Users/demo/.local/bin/", "darwin")).toBe(true);
      expect(isDirOnPath("/Users/demo/.local/bin", "/usr/bin:/bin", "darwin")).toBe(false);

      const candidates = getFallbackBinaryCandidates("/ext/cv", {
        platform: "darwin",
        arch: "arm64",
        homeDir: "/Users/demo",
      });
      expect(candidates[0]).toBe("/ext/cv/bin/codevista");
      expect(candidates).toContain("/Applications/CodeVista.app/Contents/Resources/codevista-cli");
      expect(candidates).toContain("/Users/demo/.local/bin/codevista");
      expect(getBinarySource("/ext/cv/bin/codevista", "/ext/cv")).toBe("bundled");
      expect(getBinarySource("/Applications/CodeVista.app/Contents/Resources/codevista-cli", "/ext/cv")).toBe(
        "desktop",
      );

      const report = bootstrapEnvironment({
        binaryPath: undefined,
        extensionPath: "/ext/cv",
        locale: "en",
        autoInstallShim: true,
        platform: "darwin",
        homeDir: root,
        env: { PATH: "/usr/bin" },
      });
      expect(report.createdConfig).toBe(true);
      expect(report.shimOnProcessPath).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("Managed Gateway auth & environment integration", () => {
  test("buildTerminalEnv injects CODEVISTA_CLIENT_TYPE=vscode by default and respects override", () => {
    const baseConfig = {
      binaryPath: "",
      serverUrl: "",
      configPath: "",
      locale: "en" as const,
      allowedHosts: [],
      defaultMode: "sidebar" as const,
    };

    const defaultEnv = buildTerminalEnv(baseConfig, "en", undefined, {});
    expect(defaultEnv.CODEVISTA_CALLER).toBe("vscode");
    expect(defaultEnv.CODEVISTA_CLIENT_TYPE).toBe("vscode");
    expect(defaultEnv.CODEVISTA_LOCALE).toBe("en");

    const overriddenEnv = buildTerminalEnv(
      { ...baseConfig, locale: "auto" as const },
      "vi",
      undefined,
      {
        CODEVISTA_CLIENT_TYPE: "vscode-insiders",
      },
    );
    expect(overriddenEnv.CODEVISTA_CLIENT_TYPE).toBe("vscode-insiders");
    expect(overriddenEnv.CODEVISTA_LOCALE).toBe("vi");
  });

  test("api-client handles getGatewayStatus, logoutGateway, integration OAuth routes, and 401 GatewayAuthRequiredError", async () => {
    let seenVerifyParam: string | null = null;
    let seenOAuthMethod: string | undefined;
    let seenSubmittedCode: string | undefined;
    let cancelledAttemptId: string | undefined;

    const mockServer = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/api/gateway/status" && req.method === "GET") {
        seenVerifyParam = reqUrl.searchParams.get("verify");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            configured: true,
            authenticated: true,
            requireAuth: true,
            lockProviders: true,
            allowDeviceFlow: true,
            managed: true,
            apiBaseUrl: "http://192.168.82.180:4100/v1",
            brokerBaseUrl: "http://192.168.82.180:4100",
            user: { email: "dev@company.com", team: "core", role: "engineer" },
            models: ["claude-sonnet-4"],
            maxBudgetUsd: 50,
            spendUsd: 2.5,
          }),
        );
        return;
      }

      if (reqUrl.pathname === "/api/gateway/logout" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ revoked: true, removed: 1 }));
        return;
      }

      if (reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth" && req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { methodID?: string };
          seenOAuthMethod = body.methodID;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              location: { directory: "/tmp/ws" },
              data: {
                attemptID: "con_gw_1",
                url: "http://192.168.82.180:4100/oauth/authorize?state=abc",
                instructions: "Open the browser to sign in.",
                mode: "auto",
                paste: true,
                time: { created: 1_000, expires: 601_000 },
              },
            }),
          );
        });
        return;
      }

      if (reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth/con_gw_1" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            location: { directory: "/tmp/ws" },
            data: { status: "complete", time: { created: 1_000, expires: 601_000 } },
          }),
        );
        return;
      }

      if (
        reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth/con_gw_1/complete" &&
        req.method === "POST"
      ) {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { code?: string };
          seenSubmittedCode = body.code;
          res.writeHead(204);
          res.end();
        });
        return;
      }

      if (reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth/con_gw_1" && req.method === "DELETE") {
        cancelledAttemptId = "con_gw_1";
        res.writeHead(204);
        res.end();
        return;
      }

      if (reqUrl.pathname === "/api/session/ses_1/prompt" && req.method === "POST") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            _tag: "GatewayAuthRequiredError",
            reason: "expired",
            message: "CodeVista Gateway session expired.",
            brokerUrl: "http://192.168.82.180:4100",
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
    const { port } = mockServer.address() as AddressInfo;

    try {
      const client = new CodeVistaApiClient({
        getBaseUrl: () => `http://127.0.0.1:${port}`,
        getAllowedHosts: () => [],
      });

      const status = await client.getGatewayStatus("/tmp/ws", true);
      expect(seenVerifyParam).toBe("true");
      expect(status.authenticated).toBe(true);
      expect(status.user?.email).toBe("dev@company.com");
      expect(status.maxBudgetUsd).toBe(50);

      const logout = await client.logoutGateway("/tmp/ws");
      expect(logout).toEqual({ revoked: true, removed: 1 });

      const attempt = await client.startIntegrationOAuth("/tmp/ws", "codevista-gateway", "browser");
      expect(seenOAuthMethod).toBe("browser");
      expect(attempt.attemptID).toBe("con_gw_1");
      expect(attempt.paste).toBe(true);

      await client.submitIntegrationRedirect("/tmp/ws", "con_gw_1", "http://127.0.0.1:9999/callback?code=ok&state=abc");
      expect(seenSubmittedCode).toBe("http://127.0.0.1:9999/callback?code=ok&state=abc");

      const attemptStatus = await client.getIntegrationAttempt("/tmp/ws", "con_gw_1");
      expect(attemptStatus.status).toBe("complete");

      await client.cancelIntegrationAttempt("/tmp/ws", "con_gw_1");
      expect(cancelledAttemptId).toBe("con_gw_1");

      let caughtError: unknown;
      try {
        await client.sendPrompt("ses_1", { text: "hello" });
      } catch (err) {
        caughtError = err;
      }
      expect(caughtError).toBeInstanceOf(CodeVistaApiError);
      expect(isGatewayAuthRequiredError(caughtError)).toBe(true);
      if (isGatewayAuthRequiredError(caughtError)) {
        expect(caughtError.statusCode).toBe(401);
        expect(caughtError.gatewayAuthRequired.reason).toBe("expired");
        expect(caughtError.gatewayAuthRequired.brokerUrl).toBe("http://192.168.82.180:4100");
      }
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });

  test("validates gateway webview messages, external URL schemes, device user codes, and controller 401 lock/unlock", async () => {
    expect(parseWorkbenchMessage({ type: "gatewaySignInBrowser" })).toEqual({ type: "gatewaySignInBrowser" });
    expect(parseWorkbenchMessage({ type: "gatewaySignInDevice" })).toEqual({ type: "gatewaySignInDevice" });
    expect(parseWorkbenchMessage({ type: "gatewayCancelSignIn" })).toEqual({ type: "gatewayCancelSignIn" });
    expect(parseWorkbenchMessage({ type: "gatewaySignOut" })).toEqual({ type: "gatewaySignOut" });
    expect(parseWorkbenchMessage({ type: "gatewayOpenAuthUrl" })).toEqual({ type: "gatewayOpenAuthUrl" });
    expect(parseWorkbenchMessage({ type: "gatewayRefreshStatus", verify: true })).toEqual({
      type: "gatewayRefreshStatus",
      verify: true,
    });
    expect(
      parseWorkbenchMessage({ type: "gatewaySubmitRedirect", redirectUrl: "http://127.0.0.1:1234/callback?code=x" }),
    ).toEqual({
      type: "gatewaySubmitRedirect",
      redirectUrl: "http://127.0.0.1:1234/callback?code=x",
    });

    expect(isSafeExternalHttpUrl("https://auth.internal/oauth/authorize")).toBe(true);
    expect(isSafeExternalHttpUrl("http://192.168.82.180:4100/oauth/device")).toBe(true);
    expect(isSafeExternalHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeExternalHttpUrl("not a url")).toBe(false);

    expect(
      extractDeviceUserCode(
        "http://192.168.82.180:4100/device?user_code=ABCD-EFGH",
        "Open http://192.168.82.180:4100/device and enter code: ABCD-EFGH",
      ),
    ).toBe("ABCD-EFGH");
    expect(
      extractDeviceUserCode("http://192.168.82.180:4100/device", "Open page and enter code: WXYZ-1234"),
    ).toBe("WXYZ-1234");

    let authenticated = false;
    let forcePrompt401 = false;
    let promptCount = 0;
    let openedAuthUrl: string | undefined;
    let submittedRedirectCode: string | undefined;
    let oauthAttemptComplete = false;
    let sseRes: http.ServerResponse | undefined;

    const mockServer = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/") {
        res.writeHead(200);
        res.end("ok");
        return;
      }
      if (reqUrl.pathname === "/api/event") {
        sseRes = res;
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        res.write("data: {\"type\":\"server.connected\"}\n\n");
        return;
      }
      if (reqUrl.pathname === "/api/gateway/status") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            configured: true,
            authenticated,
            requireAuth: true,
            lockProviders: true,
            allowDeviceFlow: true,
            managed: true,
            brokerBaseUrl: "http://192.168.82.180:4100",
            user: authenticated ? { email: "alice@company.com" } : undefined,
            models: authenticated ? ["claude-sonnet-4"] : [],
            reason: authenticated ? undefined : forcePrompt401 ? "expired" : "not_signed_in",
          }),
        );
        return;
      }
      if (reqUrl.pathname === "/api/gateway/logout" && req.method === "POST") {
        authenticated = false;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ revoked: true, removed: 1 }));
        return;
      }
      if (reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth" && req.method === "POST") {
        oauthAttemptComplete = false;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            location: { directory: "/tmp" },
            data: {
              attemptID: "con_test_1",
              url: "http://192.168.82.180:4100/oauth/authorize?state=s1",
              instructions: "Open the browser to sign in.",
              mode: "auto",
              paste: true,
              time: { created: Date.now(), expires: Date.now() + 60_000 },
            },
          }),
        );
        return;
      }
      if (reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth/con_test_1" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            location: { directory: "/tmp" },
            data: {
              status: oauthAttemptComplete ? "complete" : "pending",
              time: { created: Date.now(), expires: Date.now() + 60_000 },
            },
          }),
        );
        return;
      }
      if (
        reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth/con_test_1/complete" &&
        req.method === "POST"
      ) {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { code?: string };
          submittedRedirectCode = parsed.code;
          authenticated = true;
          oauthAttemptComplete = true;
          res.writeHead(204);
          res.end();
        });
        return;
      }
      if (reqUrl.pathname === "/api/integration/codevista-gateway/connect/oauth/con_test_1" && req.method === "DELETE") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (reqUrl.pathname === "/api/info") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ version: "1.0.0", pid: 1 }));
        return;
      }
      if (reqUrl.pathname === "/api/config") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([]));
        return;
      }
      if (reqUrl.pathname === "/api/session" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "ses_1", title: "Test", time: { created: 1, updated: 1 } }] }));
        return;
      }
      if (reqUrl.pathname === "/api/session/active") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: {} }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_1") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { id: "ses_1", title: "Test", time: { created: 1, updated: 1 } } }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_1/message") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_1/diff") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_1/permission" || reqUrl.pathname === "/api/session/ses_1/form") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      if (reqUrl.pathname === "/api/model") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: authenticated
              ? [{ id: "codevista-gateway/claude-sonnet-4", modelID: "claude-sonnet-4", providerID: "codevista-gateway", name: "Claude Sonnet 4" }]
              : [],
          }),
        );
        return;
      }
      if (reqUrl.pathname === "/api/model/default") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: authenticated
              ? { id: "codevista-gateway/claude-sonnet-4", modelID: "claude-sonnet-4", providerID: "codevista-gateway", name: "Claude Sonnet 4" }
              : undefined,
          }),
        );
        return;
      }
      if (
        reqUrl.pathname === "/api/agent" ||
        reqUrl.pathname === "/api/command" ||
        reqUrl.pathname === "/api/skill" ||
        reqUrl.pathname === "/api/mcp" ||
        reqUrl.pathname === "/api/experimental/artifacts" ||
        reqUrl.pathname === "/api/experimental/automation" ||
        reqUrl.pathname === "/api/experimental/job" ||
        reqUrl.pathname === "/api/vcs/diff" ||
        reqUrl.pathname === "/api/permission/request" ||
        reqUrl.pathname === "/api/form"
      ) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      if (reqUrl.pathname === "/api/vcs") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { branch: { current: "main" } } }));
        return;
      }
      if (reqUrl.pathname === "/api/experimental/session/stats") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { sessions: 1, subagents: 0, prompts: 0, steps: 0, activeDays: 1 } }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_1/prompt" && req.method === "POST") {
        promptCount += 1;
        if (forcePrompt401) {
          authenticated = false;
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              _tag: "GatewayAuthRequiredError",
              reason: "expired",
              message: "Session expired.",
              brokerUrl: "http://192.168.82.180:4100",
            }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { ok: true } }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
    const { port } = mockServer.address() as AddressInfo;
    const serverUrl = `http://127.0.0.1:${port}`;

    const manager = new LocalServerManager({
      extensionPath: "/tmp",
      getConfig: () => ({
        binaryPath: "",
        serverUrl,
        configPath: "",
        locale: "en",
        allowedHosts: [],
        defaultMode: "sidebar",
      }),
      resolveBinaryPath: () => undefined,
      buildEnv: () => ({}),
      readinessTimeoutMs: 3_000,
      pollIntervalMs: 50,
    });

    const controller = new WorkbenchController({
      extensionPath: "/tmp",
      serverManager: manager,
      getConfig: () => ({
        binaryPath: "",
        serverUrl,
        configPath: "",
        locale: "en",
        allowedHosts: [],
        defaultMode: "sidebar",
      }),
      openExternalUrl: async (url) => {
        openedAuthUrl = url;
        return true;
      },
      openDiff: async () => undefined,
    });

    const gatewayEvents: Array<boolean> = [];
    const gwSub = controller.onDidChangeGatewayStatus((status) => {
      gatewayEvents.push(Boolean(status?.authenticated));
    });

    try {
      await manager.start();
      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(controller.isGatewayLocked()).toBe(true);
      expect(controller.getGatewayStatus()?.reason).toBe("not_signed_in");
      expect(controller.getSnapshot().models.length).toBe(0);

      // Prompt should be blocked locally when gateway requires auth
      await controller.handleWebviewMessage({ type: "sendPrompt", text: "Blocked prompt" });
      expect(promptCount).toBe(0);

      // Start browser sign-in, verify external URL opened, submit pasted redirect, verify unlock
      await controller.startGatewaySignIn("browser");
      expect(openedAuthUrl).toBe("http://192.168.82.180:4100/oauth/authorize?state=s1");
      expect(controller.getSnapshot().gatewayAuthFlow.status).toBe("pending-browser");
      expect(controller.getSnapshot().gatewayAuthFlow.paste).toBe(true);

      await controller.submitGatewayRedirect("http://127.0.0.1:1234/callback?code=c1&state=s1");
      expect(submittedRedirectCode).toBe("http://127.0.0.1:1234/callback?code=c1&state=s1");
      expect(controller.isGatewayLocked()).toBe(false);
      expect(controller.getSnapshot().gatewayAuthFlow.status).toBe("idle");
      expect(controller.getGatewayStatus()?.user?.email).toBe("alice@company.com");
      expect(controller.getSnapshot().models.length).toBe(1);
      expect(controller.getSnapshot().activeModel?.id).toBe("claude-sonnet-4");

      // Prompt returning 401 GatewayAuthRequiredError should immediately lock UI
      forcePrompt401 = true;
      await controller.handleWebviewMessage({ type: "sendPrompt", text: "Trigger 401" });
      expect(promptCount).toBe(1);
      expect(controller.isGatewayLocked()).toBe(true);
      expect(controller.getGatewayStatus()?.reason).toBe("expired");

      // SSE gateway.status_changed unlocks and re-hydrates models
      forcePrompt401 = false;
      authenticated = true;
      sseRes?.write("data: {\"type\":\"gateway.status_changed\",\"data\":{\"authenticated\":true}}\n\n");
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(controller.isGatewayLocked()).toBe(false);
      expect(controller.getSnapshot().models.length).toBe(1);

      // Sign out locks again
      await controller.signOutGateway();
      expect(controller.isGatewayLocked()).toBe(true);
      expect(gatewayEvents.length).toBeGreaterThanOrEqual(3);
    } finally {
      gwSub.dispose();
      controller.dispose();
      sseRes?.end();
      await manager.stop();
      manager.dispose();
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });
});

describe("Webview performance, markdown safety, timeout & draft recovery regressions", () => {
  test("renderMarkdown handles bold/italic/nested formatting without infinite loop and guards huge inputs", () => {
    interface MiniNode {
      readonly tagName: string;
      className: string;
      textContent: string;
      readonly children: MiniNode[];
      appendChild(child: MiniNode): MiniNode;
      setAttribute(name: string, value: string): void;
      addEventListener(): void;
    }
    const makeNode = (tagName: string, initialText = ""): MiniNode => {
      const node: MiniNode = {
        tagName,
        className: "",
        textContent: initialText,
        children: [],
        appendChild(child: MiniNode) {
          if (child.tagName === "#fragment") {
            this.children.push(...child.children);
          } else {
            this.children.push(child);
          }
          return child;
        },
        setAttribute() {},
        addEventListener() {},
      };
      return node;
    };
    const collectText = (node: MiniNode): string =>
      node.children.length === 0 ? node.textContent : node.children.map(collectText).join("");
    const collectTags = (node: MiniNode, out: string[] = []): string[] => {
      out.push(node.tagName);
      for (const child of node.children) {
        collectTags(child, out);
      }
      return out;
    };

    const prevDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createDocumentFragment: () => makeNode("#fragment"),
      createElement: (tag: string) => makeNode(tag.toLowerCase()),
      createTextNode: (text: string) => makeNode("#text", text),
    };

    try {
      const startedAt = Date.now();
      const frag = renderMarkdown(
        "Hello **bold** and *italic* and ~~strike~~ and **nested *emphasis* bold** with foo_bar_baz!",
      ) as unknown as MiniNode;
      const elapsedMs = Date.now() - startedAt;

      expect(elapsedMs).toBeLessThan(250);
      expect(collectText(frag)).toBe("Hello bold and italic and strike and nested emphasis bold with foo_bar_baz!");
      const tags = collectTags(frag);
      expect(tags).toContain("strong");
      expect(tags).toContain("em");
      expect(tags).toContain("del");

      // Snake-case identifiers must NOT be turned into <em> tags
      const snakeFrag = renderMarkdown("Check foo_bar_baz and a_b_c values") as unknown as MiniNode;
      expect(collectTags(snakeFrag)).not.toContain("em");

      // Huge markdown (>80KB) falls back fast without blocking the main thread
      const hugeStart = Date.now();
      const hugeFrag = renderMarkdown(`**bold** ${"x".repeat(90_000)}`) as unknown as MiniNode;
      expect(Date.now() - hugeStart).toBeLessThan(250);
      expect(collectTags(hugeFrag)).toContain("pre");
    } finally {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  });

  test("CodeVistaApiClient uses tiered timeouts for prompt/diff calls and honors custom override", async () => {
    const defaultClient = new CodeVistaApiClient({ baseUrl: "http://127.0.0.1:1" });
    expect(defaultClient.getEffectiveTimeoutMs("default")).toBe(DEFAULT_REQUEST_TIMEOUT_MS);
    expect(defaultClient.getEffectiveTimeoutMs("diff")).toBe(DIFF_REQUEST_TIMEOUT_MS);
    expect(defaultClient.getEffectiveTimeoutMs("long")).toBe(LONG_REQUEST_TIMEOUT_MS);
    expect(LONG_REQUEST_TIMEOUT_MS).toBeGreaterThan(DEFAULT_REQUEST_TIMEOUT_MS);

    const customClient = new CodeVistaApiClient({ baseUrl: "http://127.0.0.1:1", requestTimeoutMs: 500 });
    expect(customClient.getEffectiveTimeoutMs("long")).toBe(500);

    const slowServer = http.createServer((req, res) => {
      const timer = setTimeout(() => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { ok: true } }));
      }, 160);
      timer.unref();
    });
    await new Promise<void>((resolve) => slowServer.listen(0, "127.0.0.1", () => resolve()));
    const { port } = slowServer.address() as AddressInfo;

    try {
      const fastFailClient = new CodeVistaApiClient({
        baseUrl: `http://127.0.0.1:${port}`,
        requestTimeoutMs: 60,
      });
      await expect(fastFailClient.sendPrompt("ses_1", { text: "hi" })).rejects.toThrow(/timed out after 60ms/i);
      const res = await fastFailClient.sendPrompt("ses_1", { text: "hi" }, undefined, 1_000);
      expect(res).toEqual({ ok: true });
    } finally {
      await new Promise<void>((resolve) => slowServer.close(() => resolve()));
    }
  });

  test("WorkbenchController deduplicates workspace stats, batches streamDelta, gates VCS diff, truncates payloads, and restores draft on prompt error", async () => {
    let sseRes: http.ServerResponse | undefined;
    let vcsDiffCalls = 0;
    const hugeToolOutput = "A".repeat(MAX_TOOL_OUTPUT_CHARS + 5_000);
    const hugePatch = `--- a/big.ts\n+++ b/big.ts\n@@ -1,1 +1,2 @@\n line1\n+${"B".repeat(MAX_DIFF_PATCH_CHARS + 4_000)}\n`;

    const mockServer = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/api/event") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        res.write(": ok\n\n");
        sseRes = res;
        return;
      }
      if (reqUrl.pathname === "/api/info") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ version: "2.4.5", pid: 1 }));
        return;
      }
      if (reqUrl.pathname === "/api/config") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([]));
        return;
      }
      if (reqUrl.pathname === "/api/gateway/status") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            configured: false,
            authenticated: true,
            requireAuth: false,
            lockProviders: false,
            allowDeviceFlow: true,
            managed: false,
            models: [],
          }),
        );
        return;
      }
      if (reqUrl.pathname === "/api/session" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "ses_perf", title: "Perf", time: { created: 1, updated: 1 } }] }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_perf") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { id: "ses_perf", title: "Perf", time: { created: 1, updated: 1 } } }));
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_perf/message") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              {
                id: "m1",
                type: "assistant",
                time: { created: 10, completed: 20 },
                content: [
                  {
                    type: "tool",
                    id: "tool_1",
                    name: "read",
                    state: { status: "completed", content: [{ type: "text", text: hugeToolOutput }] },
                  },
                ],
              },
            ],
          }),
        );
        return;
      }
      if (reqUrl.pathname === "/api/vcs/diff") {
        vcsDiffCalls += 1;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: [{ file: "big.ts", status: "modified", additions: 1, deletions: 0, patch: hugePatch }],
          }),
        );
        return;
      }
      if (reqUrl.pathname === "/api/session/ses_perf/prompt" && req.method === "POST") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Upstream temporary error" }));
        return;
      }
      if (reqUrl.pathname === "/api/vcs") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { branch: { current: "main" } } }));
        return;
      }
      if (reqUrl.pathname === "/api/session/active") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: {} }));
        return;
      }
      if (reqUrl.pathname === "/api/experimental/session/stats") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { sessions: 1, subagents: 0, prompts: 0, steps: 0, activeDays: 1 } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [] }));
    });

    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
    const { port } = mockServer.address() as AddressInfo;
    const serverUrl = `http://127.0.0.1:${port}`;

    let openedDiffAfter = "";
    const manager = new LocalServerManager({
      extensionPath: "/tmp",
      getConfig: () => ({
        binaryPath: "",
        serverUrl,
        configPath: "",
        locale: "en",
        allowedHosts: [],
        defaultMode: "sidebar",
      }),
      resolveBinaryPath: () => undefined,
      buildEnv: () => ({}),
      readinessTimeoutMs: 3_000,
      pollIntervalMs: 50,
    });

    const controller = new WorkbenchController({
      extensionPath: "/tmp",
      serverManager: manager,
      getConfig: () => ({
        binaryPath: "",
        serverUrl,
        configPath: "",
        locale: "en",
        allowedHosts: [],
        defaultMode: "sidebar",
      }),
      openDiff: async (req) => {
        openedDiffAfter = req.after;
      },
    });

    const received: Array<{ readonly type: string; readonly [k: string]: unknown }> = [];
    const sinkSub = controller.attachSink((msg) => {
      received.push(msg as unknown as { readonly type: string; readonly [k: string]: unknown });
      return true;
    });

    try {
      await manager.start();
      await new Promise((resolve) => setTimeout(resolve, 220));

      // 1. VCS diff must NOT be fetched while Changes inspector is closed
      expect(vcsDiffCalls).toBe(0);

      // 2. Giant tool output must be truncated in WorkbenchSnapshot
      const firstTool = controller.getSnapshot().messages[0]?.parts?.[0];
      expect(firstTool?.kind).toBe("tool");
      if (firstTool?.kind === "tool") {
        expect(firstTool.outputText?.length ?? 0).toBeLessThan(MAX_TOOL_OUTPUT_CHARS + 120);
        expect(firstTool.outputText).toContain("truncated");
      }

      // 3. Repeated unchanged updateWorkspaceStats calls must emit 0 extra snapshots
      received.length = 0;
      controller.updateWorkspaceStats({ activeDiagnosticsCount: 0, openEditorsCount: 0 });
      controller.updateWorkspaceStats({ activeDiagnosticsCount: 0, openEditorsCount: 0 });
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(received.filter((m) => m.type === "snapshot").length).toBe(0);

      // 4. Rapid SSE stream deltas must coalesce into a single batched streamDelta message
      received.length = 0;
      for (let i = 0; i < 30; i += 1) {
        sseRes?.write(
          `data: ${JSON.stringify({
            type: "session.text.delta",
            data: { sessionID: "ses_perf", assistantMessageID: "msg_stream", ordinal: 0, delta: `t${i} ` },
          })}\n\n`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 110));
      const deltas = received.filter((m) => m.type === "streamDelta");
      expect(deltas.length).toBeGreaterThanOrEqual(1);
      expect(deltas.length).toBeLessThan(10);
      expect(deltas.map((d) => String(d.delta)).join("")).toContain("t0 t1 ");

      // 5. filesystem.changed while inspector closed must NOT call /api/vcs/diff
      sseRes?.write(`data: ${JSON.stringify({ type: "filesystem.changed", data: {} })}\n\n`);
      await new Promise((resolve) => setTimeout(resolve, 420));
      expect(vcsDiffCalls).toBe(0);

      // 6. Opening Changes inspector fetches diff, truncates snapshot patch, yet openPatchDiff opens full patch
      await controller.handleWebviewMessage({ type: "refreshInspector", tab: "changes" });
      expect(vcsDiffCalls).toBe(1);
      const snapPatch = controller.getSnapshot().vcsDiffs[0]?.patch ?? "";
      expect(snapPatch.length).toBeLessThan(MAX_DIFF_PATCH_CHARS + 120);
      await controller.handleWebviewMessage({ type: "openPatchDiff", file: "big.ts", source: "vcs" });
      expect(openedDiffAfter.length).toBeGreaterThan(MAX_DIFF_PATCH_CHARS);

      // 7. Failed sendPrompt broadcasts promptFailed so webview can restore user's draft
      received.length = 0;
      await controller.handleWebviewMessage({ type: "sendPrompt", text: "Please keep my draft!" });
      const failedMsg = received.find((m) => m.type === "promptFailed");
      expect(failedMsg).toBeDefined();
      expect(failedMsg?.text).toBe("Please keep my draft!");
    } finally {
      sinkSub.dispose();
      controller.dispose();
      sseRes?.end();
      await manager.stop();
      manager.dispose();
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });
});
