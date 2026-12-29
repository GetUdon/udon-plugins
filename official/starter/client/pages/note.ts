// The reminder page: the reminder, live, with an editor for operators and admins. It runs in a
// sandboxed iframe and reaches the server only through the bridge.
import { PluginError } from '@getudon/plugin'
import { context, rpc, subscribe } from '@getudon/plugin/client'
import { getNote, noteChanged, setNote, type Note } from '../../shared/contracts'
import { format, messages } from '../../shared/i18n'

const byId = (id: string) => document.getElementById(id) ?? document.createElement('div')
const set = (id: string, text: string) => {
  byId(id).textContent = text
}
const field = document.querySelector('textarea') ?? document.createElement('textarea')

// Strings follow the dashboard's language, which Udon passes in the Frame's context.
void context().then(({ locale }) => {
  const m = messages(locale)
  set('label', m.view.label)
  set('save', m.view.save)
  set('status', m.page.loading)
  const editor = byId('editor')

  const show = (note: Note) => {
    set('note', note.text === '' ? m.view.empty : note.text)
    // Someone typing keeps their draft; everyone else follows the saved reminder.
    if (document.activeElement !== field) field.value = note.text
  }
  const fail = (error: unknown) => {
    set('status', format(m.page.failed, { error: error instanceof Error ? error.message : '' }))
  }
  const loaded = (note: Note) => {
    show(note)
    set('status', '')
    editor.hidden = false
  }

  byId('save').addEventListener('click', () => {
    rpc(setNote, { text: field.value }).then(
      (note) => {
        field.blur()
        show(note)
        set('status', m.view.saved)
      },
      (error: unknown) => {
        // A viewer may read but not write.
        if (error instanceof PluginError && error.code === 'forbidden') {
          editor.hidden = true
          set('status', m.view.readOnly)
        } else fail(error)
      },
    )
  })
  rpc(getNote, {}).then(loaded, fail)
  subscribe(noteChanged, null, show, fail)
})
