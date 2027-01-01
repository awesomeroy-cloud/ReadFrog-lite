import path from "node:path"
import { defineConfig } from "vite"
import monkey from "vite-plugin-monkey"

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  build: {
    outDir: ".output/userscript",
    emptyOutDir: true,
    minify: true,
  },
  plugins: [
    monkey({
      entry: "src/userscript/main.ts",
      scriptFile: "read-frog.user.js",
      userscript: {
        name: "Read Frog Lite (陪读蛙精简版)",
        namespace: "read-frog-lite",
        version: "1.72.0",
        description:
          "高速合批双语翻译（L1/L2 缓存 + 多模型）、悬浮球、流式划词 AI、页内侧边栏对话、YouTube/Bilibili 双语字幕与多协议 TTS",
        match: ["*://*/*"],
        "run-at": "document-start",
        grant: [
          "GM_getValue",
          "GM_setValue",
          "GM_xmlhttpRequest",
          "GM_registerMenuCommand",
          "GM_addValueChangeListener",
          "unsafeWindow",
        ],
        connect: ["*"],
      },
    }),
  ],
})
