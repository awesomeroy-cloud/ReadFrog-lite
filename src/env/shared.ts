import { z } from "zod"

type RawEnvValue = string | boolean | undefined
export type RawExtensionEnv = Record<string, RawEnvValue>

const rawBooleanSchema = z
  .union([z.stringbool({ truthy: ["true"], falsy: ["false"] }), z.boolean()])
  .optional()

const optionalNonEmptyStringSchema = z.string().min(1).optional()

export function isLocalPackagesEnabled(rawEnv: RawExtensionEnv) {
  return rawBooleanSchema.parse(rawEnv.WXT_USE_LOCAL_PACKAGES) ?? false
}

export const LOCAL_PACKAGES_DEDUPE = [
  "react",
  "react-dom",
  "liquidjs",
  "dompurify",
  "morphdom",
  "@codemirror/lang-liquid",
  "@codemirror/lint",
  "@codemirror/state",
  "@codemirror/view",
]

export function resolveExtensionEnv(rawEnv: RawExtensionEnv) {
  return { ...rawEnv }
}

export function createExtensionClientEnvSchema(
  _isProd: boolean,
  _skipRequiredProductionEnv = false,
) {
  return {
    WXT_GOOGLE_CLIENT_ID: optionalNonEmptyStringSchema,
  } satisfies Record<string, z.ZodType>
}
