// The View at each widget size, toned by the minimum, in each language.
import { join } from 'node:path'
import type { ViewNode } from '@getudon/plugin'
import { createTestHost, type TestHost } from '@getudon/plugin/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { createHeadroom } from '../server'
import { LOCALES } from '../shared/i18n'
import { fakeSystem } from './fake'

const GIB = 1024 ** 3
const manifest = join(import.meta.dirname, '../udon-plugin.json')
const types = (node: ViewNode) =>
  node.c?.map((child) => (typeof child === 'string' ? child : child.t))

let host: TestHost | undefined
afterEach(async () => {
  await host?.stop()
  host = undefined
})

describe('the Headroom View', () => {
  it('renders a small widget with two figures', async () => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([8]) }), { manifest })
    const tree = await host.renderView('headroom', { size: 's', as: 'viewer' })
    expect(tree.root).toMatchObject({ t: 'Card', p: { title: 'Headroom' } })
    expect(types(tree.root)).toEqual(['Stat', 'Stat'])
    expect(tree.root.c?.[0]).toEqual({
      t: 'Stat',
      p: { label: 'Memory available', value: 8 * GIB, format: 'bytes' },
    })
  })

  it('adds the trend and status at medium size, toned by the minimum', async () => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([3]) }), { manifest })
    const tree = await host.renderView('headroom', { size: 'm', as: 'viewer' })
    expect(types(tree.root)).toEqual(['Stat', 'Sparkline', 'Stat', 'Row'])
    expect(tree.root.c?.[3]).toEqual({
      t: 'Row',
      p: { label: 'Status' },
      c: [{ t: 'Badge', p: { tone: 'error' }, c: ['Low'] }],
    })
    await host.stop()
    host = await createTestHost(createHeadroom({ read: fakeSystem([3]) }), {
      manifest,
      udon: { settings: { minimumFreePercent: 15 } },
    })
    const relaxed = await host.renderView('headroom', { size: 'm', as: 'viewer' })
    expect(relaxed.root.c?.[3]).toMatchObject({ c: [{ p: { tone: 'warn' }, c: ['Tight'] }] })
  })

  it('renders the full page view with the minimum, in the caller’s language', async () => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([8]) }), { manifest })
    const tree = await host.renderView('headroom', {
      as: { userId: 'u1', role: 'viewer', locale: 'cs-CZ' },
    })
    expect(tree.root.p?.title).toBe('Rezerva')
    expect(types(tree.root)).toEqual([
      'Stat',
      'Sparkline',
      'Stat',
      'Sparkline',
      'Row',
      'Stat',
      'Stat',
    ])
    expect(tree.root.c?.[5]).toMatchObject({ p: { value: 20, format: 'percent' } })
  })

  it.each(Object.keys(LOCALES))('speaks %s', async (locale) => {
    host = await createTestHost(createHeadroom({ read: fakeSystem([8]) }), { manifest })
    const tree = await host.renderView('headroom', { as: { userId: 'u', role: 'admin', locale } })
    expect(tree.root.p?.title).toBe(LOCALES[locale]?.name)
    expect(JSON.stringify(tree)).toContain(LOCALES[locale]?.view.minimum)
  })
})
