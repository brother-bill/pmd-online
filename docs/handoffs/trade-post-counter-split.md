# pmd-online: the Trade Post split into a shell, a store and five counters

A mechanical restructure, so each counter's redesign can be its own small
PR. Nothing the player sees changed: markup, styles, strings and behavior
are the same, and no `en.json` edits. The proof is a golden of every tab's
rendered DOM, recorded from the one-component dialog in its own commit
(e6b357d38) before any of the move, and passing unchanged after it.

## What changed

Folder: `src/app/features/town/ui/dialog/trade-post-dialog/`.

| File | Change |
|---|---|
| `trade-post-dialog.component.ts` (+ spec) | The shell. Same class name, selector and path (`landing.scene.ts` and the test API's `post` station import it). It owns the frame, the tab strip, the guest and frozen notes, the footer's live region, the poll timer and the entry-time withdrawal recovery. A `@switch` mounts one counter per tab, and `[scroll]` is bound to `store.scroll()` |
| **new** `trade-post-store.ts` (+ spec) | `TradePostStore`, `@Injectable()` in the shell's `providers`. The vault (items, Pokémon, wallet, frozen), `source`, `notice`, `signedIn`, `stallCap`, the `VaultPick` / `VaultRow` mapping, the `reloadVersion` guard (`attach` / `detach` / `invalidate` / `reload`, `loading`, `firstLoad`), `failLine` / `refusalText` / `withAckRefusal`, `hoverRow`. Plus `scroll` (each counter sets it) and `summary` (nothing reads or sets it yet; the shell ticket's step header will) |
| **new** `trade-post-labels.ts` (+ spec) | The pure helpers: `listingLabel`, `pickLabel`, `sideLabel`, `statusLabel`, `parcelStatusLabel`, `withdrawalLabel`, `resolveItemId`, and the `itemName` / `pokemonLabel` they share. Each takes a `PostLabelContext` (`t`, `speciesName`), which the store provides as `store.labels` |
| **new** `{market,stall,vault,imports,parcels}-counter/<name>-counter.component.ts` (+ specs) | One per tab, selector `app-trade-post-<name>-counter`. Each owns its loader (the old `reload()` switch case) and its actions, and sets `store.scroll` as it opens: `none` for Stall, Vault and Imports, `body` for Market and Parcels |
| **new** `trade-post-counter.scss` | The row chrome the counters share, taken through `styleUrl` beside each counter's own `styles`. It starts with `:host { display: contents; }`, so a counter's panes stay flex children of the shell's `.tab-panel` |
| **new** `src/testing/trade-post-harness.ts` | The spec helpers every spec in the folder shares (`render`, `renderTab`, `marketStub`, `withdrawalsStub`, `tab`, `flush`, `transStub`, `vaultItem`) |
| **new** `src/testing/goldens/trade-post-tabs.golden.json` | Nine faces: Market (guest and offline, then signed in), Sell (and with a pick chosen), Vault (and frozen and offline), Imports, Parcels (and with a pick chosen) |
| `services/market-save-isolation.spec.ts` | Reads every non-spec file in the folder as one source. The invariant is unchanged: the only pick source is `this.market.vault()`, no `getBag` / `getStorage` / `getRoster` / `getParty`, and `getProfile` is the only save call. It also pins the store as the one file that injects `SaveService` |
| `cursor-list/retro-list-sweep.spec.ts` | `trade-post-dialog` is replaced by `stall-counter`, `vault-counter` and `imports-counter`, one surface per windowed counter file. Market and Parcels are not listed |
| `docs/design/29-retro-lists.md` | §1: three rows (`` `trade-post-dialog` › `stall-counter` `` and the rest), which are the sweep's `docCell`s, and one unparsed row for Market and Parcels. §7b's row and the checklist mention the split |
| `eslint-rules/lib-allowlist.mjs` | The trade-post entry's key moved to `trade-post-counter.scss`, still count 1, so the total did not move. `.row.selected` is written once, in the shared sheet, for both Sell and Parcels |
| `pmd-dialog-frame/dialog-scroll-ownership.spec.ts` | `embeddedWindowedSources` follows a counter import in a subfolder (`./stall-counter/stall-counter.component`). Without it the shell's bound `[scroll]` read as "no scroller, yet declares one" |
| `vitest.dir.config.ts` | The resource inliner merged a component's `styleUrl(s)` into a SECOND `styles` key when it also had inline `styles`, and JIT kept only the last one. The sheet now goes first in the component's own array, as AOT gives it. `hub-menu.component.ts` had the same shape and was losing its shared panel sheet under `test:dir` |

## Behavior (decided)

- **What a counter keeps between visits lives in a `*CounterState`** (in the
  counter's file, provided by the shell): the Market's listings, page trail,
  sort, kind and search; the Sell counter's listings and form; the Imports
  stock; the parcels and the compose form. In the old dialog all of these
  survived a tab switch, and a counter component dies with its tab, so
  without this, going Market → Vault → Market reset the sort and the page
  and flashed an empty table. A new shell spec pins it. The Vault counter
  needs no state of its own; the vault is the store's.
- **The stall cap still loads as the Post opens** (`store.loadStallCap()`
  from the shell), not when Sell opens, so the slot count never shows the
  Normal-rank 3 before the real one lands.
- **A tab switch invalidates reads in flight at once** (`store.invalidate()`
  in `selectTab`), as the old synchronous `reload()` did. The new counter
  starts its own load as it is created.
- **Entry-time recovery is narrated after the first load**, as before. That
  is now `store.firstLoad`, the first `attach`'s load.
- **One shared sheet instead of five copies.** The allowlist total could not
  rise, and `.row.selected` is needed on two tabs. The sheet is the old rules
  in their old order. Each counter's inline `styles` hold only rules no other
  counter uses (Market: table, sort, pager, `.muted`, `.sr-only`; Sell:
  `.reference`; Parcels: `.row-actions`). A one-off comparison found every
  original selector with identical declarations. `:host` is the only new
  rule. The split-out rules match no element the shared sheet also styles,
  so their order does not matter.

## Verification

From `apps/pmd-online`:

- `pnpm run test:dir src/app/features/town/ui/dialog/trade-post-dialog`: 8 files, 53 tests (the old 27 under the same titles, plus the store, labels and Parcels specs and two shell cases)
- `pnpm run test:dir src/app/features/town/services/market-save-isolation.spec.ts src/app/shared/components/cursor-list/retro-list-sweep.spec.ts src/app/shared/components/dialog/pmd-dialog-frame src/app/shared/config/ui-scale.config.spec.ts src/app/i18n-keys.spec.ts`: 12 files, 790 tests
- `pnpm exec eslint . --no-cache`: 0 errors. It needs the 6 GiB heap `pnpm run lint` exports; with Node's default it died out of memory at 2 GiB
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run lint:spelling`: pass
- `pnpm run test` (once, at the end): exit 0, 1575 test files passed, the AOT build included

Not run: Playwright (a fleet job cannot) and `validate:story-keys` (no
string changed).

## Merges from main

- #1689 (the party trade table): the one conflict was
  `eslint-rules/lib-allowlist.mjs`. Main dropped the `trade-dialog` entry,
  since its selected styling moved onto the lib control. This branch moved the
  Trade Post's key to `trade-post-counter.scss`. The resolution keeps both:
  no `trade-dialog` row, and the Trade Post row on the counters' sheet
  (count 1, unchanged).
- #1690 (`WaresStockService`): merged cleanly, with no file shared with the
  split.
- After both merges: `pnpm run typecheck`, `pnpm exec eslint . --no-cache`
  (6 GiB heap), `pnpm run lint`, the acceptance `test:dir` runs above and
  `pnpm run test` all pass. The superproject needed
  `pnpm run generate:contracts` and a `pmd-capture` build first, for main's
  new contract routes.

## For the redesign tickets

- A counter that changes its DOM on purpose regenerates the golden:
  `pnpm run test:goldens:update`, then review the JSON diff.
- A counter that starts windowing (Market, Parcels) adds its file to
  `retro-list-sweep.spec.ts` with a `docCell`, adds a §1 row in doc 29, and
  sets `store.scroll` to `'none'`.
- A rule that only one counter needs moves out of `trade-post-counter.scss`
  into that counter's `styles`. Keep `:host { display: contents; }` in
  every counter, or the panes stop sharing the panel's height.
