import { describe, expect, it } from "vitest"
import { z } from "zod"
import {
  createExtensionClientEnvSchema,
  isLocalPackagesEnabled,
  LOCAL_PACKAGES_DEDUPE,
  resolveExtensionEnv,
} from "../shared"

function parseExtensionEnv(
  rawEnv: Record<string, string | boolean | undefined>,
  isProd = false,
  skipRequiredProductionEnv = false,
) {
  return z
    .object(createExtensionClientEnvSchema(isProd, skipRequiredProductionEnv))
    .parse(resolveExtensionEnv(rawEnv))
}

describe("extension env resolution", () => {
  it("returns a shallow copy of raw env vars untouched", () => {
    const raw = {
      WXT_GOOGLE_CLIENT_ID: "test-google-client-id",
      WXT_USE_LOCAL_PACKAGES: "true",
    }
    const resolved = resolveExtensionEnv(raw)

    expect(resolved).toEqual(raw)
    expect(resolved).not.toBe(raw)
  })

  it("parses WXT_USE_LOCAL_PACKAGES strictly", () => {
    expect(isLocalPackagesEnabled({})).toBe(false)
    expect(isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: "false" })).toBe(false)
    expect(isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: "true" })).toBe(true)
    expect(isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: true })).toBe(true)
    expect(() => isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: "yes" })).toThrowError(/Invalid/)
  })

  it("lists deduped local package names", () => {
    expect(LOCAL_PACKAGES_DEDUPE).toContain("react")
    expect(LOCAL_PACKAGES_DEDUPE).toContain("react-dom")
  })
})

describe("extension env parsing", () => {
  it("treats WXT_GOOGLE_CLIENT_ID as optional in dev and prod", () => {
    expect(parseExtensionEnv({})).toEqual({ WXT_GOOGLE_CLIENT_ID: undefined })
    expect(parseExtensionEnv({}, true)).toEqual({ WXT_GOOGLE_CLIENT_ID: undefined })
    expect(parseExtensionEnv({}, true, true)).toEqual({ WXT_GOOGLE_CLIENT_ID: undefined })
  })

  it("accepts a non-empty WXT_GOOGLE_CLIENT_ID", () => {
    expect(parseExtensionEnv({ WXT_GOOGLE_CLIENT_ID: "test-google-client-id" }, true)).toEqual({
      WXT_GOOGLE_CLIENT_ID: "test-google-client-id",
    })
  })

  it("rejects an empty WXT_GOOGLE_CLIENT_ID", () => {
    expect(() => parseExtensionEnv({ WXT_GOOGLE_CLIENT_ID: "" })).toThrowError(/Too small|>=1/)
  })
})
