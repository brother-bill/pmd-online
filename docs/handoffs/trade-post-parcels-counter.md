# Trade Post Parcels counter: send to a friend, both sides, confirmed answers

Fleet job 6665. Code:
`src/app/features/town/ui/dialog/trade-post-dialog/parcels-counter/`.

## What was broken

- To send a parcel you had to type the other team's numeric Player ID, and
  no screen in the game shows one, so nobody could send a parcel.
- `parcelLabel` named an outgoing parcel by its ASK. This client only sends
  gifts, so every sent parcel read "nothing · to player N".
- An incoming parcel did not show its ask.
- Accept and Decline went through with no confirmation.
- Neither list was windowed. Parcels was doc 29's one outstanding row.

## What changed

- The counter is now the Kecleon shop's shelf (`app-pmd-item-shelf`, an
  `appPmdIconGrid` with its rail). Three `aria-pressed` toggles in a
  `libRovingToolbar` pick what it shows: **Inbox**, **Sent** and
  **Send a parcel**. `store.scroll` is `'none'` on every Trade Post tab now.
- **Inbox / Sent.** One tile per parcel, named for the other team: the team
  name from `FriendsService.friends()` (by userId), else "Player n". Under
  the name, the status and the expiry date in words. A settled parcel is a
  blocked tile with a marker. The tile's accessible name gives both sides
  and the state, and an outgoing tile names its OFFER.
- The pane shows offer and ask side by side in an `app-pmd-trade-summary`
  (the step header's component), seen from the player's side. For an
  incoming parcel, give is the ask and get is the offer. An empty ask reads
  "Nothing (a gift)". The pane's description says what accepting does. When
  the parcel asks for something, it says those goods leave the vault.
- Accept and Decline (incoming) and Take back (outgoing) are buttons in the
  pane, so a tile holds one control. That is doc 29 §7b's second answer.
  Each one confirms first and restates both sides and who the parcel is
  with. Accepting an ask says the goods are "taken out of your vault now".
  A gift has its own wording.
- **Send a parcel** has three steps, numbered in the step header
  (`store.summary`):
  1. Choose a good from the vault shelf. How many is a `lib-game-stepper`
     from 1 to `min(stack, maxListingQty)`. Enter moves to Next.
  2. Choose who. This step calls `FriendsService.refresh()` when it opens
     (the counter also calls it when it opens, to name the tiles). Each
     friend is a tile with the team name and the leader's portrait
     (`leaderSpecies`, else `aliasAvatar`). The last tile is
     "Someone else": a labeled numeric field (`inputmode="numeric"`) that
     checks the typed ID out loud, refusing a non-number or the player's
     own ID. The player's OWN Player ID (`PmdAuthService.user().id`) is
     shown above the shelf so they can tell a friend.
  3. Review: give the good ×n, get "Nothing (a gift)", with the team. Send
     asks for confirmation (the good, who it goes to, and the day it expires
     if not accepted). Then it lodges the parcel and switches to Sent.
- `trade-post-labels.ts` gains `sideLines`, a parcel side as summary lines.
  Pokémon stay one "n Pokémon" count line.
- The harness (`src/testing/trade-post-harness.ts`) provides a
  `FriendsService` stub (`friendsStub`, `friend`) and a `PmdAuthService`
  stand-in (`authStub`) with `sessionStarted$` / `sessionChangedElsewhere$`
  as `NEVER` and `whenSettled`. `render` / `renderTab` take them as an
  optional fifth argument.
- Sweep and docs: `retro-list-sweep.spec.ts` lists `parcels-counter` as a
  windowed surface. Doc 29's §1 row, §7b note, intro and checklists now say
  the row is closed, and doc 24's Parcels tab row records the counter.
- `BALANCE.MARKET.parcelQtyBigStep` (10): the page step for How many.
- Strings: new `story.market.parcels.*` keys in en (es and ja fall back to
  English, and `i18n:state --report` counts them). Removed from all three
  packs: `story.market.parcels.from`, `.to`, `.compose`,
  `.confirm.body`, `.player.label`, `.player.hint`,
  `story.market.list.pick`, `story.market.empty.parcels` and
  `story.market.empty.vault` (none had any other user).
- `.row.selected` allowlist: this counter never had an entry (the stall
  counter's job removed the only one), so `lib-allowlist.mjs` is unchanged.
- The golden `trade-post-tabs.golden.json` was regenerated. Only the
  Parcels faces changed: `parcels`, and `parcels (send a parcel)`, which
  replaced `parcels (a pick chosen)`.

## Behavior (decided)

- How many starts at one, as on the Vault counter, rather than the whole
  stack the old form sent.
- Three toggles (Inbox, Sent, Send a parcel), not two stacked shelves. That
  matches Your stall and Kecleon Imports, and a portrait phone has no room
  for two shelves.
- The typed-ID fallback is a labeled text field with `inputmode="numeric"`,
  not the editable stepper. A Player ID is a name, not a quantity, and has
  no sensible start value or plus/minus. Enter in the field chooses it.
  Anything above the wire's int range is refused as invalid.
- A frozen account can still look at all three shelves and can Decline and
  Take back. Accept and Next are disabled, and the pane says why.
- If the chosen good leaves the vault (a refresh no longer lists it), the
  flow goes back to step 1.
- The step header shows only in Send a parcel. In Inbox and Sent the trade
  summary sits in the pane, so the page never shows two summaries.
- The flow (step, good, quantity, recipient, typed ID) lives in
  `ParcelsCounterState`, so it survives a tab switch.

## Not changed (contract and server)

- A parcel side carries only Pokémon uuids, so the counter cannot name a
  Pokémon on a parcel. It says "n Pokémon", and the pane explains why.
  Naming them would need the contract to carry species (and level) per
  uuid, or a lookup endpoint. That is a contract and api-time change, not
  done here.
- The client still sends gifts only (an empty ask). The contract supports
  asks, and the inbox shows and accepts them.

## Merged with main (#1726 to #1747)

Main moved under this branch several times (#1726 to #1747), and each time
it was merged in, never rebased. Both sides' work is kept:

- #1726 gave the Market, Your stall, the Vault and Kecleon Imports a rail
  with `[hideSingle]="true"` (no pager while a shelf fits on one page). Its
  note said "Parcels has no pager", which was true before this branch.
  Parcels is a shelf now, so its three rails (Inbox/Sent, the goods, the
  recipients) take `hideSingle` too, and the five counters stay alike.
- `src/testing/goldens/trade-post-tabs.golden.json` and
  `i18n/translation-state.json` conflicted. Both were regenerated
  (`UPDATE_GOLDENS=1`, `pnpm run i18n:state`), never hand-merged. Compared
  with main's golden, only `parcels` changed, and `parcels (a pick chosen)`
  became `parcels (send a parcel)`.
- `zone-night.spec.ts` (#1729) failed in the town AOT run after the first
  merge, though it passed on main and under `test:dir`. The light map could
  already be loaded under an earlier spec's Phaser mock in the same worker,
  so the spec's own `Geom.Polygon.Earcut` override never reached it, and the
  merged specs changed which files share a worker. This branch first moved
  an earcut stand-in into the shared mock (`14d5cdf45`). Main then fixed the
  same thing in #1739, better: a real earcut as `PHASER_GEOM` in the
  startup mock, and the spec asserts the cut by the triangles drawn.
  `phaser.mock.ts` and `zone-night.spec.ts` therefore take main's side
  exactly, and this branch's version of that fix is gone with the merge.
  Nothing else read it.
- #1736 also gave `render()` a fifth parameter (`providers`, for a phone
  held sideways), as this branch had (`extras`, the friends list and the
  session). Both are kept: `providers` stays fifth, as main's callers pass
  it, `extras` is sixth, and the Parcels spec and `renderTab` pass `[]`
  before it.
- Environment: this checkout's superproject `libs/ngx-ui` predated its own
  origin/main, which lacks the `[libEmptyStateArt]` slot that #1726's
  Market test needs. For the runs below, `libs/ngx-ui` was checked out from
  the superproject's origin/main. It is not part of this pull request.
- After the last merge (main at `bdc10e5a7`, #1741), from
  `apps/pmd-online`: `test:dir` on the trade-post folder,
  `shared/components/cursor-list` (the sweep), `i18n-keys.spec.ts`,
  `features/town/services` (the isolation spec) and `features/town/scenes`
  passed, 147 files and 2,448 tests. `pnpm run typecheck` (run with
  `NODE_OPTIONS=--max-old-space-size=6144`: its own 4 GiB heap ran out on
  this worktree's cold cache, exit 134), `pnpm run lint`,
  `pnpm run validate:story-keys`, `pnpm run i18n:state -- --check` and
  `pnpm run lint:spelling` passed. The town AOT run passed with the 6 GiB
  heap, 178 files and 3,240 tests.
- Full `pnpm run test`: 1,607 files and 28,008 tests passed (17 skipped).
  One failed: `camp-3d-chunk.spec.ts`, the camp 3D chunk at 179,206 B
  gzipped against its 175 KB (179,200 B) cap. origin/main (`bdc10e5a7`)
  fails it with the same measure, so it came in with main's recent Friend
  Area merges, not with this branch, and nothing here is in that chunk. The
  spec forbids a cap above 175 KB, so it was left for its own ticket. An
  earlier full run on this branch, before #1734 to #1747, passed whole
  (1,607 files, 27,791 tests). In a run before that, four unrelated specs
  hit the 5-second timeout under load, and passed when run again.

## Verification

From `apps/pmd-online`:

- `pnpm run test:dir src/app/features/town/ui/dialog/trade-post-dialog`
  (with the sweep, `i18n-keys.spec.ts` and `features/town/services`, which
  holds `market-save-isolation.spec.ts`): 30 files, 594 tests passed. The
  parcels spec has 17 tests: tiles named from friends or Player n, the
  outgoing label showing the offer, the incoming pane's offer and ask, the
  text of the accept (ask and gift), decline and take-back confirmations,
  frozen, the full keyboard walk (good → How many → Next → friend by arrow
  → review → Send), the typed-ID fallback (own ID refused, invalid refused,
  Enter chooses), loading and unknown-ID lines, steps across a tab switch,
  a refused send, and the empty vault.
- `pnpm run lint` passed (no hits in the touched files; the warnings it
  prints are the existing repo-wide `no-fixed-type` ones).
  `lib-allowlist.mjs` was not edited, so the brief's `eslint . --no-cache`
  was not required. One attempt ran out of Node's default 2 GiB heap
  beside a running typecheck and was not repeated.
- `pnpm run typecheck`, `pnpm run validate:story-keys` and
  `pnpm run i18n:state -- --check` all passed. `pnpm run lint:spelling`
  passed after this note was written.
- The town AOT run, `ng test --include='src/app/features/town/**/*.spec.ts'`
  with a 6 GiB heap: 174 files, 3,017 tests passed.
- Full `pnpm run test`: 1,596 files, 27,577 tests passed (17 skipped), and
  the script specs had no failures.
- Not run: Playwright, which a fleet job cannot run, so nothing was checked
  on screen. The operator should look at the Parcels tab at 2560x1440 and
  390x844: an empty inbox, a mix of pending and settled parcels, and each
  send step, including Someone else on a phone keyboard.
