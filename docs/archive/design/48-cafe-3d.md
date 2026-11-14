# 48 — Café 3D: a second renderer for Spinda's kitchen

> **RETIRED 2026-10-07 — the café is 2D only.** The owner (2026-10-06):
> remove the café's 3D "entirely — it is odd and clunky for a quick-time
> game". What it taught lives on in `shared/lib/three/` (moved there by
> #1592, `a3804228`) and in the home's 3D view (doc 56 §4); everything the
> café owned — `features/cafe-3d/`, its overlay, door, flag, setting,
> strings, test hooks and specs — is deleted. Doc 45 §18 lists what went,
> what stayed, and the balance re-check. This document is kept as the
> record of how the view worked; nothing below describes the code any more.

_Owner brief, 2026-09-25. This document follows [doc 44](../../design/44-fishing-3d.md),
whose lake established the three.js lifecycle and camera, and
[doc 45](../../design/45-restaurant.md), whose pure 20 Hz kitchen is the game. The first
slice described here ships with this document behind `BALANCE.cafe3dEnabled`._

## Goal

Spinda's Café gets a second exterior door. The old door opens the established
2D room; the new door opens the same café in 3D. This is not another cooking
game. It is another renderer and input adapter over `shared/lib/kitchen/`.
The kitchen state, intent protocol, seed, scores, checkpoints, records and
rewards remain one authority.

The first slice proves the seam: it renders the Open Kitchen blueprint, runs a
local one-chef kitchen state at 20 Hz, moves through `mv`, and picks up or puts
down through `ia`. Full shared-session and run UI are deliberately ticketed;
the slice does not create a second rules implementation or persist preview
results.

## Behavior (decided)

- **Two doors stay.** The left/original door is the predictable 2D path and
  accessible fallback. The right door is labeled “3D door”. Both ultimately
  deal into the same restaurant session and save. This makes the experiment
  discoverable without replacing a mature view.
- **The view is an interior orbit, not first person.** The chef remains visible
  and the room reads as a board. It preserves the social legibility of doc 45
  and reuses the lake's pleasant camera language.
- **Left stick/WASD moves; right stick/drag orbits.** Triggers or Q/E zoom and
  R/C or the visible button recenters. The cooking verbs stay `move`,
  `interact`, and `work`; the renderer never invents camera-relative kitchen
  intents. Touch has four discrete movement buttons plus a large interact
  button, so no action requires dragging (WCAG 2.5.7).
- **Camera rotation changes the art row, not the Pokémon's world facing.**
  Chefs and customers are `PmdBillboard`s. Their eight-row selection comes
  from the camera heading while the kitchen's `face` remains authoritative.
- **Pixel art wins over physical realism.** Nearest-filtered atlas frames and
  object sheets sit on simple geometry. Walls extrude; furniture may be a
  camera-facing card until an object benefits from a textured box. There is
  no separate model-art pipeline.
- **Day/night is a presentation toggle.** It has no kitchen effect and is not
  written to the save. It exists to judge lighting and contrast in the slice.
- **Reduced motion removes camera easing.** Nothing auto-orbits, shakes, or
  zooms. User-driven motion remains available.
- **Context loss exits safely.** The view announces the interruption and
  offers Leave; Phaser is woken immediately. There is no recovery loop.

## Entrances, session, and return

The Guild Grounds facade draws two open doors from the same shape palette.
`cafe3dEnabled` removes the second station completely when off. The town's
existing restaurant feature gate still owns whether either door is open.

The full version asks `RestaurantLobbyService` for the same proposal whether
the left or right door was used. A party member's chosen renderer is local
presentation metadata, not room state. The host deals one `KitchenSetup`; all
clients receive the same frames. Leaving 3D returns the walker to the Grounds
at the new door because the Grounds Phaser scene remains parked underneath the
café.

### Full view, not a dialog (owner playtest 2026-09-27)

"The entire 3D game is in a dialog again. It should cover the canvas as part
of the game." The café is a full-view overlay, the same kind as Whiscash
Pond's lake (doc 27): `Cafe3dOverlayService` (a `FullViewHost`, like
`PondOverlayService`) is opened by the door, `phaser-game.component.html`
mounts `Cafe3dOverlayComponent` while it is up, and that component wears the
shared chrome, `FullViewComponent`: the pane's zoom, `DialogService.holdModal()`
(the walker, Tab menu, chat hotkeys and emote wheel stand down), one pad claim,
the focus trap and focus return, Escape and B. The Grounds holds `dialogBusy`
until `open()` resolves, after the view has woken Phaser.

three.js keeps its own canvas in that overlay, and Phaser's loop is parked
while it is up. Drawing into Phaser's WebGL context instead was considered and
turned down: two renderers sharing one context is a large, risky change that
no player would notice.

The lobby, day card, results, run summary, pause menu (with its settings and
yes/no) and the planner are **panels over the kitchen** (`FullViewPanels`),
not CDK dialogs stacked on the surface. They are the same components the 2D
café opens as dialogs, unchanged: a panel hands them `DIALOG_DATA` and a
`DialogRef`-shaped ref. A modal panel makes the kitchen inert under a scrim;
the planner is docked top-right with no scrim, as its CDK version was, so the
room stays live. B and Escape reach the top panel first (the results and the
yes/no refuse them), then leave. On the kitchen canvas Escape is the solo
pause, and where there is no pause (a party) it leaves.

`DialogService` now gives the pad to whichever arrived LAST, the top claim or
the top CDK dialog. A full-view surface claims the pad for as long as it is up,
so before this a CDK prompt raised over it (the planner's own yes/no, the
pond's make-room panel) was drawn on top while the d-pad kept walking the
surface underneath.

## Blueprint grid to geometry

One blueprint cell is one square of geometry:

| Blueprint fact | 3D presentation | Source of art |
|---|---|---|
| floor/path/door | horizontal plane | `tileset_<variant>_floor_<DTEF index>` |
| wall/partition | floor skin plus extruded box | matching wall DTEF frame |
| crate/stove/board/counter/rack/sink/bin/press/pass/table/seat | billboard card initially; textured box where depth helps | `CAFE_FURNITURE` → the same `objects/*.png` sheet |
| appliance mark | thin top/front decal in the full renderer | existing station-art vocabulary |

`roomTiles()` remains the one autotile decision. The three.js asset registry
crops its texture from `tilesets/<name>/dungeon-atlas.{json,png}`; it does not
repack or redraw it. Object texture names come from `getFurnitureDef`, never a
parallel table. Layout edits therefore appear in both renderers automatically.

Chefs use `HUB_NPC_ANIMATIONS` (`Idle`, `Walk`) through `PmdSpriteSheets` and
`PmdBillboard`. Customers use `CUSTOMER_ANIMATIONS` in the full renderer.
`PmdBillboard` chooses the snapped screen scale and eight-way row from the
camera every frame, so turning the camera reveals another side without
rotating the kitchen entity.

## Input and simulation

The view samples input, then emits the existing wire-shaped intents:

| Player action | Kitchen input |
|---|---|
| directional movement | `{ kind: 'mv', d, x, y }` |
| pick up / put down / serve / station tap | `{ kind: 'ia', c }` using the faced cell |
| hold work | `{ kind: 'wk', on, c }` |
| chopping stroke | `{ kind: 'st', c, d, g }` |

The machine advances at `BALANCE.restaurant.tickHz`. Position is converted
only for drawing; collision, reach, carried items, station arbitration and
bonks stay in `stepKitchen`. The slice starts a local setup because solo is
enough to prove the renderer. The full version attaches this adapter to
`RestaurantSessionService` exactly where the 2D service scene attaches its
input layer.

## Multiplayer

A 2D player and a 3D player in one café exchange no renderer messages. Both
hold the same `KitchenState`, receive the same `CkFramePayload`s and submit
the same `KitchenIntent`s. The 2D client converts machine units to Phaser
pixels; the 3D client converts them to X/Z world units. Thus each sees the
other move, carry and work on the same tick. Camera pose, lighting choice,
quality and reduced-motion preference are local and never hashed.

Late join, host migration, prediction and reconciliation remain doc 45's
protocol. A 3D client may not add floats to machine state; interpolation is
visual and always targets integer authoritative positions.

### Smooth movement (owner playtest 2026-09-27)

"Movement is very choppy — it feels like moving tile by tile." A held
direction already moved the chef on every tick; the problem was only how it
was drawn. The view drew each actor at its last tick's position, so at 60 Hz
a walker stood still for two frames in three and then jumped. Every chef,
every customer and every carried item is now drawn at
`prev + (cur − prev) × alpha`, where `alpha = (now − cur applied) / tick
length` is the session's own `interpolation()`, the same one the 2D café
draws from (`KitchenLink.frame()`). The picture runs one tick (50 ms) behind
the machine. A move longer than a cell in one tick (a spawn, a restart, a
checkpoint load) is drawn at once, not slid. "Walking" is a tick-over-tick
move, so the walk cycle no longer flickers off between ticks.
`cafe-3d-interpolation.ts` holds the math and its spec renders a held walk at
60 Hz over the real machine.

## Lifecycle and failure

The café overlay's `@defer` is the one import of `features/cafe-3d/`. On mount the view
creates one renderer, parks Phaser's game loop, installs a resize observer,
and begins its own frame loop. On close it cancels that loop, disposes every
geometry/material/texture and sprite registry, forces context loss, and wakes
the exact Phaser loop it parked. This is the lake lifecycle, including
context-loss handling. `PmdOrbitCamera`, `PmdBillboard`, `PmdSpriteSheets` and
the shared texture registry live under `shared/lib/three/`; the café does not
copy them. Nor does it copy the view plumbing the lake shares with it (#1583,
step 1): `PhaserLoopPark` (park / wake), `bindOrbitInput` (pointers, wheel and
keys to the camera, the view's own keys first), `ThreeAutoQuality` (Auto's
one bench per session), `disposeObject`, `placeOrbitCamera` /
`orbitPosition`, and the room's grid mapping, `grid-world.ts`
(`cellCentre` / `gridToWorld` and the inverse `worldToGrid` / `worldToCell`).
`PmdOrbitCamera` takes its numbers as an `OrbitConfig`: the café passes
`CAFE_3D.orbit`, which is the lake's `FISHING_3D.orbit` until it wants its
own. The device half of a view's gate is `threeViewAvailable(enabled)`
(`three-view-capability.ts`, import-free because the main chunk reads it).

## Performance budget

- Café 3D is lazy and must not put `three` in the main chunk.
- Incremental gzip budget: **155 KiB**, measured by the committed chunk spec
  with main-chunk dependencies external. A sanity floor proves three.js was
  actually bundled.
- Device pixel ratio is capped at 2. Nearest filtering means higher density
  brings little value to this art.
- Launch target: 60 fps desktop, 30 fps low phone. Quality first reduces
  shadows/decor/customers, then caps DPR; it never changes machine ticks.
- No render targets in v1. Geometry and material instances are reused by kind
  in the full renderer. Sprite animation sets remain scoped.
- Phaser and three.js never draw concurrently.

## Accessibility

The 2D door remains a complete equivalent, never an “easy mode”. The 3D
canvas is keyboard-focusable and has a stable scene description that names
lighting and carried state. Pick-up/put-down changes are announced through a
polite live region. Every visible control is a native button with an
internationalized name; focus has a high-contrast visible ring. Keyboard,
gamepad and touch expose all kitchen and camera actions. Information is not
color-only: held state is in the accessible name and live text. The night
palette keeps controls outside the canvas at AA contrast. Reduced motion
snaps the orbit goal and suppresses automatic motion.

## Full-version tickets

| Ticket | Deliverable | Depends on |
|---|---|---|
| C3D-1 | **Landed here:** second gated door, lazy lifecycle, shared orbit, blueprint geometry, same art, chef movement/interact, context loss, chunk guard, browser seam | docs 44/45 |
| C3D-2 | Attach 3D input/rendering to `RestaurantSessionService`; renderer choice local; 2D↔3D two-client probe | C3D-1 |
| C3D-3 | Render every chef and customer as scoped `PmdBillboard`s with walk/idle/eat/work presentation | C3D-2 |
| C3D-4 | All stations, vessels, held items, orders and work progress; station-art decals and textured boxes | C3D-1 |
| C3D-5 | Lobby, day card, HUD, pause, results and planning/editor parity without duplicating restaurant rules | C3D-2 |
| C3D-6 | Shared quality service, phone benchmark and automatic Full/Light choice; memory/context soak | C3D-3/4 |
| C3D-7 | Audio positioning, readable interaction target and non-color work/customer cues | C3D-3/4 |
| C3D-8 | Accessibility pass: reader script, keyboard/pad/touch matrix, 200% zoom, contrast and reduced-motion audit | C3D-5 |
| C3D-9 | Art polish using only approved DTEF/object assets; optional authored boxes require an operator art review | C3D-4 |
| C3D-10 | Make the 3D door eligible as a saved preference after parity/bench/accessibility sign-off | C3D-6/8 |

## Acceptance for the first slice

The new door opens only when enabled; the canvas draws non-blank pixels; the
Open Kitchen's current DTEF and object assets load; the leader is an
eight-direction billboard; keyboard, pad and touch can move and interact;
pickup changes the same `KitchenState` a 2D renderer reads; orbit and lighting
can change without changing that state; Leave wakes Phaser at the second
door. Unit specs own rules and chunk boundaries. One SwiftShader browser spec
owns the real door/lazy/WebGL/input seam and records the four review images.
