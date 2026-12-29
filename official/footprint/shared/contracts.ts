// The one rpc Footprint offers. The server, the View and the tests import it.
import { defineRpc, z } from '@getudon/plugin'

/** Does nothing; the tab's Refresh button calls it, then the dashboard draws the tab again. */
export const refresh = defineRpc('refresh', {
  input: z.null(),
  output: z.null(),
  access: { role: 'viewer' },
})

/** What udond puts in the View's input on a VM's detail page. */
export const tabInput = z.object({ vmId: z.string() })
