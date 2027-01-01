import type { Plugin } from "vite"
import { readFileSync } from "node:fs"
import path from "node:path"
import { defineConfig } from "vite"
import monkey from "vite-plugin-monkey"

const srcDir = path.resolve(import.meta.dirname, "src")
const pkgVersion = (
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, "package.json"), "utf8")) as {
    version: string
  }
).version
const shim = (file: string) => path.resolve(srcDir, "userscript/shims", file)

const SHIM_MAP: Record<string, string> = {
  [path.resolve(srcDir, "utils/config/storage.ts")]: shim("config-storage.ts"),
  [path.resolve(srcDir, "utils/message.ts")]: shim("message.ts"),
  [path.resolve(srcDir, "utils/glossary/active-matcher.ts")]: shim("glossary.ts"),
  [path.resolve(srcDir, "components/ui/base-ui/toast.tsx")]: shim("toast.ts"),
  [path.resolve(srcDir, "utils/i18n/index.ts")]: shim("i18n.ts"),
  [path.resolve(srcDir, "utils/content/language.ts")]: shim("language.ts"),
  [path.resolve(srcDir, "utils/host/translate/ui/spinner.ts")]: shim("spinner.ts"),
  [path.resolve(srcDir, "utils/react-shadow-host/create-shadow-host.tsx")]:
    shim("react-shadow-host.ts"),
  [path.resolve(srcDir, "utils/host/translate/ui/decorate-translation.ts")]:
    shim("decorate-translation.ts"),
  [path.resolve(srcDir, "utils/host/translate/webpage-context.ts")]: shim("webpage-context.ts"),
  [path.resolve(srcDir, "utils/host/translate/webpage-summary.ts")]: shim("webpage-summary.ts"),
  [path.resolve(srcDir, "utils/site-rules/active.ts")]: shim("site-rules-active.ts"),
  [path.resolve(srcDir, "utils/constants/providers.ts")]: shim("constants-providers.ts"),
}

function userscriptShimPlugin(): Plugin {
  return {
    name: "userscript-shims",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (source === "#imports") return shim("wxt-imports.ts")
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (!resolved) return null
      const cleanId = resolved.id.split("?")[0]!
      const replacement = SHIM_MAP[cleanId]
      return replacement ?? resolved
    },
  }
}

export default defineConfig({
  resolve: {
    alias: [{ find: "@", replacement: srcDir }],
  },
  define: {
    __USERSCRIPT_VERSION__: JSON.stringify(pkgVersion),
  },
  build: {
    outDir: ".output/userscript",
    emptyOutDir: true,
    minify: true,
    assetsInlineLimit: 32_768,
  },
  plugins: [
    userscriptShimPlugin(),
    monkey({
      entry: "src/userscript/main.ts",
      scriptFile: "read-frog.user.js",
      userscript: {
        name: "Read Frog Lite (陪读蛙精简版)",
        namespace: "read-frog-lite",
        version: pkgVersion,
        description:
          "复用陪读蛙核心排版引擎 + 高速合批与 L1/L2 持久缓存，支持 5 种翻译协议、8 种预设样式、悬浮球与多协议 TTS",
        match: ["*://*/*"],
        grant: [
          "GM_getValue",
          "GM_setValue",
          "GM_xmlhttpRequest",
          "GM_registerMenuCommand",
          "GM_addValueChangeListener",
        ],
        connect: ["*"],
      },
    }),
  ],
})
