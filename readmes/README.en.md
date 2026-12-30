# ReadFrog-lite

[English](./README.en.md) · [简体中文](../README.md)

A lightweight, **local-first / BYOK (Bring Your Own Key)** fork of [mengxi-ream/read-frog](https://github.com/mengxi-ream/read-frog) for bilingual reading, video subtitles, and customizable AI text-to-speech across **Chrome / Edge / Firefox / Safari** and **Tampermonkey Userscript**.

- No account login, hosted AI, subscriptions, quotas, analytics, or promotional links
- Defaults to free **Google Translate**, with optional BYOK LLMs (OpenAI-compatible, Gemini, Claude, DeepSeek, etc.)
- Chrome MV3 bundle reduced from **26.82 MB** to **16.14 MB** (**-39.8%**)
- Ships with **Simplified Chinese (`zh-CN`)** and **English (`en`)** locales, keeping **Google Drive config sync**

---

## Features

- **Full-Page Bilingual / Translation-Only Mode**: customizable styles, site rules, and Shadow DOM isolation.
- **Selection Toolbar & Custom AI Actions**: instant selection translation, read-aloud, and customizable BYOK AI actions (prompt, output schema, and card layout editing).
- **Native Video Bilingual Subtitles**: supports YouTube, Bilibili, Netflix, X (Twitter), Udemy, edX, Prime Video, and Coursera native captions with bilingual rendering, BYOK AI segmentation/summary, and SRT export.
- **Side Panel Chat & Translate**: ask questions about the current page or selection and run quick translations.
- **Multi-Provider TTS**:
  - Built-in free **Microsoft Edge TTS**
  - **Google Gemini**, **xAI Grok**, and **OpenAI-compatible** custom endpoints
  - Custom **Base URL** (trailing slashes stripped automatically), API key reuse from configured LLM providers, live Grok voice fetching (`GET /v1/tts/voices`)
  - Chunk-by-chunk look-ahead preloading and preview button with **raw HTTP status & error body** display
- **Google Drive Config Sync**: preserved via the `identity` permission (gracefully disabled on Safari where `browser.identity` is unavailable).

---

## Build & Installation

Requirements: Node.js 26+ and `pnpm` (`pnpm@12.30.1`).

```bash
pnpm install
```

### Chrome / Edge / Firefox

```bash
pnpm build          # Chrome MV3  -> .output/chrome-mv3
pnpm build:edge     # Edge MV3    -> .output/edge-mv3
pnpm build:firefox  # Firefox MV3 -> .output/firefox-mv3
```

Load `.output/chrome-mv3` (or `.output/edge-mv3`) as an unpacked extension in Developer Mode.

### Safari (macOS)

```bash
pnpm build:safari    # -> .output/safari-mv3
pnpm package:safari  # wraps into Xcode project at .output/safari-xcode/Read Frog/Read Frog.xcodeproj
```

Unsigned local build verification:

```bash
xcodebuild -project ".output/safari-xcode/Read Frog/Read Frog.xcodeproj" \
  -scheme "Read Frog" -configuration Debug \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="-" DEVELOPMENT_TEAM="" build
```

Override the bundle identifier if needed via `SAFARI_BUNDLE_ID=com.example.ReadFrog pnpm package:safari`. In Safari, enable **Settings > Advanced > Show features for web developers** and **Developer > Allow unsigned extensions** to load locally.

### Tampermonkey Userscript

```bash
pnpm build:userscript  # -> .output/userscript/read-frog.user.js (~30 kB / 10 kB gzip)
```

Uses `GM_getValue` / `GM_setValue` and `GM_xmlhttpRequest`, independent from the WXT extension build. Menu commands provide **Toggle page translation (`Alt+T`)** and **Settings** (Shadow DOM modal) for Google Translate / OpenAI-compatible translation and browser / Gemini / Grok / OpenAI-compatible TTS.

---

## Custom TTS Protocols

Set **Base URL** to the version prefix only (no endpoint path or trailing slash):

| Protocol              | Default Base URL                                   | Endpoint Path                     | Notes                                                                                            |
| :-------------------- | :------------------------------------------------- | :-------------------------------- | :----------------------------------------------------------------------------------------------- |
| **Google Gemini**     | `https://generativelanguage.googleapis.com/v1beta` | `/models/{model}:generateContent` | Wraps returned PCM/L16 audio as WAV                                                              |
| **xAI Grok**          | `https://api.x.ai/v1`                              | `/tts` & `/tts/voices`            | Model input hidden, supports live voice list fetch, normalizes `language` (`zh` / `en` / `auto`) |
| **OpenAI-compatible** | `https://api.openai.com/v1`                        | `/audio/speech`                   | Works with OpenAI, proxies, and local servers (`localhost` / `127.0.0.1` allow empty API key)    |

---

## Removed vs Upstream

- Account auth, hosted Built-in AI, oRPC, Pro/Ultra billing/quotas, and Read Frog hosted voice
- Notebase, FSRS flashcards, MCP, Anki / Maimemo integrations
- Read Frog cloud config sync (Google Drive sync kept), PostHog analytics, and experiments
- PDF / EPUB reader handoff, official AI subtitle transcription, manga translation, difficult-words highlighting
- Request stats (`batchRequestRecord`), mock data, and `readfrog.app` promotional links
- Unused dependencies (`@orpc/*`, `@read-frog/api-contract`, `better-auth`, `posthog-js`, `@faker-js/faker`) and 8 extra UI locales (kept `zh-CN` & `en`)

---

## Verification

```bash
pnpm postinstall
pnpm type-check
pnpm test
```

---

## Credits & License

- Forked from [mengxi-ream/read-frog](https://github.com/mengxi-ream/read-frog).
- Licensed under [GPL-3.0](../LICENSE).
