import { ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import type { CodeVistaConfig } from "./config.js";

export type ServerStatus = "stopped" | "starting" | "ready" | "error";

export type ServerErrorCode =
  | "missing-binary"
  | "invalid-server-url"
  | "spawn-failed"
  | "readiness-timeout"
  | "process-exited";

export interface ServerStatusEvent {
  status: ServerStatus;
  url?: string;
  origin?: string;
  managed: boolean;
  errorCode?: ServerErrorCode;
  message?: string;
}

export interface ServerUrlValidationSuccess {
  ok: true;
  url: string;
  origin: string;
  hostname: string;
  isLoopback: boolean;
}

export interface ServerUrlValidationFailure {
  ok: false;
  reason: string;
}

export type ServerUrlValidationResult = ServerUrlValidationSuccess | ServerUrlValidationFailure;

export interface LogChannel {
  appendLine(value: string): void;
  show?(preserveFocus?: boolean): void;
  dispose?(): void;
}

export interface DisposableLike {
  dispose(): void;
}

export interface LocalServerManagerOptions {
  extensionPath: string;
  getConfig: () => CodeVistaConfig;
  resolveBinaryPath: (config: CodeVistaConfig, extensionPath: string) => string | undefined;
  buildEnv: (config: CodeVistaConfig) => Record<string, string>;
  getWorkspaceRoot?: () => string | undefined;
  outputChannel?: LogChannel;
  readinessTimeoutMs?: number;
  pollIntervalMs?: number;
  probeTimeoutMs?: number;
}

// `codevista serve` strictly requires HTTP Basic Auth username `"opencode"`
// (see `packages/server/src/auth.ts:21` and `packages/cli/src/services/server-connection.ts:38`).
const DEFAULT_BASIC_USERNAME = "opencode";

export function buildBasicAuthHeader(password: string, username: string = DEFAULT_BASIC_USERNAME): string {
  const token = Buffer.from(`${username}:${password}`, "utf8").toString("base64");
  return `Basic ${token}`;
}

export function redactSecretsFromText(text: string, secrets: readonly (string | undefined)[]): string {
  if (!text) {
    return text;
  }
  const uniqueTokens = new Set<string>();
  for (const raw of secrets) {
    if (!raw) {
      continue;
    }
    const trimmed = raw.trim();
    const basicMatch = /^Basic\s+(.+)$/i.exec(raw);
    if (basicMatch) {
      uniqueTokens.add(raw);
      const token = basicMatch[1].trim();
      if (token) {
        uniqueTokens.add(token);
        uniqueTokens.add(`Basic ${token}`);
        try {
          const decoded = Buffer.from(token, "base64").toString("utf8");
          const colonIdx = decoded.indexOf(":");
          if (colonIdx >= 0) {
            const decodedPw = decoded.slice(colonIdx + 1);
            if (decodedPw.length >= 4) {
              uniqueTokens.add(decodedPw);
              const trimmedPw = decodedPw.trim();
              if (trimmedPw.length >= 4) {
                uniqueTokens.add(trimmedPw);
              }
            }
          }
        } catch {
          // Ignore malformed base64 tokens.
        }
      }
      continue;
    }
    uniqueTokens.add(raw);
    if (trimmed) {
      uniqueTokens.add(trimmed);
    }
    const b64 = Buffer.from(`${DEFAULT_BASIC_USERNAME}:${raw}`, "utf8").toString("base64");
    uniqueTokens.add(`Basic ${b64}`);
    uniqueTokens.add(b64);
  }

  let output = text;
  const sorted = Array.from(uniqueTokens).sort((a, b) => b.length - a.length);
  for (const secret of sorted) {
    if (secret.length > 0 && output.includes(secret)) {
      output = output.split(secret).join("[REDACTED]");
    }
  }
  return output;
}

const DEFAULT_READINESS_TIMEOUT_MS = 15_000;
const DEFAULT_POLL_INTERVAL_MS = 250;
const DEFAULT_PROBE_TIMEOUT_MS = 1_500;
const STOP_GRACE_MS = 2_000;
const IPV4_LOOPBACK_RE = /^127\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

function stripIpv6Brackets(host: string): string {
  if (host.startsWith("[") && host.endsWith("]")) {
    return host.slice(1, -1);
  }
  return host;
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = stripIpv6Brackets(hostname.toLowerCase());
  return normalized === "127.0.0.1" || normalized === "localhost" || normalized === "::1" || IPV4_LOOPBACK_RE.test(normalized);
}

function isHostAllowed(parsedUrl: URL, allowedHosts: readonly string[]): boolean {
  const targetHost = parsedUrl.host.toLowerCase();
  const targetHostname = stripIpv6Brackets(parsedUrl.hostname.toLowerCase());

  for (const rawEntry of allowedHosts) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry || entry === "*" || entry.includes("*")) {
      continue;
    }

    if (entry.includes("://")) {
      try {
        const entryUrl = new URL(entry);
        if (entryUrl.protocol !== "http:" && entryUrl.protocol !== "https:") {
          continue;
        }
        if (entryUrl.origin.toLowerCase() === parsedUrl.origin.toLowerCase()) {
          return true;
        }
      } catch {
        continue;
      }
      continue;
    }

    // Strip any accidental trailing slash or path fragment
    const cleanEntry = entry.replace(/\/+$/, "");
    if (cleanEntry.includes("/")) {
      continue;
    }

    // Match explicit host:port (including [::1]:port)
    if (cleanEntry === targetHost) {
      return true;
    }

    // Match bare hostname (IPv4, domain, or IPv6 with/without brackets)
    if (stripIpv6Brackets(cleanEntry) === targetHostname) {
      return true;
    }
  }

  return false;
}

export function validateServerUrl(
  urlStr: string,
  allowedHosts: readonly string[] = [],
): ServerUrlValidationResult {
  const trimmed = urlStr.trim();
  if (!trimmed) {
    return { ok: false, reason: "Server URL is empty." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: `Invalid server URL: "${trimmed}".` };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: `Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: "Server URL must not contain embedded credentials.",
    };
  }

  if (!parsed.hostname) {
    return { ok: false, reason: "Server URL is missing a hostname." };
  }

  const loopback = isLoopbackHostname(parsed.hostname);
  if (!loopback && !isHostAllowed(parsed, allowedHosts)) {
    return {
      ok: false,
      reason: `Non-loopback host "${parsed.hostname}" is rejected unless listed in codevista.allowedHosts.`,
    };
  }

  const normalizedPath = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
  const normalizedUrl = `${parsed.origin}${normalizedPath}${parsed.search}`;

  return {
    ok: true,
    url: normalizedUrl,
    origin: parsed.origin,
    hostname: stripIpv6Brackets(parsed.hostname.toLowerCase()),
    isLoopback: loopback,
  };
}

export class LocalServerManager implements DisposableLike {
  private readonly extensionPath: string;
  private readonly getConfig: () => CodeVistaConfig;
  private readonly resolveBinaryPath: (config: CodeVistaConfig, extensionPath: string) => string | undefined;
  private readonly buildEnv: (config: CodeVistaConfig) => Record<string, string>;
  private readonly getWorkspaceRoot?: () => string | undefined;
  private readonly outputChannel?: LogChannel;
  private readonly readinessTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly probeTimeoutMs: number;

  private readonly listeners = new Set<(event: ServerStatusEvent) => void>();
  private state: ServerStatusEvent = { status: "stopped", managed: true };
  private child: ChildProcess | undefined;
  private activePassword: string | undefined;
  private startPromise: Promise<ServerStatusEvent> | undefined;
  private runGeneration = 0;
  private disposed = false;

  constructor(options: LocalServerManagerOptions) {
    this.extensionPath = options.extensionPath;
    this.getConfig = options.getConfig;
    this.resolveBinaryPath = options.resolveBinaryPath;
    this.buildEnv = options.buildEnv;
    this.getWorkspaceRoot = options.getWorkspaceRoot;
    this.outputChannel = options.outputChannel;
    this.readinessTimeoutMs = options.readinessTimeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  }

  public getStatus(): ServerStatusEvent {
    return { ...this.state };
  }

  public getServerUrl(): string | undefined {
    return this.state.url;
  }

  public getAllowedHosts(): readonly string[] {
    return this.getConfig().allowedHosts;
  }

  public getBinaryPath(): string | undefined {
    return this.resolveBinaryPath(this.getConfig(), this.extensionPath);
  }

  public getAuthHeader(): string | undefined {
    const password = this.resolveAuthPassword();
    if (!password) {
      return undefined;
    }
    return buildBasicAuthHeader(password, DEFAULT_BASIC_USERNAME);
  }

  public onStatusChange(listener: (event: ServerStatusEvent) => void): DisposableLike {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  }

  public async ensureStarted(): Promise<ServerStatusEvent> {
    if (this.disposed) {
      return this.getStatus();
    }
    if (this.state.status === "ready" && this.state.url) {
      const alive = await this.probeReadiness(this.state.url);
      if (alive) {
        return this.getStatus();
      }
      this.log("Existing CodeVista server did not respond to readiness probe; restarting.");
      return this.restart();
    }
    if (this.startPromise) {
      return this.startPromise;
    }
    return this.start();
  }

  public async start(): Promise<ServerStatusEvent> {
    if (this.disposed) {
      return this.getStatus();
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    const generation = ++this.runGeneration;
    const task = this.startInternal(generation).finally(() => {
      if (this.startPromise === task) {
        this.startPromise = undefined;
      }
    });
    this.startPromise = task;
    return task;
  }

  public async restart(): Promise<ServerStatusEvent> {
    this.log("Restarting CodeVista server...");
    await this.stop();
    if (this.disposed) {
      return this.getStatus();
    }
    return this.start();
  }

  public async stop(): Promise<void> {
    this.runGeneration += 1;
    this.startPromise = undefined;

    const proc = this.child;
    this.child = undefined;
    this.activePassword = undefined;

    if (proc) {
      await this.terminateChild(proc);
    }

    if (this.state.status !== "stopped") {
      this.emitState({ status: "stopped", managed: true });
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.runGeneration += 1;
    this.startPromise = undefined;

    const proc = this.child;
    this.child = undefined;
    this.activePassword = undefined;

    if (proc && proc.exitCode === null && !proc.killed) {
      try {
        proc.kill("SIGTERM");
      } catch {
        // Ignore already-exited process errors during shutdown.
      }
      const killTimer = setTimeout(() => {
        if (proc.exitCode === null && !proc.killed) {
          try {
            proc.kill("SIGKILL");
          } catch {
            // Ignore shutdown kill errors.
          }
        }
      }, STOP_GRACE_MS);
      killTimer.unref();
    }

    this.listeners.clear();
  }

  private async startInternal(generation: number): Promise<ServerStatusEvent> {
    const config = this.getConfig();

    if (config.serverUrl) {
      return this.connectExternalServer(config, generation);
    }

    return this.spawnManagedServer(config, generation);
  }

  private async connectExternalServer(
    config: CodeVistaConfig,
    generation: number,
  ): Promise<ServerStatusEvent> {
    const validation = validateServerUrl(config.serverUrl, config.allowedHosts);
    if (!validation.ok) {
      this.log(`Rejected configured serverUrl: ${validation.reason}`);
      return this.emitIfCurrent(generation, {
        status: "error",
        managed: false,
        errorCode: "invalid-server-url",
        message: validation.reason,
      });
    }

    this.log(`Connecting to configured CodeVista server at ${validation.url}`);
    this.emitIfCurrent(generation, {
      status: "starting",
      url: validation.url,
      origin: validation.origin,
      managed: false,
    });

    const ready = await this.waitForReadiness(validation.url, generation);
    if (generation !== this.runGeneration || this.disposed) {
      return this.getStatus();
    }

    if (!ready) {
      const message = `Timed out waiting for CodeVista server at ${validation.url}.`;
      this.log(message);
      return this.emitIfCurrent(generation, {
        status: "error",
        url: validation.url,
        origin: validation.origin,
        managed: false,
        errorCode: "readiness-timeout",
        message,
      });
    }

    this.log(`Connected to CodeVista server at ${validation.url}`);
    return this.emitIfCurrent(generation, {
      status: "ready",
      url: validation.url,
      origin: validation.origin,
      managed: false,
    });
  }

  private async spawnManagedServer(
    config: CodeVistaConfig,
    generation: number,
  ): Promise<ServerStatusEvent> {
    const binaryPath = this.resolveBinaryPath(config, this.extensionPath);
    if (!binaryPath) {
      const message = "CodeVista binary not found.";
      this.log(message);
      return this.emitIfCurrent(generation, {
        status: "error",
        managed: true,
        errorCode: "missing-binary",
        message,
      });
    }

    let port: number;
    try {
      port = await findFreeLoopbackPort();
    } catch (error) {
      const message = `Failed to allocate a free local port: ${formatError(error)}`;
      this.log(message);
      return this.emitIfCurrent(generation, {
        status: "error",
        managed: true,
        errorCode: "spawn-failed",
        message,
      });
    }

    if (generation !== this.runGeneration || this.disposed) {
      return this.getStatus();
    }

    const url = `http://127.0.0.1:${port}`;
    const args = ["serve", "--hostname", "127.0.0.1", "--port", String(port)];
    const password = randomBytes(32).toString("hex");
    this.activePassword = password;

    this.log(`Starting local CodeVista server: ${binaryPath} ${args.join(" ")}`);
    this.emitIfCurrent(generation, {
      status: "starting",
      url,
      origin: url,
      managed: true,
    });

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...this.buildEnv(config),
      CODEVISTA_PASSWORD: password,
      CODEVISTA_SERVER_PASSWORD: password,
    };

    let proc: ChildProcess;
    try {
      proc = spawn(binaryPath, args, {
        cwd: this.getWorkspaceRoot?.() || process.cwd(),
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      this.activePassword = undefined;
      const message = `Failed to spawn CodeVista server: ${formatError(error)}`;
      this.log(message);
      return this.emitIfCurrent(generation, {
        status: "error",
        managed: true,
        errorCode: "spawn-failed",
        message,
      });
    }

    this.child = proc;
    let exitedEarly = false;
    let earlyExitMessage: string | undefined;

    proc.stdout?.on("data", (chunk: Buffer | string) => {
      this.logChildOutput("stdout", chunk.toString("utf8"));
    });

    proc.stderr?.on("data", (chunk: Buffer | string) => {
      this.logChildOutput("stderr", chunk.toString("utf8"));
    });

    proc.on("error", (error) => {
      exitedEarly = true;
      earlyExitMessage = `CodeVista server process error: ${formatError(error)}`;
      this.log(earlyExitMessage);
      if (this.child === proc) {
        this.child = undefined;
        this.activePassword = undefined;
      }
      if (generation === this.runGeneration && !this.disposed) {
        this.emitState({
          status: "error",
          url,
          origin: url,
          managed: true,
          errorCode: "spawn-failed",
          message: earlyExitMessage,
        });
      }
    });

    proc.on("exit", (code, signal) => {
      exitedEarly = true;
      const detail = signal ? `signal ${signal}` : `exit code ${code ?? "unknown"}`;
      earlyExitMessage = `CodeVista server exited (${detail}).`;
      this.log(earlyExitMessage);
      if (this.child === proc) {
        this.child = undefined;
        this.activePassword = undefined;
      }
      if (generation === this.runGeneration && !this.disposed && this.state.status === "ready") {
        this.emitState({
          status: "error",
          url,
          origin: url,
          managed: true,
          errorCode: "process-exited",
          message: earlyExitMessage,
        });
      }
    });

    const ready = await this.waitForReadiness(url, generation, () => exitedEarly);
    if (generation !== this.runGeneration || this.disposed) {
      if (this.child === proc) {
        this.child = undefined;
      }
      await this.terminateChild(proc);
      return this.getStatus();
    }

    if (!ready) {
      if (this.child === proc) {
        this.child = undefined;
        this.activePassword = undefined;
      }
      await this.terminateChild(proc);

      const message = earlyExitMessage ?? `Timed out waiting for local CodeVista server on ${url}.`;
      this.log(message);
      return this.emitIfCurrent(generation, {
        status: "error",
        url,
        origin: url,
        managed: true,
        errorCode: exitedEarly ? "process-exited" : "readiness-timeout",
        message,
      });
    }

    this.log(`Local CodeVista server is ready at ${url}`);
    return this.emitIfCurrent(generation, {
      status: "ready",
      url,
      origin: url,
      managed: true,
    });
  }

  private async waitForReadiness(
    url: string,
    generation: number,
    shouldAbort?: () => boolean,
  ): Promise<boolean> {
    const deadline = Date.now() + this.readinessTimeoutMs;
    while (Date.now() < deadline) {
      if (generation !== this.runGeneration || this.disposed || shouldAbort?.()) {
        return false;
      }
      const ok = await this.probeReadiness(url);
      if (ok) {
        return true;
      }
      if (generation !== this.runGeneration || this.disposed || shouldAbort?.()) {
        return false;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        break;
      }
      await delay(Math.min(this.pollIntervalMs, remaining));
    }
    return false;
  }

  private probeReadiness(baseUrl: string): Promise<boolean> {
    return new Promise((resolve) => {
      let target: URL;
      try {
        target = new URL("/", baseUrl);
      } catch {
        resolve(false);
        return;
      }

      if (target.protocol !== "http:" && target.protocol !== "https:") {
        resolve(false);
        return;
      }

      const authHeader = this.getAuthHeader();
      const transport = target.protocol === "https:" ? https : http;
      const req = transport.request(
        target,
        {
          method: "GET",
          timeout: this.probeTimeoutMs,
          headers: {
            Accept: "text/html,application/json,*/*",
            ...(authHeader ? { Authorization: authHeader } : {}),
          },
        },
        (res) => {
          res.resume();
          const status = res.statusCode ?? 0;
          resolve(status >= 200 && status < 500);
        },
      );

      req.on("timeout", () => {
        req.destroy();
        resolve(false);
      });

      req.on("error", () => {
        resolve(false);
      });

      req.end();
    });
  }

  private terminateChild(proc: ChildProcess): Promise<void> {
    if (proc.exitCode !== null || proc.killed) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      };

      proc.once("exit", finish);
      proc.once("close", finish);

      try {
        proc.kill("SIGTERM");
      } catch {
        finish();
        return;
      }

      const timer = setTimeout(() => {
        if (proc.exitCode === null) {
          try {
            proc.kill("SIGKILL");
          } catch {
            // Process may have already exited.
          }
        }
        finish();
      }, STOP_GRACE_MS);
      timer.unref();
    });
  }

  private emitIfCurrent(generation: number, next: ServerStatusEvent): ServerStatusEvent {
    if (generation !== this.runGeneration || this.disposed) {
      return this.getStatus();
    }
    return this.emitState(next);
  }

  private emitState(next: ServerStatusEvent): ServerStatusEvent {
    const sanitizedMessage = next.message ? this.redactSecret(next.message) : undefined;
    this.state = {
      status: next.status,
      url: next.url,
      origin: next.origin,
      managed: next.managed,
      errorCode: next.errorCode,
      message: sanitizedMessage,
    };
    for (const listener of this.listeners) {
      try {
        listener(this.getStatus());
      } catch (error) {
        this.log(`Status listener error: ${formatError(error)}`);
      }
    }
    return this.getStatus();
  }

  private logChildOutput(stream: "stdout" | "stderr", raw: string): void {
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trimEnd();
      if (!trimmed) {
        continue;
      }
      this.log(`[${stream}] ${this.redactSecret(trimmed)}`);
    }
  }

  private resolveAuthPassword(): string | undefined {
    if (this.activePassword) {
      return this.activePassword;
    }
    const isExternal = !this.state.managed || Boolean(this.getConfig().serverUrl?.trim());
    if (!isExternal) {
      return undefined;
    }
    const envPassword = process.env.CODEVISTA_PASSWORD || process.env.CODEVISTA_SERVER_PASSWORD;
    return envPassword && envPassword.length > 0 ? envPassword : undefined;
  }

  private redactSecret(text: string): string {
    return redactSecretsFromText(text, [
      this.activePassword,
      process.env.CODEVISTA_PASSWORD,
      process.env.CODEVISTA_SERVER_PASSWORD,
    ]);
  }

  private log(message: string): void {
    if (!this.outputChannel) {
      return;
    }
    const timestamp = new Date().toISOString();
    this.outputChannel.appendLine(`[${timestamp}] ${this.redactSecret(message)}`);
  }
}

function findFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not determine allocated loopback port.")));
        return;
      }
      const { port } = address;
      server.close((closeErr) => {
        if (closeErr) {
          reject(closeErr);
          return;
        }
        resolve(port);
      });
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
