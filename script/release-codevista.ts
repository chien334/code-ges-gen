#!/usr/bin/env bun

import { $ } from "bun"
import { createHash } from "node:crypto"
import { copyFile, mkdir, readdir, stat } from "node:fs/promises"
import path from "node:path"

const DEFAULT_TARGETS = ["linux-x64", "linux-arm64", "win32-x64"] as const
const DEFAULT_OUTDIR = "dist/release"
const CHECKSUM_FILENAME = "SHA256SUMS.txt"

const rootDir = path.resolve(import.meta.dirname, "..")

type ReleaseOptions = {
  targets: string[]
  cli: boolean
  vsix: boolean
  desktop: boolean
  skipWebUi: boolean
  skipRipgrep: boolean
  outdir: string
  checksumsOnly: boolean
  help: boolean
}

const USAGE = `CodeVista Offline Release Builder

Usage:
  bun script/release-codevista.ts [options]

Options:
  --targets=<list>   Comma-separated targets (default: linux-x64,linux-arm64,win32-x64)
  --cli              Build standalone codevista CLI binaries via packages/cli/script/build.ts
  --vsix             Package sdks/vscode offline .vsix extension
  --desktop          Build and pack packages/desktop offline installers for the current host OS
  --skip-web-ui      Pass --skip-web-ui through to the CLI build
  --skip-ripgrep     Pass --skip-ripgrep through to the CLI build
  --outdir=<dir>     Output directory for staged release artifacts (default: dist/release)
  --checksums-only   Only regenerate SHA256SUMS.txt for files already in --outdir
  --help, -h         Show this help message

Notes:
  - Strictly offline: no npm publish, vsce publish, or GitHub release upload is performed.
  - SHA256SUMS.txt is written in standard "<sha256>  <filename>" format (sha256sum -c compatible).
`

function parseOptions(argv: string[]): ReleaseOptions {
  const targetsArg = argv.find((arg) => arg.startsWith("--targets="))
  const outdirArg = argv.find((arg) => arg.startsWith("--outdir="))
  const targets = targetsArg
    ? targetsArg
        .slice("--targets=".length)
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : [...DEFAULT_TARGETS]

  return {
    targets,
    cli: argv.includes("--cli"),
    vsix: argv.includes("--vsix"),
    desktop: argv.includes("--desktop"),
    skipWebUi: argv.includes("--skip-web-ui"),
    skipRipgrep: argv.includes("--skip-ripgrep"),
    outdir: outdirArg ? outdirArg.slice("--outdir=".length) : DEFAULT_OUTDIR,
    checksumsOnly: argv.includes("--checksums-only"),
    help: argv.includes("--help") || argv.includes("-h"),
  }
}

async function stageMatchingFiles(sourceDir: string, outdir: string, predicate: (name: string) => boolean) {
  const entries = await readdir(sourceDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const fullPath = path.join(sourceDir, entry.name)
    if (entry.isDirectory()) {
      await stageMatchingFiles(fullPath, outdir, predicate)
      continue
    }
    if (!entry.isFile() || !predicate(entry.name)) continue
    await copyFile(fullPath, path.join(outdir, entry.name))
  }
}

async function buildCliTargets(options: ReleaseOptions, outdir: string) {
  const cliDir = path.join(rootDir, "packages/cli")
  const extraFlags = [
    ...(options.skipWebUi ? ["--skip-web-ui"] : []),
    ...(options.skipRipgrep ? ["--skip-ripgrep"] : []),
  ]

  for (const target of options.targets) {
    console.log(`[cli] Building target ${target}...`)
    await $`bun run script/build.ts ${extraFlags}`
      .cwd(cliDir)
      .env({ ...process.env, CODEVISTA_TARGET: target })

    const cliDist = path.join(cliDir, "dist")
    const entries = await readdir(cliDist, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.isFile() && /\.(tar\.gz|zip|exe)$/i.test(entry.name)) {
        await copyFile(path.join(cliDist, entry.name), path.join(outdir, entry.name))
        continue
      }
      if (!entry.isDirectory()) continue
      const binDir = path.join(cliDist, entry.name, "bin")
      const binEntries = await readdir(binDir, { withFileTypes: true }).catch(() => [])
      for (const binEntry of binEntries) {
        if (!binEntry.isFile()) continue
        const ext = path.extname(binEntry.name)
        const stagedName = `codevista-${target}${ext}`
        await copyFile(path.join(binDir, binEntry.name), path.join(outdir, stagedName))
      }
    }
  }
}

async function buildVsix(outdir: string) {
  const vscodeDir = path.join(rootDir, "sdks/vscode")
  console.log("[vsix] Building VS Code extension...")
  await $`bun run package`.cwd(vscodeDir)

  const pkg = (await Bun.file(path.join(vscodeDir, "package.json")).json()) as { version?: string }
  const version = pkg.version ?? "0.0.0"
  const vsixName = `codevista-${version}.vsix`
  const vsixPath = path.join(outdir, vsixName)

  const vsceBin = Bun.which("vsce")
  if (vsceBin) {
    await $`${vsceBin} package --no-dependencies -o ${vsixPath}`.cwd(vscodeDir)
    return
  }

  await $`bun x @vscode/vsce package --no-dependencies -o ${vsixPath}`.cwd(vscodeDir)
}

async function buildDesktop(outdir: string) {
  const desktopDir = path.join(rootDir, "packages/desktop")
  console.log(`[desktop] Building desktop app for ${process.platform}-${process.arch}...`)
  await $`bun run build`.cwd(desktopDir)
  await $`bun run pack`.cwd(desktopDir).env({ ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" })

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
    if (name === CHECKSUM_FILENAME) continue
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

  const hasAction = options.checksumsOnly || options.cli || options.vsix || options.desktop
  if (!hasAction) {
    process.stderr.write("Error: specify at least one of --cli, --vsix, --desktop, or --checksums-only.\n\n")
    process.stderr.write(USAGE)
    process.exit(1)
  }

  const outdir = path.resolve(rootDir, options.outdir)
  await mkdir(outdir, { recursive: true })

  if (!options.checksumsOnly) {
    if (options.cli) await buildCliTargets(options, outdir)
    if (options.vsix) await buildVsix(outdir)
    if (options.desktop) await buildDesktop(outdir)
  }

  await writeChecksums(outdir)
}

await main()
