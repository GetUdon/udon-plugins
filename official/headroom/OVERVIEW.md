# Headroom

The memory and CPU your Mac has free, as a bento widget and a page with the last hour. The server samples every 5 seconds with Node's own APIs, so it needs no permissions. An admin sets the minimum memory available in the plugin's settings; below it, Headroom shows memory as low. The assistant can read the latest figures with the `memory_headroom` tool.

## Files

- `udon-plugin.json`: the manifest, with the page, the widget, the settings and the assistant tool
- `locales/*.json`: every string, in English, Chinese, Spanish, French, German and Czech
- `shared/contracts.ts`: `getHistory`, `measure` (the assistant tool) and `headroomChanged`
- `shared/history.ts`: the hour of samples, the levels against the minimum, the summaries
- `shared/settings.ts`: the minimum, drawn by Udon on the plugin's settings card
- `shared/i18n.ts`: picks the strings for a locale
- `server/system.ts`: reads memory and CPU; `server/index.ts`: the timer, the settings and the handlers
- `views/headroom.tsx`: the View for the widget (sizes s and m) and the page on the phone
- `client/pages/headroom.html`: the Frame page with the charts, with `headroom.ts` beside it
- `test/`: the server, the View, the Frame page and the locales, against a fake Mac in `fake.ts`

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
`npm run pack` writes `dev.getudon.headroom-<version>.udonplugin`, which an admin can install from Settings >
Plugins. Pushing a tag such as `v2.0.0` runs `.github/workflows/release.yml`, which attaches the
bundle to a GitHub Release. That workflow installs with `npm ci`, which fails without a lockfile,
so commit `package-lock.json`.

`AGENTS.md` is the SDK cheat sheet for coding agents and for you.
