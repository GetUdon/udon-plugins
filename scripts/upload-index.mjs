#!/usr/bin/env node
// Sends index.json to the Udon backend (POST /v1/plugins/index), which checks the signature
// against its own registry key list and serves the newest serial to every Mac. Node 24, no
// dependencies.
//
//   REGISTRY_UPLOAD_URL=https://... REGISTRY_UPLOAD_TOKEN=... node scripts/upload-index.mjs

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { REGISTRY_UPLOAD_URL: target, REGISTRY_UPLOAD_TOKEN: token } = process.env
if (!target || !token) {
  console.error('error: set REGISTRY_UPLOAD_URL and REGISTRY_UPLOAD_TOKEN')
  process.exit(2)
}
let url
try {
  url = new URL(target)
} catch {
  url = undefined
}
const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url?.hostname)
if (!url || !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))) {
  console.error('error: REGISTRY_UPLOAD_URL must be an https:// link')
  process.exit(2)
}

const body = readFileSync(join(root, 'index.json'))
const response = await fetch(url, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body,
  signal: AbortSignal.timeout(60_000),
})
const text = await response.text()
// The backend keeps the highest serial and answers 409 to one that is not above it: a rebuild
// on the same day as the last one, or a re-run of an older commit. Nothing to replace then.
if (response.status === 409 && text.includes('"stale_serial"')) {
  console.log(`OK: the backend already holds this serial or a newer one (${text.slice(0, 200)}); nothing to upload.`)
  process.exit(0)
}
if (!response.ok) {
  console.error(`error: the upload returned HTTP ${response.status}: ${text.slice(0, 500)}`)
  process.exit(1)
}
console.log(`OK: uploaded index.json (${body.length} bytes), HTTP ${response.status}.`)
