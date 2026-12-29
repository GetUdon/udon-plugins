#!/usr/bin/env node
// Checks every publisher, plugin and release in the tree. For each release it verifies the
// attestation against the publisher's listed keys, then downloads the bundle and checks its
// size, sha256 and manifest (id, version, publisher, permissions, requirements) against the
// release file. Node 24, no dependencies.
//
//   node scripts/verify.mjs                          every release, downloading each bundle
//   node scripts/verify.mjs --changed-since <ref>    download only releases added since <ref>,
//                                                    and refuse a new release that is revoked
//   node scripts/verify.mjs --no-download            signatures and shapes only
//   node scripts/verify.mjs --bundles <dir>          read <dir>/<last path segment of url>
//                                                    instead of downloading

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { attestationProblems, bundleManifest, canonical, loadTree, MAX_BUNDLE, revocation, sha256, testKeys } from './trust.mjs'

// REGISTRY_TREE points the checks at another checkout, so CI runs the base branch's scripts
// against a pull request's files.
const root = process.env.REGISTRY_TREE ? resolve(process.env.REGISTRY_TREE) : join(dirname(fileURLToPath(import.meta.url)), '..')
const { values: args } = parseArgs({
  options: { 'changed-since': { type: 'string' }, 'no-download': { type: 'boolean' }, bundles: { type: 'string' } },
})

const problems = []
const report = (where, message) => problems.push(`${where}: ${message}`)
const note = (where, message) => console.log(`note: ${where}: ${message}`)

let changed
if (args['changed-since']) {
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).split('\n').filter(Boolean)
  const base = git('merge-base', args['changed-since'], 'HEAD')[0]
  changed = new Set([...git('diff', '--name-only', base), ...git('ls-files', '--others', '--exclude-standard')])
}

async function download(url) {
  if (args.bundles) {
    const file = join(args.bundles, decodeURIComponent(new URL(url).pathname.split('/').pop()))
    if (!existsSync(file)) throw new Error(`${file} does not exist`)
    return readFileSync(file)
  }
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`the download returned HTTP ${response.status}`)
  const chunks = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.length
    if (total > MAX_BUNDLE) throw new Error(`the download is larger than ${MAX_BUNDLE} bytes`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function checkBundle(rel, plugin, release) {
  let data
  try {
    data = await download(release.url)
  } catch (error) {
    return report(rel, `cannot read ${release.url} (${error.message})`)
  }
  if (data.length !== release.size) return report(rel, `the bundle is ${data.length} bytes but size is ${release.size}`)
  const digest = `sha256:${sha256(data)}`
  if (digest !== release.digest) return report(rel, `the bundle hashes to ${digest} but digest is ${release.digest}`)
  let manifest
  try {
    manifest = bundleManifest(data)
  } catch (error) {
    return report(rel, `cannot read the bundle's manifest (${error.message})`)
  }
  const expect = [
    ['id', plugin.id], ['version', release.version], ['publisher', plugin.publisher],
  ]
  for (const [field, value] of expect)
    if (manifest[field] !== value) report(rel, `the bundle's manifest has ${field} ${JSON.stringify(manifest[field])}, expected ${JSON.stringify(value)}`)
  for (const field of ['permissions', 'requirements']) {
    let same
    try { same = canonical(manifest[field] ?? {}) === canonical(release[field]) } catch { same = false }
    if (!same) report(rel, `${field} must equal the bundle manifest's ${field} (or {} when it has none)`)
  }
}

const tree = loadTree(root, report)
for (const { publisher, key } of testKeys(tree))
  note(`publishers/${publisher}.json`, `${key} is a test key; the index build refuses it until it is replaced`)
let checked = 0
let downloaded = 0
for (const { plugin, releases } of tree.plugins.values()) {
  for (const { rel, release } of releases) {
    const isNew = !changed || changed.has(rel)
    const reason = revocation(tree, plugin.id, release.version, plugin.publisher, release.attestation.statement.key)
    if (reason !== undefined) {
      if (changed && isNew) report(rel, `this new release is revoked (${reason}); it cannot be published`)
      else note(rel, `revoked (${reason}); skipped`)
      continue
    }
    checked++
    for (const problem of attestationProblems(tree, plugin, release)) report(rel, problem)
    if (!args['no-download'] && isNew) {
      downloaded++
      await checkBundle(rel, plugin, release)
    }
  }
}

if (problems.length) {
  for (const problem of problems) console.error(`error: ${problem}`)
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} found.`)
  process.exit(1)
}
console.log(`OK: ${tree.publishers.size} publishers, ${tree.plugins.size} plugins, ${checked} releases verified, ${downloaded} bundles checked.`)
