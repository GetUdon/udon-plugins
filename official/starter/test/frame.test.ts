// @vitest-environment jsdom
// The reminder page against the SDK's fake bridge, answered by the real server in a test host.
import { join } from 'node:path'
import { PluginError } from '@getudon/plugin'
import { createTestHost, renderFrame } from '@getudon/plugin/testing'
import { describe, expect, it } from 'vitest'
import plugin from '../server'
import { getNote, setNote } from '../shared/contracts'

const root = join(import.meta.dirname, '..')
const manifest = join(root, 'udon-plugin.json')
const text = (id: string) => document.getElementById(id)?.textContent

describe('the reminder page', () => {
  it('shows the reminder and saves an edit', async () => {
    const host = await createTestHost(plugin, { manifest })
    await host.rpc(setNote, { text: 'Check the backup on Friday.' })
    const frame = await renderFrame('client/pages/note.html', { host, root })
    await frame.waitFor(() => {
      expect(text('note')).toBe('Check the backup on Friday.')
    })
    const field = document.querySelector('textarea')
    if (!field) throw new Error('no editor')
    field.value = 'Renew the certificate.'
    document.getElementById('save')?.click()
    await frame.waitFor(() => {
      expect(text('note')).toBe('Renew the certificate.')
    })
    expect(await host.rpc(getNote, {})).toEqual({ text: 'Renew the certificate.' })
    frame.unmount()
    await host.stop()
  })

  it('hides the editor from a viewer who tries it', async () => {
    const frame = await renderFrame('client/pages/note.html', {
      root,
      rpc: {
        getNote: () => ({ text: '' }),
        setNote: () => {
          throw new PluginError('forbidden', 'Operators only.')
        },
      },
    })
    await frame.waitFor(() => {
      expect(text('note')).toBe('No reminder yet.')
    })
    document.getElementById('save')?.click()
    await frame.waitFor(() => {
      expect(document.getElementById('editor')?.hidden).toBe(true)
    })
    expect(text('status')).toBe('Only operators and admins can change the reminder.')
    frame.unmount()
  })
})
