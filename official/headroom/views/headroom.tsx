/** @jsxImportSource @getudon/plugin/view */
// The Headroom View: the bento widget (sizes s and m) and the page's native view (no size),
// which the phone shows in place of the Frame. It renders on the server from the latest
// history each time udond asks; the widget asks again on every headroomChanged event.
import { Badge, Card, Row, Sparkline, Stat, defineView } from '@getudon/plugin/view'
import type { Sample } from '../shared/contracts'
import { level, memoryPercent } from '../shared/history'
import { messages } from '../shared/i18n'

/** Samples a sparkline shows: five minutes at the default interval. */
export const SPARKLINE_SAMPLES = 60

const TONE = { plenty: 'ok', tight: 'warn', low: 'error' } as const

export const headroomView = (history: () => Sample[], minimum: () => number) =>
  defineView(
    'headroom',
    (ctx) => {
      const m = messages(ctx.caller.locale)
      const samples = history()
      const latest = samples.at(-1)
      if (!latest) return <Card title={m.name} />
      const recent = samples.slice(-SPARKLINE_SAMPLES)
      const state = level(latest, minimum())
      const page = ctx.size === undefined
      return (
        <Card title={m.name}>
          <Stat label={m.view.memory} value={latest.memoryAvailable} format="bytes" />
          {ctx.size !== 's' && <Sparkline values={recent.map(memoryPercent)} tone={TONE[state]} />}
          <Stat label={m.view.cpu} value={latest.cpuIdle} format="percent" />
          {page && <Sparkline values={recent.map((s) => s.cpuIdle)} />}
          {ctx.size !== 's' && (
            <Row label={m.view.status}>
              <Badge tone={TONE[state]}>{m.view[state]}</Badge>
            </Row>
          )}
          {page && <Stat label={m.view.minimum} value={minimum()} format="percent" />}
          {page && <Stat label={m.view.total} value={latest.memoryTotal} format="bytes" />}
        </Card>
      )
    },
    { access: { role: 'viewer' } },
  )
