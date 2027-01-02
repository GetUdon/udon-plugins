// @vitest-environment jsdom
// The Headroom page against the SDK's fake bridge, answered by the real server in a test host.
import { join } from 'node:path'
import { createTestHost, renderFrame } from '@getudon/plugin/testing'
import { describe, expect, it } from 'vitest'
import { createHeadroom } from '../server'
import { fakeSystem } from './fake'

const root = join(import.meta.dirname, '..')
const manifest = join(root, 'udon-plugin.json')
const text = (id: string) => document.getElementById(id)?.textContent

describe('the Headroom page', () => {
  it('draws the history and extends it live', async () => {
    const host = await createTestHost(createHeadroom({ read: fakeSystem([8]) }), { manifest })
    const frame = await renderFrame('client/pages/headroom.html', { host, root })
    await frame.waitFor(() => {
      expect(document.getElementById('main')?.hidden).toBe(false)
    })
    expect(text('memory-title')).toBe('Memory available')
    expect(text('memory-figures')).toContain('Now')
    expect(text('memory-figures')).toContain('8 GB')
    expect(text('cpu-figures')).toContain('75%')
    frame.emit('headroomChanged', {
      at: 2_000,
      memoryAvailable: 4 * 1024 ** 3,
      memoryTotal: 16 * 1024 ** 3,
      cpuIdle: 50,
    })
    await frame.waitFor(() => {
      expect(text('memory-figures')).toContain('4 GB')
    })
    expect(
      document.querySelector('#memory-chart polyline')?.getAttribute('points')?.split(' '),
    ).toHaveLength(2)
    frame.unmount()
    await host.stop()
  })

  it('says so when the history does not load', async () => {
    const frame = await renderFrame('client/pages/headroom.html', {
      root,
      rpc: {
        getHistory: () => {
          throw new Error('down')
        },
      },
    })
    await frame.waitFor(() => {
      expect(text('status')).toBe('Could not load the history.')
    })
    frame.unmount()
  })
})
