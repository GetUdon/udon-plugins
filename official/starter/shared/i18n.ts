// The plugin's strings: Views pick them by the caller's locale, Frames by the browser's.
// udond resolves the manifest's %keys% from the same files.
import cs from '../locales/cs.json'
import de from '../locales/de.json'
import en from '../locales/en.json'
import es from '../locales/es.json'
import fr from '../locales/fr.json'
import zh from '../locales/zh.json'

export type Messages = typeof en

export const LOCALES: Record<string, Messages> = { en, zh, es, fr, de, cs }

/** The messages for `locale` (`cs`, `cs-CZ`, `zh_Hans`), English when there are none. */
export function messages(locale: string | undefined): Messages {
  const language = (locale ?? '').toLowerCase().split(/[-_]/)[0] ?? ''
  return LOCALES[language] ?? en
}

/** `template` with each `{{key}}` replaced by `values[key]`. */
export const format = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  )
