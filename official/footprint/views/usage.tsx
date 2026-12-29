/** @jsxImportSource @getudon/plugin/view */
// The Resource use tab on a VM's detail page: what the VM was given beside what it takes on the
// Mac right now. It reads the VM through udond for the user who opened the tab, on every draw.
import { PluginError, type ViewNode } from '@getudon/plugin'
import type { VM } from '@getudon/plugin/server'
import { Badge, Button, Card, Progress, Row, Stat, defineView } from '@getudon/plugin/view'
import { tabInput } from '../shared/contracts'
import { messages, type Messages } from '../shared/i18n'

/** What host.vms.stats answers: CPU in cores busy and resident memory while it runs. */
export interface Stats {
  state: string
  cpu: number | null
  memoryBytes: number | null
  diskUsedBytes: number
}

const fraction = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : 0)

/** The tab for one VM, from its configuration and a fresh reading. */
export function footprint(m: Messages, vm: VM, stats: Stats): ViewNode {
  const state =
    stats.state in m.states ? m.states[stats.state as keyof Messages['states']] : stats.state
  return (
    <Card title={m.view.title}>
      <Row label={m.view.state}>
        <Badge tone={stats.state === 'running' ? 'ok' : 'muted'}>{state}</Badge>
      </Row>
      <Stat label={m.view.cpus} value={vm.cpus} format="number" />
      {stats.cpu !== null && (
        <Stat label={m.view.cpu} value={Math.round(stats.cpu * 100) / 100} format="number" />
      )}
      <Stat label={m.view.memory} value={vm.memoryBytes} format="bytes" />
      {stats.memoryBytes !== null && (
        <Stat label={m.view.resident} value={stats.memoryBytes} format="bytes" />
      )}
      {stats.memoryBytes !== null && (
        <Progress value={fraction(stats.memoryBytes, vm.memoryBytes)} />
      )}
      <Stat label={m.view.disk} value={vm.diskBytes} format="bytes" />
      <Stat label={m.view.diskUsed} value={stats.diskUsedBytes} format="bytes" />
      <Progress value={fraction(stats.diskUsedBytes, vm.diskBytes)} />
      <Button action={{ rpc: 'refresh', then: 'refresh' }}>{m.view.refresh}</Button>
    </Card>
  )
}

export const usageView = defineView(
  'usage',
  async (ctx) => {
    const input = tabInput.safeParse(ctx.input)
    if (!input.success) throw new PluginError('bad_input', 'Open this tab from a VM.')
    const { vmId } = input.data
    const [vm, stats] = await Promise.all([ctx.host.vms.get(vmId), ctx.host.vms.stats(vmId)])
    return footprint(messages(ctx.caller.locale), vm, stats)
  },
  { access: { role: 'viewer' } },
)
