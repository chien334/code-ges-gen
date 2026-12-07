const esbuild = require("esbuild")
const fs = require("node:fs")
const path = require("node:path")

const production = process.argv.includes("--production")
const watch = process.argv.includes("--watch")

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
  name: "esbuild-problem-matcher",

  setup(build) {
    build.onStart(() => {
      console.log("[watch] build started")
    })
    build.onEnd((result) => {
      result.errors.forEach(({ text, location }) => {
        console.error(`✘ [ERROR] ${text}`)
        if (location) {
          console.error(`    ${location.file}:${location.line}:${location.column}:`)
        }
      })
      console.log("[watch] build finished")
    })
  },
}

/**
 * @type {import('esbuild').Plugin}
 */
const copyOfflineAssetsPlugin = {
  name: "copy-offline-assets",
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) {
        return
      }
      const srcCss = path.resolve(__dirname, "src/webview/styles.css")
      const distCss = path.resolve(__dirname, "dist/webview.css")
      if (fs.existsSync(srcCss)) {
        fs.mkdirSync(path.dirname(distCss), { recursive: true })
        fs.copyFileSync(srcCss, distCss)
      }
      const srcSchema = path.resolve(__dirname, "../../docs/codevista.schema.json")
      const destSchema = path.resolve(__dirname, "resources/codevista.schema.json")
      if (fs.existsSync(srcSchema)) {
        fs.mkdirSync(path.dirname(destSchema), { recursive: true })
        fs.copyFileSync(srcSchema, destSchema)
      }
    })
  },
}

async function main() {
  const extensionCtx = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/extension.js",
    external: ["vscode"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  })

  const webviewCtx = await esbuild.context({
    entryPoints: ["src/webview/main.ts"],
    bundle: true,
    format: "iife",
    target: ["es2022"],
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "browser",
    outfile: "dist/webview.js",
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin, copyOfflineAssetsPlugin],
  })

  if (watch) {
    await Promise.all([extensionCtx.watch(), webviewCtx.watch()])
    return
  }

  await Promise.all([extensionCtx.rebuild(), webviewCtx.rebuild()])
  await Promise.all([extensionCtx.dispose(), webviewCtx.dispose()])
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
