// The page View: the form, the caller's own last answer, and each language.
import { join } from 'node:path'
import type { ViewNode } from '@getudon/plugin'
import { createTestHost, renderView } from '@getudon/plugin/testing'
import { describe, expect, it } from 'vitest'
import plugin from '../server'
import { estimate } from '../shared/contracts'
import { LOCALES } from '../shared/i18n'

const manifest = join(import.meta.dirname, '../udon-plugin.json')
const types = (node: ViewNode | string | undefined) =>
  typeof node === 'object'
    ? node.c?.map((child) => (typeof child === 'string' ? child : child.t))
    : []

describe('the Retention Estimator page', () => {
  it('draws the form that sends estimate', async () => {
    const tree = await renderView(plugin, 'estimate', { manifest, as: 'viewer' })
    expect(types(tree.root)).toEqual(['Text', 'Form'])
    expect(types(tree.root.c?.[1])).toEqual(['NumberField', 'NumberField', 'Button'])
    expect(tree.root.c?.[1]).toMatchObject({
      c: [
        { p: { name: 'budgetMiB', min: 0 } },
        { p: { name: 'dailyMiB', min: 1 } },
        { p: { action: { rpc: 'estimate', input: {}, then: 'refresh' } } },
      ],
    })
  })

  it('shows each caller their own last answer, with the form filled in', async () => {
    const host = await createTestHost(plugin, { manifest })
    const alice = { userId: 'alice', role: 'viewer' as const, locale: 'en' }
    await host.rpc(estimate, { budgetMiB: 1024, dailyMiB: 250 }, { as: alice })
    const mine = await host.renderView('estimate', { as: alice })
    expect(types(mine.root)).toEqual(['Text', 'Form', 'Stat'])
    expect(mine.root.c?.[2]).toMatchObject({ p: { label: 'Full days that fit', value: 4 } })
    expect(mine.root.c?.[1]).toMatchObject({
      c: [{ p: { value: 1024 } }, { p: { value: 250 } }, { t: 'Button' }],
    })
    const other = await host.renderView('estimate', { as: 'viewer' })
    expect(types(other.root)).toEqual(['Text', 'Form'])
    await host.stop()
  })

  it.each(Object.keys(LOCALES))('speaks %s', async (locale) => {
    const tree = await renderView(plugin, 'estimate', {
      manifest,
      as: { userId: 'u', role: 'viewer', locale },
    })
    expect(tree.root.p?.title).toBe(LOCALES[locale]?.name)
    expect(JSON.stringify(tree)).toContain(LOCALES[locale]?.view.estimate)
  })
})
