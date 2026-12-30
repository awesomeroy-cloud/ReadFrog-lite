import { DEFAULT_PROVIDER_CONFIG, storedProviderIdSchema } from "@read-frog/providers"
import { z } from "zod"
import { isBuiltInActionId } from "@/utils/constants/custom-action"
import { storedLanguageTagSchema } from "./language-tag"
import { shortcutSchema } from "./shortcut"

export const MAX_CUSTOM_ACTION_LAYOUT_LENGTH = 32768
export const MAX_CUSTOM_ACTION_SAMPLE_TEXT_LENGTH = 32768

export const selectionToolbarPlacements = ["followDirection", "above", "below"] as const
export type SelectionToolbarPlacement = (typeof selectionToolbarPlacements)[number]
export const selectionToolbarPlacementSchema = z.enum(selectionToolbarPlacements)

export const selectionToolbarCustomActionOutputTypeSchema = z.enum(["string", "number"])

export const selectionToolbarCustomActionOutputFieldSchema = z.object({
  id: z.string().nonempty(),
  name: z.string().trim().min(1),
  type: selectionToolbarCustomActionOutputTypeSchema,
  description: z.string(),
  source: z.literal("selection").optional(),
})

export const selectionToolbarCustomActionSampleDataSchema = z.object({
  selection: z.string().max(MAX_CUSTOM_ACTION_SAMPLE_TEXT_LENGTH),
  targetCode: storedLanguageTagSchema,
  values: z.record(z.string(), z.string().max(MAX_CUSTOM_ACTION_SAMPLE_TEXT_LENGTH)),
})

export const selectionToolbarBuiltInActionStateSchema = z.object({
  enabled: z.boolean(),
  providerId: storedProviderIdSchema,
  shortcut: shortcutSchema.optional(),
})

export const selectionToolbarBuiltInActionsSchema = z.object({
  dictionary: selectionToolbarBuiltInActionStateSchema,
  sentenceAnalysis: selectionToolbarBuiltInActionStateSchema.default(() => ({
    enabled: true,
    providerId: DEFAULT_PROVIDER_CONFIG.openai.id,
  })),
  improveWriting: selectionToolbarBuiltInActionStateSchema.default(() => ({
    enabled: false,
    providerId: DEFAULT_PROVIDER_CONFIG.openai.id,
  })),
})

export const selectionToolbarCustomActionSchema = z.object({
  id: z.string().nonempty(),
  name: z.string().nonempty(),
  enabled: z.boolean().optional(),
  icon: z.string(),
  providerId: storedProviderIdSchema,
  systemPrompt: z.string(),
  prompt: z.string(),
  outputSchema: z.array(selectionToolbarCustomActionOutputFieldSchema).min(1),
  shortcut: shortcutSchema.optional(),
  layout: z.string().max(MAX_CUSTOM_ACTION_LAYOUT_LENGTH).optional(),
  sampleData: selectionToolbarCustomActionSampleDataSchema.optional().catch(undefined),
})

type CustomActionConsistencyInput = Pick<
  z.infer<typeof selectionToolbarCustomActionSchema>,
  "outputSchema"
>

export interface CustomActionConsistencyIssue {
  path: (string | number)[]
  message: string
}

export function getCustomActionConsistencyIssues(
  action: CustomActionConsistencyInput,
): CustomActionConsistencyIssue[] {
  const issues: CustomActionConsistencyIssue[] = []
  const nameSet = new Set<string>()

  action.outputSchema.forEach((field, index) => {
    if (nameSet.has(field.name)) {
      issues.push({
        message: `Duplicate output schema name "${field.name}".`,
        path: ["outputSchema", index, "name"],
      })
      return
    }
    nameSet.add(field.name)
  })

  return issues
}

export function isCustomActionConsistent(action: CustomActionConsistencyInput): boolean {
  return getCustomActionConsistencyIssues(action).length === 0
}

export const selectionToolbarCustomActionEditorSchema =
  selectionToolbarCustomActionSchema.superRefine((action, ctx) => {
    for (const issue of getCustomActionConsistencyIssues(action)) {
      ctx.addIssue({ code: "custom", message: issue.message, path: issue.path })
    }
  })

export const selectionToolbarCustomActionsSchema = z
  .array(selectionToolbarCustomActionSchema)
  .superRefine((actions, ctx) => {
    const idSet = new Set<string>()
    actions.forEach((action, index) => {
      if (isBuiltInActionId(action.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Action id "${action.id}" is reserved for a built-in action.`,
          path: [index, "id"],
        })
      }

      if (idSet.has(action.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate action id "${action.id}"`,
          path: [index, "id"],
        })
      }
      idSet.add(action.id)
    })
  })

export type SelectionToolbarCustomActionOutputType = z.infer<
  typeof selectionToolbarCustomActionOutputTypeSchema
>
export type SelectionToolbarCustomActionOutputField = z.infer<
  typeof selectionToolbarCustomActionOutputFieldSchema
>
export type SelectionToolbarCustomActionSampleData = z.infer<
  typeof selectionToolbarCustomActionSampleDataSchema
>
export type SelectionToolbarBuiltInActionState = z.infer<
  typeof selectionToolbarBuiltInActionStateSchema
>
export type SelectionToolbarBuiltInActions = z.infer<typeof selectionToolbarBuiltInActionsSchema>
export type SelectionToolbarCustomAction = z.infer<typeof selectionToolbarCustomActionSchema>
