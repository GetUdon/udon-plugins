// Sample history, shared by the server (which keeps it) and the Frame (which extends it live).
import type { Sample } from './contracts'

export const INTERVAL_MS = 5_000
/** One hour of samples at INTERVAL_MS. */
export const CAPACITY = 720

/** Appends `next` unless it is not newer than the last sample, then trims to `capacity`. */
export function append(history: Sample[], next: Sample, capacity = CAPACITY): Sample[] {
  const last = history.at(-1)
  if (last && next.at <= last.at) return history
  const out = [...history, next]
  return out.length > capacity ? out.slice(out.length - capacity) : out
}

/** Memory available as a percent of installed memory. */
export const memoryPercent = (s: Sample) => (s.memoryAvailable / s.memoryTotal) * 100

export type Level = 'plenty' | 'tight' | 'low'

/** Below `minimum` percent available is low, below one and a half times it is tight. */
export function level(s: Sample, minimum: number): Level {
  const percent = memoryPercent(s)
  return percent < minimum ? 'low' : percent < minimum * 1.5 ? 'tight' : 'plenty'
}

export interface Summary {
  now: number
  lowest: number
  average: number
}

export function summarize(values: number[]): Summary | undefined {
  const now = values.at(-1)
  if (now === undefined) return undefined
  return {
    now,
    lowest: Math.min(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
  }
}
