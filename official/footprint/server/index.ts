// The server's entry: udond starts it when someone opens the tab and stops it when idle.
import { definePlugin } from '@getudon/plugin/server'
import { refresh } from '../shared/contracts'
import { usageView } from '../views/usage'

export default definePlugin((udon) => {
  udon.handle(refresh, () => null)
  udon.view(usageView)
})
