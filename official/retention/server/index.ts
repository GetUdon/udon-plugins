// The server's entry: udond starts it when the plugin is first used and stops it when idle.
import { definePlugin } from '@getudon/plugin/server'
import { estimateView } from '../views/estimate'
import { startEstimate } from './estimate'

export default definePlugin((udon) => {
  udon.view(estimateView(startEstimate(udon)))
})
