// The one rpc Retention Estimator offers. The server, the View, the assistant and the tests
// use it; `udon-plugin build` exports it as JSON Schema for udond.
import { defineRpc, z } from '@getudon/plugin'

export const estimateInput = z.object({
  budgetMiB: z.int().min(0).describe('The storage budget, in whole MiB.'),
  dailyMiB: z.int().min(1).describe('The data added each day, in whole MiB.'),
})
export type EstimateInput = z.infer<typeof estimateInput>

/** Full days of data that fit in the budget at a steady daily growth. Anyone signed in may ask. */
export const estimate = defineRpc('estimate', {
  input: estimateInput,
  output: z.object({ retentionDays: z.int().min(0) }),
  access: { role: 'viewer' },
})
