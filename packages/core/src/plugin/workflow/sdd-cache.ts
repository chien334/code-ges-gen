export * as SddCache from "./sdd-cache.js"

import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { Option, Schema } from "effect"

export type SddCacheSourceKind = "local-file" | "node_modules"

export interface SddCacheEntry {
  readonly key: string
  readonly sourcePath: string
  readonly sourceKind: SddCacheSourceKind
  readonly content: string
  readonly title?: string
  readonly cachedAt: number
  readonly ttlMs: number
}

export interface WriteSddCacheInput {
  readonly sourcePath: string
  readonly sourceKind: SddCacheSourceKind
  readonly content: string
  readonly title?: string
  readonly ttlMs?: number
  readonly now?: number
}

export interface ReadSddCacheOptions {
  readonly now?: number
}

export const DEFAULT_SDD_CACHE_TTL_MS = 24 * 60 * 60 * 1_000

const REMOTE_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i
const SHA256_KEY_RE = /^[0-9a-f]{64}$/

const CacheEntrySchema = Schema.Struct({
  key: Schema.String,
  sourcePath: Schema.String,
  sourceKind: Schema.Literals(["local-file", "node_modules"]),
  content: Schema.String,
  title: Schema.optionalKey(Schema.String),
  cachedAt: Schema.Finite,
  ttlMs: Schema.Finite,
})

const decodeCacheEntry = Schema.decodeUnknownOption(Schema.fromJsonString(CacheEntrySchema))

function rejectUnsafeSource(sourcePath: string): void {
  const trimmed = sourcePath.trim()
  if (REMOTE_SCHEME_RE.test(trimmed)) {
    throw new Error(`Offline SDD cache forbids remote URLs: ${sourcePath}`)
  }
  if (trimmed.includes("\0") || trimmed.split(/[/\\]/).includes("..")) {
    throw new Error(`Invalid SDD cache source path (path traversal rejected): ${sourcePath}`)
  }
}

export function computeCacheKey(sourcePath: string): string {
  rejectUnsafeSource(sourcePath)
  const normalized = sourcePath.trim().replaceAll("\\", "/")
  if (!normalized) throw new Error("Cache source path must not be empty")
  return createHash("sha256").update(normalized).digest("hex")
}

function realpathWithNearestAncestor(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  const tail: string[] = []
  let probe = resolved
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe)
    if (parent === probe) return resolved
    tail.unshift(path.basename(probe))
    probe = parent
  }
  const realBase = fs.realpathSync(probe)
  return tail.length > 0 ? path.join(realBase, ...tail) : realBase
}

export function cacheDirectory(rootDir: string): string {
  return path.join(path.resolve(rootDir), ".codevista", "sdd-cache")
}

export function resolveSddCachePath(rootDir: string, entryNameOrKey: string): string {
  const cleaned = entryNameOrKey.trim()
  if (!cleaned || cleaned.includes("\0") || cleaned.includes("/") || cleaned.includes("\\") || cleaned.includes("..")) {
    throw new Error(`Invalid SDD cache entry name (path traversal rejected): ${entryNameOrKey}`)
  }

  const filename = cleaned.endsWith(".json") ? cleaned : `${cleaned}.json`
  const key = filename.slice(0, -".json".length)
  if (!SHA256_KEY_RE.test(key)) {
    throw new Error(`Invalid SDD cache key format: ${entryNameOrKey}`)
  }

  const dir = realpathWithNearestAncestor(cacheDirectory(rootDir))
  const resolved = realpathWithNearestAncestor(path.join(dir, filename))
  const relative = path.relative(dir, resolved)
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`SDD cache path escaped cache root: ${entryNameOrKey}`)
  }
  return resolved
}

export function resolveLocalDocSource(
  rootDir: string,
  docPath: string,
): { readonly sourcePath: string; readonly sourceKind: SddCacheSourceKind } | undefined {
  rejectUnsafeSource(docPath)
  const trimmed = docPath.trim()
  if (!trimmed || trimmed.includes("\0")) return undefined

  const realRoot = realpathWithNearestAncestor(rootDir)
  const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(realRoot, trimmed)
  if (!fs.existsSync(resolved)) return undefined

  const realTarget = realpathWithNearestAncestor(resolved)
  const relative = path.relative(realRoot, realTarget).replaceAll("\\", "/")
  if (relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) return undefined

  const isNodeModules = relative.startsWith("node_modules/") || relative.includes("/node_modules/")
  return {
    sourcePath: relative,
    sourceKind: isNodeModules ? "node_modules" : "local-file",
  }
}

export async function writeSddCacheEntry(rootDir: string, input: WriteSddCacheInput): Promise<SddCacheEntry> {
  rejectUnsafeSource(input.sourcePath)
  const ttlMs = input.ttlMs ?? DEFAULT_SDD_CACHE_TTL_MS
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error(`Invalid SDD cache TTL: ${String(ttlMs)}`)
  }

  const key = computeCacheKey(input.sourcePath)
  const filePath = resolveSddCachePath(rootDir, key)
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })

  const entry: SddCacheEntry = {
    key,
    sourcePath: input.sourcePath.trim().replaceAll("\\", "/"),
    sourceKind: input.sourceKind,
    content: input.content,
    ...(input.title === undefined ? {} : { title: input.title }),
    cachedAt: input.now ?? Date.now(),
    ttlMs,
  }

  const tempPath = path.join(dir, `.tmp-${key}-${randomUUID()}.json`)
  await Bun.write(tempPath, JSON.stringify(entry))
  fs.renameSync(tempPath, filePath)
  return entry
}

export async function readSddCacheEntry(
  rootDir: string,
  sourceOrKey: string,
  options?: ReadSddCacheOptions,
): Promise<SddCacheEntry | undefined> {
  const key = SHA256_KEY_RE.test(sourceOrKey.trim()) ? sourceOrKey.trim() : computeCacheKey(sourceOrKey)
  const filePath = resolveSddCachePath(rootDir, key)
  if (!fs.existsSync(filePath)) return undefined

  const rawText = await Bun.file(filePath).text()
  const decoded = decodeCacheEntry(rawText)
  if (Option.isNone(decoded)) return undefined

  const entry = decoded.value
  const now = options?.now ?? Date.now()
  if (now > entry.cachedAt + entry.ttlMs) return undefined
  return entry
}
