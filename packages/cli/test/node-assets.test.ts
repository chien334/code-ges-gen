import { expect, test } from "bun:test"
import { fileURLToPath } from "node:url"
import { resolveCodevistaPty } from "../script/codevista-pty"
import { collectNodeAssets } from "../script/node-assets"
import { nodeTarget, photonWasmAsset } from "../src/node/target"

test("collects each SEA asset key once", async () => {
  const target = nodeTarget(process.platform, process.arch)
  const assets = await collectNodeAssets(target)
  const keys = assets.map((asset) => asset.key)
  const pty = await resolveCodevistaPty({
    platform: target.platform,
    arch: target.arch,
    ...(target.platform === "linux" ? { libc: "glibc" as const } : {}),
  })

  expect(new Set(keys).size).toBe(keys.length)
  expect(keys.filter((key) => key === target.codevistaPtyAsset)).toHaveLength(pty ? 1 : 0)
  expect(assets.filter((asset) => asset.key === photonWasmAsset)).toEqual([
    {
      key: photonWasmAsset,
      source: fileURLToPath(import.meta.resolve(photonWasmAsset)),
    },
  ])
})
