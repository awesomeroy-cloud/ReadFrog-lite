import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import path from "node:path"
import process from "node:process"

if (process.platform !== "darwin") {
  console.error("install-safari.mjs only runs on macOS.")
  process.exit(1)
}

const rootDir = path.resolve(import.meta.dirname, "..")
const appName = process.env.SAFARI_APP_NAME || "Read Frog"
const bundleIdentifier = process.env.SAFARI_BUNDLE_ID || "app.readfrog.Read-Frog"
const installDir = process.env.SAFARI_INSTALL_DIR || "/Applications"
const configuration = process.env.SAFARI_CONFIGURATION || "Debug"
const developmentTeam = process.env.SAFARI_DEVELOPMENT_TEAM || ""
const shouldOpen = process.argv.includes("--open")

const projectLocation = path.join(rootDir, ".output/safari-xcode")
const xcodeProj = path.join(projectLocation, appName, `${appName}.xcodeproj`)
const derivedDataPath = path.join(projectLocation, "DerivedData")
const builtApp = path.join(derivedDataPath, "Build/Products", configuration, `${appName}.app`)
const builtAppex = path.join(builtApp, "Contents/PlugIns", `${appName} Extension.appex`)
const installedApp = path.join(installDir, `${appName}.app`)
const installedAppex = path.join(installedApp, "Contents/PlugIns", `${appName} Extension.appex`)
const extensionId = `${bundleIdentifier}.Extension`
const lsregister =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"

if (!existsSync(xcodeProj)) {
  console.error(`Missing Safari Xcode project at ${xcodeProj}. Run "pnpm package:safari" first.`)
  process.exit(1)
}

function runOrExit(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

function listRegisteredAppexPaths(id) {
  const result = spawnSync("pluginkit", ["-m", "-A", "-D", "-v", "-i", id], { encoding: "utf8" })
  if (result.status !== 0 || !result.stdout) return []
  const paths = []
  for (const line of result.stdout.split("\n")) {
    const columns = line.split("\t")
    const candidate = columns.at(-1)?.trim()
    if (candidate?.endsWith(".appex")) {
      paths.push(candidate)
    }
  }
  return paths
}

const signingArgs = developmentTeam
  ? ["CODE_SIGN_STYLE=Automatic", `DEVELOPMENT_TEAM=${developmentTeam}`]
  : ["CODE_SIGN_STYLE=Manual", "CODE_SIGN_IDENTITY=-", "DEVELOPMENT_TEAM="]

console.log(`Building ${appName} (${configuration})...`)
runOrExit("xcodebuild", [
  "-project",
  xcodeProj,
  "-scheme",
  appName,
  "-configuration",
  configuration,
  "-derivedDataPath",
  derivedDataPath,
  ...signingArgs,
  "build",
])

if (!existsSync(builtApp)) {
  console.error(`Expected built app at ${builtApp}, but it was not found.`)
  process.exit(1)
}

// Stop the host app if it is currently running before overwriting it.
spawnSync("pkill", ["-x", appName], { stdio: "ignore" })

console.log(`Installing ${builtApp} -> ${installedApp}...`)
rmSync(installedApp, { recursive: true, force: true })
runOrExit("ditto", [builtApp, installedApp])

console.log("Registering app and Safari extension...")
// Unregister and remove the DerivedData copy so LaunchServices/PlugInKit only sees the installed app.
spawnSync("pluginkit", ["-r", builtAppex], { stdio: "ignore" })
spawnSync(lsregister, ["-u", builtApp], { stdio: "ignore" })
rmSync(builtApp, { recursive: true, force: true })

for (const stalePath of listRegisteredAppexPaths(extensionId)) {
  if (path.resolve(stalePath) !== path.resolve(installedAppex)) {
    console.log(`Removing stale extension registration: ${stalePath}`)
    spawnSync("pluginkit", ["-r", stalePath], { stdio: "inherit" })
    const staleApp = path.resolve(stalePath, "../../..")
    if (staleApp.endsWith(".app")) {
      spawnSync(lsregister, ["-u", staleApp], { stdio: "ignore" })
    }
  }
}

runOrExit(lsregister, ["-f", "-R", "-trusted", installedApp])
runOrExit("pluginkit", ["-a", installedAppex])

const registeredPaths = listRegisteredAppexPaths(extensionId)
const verify = spawnSync("pluginkit", ["-m", "-A", "-D", "-v", "-i", extensionId], {
  encoding: "utf8",
})
if (!registeredPaths.some((p) => path.resolve(p) === path.resolve(installedAppex))) {
  console.error(
    `Failed to register Safari extension at ${installedAppex}.\nCurrent pluginkit entries:\n${verify.stdout?.trim() || "(none)"}`,
  )
  process.exit(1)
}
if (verify.stdout?.trim()) {
  console.log(`\nRegistered Safari extension:\n${verify.stdout.trim()}`)
}

if (shouldOpen) {
  runOrExit("open", ["-a", installedApp])
}

console.log(`
Installed Safari app at:
  ${installedApp}

Next steps:
  - First time only: enable "${appName}" in Safari > Settings > Extensions
    (and Developer > Allow unsigned extensions when using ad-hoc signing).
  - Subsequent updates: reload the Safari extension page to pick up the latest build.
`)
