# 73 — Continuous coordinates: free furniture placement and world presence

_Provenance: written 2026-11-06 by automated job 5192, from the 2026-11-01
consolidation audit (owner-approved program). The owner's decision: positioning
moves from integer tiles to floats, because furniture placement felt limited and
3D movement is continuous. **A plan with its first step built.** Phase A (§5)
ships with this doc; phases P, H1, H2 and H3 are separate tickets. The owner
chose §6's editor model on 2026-11-06. Where this
doc and the code disagree, the code wins. Owner decisions are marked **Owner**,
and everything this doc decided is marked **Decided**._

## §1 What changes, and what does not

Two wires carry positions today:

| Wire | Today | Where |
|---|---|---|
| Home and friend-plot placements | `x`, `y` integer tiles `0..255` (plots `0..31`), `rot` quarter-turns `0..3` | `libs/pmd-shared/pmd-contracts/src/home.ts`, `HomePlacementSchema` / `FriendPlotPlacementSchema` |
| Town presence (party P2P and Zosma) | `x`, `y` scene px, rounded by every sender; `dir`, a `Direction8` string | `PresencePayload` (`party-session.service.ts`), `parsePresence` (`features/multiplayer/lib/parse.ts`), `WORLD_PRESENCE_KEYS` (`libs/pmd-shared/pmd-contracts/src/world.ts`) |

Both become continuous: float `x`, `y`, an optional `z`, and a `heading`.

These stay the same:

- **The units.** Placements stay room-local (or plot-local) tiles, and presence
  stays scene px. An integer is a float, so every layout and presence record
  written before this doc is still valid and means exactly what it meant. That
  is all the backwards compatibility there is to it, and it is why the units
  must not change.
- **Dungeon presence.** A dungeon is a grid simulation: `dungeon.scene.ts`
  sends tile integers on the same `x`/`y` fields, and `updateGhost`,
  `steps.reconcile`, peer mirrors and throw origins read them as tiles. It is
  party-only (`dungeon` is no world room), so nothing here touches it.
- **The 3D camp's movement model** (doc 67 §1, ticket #3303): one
  simulation, two pictures. The 2D arcade walker moves the leader in
  painting px, and three.js draws a `PlotFrame`. Height is never in the frame,
  because the renderer stands every point on the heightfield. This doc follows
  that model. The walker already moves continuously, and only the wire rounded
  it.

## §2 The model

### §2.1 Coordinates

- **Placements:** `x`, `y` are the top-left of the rotated footprint in tiles,
  any finite number in `[0, 256)` (`HOME_COORD_MAX`). Plots use `[0, 32)`. A
  visitor room still refuses an anchor outside the room (`x >= w`).
- **Presence:** `x`, `y` are scene px, as before. `parsePresence`'s `coord`
  already accepts fractions within ±100,000, so a receiver needs no change to
  read them.

### §2.2 Heading (Decided)

`heading` is in **degrees clockwise seen from above, `[0, 360)`. 0 faces down
(south, toward the camera)**, which is the authored front of every piece and the
`down` sprite row.

The reason is `rot`: a placement's `rot` is quarter-turns clockwise from the
authored front (`home-3d-models.ts` turns `rotation.y = -rot·π/2`). With this
choice, `heading = rot × 90` is the same pose, so every pre-doc-73 layout has
an exact heading, and `rot = round(heading / 90) mod 4` is the nearest picture
for readers that have only quarter-turn art.

| `Direction8` | heading |
|---|---|
| `down` | 0 |
| `down-left` | 45 |
| `left` | 90 |
| `up-left` | 135 |
| `up` | 180 |
| `up-right` | 225 |
| `right` | 270 |
| `down-right` | 315 |

Conversions (one pure helper, `shared/lib/grid/heading.ts` beside
`grid-util.ts`'s `angleToDir8`, written in phase P and shared by H1):

- from the walker's screen-space velocity (y down):
  `heading = (atan2(vy, vx)·180/π − 90) mod 360`
- to the 8-way dir 2D draws: `angleToDir8((heading + 90)·π/180)`. That is
  `grid-util.ts`'s existing octant rule, so a boundary rounds the way the
  walker's own facing does.
- to the quarter-turn a placement still writes: `round(heading / 90) mod 4`.

On the wire, a placement's key is `heading`. Presence uses `hd`, following its
short-key convention (`mv`, `fs`, `vf`, `pt`).

### §2.3 Elevation: `z` (Decided)

- **Placements:** `z` is tiles above the floor the piece stands on, `0..16`
  (`HOME_ELEVATION_MAX`). If it is absent, the piece is on the floor. Nothing
  writes it until a scene stacks pieces freely. Surface hosting (a lamp on a
  table) stays the layer rule it is today.
- **Presence:** `z` is px above the ground the receiving scene would stand the
  peer on. If it is absent, the peer is on the ground. It is **never terrain
  height**: the 3D camp derives that from its own heightfield (doc 67 §1), and
  a peer on another client stands on the same field. It is reserved for a
  jump or a ledge that the field does not know about.

## §3 Precision: the client quantizes, the contract bounds (Decided)

The contracts assert **range only**, never a step (`multipleOf`). The server
validates shape, not value (`home.ts` header), and pinning a step there would
turn "finer placement" into a coordinated deploy. Every writer quantizes, so
records stay small, and the relay's merge (`record[key] === value`) still
dedups a peer that is standing still:

| Field | Quantum | Why |
|---|---|---|
| placement `x`, `y`, `z` | 1/16 tile | one art px (`CELL_PX` 16). Exact in binary, and at most 8 characters (`255.9375`). This keeps `BALANCE.homeSnapshotMaxBytes` (12 KB) from pushing pieces out sooner. |
| presence `x`, `y`, `z` | 1/4 px | below one screen px at any zoom 2D draws, and fine in 3D (`CAMP_3D.worldPerPx` is 1/32 unit/px). It adds at most 3 bytes per axis per tick. |
| `heading`, `hd` | 1° | finer than any rotation step a player can make. |

## §4 Compatibility, reader by reader

**Placements.** These are fixed by phase A, before anyone writes a float.

- **api-time** validates `PUT /pmd/homes/mine` and the friend-plot routes with
  the contract (`PutHomeRequestDto extends createZodDto(PutHomeRequestSchema)`).
  The old schema **refuses** a float `x` with a 400, because its `.int()`
  refuses the request rather than stripping the field. It silently strips
  `heading`. So **api-time must deploy phase A before H2 ships the first float
  writer.** It needs no code change: api-time resolves the workspace contract.
- **No DB migration (verified).** `pmd_home_snapshot.layout` is `jsonb not
  null` (`Migration20260911081823`) and the friend plots' `placed` is
  `jsonb` (`Migration20261015232216`, whose only check is on `slot`). No SQL
  reads inside either: the service reads `layout.tier` and `layout.visibility`
  in TypeScript, and the one hoisted column and index are `visibility`. The
  local RxDB `pmdHome` schema stores `rooms`/`placed` as free-form objects
  (`database.schema.ts`, version 2), so floats need no RxDB version bump
  either.
- **A stale client visiting a float home** runs `sanitizePlaced`, whose
  `Math.trunc` draws each piece at its floor cell and its `rot`. That is
  degraded but correct. **A stale client reading friend plots**
  `safeParse`s `FriendPlotsResponseSchema` with the old integer bounds, so one
  float piece on any slot fails the whole response and that tab shows no plots
  until it reloads. That is accepted for the window between H2's deploy and the
  tab's reload. Writing integers on plots instead would cost plots the free
  placement this doc exists for.
- **Rollback hazard.** `ZodSerializerDto` re-validates GET responses. If
  api-time were rolled back to a pre-phase-A image after float rows were
  stored, `GET /pmd/homes/mine` and `/pmd/homes/:userId` would fail
  serialization for those homes. Roll back the frontend instead.

**Presence.** This is phase P, and it ships as one coordinated deploy.

- An old `parsePresence` accepts fractional `x`/`y` and drops unknown keys
  (`hd`, `z`), so it degrades to `dir`. An old `parsePresence` **nulls the
  whole record on an unknown `dir` string**, so **every sender keeps sending
  a valid `dir` beside `hd`**, derived from the same heading. A receiver uses
  `hd` when present and `dir` otherwise.
- An old relay strips `hd` and `z`, because they are not in
  `WORLD_PRESENCE_KEYS`. So the keys are added in phase P.
- **The version bump (Owner: bump).** `WORLD_PROTOCOL_VERSION` goes 1 → 2 in
  phase P. Strictly, nothing above *needs* it: by `world.ts`'s own rule ("a
  change an older peer cannot ignore bumps"), this is a change an older peer
  ignores. It is bumped because the owner asked for it, so that every peer in a
  world draws headings. Its cost is that a tab still on the old build gets
  `refuse{version}` ("Update to join Zosma") instead of a degraded town until
  it reloads. **pmd-world and pmd-online deploy in the same window**. If either
  lands alone, every player is refused until the other does. A pmd-world image
  restarts every player anyway (`bye{restart}`), so this is one restart, not
  two. Phase P's PR says this at the top of its body.

## §5 The phases (each a ticket)

| Phase | What | Where | Depends on |
|---|---|---|---|
| **A** | Widen `HomePlacementSchema` / `FriendPlotPlacementSchema`: float `x`/`y`, optional `z` and `heading`, `rot` kept. `HOME_COORD_MAX`, `HOME_ELEVATION_MAX`. Specs. | `libs/pmd-shared/pmd-contracts/src/home.ts`, `test/home-snapshot-wire.spec.ts`, `test/friend-plots.spec.ts` | none. **Built with this doc.** |
| **P** | Presence: `hd` and `z` in `WORLD_PRESENCE_KEYS`, `WORLD_PROTOCOL_VERSION` 2, the relay spec and README, doc 50 §13's wire table. Client: the heading helper (§2.2); district, plot, hub and club senders send 1/4-px floats plus `hd` plus the derived `dir`; `parsePresence` reads `hd` and `z`; ghosts (`peer-ghosts.ts`, the hub snapshot buffer, `room-frame.ts`) face by `hd` when present; `world-contract.spec.ts` and `protocol-surface.spec.ts` rows. | singularity: `libs/pmd-shared/pmd-contracts/src/world.ts`, `apps/pmd-world/**`. pmd-online: `features/multiplayer/lib/**`, `features/multiplayer/services/**`, the four scenes' presence senders, `shared/lib/grid/heading.ts` | none (parallel with H1) |
| **H1** | Home rules on geometry. The cell-keyed structures (`layerOccupancy`, `blockedCells`, `reachableFrom`, `roomColliders`, residents' cells, `verbItemAt`, `seatCell`) derive their cells by **rasterizing** each float footprint: a piece covers every cell its rotated AABB overlaps with positive area. Piece-against-piece checks use AABB intersection, where touching edges is allowed. `sanitizePlaced` **quantizes** (§3) instead of `Math.trunc`, normalizes `heading` and writes `rot` from it. `layout-reconcile` keeps `heading`/`rot` consistent. **The garden stays on cells**: breeding and seeding are cell-neighbor rules that must agree on every client, so garden-layer pieces always snap. Every integer layout must behave exactly as today, and its specs prove it. | pmd-online `features/home/lib/**`, `features/home/scenes/room-map.ts`, `base-ground.ts`, `plot.scene.ts` residents | A |
| **H2** | The 2D editor places freely: the interaction model in §6, art picked by the nearest quarter-turn (`turnedFrame(rot)` from `heading`), keyboard and pointer parity, i18n strings, WCAG 2.2 AA. **The first writer of floats, so api-time must have deployed A first.** | pmd-online `features/home/services/home-editor.store.ts`, `features/home/scenes/**` cursor and draw, `shared/lib/home-draw/furniture-draw.ts`, the editor's HUD, `public/i18n/*.json` | H1 |
| **H3** | 3D draws the truth: the home (`features/home/view-3d/home/**`) and camp (`features/home/view-3d/camp/**`) place pieces at float anchors and turn them by `-heading` (not `-rot·π/2`). The quarter-turn corner loops become a rotation by heading. 3D pick and cursor return float cells under the same §6 model. | pmd-online `features/home/view-3d/home/**`, `features/home/view-3d/camp/camp-3d-props.ts`, `camp-3d-garden.ts`, `shared/lib/three/grid-world.ts` | H1 (parallel with H2) |

P and H1 can run at once: they share no file. H2 and H3 can run at once after
H1. api-time needs no ticket, only phase A in its next deploy.

## §6 The editor's interaction model (Owner, 2026-11-06)

The owner chose option A at the job-5192 checkpoint: **snap by default, free
on request.** The rejected alternative was free by default, with grid snap as
the option.

- **Snap (the default) is today's editor, unchanged.** Arrows move one tile,
  Q/E turn 90°, and the pointer and touch snap to cells.
- **A Free toggle** switches to fine steps: arrows nudge 1 px (1/16 tile),
  Q/E turn 15°, and the pointer and touch drag freely. It is reachable three
  ways, with parity (PROJECT.md's Definition of Done):
  - a **key** and a **pad button**, each not already bound in the editor.
    H2 picks them from the editor's bindings, and custom bindings cover them;
  - a **HUD control**, a `libGameBtn` with `aria-pressed`, which carries the
    game focus ring like every other control. **Owner: it has a visible focus
    state**, so no local focus styles;
  - a **pad prompt** on the editor's HUD that names the button (and the key),
    like the editor's other prompts.

  Turning it on or off is announced to screen readers ("Free placement on" /
  "off"). The mode lasts until the editor closes and is not saved.
- **2D shows the nearest quarter-turn** of a free heading, because the art has
  at most four turnaround views. Only 3D shows the true angle. While a piece
  is held, the HUD shows its heading in degrees, so the difference is never
  invisible.
- **The garden layer ignores the toggle.** Flowers and crops always snap
  (§5 H1).

## §7 Open items

- none (nothing left undone: every phase of §5 landed on 2026-11-06, A with
  this doc, then P in PR #1311, H1 in #1313, H3 in #1314 and H2 in #1316)
