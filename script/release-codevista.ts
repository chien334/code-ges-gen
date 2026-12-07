#!/usr/bin/env bun

import { $ } from "bun"
import { createHash } from "node:crypto"
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const DEFAULT_TARGETS = ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64", "win32-x64"] as const
const DEFAULT_OUTDIR = "dist/release"
const CHECKSUM_FILENAME = "SHA256SUMS.txt"

const rootDir = path.resolve(import.meta.dirname, "..")

type ReleaseOptions = {
  targets: string[]
  cli: boolean
  vsix: boolean
  vsixBundled: boolean
  desktop: boolean
  skipWebUi: boolean
  skipRipgrep: boolean
  installNative: boolean
  managedGatewayUrl?: string
  managedBrokerUrl?: string
  requireAuth: boolean
  lockProviders: boolean
  outdir: string
  checksumsOnly: boolean
  help: boolean
}

const USAGE = `CodeVista Offline Release Builder

Usage:
  bun script/release-codevista.ts [options]

Options:
  --targets=<list>              Comma-separated targets (default: darwin-arm64,darwin-x64,linux-x64,linux-arm64,win32-x64)
  --cli                         Build standalone codevista CLI binaries via packages/cli/script/build.ts
  --vsix                        Package lightweight universal sdks/vscode offline .vsix extension
  --vsix-bundled                Package platform-specific self-contained .vsix embedding bin/codevista[.exe] for each --targets entry
  --desktop                     Build and pack packages/desktop offline installers for the current host OS
  --skip-web-ui                 Pass --skip-web-ui through to the CLI build
  --skip-ripgrep                Pass --skip-ripgrep through to the CLI build
  --install-native              Allow packages/cli/script/build.ts to install cross-platform native packages
  --managed-gateway-url=<url>   Embed compile-time managed CodeVista Gateway URL (http:// or https://; local-only when omitted)
  --managed-broker-url=<url>    Optional separate compile-time Auth Broker URL (http:// or https://)
  --require-auth                Set compile-time gateway requireAuth=true (requires --managed-gateway-url)
  --lock-providers              Set compile-time gateway lockProviders=true (requires --managed-gateway-url)
  --outdir=<dir>                Output directory for staged release artifacts (default: dist/release)
  --checksums-only              Only regenerate SHA256SUMS.txt for files already in --outdir
  --help, -h                    Show this help message

Notes:
  - Strictly offline: no npm publish, vsce publish, or GitHub release upload is performed.
  - Passes --skip-install to packages/cli/script/build.ts by default so private @codevista/* packages are never fetched from npm.
  - Managed gateway flags are optional and omitted by default so builds remain 100% local-only unless explicitly configured.
  - --vsix-bundled embeds packages/cli/dist/cli-<target>/bin/codevista[.exe] (building it first if missing) and cleans sdks/vscode/bin afterward.
  - SHA256SUMS.txt is written in standard "<sha256>  <filename>" format (sha256sum -c / shasum -a 256 -c compatible).
`

function validateHttpUrl(raw: string, flagName: string): string {
  const trimmed = raw.trim()
  const parsed = trimmed ? URL.parse(trimmed) : null
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new Error(`Invalid ${flagName} "${raw}": expected an http:// or https:// URL`)
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Invalid ${flagName} "${raw}": URL must not embed credentials`)
  }
  return trimmed
}

function parseOptionalUrlFlag(argv: string[], flagName: string): string | undefined {
  if (argv.includes(flagName)) {
    throw new Error(`${flagName} requires a value (${flagName}=<url>)`)
  }
  const arg = argv.find((item) => item.startsWith(`${flagName}=`))
  if (!arg) return undefined
  return validateHttpUrl(arg.slice(flagName.length + 1), flagName)
}

function parseOptions(argv: string[]): ReleaseOptions {
  const help = argv.includes("--help") || argv.includes("-h")
  const targetsArg = argv.find((arg) => arg.startsWith("--targets="))
  const outdirArg = argv.find((arg) => arg.startsWith("--outdir="))
  const targets = targetsArg
    ? targetsArg
        .slice("--targets=".length)
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : [...DEFAULT_TARGETS]

  const managedGatewayUrl = help ? undefined : parseOptionalUrlFlag(argv, "--managed-gateway-url")
  const managedBrokerUrl = help ? undefined : parseOptionalUrlFlag(argv, "--managed-broker-url")
  const requireAuth = argv.includes("--require-auth")
  const lockProviders = argv.includes("--lock-providers")

  if (!help && (managedBrokerUrl || requireAuth || lockProviders) && !managedGatewayUrl && !process.env.CODEVISTA_MANAGED_GATEWAY_URL?.trim()) {
    throw new Error("--managed-broker-url, --require-auth, and --lock-providers require --managed-gateway-url=<url>")
  }

  return {
    targets,
    cli: argv.includes("--cli"),
    vsix: argv.includes("--vsix"),
    vsixBundled: argv.includes("--vsix-bundled"),
    desktop: argv.includes("--desktop"),
    skipWebUi: argv.includes("--skip-web-ui"),
    skipRipgrep: argv.includes("--skip-ripgrep"),
    installNative: argv.includes("--install-native"),
    managedGatewayUrl,
    managedBrokerUrl,
    requireAuth,
    lockProviders,
    outdir: outdirArg ? outdirArg.slice("--outdir=".length) : DEFAULT_OUTDIR,
    checksumsOnly: argv.includes("--checksums-only"),
    help,
  }
}

const VSCE_TARGETS: Readonly<Record<string, string>> = {
  "darwin-arm64": "darwin-arm64",
  "darwin-x64": "darwin-x64",
  "linux-x64": "linux-x64",
  "linux-arm64": "linux-arm64",
  "win32-x64": "win32-x64",
  "windows-x64": "win32-x64",
  "win32-arm64": "win32-arm64",
  "windows-arm64": "win32-arm64",
}

function toCliBuildTarget(target: string): string {
  const normalized = target.replace(/^win32-/, "windows-")
  if (normalized.endsWith("-x64") && !normalized.includes("musl")) return `${normalized}-baseline`
  return normalized
}

async function resolveReleaseVersion(): Promise<string> {
  const envVersion = process.env.CODEVISTA_VERSION?.trim()
  if (envVersion) return envVersion
  const pkg = (await Bun.file(path.join(rootDir, "packages/cli/package.json")).json()) as { version?: string }
  return pkg.version ?? "0.0.0"
}

function resolveReleaseChannel(): string {
  const raw = process.env.CODEVISTA_CHANNEL?.trim()
  if (raw) return raw
  return "prod"
}

function resolveDesktopMacArch(): "arm64" | "x64" {
  const requested = process.env.CODEVISTA_TARGET?.trim()
  if (requested === "darwin-x64" || requested === "darwin-x64-baseline") return "x64"
  if (requested === "darwin-arm64") return "arm64"
  return process.arch === "x64" ? "x64" : "arm64"
}

async function stageMatchingFiles(sourceDir: string, outdir: string, predicate: (name: string) => boolean) {
  const entries = await readdir(sourceDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const fullPath = path.join(sourceDir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name.endsWith(".app") || entry.name.endsWith("-unpacked") || entry.name === "mac" || entry.name === "mac-arm64") {
        continue
      }
      await stageMatchingFiles(fullPath, outdir, predicate)
      continue
    }
    if (!entry.isFile() || !predicate(entry.name)) continue
    await copyFile(fullPath, path.join(outdir, entry.name))
  }
}

async function archiveCliPackage(
  pkgDir: string,
  target: string,
  version: string,
  outdir: string,
): Promise<string> {
  const isWindows = target.startsWith("win32-") || target.startsWith("windows-")
  const isDarwin = target.startsWith("darwin-")
  const stageRoot = await mkdtemp(path.join(tmpdir(), "codevista-cli-stage-"))
  const binDir = path.join(stageRoot, "bin")
  await mkdir(binDir, { recursive: true })

  try {
    const binName = isWindows ? "codevista.exe" : "codevista"
    const stagedBin = path.join(binDir, binName)
    await copyFile(path.join(pkgDir, "bin", binName), stagedBin)
    if (!isWindows) await chmod(stagedBin, 0o755)
    if (isDarwin && process.platform === "darwin") {
      await $`codesign --force --sign - ${stagedBin}`.quiet()
    }

    const archiveEntries = ["bin"]
    for (const meta of ["package.json"]) {
      const src = path.join(pkgDir, meta)
      if (await Bun.file(src).exists()) {
        await copyFile(src, path.join(stageRoot, meta))
        archiveEntries.push(meta)
      }
    }
    for (const doc of ["LICENSE", "NOTICE"]) {
      const src = path.join(rootDir, doc)
      if (await Bun.file(src).exists()) {
        await copyFile(src, path.join(stageRoot, doc))
        archiveEntries.push(doc)
      }
    }

    if (isWindows) {
      const archiveName = `codevista-cli-${version}-${target}.zip`
      const archivePath = path.join(outdir, archiveName)
      await rm(archivePath, { force: true })
      if (process.platform === "win32") {
        await $`powershell -NoProfile -Command Compress-Archive -Path ${path.join(stageRoot, "*")} -DestinationPath ${archivePath} -Force`
        return archiveName
      }
      await $`zip -qr ${archivePath} ${archiveEntries}`.cwd(stageRoot)
      return archiveName
    }

    const archiveName = `codevista-cli-${version}-${target}.tar.gz`
    const archivePath = path.join(outdir, archiveName)
    await rm(archivePath, { force: true })
    await $`tar -czf ${archivePath} -C ${stageRoot} ${archiveEntries}`
    return archiveName
  } finally {
    await rm(stageRoot, { recursive: true, force: true })
  }
}

function buildCliEnv(
  options: ReleaseOptions,
  cliTarget: string,
  channel: string,
  version: string,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    CODEVISTA_TARGET: cliTarget,
    CODEVISTA_CHANNEL: channel,
    CODEVISTA_VERSION: version,
  }
  if (options.managedGatewayUrl !== undefined) {
    env.CODEVISTA_MANAGED_GATEWAY_URL = options.managedGatewayUrl
    env.CODEVISTA_MANAGED_GATEWAY_REQUIRE_AUTH = options.requireAuth ? "true" : "false"
    env.CODEVISTA_MANAGED_GATEWAY_LOCK_PROVIDERS = options.lockProviders ? "true" : "false"
  }
  if (options.managedBrokerUrl !== undefined) {
    env.CODEVISTA_MANAGED_GATEWAY_BROKER_URL = options.managedBrokerUrl
  }
  if (options.requireAuth) {
    env.CODEVISTA_MANAGED_GATEWAY_REQUIRE_AUTH = "true"
  }
  if (options.lockProviders) {
    env.CODEVISTA_MANAGED_GATEWAY_LOCK_PROVIDERS = "true"
  }
  return env
}

async function buildCliTargets(options: ReleaseOptions, outdir: string) {
  const cliDir = path.join(rootDir, "packages/cli")
  const version = await resolveReleaseVersion()
  const channel = resolveReleaseChannel()
  const extraFlags = [
    ...(options.installNative ? [] : ["--skip-install"]),
    ...(options.skipWebUi ? ["--skip-web-ui"] : []),
    ...(options.skipRipgrep ? ["--skip-ripgrep"] : []),
  ]

  for (const target of options.targets) {
    const cliTarget = toCliBuildTarget(target)
    console.log(`[cli] Building target ${target} (CODEVISTA_TARGET=${cliTarget}, channel=${channel}, version=${version})...`)
    await $`bun run script/build.ts ${extraFlags}`
      .cwd(cliDir)
      .env(buildCliEnv(options, cliTarget, channel, version))

    const pkgDir = path.join(cliDir, "dist", `cli-${cliTarget}`)
    const archiveName = await archiveCliPackage(pkgDir, target, version, outdir)
    console.log(`[cli] Staged ${archiveName}`)
  }
}

async function runVscePackage(vscodeDir: string, vsixPath: string, vsceTarget?: string) {
  const targetFlags = vsceTarget ? ["--target", vsceTarget] : []
  const vsceBin = Bun.which("vsce")
  if (vsceBin) {
    await $`${vsceBin} package --no-dependencies ${targetFlags} -o ${vsixPath}`.cwd(vscodeDir)
    return
  }

  await $`bun x @vscode/vsce package --no-dependencies ${targetFlags} -o ${vsixPath}`.cwd(vscodeDir)
}

async function buildVsix(outdir: string) {
  const vscodeDir = path.join(rootDir, "sdks/vscode")
  console.log("[vsix] Building universal VS Code extension...")
  await rm(path.join(vscodeDir, "bin"), { recursive: true, force: true })
  await $`bun run package`.cwd(vscodeDir)

  const pkg = (await Bun.file(path.join(vscodeDir, "package.json")).json()) as { version?: string }
  const version = process.env.CODEVISTA_VERSION?.trim() || pkg.version || "0.0.0"
  const vsixName = `codevista-${version}.vsix`
  const vsixPath = path.join(outdir, vsixName)

  await runVscePackage(vscodeDir, vsixPath)
  console.log(`[vsix] Staged ${vsixName}`)
}

async function buildBundledVsixTargets(options: ReleaseOptions, outdir: string) {
  const vscodeDir = path.join(rootDir, "sdks/vscode")
  const cliDir = path.join(rootDir, "packages/cli")
  const stageBinDir = path.join(vscodeDir, "bin")
  const pkg = (await Bun.file(path.join(vscodeDir, "package.json")).json()) as { version?: string }
  const version = process.env.CODEVISTA_VERSION?.trim() || pkg.version || "0.0.0"
  const channel = resolveReleaseChannel()

  for (const target of options.targets) {
    const vsceTarget = VSCE_TARGETS[target]
    if (!vsceTarget) {
      throw new Error(`Unsupported VSIX target "${target}". Supported: ${Object.keys(VSCE_TARGETS).join(", ")}`)
    }

    const cliTarget = toCliBuildTarget(target)
    const isWindows = target.startsWith("win32-") || target.startsWith("windows-")
    const isDarwin = target.startsWith("darwin-")
    const binName = isWindows ? "codevista.exe" : "codevista"
    const builtBinPath = path.join(cliDir, "dist", `cli-${cliTarget}`, "bin", binName)

    if (!(await Bun.file(builtBinPath).exists())) {
      const extraFlags = [
        ...(options.installNative ? [] : ["--skip-install"]),
        ...(options.skipWebUi ? ["--skip-web-ui"] : []),
        ...(options.skipRipgrep ? ["--skip-ripgrep"] : []),
      ]
      console.log(`[vsix-bundled] Building CLI binary for ${target} (${cliTarget}) first...`)
      await $`bun run script/build.ts ${extraFlags}`
        .cwd(cliDir)
        .env(buildCliEnv(options, cliTarget, channel, version))
    }

    await rm(stageBinDir, { recursive: true, force: true })
    await mkdir(stageBinDir, { recursive: true })

    try {
      const stagedBin = path.join(stageBinDir, binName)
      await copyFile(builtBinPath, stagedBin)
      if (!isWindows) await chmod(stagedBin, 0o755)
      if (isDarwin && process.platform === "darwin") {
        await $`codesign --force --sign - ${stagedBin}`.quiet()
      }

      const vsixName = `codevista-${version}-${vsceTarget}.vsix`
      const vsixPath = path.join(outdir, vsixName)
      await rm(vsixPath, { force: true })
      console.log(`[vsix-bundled] Packaging self-contained ${vsixName}...`)
      await runVscePackage(vscodeDir, vsixPath, vsceTarget)
      console.log(`[vsix-bundled] Staged ${vsixName}`)
    } finally {
      await rm(stageBinDir, { recursive: true, force: true })
    }
  }
}

async function buildDesktop(outdir: string) {
  const desktopDir = path.join(rootDir, "packages/desktop")
  const version = await resolveReleaseVersion()
  const channel = resolveReleaseChannel()
  const env = {
    ...process.env,
    CODEVISTA_CHANNEL: channel,
    CODEVISTA_VERSION: version,
    CSC_IDENTITY_AUTO_DISCOVERY: "false",
  }

  console.log(`[desktop] Building desktop app for ${process.platform}-${process.arch} (channel=${channel}, version=${version})...`)
  await $`bun run build`.cwd(desktopDir).env(env)

  if (process.platform === "darwin") {
    const arch = resolveDesktopMacArch()
    await rm(path.join(desktopDir, "dist"), { recursive: true, force: true })
    await $`bun x electron-builder --mac dmg zip --${arch} --publish never --config electron-builder.config.ts -c.mac.identity=null`
      .cwd(desktopDir)
      .env(env)
  }
  if (process.platform === "win32") {
    await rm(path.join(desktopDir, "dist"), { recursive: true, force: true })
    await $`bun x electron-builder --win nsis --publish never --config electron-builder.config.ts`
      .cwd(desktopDir)
      .env(env)
  }
  if (process.platform === "linux") {
    await $`bun run pack`.cwd(desktopDir).env(env)
  }

  const installerPattern = /\.(deb|rpm|AppImage|exe|dmg|zip)$/i
  await stageMatchingFiles(path.join(desktopDir, "dist"), outdir, (name) => installerPattern.test(name))
  await stageMatchingFiles(path.join(desktopDir, "release"), outdir, (name) => installerPattern.test(name))
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256")
  const bytes = await Bun.file(filePath).bytes()
  hash.update(bytes)
  return hash.digest("hex")
}

async function writeChecksums(outdir: string) {
  const entries = await readdir(outdir)
  const files: string[] = []
  for (const name of entries) {
    if (/^SHA256SUMS.*\.txt$/i.test(name)) continue
    const info = await stat(path.join(outdir, name))
    if (!info.isFile()) continue
    files.push(name)
  }

  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  const lines: string[] = []
  for (const name of files) {
    const digest = await sha256File(path.join(outdir, name))
    lines.push(`${digest}  ${name}`)
  }

  const checksumPath = path.join(outdir, CHECKSUM_FILENAME)
  const content = lines.length > 0 ? `${lines.join("\n")}\n` : ""
  await Bun.write(checksumPath, content)
  console.log(`[checksums] Wrote ${lines.length} entries to ${path.relative(rootDir, checksumPath)}`)
}

async function main() {
  const options = parseOptions(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(USAGE)
    return
  }

  const hasAction = options.checksumsOnly || options.cli || options.vsix || options.vsixBundled || options.desktop
  if (!hasAction) {
    process.stderr.write(
      "Error: specify at least one of --cli, --vsix, --vsix-bundled, --desktop, or --checksums-only.\n\n",
    )
    process.stderr.write(USAGE)
    process.exit(1)
  }

  const outdir = path.resolve(rootDir, options.outdir)
  await mkdir(outdir, { recursive: true })

  if (!options.checksumsOnly) {
    if (options.cli) await buildCliTargets(options, outdir)
    if (options.vsix) await buildVsix(outdir)
    if (options.vsixBundled) await buildBundledVsixTargets(options, outdir)
    if (options.desktop) await buildDesktop(outdir)
  }

  await writeChecksums(outdir)
}

await main()
