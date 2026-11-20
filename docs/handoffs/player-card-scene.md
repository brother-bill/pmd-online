# pmd-online: the player card, the scene half and the seam (parent #4541)

On the square and the town's districts, a click, a tap or the walk-up press
on another player's ghost opens their card. A click on a ghost never starts
a click walk. This ticket is the scene half and the seam the card reads. The
card component itself is p4, and nothing draws it yet: `PlayerCardService`
fills in, and no UI shows it.

## What changed

| File | Change |
|---|---|
| **new** `features/town/services/player-card/player-card.service.ts` | `PlayerCardService` (root). `open(target)` returns the opening's number, `close(opening?)`. `target` (the subject, or null), `isOpen`, `opening` (bumped per open, for p4 to take focus), `anchor` (client px box, live), `capturesInput` (true while a card is up AND `setCapturesInput(true)` was called by the card), `setFigure(opening, url)`, `setAnchor(opening, box)`. A stale opening's figure, anchor or close does nothing |
| **new** `…/player-card/player-card-target.ts` | `PlayerCardTarget`: `peerId`, `worldPeerId` (a party-mate's `wid`, a stranger's own id while in a world, otherwise null), `presence` (name, species, shiny, accessories through `parseAccessoryIds`, badge, rankTier, level, the last two null on older peers), `figure`. `playerCardTargetOf(session, peer)` builds one |
| `features/town/scenes/district/peer-ghosts.ts` | `PeerGhostLayer.bodyAt(point)`, `boxOf(peerId)`, `standing()`, `labelTop(peerId)`. Pure `ghostAtPoint` (the front body wins where two overlap) and `drawnGhostBox`, which the square reuses. `GhostSprite` / `GhostLabel` gained optional Phaser members (`visible`, `active`, `getBounds`, `y`, `displayHeight`) |
| `features/town/scenes/district/district.scene.ts` | `peerCardsEnabled()` (false by default). The hooks `peerGhostAt` / `peerGhostBox` / `peerGhostsStanding` / `peerGhostLabelTop` (the ghost layer by default). `clickWalkTo` opens the card on a ghost hit, cancels a walk under way and starts none. The pointer cursor shows over a ghost. Peers are `peer:<id>` walk-up targets labeled with `peer.name`. `useWalkUp` / `openDebugStation` route `peer:` keys to the card. `isUiCaptured` ORs `capturesInput`. A `postupdate` `syncPeerCard` re-anchors the card each frame and closes it when the peer is gone or muted. `onShutdown` closes this map's card. `GHOST_LABEL_DY_PX` replaces the literal 26 |
| `features/town/scenes/hub-world/hub-world.scene.ts` | Cards on, and the four hooks answered from `hubGhosts` |
| `guild-grounds.scene.ts`, `landing.scene.ts` | Cards on |
| Specs | **new** `district-peer-card.spec.ts` (18), **new** `player-card.service.spec.ts` (8), `peer-ghosts.spec.ts` (+3) |

## Behavior (decided)

- **"The town's district maps" = the Guild Grounds and the Landing.** The
  region and zone maps (home grounds, previews) stay off, like the plot and
  the café. A map turns cards on by overriding `peerCardsEnabled()`.
- **The pad button is the walk-up's own (X), not A.** The brief said "pad A".
  Every walk-up on these maps is X (`installStationInput`, and the prompt
  names X). A peer walk-up is one more walk-up, so the same press opens it.
- **A click on a ghost wins over a station behind it**, because the ghost is
  checked first. Where two ghosts overlap, the one drawn in front (higher
  depth) wins.
- **A click beside a ghost walks to that spot.** Peer keys are left out of
  the click candidates, so the 16 px target hit radius (`BALANCE.clickWalk.targetHitRadiusPx`) never makes a peer
  something to walk up to.
- **The card closes** when that peer is no longer in `peersHere()` (they
  left, or are a muted stranger, whom `visibleTownPeers` hides), when the
  party and the world both end, when their shown name is muted (which
  covers a muted party-mate, whom muting never hides), and at this map's
  shutdown. It closes only its OWN opening, so a scene shutting down after
  the next one opened a card leaves that card alone.
- **The presence is a snapshot taken at open**, not a live row, and the
  figure is snapshotted once at open (`snapshotFigure`, p2, in the town coat
  and the parsed accessories). A failed or headless figure is `null`, and p4
  shows the species portrait.
- **The anchor is the ghost's drawn box in client px** (`roomBoxToClient`
  from `home/lib/piece-toolbar-anchor-2d.ts`; town may import home). It is
  null while the ghost is off camera or rebuilding.
- **The prompt over a peer stands just above their name label**: 2 px over
  the label's real top, read off the label (it grows with the text size), and
  it is re-placed every postupdate as they walk.
- A ground click while the card is up but NOT focused still walks and leaves
  the card up. Whether that should close it is p4's call.

## For p4 (the card UI)

- Draw from `target()` and `anchor()`. Take focus on an `opening()` change.
  Call `setCapturesInput(true)` while focus is inside the card and false when
  it leaves. `close()` with no argument is the card's own Close / Escape / B.
- `worldPeerId` is what `reportWorldLine` and `invitePeer` are addressed to.

## Verification

From `apps/pmd-online`: `test:dir` over `features/town/scenes`,
`core/scenes/district-kit` and `features/town/services` (all green, with
`district-click-walk.spec.ts` and the station-reach specs), `pnpm run lint`
(exit 0, no warnings in these files), `pnpm run typecheck` (exit 0) and
`pnpm run test` (see the commit message). No e2e: a fleet job cannot run
Playwright, and the subject is a unit-testable scene rule.
