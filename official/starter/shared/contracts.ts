// The rpcs and the subscription the server offers. The server, Views, Frames and tests all
// import these, and `udon-plugin build` exports them as JSON Schema for udond.
import { defineRpc, defineSubscription, z } from '@getudon/plugin'

/** The longest reminder, in characters. */
export const MAX_NOTE = 500

/** The reminder everyone on the Mac sees. Empty until someone writes one. */
export const note = z.object({ text: z.string().max(MAX_NOTE) })
export type Note = z.infer<typeof note>

/** The reminder as it stands. Anyone signed in may read it. */
export const getNote = defineRpc('getNote', {
  input: z.object({}),
  output: note,
  access: { role: 'viewer' },
})

/** Replaces the reminder; empty text clears it. Operators and admins only. */
export const setNote = defineRpc('setNote', {
  input: z.object({ text: z.string().max(MAX_NOTE) }),
  output: note,
  access: { role: 'operator' },
})

/** Every change to the reminder. */
export const noteChanged = defineSubscription('noteChanged', {
  input: z.null(),
  output: note,
  access: { role: 'viewer' },
})
