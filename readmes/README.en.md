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
  - Custom **Base URL** (trailing slashes stripped automatically), API key reuse from configured LLM providers, and a **Fetch voices modal** with voice name, language badge, per-voice preview, and selection (Grok fetches live via `GET /v1/tts/voices`)
  - Chunk-by-chunk look-ahead preloading and preview button with **raw HTTP status & error body** display
- **Google Drive Config Sync**: preserved via the `identity` permission (gracefully disabled on Safari where `browser.identity` is unavailable).

---

## Install from Releases (Recommended)

Download the build for your browser from the [latest Release](https://github.com/awesomeroy-cloud/ReadFrog-lite/releases/latest):

| Platform               | Asset                                                                                                               | Notes                                                   |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------ |
| **Chrome**             | `readfrog-lite-chrome-mv3.zip`                                                                                      | Chrome MV3 unpacked extension archive                   |
| **Edge**               | `readfrog-lite-edge-mv3.zip`                                                                                        | Edge MV3 unpacked extension archive                     |
| **Firefox**            | `readfrog-lite-firefox-mv3.zip`                                                                                     | Firefox MV3 extension archive (unsigned temporary load) |
| **Safari (macOS)**     | `readfrog-lite-safari-macos-app.zip`                                                                                | Apple Silicon (`arm64`) wrapper app (ad-hoc signed)     |
| **Safari (temporary)** | `readfrog-lite-safari-mv3.zip`                                                                                      | Unpacked Safari MV3 extension directory                 |
| **Userscript**         | [`read-frog.user.js`](https://github.com/awesomeroy-cloud/ReadFrog-lite/releases/latest/download/read-frog.user.js) | One-click install in Tampermonkey / Violentmonkey       |
| **Checksums**          | `SHA256SUMS.txt`                                                                                                    | SHA-256 checksums for all assets                        |

### 1. Chrome

1. Download and unzip `readfrog-lite-chrome-mv3.zip` into a permanent folder (do not delete it after loading).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).

### 2. Edge

1. Download and unzip `readfrog-lite-edge-mv3.zip` into a permanent folder.
2. Open `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.

### 3. Firefox

1. Download `readfrog-lite-firefox-mv3.zip`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select the `.zip` file (or `manifest.json` after extracting).

> Because the package is unsigned, standard Firefox removes temporary add-ons when the browser closes. For persistent installation, use Firefox Developer Edition / Nightly (with `xpinstall.signatures.required` set to `false` in `about:config`) or sign it yourself.

### 4. Safari (macOS)

**Option A: Pre-built wrapper app (Apple Silicon `arm64`)**

1. Download and unzip `readfrog-lite-safari-macos-app.zip`, then move `Read Frog.app` into `/Applications`.
2. If macOS Gatekeeper blocks the first launch, clear the quarantine attribute:
   ```bash
   xattr -dr com.apple.quarantine "/Applications/Read Frog.app"
   ```
3. Launch `/Applications/Read Frog.app` once to register the extension.
4. In Safari, enable **Settings > Advanced > Show features for web developers**.
5. In the menu bar, enable **Developer > Allow unsigned extensions**.
6. Open **Safari > Settings > Extensions** and enable **Read Frog**.

**Option B: Temporary unpacked extension (works on Intel Macs too)**

1. Download and unzip `readfrog-lite-safari-mv3.zip`.
2. In Safari, enable **Settings > Advanced > Show features for web developers**.
3. Open **Safari > Settings > Developer > Add Temporary Extension…** and pick the extracted folder.

> Ad-hoc signed extensions may require re-enabling **Developer > Allow unsigned extensions** after restarting Safari. On Intel Macs or to sign with your own Apple Developer team, build from source with `pnpm install:safari`.

### 5. Userscript (Tampermonkey / Violentmonkey)

- **One-click install**: With Tampermonkey or Violentmonkey installed, open [`read-frog.user.js`](https://github.com/awesomeroy-cloud/ReadFrog-lite/releases/latest/download/read-frog.user.js) to trigger the install prompt.
- **Manual import**: Download `read-frog.user.js` and import it from your userscript manager's utilities/import menu.
- **Usage**: Menu commands and the authentic edge-docked Read Frog floating button provide **Toggle page translation (`Alt+T`)**, **Bilingual / Translation-only switch**, and **Settings** (light/dark adaptive 3-tab Shadow DOM modal).
- **Architecture (~658 kB / 217 kB gzip, zero React runtime)**:
  - **Reuses the real extension engine**: Bundles Read Frog's production `PageTranslationManager`, built-in site rules, inline-atom protection (KaTeX/MathJax/code/links), and all 8 official translation node style presets for 1:1 visual & layout fidelity
  - **Fast batching & persistent cache**: 20ms micro-batch coalescing (Google marker batch / DeepL native batch / LLM JSON batch with per-item fallback), in-flight dedup, L1 memory LRU + L2 IndexedDB persistent cache (14-day TTL), and fast Unicode script language filtering
  - **5 translation providers & multi-protocol TTS**: Google Translate / DeepL / OpenAI-compatible / Gemini / Claude; browser speech plus Gemini / Grok / OpenAI-compatible TTS with in-modal voice picker (search, language badge, per-row `forcedVoice` preview, select)
  - **Site rules & sync**: Auto-translate / blacklist domain rules, JSON import/export, and cross-tab sync via `GM_addValueChangeListener`

---

## Build from Source

Requirements: Node.js 26+ and `pnpm` (`pnpm@12.30.1`).

```bash
pnpm install
```

### Chrome / Edge / Firefox

```bash
pnpm build          # Chrome MV3  -> .output/chrome-mv3
pnpm build:edge     # Edge MV3    -> .output/edge-mv3
pnpm build:firefox  # Firefox MV3 -> .output/firefox-mv3
pnpm dev            # Chrome development mode
```

### Safari (macOS)

```bash
pnpm build:safari    # -> .output/safari-mv3
pnpm package:safari  # wraps into Xcode project at .output/safari-xcode/Read Frog/Read Frog.xcodeproj
pnpm install:safari  # builds, packages, compiles, installs to /Applications, and re-registers with Safari
```

Override the bundle identifier or sign with your own Apple Developer team via environment variables:

```bash
SAFARI_BUNDLE_ID=com.example.ReadFrog SAFARI_DEVELOPMENT_TEAM=YOUR_TEAM_ID pnpm install:safari
```

### Tampermonkey Userscript

```bash
pnpm build:userscript  # -> .output/userscript/read-frog.user.js (~658 kB / 217 kB gzip)
```

---

## Custom TTS Protocols

Set **Base URL** to the version prefix only (no endpoint path or trailing slash):

| Protocol              | Default Base URL                                   | Endpoint Path                     | Notes                                                                                                                             |
| :-------------------- | :------------------------------------------------- | :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| **Google Gemini**     | `https://generativelanguage.googleapis.com/v1beta` | `/models/{model}:generateContent` | Wraps returned PCM/L16 audio as WAV                                                                                               |
| **xAI Grok**          | `https://api.x.ai/v1`                              | `/tts` & `/tts/voices`            | Model is optional (defaults to `grok-voice-latest`), supports live voice list fetch, normalizes `language` (`zh` / `en` / `auto`) |
| **OpenAI-compatible** | `https://api.openai.com/v1`                        | `/audio/speech`                   | Works with OpenAI, proxies, and local servers (`localhost` / `127.0.0.1` allow empty API key)                                     |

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
- This repository is a personal lightweight fork and **does not accept pull requests**.
- Licensed under [GPL-3.0](../LICENSE).
