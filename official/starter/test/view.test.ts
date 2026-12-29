// The View at each widget size, for each role and in each language.
import { join } from 'node:path'
import type { ViewNode } from '@getudon/plugin'
import { createTestHost, renderView } from '@getudon/plugin/testing'
import { describe, expect, it } from 'vitest'
import plugin from '../server'
import { setNote } from '../shared/contracts'
import { LOCALES } from '../shared/i18n'

const manifest = join(import.meta.dirname, '../udon-plugin.json')
const types = (node: ViewNode) =>
  node.c?.map((child) => (typeof child === 'string' ? child : child.t))

describe('the reminder View', () => {
  it('shows the reminder on a widget and adds the editor on the page', async () => {
    const small = await renderView(plugin, 'note', { manifest, size: 's' })
    const page = await renderView(plugin, 'note', { manifest })
    expect(types(small.root)).toEqual(['Text'])
    expect(types(page.root)).toEqual(['Text', 'Form'])
    expect(JSON.stringify(page)).toContain('"rpc":"setNote"')
  })

  it('offers the editor to operators only', async () => {
    const viewer = await renderView(plugin, 'note', { manifest, as: 'viewer' })
    expect(types(viewer.root)).toEqual(['Text', 'Text'])
  })

  it('shows and prefills the saved reminder', async () => {
    const host = await createTestHost(plugin, { manifest })
    await host.rpc(setNote, { text: 'Check the backup on Friday.' })
    const tree = await host.renderView('note', { size: 'm' })
    expect(tree.root.c?.[0]).toMatchObject({ t: 'Text', c: ['Check the backup on Friday.'] })
    const page = JSON.stringify(await host.renderView('note'))
    expect(page).toContain('"value":"Check the backup on Friday."')
    await host.stop()
  })

  it.each(Object.keys(LOCALES))('speaks %s', async (locale) => {
    const tree = await renderView(plugin, 'note', {
      manifest,
      as: { userId: 'u', role: 'admin', locale },
    })
    expect(tree.root.p?.title).toBe(LOCALES[locale]?.name)
    expect(JSON.stringify(tree)).toContain(LOCALES[locale]?.view.save)
  })
})
