import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import process from "node:process"

const rootDir = path.resolve(import.meta.dirname, "..")
const extensionDir = path.join(rootDir, ".output/safari-mv3")
const projectLocation = path.join(rootDir, ".output/safari-xcode")
const appName = process.env.SAFARI_APP_NAME || "Read Frog"
const bundleIdentifier = process.env.SAFARI_BUNDLE_ID || "app.readfrog.Read-Frog"
const universal = process.argv.includes("--universal") || process.env.SAFARI_PLATFORM === "all"

if (!existsSync(extensionDir)) {
  console.error(`Missing Safari build output at ${extensionDir}. Run "pnpm build:safari" first.`)
  process.exit(1)
}

const args = [
  "safari-web-extension-packager",
  extensionDir,
  "--project-location",
  projectLocation,
  "--app-name",
  appName,
  "--bundle-identifier",
  bundleIdentifier,
  ...(universal ? [] : ["--macos-only"]),
  "--copy-resources",
  "--no-open",
  "--no-prompt",
  "--force",
]

console.log(`Running: xcrun ${args.join(" ")}`)
const result = spawnSync("xcrun", args, { stdio: "inherit" })
if (result.status !== 0) {
  process.exit(result.status ?? 1)
}

const xcodeProj = path.join(projectLocation, appName, `${appName}.xcodeproj`)
console.log(`
Safari Xcode project generated at:
  ${xcodeProj}

Next steps (macOS):
  1. Open in Xcode: open "${xcodeProj}"
  2. Configure Signing & Capabilities (or build unsigned via xcodebuild CODE_SIGNING_ALLOWED=NO).
  3. Run the app once, then enable the extension in Safari > Settings > Extensions.
  4. For unsigned local testing: Safari > Settings > Advanced > Show features for web developers,
     then Developer > Allow unsigned extensions.
`)
