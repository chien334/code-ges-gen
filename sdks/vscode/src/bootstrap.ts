import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";

export const MANAGED_WIN_SHIM_MARKER = ":: codevista-managed-shim";
export const SHELL_PROFILE_MARKER = "# Added by CodeVista VS Code extension";

export interface CodeVistaEnvironmentPaths {
  readonly configDir: string;
  readonly configFile: string;
  readonly configJsoncFile: string;
  readonly activeConfigFile: string;
  readonly dataDir: string;
  readonly stateDir: string;
  readonly planDir: string;
  readonly shimDir: string;
  readonly shimPath: string;
}

export type ShimInstallStatus =
  | "installed"
  | "updated"
  | "up-to-date"
  | "skipped-existing-custom"
  | "rejected-unsafe-path"
  | "error";

export interface ShimInstallResult {
  readonly status: ShimInstallStatus;
  readonly shimPath: string;
  readonly targetPath: string;
  readonly message?: string;
}

export interface DefaultDirectoriesResult {
  readonly createdDirs: readonly string[];
  readonly createdConfig: boolean;
  readonly configPath: string;
  readonly error?: string;
}

export interface ShellProfileInfo {
  readonly shellKind: "zsh" | "bash" | "fish" | "windows";
  readonly profilePath?: string;
  readonly snippet: string;
}

export interface AppendProfileResult {
  readonly status: "added" | "already-configured" | "error";
  readonly profilePath?: string;
  readonly message?: string;
}

export interface BootstrapEnvironmentOptions {
  readonly binaryPath?: string;
  readonly extensionPath: string;
  readonly locale: "en" | "vi";
  readonly autoInstallShim: boolean;
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}

export interface BootstrapReport {
  readonly paths: CodeVistaEnvironmentPaths;
  readonly binaryPath?: string;
  readonly bundledPtyPath?: string;
  readonly terminalPathDir?: string;
  readonly createdDirs: readonly string[];
  readonly createdConfig: boolean;
  readonly shimStatus?: ShimInstallStatus;
  readonly shimOnProcessPath: boolean;
  readonly errors: readonly string[];
}

function getPathApi(platform: NodeJS.Platform, sampleBase?: string): typeof path.posix | typeof path.win32 {
  if (platform === "win32") {
    // Allow cross-platform tests running on POSIX temp directories (e.g. "/var/...") to hit real fs cleanly.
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

function isAbsoluteForPlatform(platform: NodeJS.Platform, targetPath: string): boolean {
  if (platform === "win32") {
    return path.win32.isAbsolute(targetPath) || (process.platform !== "win32" && path.posix.isAbsolute(targetPath));
  }
  return path.posix.isAbsolute(targetPath);
}

function isFile(filePath: string): boolean {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function safeRealpath(targetPath: string, platform: NodeJS.Platform): string {
  try {
    return realpathSync(targetPath);
  } catch {
    return resolveForPlatform(platform, targetPath);
  }
}

function normalizePathEntry(entry: string, platform: NodeJS.Platform): string {
  let cleaned = entry.trim();
  if (platform === "win32") {
    cleaned = cleaned.replace(/^"+|"+$/g, "");
  }
  while (cleaned.length > 1 && (cleaned.endsWith("/") || cleaned.endsWith("\\"))) {
    if (platform === "win32" && /^[a-zA-Z]:\\$/.test(cleaned)) {
      break;
    }
    cleaned = cleaned.slice(0, -1);
  }
  return platform === "win32" ? cleaned.toLowerCase() : cleaned;
}

function containsUnsafeControlChars(value: string): boolean {
  return value.includes("\0") || value.includes("\r") || value.includes("\n");
}

function containsUnsafeWinCmdChars(value: string): boolean {
  return /["%!&|<>^]/.test(value);
}

function isCodeVistaManagedTarget(linkTarget: string): boolean {
  const lower = linkTarget.toLowerCase();
  return (
    lower.includes("codevista") ||
    lower.includes(".vscode/extensions") ||
    lower.includes(".vscode\\extensions") ||
    lower.includes("codevista.app")
  );
}

function findBundledPty(extensionPath: string, platform: NodeJS.Platform): string | undefined {
  const exeName = platform === "win32" ? "codevista-pty.exe" : "codevista-pty";
  const candidate = joinForPlatform(platform, extensionPath, "bin", exeName);
  if (!isFile(candidate)) {
    return undefined;
  }
  return ensureExecutable(candidate, platform) ? candidate : undefined;
}

export function getCodeVistaPaths(options?: {
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}): CodeVistaEnvironmentPaths {
  const platform = options?.platform ?? process.platform;
  const env = options?.env ?? process.env;
  const home = options?.homeDir ?? homedir();

  let configDir: string;
  let dataDir: string;
  let stateDir: string;
  let shimDir: string;
  let shimName: string;

  if (platform === "win32") {
    const appData = env.APPDATA?.trim() || joinForPlatform(platform, home, "AppData", "Roaming");
    const localAppData = env.LOCALAPPDATA?.trim() || joinForPlatform(platform, home, "AppData", "Local");
    configDir = joinForPlatform(platform, appData, "codevista");
    dataDir = joinForPlatform(platform, localAppData, "codevista");
    stateDir = joinForPlatform(platform, dataDir, "state");
    shimDir = joinForPlatform(platform, localAppData, "CodeVista", "bin");
    shimName = "codevista.cmd";
  } else {
    const configHome = env.XDG_CONFIG_HOME?.trim() || joinForPlatform(platform, home, ".config");
    const dataHome = env.XDG_DATA_HOME?.trim() || joinForPlatform(platform, home, ".local", "share");
    const stateHome = env.XDG_STATE_HOME?.trim() || joinForPlatform(platform, home, ".local", "state");
    configDir = joinForPlatform(platform, configHome, "codevista");
    dataDir = joinForPlatform(platform, dataHome, "codevista");
    stateDir = joinForPlatform(platform, stateHome, "codevista");
    shimDir = joinForPlatform(platform, home, ".local", "bin");
    shimName = "codevista";
  }

  const planDir = joinForPlatform(platform, home, ".codevista", "plan");
  const shimPath = joinForPlatform(platform, shimDir, shimName);
  const configFile = joinForPlatform(platform, configDir, "codevista.json");
  const configJsoncFile = joinForPlatform(platform, configDir, "codevista.jsonc");
  const activeConfigFile = isFile(configJsoncFile) ? configJsoncFile : configFile;

  return {
    configDir,
    configFile,
    configJsoncFile,
    activeConfigFile,
    dataDir,
    stateDir,
    planDir,
    shimDir,
    shimPath,
  };
}

export function ensureExecutable(filePath: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!filePath || !isFile(filePath)) {
    return false;
  }
  if (platform === "win32") {
    return true;
  }
  try {
    let mode = statSync(filePath).mode;
    if ((mode & 0o111) !== 0o111) {
      try {
        chmodSync(filePath, 0o755);
        mode = statSync(filePath).mode;
      } catch {
        // Ignore chmod errors on read-only mounts and inspect existing mode bits.
      }
    }
    return (mode & 0o100) !== 0;
  } catch {
    return false;
  }
}

export function buildDefaultGlobalConfig(locale?: "auto" | "en" | "vi"): string {
  // Root `docs/codevista.schema.json` enforces `additionalProperties: false` and has no root `locale` field;
  // workflow localization lives at `workflows.outputLocale` ("auto" | "en" | "vi"), and zero providers are enabled.
  const outputLocale: "auto" | "en" | "vi" = locale === "en" || locale === "vi" ? locale : "auto";
  const config = {
    workflows: {
      profile: "full",
      approvalMode: "semi-auto",
      secretScan: true,
      simplifyIgnore: true,
      sddCache: true,
      outputLocale,
    },
  };
  return `${JSON.stringify(config, null, 2)}\n`;
}

export function ensureDefaultDirectoriesAndConfig(
  paths: CodeVistaEnvironmentPaths,
  options?: { readonly locale?: "auto" | "en" | "vi" },
): DefaultDirectoriesResult {
  const dirs = [paths.configDir, paths.dataDir, paths.stateDir, paths.planDir];
  const createdDirs: string[] = [];

  for (const dir of dirs) {
    try {
      const existed = existsSync(dir);
      mkdirSync(dir, { recursive: true });
      if (!existed) {
        createdDirs.push(dir);
      }
    } catch (error) {
      return {
        createdDirs,
        createdConfig: false,
        configPath: paths.activeConfigFile,
        error: `Failed to create directory "${dir}": ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  if (existsSync(paths.configJsoncFile)) {
    return {
      createdDirs,
      createdConfig: false,
      configPath: paths.configJsoncFile,
    };
  }

  if (existsSync(paths.configFile)) {
    return {
      createdDirs,
      createdConfig: false,
      configPath: paths.configFile,
    };
  }

  try {
    writeFileSync(paths.configFile, buildDefaultGlobalConfig(options?.locale), {
      encoding: "utf8",
      flag: "wx",
    });
    return {
      createdDirs,
      createdConfig: true,
      configPath: paths.configFile,
    };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
    if (code === "EEXIST") {
      return {
        createdDirs,
        createdConfig: false,
        configPath: existsSync(paths.configJsoncFile) ? paths.configJsoncFile : paths.configFile,
      };
    }
    return {
      createdDirs,
      createdConfig: false,
      configPath: paths.configFile,
      error: `Failed to write default config "${paths.configFile}": ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function installCliShim(
  binaryPath: string,
  paths: CodeVistaEnvironmentPaths,
  options?: { readonly platform?: NodeJS.Platform; readonly force?: boolean; readonly extensionPath?: string },
): ShimInstallResult {
  const platform = options?.platform ?? process.platform;
  const force = Boolean(options?.force);

  if (
    !binaryPath ||
    !binaryPath.trim() ||
    containsUnsafeControlChars(binaryPath) ||
    !isAbsoluteForPlatform(platform, binaryPath)
  ) {
    return {
      status: "rejected-unsafe-path",
      shimPath: paths.shimPath,
      targetPath: binaryPath,
      message: "Refusing to install CLI shim for empty, relative, or control-character path.",
    };
  }

  if (platform === "win32" && containsUnsafeWinCmdChars(binaryPath)) {
    return {
      status: "rejected-unsafe-path",
      shimPath: paths.shimPath,
      targetPath: binaryPath,
      message: "Refusing to install Windows CLI shim containing unsafe cmd.exe metacharacters.",
    };
  }

  if (!paths.shimPath || !paths.shimPath.trim() || containsUnsafeControlChars(paths.shimPath)) {
    return {
      status: "rejected-unsafe-path",
      shimPath: paths.shimPath,
      targetPath: binaryPath,
      message: "Invalid CLI shim destination path.",
    };
  }

  const resolvedBinary = safeRealpath(binaryPath, platform);
  const resolvedShim = resolveForPlatform(platform, paths.shimPath);

  if (resolveForPlatform(platform, binaryPath) === resolvedShim || resolvedBinary === resolvedShim) {
    return {
      status: "up-to-date",
      shimPath: paths.shimPath,
      targetPath: resolvedBinary,
    };
  }

  try {
    mkdirSync(paths.shimDir, { recursive: true });
  } catch (error) {
    return {
      status: "error",
      shimPath: paths.shimPath,
      targetPath: resolvedBinary,
      message: `Failed to create shim directory "${paths.shimDir}": ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (platform === "win32") {
    const scriptContent = `@echo off\r\n${MANAGED_WIN_SHIM_MARKER}\r\n"${resolvedBinary}" %*\r\n`;
    try {
      if (existsSync(paths.shimPath)) {
        const existingStat = lstatSync(paths.shimPath);
        if (existingStat.isDirectory()) {
          return {
            status: "error",
            shimPath: paths.shimPath,
            targetPath: resolvedBinary,
            message: `Shim path "${paths.shimPath}" is a directory.`,
          };
        }
        const existingContent = readFileSync(paths.shimPath, "utf8");
        if (existingContent === scriptContent) {
          return {
            status: "up-to-date",
            shimPath: paths.shimPath,
            targetPath: resolvedBinary,
          };
        }
        if (!existingContent.includes(MANAGED_WIN_SHIM_MARKER) && !force) {
          return {
            status: "skipped-existing-custom",
            shimPath: paths.shimPath,
            targetPath: resolvedBinary,
            message: "Existing custom Windows shim preserved.",
          };
        }
        writeFileSync(paths.shimPath, scriptContent, "utf8");
        return {
          status: "updated",
          shimPath: paths.shimPath,
          targetPath: resolvedBinary,
        };
      }

      writeFileSync(paths.shimPath, scriptContent, "utf8");
      return {
        status: "installed",
        shimPath: paths.shimPath,
        targetPath: resolvedBinary,
      };
    } catch (error) {
      return {
        status: "error",
        shimPath: paths.shimPath,
        targetPath: resolvedBinary,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const symlinkTarget = resolveForPlatform(platform, binaryPath);
  try {
    let existingStat: ReturnType<typeof lstatSync> | undefined;
    try {
      existingStat = lstatSync(paths.shimPath);
    } catch {
      existingStat = undefined;
    }

    if (existingStat) {
      if (existingStat.isSymbolicLink()) {
        const rawLink = readlinkSync(paths.shimPath);
        const pathApi = getPathApi(platform, paths.shimPath);
        const absLink = pathApi.isAbsolute(rawLink) ? rawLink : pathApi.resolve(pathApi.dirname(paths.shimPath), rawLink);
        const resolvedExisting = safeRealpath(absLink, platform);

        if (absLink === symlinkTarget || resolvedExisting === resolvedBinary) {
          return {
            status: "up-to-date",
            shimPath: paths.shimPath,
            targetPath: resolvedBinary,
          };
        }

        const isDangling = !existsSync(absLink);
        const belongsToExtension =
          options?.extensionPath !== undefined &&
          absLink.toLowerCase().startsWith(resolveForPlatform(platform, options.extensionPath).toLowerCase());
        if (isDangling || isCodeVistaManagedTarget(absLink) || belongsToExtension || force) {
          replaceSymlinkAtomic(symlinkTarget, paths.shimPath);
          return {
            status: "updated",
            shimPath: paths.shimPath,
            targetPath: resolvedBinary,
          };
        }

        return {
          status: "skipped-existing-custom",
          shimPath: paths.shimPath,
          targetPath: resolvedBinary,
          message: "Existing custom symlink preserved.",
        };
      }

      if (existingStat.isDirectory()) {
        return {
          status: "error",
          shimPath: paths.shimPath,
          targetPath: resolvedBinary,
          message: `Shim path "${paths.shimPath}" is a directory.`,
        };
      }

      if (!force) {
        return {
          status: "skipped-existing-custom",
          shimPath: paths.shimPath,
          targetPath: resolvedBinary,
          message: "Existing standalone binary preserved.",
        };
      }

      replaceSymlinkAtomic(symlinkTarget, paths.shimPath);
      return {
        status: "updated",
        shimPath: paths.shimPath,
        targetPath: resolvedBinary,
      };
    }

    symlinkSync(symlinkTarget, paths.shimPath);
    return {
      status: "installed",
      shimPath: paths.shimPath,
      targetPath: resolvedBinary,
    };
  } catch (error) {
    return {
      status: "error",
      shimPath: paths.shimPath,
      targetPath: resolvedBinary,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

function replaceSymlinkAtomic(target: string, destPath: string): void {
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    symlinkSync(target, tmpPath);
    renameSync(tmpPath, destPath);
  } catch {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore temp cleanup failure.
    }
    unlinkSync(destPath);
    symlinkSync(target, destPath);
  }
}

export function isDirOnPath(
  dir: string,
  pathEnv: string | undefined = process.env.PATH,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!dir || !pathEnv) {
    return false;
  }
  const delimiter = platform === "win32" ? ";" : ":";
  const target = normalizePathEntry(dir, platform);
  if (!target) {
    return false;
  }
  return pathEnv
    .split(delimiter)
    .map((segment) => normalizePathEntry(segment, platform))
    .some((segment) => segment === target);
}

export function detectShellProfilePath(options?: {
  readonly homeDir?: string;
  readonly shell?: string;
  readonly platform?: NodeJS.Platform;
}): ShellProfileInfo {
  const platform = options?.platform ?? process.platform;
  if (platform === "win32") {
    return {
      shellKind: "windows",
      snippet: "User PATH",
    };
  }

  const home = options?.homeDir ?? homedir();
  const shellRaw = (options?.shell ?? process.env.SHELL ?? "").toLowerCase();

  if (shellRaw.includes("fish")) {
    return {
      shellKind: "fish",
      profilePath: joinForPlatform(platform, home, ".config", "fish", "config.fish"),
      snippet: 'fish_add_path -m "$HOME/.local/bin"',
    };
  }

  if (shellRaw.includes("zsh")) {
    return {
      shellKind: "zsh",
      profilePath: joinForPlatform(platform, home, ".zshrc"),
      snippet: 'export PATH="$HOME/.local/bin:$PATH"',
    };
  }

  if (shellRaw.includes("bash")) {
    const bashrc = joinForPlatform(platform, home, ".bashrc");
    const bashProfile = joinForPlatform(platform, home, ".bash_profile");
    const chosen = platform === "darwin" && !existsSync(bashrc) ? bashProfile : bashrc;
    return {
      shellKind: "bash",
      profilePath: chosen,
      snippet: 'export PATH="$HOME/.local/bin:$PATH"',
    };
  }

  if (platform === "darwin") {
    return {
      shellKind: "zsh",
      profilePath: joinForPlatform(platform, home, ".zshrc"),
      snippet: 'export PATH="$HOME/.local/bin:$PATH"',
    };
  }

  return {
    shellKind: "bash",
    profilePath: joinForPlatform(platform, home, ".bashrc"),
    snippet: 'export PATH="$HOME/.local/bin:$PATH"',
  };
}

export function appendShimDirToShellProfile(
  shimDir: string,
  options?: {
    readonly homeDir?: string;
    readonly shell?: string;
    readonly platform?: NodeJS.Platform;
    readonly profilePath?: string;
  },
): AppendProfileResult {
  const platform = options?.platform ?? process.platform;
  if (!shimDir || !shimDir.trim() || containsUnsafeControlChars(shimDir)) {
    return {
      status: "error",
      message: "Invalid shim directory path.",
    };
  }

  if (platform === "win32") {
    if (containsUnsafeWinCmdChars(shimDir)) {
      return {
        status: "error",
        message: "Refusing to update Windows User PATH with unsafe characters.",
      };
    }
    try {
      const psScript = [
        "$d = $env:CODEVISTA_SHIM_DIR;",
        "$cur = [Environment]::GetEnvironmentVariable('Path', 'User');",
        "$parts = if ($cur) { $cur -split ';' } else { @() };",
        "$norm = $d.Trim().TrimEnd('\\').ToLowerInvariant();",
        "$exists = $parts | Where-Object { $_.Trim().Trim('\"').TrimEnd('\\').ToLowerInvariant() -eq $norm };",
        "if ($exists) { Write-Output 'ALREADY'; } else {",
        "  $next = if ([string]::IsNullOrWhiteSpace($cur)) { $d } else { \"$cur;$d\" };",
        "  [Environment]::SetEnvironmentVariable('Path', $next, 'User');",
        "  Write-Output 'ADDED';",
        "}",
      ].join(" ");
      const output = execFileSync("powershell.exe", ["-NoProfile", "-Command", psScript], {
        env: { ...process.env, CODEVISTA_SHIM_DIR: shimDir },
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      return {
        status: output.includes("ALREADY") ? "already-configured" : "added",
      };
    } catch (error) {
      return {
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const home = options?.homeDir ?? homedir();
  const detected = detectShellProfilePath({ homeDir: home, shell: options?.shell, platform });
  const profilePath = options?.profilePath ?? detected.profilePath;
  if (!profilePath) {
    return {
      status: "error",
      message: "Unable to resolve shell profile path.",
    };
  }

  try {
    const existing = existsSync(profilePath) ? readFileSync(profilePath, "utf8") : "";
    const defaultLocalBin = joinForPlatform(platform, home, ".local", "bin");
    const usesDefaultLocalBin = normalizePathEntry(shimDir, platform) === normalizePathEntry(defaultLocalBin, platform);

    if (
      existing.includes(SHELL_PROFILE_MARKER) ||
      existing.includes(shimDir) ||
      (usesDefaultLocalBin && (existing.includes("$HOME/.local/bin") || existing.includes("~/.local/bin")))
    ) {
      return {
        status: "already-configured",
        profilePath,
      };
    }

    const line = (() => {
      if (usesDefaultLocalBin) {
        return detected.snippet;
      }
      if (/['"$`\\]/.test(shimDir)) {
        const singleQuoted = `'${shimDir.replace(/'/g, "'\\''")}'`;
        return detected.shellKind === "fish" ? `fish_add_path -m ${singleQuoted}` : `export PATH=${singleQuoted}":$PATH"`;
      }
      return detected.shellKind === "fish" ? `fish_add_path -m "${shimDir}"` : `export PATH="${shimDir}:$PATH"`;
    })();

    const pathApi = getPathApi(platform, profilePath);
    mkdirSync(pathApi.dirname(profilePath), { recursive: true });
    const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
    appendFileSync(profilePath, `${prefix}\n${SHELL_PROFILE_MARKER}\n${line}\n`, "utf8");
    return {
      status: "added",
      profilePath,
    };
  } catch (error) {
    return {
      status: "error",
      profilePath,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export function bootstrapEnvironment(options: BootstrapEnvironmentOptions): BootstrapReport {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();
  const errors: string[] = [];

  const paths = getCodeVistaPaths({ platform, env, homeDir: home });
  const dirConfigResult = ensureDefaultDirectoriesAndConfig(paths, { locale: options.locale });
  if (dirConfigResult.error) {
    errors.push(dirConfigResult.error);
  }

  let binaryPath = options.binaryPath?.trim() ? options.binaryPath : undefined;
  if (binaryPath) {
    if (!isFile(binaryPath)) {
      binaryPath = undefined;
    } else if (platform !== "win32") {
      ensureExecutable(binaryPath, platform);
    }
  }

  const bundledPtyPath = findBundledPty(options.extensionPath, platform);

  let shimStatus: ShimInstallStatus | undefined;
  if (options.autoInstallShim && binaryPath) {
    const shimResult = installCliShim(binaryPath, paths, {
      platform,
      extensionPath: options.extensionPath,
    });
    shimStatus = shimResult.status;
    if ((shimResult.status === "error" || shimResult.status === "rejected-unsafe-path") && shimResult.message) {
      errors.push(shimResult.message);
    }
  }

  const pathApi = getPathApi(platform, binaryPath ?? paths.shimDir);
  const terminalPathDir =
    shimStatus === "installed" || shimStatus === "updated" || shimStatus === "up-to-date"
      ? paths.shimDir
      : binaryPath
        ? pathApi.dirname(binaryPath)
        : undefined;

  const shimOnProcessPath = isDirOnPath(paths.shimDir, env.PATH, platform);

  return {
    paths,
    binaryPath,
    bundledPtyPath,
    terminalPathDir,
    createdDirs: dirConfigResult.createdDirs,
    createdConfig: dirConfigResult.createdConfig,
    shimStatus,
    shimOnProcessPath,
    errors,
  };
}
