# pmd-online: the player card UI (parent #4541, p4)

The card the town maps' seam (`PlayerCardService`, p3) has been filling with
nothing to draw it. A click, a tap, `[E]` or the pad on another player's
ghost now puts up their card: their Pokémon in what it wears, the name over
their ghost, their rescue team, rank and level, the records the server has,
and Add friend.

## What changed

| File | Change |
|---|---|
| **new** `features/town/ui/player-card/player-card.component.ts` | `app-player-card`, a canvas sibling. `lib-game-popover` at the seam's live anchor (client px; the host is a fixed full-viewport layer with `pointer-events: none`, so client px are the popover's offset-parent coordinates). On `TouchDeviceService.isPortraitTouch` the same popover renders through `PmdBandSheetDirective`, unanchored, docked in the band under the canvas, 44px buttons. Figure → portrait (`loadSpeciesArt`) → `SpeciesArtNoteComponent`. Presence name as the heading, the server's team name under it when different, `app-rank-badge` + tier in words + level, the server's records (nulls hidden), `app-friend-action [world]` only with a card, one polite live region. Escape (the popover's), pad B, Close |
| **new** `…/player-card/player-card.model.ts` | Pure rules: `playerCardStatRows` (fixed order, nulls and bad dates out, localized numbers and "Month YYYY"), `playerCardLevel`, `playerCardTeamLine`, `loadedCard` |
| **new** `…/player-card/player-card.component.spec.ts` | 33 tests: a guest (signed-out), a pure-P2P peer (never asked), unavailable/rate-limited, a stranger with a card for each relation (none, friend, outgoing, incoming, self), the live region, null stats hidden, a stale answer dropped, the figure fallbacks, pointer vs key focus, Escape / pad B / Close and focus returning, B ignored when unfocused, under a dialog or from the keyboard, the anchor kept when the ghost leaves the camera, the portrait band sheet and turning the phone |
| `features/town/services/player-card/player-card.service.ts` | `open(target, openedBy = 'key')` and the `openedBy` signal (`'pointer' \| 'key'`) |
| `features/town/scenes/district/district.scene.ts` | `openPeerCard(peerId, openedBy)`: `clickWalkTo` opens with `'pointer'`; the walk-up press and `openDebugStation` with `'key'` |
| `shell/phaser-game/phaser-game.component.{ts,html}` | Mounts `<app-player-card>` beside the wheels |
| `public/i18n/en.json`, `i18n/translation-state.json` | `story.player-card.*` (en only), state reconciled |

## Behavior (decided)

- **Focus goes in only for a key or pad opening.** The seam did not say how
  a card was opened, and `InputDeviceService` reads a mouse as `keyboard`, so
  the map now says it (`openedBy`). A click or tap leaves focus with the game
  and the walker keeps walking; the walk-up press (a key or the pad's X)
  moves focus to the card's first control (Close: the friend action arrives
  with the server's answer, after the card is up).
- **"Returns to the canvas" = released to the page.** The canvas is not
  focusable (`scope-phaser-keyboard.ts`: clicking it blurs to the body, which
  is where the game's keys are read; Phaser listens on window). On close,
  focus inside the card is blurred, so the next key walks the leader. The
  popover's own restore is off: its opener would be whatever HUD control
  last had focus, not the game.
- **Pad B closes the card only while it holds focus** and no dialog is open,
  on the release of a press that went down there. Unfocused (a pointer
  opening), B is the town's sprint and the card stays up.
- **A ground click while the card is up and unfocused walks, and the card
  stays**, following the ghost (p3 left this to p4). The card is non-modal
  and anchored to the peer; the map closes it when the peer leaves, is
  muted, or the map shuts down.
- **A ghost off camera keeps the card where it was last drawn** (this
  opening's last anchor), rather than dropping it into flow. With no anchor
  at all yet it sits centered in the viewport.
- **The level** is the presence's, else the server's `leaderLevel`; the
  records list never repeats it. Records: dungeons cleared, Pokémon
  registered, joined (month and year).
- **The rank** is `rankBadgeView(presence tier ?? card tier ?? 0, glyph)`,
  the badge decorative beside the tier in words; a glyph we cannot name is
  the badge alone, silent.
- **The team-name line** shows only when the server's `teamName` differs
  from the heading (a party-mate's heading already is their team name).
- **A friend success forgets that peer's cached card**
  (`PlayerProfileService.forget`), so the next open reads the new relation.
- **The friend action's design-space font hook** (`--ui-font-scale`) is
  restated on the card as `max(1, --ui-magnification)`, the band sheet's
  rule, so its 11px buttons magnify with the card instead of drawing 11px.
- **z-index**: `--pmd-z-wheel`, over the HUD dock and the chat, under
  banners. The sheet is in the CDK overlay container.

## Verification

From `apps/pmd-online`: `pnpm run test:dir src/app/features/town/ui/player-card`
(33 passed), the seam and scene specs (60 passed with the card's),
`NODE_OPTIONS=--max-old-space-size=6144 pnpm exec ng test --watch=false
--include='src/app/features/town/**/*.spec.ts'` (154 files, 2511 passed),
`pnpm run validate:story-keys`, `pnpm run i18n:state -- --check`,
`pnpm run lint` (exit 0, no warnings in these files), `pnpm run typecheck`
(exit 0) and `pnpm run test` (see the commit message). No e2e: a fleet job
cannot run Playwright.
