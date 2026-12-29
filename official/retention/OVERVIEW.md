# Retention Estimator

How many full days of data fit in a storage budget at a steady daily growth rate. The page is a View with a form; the assistant can ask the same question with the `estimate_retention` tool. It asks for no permissions: the server only does the division.

## Files

- `udon-plugin.json`: the manifest, with the page and the assistant tool
- `locales/*.json`: every string, in English, Chinese, Spanish, French, German and Czech
- `shared/contracts.ts`: `estimate`, with its input checked by Zod
- `shared/i18n.ts`: picks the strings for a locale
- `server/estimate.ts`: the estimate, and each person's last answer for the page
- `server/index.ts`: the entry udond starts
- `views/estimate.tsx`: the form and the answer
- `test/`: the rpc, the View and the locales

## Develop against your Udon

1. In the Udon dashboard, open Settings > Plugins, turn on Developer mode and choose Pair
   udon-plugin. Run the command it shows, such as
   `npx udon-plugin login https://udon.local:4444 --code ...`.
2. Run `npm run dev`. It builds the plugin, installs it on your Udon, rebuilds and reinstalls it
   on every save, and prints the plugin's log here.

`npm run dev -- --inspect` opens Node's inspector for the server on port 9229 of the Udon Mac.
`npx udon-plugin logs -f` follows the log without the dev loop, `npx udon-plugin doctor`
checks the setup.

## Test and ship

`npm test` runs everything against the SDK's fake host; no Udon needed. `npm run build` then
`npm run pack` writes `dev.getudon.retention-<version>.udonplugin`, which an admin can install from Settings >
Plugins. Pushing a tag such as `v2.0.0` runs `.github/workflows/release.yml`, which attaches the
bundle to a GitHub Release. That workflow installs with `npm ci`, which fails without a lockfile,
so commit `package-lock.json`.

`AGENTS.md` is the SDK cheat sheet for coding agents and for you.
