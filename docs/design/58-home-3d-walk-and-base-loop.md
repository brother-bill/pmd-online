# 58 — The home in 3D: walking, furniture that reads, the home chest, and the base loop

<!-- doc-followups-baseline: 1 -->

_Provenance: written 2026-10-07 by the planning run of ticket #1652, from the owner's request of the same day after trying the 3D editor (#716), and revised the same day for the owner's three decisions (§6). **Plan only.** Every claim was read in the code at `502f50fd`; line numbers drift, so a child re-reads its lines first. The decisions are the planning run's, each marked **Decided**, except the three in §6, which are the owner's._

_**Status 2026-10-12: BUILT.** Every §7 ticket has landed (2026-10-07/08), and the §6 decisions with them; [As built](#as-built-2026-10-12), after §7, maps each ticket to its PR and names what came after. Below that section this doc is still the plan, so read its "today" and "exists" as 2026-10-07._

> **Owner, 2026-10-07:** "items like tables look weird in 3D… like it's
> isometric. We have many more generations in PixelLab so we should be able
> to figure out how to do multi directions for objects perhaps? or just make
> it work better in isometric. I eventually want to swap to a 3D Paper Mario
> like world. Players should be able to move around in their house in 3D
> like in 2D. We need to really enhance the base building/crafting scene.
> Maybe a chest in the house can store items (not dungeon items since those
> are in Kangaskhan)."

Related: doc 56 (projection, the 3D view, §4), doc 57 (storage limits),
doc 53 (crafting), doc 31 (decoration objects, room effects), doc 44 (the
lake: billboards §5, budgets §8.5, measurements §9.3), doc 22 (home
building, MP-1).

---

## §0 In one screen

- **Walking in 3D is a second renderer over the SAME room scene** (§1).
  `PlotScene` keeps simulating — arcade body, colliders, door, verbs,
  prompt, presence — with Phaser stepping headless (`Game.headlessStep`, no
  draw). The three.js view draws what the scene publishes each frame. So
  collisions, doors, every interactable and co-op presence are the 2D
  room's by construction, and **nothing new goes on the wire**.
- **Walk mode mounts in place of the canvas**, under the HUD, the touch pad
  and chat, not as a full-view surface. The 3D editor stays the full view it
  is today. Interior rooms only; the yard and the plot stay 2D. (Since
  2026-10-16 a friend-plot slot's own view is walked in 3D too, read-only:
  §1.6.)
- **Characters are the lake's `PmdBillboard`**: pixel-snapped,
  eight-direction rows picked from the camera. Paper Mario's flip is a
  subset of that.
- **The 2D room stays** the simulation and the fallback (no WebGL 2, a lost context; save-data opens 3D at the Low preset since 2026-11-19). **3D is the default** (owner, 2026-10-07): #1651 flips it for the editor, and walk mode is the default the day it ships (H58-W6).
- **2D-only mode** (owner 2026-12-21): the player can no longer choose 2D. Where the device cannot draw 3D, or the room's 3D failed this session, the 2D room is the default room with nothing placed, nothing is customizable (Decorate is hidden and the editor does not open), and a notice once per visit to the house asks for a bug report (`View2dOnlyService`). The save is never changed by it.
- **Furniture gets a 3D kind** (§2): `card` (today), `box` (built from the art the row already has: top face and front face cut from the sprite), `turnaround` (PixelLab views picked by the piece's rotation), and the existing floor and wall decals. A rule assigns every row a kind, and a registry field `view3d` overrides it.
  - **Box** costs no generations and covers about 44 rows: the tables, counters, shelves, cupboards and chests. Each row's cut is measured from its pixels and confirmed by eye.
  - **Turnaround** covers the 21 pieces a box cannot draw: beds, seating, the irregular stations and the bath. The walk camera turns only ±20°, so a piece only ever shows the one view for its rotation: 78 views in all, 195–420 of the 1,515 generations left (§2.5), plus the Driftwood pilot, which is already generated.
  - **Models** (Tripo) are parked.
- **Every box and turnaround piece turns four ways, in 3D and in 2D** (§2.6). A save migration is acceptable now (owner, 2026-10-07), so the saved layout is reconciled with the registry on load, and a footprint may grow where its art needs the cells.
- **The home chest is a second door onto the same home pool** (§3). One pool is the better design for players (§3.2), not merely the cheaper one. The `chest` verb already exists on eight rows and opens the full Kangaskhan dialog; it becomes home-scoped, showing furniture, materials and tools only. Crafting already spends from storage, so the chest holds the materials the bench uses.
- **The loop's first slice** (§4) has five parts:
  - themed **furniture sets**, which give a room a cosmetic effect and make residents react;
  - **recipe discovery** on the dungeon haul;
  - by the owner's decision, two gameplay benefits: a **Reviver Seed bed** in the yard that grows on the game day under a daily cap, and **Well rested**, where a night in your own bed raises the next expedition's max belly.

---

## §1 Walking in 3D

### 1.1 What exists

- `Home3dViewComponent` (`features/home/view-3d/home/home-3d-view.component.ts`)
  is reached only from the home editor's "3D view" toggle. It sits in a
  `FullViewHost` (`Home3dOverlayService`) that covers the canvas and
  everything above it, and it parks Phaser's loop (`PhaserLoopPark`) while
  it draws.
- Residents are `PmdBillboard`s, read once from the scene when the view
  opens (`PlotScene.mountRoom` → `home3d.attachScene`), and they never move.
- Movement is `HubWorldPlayer.update()` — Phaser keys on `window`, plus
  `activeGamepad()`, which prefers the touch pad's virtual gamepad. Arcade
  physics moves the body. `refreshRoomPhysics` builds the colliders from
  `roomBlocked(room)`.
- Interactions are `resolveHomeInteract` → `PlotScene.dispatch`, and the
  prompt is `updatePrompt`, which is Phaser text.
- Presence is `DistrictScene.syncPresence`: pixels, `dir` and `mv`, every
  50 ms, plus `homeOwner` and `homeRoom`. `peersHere()` picks the ghosts in
  this room.

### 1.2 The model — Decided

**The 3D view is a renderer, never a second simulation.** There are two
ways to build it:

| | (i) Scene keeps simulating, three draws | (ii) A renderer-free room sim both views drive |
|---|---|---|
| Collisions, door, verbs, prompt, presence | the scene's own, unchanged | re-implemented outside Phaser, then both views ported to it |
| Wire | nothing new | nothing new, if the port is exact |
| Risk | two GL contexts alive (Phaser's idles) | every rule in `plot.scene.ts` (3,449 lines) moves |
| Size | five tickets (H58-W1–W5) | a rewrite of the room |

**Decided: (i).** Phaser's `Game` has `headlessStep(time, delta)`, which
runs every scene's update and skips the renderer. Walk mode swaps the
loop's callback to it instead of sleeping the loop, and swaps back on the
way out. The Phaser canvas is hidden, not destroyed, so leaving 3D is
instant and loses nothing.

**The scene publishes a frame** (`Home3dRoomFrame`), read by the view once
per animation frame. All positions are in cell-space pixels: the scene's
world px minus `ROOM_ORIGIN` (`room-map.ts`), which is the origin
`propDrawBox` uses. So `home-3d-layout.ts`'s `ground()` maps them as it
maps furniture:

- `leader`: x, y, dir (the eight directions), moving, running, sitting,
  species, and the sprite variant (`spriteVariantFor`);
- `ghosts`: one per `peersHere()` peer — id, x, y, dir, moving, species,
  and `peerSpriteVariant(peer, 'town')`;
- `residents`: species, variant, x, y, dir, moving (they wander in 2D);
- `prompt`: the text `updatePrompt` set, and the point it anchors to, or
  null;
- `roomId`.

### 1.3 Mount and lifecycle — Decided

- **Walk mode is in place.** The three canvas mounts inside
  `#game-container`, over the Phaser canvas and under `app-ui-overlay`.
  The HUD, the touch pad (a sibling below), chat and the move wheel all
  stay where they are and keep working. A full-view surface would cover
  them, and the editor needs it only because the editor is itself the
  chrome.
- **When it opens.** On entering a house room, if
  `HomeRendererPreferenceService` says `3d` and the device passes
  `home3dDeviceBlock()`. There is also a toggle outside the editor:
  - the binding `home.view-3d` (J / L3) now works in the room as well as
    in the editor;
  - walk mode shows a "2D view" chip;
  - in 2D, the editor's existing "3D view" button sets the preference, so
    closing the editor lands in walk mode.

  So touch has a way in and a way out without a new HUD button.
- **When it closes.**
  - Leaving the room: the door verb closes the 3D view before the scene
    transition.
  - The toggle: walk mode's "2D view" chip, or J / L3 in the room. These
    are the only walk-mode routes that store a choice (2D).
  - A lost context: back to 2D for the rest of this room visit, with the
    alert panel the editor view already has. Nothing is stored, and the
    alert's button only dismisses the alert: a backgrounded phone tab can
    lose the context, and that is not a choice. The next room visit walks
    in 3D again; J / L3 in the room tries 3D at once (and stores it).
  - Opening the editor: it hands over to the existing full-view editor, and
    returns to walk mode when the editor closes. That holds however the
    editor's 3D view was left: Escape and B (and its lost-context alert)
    close it without storing, landing in the 2D editor, so closing the
    editor still returns to walk mode. Only the 3D bar's "2D view" button
    and J / L3 store 2D, and then walk mode stays off until the toggle.
- **Yard and plot: never.** Only the interior is a room to walk in.
  `district.scene.ts` and the plot's outdoor map are untouched.

### 1.4 Camera — Decided

Paper Mario's camera is fixed and follows the player. The home's rooms are
small: `homeRoomsByTier` tops out at 12×8 cells, which is 6×4 world units.

**Revised 2026-10-12 (owner: "less rotating perspective"): the stage
camera.** Walk mode and the editor share `Home3dStageCamera`; doc 56 §4 has
the whole camera. For walking:

- **Framing.** Fit the whole room where it fits (landscape), measured by
  `home3dFrameDistance` at the stage pitch. Where it does not (a portrait
  phone), fit the depth and follow the leader along x only, past a small
  dead zone, with damping, clamped so the side walls stay on screen.
- **No arc.** The yaw is fixed at 0 and the pitch is the stage's (1.0 rad,
  the editor's default view too, so switching never tilts). There are no
  turn keys, buttons or stick in walk mode: Z/X reach the game, the look
  and Plan / Stage buttons are not shown, and a right-stick flick does
  nothing. Zoom (clamped) and Recenter stay, on their bindings and buttons.
  Before 2026-10-12 this was a ±0.35 rad arc at polar 0.85.
- **The entry.** When walk mode mounts, the camera swings from the 2D view's
  overhead angle down to the stage over 0.6 s (`enter()`) — the one
  deliberate rotation.
- **Reduced motion.** The follow and the entry snap instead of easing.
- **Numbers.** The stops, clamps, flick and entry live in
  `features/home/config/home-3d-stage.config.ts`; the follow's damping stays in
  `features/home/config/home-3d-walk.config.ts`. Both are siblings of
  `home-3d.config.ts`, so the camera tickets and the furniture tickets do
  not edit the same const.

### 1.5 Input — Decided

**Room-relative, exactly as in 2D.** Up on the stick walks toward the back
wall. With the yaw fixed at 0, screen-up and room-up are the same
direction. This keeps `HubWorldPlayer` untouched: there is no input
rotation in a shared class, and no difference between what a key does in
2D and in 3D.

| | Keyboard | Pad | Touch |
|---|---|---|---|
| Walk / run | arrows, WASD; sprint as bound | left stick / d-pad; sprint as bound | the touch stick (`virtual-pad.ts`), unchanged |
| Interact | E / Space | X | the pad's button |
| Camera | zoom (- / =), C | LT / RT, R3 | the view's zoom and Recenter buttons (2.5.7); no look in walk mode |
| 2D ↔ 3D | J (remappable) | L3 | walk mode's "2D view" chip; the editor's "3D view" button |

J is the default selected on 2026-10-07: V remains the global emote
wheel shortcut, including at home. Help and the view chip read the configured
binding; custom keyboard bindings, L3 and touch keep their existing routes.
Native controls and typing retain their existing input exclusions.

### 1.6 Visitors

Nothing changes on the wire. A visitor's walker publishes the same
presence, so a 2D player and a 3D player in the same room see each other.
Each sees the other in their own renderer, because ghosts come from
`peersHere()`. A visitor may switch to 3D: the frame is built from the
snapshot room `viewRoom()` already draws, and MP-1's refusals come from the
same `dispatch`.

Friend plots ([doc 22 §6.4](22-home-building.md#64-friend-plots--ticket-2018-design),
ticket #2018) render read-only in 3D walk mode, including for a deed holder
with "May decorate". A deed holder decorating their own slot, on a live or
an async visit, may use the docked 3D editor as at home: _amended
2026-11-19_ by [doc 77 §4](77-yard-editing-3d.md#4-needed-under-either-option)
(C1), which reverses this section's earlier "own-plot editing uses the 2D
editor". The view draws the store's lot and the slot's sign, and every
commit is still the store's plot write.

_As built 2026-10-16:_ the slots are three signs on the road, each opening
its own yard-shaped view in the room scene (doc 22 §6.4, option A). That
view is the **one outdoor room walk mode draws** — the yard itself and the
plot stay 2D. It is read-only for everyone: no editor, no residents, and
J / L3 and the "2D view" chip work as in a room.

- **Unsold:** the show home — model home `n`'s yard pieces, and its house
  standing on the center cell (`PlotScene.home3dLotFacts`, the 3D twin of
  `lotGroundArt`) — and a "For sale: plot n" sign.
- **Sold:** the holder's pieces on the 9×9 lot, no house, and a sign with
  their name. The room scene reads the slots again for it (`loadLotHolder`),
  so the sign says "Sold" until that read answers, and keeps saying it if
  the read fails.
- **The sign** is the road's own picture (`PLOT_SIGN_ART`) as an unlit card
  in the lot's front margin (`HOME_3D.lotSign`, `home3dLotSignPoint`),
  facing the view plane and graded by the town's light like the pieces.
  Its words are an `aria-hidden` chip over it, and the canvas's accessible
  name says them (`story.home.view3d.lot-description`), with the road
  sign's own line about the show home while unsold.
- The scene publishes the slot through `Home3dSceneSource.lot()`
  (`Home3dOverlayService.sceneLot`), which is also what lets
  `Home3dWalkService` open on a yard-shaped room.

### 1.7 Phone budget

These are the targets the walk tickets measure against. The lake's
SwiftShader floor (doc 44 §9.3) is the reference.

- **Frame rate.** At least 30 fps on the software floor at Light. Auto
  quality measures it as it does today, and drops the pixel ratio to 1 and
  the contact shadows.
- **Draw calls.** At most one per placed piece, plus 12 for the shell, plus
  one per actor. Pieces are one mesh each, a box included (§2.3). A full
  12×8 room is about 60 pieces, so about 80 calls. Today the home has no
  assertion. The scene spec gains one. (2026-11-18: the shell and the
  diorama's dressing are 16, and the lamps' glow decal on Light is one
  more, so the spec asserts pieces + 17 + actors; §1.9. 2026-11-19: the
  painted corner shade's draw is gone, so pieces + 16 + actors; §1.10.)
- **Phaser headless.** Arcade physics for one body against at most 96
  colliders. The PR body reports `bench()` with Phaser stepping, against
  Phaser parked.
- **Memory.** Phaser's context stays alive, so the walk-mode PR reports
  peak JS heap and texture count at the phone profile. If it is over
  budget, the fallback is to sleep Phaser's renderer textures for the
  room's atlases. That is a measured follow-up, not a guess built in
  advance.
- **Chunk.** The view is still behind its one `@defer`. Walk mode is a
  second import site, so `home-3d-chunk.spec.ts`'s "only importer" rule
  becomes "only these two". The 155 KB gzip budget stands.

### 1.8 Accessibility

- **Nothing is reachable only in 3D.** Every verb is the scene's
  `dispatch`, and 2D is always one key away.
- **The prompt** is a DOM chip, anchored by projecting the frame's
  `prompt` point. In 2D it is Phaser text, and in 3D it must still be
  there. The chip mirrors whatever the 2D prompt does for assistive tech
  (the ticket reads that first). It does not add a second announcement.
- **The canvas** keeps `role="img"` and a description that does not move
  with the camera. In walk mode the description also says where the leader
  stands ("by the Crafting Table") and the current prompt.
- **Reduced motion.** The camera moves only when the player walks or
  zooms it. There is no drift, shake or zoom punch, and the follow snaps
  instead of easing (§1.4). Actors animate as they do in the 2D room.
- **Focus.** In walk mode, the canvas is not a focus trap and takes no
  keys. Movement keys reach Phaser on `window`, as in 2D, and
  `scope-phaser-keyboard.ts` still scopes them.

---

### 1.9 Light — Decided (2026-11-18)

The room is lit the way the 2D room is, and the pieces take that light as
the models and the floor do.

- **Every piece is lit.** `Home3dRoom` draws its cards and boxes through
  `home3dPieceMesh`'s `lit` path (Lambert): a card's normals leaned up by
  `liftCardNormals` (`CARD_NORMAL_LIFT`, moved from the camp into
  `home-3d-room.ts`, which the camp now imports), a box's straight up. The
  camp's own call is unchanged. In the yard the town's tint reaches a lit
  piece through the ambient and key, which carry it, so `setLightTint` no
  longer multiplies the pieces; it still grades the slot's sign and the
  authored house. The cursor's ghost stays unlit.
- **The room's own light.** The 2D room's overlay (`PlotScene.applyRoomLight`):
  `resolveRoomEffects(room).light` → `LIGHT_TINT`, else
  `ambientAtHour(homeStyleAmbient(style), outdoor frame)`. The ambient and
  key colors lean from `HOME_3D.lighting.indoor` toward that tint by its
  alpha × `lighting.moodMix` (3), since a 2D alpha (0.08–0.18) is a wash
  over a picture and a light's color must move further to read the same.
  The residents (unlit billboards) are graded by the tint at its own alpha,
  as the overlay grades them. A rug or a set re-lights the room the moment
  it is laid. The view passes its structure as `Home3dSceneOptions.style`.
- **The window.** The shaft and its floor patch follow `setDaylight` from
  sunlight (`shaftColour`, `shaftStrength`) to moonlight (`moonColour`,
  `moonStrength`, `moonPatchAlpha`) and never go out. At night the key
  light, which comes from the window's side, leans `lighting.moon.rimMix`
  of the way to `moon.rimColour`: a cool rim on every card and model.
- **Lamps cast light.** `features/home/lib/furniture-light-3d.ts` is pure
  (the camp's lights reuse it): a row's `emissive` → a point light's
  color, intensity, distance (radius × `BALANCE.furnitureLight3d.reachOfRadius`),
  decay, lift and flicker (the town lamps' `lampFlicker`, held at 1 under
  Reduce Motion), the hour's strength (`1 - daylight`, indoors and in the
  yard), and `pickNearestLights`, nearest the camera's pivot first, ties by
  id. `Home3dLamps` (`home-3d-lamps.ts`) draws it:
  - **`full`:** a fixed pool of `HOME_3D.lamps.pool` (4) point lights, in
    the scene from construction to dispose. Three.js compiles every lit
    program for the number of point lights, so the count never changes: an
    idle pool light, and every one by day, sits at intensity 0.
  - **`light`, and the phone model tier** (Low, Medium, software;
    `Home3dSceneOptions.phoneTier`): the pool is hidden (one recompile, at
    the switch) and each of the nearest `lamps.glowMax` (12) lamps lays a
    soft additive glow on the floor. All of them are ONE `InstancedMesh`,
    its radial gradient made at runtime (`home3dSoftPatchTexture`, the sun
    patch's), so no art file.
  - Today's emissive rows are the four yard pieces; the emissive rows ticket
    adds the room's lamps. Nothing here reads anything but `def.emissive`.
- **Cost.** `full`: 4 point lights in every lit program's fragment shader
  (Lambert shades per fragment in today's three.js), whatever the room
  holds, and no extra draw. `light`: no point light, and one
  draw call for the glow when any lamp is lit at that hour, none otherwise.
  The walk budget is pieces + 17 + actors (16 since §1.10).

### 1.10 Surfaces — Decided (2026-11-19)

The floor and the walls read with depth, from the style's own pictures and
no new art file. The numbers are `HOME_3D.surfaces` and the diorama's
`baseboard`, `bead`, `trimShade` and `window.frameLight`.

- **Sampling.** three.js gives no anisotropy to a map whose `magFilter` is
  Nearest, and a Nearest map with no mipmaps shimmers as the floor runs
  away from the stage camera. So the floor's and walls' repeats are Linear,
  mipmapped and anisotropic (`crispSurfaceTexture`), and their Lambert
  program samples them crisp (`crispSurfaceSampling`,
  `shared/lib/three/crisp-surface.ts`). Where a texel covers more than a
  pixel, the sample is snapped to its center and eases across a seam over
  one pixel, the cards' rule (`crispTexelPosition`). Where it covers less,
  the hardware filters it with `textureGrad` on the true derivatives.
  Close up the texels stay square, and far off they neither shimmer nor
  smear. Anisotropy is 8 on Full and 2 on Light, capped by the GPU, and
  both tiers are mipmapped. A tier switch re-uploads only those few
  pictures.
- **Corner occlusion.** The painted black strips are gone, and with them
  one transparent draw. Each papered surface (the floor and both standing
  wall faces) carries an `aoMap` made at runtime (`home-3d-surfaces.ts`,
  one R8 byte a texel, 8 texels a cell). The floor darkens towards the back
  and left walls, and a little towards the low side wall and the front lip.
  A wall face darkens up from the floor, down from the beam and out of the
  inside corner. Shades multiply, so the corner is the darkest. An `aoMap`
  takes down only indirect light, so the shaft, the key and a lamp still
  fall into the corner.
- **Per-cell light.** In the same map, each floor cell's indirect light is
  taken down by up to `cellVariation` (10%). The amount comes from a fixed
  `mulberry32` stream (`cellSeed`), never the gameplay stream. It steps on
  the cell grid, which is the editor's grid, so a big floor stops reading
  as one stamp without blurring where a cell is.
- **Trim.** A capped baseboard runs along the foot of both standing walls,
  and a bead molding runs under the beam's room edge. Beam, posts, bead,
  baseboard, lip and window frame are shaded as trim: a face turned up is
  ×1.25, one turned down ×0.7. All of it is in the wood's one batch.
- **The window's light on the wood.** The wood's Lambert program gains one
  emissive term: each vertex's share of `pmdWindowLight`, which
  `setDaylight` turns from the sun's color (×0.32) to the moon's (×0.12)
  as it turns the shaft. The frame's reveal and sill and the cross bars
  take it all, the frame's room face 0.3 of it, and the lip's room side
  and top 0.22. Three's own lights (the room's mood ambient, the key with
  its moon rim, a lamp's point light on Full) still light the wood as
  before. It is the same on both tiers, with no light and no draw added.
- **Unchanged.** The see-through occluders, the open front and low right
  side (the cutaway), the cursor and the editor's grid (one picture a
  cell, one a column), the yard, and the pieces.
- **Cost** (a 12×8 room, the house style's 24×24 floor and 24×48 wall,
  `home-3d-surfaces.spec.ts` holds both):

  | | Light | Full |
  |---|---|---|
  | Shell draws, before → after | 15 → 14 | 15 → 14 |
  | Shell textures, before → after | 11,136 B → 23,742 B | 11,136 B → 23,742 B |
  Outside the shell, and unchanged: the contact shadows (+1 draw on both
  tiers) and, on Light, the lamps' glow (+1 when a lamp is lit). The
  +12.6 KB is the mip chains (+760 B floor, +1,528 B wall) and the
  three occlusion maps (7,162, 2,050 and 1,234 B), less the shade strip's
  128 B. The walk budget is pieces + 16 + actors.

## §2 Furniture that reads in 3D

### 2.1 Why a table looks like a cut-out

`home3dPiece` stands every `object` row up as one card at its footprint's
front edge (`home-3d-layout.ts:196-238`). A doc 56 picture is a top face
`footprint.h × 16` px deep over a front face: the cut is at
`art.h − standing height`, with the top face at the top of the picture. So
the card shows a table top standing on end. From straight ahead that is
the 2D picture. Orbit 30° and it is a flat sign. Surface items guess the
top at 55% of the host's height (`HOME_3D.surfaceTopFraction`), because a
card has no top to measure.

### 2.2 The three options, measured

| | (a) turnaround (PixelLab 8-direction) | (b) box from existing art | (c) generated model (Tripo) |
|---|---|---|---|
| Cost per piece | 20 generations (measured, Driftwood Table, 2026-10-07) | none (code only) | an operator session per piece, plus retopology and texture work |
| Coverage this cycle | 1,515 generations ÷ 20 = **75 pieces at most**, which is 29% of 258 rows. Planned: 21 pieces, 78 views (§2.5) | **every row given a `boxTop`**, about 44 (§2.4) | a handful |
| Reads at ±40° | yes: a picture of the piece from that angle | yes: real top, front and sides | yes |
| Pixel style | PixelLab's, close to the 2026-10-04 batches. **Not** doc 56's projection (it shows side faces), so it is 3D-only: 2D keeps the front-on art | the piece's own pixels: top and front at the 2D texel density (24 source px a cell). Sides are a squeezed, shaded copy of the front | smooth-shaded mesh beside pixel sprites, the look doc 44 D2 warned "most likely to look pasted-on" |
| GPU | 8 views × 68² = one 544×68 strip, about 145 KB RGBA | none beyond the existing sheet | a mesh + texture per piece |
| Draw calls | 1 (a card that swaps its UV region) | 1 (one mesh, one texture, UV regions) | 1+ |
| Rotation (doc 56 (e)) | **solves it in 3D**: rot 1 is a different view, not a squashed one | solves it: the box turns with the footprint | solves it |
| Fails on | consistency across 70 runs; the camera elevation must match the run's setting | pieces that are not boxes: chairs (the backrest is not a top), beds with headboards, sofas, round things, plants | style |

**Decided: (b) for every boxy piece, (a) for the pieces a box cannot draw,
in budget order. (c) is parked** (§5).

### 2.3 The box — how it is cut

From the row's own sheet and its `propDrawBox`:

- **Width** is the art's width. **Depth** is `footprint.h × cellWorld`
  (rotated footprint). **Height** is the standing height,
  `(art.h − boxTop − feet) × worldPerPx`.
- **`boxTop`** is the display px of the top face at the top of the
  picture, and **a row declares it**. It is not derived. Doc 56's
  `art.h = footprint.h × 16 + standing height` holds only as a bound
  (rule (b) fires when art is shallower than the footprint, never when it
  is deeper or equal). The real art foreshortens its tops: `table` is
  32×32 on 2×2, `crate` is 16×16 on 1×1, and both have a standing height
  of 0 by the formula and a visible front by eye. So the cut is
  **measured**, by a heuristic in the audit script, confirmed by a human
  on the contact sheet, and written on the row. The heuristic is the
  first row from the top where the 1 px `#635A63` outline runs at least
  70% of the opaque width, which is the top face's front edge.
- **A stretched top is flagged, not refused.** The top strip is
  `boxTop` px of art laid over `footprint.h × 16` px of floor, so a
  shallow top stretches. Nearest sampling keeps it crisp but blocky. The
  contact sheet prints the stretch, and over 2× is the human's call.
- **Faces.**
  - The top quad samples rows `[0, boxTop)`. The front quad samples
    `[boxTop, art.h − feet)`.
  - The two sides sample the front strip, squeezed to the depth: a
    table's side shows its two legs, and a cupboard's side shows a panel.
    The side away from the light (top-left, doc 31 §3) is shaded 20%
    darker.
  - The back face is a flat panel in the front strip's most common opaque color, shaded 35% darker, inside a 1 px `#635A63` edge. Only a piece turned to rot 2 shows it (§2.6).
  - Every face is alpha-tested like today's card, so a round table top or
    the gap between legs stays transparent.
- **One mesh, one texture.** A `BufferGeometry` of five quads with UVs into
  the piece's one image, and the shade in vertex colors. One draw call, as
  the card was.
- **Surface items** stand on the box's real top, at its height, on their
  own cell. `surfaceTopFraction` stays only for card hosts.
- **Rotation.** All four (§2.6). Rot 1 and 3 swap width and depth with the footprint, and the faces turn with the box. That fixes (e) for every box row in 3D, and in 2D through the composed views of §2.6.
- **The ghost** for a held box piece is a box at `ghostOpacity`.

### 2.4 The rule, and the field — Decided

`furniture3dKind(def): Furniture3dKind` in a new, pure
`shared/lib/home-layout/furniture-3d-kind.ts`:

```ts
export type Furniture3dKind = 'floor-decal' | 'wall-decal' | 'card' | 'box' | 'turnaround';
```

**The resolved kind** is decided by these rules, in order:

1. **`layer` floor or rug** → `floor-decal`. **`wall`** → `wall-decal`.
   **`surface`** → `card`. This is today's behavior, unchanged.
2. **`def.view3d`** wins when set: `'card' | 'box' | 'turnaround'`. It is
   the escape hatch, and the spec refuses `box` without a `boxTop` and
   `turnaround` without a `turnaround` sheet.
3. **`def.turnaround`** is set (its `Turn4_`, `Turn2_` or pilot
   `Turn8_` sheet is in the live manifest, §2.5) → `turnaround`.
4. **`def.boxTop`** is set → `box`.
5. **Everything else** → `card`.

The two new fields are:

- `boxTop?: number`, in display px (half-px steps, like `feet`);
- `turnaround?: { sheet: string; art: { w: number; h: number }; feet?: number }`.
  The `art` box is the size the view draws in display px, so a turnaround
  stands on its footprint at the 2D piece's size.

**Who gets a `boxTop`** is a policy, because the rule only reads what a
human confirmed. The candidates are the `object` rows that hold or store
things. That means `surfaceSlots > 0`, or `table`, or `station`, or
`interact` ∈ {`chest`, `read`}, or `category` ∈ {`storage`, `workshop`},
or `category: 'tables'` with one of the first three.

The `tables` category is narrowed because lighting folds into the tables
shelf. On 2026-10-07 a bare `tables` test caught six lamps and a
candelabra. The candidates leave out:

- round or slung shapes, which stay cards: barrels and bins, baskets,
  pots, the hammock;
- the pieces in §2.5's turnaround list.

Measured on the 2026-10-07 registry, that is **about 44 rows**:

- chests and crates: `chest`, `chest_open`, `storage_box`, `crate`,
  `extra_crates`, `winter_present`, and the three blocks;
- shelves and cupboards: `bookshelf`, `bookcase_wide`,
  `extra_bookcase_tall`, `pokeball_shelf`, `plank_shelf`, `trophy_shelf`,
  `dresser`, `extra_dresser_small`, `wardrobe_closet`,
  `extra_wardrobe_small`;
- tables and desks: `table`, `driftwood_table`, `dining_table`,
  `plank_table`, `stump_table`, `stump_table_indoors`, `chess_table`,
  `card_table`, `gummi_table`, `pool_table`, `desk_study`,
  `extra_desk_writing`, `crafting_table`;
- the kitchen and bath: `stove`, `kitchen_stove_small`, `kitchen_counter`,
  `kitchen_fridge`, `kitchen_microwave`, `bath_sink`;
- the rest: `fireplace`, `extra_fireplace_small`, `aquarium`,
  `arcade_cabinet`, `piano_upright`, `market_stall`.

Six of these are doc 56 `new-art` rows whose 2D problem is rotation only
(`stove`, `trophy_shelf`, `aquarium`, the (e) list), and in 3D the box
fixes them.

The audit JSON gains `kind3d` and, for each candidate, `boxTopProposed`.
The contact sheet gains a box-cut panel: the top strip and the front strip
side by side, the cut line, and the stretch factor.
`furniture-registry.spec.ts` already fails on a JSON that no longer
describes the registry, so `kind3d` is held to the rows the same way.

**Expected kinds once the policy and §2.5 have landed:** 35 floor decals,
26 wall decals, about 44 boxes, about 22 turnarounds (21 and the pilot), and about 131 cards.
The cards are the 13 surface items and the small or round standing pieces
(lamps, pots, plants, dolls, statues, stools without a turnaround), which
read as a picture from any angle in a ±40° arc, as Paper Mario's props do.

### 2.5 The art list for turnarounds

**Which pieces.** A turnaround goes to a piece that a box cannot draw, that the player walks up to, and that reads worst as a card today. That means seating and beds (a backrest or a headboard is not a top), the irregular stations, and the bath. They are ranked worst first: deep footprint, rotatable with a non-square footprint (doc 56 (e)), an interactive verb, seating, then area.

Excluded:
- `outdoor` and yard-only rows (the yard is not walked in 3D);
- plants;
- 1×1 statues and dolls;
- the §2.4 box rows;
- **the seven round stools**: they do not turn, so a turnaround would show exactly one view, which is a redraw, not a turnaround. A card reads nearly right for a cylinder.

**How many views a row shows.** The walk camera's yaw is fixed at 0, and the editor's looks stop at ±0.35 rad (±20°) (the stage camera, doc 56 §4). PixelLab's eight views are 45° apart, so the edge between two views is 22.5° from each, and the camera never crosses it.
- So a piece is always seen in the one view for its rotation: rot 0 → S, rot 1 → E, rot 2 → N, rot 3 → W. Rotations are quarter-turns clockwise, so a quarter-turn brings the piece's east side to face the camera.
- The diagonal views are never shown. The 3D editor's looks keep the same view and turn the card to the view plane rather than switching.
- So a row needs **one view per rotation**. A piece that looks the same turned half-way round needs two, S and E, drawn mirrored for N and W.

| # | Row id | Footprint | Rotations now → after §2.6 | Views shown | Why a box cannot draw it |
|---|---|---|---|---|---|
| 0 | `driftwood_table` | 2×2 | 2 → 4 | 4 of its 8 (pilot, already generated) | also a box candidate: the pilot shows the owner both looks |
| 1 | `bed` | 2×3 | 4 | 4 | headboard |
| 2 | `bunk_bed` | 2×2 | 2 → 4 | 4 | two tiers and a ladder |
| 3 | `bench` | 2×1 | 2 → 4 | 4 | backrest |
| 4 | `sofa_cozy` | 2×1 | 1 → 4 | 4 | backrest and arms |
| 5 | `bed_double` | 2×2 | 2 → 4 | 4 | headboard |
| 6 | `bed_canopy` | 2×2 | 2 → 4 | 4 | canopy posts |
| 7 | `patchwork_quilt_bed` | 2×1 | 1 → 4 | 4 | headboard |
| 8 | `bathtub` | 2×1 | 1 → 4 | 4 | clawfoot tub, taps at one end |
| 9 | `snorlax_beanbag` | 2×1 | 1 → 4 | 4 | a body, not a box |
| 10 | `kotatsu` | 2×1 | 1 → 4 | 2 (S, E; symmetric) | quilt skirt; the 2D redraw failed twice |
| 11 | `chair_soft` | 1×1 | 4 | 4 | backrest |
| 12 | `chair_wood` | 1×1 | 4 | 4 | backrest |
| 13 | `extra_armchair_leather` | 1×1 | 2 → 4 | 4 | backrest and arms |
| 14 | `toys_rocking_horse` | 1×1 | 2 → 4 | 4 | a side-on animal |
| 15 | `hammock` | 2×1 | 1 → 4 | 2 (S, E; symmetric) | slung cloth between posts |
| 16 | `spinning_wheel` | 1×1 | 1 → 4 | 4 | a wheel side-on; a station |
| 17 | `potters_wheel` | 1×1 | 1 → 4 | 4 | seat on one side; a station |
| 18 | `anvil` | 1×1 | 1 → 4 | 2 (S, E; symmetric) | horn profile; a station |
| 19 | `loom` | 2×1 | 1 → 4 | 4 | open frame, bench on one side; a station |
| 20 | `sewing_machine` | 1×1 | 1 → 4 | 4 | a station |
| 21 | `bath_toilet` | 1×1 | 1 → 4 | 4 | curved |

**Budget.** Batch 1 (rows 1–10) is 38 views; batch 2 (rows 11–21) is 40. That is 78 in all.
- The measured cost is 20 generations for 8 views, about 2.5 a view.
- If the tool can draw only the needed cardinal views at that rate, 78 views cost about 195 generations.
- If only the 8-view run exists, 21 pieces cost 420, and the diagonals are not uploaded.
- Either way that is at most 420 of the 1,515 left this cycle (resets 2026-11-04). Batch 1 is capped at 200 and batch 2 at 220. Batch 1's first piece measures the real cost.

**The art spec** applies to every batch:
- **Tool:** PixelLab, with the row's current 2D sheet as `reference_image`, at the Driftwood run's view/elevation setting (recorded on #1659).
- **Canvas:** 68×68 for two-wide pieces, 48×48 for 1×1 pieces (or the nearest size the tool allows, recorded).
- **Frames:** only the views the row shows, in the order S, E, N, W (4) or S, E (2), with the piece's front facing south. One horizontal strip per piece: centered, a common baseline, at most 1 source px of empty space under the feet.
- **Key:** `objects/Turn4_<row id>` or `objects/Turn2_<row id>`, listed in `objects/manifest.json` with its frame size and count. The pilot keeps its 8-frame `Turn8_driftwood_table` and uses frames 0, 2, 4 and 6. Nothing overwrites an existing key.
- **2D:** rot 0 keeps the doc 56 front-on art. Rot 1–3 draw the E, N and W frames (§2.6).

The batches are:
- **pilot:** row 0, upload only (#1659);
- **batch 1:** rows 1–10, after the renderer has shipped on the pilot (H58-F3);
- **batch 2:** rows 11–21, after batch 1 has been seen in the game.

### 2.6 Rotation, footprints and height — Decided

The owner, 2026-10-07: a save migration is acceptable ("we don't have many players yet, so we should opt to make larger improvements").

**Every box and turnaround piece turns four ways.** Every box row and every §2.5 row gets `rotations: 4`. Raising `rotations` needs no migration: the contract and the save already carry `rot` 0–3, and `validatePlacement` only refuses `rot >= rotations`.
- **3D.** A box turns its faces (§2.3), and shows its back panel at rot 2. A turnaround shows the view for its rotation (§2.5).
- **2D, box rows.** The rot 1–3 pictures are composed at load from the row's own cut:
  - the top strip turned 90°, 180° or 270° (exact, because the top face is drawn straight from above), rescaled to keep the art's foreshortening;
  - over the side strip at rot 1 and 3, or over the back panel at rot 2.
- **2D, turnaround rows.** A turnaround draws its E, N or W frame at the rotated footprint's width.
- So doc 56's (e) clears for both kinds. A turned piece showing its side is what turning means; doc 56's no-side-face rule governs the rot-0 drawing.
- `rotatedTexture` and `artRot` remain for hand-drawn rot-1 art.
- A box whose turned views read wrong on the contact sheet keeps fewer rotations, listed with the reason. (H58-R1, H58-R2.)

**Footprints may grow.** Doc 56 §1.2 let a footprint only shrink, because a larger one could make a saved placement overlap. Now the editor's load reconciles the saved layout with today's registry (H58-M1):
- each placement, in save order, is kept if `validatePlacement` accepts it among the placements already kept (door path included);
- otherwise it goes back to home storage, and the player is told once how many pieces did.
- This runs on every load, so it covers every later registry change too.
- The first users are the three statues, 1×1 → 2×1: the cells their 32 px art covers (H58-M2).

**Height is derived, not stored per placement.** "Stored height for the layout" is read here as an elevation saved on each placement (stacking, or hanging a picture higher). It is not built.
- A box's height already comes from its row (`boxTop`), and surface items stand on the host's real top.
- So what an elevation would add is stacking. Instead, every box row becomes a surface host (H58-S1: its slots are its footprint cells unless the row says otherwise). That gives a plant on the dresser and a lamp on the counter with no new field.
- A stored elevation would need a contract widening (`HomePlacementSchema` is a `z.object`, so api-time must redeploy with it), an editor raise/lower verb and a 2D draw offset, all for pieces floating above what holds them.
- Parked (§5).

---

## §3 The home chest

### 3.1 What exists

- **The chest is already placeable.** The `chest` verb is on eight rows:
  `chest`, `chest_open`, `storage_box`, `dresser`, `wardrobe_closet`,
  `extra_dresser_small`, `extra_wardrobe_small` and `kitchen_fridge`
  (`furniture-registry.ts`). `dispatch` opens `StorageDialogComponent`
  (`plot.scene.ts:1989`). That is the **whole** Kangaskhan dialog, with
  dungeon items, the traveling-Pokémon tab and every filter. A visitor is
  refused (MP-1).
- **Home storage is a derived pool** (doc 57 §1): `storagePoolFor(itemId)`
  is `home` for furniture, materials and tools (`BASE_CATEGORIES`) on the
  one `pmdStorage` collection.
- **Crafting already spends from storage.** `craftCounts` / `spendPlan`
  (`shared/lib/craft-resolver/craft-resolver.ts`) count the bag's loose copies,
  then storage's free copies, then its locked ones. So "stations draw from
  home storage directly" is **true today**. Nothing has to move into the
  bag to craft. The only gap is that the chest at home shows dungeon items.

### 3.2 Second door or own container — Decided: second door

| | Second door onto the home pool | Per-chest containers |
|---|---|---|
| Save | none | a new collection (or a `containerId` on `pmdStorage` rows), a schema bump and migration, and the save-schema fixture |
| Contract / api-time | none | `PmdStorageEntrySchema` is a `z.object`, which strips unknown keys. A `containerId` on the synced `storage` array is a widening, so it needs a contract change and an api-time redeploy shipped together. Otherwise an old server silently empties every chest into the shared pile on the next restore |
| Limits | doc 57's, unchanged | per-chest capacities, plus a rule for picking up a full chest (refuse? spill into which pool?) |
| Crafting | unchanged | the resolver learns containers, or the bench reaches only some chests |
| Kangaskhan | still shows Base & garden (the same rows) | must not, or two doors disagree |

The chest is a **home-scoped view** of the dialog:

- the **Base & garden** set only;
- the **home limit's counter** only;
- **no** traveling-Pokémon tab;
- the bag side **offers to deposit only home-pool items**. A dungeon item
  in the bag shows a one-line note that it goes to Kangaskhan.

Kangaskhan's counter is unchanged and still reaches the same rows. Doc
57's limits stand. Every chest row opens the same pool. A wardrobe and a
fridge are skins on one door, which is honest: a player who puts wood "in
the fridge" finds it in the chest.

**Why one pool, on the design's merits.** The owner accepts a migration (2026-10-07), so the table's save and contract rows no longer decide this. The design does:
- **Crafting reads one pool.** The bench spends from storage (§3.1). With per-chest contents, either the bench searches every chest, which makes the chests folders rather than containers, or it reaches only some. Then a player stands at the anvil missing iron that is in the kitchen.
- **No hunt.** Every chest, wardrobe and fridge opens everything. Animal Crossing's home storage works this way. Stardew Valley's per-chest storage is the one its players most often mod around.
- **The owner's line is already the pool's line.** Home items stay at home and dungeon items at Kangaskhan, by category (`storagePoolFor`).
- **Order is a view, not a container.** If players want tidiness, the chest's view can sort and filter by kind (materials, tools, furniture) without changing where anything is.

Per-chest contents stay parked (§5) for the day "what is in which chest" becomes a decorating choice.

---

## §4 The loop

### 4.1 What the home gives back today

- **Crafting** (doc 53, mostly built): 63 recipes and 6 stations.
  - Outputs: 6 refined materials, 16 tools, 6 stations, 13 craft-only
    pieces, 18 pieces gated off the Wares counter (the owner's 2026-10-05
    rule: a recipe-made piece is crafted, not sold) and 4 wardrobe pieces.
    Nothing consumable.
  - Discovery: 8 starters, and scrolls from the workshop shelf only.
  - Doc 53's other two sources, the haul's rare roll (§2.1) and the prize
    walls (CR-8), were never built.
- **Room effects** (doc 31 §2.2): ambience, mood, light and tint, closed
  vocabularies. Declared by swatches and three furniture rows. Mood
  drives what residents do (`MOOD_BEHAVIOUR`). The header's hard rule:
  **cosmetic-plus, never a combat or economy stat**.
- **The verbs:** sleep (advances the day, rolls the garden), sit, read,
  play (a table's game, paid from the player's own save), water, craft.
- **Visits:** friends walk your rooms (co-op live, or the published
  snapshot).
- **Nothing** scores a room, completes a set, or reacts to decorating.

### 4.2 The first slice — Decided

Five features. The first three are cosmetic-plus. The last two are gameplay benefits, which the owner decided on 2026-10-07 (§6 Q2):

1. **Furniture sets.** A set is 4–6 existing rows that read as one theme.
   The art batches already group them: `docs/art/new-furniture-2026-10-04*.json`'s
   `set` field, 23 groups.
   - A room "completes" a set with at least `minPieces` distinct members
     placed in it.
   - A completed set gives the room that set's **room effect**, from the
     closed vocabulary (fireflies in the Driftwood Cove, `cosy` in the
     Cottage Kitchen). It fills only the fields the room's swatches leave
     empty, so a chosen swatch still wins.
   - Completing a set announces it in the editor's live region ("Set
     complete: Driftwood Cove — fireflies drift here now"). The editor
     gains a **Sets** panel with progress ("3 / 4, missing: Driftwood
     Stool"), which is the shopping and crafting list.
   - Residents react (§4.2.2).
   - Pure: `furnitureSetsIn(room)`, `setEffects`, resolved by
     `room-effects.ts`.
   - No save change: a set is derived from placements, as the storage pool
     is derived from the item id.
   - Visitors see the effect, because the snapshot carries the placements.
2. **Residents notice.** `HomeResidentsService.lineKey` gains room
   context: a completed set, the room's mood, and a piece crafted since the
   last visit. Talking to a resident in a finished room says so. No wire,
   no save.
3. **Recipe discovery on the haul.** This is doc 53 §2.1 / §3.3's rare
   roll, as designed there. A dungeon clear's haul may teach one
   **unknown** scroll recipe tagged for that dungeon's `themeTags`. It is
   seeded from `hashString(dungeon id + run seed)`, never `gameplayRng`,
   and the results line is "📜 Learned: …". It gives the home loop a reason
   to go out: a set's missing piece is a recipe a biome teaches.
4. **A Reviver Seed bed.** The owner: "being able to grow Reviver Seeds in a yard". It extends the garden (doc 31 §2.1, `shared/lib/garden/garden.ts`); it does not copy it.
   - **The bed.** `crop_bed_reviver` is a yard-only, floor-layer, 1×1 row, made at the Crafting Table from a scroll recipe. Its crop comes from its row (`CROPS` in `shared/config/crops.config.ts`), the way a flower's species comes from its bed (`FLOWER_SPECIES_ROW`). Placing it plants it as a `seed`.
   - **No contract change.** It uses the flower state already on the wire (`stage`, `wateredDay`, `birthDay`, with `genes` set to `'000'`).
   - **Growth.** The day roll grows it one stage per watered day, rain included: seed → sprout → bud → ripe, three watered days. It never breeds, never wilts and never turns to weeds; a dry crop just waits.
   - **Harvest.** Pressing the water verb on a ripe crop harvests it instead. It pays `BALANCE.homeCrops.reviverYield` (1) Reviver Seed through the grant ledger (`harvest:<instance>:<day>`), and the bed returns to `seed`.
   - **Daily cap.** `BALANCE.homeCrops.harvestsPerGameDay` (1) applies across the whole plot, on the server game day (`ServerClock`, under #1453's trusted-clock rule), stamped in town records as `home.harvest`. So a yard full of beds still yields one Reviver Seed a day.
   - **Visitors** are refused (MP-1), as they are for watering.
5. **Well rested.** A night in your own bed (`recordHomeSleep` advancing the game day) marks you rested.
   - **Which runs.** The next **expedition** you start that game day or the next. That is any run where `capRunKind() === 'expedition'`: registry dungeons, rescues and party runs. Never the Pit, a raid, a dojo bout or a spar.
   - **What it gives.** The run's max belly is raised by `BALANCE.home.restedMaxBellyBonus` (20), the belly starts full at that max, and the log says so.
   - **Limits.** One run per night; nothing carries over.
   - **When it is spent.** `startRun` arms the take and the run's first floor spends it (`DungeonRunService.takeRestedBellyBonus`). So a run start that never reaches the dungeon spends nothing, and the excluded kinds leave the stamp for the next expedition.
   - **Resumes.** The bonus is parked with the run (`PmdRunState.restedBellyBonus`, run-state schema v10). A resume, or a rejoin of your own co-op run, keeps the saved bonus and belly. It spends no new stamp.
   - **Why not a full belly.** The owner's example ("start the next run with a full belly") is already true of every run (`startDungeon` sets 100/100), so the bonus is a bigger belly instead.
   - **Party runs.** Belly is per client and no wire carries it, so the bonus is your own belly only.
   - **Goldens.** A run that is not rested gets a bonus of 0, so the combat goldens hold.

**Set membership lives in the sets table, not on the rows:**
`features/home/config/furniture-sets.config.ts` holds, per set, its id, name key,
`members` (furniture ids), `minPieces` and effect. Its spec checks that
every member resolves in the registry and that no piece is in two sets.
Keeping the list there leaves `furniture-registry.ts` to the furniture
tickets, which edit many of the same rows. The first slice ships **six**
sets. The ticket picks them from the 23 art groups, preferring groups whose
members can all be obtained today (Wares, crafted, prize).

---

## §5 Parked ideas

- **Generated 3D models (Tripo) for hero pieces.** Only if box and turnaround leave a piece that still reads badly. It needs a style test first (doc 44 D2's warning about smooth meshes beside pixel sprites). **Taken up by [doc 67](67-base-camp-3d.md) (2026-11-02)** for the camp, not the room: the owner approved the camp's vertical slice (draft PR #1243, which also holds the Tripo pilot models) and decided the models render smooth; `PmdModelLibrary` and 142 placeholder slots are built, and doc 67 §7.1 lists the models still to produce.
- **Per-chest contents.** Parked on design grounds (§3.2), not cost.
- **Diagonal turnaround views.** The walk camera never shows them (§2.5); only a free camera would.
- **A stored elevation per placement (stacking).** §2.6.
- **The yard in 3D.** The plot is a district map with terrain and colliders authored in Tiled. Interiors first. **Taken up by [doc 67](67-base-camp-3d.md) (2026-11-02)**: the Forest camp's outdoor plot has an opt-in 3D view, with an authored heightmap and prop colliders on Forest only.
- **More crops.** Max Reviver, Oran Berry, Apple: one `CROPS` row each, once the Reviver bed has been played. The daily cap is per plot, so a new crop shares it unless the owner says otherwise.
- **Comfort score.** A per-room number from pieces, sets and light. Now that the home may give benefits, it could scale one, but not before §4.2's two have been played.
- **Set bonuses beyond cosmetics.** For example, a completed bedroom set raising the rested bonus. Same condition as the comfort score.
- **Trophy display.** First clears grant a surface trophy for `trophy_shelf`. It needs trophy art.
- **Recipe prize kind on the yard and pond walls.** Doc 53 CR-8, unbuilt.
- **A "Storage Chest" starter recipe.** A bigger crafted chest as a new player's first make. It needs a new row and art.
- **Breaking furniture down into materials, and harvesting trees.** Doc 53 §2.4.
- **Visitor guestbook.** It needs a peer write into the host's save, which crosses MP-1's line, so it needs a design first.

---

## §6 Owner decisions, 2026-10-07

**Q1. When does 3D become the default home renderer? — Now.** #1651 flips the default for the editor. Walk mode is the default the day it ships (H58-W6), with no further gate. 2D stays selectable forever (the room toggle, J / L3, and the stored preference), and it is the only renderer on a device that fails the gate.

**Q2. May a home give back more than cosmetics? — Yes.** The owner: "being able to grow Reviver Seeds in a yard or some other simple buff".
- Doc 31's "never a combat or economy stat" rule is amended for exactly two features, both in §4.2: the Reviver Seed bed and Well rested.
- Both are bounded daily, never apply in spars, the dojo or the Pit, and keep every number in `balance.config.ts`.
- Room effects stay cosmetic-plus.
- The options not picked stay unbuilt: visitor tips (money-like), crafting discounts (economy-like) and recruit appeal. Any of them is a new owner decision.

**Q3. A save migration is acceptable.** The owner: "we don't have many players yet, so we should opt to make larger improvements". What it changed in this plan:
- footprints may grow, reconciled on load (§2.6);
- four-way rotation needed no migration at all (§2.6);
- the chest stays one pool on its design merits (§3.2).

---

## §7 Tickets

The tickets are filed as children of #1652. Acceptance checks live on each
ticket. The walk tickets and the furniture-kind tickets come before any
art spend. The turnaround renderer is proved on the one sheet that already
exists (the Driftwood Table) before the operator generates anything more.

| Id | Ticket | Deliverable | After |
|---|---|---|---|
| H58-C1 | #1655 | The home chest opens home storage only (§3.2) | — |
| H58-W1 | #1656 | `PhaserLoopPark` can keep the loop stepping headless (§1.2) | — |
| H58-W2 | #1657 | The room scene publishes `Home3dRoomFrame` (§1.2) | — |
| H58-F1a | #1658 | 3D-kind fields, `furniture3dKind`, the audit's `kind3d` (§2.4) | — |
| H58-A1 | #1659 | **Art (operator):** upload the Driftwood pilot (§2.5) | — |
| H58-L1 | #1660 | Furniture sets: table, resolver, room effects (§4.2) | — |
| H58-L4 | #1661 | Recipe discovery on the biome haul (§4.2) | — |
| H58-W3 | #1662 | Actors move in the 3D view | W2 |
| H58-F1b | #1663 | Box cuts measured and written (§2.4) | F1a |
| H58-F2 | #1664 | The box renderer (§2.3) | F1a |
| H58-W4 | (#—) | Walk mode (§1.3–1.5) | W3, W1 |
| H58-F3 | (#—) | The turnaround renderer, view by rotation, on the pilot | F2, A1 |
| H58-L2 | (#—) | Sets in the editor | L1 |
| H58-L3 | (#—) | Residents notice a finished room | L1 |
| H58-W5 | (#—) | Walk-mode parity (§1.7–1.8) | W4 |
| H58-R1 | (#—) | Box pieces turn four ways in 3D and 2D (§2.6) | F1b, F2 |
| H58-R2 | (#—) | Turnaround pieces draw turned views in 2D (§2.6) | R1, F3 |
| H58-A2 | (#—) | **Art (operator):** batch 1, 38 views (§2.5) | F3 |
| H58-F4 | (#—) | Wire batch 1 | A2, R2 |
| H58-A3 | (#—) | **Art (operator):** batch 2, 40 views (§2.5) | F4 |
| H58-F5 | (#—) | Wire batch 2 | A3 |
| H58-W6 | (#—) | Walk mode is the default when it ships (§6 Q1) | W5, #1651 |
| H58-D1 | (#—) | This revision | — |
| H58-M1 | (#—) | Layout reconcile on load (§2.6) | — |
| H58-M2 | (#—) | The statues take 2×1 (§2.6) | M1 |
| H58-S1 | (#—) | Every box piece is a surface host (§2.6) | F1b, F2 |
| H58-G1 | (#—) | Crop beds: rules and the Reviver bed row (§4.2) | — |
| H58-G2 | (#—) | Tending and harvest with the daily cap (§4.2) | G1 |
| H58-GA | (#—) | **Art (operator):** the Reviver crop sprite | — |
| H58-G3 | (#—) | The Reviver bed recipe and its art | GA, G1, L4 |
| H58-B1 | (#—) | Well rested: a night in your bed marks you rested (§4.2) | — |
| H58-B2 | (#—) | Well rested raises the next expedition's max belly (§4.2) | B1 |

## As built (2026-10-12)

Read from `git log` and the code on 2026-10-12. The PR numbers are pmd-online's; the ticket ids are §7's. Line numbers drift.

| Id | PR | What landed |
|---|---|---|
| H58-C1 | #733 | The chest opens `StorageDialogComponent` with `scope: 'home'` (`plot.scene.ts`, the `'chest'` verb) |
| H58-W1 | #734 | `PhaserLoopPark` (`shared/lib/rendering/phaser-park.ts`) can keep the loop on `Game.headlessStep` |
| H58-W2 | #740 | `roomFrame()` (`features/home/scenes/room-frame.ts`) publishes the per-frame `Home3dRoomFrame` |
| H58-F1a | #735 | `view3d`, `boxTop` and `turnaround` on `FurnitureDef`; `furniture3dKind` (`shared/lib/home-layout/furniture-3d-kind.ts`); the audit's `kind3d` |
| H58-F1b | #742 | Cuts measured from the pixels (`src/testing/fixtures/furniture-box-cuts.json`): 19 of the 44 candidates; the rest stay cards, with reasons in `BOX_CUT_REJECTED` (`features/home/lib/projection-audit.ts`). §8 item 10 has the detail |
| H58-F2 | #743, #750 | The box renderer (`features/home/view-3d/home/home-3d-box.ts`) |
| H58-A1, F3 | #757 | The Driftwood pilot (`Turn8_driftwood_table`) and turnaround strips picked by rotation |
| H58-R1 | — | No single PR found. All 19 `boxTop` rows carry `rotations: 4` in `furniture-registry.ts` |
| H58-R2 | #767 | Turned turnaround frames in the 2D room |
| H58-A2, F4 | #786 | Batch 1 wired (2026-10-08) |
| H58-A3, F5 | #788 | Batch 2 wired (2026-10-08). 22 registry rows now carry a `turnaround` sheet |
| H58-W3 | #748 | Live actors in the 3D view (`features/home/view-3d/home/home-3d-actors.ts`) |
| H58-W4 | #752 | In-place walk mode and its lifecycle (`features/home/services/home-3d-walk.service.ts`) |
| H58-W5 | #764, #766 | The walk prompt and accessibility parity, and the walk draw-call budget; the ready event after mount |
| H58-W6 | #737, #776 | Walk mode opens whenever the stored renderer is 3D, and 3D is the default (`DEFAULT_RENDERER`, `home-renderer-preference.service.ts:13`) |
| H58-L1 | #738 | Six sets with room effects (`features/home/config/furniture-sets.config.ts`, `features/home/lib/furniture-sets.ts`) |
| H58-L2 | #744 | The editor's Sets panel and the completion announcement |
| H58-L3 | #747 | Residents notice completed sets and room moods |
| H58-L4 | #749 | The haul's themed scroll (`haulFor`, `shared/lib/material-haul/material-haul.ts`), which answers §8 item 3's missing roll |
| H58-M1 | #753, #756 | Layout reconcile on load (`features/home/lib/layout-reconcile.ts`), returns journalled |
| H58-M2 | #763 | The statues take two cells |
| H58-S1 | #754 | Box pieces host surface items |
| H58-G1, G2 | #741, #746 | Crop beds (`shared/config/crops.config.ts`: one crop, the Reviver), and harvest with a daily cap |
| H58-GA, G3 | #771 | The Reviver crop art, and the `crop_bed_reviver` recipe (`craft-recipes.config.ts`) |
| H58-B1, B2 | #739, #745 | Well rested: the stamp, spent by `takeRested` (`town-records.service.ts`), and `restedMaxBellyBonus` (`balance.config.ts`) |
| H58-D1 | #736 | The 2026-10-07 revision of this doc |

**After §7 (2026-10-12):** the walk-mode buttons get a readable text token (#795); a Paper Mario stage camera, as a model (#801) and then in walk mode and the 3D editor (#815, `home-3d-stage-camera.ts`); lifecycle hardening (#802); one room frame per tick (#809); lift-and-carry in the editor, 2D and 3D (#804); the 2D/3D choice stored only on the toggle (#816); click-to-select with a hover highlight (#818).

§8 item 5 is answered: #764 added the walk draw-call budget, "pieces + 12 + actors" (`features/home/view-3d/home/home-3d-scene.spec.ts`).

## §8 Found here, not in the request

1. **The chest already exists, and shows dungeon items at home.** Eight
   rows carry `interact: 'chest'`, and each one opens the whole Kangaskhan
   dialog. So the request's "not dungeon items" is a fix to today's chest,
   not a new piece.
2. **Crafting already draws from storage** (§3.1). No ticket is needed
   for it.
3. **Doc 53's recipe discovery is half-built.** The haul's rare scroll roll
   (§2.1) and the prize-wall recipe kind (CR-8) do not exist. The workshop
   shelf is the only way to learn a recipe. `learnStarterSet` does not
   exist either: the starters are always known (`CraftingService.known`).
   That contradicts doc 53 §3.2's "once you own a Crafting Table", but it
   is harmless.
4. **`HomeRendererPreferenceService`'s comment still says "view-only".**
   Step 3 added editing. H58-W4 corrects it while it is in the file.
5. **The home 3D view has no draw-call assertion** (the lake has one). It
   is one mesh and one material per piece, with no instancing. H58-W5 adds
   the budget of §1.7.
6. **Tier 0 has no chest.** The editor refuses at tier 0 (a tent), so a
   campsite player reaches home storage only at Kangaskhan's counter. This
   is unchanged and intended. The chest arrives with the cabin.
7. **Playwright refuses to run inside automated agent jobs** (#679). Every
   walk ticket's e2e change is therefore verified by CI, not by the job.
   Each ticket's unit specs carry the engine-side proof, and the e2e spec
   carries only the seam: real keys through Phaser's window listeners, the
   in-place mount, and a real lost context.
8. **The audit's 1:1 "art.h = depth + standing height" is a bound, not a
   measurement** (§2.3). Of the boxy rows, `table` (32×32 on 2×2), `crate`,
   `chest`, `storage_box` and the three blocks all have a standing height
   of 0 by the formula. So the cut cannot be derived from the registry,
   and H58-F1b measures it from the pixels.
9. **Every run already starts with a full belly** (`startDungeon`, `dungeon-turn.store.ts`). So the owner's example rested bonus would change nothing, and §4.2's Well rested raises the max instead.
10. **The cuts, measured (H58-F1b, 2026-10-07): 19 of the 44 candidates read right.** The policy picks exactly §2.4's 44 rows (`isBoxCandidate`, with the named rows it cannot reach in `BOX_BY_NAME` and the round and slung shapes in `NOT_A_BOX`).
    - `#635A63` is the outline of the PMDO dump only. The PixelLab pieces each have their own ink, often shaded, so the heuristic reads the piece's commonest silhouette-edge color as well, within 32 a channel.
    - "Runs" is read as one unbroken run. Ink summed across a row passes on the outlines of things standing on a top (the counter's kettle, the desk's lamp).
    - The 25 rejects are in `BOX_CUT_REJECTED` with what the sheet showed. Eight are a cut in the wrong place. Seventeen have no line to find: round or corner-on art, a shade step between top and front (the three blocks), or an edge broken by what stands on it (the trophies, the dining table's runner).
    - So §2.4's "about 44 boxes" is 19 today, and the 25 stay cards. Raising it needs either a hand-confirmed cut the rule does not measure (the field's comment forbids that today) or a redraw with an outline under the top.

## Open items

- #1652 done: every §7 ticket landed by 2026-10-08 ([As built](#as-built-2026-10-12)
  maps each to its PR).
- none (conditional: only if the walk-mode PR's heap and texture report at
  the phone profile came in over budget) Sleep Phaser's renderer textures for
  the room's atlases while walk mode draws (§1.7, Memory).
- none (no decision to raise it: the field forbids a hand-confirmed cut) The
  25 box candidates that stay cards (`BOX_CUT_REJECTED`); more boxes need a
  rule change or a redraw with an outline under the top (§8 item 10).
- none (owned by doc 53's Open items, CR-8) The recipe prize kind on the
  yard and pond walls (§5, §8 item 3).
- none (parked by §5, not approved) More crops, a comfort score, set bonuses
  beyond cosmetics, a trophy display, a "Storage Chest" starter recipe, a
  visitor guestbook, per-chest contents, diagonal turnaround views and
  stacking. The Tripo models and the yard in 3D were taken up by doc 67.
