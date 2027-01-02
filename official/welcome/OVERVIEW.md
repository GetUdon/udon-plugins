# Web Server Example

An Nginx welcome page in the App Store, to check that your browser can reach a container on your Mac. The plugin has no server and no code: the manifest adds one App Store template, which installs like any other app. The page it serves has no sign-in, so remove the container after testing.

## Files

- `udon-plugin.json`: the manifest, with the App Store template
- `locales/*.json`: every string, in English, Chinese, Spanish, French, German and Czech
- `shared/i18n.ts`: picks the strings for a locale
- `test/`: the template as udond reads it, and the locales

## Develop against your Udon

1. In the Udon dashboard, open Settings > Plugins, turn on Developer mode and choose Pair
   udon-plugin. Run the command it shows, such as
   `npx udon-plugin login https://udon.local:4444 --code ...`.
2. Run `npm run dev`. It builds the plugin, installs it on your Udon, rebuilds and reinstalls it
   on every save, and prints the plugin's log here.

`npx udon-plugin doctor` checks the setup.

## Test and ship

`npm test` checks the manifest and the locales; no Udon needed. `npm run build` then
`npm run pack` writes `dev.getudon.welcome-<version>.udonplugin`, which an admin can install from Settings >
Plugins. Pushing a tag such as `v2.0.0` runs `.github/workflows/release.yml`, which attaches the
bundle to a GitHub Release. That workflow installs with `npm ci`, which fails without a lockfile,
so commit `package-lock.json`.

`AGENTS.md` is the SDK cheat sheet for coding agents and for you.
