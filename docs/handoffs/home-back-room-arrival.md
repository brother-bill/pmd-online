# Home back room: arrive on the door, and the room centered in 2D

Fleet tickets #4685 / #4686 (nightly run 45047091038, and the operator's
run on main 2e2a820a2, 2026-11-22). `e2e/tests/home-back-room.spec.ts:167`
failed at line 184: after walking into the back room, `walkerCell` was
`{3,4}` while the back room's `innerDoor.at` is `{3,5}`. Its failure
screenshot at 1280x720 also showed the 2D back room in the screen's
top-left corner with the right 600 px black.

## What was wrong

- **The walker was given back under the loading card.**
  `walkThroughInnerDoor` (#1725) switched the room, stood the walker on
  the far side's door, and in its `finally` set `inputLocked = false` at
  once, then asked the curtain to lift. The arrow that walked the player
  into the door was still held at that moment (in the test, until a CDP
  round trip later; for a player, for as long as they hold it), so the
  walker walked on north behind the card and came out of it one cell into
  the room. The same happened going back down: one cell below the main
  room's step. The wall-clearance merges (#1686, #1738) were not it: they
  change the camp house's collider and the 3D billboard's width, not
  where the room stands the walker.
- **The room camera kept Phaser's own bounds clamp**, which pins the
  bounds' left and top edges to the view's. The game is 1920x1080 (FIT)
  and rooms draw at zoom 8, so the 8x6 back room (also the tier-1 room
  and the tent) is 1024x896 game px and the 12x8 main room 1536x1152. On
  EVERY screen, not just the e2e viewport, the back room sat in the
  top-left corner (896 px of black on the right, 184 under it), and the
  main room was off-center too (384 px of black on the right, 0 on the
  left). The main room was not centered, so both are fixed the same way.

## What changed

- `plot.scene.ts` `walkThroughInnerDoor`: the walker stays locked until
  the curtain's `arrive` settles (in 3D that already includes the view's
  first frame, through `holdReveal`). A counter (`innerDoorWalk`) makes
  only the latest walk's reveal give the walker back, and never while the
  scene is departing. A key still held once the card is up walks on, in
  sight. Without a curtain (the scene's own camera fade) nothing changed.
- `plot.scene.ts` `refreshRoomPhysics`: `followWithFixedZoom(...,
  { centreShortAxes: true })`, the same `centreShortBounds` clamp small
  outdoor maps use (`district-letterbox.ts`). An axis the room does not
  fill sits in the middle on a whole screen px; an axis it fills (the main
  room's height) clamps as before. The margin stays the camera's black:
  no mirrored backdrop around the inside of a house.
- `home-room.scene.spec.ts`: the walker is still locked while the card is
  up and free once it lifts; a late reveal during a departure leaves the
  lock alone; and over Phaser's real clamp arithmetic the back room's
  margins are 448/448 across and 92/92 down, the main room's 192/192
  across (both fail without the fix: 0 and 896, 0 and 384).
- `e2e/tests/home-back-room.spec.ts`: no assertion changed; `walkThrough`'s
  comment says why the key let go of under the card leaves the walker ON
  the door.

## Behavior (decided)

- **Arriving ON the door cell is right**, and the spec stays as written.
  It is the other side of the same door (`innerDoorOf`'s `arrive`, pinned
  by `room-map.spec.ts` and `home-room.scene.spec.ts`), it matches the
  front door, which also stands you on its own cell, and it is the same
  cell in 2D and 3D because the 3D view draws the Phaser walker. Arriving
  there never sends you back: the back room's door opens DOWN and you
  arrive facing UP (and the main room's step opens UP, arriving facing
  DOWN), and `INTERIOR_DOOR_GUARD_MS` covers the first 400 ms anyway.
  "One cell inside" was not a rule anybody chose; it was the held key
  moving an unlocked walker while the screen was black.
- The walker is held until the card has fully lifted, not from the start
  of the fade, so the player sees where they are before moving.
- Both rooms are centered, at every viewport, with a black margin.

## 3D

The same `walkThroughInnerDoor` runs for the 3D walk (the Phaser scene
keeps simulating behind the view, `PhaserLoopPark.simulate`), and its
reveal waits on the view's first drawn frame, so the lock covers 3D the
same way: the walker arrives on the door cell in both directions. The
room's 3D input is grid-aligned (`inputYaw` 0), so the held arrow there
is the same arrow. The 3D spec's arrival assertion
(`again.walkerCell == main.innerDoor.at`) is the one this fixes on the
way down. Not checked in a browser (below).

## Verification

- `pnpm run test:dir src/app/features/home/scenes/home-room.scene.spec.ts`:
  34 passed; the two centering tests fail with the option taken out.
- `pnpm run typecheck`: pass (with `NODE_OPTIONS=--max-old-space-size=6144`;
  the script's own 4 GiB died with exit 134 on this worktree's cold cache).
- `pnpm run lint`: pass (0 errors, existing warnings).
- `pnpm run test`: 1610 of 1611 files pass (28,144 tests). The one
  failure is `view-3d/camp/camp-3d-chunk.spec.ts`: the camp's 3D chunk
  is 179,206 B gzip against its 179,200 B cap. It fails the same way on
  this branch's base with these changes stashed, so it is already on
  `main` and not this change's. It needs its own ticket (re-measure the
  camp chunk, or find what grew it by 6 B).
- e2e: `home-back-room.spec.ts` was **not run**. The fleet guard refused
  it at config load ("this fleet runner predates the named-spec
  allowance (FLEET_E2E_STATE_DIR is unset)"). The nightly or a
  `ci`-labeled PR runs it.
