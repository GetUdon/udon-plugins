#!/usr/bin/env node
// Builds the signed registry index from the tree and writes it to index.json. Runs the same
// shape and attestation checks as verify.mjs (without downloads) and refuses a tree that fails
// them. Node 24, no dependencies.
//
//   REGISTRY_SIGNING_KEY="$(cat key.pem)" node scripts/build-index.mjs
//
// REGISTRY_SIGNING_KEY is the registry's Ed25519 private key as PKCS #8 PEM. Its key id must be
// in udond's productionRegistryKeys, or udond refuses the index.
//
// serial = commits on HEAD * 1000 + whole days since the HEAD commit (at most 999). A merge
// always raises it, so a re-run of an older commit's job cannot replace a newer index, and the
// daily rebuild of an unchanged tree still raises it, so the index is re-signed before it
// expires 30 days after issue.

import { execFileSync } from 'node:child_process'
import { createPrivateKey, sign } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attestationProblems, canonical, keyIdOf, loadTree } from './trust.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const DAY = 24 * 60 * 60 * 1000

const pem = process.env.REGISTRY_SIGNING_KEY
if (!pem) {
  console.error('error: set REGISTRY_SIGNING_KEY to the registry Ed25519 private key (PKCS #8 PEM)')
  process.exit(2)
}
let key
try {
  key = createPrivateKey(pem)
} catch (error) {
  console.error(`error: REGISTRY_SIGNING_KEY is not a private key (${error.message})`)
  process.exit(2)
}
if (key.asymmetricKeyType !== 'ed25519') {
  console.error(`error: REGISTRY_SIGNING_KEY is a ${key.asymmetricKeyType} key; use Ed25519`)
  process.exit(2)
}

const problems = []
const report = (where, message) => problems.push(`${where}: ${message}`)
const tree = loadTree(root, report)
for (const { plugin, releases } of tree.plugins.values())
  for (const { rel, release } of releases)
    for (const problem of attestationProblems(tree, plugin, release)) report(rel, problem)
if (problems.length) {
  for (const problem of problems) console.error(`error: ${problem}`)
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} found; the index was not built.`)
  process.exit(1)
}

const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
const now = new Date(Math.floor(Date.now() / 1000) * 1000)
const commits = Number(git('rev-list', '--count', 'HEAD'))
const age = Math.min(999, Math.max(0, Math.floor((now - Number(git('log', '-1', '--format=%ct')) * 1000) / DAY)))
const stamp = (date) => date.toISOString().replace('.000Z', 'Z')
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const index = {
  v: 1,
  kind: 'udon-plugin-index',
  serial: commits * 1000 + age,
  issued: stamp(now),
  expires: stamp(new Date(now.getTime() + 30 * DAY)),
  publishers: [...tree.publishers.values()].sort(byId).map(({ id, name, verified, keys }) => ({ id, name, verified, keys })),
  plugins: [...tree.plugins.values()].map(({ plugin, releases }) => ({
    ...plugin,
    releases: releases.map(({ release }) => release),
  })).sort(byId),
  revoked: tree.revoked,
}
const registryKey = keyIdOf(key)
const sig = sign(null, Buffer.from(canonical(index), 'utf8'), key).toString('base64url')
writeFileSync(join(root, 'index.json'), canonical({ index, key: registryKey, sig }))
console.log(`OK: index.json serial ${index.serial}, ${index.plugins.length} plugins, signed by ${registryKey}, expires ${index.expires}.`)
