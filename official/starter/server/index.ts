// The server's entry: udond starts it when the plugin is first used and stops it when idle.
import { definePlugin } from '@getudon/plugin/server'
import { noteView } from '../views/note'
import { startNote } from './note'

export default definePlugin((udon) => {
  udon.view(noteView(startNote(udon)))
})
