# pmd-online: your own player card, with Edit look (#4561)

Owner request 2026-11-20 (replaces #4542 and its split #4548 to #4553).
A click or tap on your own walker on a town map, `[E]` (or Space, or the
pad's X) with nothing in reach, or the Tab menu's Team → Your card puts up
the same player card other players see of you (#4541, on
`lib-game-popover`), with an Edit look button. Edit look lists, per slot,
"none" and the pieces you may wear. Choosing one redraws the down-facing
figure at once (`snapshotFigure`, PR 1638) and saves it through
`AppearanceService`. That save dresses the walker and patches presence, so
other players see the new look on their next presence tick.

## What changed

| File | Change |
|---|---|
| `features/town/services/player-card/player-card-target.ts` | `PlayerCardTarget.own?: { rosterId }`, set only on your own card; `ownCardTargetOf(selfPresence, leader)` (no world id: nothing is asked of the server about yourself, no friend action) |
| `…/player-card/player-card.service.ts` | `open(target, openedBy, figure?)`: a `PlayerCardFigureSource` the opening map binds to its scene. The service draws the first figure through it, and `previewLook(opening, ids)` updates what the card says is worn at once and redraws. The newest draw wins, the old figure stays up until then, and a peer's card cannot be previewed |
| **new** `…/player-card/own-look.service.ts` | `OwnLookService`: `owned()` (the save's earned set) and `wear(rosterId, ids)`, serialized through `AppearanceService.set` + `SyncService.markDirty`. A look that waits behind a write is replaced by a newer one, and it never rejects |
| `features/town/ui/player-card/player-card.model.ts` | `ownLookSlots(owned, worn)` (every slot: "none", then free + owned earned pieces, with `accessoryPreview` swatches) and `wearInSlot` |
| `features/town/ui/player-card/player-card.component.ts` | On an own card: the Edit look / Done toggle (`aria-expanded`, kept in the DOM through both modes), and one `fieldset` radio group per slot (`libGameChoice` + `libGameRadio` from ngx-ui). A failed save puts the last saved look back and says so in the live region. The card claims the pad while it holds focus (`DialogService.claimInput`), so the d-pad walks, A presses and B backs out (Edit look first, then the card). This replaced the card's own B handler |
| `features/town/scenes/district/district.scene.ts` | `ownCardEnabled()` (= `peerCardsEnabled()`), `ownCardAt` (the walker's drawn box), `openOwnCard(openedBy)`, the `[E]` fallback, `syncPeerCard` / the anchor for an own card. The Tab menu's scene gate also says no while a card holds focus |
| `core/services/town-menu/hub-menu.service.ts` | `setOwnCardOpener` (identity-released, like `setSceneGate`), `canOpenOwnCard`, `openOwnCard` |
| `features/town/ui/hub-menu/hub-menu.component.ts` | Team page: Your card, first row under the party; disabled where no map registered an opener |
| `shell/test-api/test-api.service.ts` | `wornAccessories()`: `{ walker, presence }` |
| **new** `e2e/tests/own-card-edit-look.spec.ts` | Tab → Team → Your card → Edit look → Straw hat: the card's figure is redrawn, the walker and presence wear it, the Top hat (unowned) is not listed, Escape twice |
| `public/i18n/en.json`, `i18n/translation-state.json` | `story.player-card.look.*`, `story.hub_menu.card` (en only), state reconciled |

## Behaviour (decided)

- **`[E]` on your own character** means: `[E]`, Space or the pad's X with
  no walk-up in reach, and only while the walker is standing still. A press
  while walking up to a keeper, a moment before they are in reach, opens
  nothing. No prompt is drawn over your own head (the label would be on
  screen whenever nothing else was near). The Tab menu row is the
  discoverable way in for keyboard and pad.
- **Edit look saves on every pick**, with no Save button. The request said
  equipping "saves through the existing cosmetics service so other players
  see the change". Writes are serialized, and only the newest waiting look is
  written.
- **A failed save reverts the preview** to the last look that saved and
  says so in the live region, so the figure never shows a look the room
  does not.
- **Unowned pieces are not listed at all**, not even locked. The Wardrobe
  dialog at Chansey's desk still lists locked pieces with how they are earned.
- **The look is the leader's** (`AppearanceService` keys looks by roster id),
  and the card closes if the leader changes while it is up.
- **Your own card shows presence data only** (name, species, rank badge,
  level). api-time has no own-card route, and asking for the world card of
  yourself is not a thing. No records and no friend action.
- **The pad inside the card goes through `DialogService.claimInput`** while
  focus is inside, the same bridge the dialogs use. B now acts on the
  press, as in every dialog. Before, the card closed on the release. A
  pointer opening still leaves the pad with the game (B is the sprint).
- **Tab and Escape stay with a focused card**: the Tab menu's scene gate
  refuses while `capturesInput()`. This also fixes Tab opening the menu
  over a focused peer card.
- **Where the own card opens**: wherever peer cards do (the square, the
  Landing, the Guild Grounds), and not in the plot or the café, whose canvas
  presses mean other things.

## Not verified here

- The e2e spec was type-checked and linted, not run: the fleet guard
  refuses Playwright in a fleet job. It needs a real WebGL context for
  `snapshotFigure`. Run it with
  `cd e2e && npx playwright test own-card-edit-look` after
  `pnpm run e2e:build`.
