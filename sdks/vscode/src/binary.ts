import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";
import { ensureExecutable } from "./bootstrap.js";
import type { CodeVistaConfig, CodeVistaLocale, ResolvedLocale } from "./config.js";

function resolveLocalePure(configured: CodeVistaLocale, uiLanguage = ""): ResolvedLocale {
  if (configured === "en" || configured === "vi") {
    return configured;
  }
  return uiLanguage.toLowerCase().startsWith("vi") ? "vi" : "en";
}

export type BinarySource = "configured" | "bundled" | "desktop" | "system" | "missing";

export interface FallbackBinaryOptions {
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
}

function getPathApi(platform: NodeJS.Platform, sampleBase?: string): typeof path.posix | typeof path.win32 {
  if (platform === "win32") {
    if (process.platform !== "win32" && sampleBase?.startsWith("/")) {
      return path.posix;
    }
    return path.win32;
  }
  return path.posix;
}

function joinForPlatform(platform: NodeJS.Platform, ...segments: string[]): string {
  return getPathApi(platform, segments[0]).join(...segments);
}

function resolveForPlatform(platform: NodeJS.Platform, targetPath: string): string {
  return getPathApi(platform, targetPath).resolve(targetPath);
}

function isBundledCandidate(candidate: string, extensionPath: string, platform: NodeJS.Platform): boolean {
  const bundledRoot = resolveForPlatform(platform, joinForPlatform(platform, extensionPath, "bin"));
  const resolvedCandidate = resolveForPlatform(platform, candidate);
  const pathApi = getPathApi(platform, bundledRoot);
  const relative = pathApi.relative(bundledRoot, resolvedCandidate);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${pathApi.sep}`) && !pathApi.isAbsolute(relative);
}

export function resolveBundledPtyPath(
  extensionPath: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  if (!extensionPath) {
    return undefined;
  }
  const exeName = platform === "win32" ? "codevista-pty.exe" : "codevista-pty";
  const candidate = joinForPlatform(platform, extensionPath, "bin", exeName);
  if (!isFile(candidate)) {
    return undefined;
  }
  return ensureExecutable(candidate, platform) ? candidate : undefined;
}

export function getFallbackBinaryCandidates(extensionPath: string, options?: FallbackBinaryOptions): string[] {
  const platform = options?.platform ?? process.platform;
  const arch = options?.arch ?? process.arch;
  const home = options?.homeDir ?? homedir();
  const env = options?.env ?? process.env;
  const exeName = platform === "win32" ? "codevista.exe" : "codevista";

  const candidates: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (candidate: string): void => {
    if (!candidate) {
      return;
    }
    const key = platform === "win32" ? candidate.toLowerCase() : candidate;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(candidate);
    }
  };

  if (extensionPath) {
    pushUnique(joinForPlatform(platform, extensionPath, "bin", exeName));
    pushUnique(joinForPlatform(platform, extensionPath, "bin", `${platform}-${arch}`, exeName));
  }

  if (platform === "darwin") {
    pushUnique("/Applications/CodeVista.app/Contents/Resources/codevista-cli");
    pushUnique(joinForPlatform(platform, home, "Applications", "CodeVista.app", "Contents", "Resources", "codevista-cli"));
  } else if (platform === "linux") {
    pushUnique("/opt/CodeVista/resources/codevista-cli");
    pushUnique(joinForPlatform(platform, home, ".local", "share", "codevista", "codevista-cli"));
  } else if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA?.trim() || joinForPlatform(platform, home, "AppData", "Local");
    pushUnique(joinForPlatform(platform, localAppData, "Programs", "CodeVista", "resources", "codevista-cli.exe"));
  }

  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA?.trim() || joinForPlatform(platform, home, "AppData", "Local");
    pushUnique(joinForPlatform(platform, localAppData, "CodeVista", "bin", "codevista.exe"));
  } else {
    pushUnique(joinForPlatform(platform, home, ".local", "bin", "codevista"));
    pushUnique("/opt/homebrew/bin/codevista");
    pushUnique("/usr/local/bin/codevista");
    pushUnique("/usr/bin/codevista");
  }

  return candidates;
}

export function getBinarySource(
  resolvedPath: string | undefined,
  extensionPath: string,
  configuredPath?: string,
): BinarySource {
  if (!resolvedPath) {
    return "missing";
  }
  if (configuredPath && configuredPath.trim().length > 0) {
    return "configured";
  }
  if (extensionPath && isBundledCandidate(resolvedPath, extensionPath, process.platform)) {
    return "bundled";
  }
  const normalized = resolvedPath.replace(/\\/g, "/").toLowerCase();
  if (
    normalized.includes("/codevista.app/contents/resources/codevista-cli") ||
    normalized.includes("/opt/codevista/resources/codevista-cli") ||
    normalized.includes("/.local/share/codevista/codevista-cli") ||
    normalized.includes("/programs/codevista/resources/codevista-cli.exe")
  ) {
    return "desktop";
  }
  return "system";
}

export function resolveBinaryPath(config: CodeVistaConfig, extensionPath: string): string | undefined {
  if (config.binaryPath) {
    const expanded = expandHome(config.binaryPath);
    if (path.isAbsolute(expanded) || expanded.includes("/") || expanded.includes("\\")) {
      return isFile(expanded) ? expanded : undefined;
    }
    return lookupInPath(expanded);
  }

  const candidates = getFallbackBinaryCandidates(extensionPath);
  for (const candidate of candidates) {
    if (!isFile(candidate)) {
      continue;
    }
    if (extensionPath && isBundledCandidate(candidate, extensionPath, process.platform)) {
      if (!ensureExecutable(candidate, process.platform)) {
        continue;
      }
    }
    return candidate;
  }

  return lookupInPath("codevista");
}

export function buildTerminalEnv(
  config: CodeVistaConfig,
  uiLanguage?: string,
  extensionPath?: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const clientType = baseEnv.CODEVISTA_CLIENT_TYPE?.trim();
  const env: Record<string, string> = {
    CODEVISTA_CALLER: "vscode",
    CODEVISTA_CLIENT_TYPE: clientType || "vscode",
    CODEVISTA_LOCALE: resolveLocalePure(config.locale, uiLanguage),
  };

  if (config.configPath) {
    env.CODEVISTA_CONFIG = config.configPath;
  }

  if (config.allowedHosts.length > 0) {
    env.CODEVISTA_ALLOWED_HOSTS = config.allowedHosts.join(",");
  }

  if (extensionPath && !baseEnv.CODEVISTA_PTY_BIN) {
    const ptyPath = resolveBundledPtyPath(extensionPath);
    if (ptyPath) {
      env.CODEVISTA_PTY_BIN = ptyPath;
    }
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
    return path.join(homedir(), filePath.slice(2));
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
