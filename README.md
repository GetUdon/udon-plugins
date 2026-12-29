# Udon plugins

The plugin registry for [Udon](https://udon.sh). It lists publishers, their signing keys,
plugins, releases and revocations. Publishers host their own `.udonplugin` bundles; each
release file here pins one bundle by size and SHA-256 and carries the publisher's signature
over it.

On every merge to `main`, CI builds `index.json` from this tree, signs it with the Udon
registry key and uploads it to `license.udon.sh`. Each Udon fetches the index every hour and
when you open the plugin browser, and installs a registry plugin only when the bundle it
downloads matches a release in a signed index.

Developer guide: <https://udon.sh/docs/plugins>

## Layout

```
publishers/<id>.json                    a publisher and its signing keys
plugins/<id>/plugin.json                a plugin: its publisher, name, summary and homepage
plugins/<id>/releases/<version>.json    one released version
revoked.json                            revoked releases, publishers and keys
scripts/                                the checks CI runs, and the index build
official/<name>/                        the source of Udon's own plugins
```

`publishers/<id>.json`:

```json
{
  "id": "example",
  "name": "Example Ltd",
  "verified": false,
  "namespaces": ["com.example"],
  "keys": [{ "key": "ed25519:...", "added": "2026-12-29" }],
  "contact": "plugins@example.com"
}
```

The `id` is the `publisher` field of your `udon-plugin.json`. The `contact` stays in this
repository; the index leaves it out.

A key may carry `"test": true`: a throwaway key whose private half sits on a developer's
machine. `verify.mjs` notes it, and `build-index.mjs` refuses to sign an index that lists one
unless `REGISTRY_ALLOW_TEST_KEYS=1` is set for a local build. The index leaves the field out.

`namespaces` lists the reverse-DNS prefixes your plugin ids start with: with `com.example`,
you can publish `com.example.backup` but not `com.other.backup`. Use a domain you control. CI
refuses a plugin id outside its publisher's namespaces, any id under `sh.udon`, and a
namespace that overlaps one another publisher owns. `dev.getudon` belongs to the `getudon`
publisher, which publishes Udon's own plugins. The index carries the namespaces, and Udon
shows a file signed by your key as verified only when its id is inside them.

`plugins/<id>/plugin.json`:

```json
{
  "id": "com.example.backup",
  "publisher": "example",
  "name": "Backup",
  "summary": "Back up volumes to an S3 bucket every night.",
  "homepage": "https://example.com/backup"
}
```

`plugins/<id>/releases/<version>.json`:

```json
{
  "version": "1.0.0",
  "url": "https://github.com/example/backup/releases/download/v1.0.0/com.example.backup-1.0.0.udonplugin",
  "size": 48213,
  "digest": "sha256:...",
  "published": "2026-12-29T12:00:00Z",
  "attestation": { "statement": { "...": "..." }, "sig": "..." },
  "permissions": { "required": ["net:outbound"], "network": ["s3.amazonaws.com"] },
  "requirements": { "udon": ">=1.9.0" }
}
```

`attestation` is the content of the `<bundle>.sig.json` file `udon-plugin sign` writes.
`permissions` and `requirements` are copied from the bundle's `udon-plugin.json`, or `{}` when
it has none. Udon shows them on the consent screen before it downloads the bundle, so CI
checks that they match the bundle exactly.

## Register as a publisher

1. Make a signing key with `udon-plugin keys new`. It prints the key id: `ed25519:`
   followed by the public key. Keep the private key on your own machine or in a CI secret.
   Anyone who holds it can publish releases under your name.
2. Open a pull request that adds `publishers/<id>.json` with that key id, today's date in
   `added`, `"verified": false`, your namespaces and a way to reach you.
3. A maintainer contacts you through `contact` to confirm the key is yours before merging.

To add a key, append it to `keys` in a pull request. Never remove or edit a key; revoke it
instead (see Revocation).

## Submit a release

1. Build and sign the bundle with `udon-plugin pack`, then `udon-plugin sign`. You get
   `<id>-<version>.udonplugin` and `<id>-<version>.udonplugin.sig.json`.
2. Upload the bundle to a stable HTTPS link, such as a GitHub release asset. Never replace the
   file behind that link; a changed byte fails every install.
3. Open a pull request that adds `plugins/<id>/releases/<version>.json`, and
   `plugins/<id>/plugin.json` for a plugin's first release. `udon-plugin publish --url <link>`
   prints the release file from the signed bundle; with `--open --registry <clone>` it commits
   it on a branch and opens the pull request.

In the pull request description, say what the plugin does, where its source lives and how
you tested it.

## Review

CI runs on every pull request, with the workflow and scripts from `main` reading the pull
request's files, so a pull request that edits `scripts/` or the workflow is still judged by
the published checks:

- `scripts/verify.mjs` downloads each new bundle, checks its size, SHA-256 and manifest (id,
  version, publisher, permissions, requirements) against the release file, and checks the
  signature with a key listed for the plugin's publisher. A key that is not listed, or is
  revoked, fails.
- `scripts/immutability.mjs` fails if the pull request changes or deletes anything already
  published (see Rules).
- The code audit and a boot test in a fake Udon host will run once `@getudon/plugin` is on
  npm. Until then CI logs that it skipped them.

A maintainer then reads the code, checks that the permissions and network hosts match what
the plugin does, installs it on a test Mac, opens each page, widget and command, updates it
from the previous release and uninstalls it. Every release goes through this review, from
verified and unverified publishers alike. Merging publishes the release within minutes.

## What verified means

A publisher marked `verified` has shown the Udon team who they are, through a domain or
company they control and a contact that answered, and that they hold the keys listed for
them. The dashboard marks their plugins as from a verified publisher.

Verified is about identity. It does not mean Udon wrote the plugin or vouches for it beyond
the review above. Read the permissions on the consent screen before you install.

## Rules

A published release file never changes and never disappears, so its digest keeps naming the
same bundle. A published key stays listed, and so does a namespace. A plugin keeps its id and
publisher. Only the
publisher's keys can sign a plugin's releases, so nobody else can ship an update to it.

You can add releases, plugins, publishers, keys, namespaces and revocations, and edit names,
summaries, homepages and contacts.

## Revocation

To pull a release, a publisher or a key, add it to `revoked.json` with a short reason:

```json
{
  "releases": [{ "id": "com.example.backup", "version": "1.0.0", "reason": "Deletes the wrong folder." }],
  "publishers": [],
  "keys": [{ "key": "ed25519:...", "reason": "The key leaked." }]
}
```

Within about an hour of the merge, every Udon with that plugin installed stops it, marks it
revoked and tells the admin. It stays stopped until it is updated to a release that is not
revoked, or uninstalled. Revoking a key revokes every release it signed. Revocations are
permanent; CI fails a pull request that removes one.

If you lose a key or it leaks, open a pull request that revokes it and adds a new one, then
sign your next release with the new key.

## Udon's own plugins

`official/` holds the source of the plugins the `getudon` publisher ships: `starter`, `headroom`,
`footprint`, `retention` and `welcome`. Each is a project made with `create-udon-plugin`, and its
`OVERVIEW.md` says what it does. They depend on `@getudon/plugin` and `@getudon/plugin-cli` from
npm; until those are published, point both at `packages/plugin-sdk` and `packages/plugin-cli` in
the Udon repository with `file:` links before `npm install`.

To release one, run `npm test`, `npm run build` and `npm run pack` in its folder, sign the bundle
with the `getudon` key, upload the `.udonplugin` to a GitHub release of this repository tagged
`<id>-<version>`, such as `dev.getudon.headroom-2.0.0`, and add the release file with
`udon-plugin publish --url <link to the asset>`. The packed file is the same on every build of
the same source and dependencies, so anyone can rebuild it and compare the digest.

## Run the checks locally

With Node.js 24 or later, from the repository root:

```sh
node scripts/verify.mjs                       # every release, downloading each bundle
node scripts/verify.mjs --changed-since origin/main
node scripts/verify.mjs --bundles ./dist      # read bundles from a folder instead
git fetch origin main
node scripts/immutability.mjs origin/main
node --test scripts/                          # the scripts' own tests
```

## The registry key

`scripts/build-index.mjs` signs the index with the Ed25519 private key in the
`REGISTRY_SIGNING_KEY` secret of the `registry` environment, and `scripts/upload-index.mjs`
sends it with the `REGISTRY_UPLOAD_TOKEN` secret. Udon accepts an index only when its key id is
built into the daemon, and the backend checks its own copy of the key list before it stores an
upload. The serial is the issue time in seconds since the Unix epoch, so every build raises
it, a force-push cannot lower it, and the daily rebuild re-signs the index before its 30-day
expiry. The job always builds the tip of `main`, so a re-run of an older job signs today's
tree, never an older one.

To rotate the key, ship an Udon release that trusts both the old and the new key id, add the
new one to the backend's key list, switch the secret, then drop the old key from both once
Macs have updated.
