# ReadFrog-lite

[简体中文](./README.md) · [English](./readmes/README.en.md)

基于 [mengxi-ream/read-frog](https://github.com/mengxi-ream/read-frog) 精简改造的轻量级、**纯本地 / 自带 Key（BYOK）**双语阅读与语音朗读工具，支持 **Chrome / Edge / Firefox / Safari** 浏览器扩展及 **Tampermonkey 油猴脚本**。

- 无账号登录、无云端托管 AI、无会员订阅与配额拦截、无统计追踪与推广入口
- 默认使用免费 **Google Translate**，可按需接入自己的 OpenAI 兼容 / Gemini / Claude / DeepSeek 等模型
- Chrome 构建产物体积由 **26.82 MB** 精简至 **16.14 MB**（**-39.8%**）
- 界面保留 **简体中文 / English** 双语，默认中文，并保留 **Google Drive 配置同步**

---

## 核心功能

- **整页沉浸式双语翻译**：支持「双语对照」与「仅译文」模式，支持自定义翻译样式、站点黑白名单与 Shadow DOM 样式隔离。
- **划词工具栏与自定义 AI 指令**：划词即时翻译、朗读、查词；保留自定义 AI Action 的 Prompt / 输出结构 / 卡片布局编辑与执行（纯 BYOK）。
- **视频原生双语字幕**：支持 YouTube、Bilibili、Netflix、X (Twitter)、Udemy、edX、Prime Video、Coursera 的原生字幕抓取、双语渲染、AI 分句/摘要（BYOK）与 SRT 导出。
- **侧边栏 AI 对话与翻译**：支持围绕当前网页或选区进行 AI 问答与快速翻译。
- **多 Provider 语音朗读（TTS）**：
  - 内置免费 **Microsoft Edge TTS**
  - 新增 **Google Gemini**、**xAI Grok**、**OpenAI 兼容**自定义语音协议
  - 支持自定义 **Base URL**（自动去除末尾斜杠）、复用已配置的 API Provider 密钥；点击「**获取音色列表**」以**弹窗**形式展示音色名称、语言标签、逐项试听与选择（Grok 支持调用 `GET /v1/tts/voices` 在线拉取）
  - 保留长文本分句预加载；设置页提供试听按钮与**原始 HTTP 状态码 / 错误信息**透传，便于排查反代或中转问题
- **Google Drive 配置同步**：保留基于 `identity` 权限的 Google Drive 手动配置与术语表同步（在不支持 `identity` API 的 Safari 下自动优雅禁用）。

---

## 从 Releases 直接安装（推荐）

前往 [Releases 页面](https://github.com/awesomeroy-cloud/ReadFrog-lite/releases/latest) 下载对应产物：

| 平台 / 形态            | 下载文件                                                                                                            | 说明                                             |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------- |
| **Chrome**             | `readfrog-lite-chrome-mv3.zip`                                                                                      | Chrome MV3 扩展包                                |
| **Edge**               | `readfrog-lite-edge-mv3.zip`                                                                                        | Edge MV3 扩展包                                  |
| **Firefox**            | `readfrog-lite-firefox-mv3.zip`                                                                                     | Firefox MV3 扩展包（未签名临时载入）             |
| **Safari（macOS）**    | `readfrog-lite-safari-macos-app.zip`                                                                                | Apple Silicon (`arm64`) 宿主 App（ad-hoc 签名）  |
| **Safari（临时扩展）** | `readfrog-lite-safari-mv3.zip`                                                                                      | 通用未打包扩展目录                               |
| **油猴脚本**           | [`read-frog.user.js`](https://github.com/awesomeroy-cloud/ReadFrog-lite/releases/latest/download/read-frog.user.js) | 点击即可由 Tampermonkey / Violentmonkey 一键安装 |
| **校验文件**           | `SHA256SUMS.txt`                                                                                                    | 所有产物的 SHA-256 校验和                        |

### 1. Chrome

1. 下载并解压 `readfrog-lite-chrome-mv3.zip` 到一个固定目录（后续勿删除该目录）。
2. 地址栏打开 `chrome://extensions`，右上角开启「**开发者模式**」。
3. 点击「**加载已解压的扩展程序**」，选择解压后的目录（包含 `manifest.json` 的那一层）。

### 2. Edge

1. 下载并解压 `readfrog-lite-edge-mv3.zip` 到固定目录。
2. 地址栏打开 `edge://extensions`，左下角开启「**开发人员模式**」。
3. 点击「**加载解压缩的扩展**」，选择解压后的目录。

### 3. Firefox

1. 下载 `readfrog-lite-firefox-mv3.zip`。
2. 地址栏打开 `about:debugging#/runtime/this-firefox`。
3. 点击「**临时载入附加组件…**」，直接选择该 `.zip` 文件（或解压后的 `manifest.json`）。

> 说明：由于未经过 Mozilla 签名审核，标准版 Firefox 中临时载入的扩展在**重启浏览器后会移除**。如需长期保留，可使用 Firefox Developer Edition / Nightly（在 `about:config` 中将 `xpinstall.signatures.required` 设为 `false` 后安装），或自行提交签名。

### 4. Safari（macOS）

**方式 A：使用打包好的 App（Apple Silicon `arm64`）**

1. 下载并解压 `readfrog-lite-safari-macos-app.zip`，将 `Read Frog.app` 拖入 `/Applications`。
2. 首次打开前如遇 Gatekeeper 隔离提示，可在终端执行：
   ```bash
   xattr -dr com.apple.quarantine "/Applications/Read Frog.app"
   ```
3. 打开一次 `/Applications/Read Frog.app` 以完成系统注册。
4. 在 Safari 中打开 **设置 > 高级**，勾选「**显示网页开发者功能**」。
5. 在菜单栏 **开发者** 中勾选「**允许未签名的扩展**」。
6. 打开 **Safari > 设置 > 扩展**，勾选启用 **Read Frog**。

**方式 B：直接加载未打包扩展目录（临时加载，兼容 Intel Mac）**

1. 下载并解压 `readfrog-lite-safari-mv3.zip`。
2. 在 Safari 开启 **设置 > 高级 > 显示网页开发者功能**。
3. 打开 **Safari > 设置 > 开发者 > 添加临时扩展…**，选择解压后的目录。

> 说明：ad-hoc 未签名扩展在 Safari 重启后可能需要重新勾选「允许未签名的扩展」。Intel Mac 或需要用自己的 Apple 开发者证书永久签名的用户，请按下方源码方式执行 `pnpm install:safari`。

### 5. 油猴脚本（Tampermonkey / Violentmonkey）

- **一键安装**：先安装 Tampermonkey 或 Violentmonkey，然后直接点击直链 [`read-frog.user.js`](https://github.com/awesomeroy-cloud/ReadFrog-lite/releases/latest/download/read-frog.user.js) 即可弹出安装页。
- **手动导入**：下载 `read-frog.user.js` 后，在脚本管理器「实用工具 / 添加新脚本」中导入或粘贴内容保存。
- **使用方式**：安装后脚本菜单与右侧悬浮球（与插件一致的边缘收起样式 + 真蛙图标）提供「翻译 / 恢复当前页面 (`Alt+T`)」、「切换双语/仅译文」与「打开陪读蛙设置」（3 标签 Shadow DOM 弹窗，自适应浅/深色）。
- **核心架构（约 658 kB / 217 kB gzip，零 React 依赖）**：
  - **100% 复用插件版核心排版引擎**：直接接入 `PageTranslationManager`、官方 `built-in` 站点规则、`inline-atoms` 行内公式/代码保护、以及官方 8 套译文样式（`default` / `textColor` / `blockquote` / `weakened` / `dashedLine` / `border` / `background` / `blur`），视觉与排版细节和插件版完全一致
  - **高速合批与持久缓存**：20ms 微批合并请求（Google 分隔符合批 / DeepL 原生批量 / LLM JSON 批量，标记异常自动单条回退）+ 请求去重 + L1 内存 LRU（2,000 条）与 L2 IndexedDB 持久缓存（14 天 TTL / 10,000 条上限）+ Unicode 极速语种预筛
  - **5 种翻译协议 & 多协议 TTS**：支持 Google 免费翻译 / DeepL / OpenAI 兼容 / Gemini / Claude；TTS 支持浏览器内置语音及 Gemini / Grok / OpenAI 兼容接口（含音色列表弹窗搜索、语言标签、逐行 `forcedVoice` 试听与选择）
  - **站点规则与配置管理**：支持自动翻译/黑名单域名、配置 JSON 导入导出与跨标签同步（`GM_addValueChangeListener`）

---

## 从源码自行构建

环境要求：Node.js 26+、`pnpm`（项目内置 `packageManager: pnpm@12.30.1`）。

```bash
pnpm install
```

### Chrome / Edge / Firefox 扩展

```bash
pnpm build          # Chrome MV3 -> .output/chrome-mv3
pnpm build:edge     # Edge MV3   -> .output/edge-mv3
pnpm build:firefox  # Firefox MV3 -> .output/firefox-mv3
pnpm dev            # Chrome 开发调试
```

### Safari 扩展（macOS）

```bash
pnpm build:safari    # 仅生成 .output/safari-mv3
pnpm package:safari  # 构建并生成 Xcode 工程：.output/safari-xcode/Read Frog/Read Frog.xcodeproj
pnpm install:safari  # 一键构建、打包、编译、覆盖安装到 /Applications 并重新注册 Safari 扩展
```

如需自定义 Bundle ID 或使用个人 Apple 开发者团队签名，可通过环境变量覆盖：

```bash
SAFARI_BUNDLE_ID=com.example.ReadFrog SAFARI_DEVELOPMENT_TEAM=YOUR_TEAM_ID pnpm install:safari
```

### 油猴脚本

```bash
pnpm build:userscript  # 输出 .output/userscript/read-frog.user.js（约 658 kB / 217 kB gzip）
```

---

## 自定义 TTS 配置说明

所有自定义 TTS 的 **Base URL** 只需填到版本前缀，不要包含接口路径或末尾斜杠：

| 协议              | 默认 Base URL                                      | 拼接路径                          | 说明                                                                                                                    |
| :---------------- | :------------------------------------------------- | :-------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `/models/{model}:generateContent` | 自动将返回的 PCM/L16 音频封装为 WAV 播放                                                                                |
| **xAI Grok**      | `https://api.x.ai/v1`                              | `/tts` & `/tts/voices`            | Model 可选（留空默认 `grok-voice-latest`），支持在线获取音色列表，自动规范化 `language` 参数（如 `zh` / `en` / `auto`） |
| **OpenAI 兼容**   | `https://api.openai.com/v1`                        | `/audio/speech`                   | 适用于官方 OpenAI、中转站及本地服务（`localhost` / `127.0.0.1` 可留空 API Key）                                         |

---

## 相对上游的主要精简项

- 移除账号登录、云端托管 AI（Built-in AI）、oRPC、Pro/Ultra 订阅与配额校验、Read Frog 官方语音
- 移除生词本（Notebase）、闪卡复习（FSRS）、MCP、Anki / Maimemo 联动
- 移除 Read Frog 云配置同步（保留 Google Drive 同步）、PostHog 分析与实验开关
- 移除 PDF / EPUB 阅读器联动、官方无字幕 AI 转写、漫画翻译、生词难点标注
- 移除请求统计表（`batchRequestRecord`）、Mock 数据及 `readfrog.app` 推广入口/外链
- 移除 `file:///*` 静态资源暴露权限；精简多余语言包，仅保留 `zh-CN` 与 `en`
- 移除未使用的依赖：`@orpc/*`、`@read-frog/api-contract`、`better-auth`、`posthog-js`、`@faker-js/faker`

---

## 开发与校验

```bash
pnpm postinstall   # 运行 wxt prepare 生成类型
pnpm type-check    # oxlint --type-aware --type-check
pnpm test          # Vitest 单元测试
```

---

## 致谢与许可证

- 本项目 Fork 自 [mengxi-ream/read-frog](https://github.com/mengxi-ream/read-frog)。
- 本项目仅作个人精简维护，**不接受外部 Pull Request**。
- 遵循 [GPL-3.0](./LICENSE) 开源协议。
