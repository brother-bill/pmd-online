# Team → Your card: the card no longer opens for a stale leader and closes

`e2e/tests/own-card-edit-look.spec.ts:32` failed its first attempt in the
operator's full run on `1d6b64f0e` (2026-11-21, and once on 2026-11-20) at
line 45: after Tab → Team → Your card, `app-player-card
lib-game-popover.player-card` was not visible within 10 s. It passed on retry
and alone.

Base: `1d6b64f0e` (`main`).

## Cause: the product loses the open (option a)

The menu action is not dropped by the menu closing or by a scene still
loading. The card DOES open, and then the map closes it a few frames
later:

1. The square keeps the leader it arrived with in `DistrictScene.leader` and
   re-reads the save only on an evolution or when a dialog or the Tab menu
   closes (`onUiClosed` → `refreshLeaderSprite`).
2. Your card opens synchronously from the menu press, for `this.leader` as
   it stands, and records that row's id (`peerCard.own.rosterId`).
3. The menu closing is a UI close, so the next frame starts the leader read.
   When the save's slot-0 row is a different row from the one the map holds,
   `applyLeaderAppearance` sets the new one, and the next `postupdate`'s
   `syncPeerCard` closes the card: "the leader it was opened for is no
   longer the one walking".

In the e2e suite the save's row is always a different one after a warm
reset: `resetGame` re-stamps the starter through `completeQuiz`, which mints
a new roster id, and it rebuilds the square only when the starter's SPECIES
changed (`lastStarterSpecies`). So whenever the previous test on the worker
ended standing in the square, the map held the previous test's row. The test
then saw the card for as long as the leader read took. Under load that read
or the CDP round trip decides whether `toBeVisible` caught the card before
it closed. That fits every fact: alone and on retry the worker's first reset
rebuilds the scene (`lastStarterSpecies` is null), so the map reads the new
row on entry.

A player gets the same thing whenever the save's leader changes under the
map: a swap whose read is still out (a new species' atlas can take seconds)
when they press Your card, or a save restored or written by another tab
while they stand there. The press then puts a card up for the old leader,
for a moment, and takes it down: a dead button.

## Fix

- `DistrictScene.openOwnCard` waits for a leader read already under way
  (`leaderRefresh`, and any read queued behind it) before it puts the card
  up, so the card is for the row the save holds. With no read out it opens
  at once, as before. It still answers `true` at once (the click is
  consumed), and the waiting card is dropped if a newer ask, another card,
  a dialog, the Tab menu, the world map, a cutscene or chat took over in the
  meantime, or the map shut down (`ownCardAsk`, bumped in `onShutdown`).
- `openOwnCardFromMenu` starts that read itself. The menu closing starts it
  a frame later anyway, and the press must not race it.
- `HubMenuComponent.openOwnCard` tells `HubMenuService` the menu closed at
  once (`setOpen(false)`) rather than at the next change detection, so the
  "Tab menu took input" drop above never mistakes the closing menu for a
  reopened one.
- The "closed when the leader is no longer the one walking" rule is
  unchanged.

## Behavior (decided)

- Fixed in the product rather than in the spec: the spec did not act early.
  The hub was ready, and its leader was simply the previous test's. A spec
  wait could not tell that apart from a ready square without reading
  private scene state.
- The pointer and `[E]` openings also wait for a read already under way, but
  do not start one, so a click on the walker stays instant in the ordinary
  case.
- The test reset is unchanged. Rebuilding the square on every reset would
  hide this rather than fix it, and costs a create cycle a test.

## Tests

- `district-peer-card.spec.ts`: from the menu with the save holding a newer
  row, nothing opens while the read is out, then the card opens for the new
  row and `syncPeerCard` keeps it up. A waiting card is dropped by a dialog,
  by shutdown and by another card. A click on the walker during a read waits
  for it. The first of these fails on the old code: the card opens for
  `leader-1` and is closed. The menu test now awaits the read.
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run test` (1,566 files) all
  green.
- **The e2e spec was not run here.** The brief asked for
  `--workers=2 --repeat-each=10` beside a heavy spec. A fleet job cannot
  run Playwright: `config/fleet-e2e-guard.mjs` refuses at config load while
  `FLEET_AGENT_JOB` is set, and it is set in this job. The 10-of-10 run is
  the operator's, from `apps/pmd-online`:

  ```bash
  pnpm run e2e:build
  cd e2e && PMD_E2E_ASSETS=live npx playwright test own-card-edit-look.spec.ts \
      hub.spec.ts --workers=2 --repeat-each=10
  ```

  `--repeat-each` gives the cause on every repeat after the first on a
  worker: each repeat ends in the square and the next reset leaves the map
  holding the previous row. So on the old code it should fail far more often
  than in the full suite.
