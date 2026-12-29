# Retention Estimator: notes for coding agents

This is an Udon plugin (`dev.getudon.retention`, made from the `views-only` template). Udon runs it on a
Mac homelab: the server part runs under Node in a sandbox managed by `udond`, and its UI shows
in the Udon dashboard. Read `OVERVIEW.md` for what this project does; this file is the SDK
cheat sheet.

## Commands

| Command             | What it does                                                           |
| ------------------- | ---------------------------------------------------------------------- |
| `npm test`          | Vitest: server, Views and Frames against the SDK's fake host           |
| `npm run lint`      | Prettier, then ESLint (type-checked, plus `i18next/no-literal-string`) |
| `npm run typecheck` | `tsc --noEmit`                                                         |
| `npm run validate`  | Checks the manifest, the files it names, contracts, locales, imports   |
| `npm run build`     | Validates, then builds into `dist/`                                    |
| `npm run pack`      | Packs `dist/` into `<id>-<version>.udonplugin`                         |
| `npm run dev`       | Builds, installs on the paired Udon, rebuilds on save, streams logs    |

Run `npm run lint`, `npm run typecheck` and `npm test` after every change. `npm run dev` needs
a paired Udon (`npx udon-plugin login`, see `OVERVIEW.md`) with Developer mode on.

## Layout and boundaries

- `udon-plugin.json` is the manifest. udond refuses anything that does not match the schema.
- `server/` runs under Node. It may use Node built-ins and npm packages; esbuild bundles it.
- `views/` renders View trees on the server. Same rules as `server/`.
- `client/` holds Frame pages (HTML plus TypeScript); Vite builds them. They run in a sandboxed
  iframe with no network: no Node built-ins, no `@getudon/plugin/server`.
- `shared/` is imported by both sides. Every `defineRpc` or `defineSubscription` exported from
  `shared/` becomes part of the plugin's public contract.
- `locales/` holds `en`, `zh`, `es`, `fr`, `de` and `cs`. English is the fallback.
- No code files at the project root, other than `*.config.*`.

## Manifest essentials

- `id`: lowercase reverse-DNS, three or more labels, never under `sh.udon.`.
- `version`: `X.Y.Z`. The release workflow refuses a tag that does not match.
- `name`, `description` and titles can be `%key%`, looked up in `locales/<lang>.json`.
- `server.entry` points at `server/index.ts`; `activation` is `onDemand` (started on first use,
  stopped when idle) or `startup`. `resources.memoryMiB` is 64 to 2048.
- `contributes` slots: `pages` (a `frame`, a `view`, or both), `widgets` (a `view`, `sizes` of
  `s`/`m`/`l`, `refresh.subscription`), `commands` (an rpc, shown in `spotlight` or a container,
  VM or app menu), `aiTools` (an rpc the assistant may call, `approval` `auto` or `confirm`),
  `notifications`, `schedules`, `http`, `hooks`, `containerTabs`, `vmTabs`, `appTabs`.
  Everything but a Frame-only page needs `server`.
- `permissions.required` / `optional`: ask only for what the code uses. Sensitive ones
  (`containers:control`, `net:outbound`, `http:public` and others) need a
  `permissions.rationale` sentence.
- Icons (`icon` on pages and commands) are Udon glyph names such as `plus`, `monitoring`,
  `storage`, `network`, `terminal`.

## Contracts (`shared/`)

```ts
import { defineRpc, defineSubscription, z } from '@getudon/plugin'

export const getThing = defineRpc('getThing', {
  input: z.object({ id: z.string() }),
  output: z.object({ name: z.string() }),
  access: { role: 'viewer' }, // admin (default), operator or viewer
})
export const thingChanged = defineSubscription('thingChanged', {
  input: z.null(),
  output: z.object({ name: z.string() }),
  access: { role: 'viewer' },
})
```

Inputs and outputs are checked on both sides. Keep them JSON: no dates, maps or transforms.

## Server (`server/index.ts`)

```ts
import { definePlugin, PluginError } from '@getudon/plugin/server'

export default definePlugin((udon) => {
  udon.handle(getThing, ({ id }, ctx) => {
    // ctx.caller: { userId, role, locale }; ctx.signal aborts on deadline; ctx.log
    if (id === '') throw new PluginError('bad_input', 'Name a thing.')
    return { name: id }
  })
  udon.subscribe(thingChanged, () => latest) // a returned value is the first event
  udon.publish(thingChanged, latest) // to every current subscriber
  udon.view(myView) // a View from views/
  // udon.dataDir survives updates; udon.log.info(message, fields)
  return () => {
    /* cleanup: clear timers, close files */
  }
})
```

Error codes: `bad_input`, `forbidden`, `not_found`, `too_large`, `internal`, `unavailable`,
`timeout`. The caller's role is checked against `access` before a handler runs.

## Views (`views/*.tsx`)

Views are small native UI trees rendered on the server and drawn by the dashboard and phone.

```tsx
/** @jsxImportSource @getudon/plugin/view */
import { Badge, Button, Card, Row, Sparkline, Stat, Text, defineView } from '@getudon/plugin/view'

export const myView = defineView('thing', (ctx) => (
  <Card title={m.title}>
    <Stat label={m.free} value={1024} format="bytes" />
    <Row label={m.state}>
      <Badge tone="ok">{m.running}</Badge>
    </Row>
    {ctx.size !== 's' && <Sparkline values={[1, 3, 2]} />}
    <Button action={{ rpc: 'restartThing', confirm: true, then: 'refresh' }}>{m.restart}</Button>
  </Card>
))
```

- Elements: `Card {title}`, `Row {label, value}`, `Stat {label, value, unit, format}` (`number`,
  `bytes`, `percent`, `relativeTime`), `Badge {tone}`, `Text {tone}`, `Button {action}`,
  `Sparkline {values, tone}`. Tones: `ok`, `warn`, `error`, `muted`, `accent`.
- `ctx.size` is `s`, `m` or `l` for a widget and undefined on a page. `ctx.caller.locale` picks
  the language: `messages(ctx.caller.locale)` from `shared/i18n.ts`.
- Limits: 2000 nodes, depth 24, 512 KiB of JSON.
- Every View the server registers must be named by a page or widget in the manifest.

## Frames (`client/pages/*.html`)

```ts
import { context, rpc, subscribe } from '@getudon/plugin/client'

const result = await rpc(getThing, { id: 'a' }) // checked against the contract
const stop = subscribe(
  thingChanged,
  null,
  (event) => draw(event),
  (error) => fail(error),
)
const { plugin, page, locale } = await context()
```

Frames run in a sandboxed iframe with an opaque origin: do not count on cookies, storage or
network access. All data goes through `rpc` and `subscribe`, as the signed-in user. Pick strings with
`messages(locale)`, where `locale` is the dashboard's language from `context()`.

## Tests (`@getudon/plugin/testing`)

```ts
const host = await createTestHost(plugin, { manifest: 'udon-plugin.json' })
await host.rpc(getThing, { id: 'a' }, { as: 'viewer' }) // or { userId, role, locale }
const events = await host.subscribe(thingChanged, null)
await events.next()
const tree = await host.renderView('thing', { size: 'm' })
await host.stop()

await callRpc(plugin, getThing, { id: 'a' }) // one-shot helpers
await renderView(plugin, 'thing', { size: 's', as: 'viewer' })

const clock = installFakeClock({ now: '2026-01-01T00:00:00Z' })
const timed = await createTestHost(plugin, { clock })
await clock.advance('5m') // runs timers that fall due; stop() puts the real clock back

// In a file that starts with: // @vitest-environment jsdom
const frame = await renderFrame('client/pages/main.html', { host, root })
await frame.waitFor(() => expect(document.getElementById('x')?.textContent).toBe('1'))
frame.emit('thingChanged', { name: 'b' }) // when no host answers it
frame.unmount()
```

Passing `manifest` makes the host refuse a View the manifest does not declare, as udond does.

## Strings

Text people read lives in `locales/*.json`, never as a literal in a View or Frame. When you add
or change a string, change it in all six files; `test/locales.test.ts` fails on a missing key
or a mismatched `{{placeholder}}`. The manifest's `%key%` values come from the same files.

## Releasing

Bump `version` in `udon-plugin.json` (and `package.json`), commit, and push a tag `v<version>`.
`.github/workflows/release.yml` tests, builds, packs, audits and signs the bundle and attaches the
`.udonplugin` file and its `.sig.json` to a GitHub Release. It signs in a second job that
installs the locked dependencies with `--ignore-scripts` and runs none of your code, so nothing
the tests or an install script changed can reach the key. Commit the lockfile: the workflow runs
`npm ci`.

Signing, once per publisher: `npx udon-plugin keys new` makes an Ed25519 key in
`~/.config/udon-plugin/keys/default.json` and prints its key id. Store that file as the
`UDON_PLUGIN_KEY` repository secret (`gh secret set UDON_PLUGIN_KEY < ~/.config/udon-plugin/keys/default.json`)
and add the key id to your publisher entry in GetUdon/udon-plugins. Never commit the key file.

```sh
npx udon-plugin audit       # the checks the registry runs on every release
npx udon-plugin sign        # writes <id>-<version>.udonplugin.sig.json
npx udon-plugin verify      # exit 0 signed, 2 bad, 3 unsigned
npx udon-plugin publish     # prints the registry entry for a pull request to GetUdon/udon-plugins
```

Udon installs a signed bundle from the registry without a warning. A bundle uploaded by hand
installs as unverified unless its signature matches a key the registry lists for its publisher.
