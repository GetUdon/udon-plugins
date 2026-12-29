/** @jsxImportSource @getudon/plugin/view */
// The reminder View: the dashboard widget (sizes s and m) and the page's native view (no size),
// which adds the editor for operators and admins. It renders on the server each time udond
// asks; the widget asks again on every noteChanged.
import { Button, Card, Form, Text, TextField, defineView } from '@getudon/plugin/view'
import { roleAllows } from '@getudon/plugin'
import type { Note } from '../shared/contracts'
import { messages } from '../shared/i18n'

export const noteView = (current: () => Note) =>
  defineView(
    'note',
    (ctx) => {
      const m = messages(ctx.caller.locale)
      const { text } = current()
      const page = ctx.size === undefined
      const canEdit = roleAllows(ctx.caller.role, 'operator')
      return (
        <Card title={m.name}>
          {text === '' ? <Text tone="muted">{m.view.empty}</Text> : <Text>{text}</Text>}
          {page && canEdit && (
            <Form>
              <TextField name="text" label={m.view.label} value={text} multiline />
              <Button action={{ rpc: 'setNote', input: {}, then: { toast: m.view.saved } }}>
                {m.view.save}
              </Button>
            </Form>
          )}
          {page && !canEdit && <Text tone="muted">{m.view.readOnly}</Text>}
        </Card>
      )
    },
    { access: { role: 'viewer' } },
  )
