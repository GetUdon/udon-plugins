// Headroom's server: samples memory and CPU every few seconds, keeps the last hour, follows
// the admin's minimum, answers getHistory and measure, pushes each sample to headroomChanged
// subscribers and renders the View.
import { definePlugin } from '@getudon/plugin/server'
import { getHistory, headroomChanged, measure, type Sample } from '../shared/contracts'
import { append, INTERVAL_MS, memoryPercent } from '../shared/history'
import { minimumOf } from '../shared/settings'
import { headroomView } from '../views/headroom'
import { readSystem, toSample, type CpuTimes, type Reading } from './system'

export interface HeadroomOptions {
  /** Defaults to the Mac's own numbers. Tests pass a fake. */
  read?: () => Reading
  intervalMs?: number
}

export function createHeadroom({
  read = readSystem,
  intervalMs = INTERVAL_MS,
}: HeadroomOptions = {}) {
  return definePlugin(async (udon) => {
    let history: Sample[] = []
    let cpu: CpuTimes | undefined
    const take = () => {
      const reading = read()
      const next = toSample(reading, cpu)
      cpu = reading.cpu
      history = append(history, next)
      return next
    }
    const latest = take()

    // The current settings, then each change an admin saves.
    let minimum = minimumOf(await udon.host.settings.get())
    const watch = udon.host.settings.watch()
    void (async () => {
      for await (const values of watch) minimum = minimumOf(values)
    })().catch((error: unknown) => {
      udon.log.warn('Stopped following the settings', { error: String(error) })
    })

    udon.handle(getHistory, () => ({ intervalMs, minimumFreePercent: minimum, samples: history }))
    udon.handle(measure, () => {
      const now = history.at(-1) ?? latest
      const availablePercent = Math.floor(memoryPercent(now) * 10) / 10
      return {
        availableBytes: now.memoryAvailable,
        totalBytes: now.memoryTotal,
        availablePercent,
        minimumFreePercent: minimum,
        belowMinimum: availablePercent < minimum,
        cpuIdlePercent: Math.round(now.cpuIdle),
      }
    })
    udon.subscribe(headroomChanged, () => history.at(-1))
    udon.view(
      headroomView(
        () => history,
        () => minimum,
      ),
    )

    const timer = setInterval(() => {
      udon.publish(headroomChanged, take())
    }, intervalMs)
    return () => {
      clearInterval(timer)
      watch.close()
    }
  })
}

export default createHeadroom()
