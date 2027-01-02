/** @jsxImportSource @getudon/plugin/view */
// The page: a form that sends the estimate rpc, and the caller's last answer. The dashboard
// draws the View again after the rpc returns, so the answer shows under the form.
import { Button, Card, Form, NumberField, Stat, Text, defineView } from '@getudon/plugin/view'
import type { Estimate } from '../server/estimate'
import { messages } from '../shared/i18n'

export const estimateView = (last: (userId: string) => Estimate | undefined) =>
  defineView(
    'estimate',
    (ctx) => {
      const m = messages(ctx.caller.locale)
      const previous = last(ctx.caller.userId)
      return (
        <Card title={m.name}>
          <Text tone="muted">{m.view.intro}</Text>
          <Form>
            <NumberField
              name="budgetMiB"
              label={m.view.budget}
              value={previous?.budgetMiB}
              min={0}
              step={1}
            />
            <NumberField
              name="dailyMiB"
              label={m.view.daily}
              value={previous?.dailyMiB}
              min={1}
              step={1}
            />
            <Button action={{ rpc: 'estimate', input: {}, then: 'refresh' }}>
              {m.view.estimate}
            </Button>
          </Form>
          {previous && (
            <Stat label={m.view.result} value={previous.retentionDays} format="number" />
          )}
        </Card>
      )
    },
    { access: { role: 'viewer' } },
  )
