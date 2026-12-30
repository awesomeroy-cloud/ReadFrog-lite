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
  - 支持自定义 **Base URL**（自动去除末尾斜杠）、复用已配置的 API Provider 密钥、Grok **动态拉取音色列表**（`GET /v1/tts/voices`）
  - 保留长文本分句预加载；设置页提供试听按钮与**原始 HTTP 状态码 / 错误信息**透传，便于排查反代或中转问题
- **Google Drive 配置同步**：保留基于 `identity` 权限的 Google Drive 手动配置与术语表同步（在不支持 `identity` API 的 Safari 下自动优雅禁用）。

---

## 多端构建与安装

环境要求：Node.js 26+、`pnpm`（项目内置 `packageManager: pnpm@12.30.1`）。

```bash
pnpm install
```

### 1. Chrome / Edge / Firefox 扩展

```bash
pnpm build          # Chrome MV3 -> .output/chrome-mv3
pnpm build:edge     # Edge MV3   -> .output/edge-mv3
pnpm build:firefox  # Firefox MV3 -> .output/firefox-mv3
```

在 Chrome / Edge 中打开扩展管理页，开启「开发者模式」，点击「加载已解压的扩展程序」，选择 `.output/chrome-mv3`（或 `.output/edge-mv3`）。

开发调试：

```bash
pnpm dev
```

### 2. Safari 扩展（macOS）

```bash
pnpm build:safari    # 生成 .output/safari-mv3
pnpm package:safari  # 构建并调用 xcrun safari-web-extension-packager 生成 Xcode 工程
```

生成工程位于 `.output/safari-xcode/Read Frog/Read Frog.xcodeproj`。如需使用其他 Bundle ID，可通过环境变量覆盖：

```bash
SAFARI_BUNDLE_ID=com.example.ReadFrog pnpm package:safari
```

无签名本地编译验证：

```bash
xcodebuild -project ".output/safari-xcode/Read Frog/Read Frog.xcodeproj" \
  -scheme "Read Frog" -configuration Debug \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="-" DEVELOPMENT_TEAM="" build
```

在 Safari 中测试：

1. 打开 **Safari > 设置 > 高级**，勾选「显示网页开发者功能」。
2. 在 **开发者** 菜单中勾选「允许未签名的扩展」。
3. 运行 Xcode 生成的应用并在 **Safari > 设置 > 扩展** 中启用；或使用 **添加临时扩展…** 直接选择 `.output/safari-mv3`。

### 3. 油猴脚本（Tampermonkey）

```bash
pnpm build:userscript  # 输出 .output/userscript/read-frog.user.js（约 30 kB / 10 kB gzip）
```

将 `.output/userscript/read-frog.user.js` 导入 Tampermonkey：

- 使用 `GM_getValue` / `GM_setValue` 存储配置，`GM_xmlhttpRequest` 跨域请求，零侵入独立于浏览器扩展代码。
- 菜单提供「翻译 / 恢复当前页面 (`Alt+T`)」与「打开陪读蛙设置」（Shadow DOM 弹窗）。
- 翻译支持免费 Google Translate 与 OpenAI 兼容 LLM；TTS 支持浏览器内置语音与 Gemini / Grok / OpenAI 兼容接口（含音色拉取与试听）。

---

## 自定义 TTS 配置说明

所有自定义 TTS 的 **Base URL** 只需填到版本前缀，不要包含接口路径或末尾斜杠：

| 协议              | 默认 Base URL                                      | 拼接路径                          | 说明                                                                                             |
| :---------------- | :------------------------------------------------- | :-------------------------------- | :----------------------------------------------------------------------------------------------- |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `/models/{model}:generateContent` | 自动将返回的 PCM/L16 音频封装为 WAV 播放                                                         |
| **xAI Grok**      | `https://api.x.ai/v1`                              | `/tts` & `/tts/voices`            | 界面隐藏 Model 输入，支持在线获取音色列表，自动规范化 `language` 参数（如 `zh` / `en` / `auto`） |
| **OpenAI 兼容**   | `https://api.openai.com/v1`                        | `/audio/speech`                   | 适用于官方 OpenAI、中转站及本地服务（`localhost` / `127.0.0.1` 可留空 API Key）                  |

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
- 遵循 [GPL-3.0](./LICENSE) 开源协议。
