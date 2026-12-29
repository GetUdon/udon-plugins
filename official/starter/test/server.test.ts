// The server in the SDK's test host: the manifest check, roles and the saved file.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PluginError } from '@getudon/plugin'
import { createTestHost, type TestHost } from '@getudon/plugin/testing'
import { afterEach, describe, expect, it } from 'vitest'
import plugin from '../server'
import { MAX_NOTE, getNote, noteChanged, setNote } from '../shared/contracts'

const manifest = join(import.meta.dirname, '../udon-plugin.json')

let host: TestHost | undefined
afterEach(async () => {
  await host?.stop()
  host = undefined
})

describe('the server', () => {
  it('starts and registers what the manifest declares', async () => {
    host = await createTestHost(plugin, { manifest })
    expect(host.ready.rpcs).toEqual(expect.arrayContaining(['getNote', 'setNote']))
    expect(host.ready.subscriptions).toEqual(['noteChanged'])
    expect(await host.rpc(getNote, {}, { as: 'viewer' })).toEqual({ text: '' })
  })

  it('saves a trimmed reminder for an operator and tells subscribers', async () => {
    host = await createTestHost(plugin, { manifest })
    const changes = await host.subscribe(noteChanged, null, { as: 'viewer' })
    expect(await changes.next()).toEqual({ text: '' })
    const saved = await host.rpc(
      setNote,
      { text: '  Check the backup on Friday.\n' },
      { as: 'operator' },
    )
    expect(saved).toEqual({ text: 'Check the backup on Friday.' })
    expect(await changes.next()).toEqual(saved)
  })

  it('refuses setNote for a viewer and text over the limit', async () => {
    host = await createTestHost(plugin, { manifest })
    const refused = host.rpc(setNote, { text: 'Mine now' }, { as: 'viewer' })
    await expect(refused).rejects.toBeInstanceOf(PluginError)
    await expect(refused).rejects.toMatchObject({ code: 'forbidden' })
    await expect(host.rpc(setNote, { text: 'x'.repeat(MAX_NOTE + 1) })).rejects.toMatchObject({
      code: 'bad_input',
    })
  })

  it('keeps the reminder across restarts', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-'))
    host = await createTestHost(plugin, { manifest, dataDir })
    await host.rpc(setNote, { text: 'Renew the certificate.' })
    await host.stop()
    host = await createTestHost(plugin, { manifest, dataDir })
    expect(await host.rpc(getNote, {})).toEqual({ text: 'Renew the certificate.' })
  })

  it('refuses to start over a damaged file', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-'))
    writeFileSync(join(dataDir, 'note.json'), '{"text":')
    await expect(createTestHost(plugin, { manifest, dataDir })).rejects.toThrow()
  })
})
