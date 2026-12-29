// Tests for the registry scripts: key ids, namespaces and the index serial. Node 24, node:test,
// no dependencies. Every key here is generated for the run.
//
//   node --test scripts/

import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { keyIdOf, loadTree, publicKey } from './trust.mjs'

const scripts = dirname(fileURLToPath(import.meta.url))

// The 14 encodings of the eight small-order points, as in the Udon repository's
// packages/plugin-sdk/fixtures/trust/vectors.json (smallOrderKeys).
const SMALL_ORDER_KEYS = [
  'ed25519:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'ed25519:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA',
  'ed25519:AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'ed25519:AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA',
  'ed25519:JuiVj8KyJ7BFw_SJ8u-Y8NXfrAXTxjM5sTgCiG1T_AU',
  'ed25519:JuiVj8KyJ7BFw_SJ8u-Y8NXfrAXTxjM5sTgCiG1T_IU',
  'ed25519:xxdqcD1N2E-6PAt2DRBnDyogU_osOczGTsf9d5KsA3o',
  'ed25519:xxdqcD1N2E-6PAt2DRBnDyogU_osOczGTsf9d5KsA_o',
  'ed25519:7P_______________________________________38',
  'ed25519:7P________________________________________8',
  'ed25519:7f_______________________________________38',
  'ed25519:7f________________________________________8',
  'ed25519:7v_______________________________________38',
  'ed25519:7v________________________________________8',
]

const newKey = () => keyIdOf(generateKeyPairSync('ed25519').privateKey)

/** A tree in a temporary folder: publishers by id, plugins by id, an empty revoked.json. */
function tree({ publishers = {}, plugins = {} }) {
  const root = mkdtempSync(join(tmpdir(), 'registry-test-'))
  const write = (rel, value) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), `${JSON.stringify(value, null, 2)}\n`)
  }
  for (const [id, fields] of Object.entries(publishers))
    write(`publishers/${id}.json`, {
      id,
      name: id,
      verified: false,
      namespaces: [`com.${id}`],
      keys: [{ key: newKey(), added: '2026-12-29' }],
      contact: `${id}@example.com`,
      ...fields,
    })
  for (const [id, publisher] of Object.entries(plugins))
    write(`plugins/${id}/plugin.json`, { id, publisher, name: id, summary: 'A test plugin.' })
  write('revoked.json', { releases: [], publishers: [], keys: [] })
  return root
}

function problems(root) {
  const found = []
  loadTree(root, (where, message) => found.push(`${where}: ${message}`))
  rmSync(root, { recursive: true, force: true })
  return found
}

test('no small-order point is a key id', () => {
  for (const id of SMALL_ORDER_KEYS) assert.equal(publicKey(id), null, id)
  assert.notEqual(publicKey(newKey()), null)
  const found = problems(tree({ publishers: { acme: { keys: [{ key: SMALL_ORDER_KEYS[2], added: '2026-12-29' }] } } }))
  assert.equal(found.length, 1)
  assert.match(found[0], /keys\[0\]: use a key id/)
})

test('a plugin id sits inside its publisher namespaces', () => {
  assert.deepEqual(problems(tree({ publishers: { acme: {} }, plugins: { 'com.acme.backup': 'acme' } })), [])
  const outside = problems(tree({ publishers: { acme: {} }, plugins: { 'com.other.backup': 'acme' } }))
  assert.equal(outside.length, 1)
  assert.match(outside[0], /com\.other\.backup is outside the namespaces of acme/)
  const udon = problems(tree({ publishers: { acme: { namespaces: ['com.acme', 'sh.udon'] } }, plugins: { 'sh.udon.files': 'acme' } }))
  assert.ok(udon.some((line) => /publishers\/acme\.json: list the reverse-DNS prefixes/.test(line)))
  assert.ok(udon.some((line) => /plugins\/sh\.udon\.files: name the folder/.test(line)))
})

test('a namespace has one owner, and dev.getudon is the getudon publisher', () => {
  assert.deepEqual(problems(tree({ publishers: { getudon: { namespaces: ['dev.getudon'] } }, plugins: { 'dev.getudon.backups': 'getudon' } })), [])
  const taken = problems(tree({ publishers: { acme: { namespaces: ['dev.getudon.tools'] } } }))
  assert.deepEqual(taken, ['publishers/acme.json: dev.getudon.tools belongs to the getudon publisher'])
  const overlap = problems(tree({ publishers: { acme: { namespaces: ['com.shared'] }, beta: { namespaces: ['com.shared.beta'] } } }))
  assert.deepEqual(overlap, ['publishers/beta.json: com.shared.beta overlaps com.shared, which acme owns'])
  assert.equal(problems(tree({ publishers: { acme: { namespaces: [] } } })).length, 1)
})

test('the index serial is the issue time in seconds, whatever the git history', () => {
  const root = tree({ publishers: { acme: {} } })
  cpSync(scripts, join(root, 'scripts'), { recursive: true })
  const { privateKey } = generateKeyPairSync('ed25519')
  const before = Math.floor(Date.now() / 1000)
  // No git repository at all: the serial must not need one.
  execFileSync(process.execPath, [join(root, 'scripts/build-index.mjs')], {
    env: { ...process.env, REGISTRY_SIGNING_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }) },
    stdio: 'pipe',
  })
  const after = Math.ceil(Date.now() / 1000)
  const { index, key } = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'))
  rmSync(root, { recursive: true, force: true })
  assert.equal(key, keyIdOf(privateKey))
  assert.ok(Number.isSafeInteger(index.serial) && index.serial >= before && index.serial <= after)
  assert.equal(index.issued, new Date(index.serial * 1000).toISOString().replace('.000Z', 'Z'))
  assert.deepEqual(index.publishers[0].namespaces, ['com.acme'])
})

test('a key marked test is listed, and the index build refuses it unless told otherwise', () => {
  const key = newKey()
  const marked = { keys: [{ key, added: '2026-12-29', test: true }] }
  assert.deepEqual(problems(tree({ publishers: { acme: marked } })), [])
  const wrong = problems(tree({ publishers: { acme: { keys: [{ key, added: '2026-12-29', test: false }] } } }))
  assert.equal(wrong.length, 1)
  assert.match(wrong[0], /keys\[0\]: set test to true/)

  const root = tree({ publishers: { acme: marked } })
  cpSync(scripts, join(root, 'scripts'), { recursive: true })
  const { privateKey } = generateKeyPairSync('ed25519')
  const build = (extra) =>
    execFileSync(process.execPath, [join(root, 'scripts/build-index.mjs')], {
      env: { ...process.env, REGISTRY_ALLOW_TEST_KEYS: '', ...extra, REGISTRY_SIGNING_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }) },
      stdio: 'pipe',
    })
  assert.throws(() => build({}), (error) => /is a test key/.test(error.stderr.toString()))
  build({ REGISTRY_ALLOW_TEST_KEYS: '1' })
  const { index } = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'))
  rmSync(root, { recursive: true, force: true })
  // The index format has no test field; udond and the SDK refuse unknown fields.
  assert.deepEqual(index.publishers[0].keys, [{ key, added: '2026-12-29' }])
})
