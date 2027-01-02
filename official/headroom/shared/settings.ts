// The admin's settings, drawn by Udon on the plugin's settings card and checked by udond.
import { defineSettings, field } from '@getudon/plugin'

/** Memory available, in percent, below which Headroom reports memory as low. */
export const DEFAULT_MINIMUM = 20

export const settings = defineSettings({
  minimumFreePercent: field.number({
    label: '%settings.minimum%',
    note: '%settings.minimumNote%',
    default: DEFAULT_MINIMUM,
    min: 1,
    max: 100,
  }),
})

/** The minimum from the saved settings: a whole percent from 1 to 100, or the default. */
export function minimumOf(values: Record<string, unknown>): number {
  const value = values.minimumFreePercent
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 100
    ? (value as number)
    : DEFAULT_MINIMUM
}
