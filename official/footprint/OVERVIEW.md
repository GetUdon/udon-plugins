# VM Footprint

A Resource use tab on each virtual machine's detail page: the CPUs, memory and disk the VM was given beside the memory and disk it takes on the Mac right now, and the CPU it uses while it runs. It reads the VM through udond for the person who opened the tab, so it needs `vms:read` and nothing else. Refresh reads it again.

## Files

- `udon-plugin.json`: the manifest, with the `vms:read` permission and the VM tab
- `locales/*.json`: every string, in English, Chinese, Spanish, French, German and Czech
- `shared/contracts.ts`: `refresh`, which the tab's button calls, and the tab's input
- `shared/i18n.ts`: picks the strings for a locale
- `server/index.ts`: the entry udond starts
- `views/usage.tsx`: the tab, from `host.vms.get` and `host.vms.stats`
- `test/`: the tab against fake VMs, and the locales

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
`npm run pack` writes `dev.getudon.footprint-<version>.udonplugin`, which an admin can install from Settings >
Plugins. Pushing a tag such as `v2.0.0` runs `.github/workflows/release.yml`, which attaches the
bundle to a GitHub Release. That workflow installs with `npm ci`, which fails without a lockfile,
so commit `package-lock.json`.

`AGENTS.md` is the SDK cheat sheet for coding agents and for you.
