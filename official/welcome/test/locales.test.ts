// Every language has every string English has, with the same {{placeholders}}.
import { describe, expect, it } from 'vitest'
import { LOCALES, messages } from '../shared/i18n'

/** Each dotted key in `table`, with the placeholders its string uses. */
function strings(table: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof table === 'string') {
    out.set(prefix, [...table.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).join(','))
  } else if (typeof table === 'object' && table !== null) {
    for (const [key, value] of Object.entries(table))
      for (const entry of strings(value, prefix ? `${prefix}.${key}` : key)) out.set(...entry)
  }
  return out
}

describe('locales', () => {
  const english = strings(LOCALES.en)

  it.each(Object.keys(LOCALES))('%s matches English', (language) => {
    expect(strings(LOCALES[language])).toEqual(english)
  })

  it('falls back to English', () => {
    expect(messages('cs-CZ')).toBe(LOCALES.cs)
    expect(messages('pt-BR')).toBe(LOCALES.en)
    expect(messages(undefined)).toBe(LOCALES.en)
  })
})
