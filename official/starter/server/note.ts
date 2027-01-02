// The reminder: kept in the plugin's data folder and served over the contracts.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Udon } from '@getudon/plugin/server'
import { getNote, note as noteSchema, noteChanged, setNote, type Note } from '../shared/contracts'

const fileIn = (dataDir: string) => join(dataDir, 'note.json')

/** The saved reminder, or an empty one. A damaged file throws, so it is never overwritten. */
export function load(dataDir: string): Note {
  let text: string
  try {
    text = readFileSync(fileIn(dataDir), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return { text: '' }
  }
  return noteSchema.parse(JSON.parse(text))
}

/** Writes beside the file and renames, so a crash mid-write leaves the old reminder whole. */
export function save(dataDir: string, note: Note) {
  const file = fileIn(dataDir)
  writeFileSync(`${file}.tmp`, JSON.stringify(note))
  renameSync(`${file}.tmp`, file)
}

/** Registers the rpcs and the subscription; returns a function that reads the reminder. */
export function startNote(udon: Udon) {
  let current = load(udon.dataDir)
  udon.handle(getNote, () => current)
  udon.handle(setNote, ({ text }, ctx) => {
    current = { text: text.trim() }
    save(udon.dataDir, current)
    udon.publish(noteChanged, current)
    udon.log.info('Saved the reminder', { by: ctx.caller.userId })
    return current
  })
  udon.subscribe(noteChanged, () => current)
  return () => current
}
