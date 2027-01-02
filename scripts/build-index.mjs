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
// serial = the issue time in whole seconds since the Unix epoch, so every build raises it
// whatever happened to the git history (a force-push lowers a commit count; Udon would refuse
// every later index as a rollback). The daily rebuild raises it too, re-signing the index before
// it expires 30 days after issue. The workflow always builds the tip of main, so a re-run of an
// older job cannot sign an older tree with a newer serial.

import { createPrivateKey, sign } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attestationProblems, canonical, keyIdOf, loadTree, testKeys } from './trust.mjs'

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
// A test key's private half sits on a developer's machine, so the real index never vouches for
// one. REGISTRY_ALLOW_TEST_KEYS=1 builds a local index signed with a test registry key.
if (process.env.REGISTRY_ALLOW_TEST_KEYS !== '1')
  for (const { publisher, key } of testKeys(tree))
    report(`publishers/${publisher}.json`, `${key} is a test key; replace it with the publisher's real key before the index is built`)
if (problems.length) {
  for (const problem of problems) console.error(`error: ${problem}`)
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} found; the index was not built.`)
  process.exit(1)
}

const now = new Date(Math.floor(Date.now() / 1000) * 1000)
const stamp = (date) => date.toISOString().replace('.000Z', 'Z')
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const index = {
  v: 1,
  kind: 'udon-plugin-index',
  serial: now.getTime() / 1000,
  issued: stamp(now),
  expires: stamp(new Date(now.getTime() + 30 * DAY)),
  publishers: [...tree.publishers.values()].sort(byId).map(({ id, name, verified, namespaces, keys }) => ({
    id, name, verified, namespaces, keys: keys.map(({ key, added }) => ({ key, added })),
  })),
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
