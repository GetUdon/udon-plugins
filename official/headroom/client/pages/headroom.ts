// The Headroom page, a Frame: loads the last hour with getHistory, then extends it live from
// headroomChanged. It runs in a sandboxed iframe and reaches udond only through the bridge.
import { context, rpc, subscribe } from '@getudon/plugin/client'
import { getHistory, headroomChanged, type Sample } from '../../shared/contracts'
import { append, memoryPercent, summarize } from '../../shared/history'
import { format, messages, type Messages } from '../../shared/i18n'
import { points } from '../chart'

const GIB = 1024 ** 3
const byId = (id: string) => document.getElementById(id) ?? document.createElement('div')
const set = (id: string, text: string) => {
  byId(id).textContent = text
}

/** Now, lowest and average of `values` as dt/dd pairs, and the chart line. */
function drawSection(
  m: Messages,
  id: string,
  values: number[],
  show: (value: number) => string,
  chart: number[],
) {
  const summary = summarize(values)
  if (!summary) return
  byId(`${id}-figures`).replaceChildren(
    ...(['now', 'lowest', 'average'] as const).map((key) => {
      const pair = document.createElement('div')
      const term = document.createElement('dt')
      const value = document.createElement('dd')
      term.textContent = m.page[key]
      value.textContent = show(summary[key])
      pair.append(term, value)
      return pair
    }),
  )
  byId(`${id}-chart`).querySelector('polyline')?.setAttribute('points', points(chart))
}

// Strings and numbers follow the dashboard's language, which Udon passes in the context.
void context().then(({ locale }) => {
  const m = messages(locale)
  const percent = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'percent',
    maximumFractionDigits: 0,
  })
  // Binary gigabytes labelled GB, as macOS shows memory.
  const gigabytes = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'gigabyte',
    maximumFractionDigits: 1,
  })
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: 'short' })
  document.documentElement.lang = locale
  set('memory-title', m.page.memory)
  set('cpu-title', m.page.cpu)
  byId('memory-chart').setAttribute('aria-label', m.page.memory)
  byId('cpu-chart').setAttribute('aria-label', m.page.cpu)
  set('status', m.page.loading)

  let samples: Sample[] = []
  const draw = () => {
    const first = samples[0]
    if (!first) return
    drawSection(
      m,
      'memory',
      samples.map((s) => s.memoryAvailable),
      (bytes) => gigabytes.format(bytes / GIB),
      samples.map(memoryPercent),
    )
    drawSection(
      m,
      'cpu',
      samples.map((s) => s.cpuIdle),
      (value) => percent.format(value),
      samples.map((s) => s.cpuIdle),
    )
    set('since', format(m.page.since, { time: clock.format(first.at) }))
    set('status', '')
    byId('main').hidden = false
  }

  rpc(getHistory, null).then(
    (history) => {
      samples = history.samples
      draw()
      subscribe(headroomChanged, null, (next) => {
        samples = append(samples, next)
        draw()
      })
    },
    () => {
      set('status', m.page.failed)
    },
  )
})
