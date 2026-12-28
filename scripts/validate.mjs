#!/usr/bin/env node
// Checks registry.json and every package under plugins/ against the rules the
// Udon daemon applies when it reviews a package (plugin API 1). Node 20+, no
// dependencies. Run from anywhere: node scripts/validate.mjs
//
// When GITHUB_BASE_REF is set (pull requests), it also fails if a package file
// that exists on the base branch was changed or deleted.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const RAW_BASE = 'https://raw.githubusercontent.com/GetUdon/udon-plugins/main/'
const MAX_PACKAGE = 512 * 1024
const MAX_SOURCE = 256 * 1024
const ENTRY_CAPABILITIES = {
  page: 'ui.page', widget: 'ui.widget', endpoint: 'api.endpoint', tool: 'ai.tool',
  template: 'catalog.template', vmTab: 'ui.vmTab',
}

const problems = []
const report = (where, message) => problems.push(`${where}: ${message}`)

// Helpers mirroring PluginManifest.swift.
const bytes = (s) => Buffer.byteLength(s, 'utf8')
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const hiddenControls = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const hasHiddenControls = (s, allowLineBreaks = false) =>
  hiddenControls.test(allowLineBreaks ? s.replace(/[\t\n\r]/g, '') : s)
const isSlug = (s) => bytes(s) <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)
const isVersion = (s) => typeof s === 'string' && bytes(s) <= 64 && /^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$/.test(s)
const compareVersions = (a, b) => {
  const [x, y] = [a.split('.'), b.split('.')]
  for (let i = 0; i < 3; i++) {
    if (x[i].length !== y[i].length) return x[i].length - y[i].length
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  }
  return 0
}
const isPluginId = (s) => {
  if (typeof s !== 'string' || bytes(s) > 253 || s.startsWith('sh.udon.')) return false
  const labels = s.split('.')
  return labels.length >= 3 && labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
}
const text = (where, value, field, limit = 128) => {
  if (typeof value !== 'string' || bytes(value) > limit || value.trim() === '' || hasHiddenControls(value))
    report(where, `set ${field} to nonblank text within ${limit} bytes without hidden controls`)
}

// Decoding: the daemon rejects a package whose required fields are missing or mistyped.
const want = (where, obj, key, type, optional = false) => {
  const v = obj[key]
  if (v === undefined || (v === null && optional)) {
    if (!optional) report(where, `add the missing field '${key}'`)
    return false
  }
  const ok = type === 'array' ? Array.isArray(v) : type === 'object' ? isObject(v)
    : type === 'integer' ? Number.isInteger(v) : typeof v === type
  if (!ok) report(where, `'${key}' must be ${type === 'integer' || type === 'array' || type === 'object' ? 'an' : 'a'} ${type}`)
  return ok
}
const onlyFields = (where, obj, allowed, what) => {
  const extra = Object.keys(obj).filter((k) => !allowed.includes(k))
  if (extra.length) report(where, `remove unsupported fields from the ${what}: ${extra.join(', ')}`)
}

function checkRange(where, range, field) {
  if (!isObject(range)) return report(where, `${field} must be an object with minimum and optional before`)
  if (!want(where, range, 'minimum', 'string')) return
  if (range.before !== undefined && range.before !== null && !want(where, range, 'before', 'string')) return
  if (!isVersion(range.minimum)) return report(where, `use a stable X.Y.Z minimum version for ${field}`)
  if (range.before != null && (!isVersion(range.before) || compareVersions(range.minimum, range.before) >= 0))
    report(where, `set the before version for ${field} to a stable X.Y.Z above the minimum`)
}

function checkRepository(where, repo) {
  const authority = repo.match(/^[^:]*:\/\/([^/?#]*)/)?.[1] ?? ''
  let url
  try { url = new URL(repo) } catch { url = null }
  const port = url?.port ? Number(url.port) : null
  if (bytes(repo) > 2048 || hasHiddenControls(repo) || /\s/.test(repo) ||
      !/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(repo) || !url ||
      url.protocol !== 'https:' || !url.hostname || authority.includes('%') || authority.includes('@') ||
      repo.includes('?') || repo.includes('#') || (port !== null && (port < 1 || port > 65535)))
    report(where, 'use an HTTPS repository URL within 2048 bytes without credentials, query strings or fragments')
}

function isTaggedImage(image) {
  if (bytes(image) > 384) return false
  const colon = image.lastIndexOf(':')
  if (colon < 0) return false
  let name = image.slice(0, colon)
  const tag = image.slice(colon + 1)
  if (bytes(name) > 255 || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(tag)) return false
  const slash = name.indexOf('/')
  if (slash >= 0) {
    const first = name.slice(0, slash)
    if (first.includes('.') || first.includes(':') || first === 'localhost' || first !== first.toLowerCase()) {
      const m = first.match(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*(?::([0-9]{1,5}))?$/)
      if (!m || (m[1] !== undefined && !(Number(m[1]) > 0 && Number(m[1]) <= 65535))) return false
      name = name.slice(slash + 1)
    }
  }
  return name !== '' && name.split('/').every((part) => /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/.test(part))
}

function checkTemplate(where, t) {
  if (!isObject(t)) return report(where, 'template must be an object')
  onlyFields(where, t, ['image', 'command', 'ports', 'env'], 'template')
  if (!want(where, t, 'image', 'string')) return
  if (!isTaggedImage(t.image)) report(where, 'use a container image with an explicit tag, such as nginx:1.28')
  const command = t.command ?? []
  const ports = t.ports ?? []
  const env = t.env ?? []
  if (!Array.isArray(command) || !Array.isArray(ports) || !Array.isArray(env))
    return report(where, 'command, ports and env must be arrays')
  if (command.length > 32 || ports.length > 16 || env.length > 32)
    report(where, 'declare at most 32 command arguments, 16 ports and 32 environment variables per template')
  const literal = (value, field) => {
    if (typeof value !== 'string') return report(where, `${field} must be a string`)
    if (bytes(value) > 1024 || hasHiddenControls(value))
      report(where, `keep each template ${field} within 1024 bytes and remove hidden controls`)
    if (value.includes('${') || value.includes('{{')) report(where, `use literal text for ${field}; remove placeholders`)
  }
  const label = (value, field, limit) => {
    text(where, value, field, limit)
    if (typeof value === 'string' && (value.includes('${') || value.includes('{{')))
      report(where, `use literal text for ${field}; remove placeholders`)
  }
  command.forEach((arg) => literal(arg, 'command argument'))
  const published = new Set()
  for (const [i, port] of ports.entries()) {
    const at = `${where} port ${i}`
    if (!isObject(port)) { report(at, 'must be an object'); continue }
    onlyFields(at, port, ['container', 'host', 'proto', 'label'], 'template port')
    if (!want(at, port, 'container', 'integer') | !want(at, port, 'host', 'integer') | !want(at, port, 'proto', 'string')) continue
    if (port.container < 1 || port.container > 65535 || port.host < 1024 || port.host > 65535 ||
        (port.proto !== 'tcp' && port.proto !== 'udp'))
      report(at, 'use tcp or udp, container ports from 1 to 65535 and host ports from 1024 to 65535')
    const key = `${port.host}/${port.proto}`
    if (published.has(key)) report(at, 'publish each host port and protocol combination once per template')
    published.add(key)
    if (port.label != null && want(at, port, 'label', 'string', true)) label(port.label, 'template port label', 128)
  }
  const keys = new Set()
  for (const [i, v] of env.entries()) {
    const at = `${where} env ${i}`
    if (!isObject(v)) { report(at, 'must be an object'); continue }
    onlyFields(at, v, ['key', 'value', 'required', 'secret', 'help'], 'template env')
    if (!want(at, v, 'key', 'string') | !want(at, v, 'value', 'string') |
        !want(at, v, 'required', 'boolean') | !want(at, v, 'secret', 'boolean')) continue
    if (bytes(v.key) > 64 || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(v.key))
      report(at, 'use an environment key of up to 64 ASCII letters, digits or underscores, starting with a letter or underscore')
    if (keys.has(v.key)) report(at, `environment key ${v.key} appears more than once`)
    keys.add(v.key)
    if (v.secret && v.value !== '') report(at, `leave the default value for secret key ${v.key} empty`)
    literal(v.value, `environment value for ${v.key}`)
    if (v.help != null && want(at, v, 'help', 'string', true)) label(v.help, `environment help for ${v.key}`, 512)
  }
}

function checkManifest(where, m) {
  if (!isObject(m)) return report(where, 'manifest must be an object')
  const strings = ['id', 'name', 'description', 'author', 'version', 'license', 'repository', 'icon']
  let decoded = want(where, m, 'apiVersion', 'integer')
  for (const key of strings) decoded = want(where, m, key, 'string') && decoded
  for (const [key, type] of [['requiresUdon', 'object'], ['dependencies', 'object'], ['capabilities', 'array'],
    ['entryPoints', 'array'], ['configuration', 'array']]) decoded = want(where, m, key, type) && decoded
  if (!decoded) return

  if (m.apiVersion !== 1) report(where, 'use plugin API version 1')
  if (!isPluginId(m.id)) report(where, 'use a lowercase reverse-DNS plugin ID of at least three labels outside sh.udon')
  if (!isVersion(m.version)) report(where, 'use the stable X.Y.Z format for the plugin version')
  checkRange(where, m.requiresUdon, 'requiresUdon')
  text(where, m.name, 'name')
  text(where, m.description, 'description', 2048)
  text(where, m.author, 'author')
  text(where, m.license, 'license')
  if (bytes(m.icon) > 64 || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(m.icon))
    report(where, 'use a lowercase glyph name for the icon, with up to 64 characters')
  checkRepository(where, m.repository)

  // Entry points and capabilities.
  if (m.entryPoints.length < 1 || m.entryPoints.length > 32) report(where, 'declare between one and 32 entry points')
  const ids = new Set()
  const required = new Set()
  for (const [i, entry] of m.entryPoints.entries()) {
    const at = `${where} entryPoints[${i}]`
    if (!isObject(entry)) { report(at, 'must be an object'); continue }
    if (!want(at, entry, 'kind', 'string')) continue
    if (entry.kind === 'template') onlyFields(at, entry, ['kind', 'id', 'title', 'description', 'template'], 'template entry point')
    else if ('template' in entry) report(at, 'use the template object only on template entry points')
    if (entry.kind === 'vmTab') onlyFields(at, entry, ['kind', 'id', 'title', 'description'], 'vmTab entry point')
    if (!want(at, entry, 'id', 'string') | !want(at, entry, 'title', 'string') | !want(at, entry, 'description', 'string')) continue
    const capability = ENTRY_CAPABILITIES[entry.kind]
    if (!capability) { report(at, 'use page, widget, endpoint, tool, template or vmTab as the kind'); continue }
    if (!isSlug(entry.id)) report(at, 'use a lowercase slug with up to 64 characters as the entry ID')
    if (ids.has(entry.id)) report(at, `entry point ID ${entry.id} appears more than once`)
    ids.add(entry.id)
    text(at, entry.title, 'title')
    text(at, entry.description, 'description', 2048)
    if (entry.kind === 'template') {
      if (entry.template == null) report(at, 'provide a template object')
      else checkTemplate(at, entry.template)
    }
    required.add(capability)
  }
  const limit = Object.keys(ENTRY_CAPABILITIES).length + 1
  const declared = new Set(m.capabilities)
  if (m.capabilities.length > limit) report(where, `declare at most ${limit} capabilities`)
  if (declared.size !== m.capabilities.length) report(where, 'declare each capability only once')
  declared.delete('server.metrics')
  if (!isDeepStrictEqual([...declared].sort(), [...required].sort()))
    report(where, `the entry points require exactly ${[...required].sort().join(', ')}; add server.metrics only if needed`)

  // Configuration.
  if (m.configuration.length > 32) report(where, 'declare at most 32 configuration fields')
  const keys = new Set()
  const defaults = {}
  for (const [i, field] of m.configuration.entries()) {
    const at = `${where} configuration[${i}]`
    if (!isObject(field)) { report(at, 'must be an object'); continue }
    if (!want(at, field, 'key', 'string') | !want(at, field, 'label', 'string') | !want(at, field, 'required', 'boolean')) continue
    if (field.defaultValue != null && !want(at, field, 'defaultValue', 'string', true)) continue
    if (!isSlug(field.key)) report(at, 'use a lowercase slug with up to 64 characters as the key')
    if (keys.has(field.key)) report(at, `configuration key ${field.key} appears more than once`)
    keys.add(field.key)
    text(at, field.label, `label for ${field.key}`)
    if (field.defaultValue != null) {
      const v = field.defaultValue
      if (bytes(v) > 4096 || hasHiddenControls(v)) report(at, 'keep the default within 4096 bytes without hidden controls')
      if (field.required && v.trim() === '') report(at, `set a nonblank default for required field ${field.key}`)
      defaults[field.key] = v
    }
  }
  if (bytes(JSON.stringify(defaults)) > 24 * 1024) report(where, 'keep the encoded configuration defaults within 24 KiB')

  // Dependencies.
  const deps = Object.entries(m.dependencies)
  if (deps.length > 32) report(where, 'declare at most 32 dependencies')
  for (const [id, range] of deps) {
    if (!isPluginId(id)) report(where, `use a lowercase reverse-DNS ID for dependency ${id}`)
    checkRange(where, range, `dependency ${id}`)
  }
}

// Package files: plugins/<id>/<version>.json
const packages = new Map()
function checkPackage(rel) {
  const data = readFileSync(join(root, rel))
  const sha256 = createHash('sha256').update(data).digest('hex')
  if (data.length > MAX_PACKAGE) return report(rel, `the package is ${data.length} bytes; the limit is 512 KiB (${MAX_PACKAGE} bytes)`)
  if (data.includes(0)) return report(rel, 'remove NUL bytes; the package must be UTF-8 JSON')
  let pkg
  try {
    pkg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
  } catch (error) {
    return report(rel, `the package must be valid UTF-8 JSON (${error.message})`)
  }
  packages.set(rel, { pkg, sha256 })
  if (!isObject(pkg)) return report(rel, 'the package must be a JSON object with manifest and source')
  if (want(rel, pkg, 'source', 'string')) {
    if (bytes(pkg.source) > MAX_SOURCE || pkg.source.trim() === '' || hasHiddenControls(pkg.source, true))
      report(rel, 'provide nonblank source within 256 KiB without hidden controls')
  }
  if (!want(rel, pkg, 'manifest', 'object')) return
  checkManifest(rel, pkg.manifest)
  const [, id, file] = rel.split('/')
  if (pkg.manifest.id !== id) report(rel, `the folder is ${id} but manifest.id is ${pkg.manifest.id}`)
  if (`${pkg.manifest.version}.json` !== file) report(rel, `the file is ${file} but manifest.version is ${pkg.manifest.version}`)
}

const pluginsDir = join(root, 'plugins')
if (!existsSync(pluginsDir)) report('plugins/', 'the folder is missing')
else for (const id of readdirSync(pluginsDir)) {
  const dir = `plugins/${id}`
  // raw.githubusercontent.com serves a symlink's target path, never the target's bytes.
  if (!lstatSync(join(root, dir)).isDirectory()) { report(dir, 'put packages in plugins/<id>/<version>.json, without symlinks'); continue }
  if (!isPluginId(id)) report(dir, 'name the folder after a valid plugin ID')
  for (const file of readdirSync(join(root, dir))) {
    const rel = `${dir}/${file}`
    if (!isVersion(file.replace(/\.json$/, '')) || !file.endsWith('.json') || !lstatSync(join(root, rel)).isFile())
      report(rel, 'name each package <version>.json, such as 1.2.0.json, and commit it as a regular file')
    else checkPackage(rel)
  }
}

// Registry.
let registry
try {
  registry = JSON.parse(readFileSync(join(root, 'registry.json'), 'utf8'))
} catch (error) {
  report('registry.json', `cannot read valid JSON (${error.message})`)
}
if (registry !== undefined) {
  if (!isObject(registry)) report('registry.json', 'must be an object with schemaVersion and plugins')
  else {
    onlyFields('registry.json', registry, ['schemaVersion', 'plugins'], 'registry')
    if (registry.schemaVersion !== 1) report('registry.json', 'set schemaVersion to the number 1')
    if (!Array.isArray(registry.plugins)) report('registry.json', 'plugins must be an array')
  }
  const listed = new Set()
  const ids = new Set()
  for (const [i, item] of (Array.isArray(registry?.plugins) ? registry.plugins : []).entries()) {
    const at = `registry.json plugins[${i}]`
    if (!isObject(item)) { report(at, 'must be an object'); continue }
    onlyFields(at, item, ['category', 'package', 'guide', 'manifest', 'sha256', 'installUrl'], 'registry item')
    let ok = true
    for (const key of ['category', 'package', 'guide', 'sha256', 'installUrl']) ok = want(at, item, key, 'string') && ok
    ok = want(at, item, 'manifest', 'object') && ok
    if (!ok) continue
    text(at, item.category, 'category')
    if (!/^https:\/\/[^\s/?#]+\/\S*$/.test(item.guide)) report(at, 'guide must be an absolute https:// link')
    if (!/^plugins\/[^/]+\/[^/]+\.json$/.test(item.package)) { report(at, 'package must be a relative path plugins/<id>/<version>.json'); continue }
    if (listed.has(item.package)) report(at, `${item.package} is listed more than once`)
    listed.add(item.package)
    const found = packages.get(item.package)
    if (!existsSync(join(root, item.package))) { report(at, `${item.package} does not exist`); continue }
    if (!found) { report(at, `${item.package} failed the package checks above`); continue }
    if (ids.has(found.pkg?.manifest?.id)) report(at, `${found.pkg.manifest.id} is listed more than once; list only its latest version`)
    ids.add(found.pkg?.manifest?.id)
    if (!isDeepStrictEqual(item.manifest, found.pkg?.manifest)) report(at, `manifest differs from the one in ${item.package}`)
    if (item.sha256 !== found.sha256) report(at, `sha256 is ${item.sha256} but ${item.package} hashes to ${found.sha256}`)
    const expected = `${RAW_BASE}${item.package}#sha256=${found.sha256}`
    if (item.installUrl !== expected) report(at, `installUrl must be ${expected}`)
  }
}

// Published versions never change. Compare with the base branch of a pull request.
const baseRef = process.env.GITHUB_BASE_REF
if (baseRef) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    let base
    for (const ref of [`origin/${baseRef}`, baseRef]) {
      try { base = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).trim(); break } catch { /* try the next */ }
    }
    if (!base) throw new Error(`cannot find ${baseRef} or origin/${baseRef}`)
    const mergeBase = git('merge-base', base, 'HEAD').trim()
    for (const line of git('ls-tree', '-r', mergeBase, '--', 'plugins').split('\n').filter(Boolean)) {
      const [meta, path] = line.split('\t')
      if (!/^plugins\/[^/]+\/[^/]+\.json$/.test(path)) continue
      const blob = meta.split(' ')[2]
      if (!existsSync(join(root, path))) report(path, `published on ${baseRef}; do not delete a published version`)
      else if (git('hash-object', '--', path).trim() !== blob)
        report(path, `published on ${baseRef}; add a new version file instead of editing this one`)
    }
  } catch (error) {
    report('git', `cannot compare with ${baseRef}; check out with full history (${error.message.trim()})`)
  }
}

if (problems.length) {
  for (const problem of problems) console.error(`error: ${problem}`)
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} found.`)
  process.exit(1)
}
console.log(`OK: ${packages.size} package${packages.size === 1 ? '' : 's'} and registry.json passed${baseRef ? `; no published version changed since ${baseRef}` : ''}.`)
