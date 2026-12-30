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
        description: "网页双语翻译、划词翻译与自定义 AI TTS 朗读（Gemini / Grok / OpenAI 兼容）",
        match: ["*://*/*"],
        grant: ["GM_getValue", "GM_setValue", "GM_xmlhttpRequest", "GM_registerMenuCommand"],
        connect: ["*"],
      },
    }),
  ],
})
