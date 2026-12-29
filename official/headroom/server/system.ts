// Reads the Mac's memory and CPU with Node's own APIs, which work inside the plugin sandbox
// (no file or process access needed).
import { cpus, totalmem } from 'node:os'
import type { Sample } from '../shared/contracts'

/** CPU time summed over every core since boot, in ms. */
export interface CpuTimes {
  idle: number
  total: number
}

export interface Reading {
  at: number
  memoryAvailable: number
  memoryTotal: number
  cpu: CpuTimes
}

/**
 * `process.availableMemory()` counts free plus inactive pages on macOS: memory the system can
 * hand out without compressing or swapping. `os.freemem()` counts free pages only, which
 * macOS keeps near zero, so it would always read as nearly full.
 */
export function readSystem(): Reading {
  const cpu = { idle: 0, total: 0 }
  for (const { times } of cpus()) {
    cpu.idle += times.idle
    cpu.total += times.user + times.nice + times.sys + times.irq + times.idle
  }
  return {
    at: Date.now(),
    memoryAvailable: process.availableMemory(),
    memoryTotal: totalmem(),
    cpu,
  }
}

const clampPercent = (value: number) => Math.min(100, Math.max(0, value))

/**
 * Turns a reading into a sample. CPU idle covers the time since `previous`; with no previous
 * reading, or no CPU time passed, it falls back to the average since boot.
 */
export function toSample(reading: Reading, previous?: CpuTimes): Sample {
  const idle = reading.cpu.idle - (previous?.idle ?? 0)
  const total = reading.cpu.total - (previous?.total ?? 0)
  const cpuIdle =
    total > 0
      ? (idle / total) * 100
      : reading.cpu.total > 0
        ? (reading.cpu.idle / reading.cpu.total) * 100
        : 100
  return {
    at: reading.at,
    memoryAvailable: Math.min(reading.memoryAvailable, reading.memoryTotal),
    memoryTotal: reading.memoryTotal,
    cpuIdle: clampPercent(cpuIdle),
  }
}
