import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"

const rootDir = path.resolve(import.meta.dirname, "..")
const pkgPath = path.join(rootDir, "package.json")
const ifUnchanged = process.argv.includes("--if-unchanged")
const shouldCommit = process.argv.includes("--commit")

function parseVersion(raw) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(raw.trim())
  if (!match) {
    throw new Error(`Invalid semver version "${raw}" (expected X.Y.Z)`)
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

function readVersionFromGit(ref) {
  const res = spawnSync("git", ["show", `${ref}:package.json`], {
    cwd: rootDir,
    encoding: "utf8",
  })
  if (res.status !== 0 || !res.stdout) return null
  try {
    return JSON.parse(res.stdout).version ?? null
  } catch {
    return null
  }
}

const pkgText = readFileSync(pkgPath, "utf8")
const pkg = JSON.parse(pkgText)
const currentVersion = String(pkg.version)
const currentParsed = parseVersion(currentVersion)

if (ifUnchanged) {
  const remoteVersion = readVersionFromGit("origin/main")
  if (remoteVersion) {
    const remoteParsed = parseVersion(remoteVersion)
    if (compareVersions(currentParsed, remoteParsed) > 0) {
      console.log(`Version already bumped (${remoteVersion} -> ${currentVersion}); skipping bump.`)
      process.exit(0)
    }
  }
}

const nextVersion = `${currentParsed[0]}.${currentParsed[1] + 1}.0`
const updatedText = pkgText.replace(/"version":\s*"[^"]+"/, `"version": "${nextVersion}"`)
if (updatedText === pkgText) {
  throw new Error("Failed to locate version field in package.json")
}
writeFileSync(pkgPath, updatedText, "utf8")
console.log(`Bumped version: ${currentVersion} -> ${nextVersion}`)

if (shouldCommit) {
  const add = spawnSync("git", ["add", "package.json"], { cwd: rootDir, stdio: "inherit" })
  if (add.status !== 0) process.exit(add.status ?? 1)
  const commit = spawnSync(
    "git",
    ["commit", "-m", `chore(release): bump version to v${nextVersion}`],
    { cwd: rootDir, stdio: "inherit" },
  )
  if (commit.status !== 0) process.exit(commit.status ?? 1)
}
