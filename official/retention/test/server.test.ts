// The estimate rpc in the SDK's test host: the maths, the input checks and the remembered answer.
import { join } from 'node:path'
import type { JsonValue } from '@getudon/plugin'
import { createTestHost, type TestHost } from '@getudon/plugin/testing'
import { afterEach, describe, expect, it } from 'vitest'
import plugin from '../server'
import { REMEMBERED, retentionDays } from '../server/estimate'
import { estimate } from '../shared/contracts'

const manifest = join(import.meta.dirname, '../udon-plugin.json')

let host: TestHost | undefined
afterEach(async () => {
  await host?.stop()
  host = undefined
})

describe('the estimate', () => {
  it('counts whole days', () => {
    expect(retentionDays({ budgetMiB: 1024, dailyMiB: 250 })).toBe(4)
    expect(retentionDays({ budgetMiB: 0, dailyMiB: 250 })).toBe(0)
    expect(retentionDays({ budgetMiB: 250, dailyMiB: 250 })).toBe(1)
  })

  it('registers one rpc and one View, and answers a viewer', async () => {
    host = await createTestHost(plugin, { manifest })
    expect(host.ready).toEqual({ rpcs: ['estimate'], subscriptions: [], views: ['estimate'] })
    expect(await host.rpc(estimate, { budgetMiB: 1024, dailyMiB: 250 }, { as: 'viewer' })).toEqual({
      retentionDays: 4,
    })
  })

  it.each<JsonValue>([
    { budgetMiB: 1024, dailyMiB: 0 },
    { budgetMiB: -1, dailyMiB: 10 },
    { budgetMiB: 10.5, dailyMiB: 10 },
    { budgetMiB: 10 },
    { budgetMiB: null, dailyMiB: 10 },
  ])('refuses %o', async (input) => {
    host = await createTestHost(plugin, { manifest })
    await expect(host.rpc('estimate', input)).rejects.toMatchObject({ code: 'bad_input' })
  })

  it('forgets the oldest answers past the limit', async () => {
    host = await createTestHost(plugin, { manifest })
    for (let i = 0; i <= REMEMBERED; i++) {
      await host.rpc(
        estimate,
        { budgetMiB: i, dailyMiB: 1 },
        {
          as: { userId: `u${String(i)}`, role: 'viewer', locale: 'en' },
        },
      )
    }
    const draw = (userId: string) =>
      host?.renderView('estimate', { as: { userId, role: 'viewer', locale: 'en' } })
    expect(JSON.stringify(await draw('u0'))).not.toContain('Full days that fit')
    expect(JSON.stringify(await draw(`u${String(REMEMBERED)}`))).toContain('Full days that fit')
  })
})
