// The Resource use tab: the View udond draws for one VM, as each role and in each language,
// and the figures for a running VM.
import { join } from 'node:path'
import type { ViewNode } from '@getudon/plugin'
import { createTestHost, renderView, type TestHost } from '@getudon/plugin/testing'
import { afterEach, describe, expect, it } from 'vitest'
import plugin from '../server'
import { refresh } from '../shared/contracts'
import { LOCALES, messages } from '../shared/i18n'
import { footprint } from '../views/usage'

const GIB = 1024 ** 3
const manifest = join(import.meta.dirname, '../udon-plugin.json')
const vmId = '0123456789ab'
const udon = {
  resources: {
    vms: [{ id: vmId, name: 'ubuntu', state: 'stopped' as const, disk: new Uint8Array(4096) }],
  },
}
const types = (node: ViewNode) =>
  node.c?.map((child) => (typeof child === 'string' ? child : child.t))

let host: TestHost | undefined
afterEach(async () => {
  await host?.stop()
  host = undefined
})

describe('the Resource use tab', () => {
  it('registers the View and the refresh rpc', async () => {
    host = await createTestHost(plugin, { manifest, udon })
    expect(host.ready).toEqual({ rpcs: ['refresh'], subscriptions: [], views: ['usage'] })
    expect(await host.rpc(refresh, null, { as: 'viewer' })).toBeNull()
  })

  it('draws a stopped VM for a viewer, reading it through udond', async () => {
    host = await createTestHost(plugin, { manifest, udon })
    const tree = await host.renderView('usage', { input: { vmId }, as: 'viewer' })
    expect(tree.root.p?.title).toBe('Resource use')
    expect(types(tree.root)).toEqual(['Row', 'Stat', 'Stat', 'Stat', 'Stat', 'Progress', 'Button'])
    expect(tree.root.c?.[0]).toMatchObject({
      c: [{ t: 'Badge', p: { tone: 'muted' }, c: ['Stopped'] }],
    })
    expect(tree.root.c?.[4]).toMatchObject({ p: { label: 'Disk space on the Mac', value: 4096 } })
    expect(host.udon.calls.map((call) => call.method).sort()).toEqual([
      'host.vms.get',
      'host.vms.stats',
    ])
    expect(host.udon.calls.every((call) => call.caller?.role === 'viewer')).toBe(true)
  })

  it('refuses a draw without a VM and answers not_found for an unknown one', async () => {
    await expect(renderView(plugin, 'usage', { manifest, udon })).rejects.toMatchObject({
      code: 'bad_input',
    })
    await expect(
      renderView(plugin, 'usage', { manifest, udon, input: { vmId: 'ffffffffffff' } }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })

  it('shows CPU in cores and memory in use while the VM runs', () => {
    const vm = {
      id: vmId,
      name: 'ubuntu',
      state: 'running',
      guest: 'linux',
      cpus: 4,
      memoryBytes: 8 * GIB,
      diskBytes: 64 * GIB,
      autostart: false,
      snapshotCount: 0,
    }
    const stats = { state: 'running', cpu: 1.234, memoryBytes: 2 * GIB, diskUsedBytes: 16 * GIB }
    const tree = footprint(messages('en'), vm, stats)
    expect(types(tree)).toEqual([
      'Row',
      'Stat',
      'Stat',
      'Stat',
      'Stat',
      'Progress',
      'Stat',
      'Stat',
      'Progress',
      'Button',
    ])
    expect(tree.c?.[0]).toMatchObject({ c: [{ p: { tone: 'ok' }, c: ['Running'] }] })
    expect(tree.c?.[2]).toMatchObject({ p: { label: 'CPU use in cores', value: 1.23 } })
    expect(tree.c?.[5]).toMatchObject({ p: { value: 0.25 } })
    expect(tree.c?.[8]).toMatchObject({ p: { value: 0.25 } })
    const empty = footprint(messages('en'), { ...vm, diskBytes: 0 }, { ...stats, state: 'new' })
    expect(empty.c?.[0]).toMatchObject({ c: [{ c: ['new'] }] })
    expect(empty.c?.[8]).toMatchObject({ p: { value: 0 } })
  })

  it.each(Object.keys(LOCALES))('speaks %s', async (locale) => {
    const tree = await renderView(plugin, 'usage', {
      manifest,
      udon,
      input: { vmId },
      as: { userId: 'u', role: 'viewer', locale },
    })
    expect(tree.root.p?.title).toBe(LOCALES[locale]?.view.title)
    expect(JSON.stringify(tree)).toContain(LOCALES[locale]?.states.stopped)
  })
})
