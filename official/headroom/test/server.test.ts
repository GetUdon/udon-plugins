// Headroom's server in the SDK's test host: registration, the rpcs, the subscription, the
// admin's minimum, and the sampling and history maths.
import { join } from 'node:path'
import { createTestHost, type TestHost } from '@getudon/plugin/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { points } from '../client/chart'
import { createHeadroom } from '../server'
import { toSample, type Reading } from '../server/system'
import { getHistory, headroomChanged, measure, type Sample } from '../shared/contracts'
import { append, level, summarize } from '../shared/history'
import { DEFAULT_MINIMUM, minimumOf } from '../shared/settings'
import { fakeSystem } from './fake'

const GIB = 1024 ** 3
const manifest = join(import.meta.dirname, '../udon-plugin.json')

let host: TestHost | undefined
afterEach(async () => {
  await host?.stop()
  host = undefined
})

describe('the plugin', () => {
  it('registers what the manifest declares', async () => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([8]) }), { manifest })
    expect(host.ready).toEqual({
      rpcs: ['getHistory', 'measure'],
      subscriptions: ['headroomChanged'],
      views: ['headroom'],
    })
  })

  it('answers getHistory for a viewer with the first sample and the minimum', async () => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([8]) }), { manifest })
    expect(await host.rpc(getHistory, null, { as: 'viewer' })).toEqual({
      intervalMs: 5_000,
      minimumFreePercent: DEFAULT_MINIMUM,
      samples: [{ at: 1_000, memoryAvailable: 8 * GIB, memoryTotal: 16 * GIB, cpuIdle: 75 }],
    })
  })

  it('sends the latest sample first, then one per interval, and keeps them', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      host = await createTestHost(createHeadroom({ read: fakeSystem([8, 4, 1]) }), { manifest })
      const sub = await host.subscribe(headroomChanged, null, { as: 'viewer' })
      expect((await sub.next()).memoryAvailable).toBe(8 * GIB)
      vi.advanceTimersByTime(5_000)
      expect((await sub.next()).memoryAvailable).toBe(4 * GIB)
      vi.advanceTimersByTime(5_000)
      expect((await sub.next()).memoryAvailable).toBe(1 * GIB)
      sub.unsubscribe()
      const { samples } = await host.rpc(getHistory, null)
      expect(samples.map((s) => s.memoryAvailable / GIB)).toEqual([8, 4, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('measures against the saved minimum and follows a change', async () => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([3]) }), {
      manifest,
      udon: { settings: { minimumFreePercent: 10 } },
    })
    expect(await host.rpc(measure, {}, { as: 'viewer' })).toEqual({
      availableBytes: 3 * GIB,
      totalBytes: 16 * GIB,
      availablePercent: 18.7,
      minimumFreePercent: 10,
      belowMinimum: false,
      cpuIdlePercent: 75,
    })
    host.udon.setSettings({ minimumFreePercent: 25 })
    await vi.waitFor(async () => {
      expect(await host?.rpc(measure, {})).toMatchObject({
        minimumFreePercent: 25,
        belowMinimum: true,
      })
    })
  })
})

describe('settings', () => {
  it('reads a whole percent from 1 to 100 and falls back to the default', () => {
    expect(minimumOf({ minimumFreePercent: 35 })).toBe(35)
    for (const value of [0, 101, 12.5, '20', null, undefined])
      expect(minimumOf({ minimumFreePercent: value })).toBe(DEFAULT_MINIMUM)
  })
})

describe('sampling', () => {
  const reading = (idle: number, total: number): Reading => ({
    at: 1,
    memoryAvailable: 20 * GIB,
    memoryTotal: 16 * GIB,
    cpu: { idle, total },
  })

  it('measures CPU idle since the previous reading', () => {
    expect(toSample(reading(150, 300), { idle: 100, total: 200 }).cpuIdle).toBe(50)
  })

  it('falls back to the average since boot, and never reports more memory than installed', () => {
    const sample = toSample(reading(90, 100))
    expect(sample.cpuIdle).toBe(90)
    expect(sample.memoryAvailable).toBe(16 * GIB)
    expect(toSample(reading(90, 100), { idle: 90, total: 100 }).cpuIdle).toBe(90)
    expect(toSample(reading(0, 0)).cpuIdle).toBe(100)
  })
})

describe('history', () => {
  const at = (n: number): Sample => ({ at: n, memoryAvailable: n, memoryTotal: 100, cpuIdle: 50 })

  it('keeps samples in order, drops stale ones and trims to the capacity', () => {
    let history: Sample[] = []
    for (const n of [1, 2, 2, 1, 3, 4]) history = append(history, at(n), 3)
    expect(history.map((s) => s.at)).toEqual([2, 3, 4])
  })

  it('grades memory left against the minimum', () => {
    expect([5, 25, 50].map((n) => level(at(n), 20))).toEqual(['low', 'tight', 'plenty'])
    expect([5, 12, 50].map((n) => level(at(n), 10))).toEqual(['low', 'tight', 'plenty'])
  })

  it('summarizes now, lowest and average', () => {
    expect(summarize([])).toBeUndefined()
    expect(summarize([4, 2, 6])).toEqual({ now: 6, lowest: 2, average: 4 })
  })

  it('draws chart points left to right with 100% at the top', () => {
    expect(points([100, 0, 150])).toBe('0.00,0.00 50.00,100.00 100.00,0.00')
    expect(points([25])).toBe('100.00,75.00')
  })
})
