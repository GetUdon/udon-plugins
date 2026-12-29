# Server Note

A short reminder for everyone on the Mac, on a dashboard page and a bento widget. Operators and admins write it; everyone signed in reads it. It is the smallest plugin that uses every part of the `full` template: a server with two rpcs and a subscription, a View drawn natively (and on the phone), and a Frame page in an iframe. Copy it to start your own.

## Files

- `udon-plugin.json`: the manifest, with the id, the version, the page and the widget
- `locales/*.json`: every string, in English, Chinese, Spanish, French, German and Czech
- `shared/i18n.ts`: picks the strings for a locale
- `shared/contracts.ts`: `getNote`, `setNote` (operators and admins) and `noteChanged`
- `server/note.ts`: the reminder, saved to `note.json` in the data folder
- `server/index.ts`: the entry udond starts
- `views/note.tsx`: the View for the widget (sizes s and m) and the page, with the editor on the page
- `client/pages/note.html`: the Frame page, with `note.ts` beside it
- `test/`: the server, the View, the Frame page and the locales

## Develop against your Udon

1. In the Udon dashboard, open Settings > Plugins, turn on Developer mode and choose Pair
   udon-plugin. Run the command it shows, such as
   `npx udon-plugin login https://udon.local:4444 --code ...`.
2. Run `npm run dev`. It builds the plugin, installs it on your Udon, rebuilds and reinstalls it
   on every save, and prints the plugin's log here.
3. Frame pages load from a local Vite server while `dev` runs, so edits to `client/` show
   without a reinstall.

`npm run dev -- --inspect` opens Node's inspector for the server on port 9229 of the Udon Mac.
`npx udon-plugin logs -f` follows the log without the dev loop, `npx udon-plugin doctor`
checks the setup.

## Test and ship

`npm test` runs everything against the SDK's fake host; no Udon needed. `npm run build` then
`npm run pack` writes `dev.getudon.starter-<version>.udonplugin`, which an admin can install from Settings >
Plugins. Pushing a tag such as `v2.0.0` runs `.github/workflows/release.yml`, which attaches the
bundle to a GitHub Release. That workflow installs with `npm ci`, which fails without a lockfile,
so commit `package-lock.json`.

`AGENTS.md` is the SDK cheat sheet for coding agents and for you.
