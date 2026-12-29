// The App Store template: what udond reads from the manifest, in every language.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { localize, parseManifest } from '@getudon/plugin'
import { describe, expect, it } from 'vitest'
import { LOCALES } from '../shared/i18n'

const raw: unknown = JSON.parse(
  readFileSync(join(import.meta.dirname, '../udon-plugin.json'), 'utf8'),
)

describe('the manifest', () => {
  const parsed = parseManifest(raw)
  if (!parsed.success) throw new Error(JSON.stringify(parsed.issues))
  const { manifest } = parsed

  it('has no server and adds one App Store template', () => {
    expect(manifest.server).toBeUndefined()
    expect(manifest.permissions).toBeUndefined()
    expect(Object.keys(manifest.contributes ?? {})).toEqual(['catalogTemplates'])
    expect(manifest.contributes?.catalogTemplates?.map((entry) => entry.template)).toEqual([
      {
        image: 'docker.io/library/nginx:alpine',
        command: ['nginx', '-g', 'daemon off;'],
        ports: [{ container: 80, host: 18081, proto: 'tcp', label: '%templates.welcome.port%' }],
      },
    ])
  })

  it.each(Object.keys(LOCALES))('reads in %s with the port in the description', (language) => {
    const entry = manifest.contributes?.catalogTemplates?.[0]
    if (!entry) throw new Error('no template')
    const text = (value: string) => localize(value, LOCALES, language)
    expect(text(entry.title)).toBe(LOCALES[language]?.templates.welcome.title)
    expect(text(entry.description)).toContain('18081')
    expect(text(manifest.name)).toBe('Web Server Example')
  })
})
