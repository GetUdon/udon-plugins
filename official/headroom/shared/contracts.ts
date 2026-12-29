// Headroom's rpcs and subscription. Server, View and Frame all import these.
import { defineRpc, defineSubscription, z } from '@getudon/plugin'

/** One measurement. Memory in bytes, CPU idle in percent (0 to 100), `at` in epoch ms. */
export const sample = z.object({
  at: z.number(),
  memoryAvailable: z.number().nonnegative(),
  memoryTotal: z.number().positive(),
  cpuIdle: z.number().min(0).max(100),
})
export type Sample = z.infer<typeof sample>

/** Every sample the server holds, oldest first: up to the last hour. */
export const getHistory = defineRpc('getHistory', {
  input: z.null(),
  output: z.object({
    intervalMs: z.number(),
    minimumFreePercent: z.number(),
    samples: z.array(sample),
  }),
  access: { role: 'viewer' },
})

/** The latest reading against the admin's minimum. The assistant calls it as a tool. */
export const measure = defineRpc('measure', {
  input: z.object({}),
  output: z.object({
    availableBytes: z.number(),
    totalBytes: z.number(),
    availablePercent: z.number(),
    minimumFreePercent: z.number(),
    belowMinimum: z.boolean(),
    cpuIdlePercent: z.number(),
  }),
  access: { role: 'viewer' },
})

/** A new sample every few seconds. A new subscriber gets the latest one first. */
export const headroomChanged = defineSubscription('headroomChanged', {
  input: z.null(),
  output: sample,
  access: { role: 'viewer' },
})
