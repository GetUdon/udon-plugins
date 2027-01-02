// The estimate, and each person's last one, so the page can show it after the form is sent.
import type { Udon } from '@getudon/plugin/server'
import { estimate, type EstimateInput } from '../shared/contracts'

export interface Estimate extends EstimateInput {
  retentionDays: number
}

/** How many people's last estimates the server remembers; the oldest goes first. */
export const REMEMBERED = 256

export const retentionDays = ({ budgetMiB, dailyMiB }: EstimateInput) =>
  Math.floor(budgetMiB / dailyMiB)

/** Registers the rpc; returns a function that reads a user's last estimate. */
export function startEstimate(udon: Udon) {
  const last = new Map<string, Estimate>()
  udon.handle(estimate, (input, ctx) => {
    const result = { retentionDays: retentionDays(input) }
    last.delete(ctx.caller.userId)
    last.set(ctx.caller.userId, { ...input, ...result })
    if (last.size > REMEMBERED) last.delete(last.keys().next().value ?? '')
    return result
  })
  return (userId: string) => last.get(userId)
}
