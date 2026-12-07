import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { CodeVistaConfig, resolveLocale } from "./config.js";

const BINARY_NAME = process.platform === "win32" ? "codevista.exe" : "codevista";

export function resolveBinaryPath(config: CodeVistaConfig, extensionPath: string): string | undefined {
  if (config.binaryPath) {
    const expanded = expandHome(config.binaryPath);
    if (isAbsolute(expanded) || expanded.includes("/") || expanded.includes("\\")) {
      return isFile(expanded) ? expanded : undefined;
    }
    return lookupInPath(expanded);
  }

  const bundled = join(extensionPath, "bin", BINARY_NAME);
  if (isFile(bundled)) {
    return bundled;
  }

  return lookupInPath("codevista");
}

export function buildTerminalEnv(config: CodeVistaConfig, uiLanguage?: string): Record<string, string> {
  const env: Record<string, string> = {
    CODEVISTA_CALLER: "vscode",
    CODEVISTA_LOCALE: resolveLocale(config.locale, uiLanguage),
  };

  if (config.configPath) {
    env.CODEVISTA_CONFIG = config.configPath;
  }

  if (config.allowedHosts.length > 0) {
    env.CODEVISTA_ALLOWED_HOSTS = config.allowedHosts.join(",");
  }

  return env;
}

export function buildCliArgs(config: CodeVistaConfig): string[] {
  if (config.serverUrl) {
    return ["--server", config.serverUrl];
  }
  return [];
}

export function formatShellCommand(binaryPath: string, args: string[]): string {
  return [binaryPath, ...args].map(quoteShellArg).join(" ");
}

function expandHome(filePath: string): string {
  if (filePath === "~") {
    return homedir();
  }
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return join(homedir(), filePath.slice(2));
  }
  return filePath;
}

function isFile(filePath: string): boolean {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function lookupInPath(command: string): string | undefined {
  const tool = process.platform === "win32" ? "where" : "which";
  try {
    const output = execFileSync(tool, [command], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const candidates = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return candidates.find((candidate) => isFile(candidate));
  } catch {
    return undefined;
  }
}

function quoteShellArg(arg: string): string {
  if (/^[a-zA-Z0-9_./:@=-]+$/.test(arg)) {
    return arg;
  }
  if (process.platform === "win32") {
    return `"${arg.replace(/"/g, '\\"')}"`;
  }
  return `'${arg.replace(/'/g, "'\\''")}'`;
}
