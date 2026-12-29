// A fake Mac for the tests.
import type { Reading } from '../server/system'

const GIB = 1024 ** 3

/** Readings 1 s apart; each call uses the next memory value and 3 ms idle of 4 ms CPU. */
export function fakeSystem(memory: number[]) {
  let i = 0
  return (): Reading => {
    const n = i++
    return {
      at: 1_000 * (n + 1),
      memoryAvailable: (memory[Math.min(n, memory.length - 1)] ?? 0) * GIB,
      memoryTotal: 16 * GIB,
      cpu: { idle: 3 * (n + 1), total: 4 * (n + 1) },
    }
  }
}
