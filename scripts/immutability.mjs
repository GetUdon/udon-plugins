#!/usr/bin/env node
// Fails when a pull request changes what is already published. Compared with the merge base
// of <base-ref>: a release file may not change or disappear, a publisher may not lose or alter
// a key or lose a namespace, a plugin may not change its id or publisher, and revoked.json may only grow. New
// files, new keys, new revocations and edits to publisher and plugin names, summaries, links
// and contacts pass. Node 24, no dependencies.
//
//   node scripts/immutability.mjs <base-ref>         such as origin/main

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

// REGISTRY_TREE points the checks at another checkout, so CI runs the base branch's scripts
// against a pull request's files.
const root = process.env.REGISTRY_TREE ? resolve(process.env.REGISTRY_TREE) : join(dirname(fileURLToPath(import.meta.url)), '..')
const baseRef = process.argv[2] ?? (process.env.GITHUB_BASE_REF && `origin/${process.env.GITHUB_BASE_REF}`)
if (!baseRef) {
  console.error('usage: node scripts/immutability.mjs <base-ref>')
  process.exit(2)
}

const problems = []
const report = (where, message) => problems.push(`${where}: ${message}`)
const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })

let base
try {
  base = git('merge-base', baseRef, 'HEAD').toString().trim()
} catch (error) {
  console.error(`error: cannot find the merge base with ${baseRef}; check out with full history (${error.stderr?.toString().trim() ?? error.message})`)
  process.exit(1)
}
const published = git('ls-tree', '-r', '--name-only', base).toString().split('\n').filter(Boolean)
const before = (path) => git('show', `${base}:${path}`)
const now = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path)) : undefined)
const json = (data, where) => {
  try {
    return JSON.parse(data.toString('utf8'))
  } catch {
    report(where, 'is no longer valid JSON')
    return undefined
  }
}

for (const path of published) {
  const current = now(path)
  if (/^plugins\/[^/]+\/releases\/[^/]+\.json$/.test(path)) {
    if (current === undefined) report(path, 'published release; do not delete it, revoke it in revoked.json instead')
    else if (!current.equals(before(path))) report(path, 'published release; add a new version instead of editing this one')
  } else if (/^plugins\/[^/]+\/plugin\.json$/.test(path)) {
    if (current === undefined) { report(path, 'published plugin; do not delete it'); continue }
    const [old, cur] = [json(before(path), path), json(current, path)]
    if (!old || !cur) continue
    for (const field of ['id', 'publisher'])
      if (cur[field] !== old[field]) report(path, `${field} was ${JSON.stringify(old[field])}; it cannot change`)
  } else if (/^publishers\/[^/]+\.json$/.test(path)) {
    if (current === undefined) { report(path, 'published publisher; do not delete it, revoke it in revoked.json instead'); continue }
    const [old, cur] = [json(before(path), path), json(current, path)]
    if (!old || !cur) continue
    if (cur.id !== old.id) report(path, `id was ${JSON.stringify(old.id)}; it cannot change`)
    for (const key of Array.isArray(old.keys) ? old.keys : [])
      if (!(Array.isArray(cur.keys) && cur.keys.some((k) => isDeepStrictEqual(k, key))))
        report(path, `${key.key} (added ${key.added}) was removed or changed; keys stay listed, revoke them in revoked.json instead`)
    for (const key of Array.isArray(cur.keys) ? cur.keys : [])
      if (!old.keys?.some((k) => k.key === key.key)) console.log(`note: ${path}: adds key ${key.key}; confirm it with the publisher before merging`)
    for (const namespace of Array.isArray(old.namespaces) ? old.namespaces : [])
      if (!(Array.isArray(cur.namespaces) && cur.namespaces.includes(namespace)))
        report(path, `the namespace ${namespace} was removed; a publisher keeps its namespaces`)
    if (cur.verified !== old.verified) console.log(`note: ${path}: verified changes from ${old.verified} to ${cur.verified}`)
  } else if (path === 'revoked.json') {
    if (current === undefined) { report(path, 'do not delete revoked.json'); continue }
    const [old, cur] = [json(before(path), path), json(current, path)]
    if (!old || !cur) continue
    for (const list of ['releases', 'publishers', 'keys'])
      for (const entry of Array.isArray(old[list]) ? old[list] : [])
        if (!(Array.isArray(cur[list]) && cur[list].some((e) => isDeepStrictEqual(e, entry))))
          report(path, `the ${list} entry ${JSON.stringify(entry)} was removed or changed; revocations are permanent`)
  }
}

if (problems.length) {
  for (const problem of problems) console.error(`error: ${problem}`)
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} found.`)
  process.exit(1)
}
console.log(`OK: nothing published on ${baseRef} changed.`)
