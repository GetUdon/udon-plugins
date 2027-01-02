// Shared code for the registry scripts: canonical JSON, Ed25519 key ids and signatures, and
// the tree loader with its shape checks. Node 24, node:crypto only, no dependencies. The
// format is the one udond and `udon-plugin` implement; the test vectors live in the Udon
// repository under packages/plugin-sdk/fixtures/trust.

import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

export const MAX_BUNDLE = 64 * 1024 * 1024
const MAX_UNPACKED = 256 * 1024 * 1024

// Canonical JSON, the bytes every signature covers: keys printable ASCII, sorted by code unit;
// no whitespace; strings escaped the way JSON.stringify does (quote, backslash, control
// characters); integers from 0 to 2^53 - 1 only; at most 64 levels deep. Anything else (floats,
// negatives, -0, lone surrogates, other keys) throws, when signing and when verifying.
export function canonical(value, depth = 1) {
  if (depth > 64) throw new Error('nested deeper than 64')
  if (value === null) return 'null'
  if (typeof value === 'string') {
    if (!value.isWellFormed()) throw new Error('a string holds a lone surrogate')
    return JSON.stringify(value)
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) throw new Error(`${value} is not an integer from 0 to 2^53 - 1`)
    return String(value)
  }
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v, depth + 1)).join(',')}]`
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort()
    for (const key of keys) if (!/^[\x20-\x7e]*$/.test(key)) throw new Error(`the key ${JSON.stringify(key)} is not printable ASCII`)
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key], depth + 1)}`).join(',')}}`
  }
  throw new Error(`a ${typeof value} is not allowed in canonical JSON`)
}

// Strict base64url without padding: decoding and encoding again gives the same text.
export function fromBase64url(text, length) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) return null
  const bytes = Buffer.from(text, 'base64url')
  if (bytes.toString('base64url') !== text || (length !== undefined && bytes.length !== length)) return null
  return bytes
}

// The eight small-order points of Ed25519, as y with the sign bit cleared, in every spelling
// that decodes (y and y + p). Verifiers accept such a key, and the identity key verifies any
// message with R = identity and S = 0, so none is a key id. udond, the SDK and the backend
// refuse the same list.
const SMALL_ORDER = new Set([
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0100000000000000000000000000000000000000000000000000000000000000',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
])

/** The public key of a key id such as `ed25519:<base64url>`, or null when it is malformed or a small-order point. */
export function publicKey(keyId) {
  if (typeof keyId !== 'string' || !keyId.startsWith('ed25519:')) return null
  const x = keyId.slice('ed25519:'.length)
  const raw = fromBase64url(x, 32)
  if (!raw) return null
  const y = Buffer.from(raw)
  y[31] &= 0x7f
  if (SMALL_ORDER.has(y.toString('hex'))) return null
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' })
}

/** The key id of an Ed25519 key object (public or private). */
export function keyIdOf(key) {
  return `ed25519:${createPublicKey(key).export({ format: 'jwk' }).x}`
}

/** True when `sig` is a valid Ed25519 signature by `keyId` over the canonical bytes of `value`. */
export function verifySignature(value, keyId, sig) {
  const key = publicKey(keyId)
  const signature = fromBase64url(sig, 64)
  if (!key || !signature) return false
  try {
    return verify(null, Buffer.from(canonical(value), 'utf8'), key, signature)
  } catch {
    return false
  }
}

export const sha256 = (data) => createHash('sha256').update(data).digest('hex')
export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const bytes = (s) => Buffer.byteLength(s, 'utf8')
const hidden = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
export const isSlug = (s) => typeof s === 'string' && bytes(s) <= 63 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)
export const isVersion = (s) => typeof s === 'string' && bytes(s) <= 64 && /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(s)
export const isPluginId = (s) =>
  typeof s === 'string' && bytes(s) <= 253 && !s.startsWith('sh.udon.') &&
  s.split('.').length >= 3 && s.split('.').every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
// A plugin id prefix a publisher owns: two or more labels, outside sh.udon. dev.getudon belongs to
// the getudon publisher.
export const isNamespace = (s) =>
  typeof s === 'string' && bytes(s) <= 200 && s !== 'sh.udon' && !s.startsWith('sh.udon.') &&
  s.split('.').length >= 2 && s.split('.').every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
export const inNamespace = (id, namespace) => id === namespace || id.startsWith(`${namespace}.`)
export const RESERVED = { 'dev.getudon': 'getudon' }
const isText = (s, limit) => typeof s === 'string' && bytes(s) <= limit && s.trim() !== '' && !hidden.test(s)
const isHttps = (s) => {
  if (typeof s !== 'string' || bytes(s) > 2048 || hidden.test(s) || /\s/.test(s)) return false
  try {
    const url = new URL(s)
    return url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}
export const isTimestamp = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s) &&
  !Number.isNaN(Date.parse(s)) && new Date(s).toISOString() === s.replace('Z', '.000Z')
const isDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && isTimestamp(`${s}T00:00:00Z`)

/** Compares two X.Y.Z versions; negative when a is older. */
export function compareVersions(a, b) {
  const [x, y] = [a.split('.').map(BigInt), b.split('.').map(BigInt)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

/** Reads `udon-plugin.json` from a .udonplugin bundle (a gzip ustar archive). */
export function bundleManifest(data) {
  const tar = gunzipSync(data, { maxOutputLength: MAX_UNPACKED })
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512)
    if (header.every((b) => b === 0)) break
    const str = (from, len) => header.subarray(from, from + len).toString('latin1').replace(/\0.*$/s, '')
    const name = str(0, 100)
    const prefix = str(345, 155)
    const size = parseInt(str(124, 12).trim() || '0', 8)
    const path = prefix ? `${prefix}/${name}` : name
    if (path === 'udon-plugin.json' && (str(156, 1) === '0' || str(156, 1) === ''))
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(tar.subarray(at + 512, at + 512 + size)))
    at += 512 + Math.ceil(size / 512) * 512
  }
  throw new Error('the bundle has no udon-plugin.json')
}

const readJSON = (root, rel, report) => {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(root, rel))))
  } catch (error) {
    report(rel, `cannot read valid UTF-8 JSON (${error.message})`)
    return undefined
  }
}

const onlyFields = (where, obj, allowed, required, report) => {
  const extra = Object.keys(obj).filter((k) => !allowed.includes(k))
  if (extra.length) report(where, `remove unsupported fields: ${extra.join(', ')}`)
  const missing = required.filter((k) => !(k in obj))
  if (missing.length) report(where, `add the missing fields: ${missing.join(', ')}`)
  return missing.length === 0
}

const canonicalProblem = (value) => {
  try {
    canonical(value)
    return undefined
  } catch (error) {
    return error.message
  }
}

const entries = (root, rel) => (existsSync(join(root, rel)) ? readdirSync(join(root, rel)).sort() : [])
const isFile = (root, rel) => lstatSync(join(root, rel)).isFile()
const isDir = (root, rel) => lstatSync(join(root, rel)).isDirectory()

/**
 * Loads publishers/, plugins/ and revoked.json from `root` and checks their shape and the links
 * between them. Every problem goes to `report(where, message)`. Returns the loaded tree; items
 * that failed their checks are left out, so callers can keep going and report everything.
 */
export function loadTree(root, report) {
  const publishers = new Map()
  const keyOwner = new Map()
  const namespaceOwner = new Map()
  for (const file of entries(root, 'publishers')) {
    const rel = `publishers/${file}`
    if (!file.endsWith('.json') || !isFile(root, rel)) { report(rel, 'name each publisher <id>.json and commit it as a regular file'); continue }
    const p = readJSON(root, rel, report)
    if (p === undefined) continue
    if (!isObject(p)) { report(rel, 'must be an object'); continue }
    const fields = ['id', 'name', 'verified', 'namespaces', 'keys', 'contact']
    if (!onlyFields(rel, p, fields, fields, report)) continue
    let ok = true
    const fail = (message) => { report(rel, message); ok = false }
    if (!isSlug(p.id)) fail('use a lowercase slug of up to 63 characters as the id')
    else if (`${p.id}.json` !== file) fail(`the file is ${file} but the id is ${p.id}`)
    if (!isText(p.name, 128)) fail('set name to nonblank text within 128 bytes')
    if (typeof p.verified !== 'boolean') fail('verified must be true or false')
    if (!isText(p.contact, 256)) fail('set contact to an email address or link within 256 bytes')
    if (!Array.isArray(p.namespaces) || p.namespaces.length === 0 || !p.namespaces.every(isNamespace))
      fail('list the reverse-DNS prefixes your plugin ids start with in namespaces, such as com.example, outside sh.udon')
    else for (const namespace of p.namespaces) {
      const reserved = Object.entries(RESERVED).find(([prefix]) => inNamespace(namespace, prefix) || inNamespace(prefix, namespace))
      if (reserved && reserved[1] !== p.id) fail(`${namespace} belongs to the ${reserved[1]} publisher`)
      for (const [other, owner] of namespaceOwner)
        if (owner !== p.id && (inNamespace(namespace, other) || inNamespace(other, namespace))) fail(`${namespace} overlaps ${other}, which ${owner} owns`)
    }
    if (!Array.isArray(p.keys) || p.keys.length === 0) fail('list at least one key')
    else for (const [i, k] of p.keys.entries()) {
      const at = `${rel} keys[${i}]`
      if (!isObject(k) || !onlyFields(at, k, ['key', 'added', 'test'], ['key', 'added'], report)) { ok = false; continue }
      if (!publicKey(k.key)) { report(at, 'use a key id of the form ed25519:<base64url of the 32-byte public key>'); ok = false }
      if (!isDate(k.added)) { report(at, 'set added to a date such as 2026-12-29'); ok = false }
      if ('test' in k && k.test !== true) { report(at, 'set test to true for a throwaway test key, or leave it out'); ok = false }
      if (keyOwner.has(k.key)) { report(at, `${k.key} is already listed by ${keyOwner.get(k.key)}`); ok = false }
      keyOwner.set(k.key, p.id)
    }
    if (ok) {
      publishers.set(p.id, p)
      for (const namespace of p.namespaces) namespaceOwner.set(namespace, p.id)
    }
  }

  const plugins = new Map()
  for (const id of entries(root, 'plugins')) {
    const dir = `plugins/${id}`
    if (!isDir(root, dir)) { report(dir, 'put each plugin in plugins/<id>/, without symlinks'); continue }
    if (!isPluginId(id)) { report(dir, 'name the folder after a lowercase reverse-DNS plugin id outside sh.udon'); continue }
    const extra = entries(root, dir).filter((f) => f !== 'plugin.json' && f !== 'releases')
    if (extra.length) report(dir, `remove files other than plugin.json and releases/: ${extra.join(', ')}`)
    if (!existsSync(join(root, dir, 'plugin.json')) || !isFile(root, `${dir}/plugin.json`)) { report(dir, 'add plugin.json as a regular file'); continue }
    const rel = `${dir}/plugin.json`
    const p = readJSON(root, rel, report)
    if (p === undefined) continue
    if (!isObject(p) || !onlyFields(rel, p, ['id', 'publisher', 'name', 'summary', 'homepage'], ['id', 'publisher', 'name', 'summary'], report)) continue
    let ok = true
    const fail = (message) => { report(rel, message); ok = false }
    if (p.id !== id) fail(`the folder is ${id} but the id is ${p.id}`)
    if (!publishers.has(p.publisher)) fail(`publisher ${p.publisher} has no valid file in publishers/`)
    else if (!publishers.get(p.publisher).namespaces.some((namespace) => inNamespace(id, namespace)))
      fail(`${id} is outside the namespaces of ${p.publisher} (${publishers.get(p.publisher).namespaces.join(', ')}); add a namespace to publishers/${p.publisher}.json or pick another id`)
    if (!isText(p.name, 128)) fail('set name to nonblank text within 128 bytes')
    if (!isText(p.summary, 512)) fail('set summary to nonblank text within 512 bytes')
    if ('homepage' in p && !isHttps(p.homepage)) fail('use an https:// link without credentials for homepage')
    const releases = []
    for (const file of entries(root, `${dir}/releases`)) {
      const rrel = `${dir}/releases/${file}`
      const version = file.replace(/\.json$/, '')
      if (!file.endsWith('.json') || !isVersion(version) || !isFile(root, rrel)) { report(rrel, 'name each release <version>.json, such as 2.0.0.json, and commit it as a regular file'); continue }
      const r = readJSON(root, rrel, report)
      if (r === undefined) continue
      const keys = ['version', 'url', 'size', 'digest', 'published', 'attestation', 'permissions', 'requirements']
      if (!isObject(r) || !onlyFields(rrel, r, keys, keys, report)) continue
      let rok = true
      const rfail = (message) => { report(rrel, message); rok = false }
      if (r.version !== version) rfail(`the file is ${file} but the version is ${r.version}`)
      if (!isHttps(r.url)) rfail('use an https:// download link without credentials for url')
      if (!Number.isSafeInteger(r.size) || r.size < 1 || r.size > MAX_BUNDLE) rfail(`set size to the bundle's byte count, at most ${MAX_BUNDLE}`)
      if (typeof r.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(r.digest)) rfail('set digest to sha256: and the lowercase hex of the bundle')
      if (!isTimestamp(r.published)) rfail('set published to a UTC time such as 2026-12-29T12:00:00Z')
      if (!isObject(r.permissions) || Object.keys(r.permissions).some((k) => !['required', 'optional', 'network', 'folders', 'rationale'].includes(k)))
        rfail("set permissions to the manifest's permissions object, or {} when it has none")
      if (!isObject(r.requirements) || Object.keys(r.requirements).some((k) => !['udon', 'app', 'runtime'].includes(k)))
        rfail("set requirements to the manifest's requirements object, or {} when it has none")
      const problem = canonicalProblem(r)
      if (problem) rfail(`cannot be written as canonical JSON: ${problem}`)
      const a = r.attestation
      if (!isObject(a) || !onlyFields(`${rrel} attestation`, a, ['statement', 'sig'], ['statement', 'sig'], report) || !isObject(a.statement))
        rfail('set attestation to the {"statement", "sig"} envelope from <bundle>.sig.json')
      if (rok) releases.push({ rel: rrel, release: r })
    }
    releases.sort((a, b) => compareVersions(b.release.version, a.release.version))
    if (ok) plugins.set(id, { rel, plugin: p, releases })
  }

  const revoked = { releases: [], publishers: [], keys: [] }
  if (!existsSync(join(root, 'revoked.json'))) report('revoked.json', 'the file is missing')
  else {
    const r = readJSON(root, 'revoked.json', report)
    if (r !== undefined && !isObject(r)) report('revoked.json', 'must be an object with releases, publishers and keys')
    else if (r !== undefined && onlyFields('revoked.json', r, ['releases', 'publishers', 'keys'], ['releases', 'publishers', 'keys'], report)) {
      const lists = [
        ['releases', ['id', 'version', 'reason'], (e) => `${e.id}@${e.version}`, (e, at) => {
          const plugin = plugins.get(e.id)
          if (!plugin?.releases.some((x) => x.release.version === e.version)) report(at, `${e.id} ${e.version} is not a release in this registry`)
        }],
        ['publishers', ['id', 'reason'], (e) => e.id, (e, at) => {
          if (!publishers.has(e.id)) report(at, `${e.id} is not a publisher in this registry`)
        }],
        ['keys', ['key', 'reason'], (e) => e.key, (e, at) => {
          if (!publicKey(e.key)) report(at, 'use a key id of the form ed25519:<base64url>')
        }],
      ]
      for (const [list, fields, name, check] of lists) {
        if (!Array.isArray(r[list])) { report('revoked.json', `${list} must be an array`); continue }
        const seen = new Set()
        for (const [i, e] of r[list].entries()) {
          const at = `revoked.json ${list}[${i}]`
          if (!isObject(e) || !onlyFields(at, e, fields, fields, report)) continue
          if (!isText(e.reason, 512)) report(at, 'give a reason within 512 bytes')
          if (seen.has(name(e))) report(at, `${name(e)} is listed more than once`)
          seen.add(name(e))
          check(e, at)
          revoked[list].push(e)
        }
      }
    }
  }
  return { publishers, plugins, revoked, keyOwner }
}

/** The keys marked `"test": true`: throwaway keys that the index build refuses to vouch for. */
export const testKeys = (tree) =>
  [...tree.publishers.values()].flatMap((p) => p.keys.filter((k) => k.test === true).map((k) => ({ publisher: p.id, key: k.key })))

/** Why a release is revoked, or undefined. */
export function revocation(tree, pluginId, version, publisher, key) {
  const { revoked } = tree
  return revoked.releases.find((e) => e.id === pluginId && e.version === version)?.reason ??
    revoked.publishers.find((e) => e.id === publisher)?.reason ??
    revoked.keys.find((e) => e.key === key)?.reason
}

/**
 * Checks a release's attestation: the statement names this plugin, version, digest, size and
 * publisher, its key is listed for that publisher, and the signature verifies. Returns the
 * problems (empty when it holds).
 */
export function attestationProblems(tree, plugin, release) {
  const { statement, sig } = release.attestation
  const publisher = tree.publishers.get(plugin.publisher)
  const expected = {
    v: 1, kind: 'udon-plugin-release', id: plugin.id, version: release.version,
    digest: release.digest, size: release.size, publisher: plugin.publisher,
  }
  const problems = []
  const fields = Object.keys(statement).sort().join(',')
  if (fields !== 'digest,id,key,kind,publisher,size,v,version') problems.push(`the statement must hold exactly v, kind, id, version, digest, size, publisher and key, not ${fields}`)
  for (const [field, value] of Object.entries(expected))
    if (statement[field] !== value) problems.push(`the statement's ${field} is ${JSON.stringify(statement[field])}, expected ${JSON.stringify(value)}`)
  if (!publisher?.keys.some((k) => k.key === statement.key)) problems.push(`the key ${statement.key} is not listed for publisher ${plugin.publisher}`)
  else if (!verifySignature(statement, statement.key, sig)) problems.push('the signature does not verify')
  return problems
}
