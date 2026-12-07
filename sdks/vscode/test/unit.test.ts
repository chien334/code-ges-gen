import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isWebviewToExtensionMessage,
  parseExtensionMessage,
  parseWebviewMessage,
  resolveSafeWorkspacePath,
} from "../src/bridge.js";
import { DiagnosticItem, formatDiagnostics, MAX_DIAGNOSTIC_ITEMS } from "../src/diagnostics.js";
import { LocalServerManager, ServerStatusEvent, validateServerUrl } from "../src/server.js";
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
  });

  test("l10n/bundle.l10n.json and l10n/bundle.l10n.vi.json have identical key sets and cover all workflow items", () => {
    const en = readJsonRecord("l10n/bundle.l10n.json");
    const vi = readJsonRecord("l10n/bundle.l10n.vi.json");
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());

    const requiredKeys = WORKFLOW_QUICK_ITEMS.flatMap((item) => [
      item.labelKey,
      item.descriptionKey,
      ...(item.inputPromptKey ? [item.inputPromptKey] : []),
      ...(item.inputPlaceholderKey ? [item.inputPlaceholderKey] : []),
    ]);
    for (const key of requiredKeys) {
      expect(en[key]).toBeDefined();
      expect(vi[key]).toBeDefined();
    }
  });
});
