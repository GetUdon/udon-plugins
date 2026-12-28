# Udon plugins

The plugin registry for [Udon](https://udon.sh): `registry.json` and one package per
released plugin version. Each package is a JSON file with a `manifest` and the
JavaScript `source` that runs on your Mac.

Developer guide: <https://udon.sh/docs/plugins>

## Install a plugin

1. Find the plugin in `registry.json` and copy its `installUrl`.
2. On the dashboard, sign in as an admin and open Settings > Plugins. Paste the link
   into Repository URL and select Review Package.
3. Read the source, capabilities, version and settings. If you trust the code, tick
   the checkbox and select Install Plugin.

The `#sha256=` part of the link is a fingerprint of the exact file bytes. Udon
downloads the file without it and stops the review if a single byte differs, so
you install the exact file this repository published. The fingerprint does not tell you
who wrote the code or whether it is safe. Install only code you trust to access
your server and data.

Each package declares its own license in the `license` field of its manifest.

## Layout

```
registry.json                  every listed plugin and its install link (schemaVersion 1)
plugins/<id>/<version>.json    one package per released version
scripts/validate.mjs           the checks CI runs on every pull request
```

A version file never changes after it is merged, so its install link keeps working.
Each item in `registry.json` has `category`, `package` (the path relative to this
repository), `guide` (an absolute link to the plugin's guide), `manifest` (identical
to the package's manifest), `sha256` (of the file bytes) and `installUrl`:

```
https://raw.githubusercontent.com/GetUdon/udon-plugins/main/plugins/<id>/<version>.json#sha256=<sha256>
```

## Submit a plugin or a new version

Open a pull request that:

- adds `plugins/<id>/<version>.json`, where `<id>` and `<version>` match the manifest,
- adds or updates the plugin's item in `registry.json`, with `sha256` from
  `shasum -a 256 plugins/<id>/<version>.json` and the matching `installUrl`.

A new version is a new file with a higher `version` and the same plugin ID. Never
edit or delete a published version; the validator fails the pull request if you do.

In the description, give the category, a guide link, the license, the supported
Udon range, where the source lives and how you tested it. Reviewers read the source,
check that the capabilities match what the plugin does, install the package, update
it from the previous version, exercise each entry point and test removal before
merging.

## Run the validator

With Node.js 20 or later, from the repository root:

```sh
node scripts/validate.mjs
```

To also check that no published version changed, compare with the base branch:

```sh
git fetch origin main
GITHUB_BASE_REF=main node scripts/validate.mjs
```

It applies the package rules Udon checks during review (plugin API 1) and prints
one line per problem.
