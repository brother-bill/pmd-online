# 22 — Home Building: the west road, the plot, and the house

<!-- doc-followups-baseline: 2 -->

_Provenance: **written by the owner** (PR #18, 2026-09-11). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09. The document doc 21 §5 reserved. Binds to
[doc 19](19-town-features.md) — the `square` thread, the `plot` feature row,
`pmdHome`, MP-1, the offline faces and tickets T2a/T2b/T2c are decided there
and cited here, never re-decided. Doc 21 §5's cost statement stands: **the
code is the cheap half; the furniture art dominates the schedule** (§8). The
owner's shape: "when walking to the left of the hub world map, it should have a
new room with a new map … a player builds their home … visit any other
player's homes … the outside area, the home itself, and then the inside with
decorations … you don't start out with a house immediately."_

**The offline rule binds this document.** The house is your save. Everything
in §1–§5 and §7 for your own house is a local RxDB write with no network on
the path; §6 (visiting) is networked, and it opens onto an
authored offline face.

---

## §1 Fiction and progression: the plots on the west road

Pokémon Square's west road is where teams used to *live*. It went gray with
everything else nobody was keeping lit; the plots are still there under the
grass. The player does not get a house because they asked for one. They get
one because **the guild bunk is full** — Ampharos says so, slowly and
apologetically — and Persian, who wants the guild solvent (doc 20 §4.1),
has been holding the west-road deeds as collateral against a lamp budget he
considers an operating expense. He offers a plot. On terms.

That is the `square.plot` beat (doc 19 §3.1 row 3): its recommended anchor is
`beat square.charter` — the Charter names the west road as a place the town
keeps — with `rank ≥ 2` as the slow path. The unlock scene is a Persian scene
at the bank, in register: silken contempt, a loan, and one line that is
actually kind ("Nobody keeps a lamp lit in a bunk, dear. Go and have a
*doorway*.").

### 1.1 Tiers

You start in a tent. Everything after that is a Persian loan.

| Tier | Name | What you get | Gate (declared in `home.config.ts`) |
|---|---|---|---|
| 0 | **Campsite** | a plot, the `objects/Tent.Flip.png` prop, a campfire, 4 exterior slots, no interior | `beat square.plot` |
| 1 | **Cabin** | one 8×6 room, wallpaper + floor, 20 placement slots, a door | `all[beat square.plot, key home-deed-1]` — the deed is bought from Persian for `BALANCE.homeLoanTier1`, paid from `bankMoney` |
| 2 | **House** | room grows to 12×8, 40 slots, a second exterior row, residents (§7) | `key home-deed-2` (`homeLoanTier2`) — slow path `rank ≥ 3` waives half |
| 3 | **Extension** | a second room 8×6, 60 slots total, a yard pond slot (doc 27) | `key home-deed-3` (`homeLoanTier3`) — slow path `token acorn ×6` |
| 4 | **Yard** | two table slots (doc 26), fence line, a sign (`objects/Sign.None.png`) with the team name | `key home-deed-4` (`homeLoanTier4`) — slow path `rank ≥ 5` |

Keys are doc 21 §2.1 `{ kind: 'key' }` gates; buying a deed writes the key
locally (`profile.story.keys`, the field doc 21 §3.5 adds). Every tier has a
money path and a non-money path, per doc 21 §4.1, so a player who never uses
the bank still gets a house by playing. The loan is a purchase, not debt:
there is no repayment schedule, no interest, no nagging — Animal Crossing's
mortgage is the *joke*, not the mechanic, and Persian tells it himself.

**Persian scenes per tier** (`story.home.persian.tier<N>.*`): one on purchase,
one standing line at the bank afterwards. Register from doc 20 §4.1 — "Interest
is only the world remembering it lent you something." The `story.standing`
axis (doc 20 §7 class 2) moves +1 toward Persian on each deed; the ambient
chatter (doc 20 §5) gains a `home` axis: Kecleon complains that you bought a
rug before an Oran Berry, Chansey wants a Form 9-C for the change of address,
Ampharos asks — slowly — whether the lamp by your door is lit.

**The Charter page** (doc 19 §2.1) lists the plot as one row with its five
tiers beneath it, each tier showing its gate as a sentence ("Persian will sell
the second deed for 2,400 Poké, or once you reach Silver").

---

## §2 The west road (T2a): leaving the hub to the left

### 2.1 Where the hub ends today

The hub map is 944×704 px (`hub-world.scene.ts:244` caches
`map.widthInPixels`). The player body has `setCollideWorldBounds(true)`
(`core/scenes/hub-props/HubWorldPlayer.ts:73`, re-applied at `:312` after a leader
swap) and nothing calls `physics.world.setBounds`, so the world bound is the
game size, not the map: the player stops at **x = 0** on the left and walks
past the map on the right and bottom. The camera is bounded to the background
image (`hub-world.scene.ts:1545`). Collision is object-layer only
(reads the `obstacles` layer; **renamed since — the hub was rebased onto the
shared district helpers, so this is `collidersFrom()` in
`core/scenes/district-kit/district-map.ts` plus `buildColliders()` in
`district-plumbing.ts`, not a `createColliders` method on the hub scene**);
the west edge is open ground
except for two rectangles beside the Luminous Spring station at (60, 340).

So the left edge is *already* the one place the map stops you cleanly. The
road west begins there.

### 2.2 The exit trigger

A new Tiled object layer **`Exits`** on `pokemon-square-final.json`, with one
rectangle object named `plot` spanning the walkable strip at x ∈ [0, 12] for
the road's height (authored around y ∈ [380, 440] — below the spring, above
the storage path). Reading it follows the shared anchor pass — **shipped as
`anchorPointsFrom()` / `exitRectsFrom()` in
`core/scenes/district-kit/district-map.ts` (`district-map.ts:452` reads the
`Exits` layer for every district), not `applyStationAnchors` on the hub
scene**: object layer by name, rects by name.
**Hardcoded fallback** when the layer is absent, exactly as stations fall back
today: `{ x: 0, y: 380, w: 12, h: 60 }`.
_(corrected 2026-10-12: no `pokemon-square-final.json` exists in the repo or
is loaded by any code. The square's map is in-repo `public/maps/square.json`
(the `HUB_DESCRIPTOR` note, `hub-world/square-stations.ts:434-457`), and its
layers are `Below Player`, `obstacles` and `canopy` — no `Exits` layer. The
west exit is therefore the coded rect: the `plot` row of `SQUARE_ROADS`
(`square-stations.ts:345-361`, `rect: { x: 0, y: 292, w: 12, h: 44 }`, moved
into the fence gap after the 2026-09-15 playtest), which `HUB_DESCRIPTOR.exits`
takes at `:479`. The `Exits` read is `district-map.ts:452`.)_

Behavior, in `HubWorldScene`:

1. A static, invisible Arcade zone per exit; `physics.add.overlap(player.sprite, zone)`.
2. While the feature is forgotten (`FeatureGateService.isRemembered('plot')`
   false), the zone is a **forgotten place** (doc 19 §2.1): a gray road-sign
   prop and the closed line `story.home.closed.1` on walk-up. The overlap does
   nothing.
3. Once remembered: overlap + `body.velocity.x < 0` → `inputLocked = true`,
   `camera.fadeOut(300)`, `this.transitionTo(Scenes.Plot, PlotScene, { from: 'hub' })`.
   `Scenes.Plot = 'PlotScene'` joins `shared/enums/scenes.ts`; the transition
   uses `BaseScene.transitionTo` (`core/scenes/base/base.scene.ts:113`), which
   handles DI construction and the `SHUTDOWN`-not-`DESTROY` semantics every
   other scene relies on.
4. `onShutdown` (`hub-world.scene.ts:1599`) already clears session hooks and
   destroys ghosts; the exit adds nothing to tear down beyond the zone.

The return trigger is the mirror: an `Exits` rect named `hub` on the plot
map's east edge; overlap + `velocity.x > 0` → fade → `transitionTo(Scenes.HubWorld, HubWorldScene, { from: 'plot' })`,
and the hub spawns the player at the west road's mouth (a new `spawn-west`
point in the `Stations` layer, fallback (18, 410)) instead of the default
(300, 300) (`hub-world.scene.ts:412`). Gamepad and touch need nothing extra:
walking is walking.

### 2.3 What the plot scene owns

`features/home/scenes/plot.scene.ts` extends `BaseScene`, structured like the hub
(`onPreload` → `onCreate` → `update`/`postupdate` → `onShutdown`) and
deliberately *smaller*:

- Music: `blue_rescue_team/1-10-rescue-team-base` (present on the CDN,
  unused today; the hub plays `HUB_BGM`, `music-registry.ts:14`).
- Presence: `updateLocalStatus({ location: 'plot' })`. `PresenceLocation`
  (`party-session.service.ts:16`) gains `'plot'` per doc 19 §8; the hub's
  peer filter — **shipped as the generic `peersIn(location)`
  (`party-session.service.ts:1000`), not `peersInHub()`** — filters on
  `'hub'` so hub ghosts already vanish for
  a peer on the plot, and the plot scene's own ghost pass filters on
  `location === 'plot' && homeOwner === <this owner>` (§6.1). The party
  sidebar names the location ("at the plots").
- The same `isUiCaptured` closure as the hub (`hub-world.scene.ts:299` shape)
  plus a third term for the editor (§5.5).
- The `?debug` click logger from `setupDevControls`, because every coordinate
  in this document is a first pass to be re-picked on the live map.

---

## §3 The plot map: outside, exterior, interior

### 3.1 The outside area

A hand-made Tiled map `feature/plot/west-road.json` + `west-road.png` on the
CDN, under the hand-managed `feature/` prefix the hub map already uses
(`hub-world.scene.ts:186-188` loads `feature/hub-world/5327.png` and
`pokemon-square-final.json`). Authored 40×28 tiles (640×448 px) — a road
entering from the east, **your plot** center-left, and **three neighbor
plots**, authored model homes. These layouts serve as the tutorial and the
offline face of the directory (doc 19 §7). _(From 2026-10-16 to 2026-12-25
they were slots a friend could buy; §6.4.)_

Ground and edges come from the hub tileset where the picture matches (the
5327.png sheet is the whole square, so grass/path/fence fragments exist), and
from a dungeon atlas where it does not: `DungeonLoaderService.load(scene,
name)` (`dungeon-loader.service.ts:54`) loads any of the 104 atlases into any
scene, and `DungeonTileset` exposes `tileset_<variant>_<section>_<index>`
frames in the `wall` / `secondary` / `floor` sections (`dungeon-tileset.ts:10,
:86`). `TinyMeadow` is the authored default ground for the plot exterior.

_(corrected 2026-10-12: neither `feature/plot/west-road.json` nor
`west-road.png` was ever made, and `pokemon-square-final.json` is not a file
here (§2.2's note). T2a shipped an in-repo `public/maps/plot.json` instead
(added in 9f6fab7e, #17); doc 33 W5a deleted it (883bba9e, #119) and put the
base on one of seven camp maps, `public/maps/<terrain>.json` with the painting
at `feature/district/<terrain>.png` (`shared/config/terrain-registry.ts:110-111`).
The square's painting is the one cited path that is real:
`feature/hub-world/5327.png`, named by `public/maps/square.json` and
`square-stations.ts:432`.)_

_(corrected 2026-10-15: the base's ground is no longer one of seven camps
picked at the deed by default. Since #945 homes also use native friend-area zones. The #2017 source
cohort extends `HOME_ZONE_IDS` from 14 to 20, covering all existing primary-type
fallbacks as well as the current partner lines, and by the owner's call of 2026-10-13
the **tutorial plot grant puts it on the PARTNER's own friend area**:
`starterTerrainFor()` in `shared/config/home/starter-home.config.ts` reads the
partner's own Rescue Team row, then its own primary type's fallback zone,
with no ancestor walk, and `HomeDeedsService.grantPlot()` writes it in the
same patch as tier 0, onto a save with no ground yet. A Charmander hero with
a Pikachu partner pitches their tent in Energetic Forest. A ground
already chosen is never rewritten. Ice, Poison, Flying, Psychic/Fairy, Rock and
Steel fallbacks now have native homes at Frigid Cavern, Poison Swamp, Flyaway
Forest, Sky Blue Plains, Boulder Cave and Magnetic Quarry respectively.
A partner-less save, or an exact Rescue Team area outside the authored set,
gets no granted ground and keeps Persian's free deed pick. (Articuno's
Legendary Island was the example here until the caves-and-islands batch
offered it, 2026-10-17; an Articuno partner now gets Legendary Island.)
This is a finite set of playable homes, not all 69 friend areas; an unsupported own area is never silently replaced by a type
fallback. Neither the spring nor the forest camp is ever a granted
default.)_

_(corrected 2026-11-05: this note and the section below no longer describe
the base. By the owner's call of 2026-11-05 a base stands only on the seven
camps (forest, cliff, cavestop, snow, canyon, spring, garden), because 3D is
meant to be the default for growing flowers, crafting and the mechanics still
to come, and the zones have no 3D view. `HomeTerrainService.options()` is
`CAMPS`, and a base's ground is typed `BaseTerrainId`. The grant now maps the
partner's friend area to its nearest camp (`nearestCamp()` in
`terrain-registry.ts`): the Charmander-with-Pikachu example above now gets
Forest Clearing. A save that still names a zone is read as its nearest camp
(`sanitizeBaseTerrain()`), keeps its yard, and its next plot arrival opens
the picker once, free (`PlotScene.maybeOfferNewGround()`,
`HomeTerrainService.stale`/`settleStale()`). The home-zone registry below
still exists: Friend Areas (doc 65) walk those zones, the developer map
preview stands a plot on them, and cutscenes use them as backgrounds.)_

_(corrected 2026-11-21: the home-zone registry is gone. The developer map
preview no longer stands a plot (or a house) on a friend area, and the plot
scene draws the seven camps only (`TerrainId` is `CampId`). Every map's kind
is `shared/config/maps/map-kinds.ts`; why is
`records/audit/2026-11-21-base-camps-vs-friend-areas.md`. The friend-area maps
still carry the points authored for a house; nothing reads them as one.)_

#### Which friend areas are homes (owner 2026-10-16, #2613)

_(Superseded 2026-11-05 for the base, and deleted 2026-11-21: see the notes
above. None of them is a base ground, and the batch modules, the ledger and
the house acceptance list below no longer exist. Kept as history.)_

**The rule.** The FIRST home is the partner's own friend area, or its
primary type's fallback zone (the grant above, unchanged). Any friend area
may be a home after that, through Sudowoodo's **Change of Ground** row on the
square. So "every partner, evolution and type-fallback home is offered" is a
floor, not the whole set, and `terrain-descriptor.spec.ts` checks it as a
superset: every offered id must still be a `friend-area` row of the zone
registry.

**Where a home is registered.** One row (`{ id, water, spawn, width, height }`)
in its batch's module under `shared/config/home-zone-rows/`. `HOME_ZONE_IDS`, the
terrain table and `PLOT_LIGHTING`'s home rows are derived from those rows, and
the per-zone spec tables read maps and fixtures by slug
(`src/testing/home-zone-maps.ts`). A batch also commits its map, its obstacle
fixture, its locale rows (already written for every pending slug) and its own
painted-hazard witnesses; `home-map-acceptance.spec.ts` holds every
`zone-*.json` with a `house` point to the Magnetic Quarry list
(`records/handoffs/home-fallback-magnetic-quarry.md`) from the moment the map is
committed.

**The ledger.** All 58 `friend-area` rows of the zone registry are in exactly
one of four places, and `terrain-descriptor.spec.ts` fails if a slug is in
none or in two. As of 2026-10-17:

| Module | Offered | Pending | Excluded |
|---|---|---|---|
| `core.ts` | the 20 homes above, in deed order | — | — |
| `forests.ts` | healing-forest, mushroom-forest, secretive-forest, jungle, mist-rise-forest | — | — |
| `ruins.ts` | ancient-ruins, aged-chamber-an, aged-chamber-o, decrepit-lab, power-plant (`records/handoffs/home-zones-ruins.md`) | — | — |
| `plains-badlands.ts` | sacred-field, wild-plains, ravaged-field, thunder-meadow, furnace-desert | — | — |
| `fire-heights.ts` | crater, mt-moonview | — | volcanic-pit, rainbow-peak, stratos-lookout |
| `caves-islands.ts` | echo-cave, cryptic-cave, legendary-island, southern-island, final-island, enclosed-island | — | — |
| `lakes-shores.ts` | shallow-beach, ice-floe-beach (`records/handoffs/home-zones-lakes-shores.md`) | — | waterfall-lake, mystic-lake, tadpole-pond |
| `sea.ts` | treasure-sea, deep-sea-floor, bountiful-sea, serene-sea, deep-sea-current, seafloor-cave | — | seafloor-cave-glowing |

Why each is excluded is recorded beside it in its module's `excluded`:
- `seafloor-cave-glowing` has the same `placeId` as `seafloor-cave`. It is an
  alternate painting of the same friend area, not a second one.
- Six paintings cannot hold a home on walkable ground: Volcanic Pit, Rainbow
  Peak, Stratos Lookout, Waterfall Lake, Mystic Lake and Tadpole Pond. The
  missing pieces are the house, its tier-one yard and the plot signs. The
  owner chose to exclude them on 2026-10-17 (#1037). The lake reasoning is in
  `records/handoffs/home-zones-lakes-shores.md`.

Also excluded, by the owner's call on 2026-10-17: `volcanic-pit`,
`rainbow-peak` and `stratos-lookout` (`fire-heights.ts`,
`records/handoffs/home-zones-fire-heights.md`), and `waterfall-lake`,
`mystic-lake` and `tadpole-pond` (`lakes-shores.ts`,
`records/handoffs/home-zones-lakes-shores.md`). None of their paintings holds the
house, its tier-one yard and the plot signs on walkable ground.

Seven of the twenty core maps fall short of the Magnetic Quarry list in
places (the porch below the door, and on three of them the prompts or the
yard with the house standing). Moving a door is a visible change, so those
gaps are listed per map in `home-map-acceptance.spec.ts`'s `CORE_GAPS`. Each
one is asserted to still fail, so the list can only shrink, and no batch map
may be added to it.

Layers, as in the hub: `Below Player`, `World (Collide)`, `Above Player`, an
`obstacles` object group, `Exits`, `Stations` (points: `door`, `mailbox`,
`pond`, `table-1`, `table-2`, `spawn-east`).

Tutorial skip (#2004, local integration): an explicit confirmed skip grants
the same native Partner-derived plot and preserves a ground already chosen.
It waives the rescue quest reward, rather than inventing a child-found or paid
receipt. The genuine Partner-and-road welcome still runs on the owned 2D plot,
including when a historical arrival beat already exists. Its separate pending
marker clears only after that presentation finishes under the same save,
account, session and visit owner; foreign homes and 3D previews do not consume
it. Play recovers an interrupted local goods manifest before routing home.
Full integrated browser acceptance remains pending.

### 3.2 The house exterior

Per tier, an authored prop set placed at the plot's `door` anchor: the tent
(tier 0: `objects/Tent.Flip.png` + `Campfire.Flip.png`), then a cabin and a
house drawn as **tile fragments on the exterior layer**, not sprites — the
house is part of the map's `Above Player`/`Below Player` split so the player
walks behind its roofline. Four exterior slots at tier 0 rising to twelve at
tier 4 accept `layer: 'object'` furniture (§5) on a fixed exterior grid; the
fence at tier 4 uses `objects/Fence.Flip.png`.

### 3.3 The interior

Entering the door (walk into the `door` anchor, or `E`/`A`/tap when adjacent)
fades to the interior. Two implementations, in order:

**Interim (ships with T2a):** the guild-interior placeholder pattern, as it
was then: the guild induction's `buildInterior()` drew a primitive room at
`INTERIOR_DEPTH = 7500` with an on-screen label, and the scene "plays
identically either way; only `buildInterior` changes" (the guild has played
in a hosted Explorers painting since 2026-11-18). The plot interior lifts that function into
`features/home/scenes/interior-set.ts`, parameterized by room size, drawing floor
and wall rectangles from the chosen tileset's `floor`/`wall` frames when a
tileset is selected and flat primitives when it is not. The
`PLACEHOLDER SET` label is shown **only under `?debug`** — a player sees a
plain room, a developer sees the reminder.

**Final (T2b or later):** a Tiled interior template per room size
(`feature/plot/room-8x6.json`, `room-12x8.json`), whose floor and wall tiles
are *re-skinned at runtime* from the `pmdHome` wallpaper/floor choice using
`DungeonTileSelector`'s 47-rule autotiler (`dungeon-tile-selector.ts:26`
`REMAP_RULES`) — the template carries the room *shape*, the atlas carries the
*look*. This is what makes 104 free wallpapers possible (§5.3).
_(corrected 2026-10-12: the Tiled templates `feature/plot/room-8x6.json` /
`room-12x8.json` were never made. A room's map is built in code from its
`RoomLayout` — `roomMap()` (`features/home/scenes/room-map.ts:52`), put in the
tilemap cache by `plot.scene.ts:454` under `roomDescriptor()`'s key (`:89`,
`mapJson: ''`) — and the room is its own scene key, `HomeRoomScene`
(`home-room.scene.ts:4`, a `PlotScene` subclass), not a camera cut.)_

The interior is the same `PlotScene` with a camera cut and a depth band, not a
separate scene: leaving is the door tile again, and the exterior stays loaded.
Peers on a live visit (§6.1) see the owner's ghost disappear indoors, exactly
as a cutscene hides a ghost today.

---

## §4 Persistence: `pmdHome`

A new RxDB collection, its own document, because it is large and written on
every placement commit (a profile-sized doc rewritten per rug would churn
`updatedAt` and the sync throttle for nothing).

```ts
// core/services/database/database.schema.ts — pmdHomeSchema, version: 0
interface PmdHome {
  id: 'main';                              // singleton, like PROFILE_ID
  tier?: 0 | 1 | 2 | 3 | 4;                // default 0
  exterior?: PlacedItem[];                 // exterior grid, slot-capped by tier
  rooms?: Room[];                          // 0 (tent) .. 2
  residents?: string[];                    // PmdRosterEntry ids (§7)
  visibility?: 'private' | 'friends' | 'public';   // default 'private'
  updatedAt?: string;
}
interface Room {
  id: string;                              // 'main' | 'ext'
  w: number; h: number;                    // 8×6, 12×8
  wallpaper?: { tileset: string; variant: string };
  floor?:     { tileset: string; variant: string };
  placed?: PlacedItem[];
}
interface PlacedItem {
  instanceId: string;                      // `${furnitureId}-${counter}` — never Date.now()
  furnitureId: string;                     // ItemDef id, category 'furniture'
  x: number; y: number;                    // cell coords, top-left of footprint
  rot: 0 | 1 | 2 | 3;
  layer: FurnitureLayer;
}
```

Everything beyond `id` is optional, so the migration strategy is the identity
passthrough every other collection uses (`database.service.ts:208-252`); no
existing player has a home doc, so there is nothing to migrate. Bounds,
enforced by the Zod schema on both sides: ≤ 2 rooms and the yard, ≤ 400 placed items
in the whole home (`HOME_LIMITS.maxPlaced`; the slots of a tier are far
fewer), ≤ 8 residents, tileset names ≤ 32 chars, coordinates within the room.
§6's snapshot channel is a plain JSON send.

**Save blob.** `PmdSaveBlobSchema` (`libs/pmd-shared/pmd-contracts/src/save-schema.ts:89`)
gains `home?: PmdHomeSchema` as an optional field **after doc 21's M-A**
lands — M-A is the contract repair that stops `z.object` stripping unknown
keys from the profile, and this field rides the same
`SAVE_SCHEMA_VERSION` bump discipline. Until it lands, the home is local-only
and a cloud restore would drop it; T2b must not ship to production ahead of
M-A plus the contracts ticket doc 19 §8 names.

**Inventory truth.** Placed furniture is *not* in the bag: placing moves the
item from `pmdBag`/`pmdStorage` into `placed[]`, picking it up moves it back
(cap-checked with `canAddToBag`, `save.service.ts:364`; overflow uses the
storage locked bin as run loot does). One item, one place — the same
single-consumption rule that keeps parked runs from duplicating stacks.

---

## §5 Furniture and placement (T2b)

### 5.1 The item side

`ItemCategoryId` (`item-registry.ts:43`) gains `'furniture'`. Furniture items
are ordinary `ItemDef`s — id, name, `buyPrice`/`sellPrice`, `shopWeight`,
texture — so the bag, storage, Kecleon buy-back and the market (doc 24) all
handle them with no special case; `effect` is `{ kind: 'none' }`.

The *placement* data lives beside the object schema the game already has.
`ObjectConfig` (`shared/types/dungeon-object-types.ts:9-20`: `frameType`,
`frameCount`, `frameWidth/Height`, `baseTexture`, `offsetX/Y`) is extended,
not replaced:

```ts
// shared/config/furniture-registry.ts
export type FurnitureLayer = 'floor' | 'rug' | 'object' | 'wall' | 'surface';
export interface FurnitureDef extends ObjectConfig {
  itemId: string;                 // the ItemDef this places
  footprint: { w: number; h: number };   // cells, at rot 0
  layer: FurnitureLayer;
  rotations: 1 | 2 | 4;           // how many distinct orientations exist
  walkable?: boolean;             // rugs and floor mats
  surfaceSlots?: number;          // a table that holds small items
  table?: string;                 // doc 26 minigame id — this object is a game table; implies the
                                  // `play` verb, which opens the yard's lobby for that game (shipped
                                  // 2026-09-28: `home-interact.ts` interactVerbOf / homeTableOpening)
  interact?: 'sit' | 'sleep' | 'read' | 'chest';
  outdoors?: boolean;             // may go in exterior slots
}
export const FURNITURE_REGISTRY: Record<string, FurnitureDef>;
```

Layers stack in that order and one item per layer per cell; `wall` items
occupy the room's top edge cells only; `surface` items sit on an object with
`surfaceSlots`. `DungeonObjectManager.createObject(x, y, config)` renders them
(it already renders `OBJECT_CONFIGS` sprites in dungeons), with the depth
rule mons 10 / effects 10.5 extended so a player walks behind tall objects.

### 5.2 Where furniture comes from

| Source | Mechanism | Share of catalog |
|---|---|---|
| **Kecleon Wares** | a fourth `ShopKind` `'wares'` (`shop.config.ts:43`), same `KecleonShopDialogComponent` via `DIALOG_DATA` (`kecleon-shop-dialog.component.ts:250-252`), daily stock from `dailyShopStock(date, tier, 'wares')` seeded `hashString(date + 'shop-wares')` (`:94`), rank-scaled size `BALANCE.wareStockSize` | most of it; the fourth brother is a *cousin*, and the green Kecleon has opinions about that |
| Dungeon floor loot | `floorLoot: true` on a handful of small pieces with low `shopWeight`, DL-banded like items | rare, fun |
| Prize walls | dojo tickets (doc 25), yard tickets (doc 26): the feature cosmetics — a punching bag, a trophy shelf, a chess table | ~10 pieces, exclusive |
| Fishing | doc 27's junk table (a boot, a bottle, driftwood → a driftwood table) and trophy mounts for record catches | ~6 pieces |
| Market | doc 24: any tradeable furniture; prize-wall pieces are `untradeable` | — |

**Getting there without playing there (`?debug`).** Every route above is a
real progression, which makes the whole feature unreachable on a fresh save
— the plot is a story grant, the rooms are bank-priced deeds, the palette is
whatever you own. The F3 menu's **Base building** block fast-forwards all of
it (plot → deeds → 97 furniture rows → swatches) and, since 2026-09-20, a
**Garden** block beside it: flower beds plus the *Watering Can* — an ITEM,
not furniture, and the one gate `GardenService.water` actually checks, so
"grant every furniture piece" alone still left you refused at the flower —
a starter garden planted straight into the yard, and the garden day turned
over or slept through. Every button goes through the same service call the
earned path uses; the planting goes through the live `PlotScene` so the yard
redraws, and says "you are not on the plot" rather than writing something
invisible. Doc 31 §2.1 has the rest of that legibility pass.

### 5.2a The old furniture is a name and an icon (2027-01-01)

Furniture is the art packs' (§6.1). The 346 pieces of the table above are
turned into it once (`features/home/lib/furniture-conversion.ts`), and nothing
offers them as something to use any more, in any build:

- **Gone:** their shelves at the Wares counter with the weekday sets and the
  season's line, the 148 recipes that made them with the story's statues and
  the ranks' trophies (doc 53 §15), the furniture sets and their effects, the
  palette, the material audit and the projection audit, the starter tents and
  houses (`house_tent_*`, `h1s01` to `h1s16`; an old id on the wire reads as
  the plain tent or house), the 3D rows of everything nothing stands, and the
  wiki's furniture page.
- **Kept for good:** every old id with its name, icon and price, because a
  save, a parcel, a market listing or a gift can still show one
  (`furniture-old-rows.config.ts`, 315 rows; `getFurniturePiece`), the
  conversion and its table, and every id the server accepts.
- **Kept because the game stands them itself:** 31 of them, in the neighbors'
  homes, a camp's fire, the Crafting Table of a build without the packs, weeds
  and the Gracidea beds. Those are still whole rows of `FURNITURE_REGISTRY`.
- A piece with only a name is neither drawn nor counted in a saved room, and
  is written back untouched (`isConvertedPiece`).
- The server's market table still lists the old rows. `scripts/old-wares.ts`
  holds what the generator needs to keep that table as it is until the library
  and the server drop them.
- **Its art is still on the asset host**, and nothing deletes it without the
  owner's yes: [the list](../audit/unused-home-art.md).

### 5.3 Wallpapers and floors are free

Every one of the 104 dungeon atlases carries a complete `wall` and `floor`
autotile set with variants (`DungeonTileset.variantMap`, `dungeon-tileset.ts:17`).
A wallpaper is `{ tileset, variant }` for the `wall` section, a floor the same
for `floor`, and the room re-skins through the autotiler at load. **104
themes at zero art cost**, sold by the wares counter as *swatches* (one
`ItemDef` per theme, `BALANCE.wallpaperPrice`, unlocked for purchase only for
dungeons the player has cleared — "you can only decorate with a place you
remember", which is the fiction doing the gating for free). Choosing a swatch
you own is a picker in the editor, not an item to place.

### 5.4 The editor

**Decision: a canvas cursor over the live scene, not a DOM grid.** The
`dialog-dungeon-generator` grid (`dialog-dungeon-generator.component.ts:71-73`)
is the right shape for a *preview* but a placement editor wants the actual
sprites, the actual depth sorting and the actual room, and it wants to feel
like walking. So: the player opens the editor at the door (or via the hub
menu while at home), the leader sprite hides, and a **cursor** (a 16-px cell
highlight, `addCrispText` label with the item name) moves on the room grid.
The Angular side is a `PmdDialogFrame`-chromed **palette** docked to one edge
(`scaled: false` pane so it sits in screen space, as the move wheel does),
listing owned furniture by layer with the live CDN image per row — the
`debug-asset-map` catalog pattern, including its `(error)` broken-asset
flagging. Palette and cursor are two views of one `HomeEditorStore` signal
state.

Operations: **select** (palette → cursor carries a ghost of the footprint,
tinted green/red by validity *and* labeled "fits" / "blocked" so validity is
never color-only), **move**, **rotate**, **place**, **pick up** (cursor over a
placed item → it returns to the palette), **swatch** (wallpaper/floor picker),
**undo** (single level: the last commit is kept as a reversible diff),
**done**. Every commit writes `pmdHome` immediately and calls
`SyncService.markDirty()` (`sync.service.ts:62`) — the same throttle every
other hub write uses.

**What is left of it (2027-01-01).** The rooms' editor went with the old
rooms (§6.1), and the half of `HomeEditorStore` only it used went after:
its open state, Free placement, the Bag drawer, the piece toolbar,
wallpaper and floors, and every spoken line but a refusal. The store keeps
the load and repair of an old save, what the garden writes, and taking up,
turning, putting down, putting away and undoing one piece in the yard, which
only `YardBedsService` drives. The plot scene draws a plain room: no pieces,
no room effects, no yard pane, and a key that only leaves, goes through the
inner door or talks. The paragraphs below are the record of how it was.

**Decluttered (2026-11-20, #4474 part 3).** The owner found the decorating
UI "cluttered and complex". What changed, and where each line went:

- **Removed: the Cursor tab and pane.** Its lines moved: the room and slot
  count to the Bag's header; what is held to the carry bar's name ("Placing
  Table"); the heading and the fit ("Fits here." or why not) to the live
  line, beside the last announcement; the cursor position and what stands
  under it ("Under the cursor: …") to the room's description — the 3D
  canvas's name, and in 2D a screen-reader-only description that is also
  where focus is parked while a piece is carried (`editorCursorWords`).
- **Removed: the footer's verb row** (Rotate, Free, Place / Lift, Put away,
  Undo). Every verb on a piece is the **piece toolbar's**, drawn over the
  room in 2D now as well as in 3D: the plot scene is a view that draws it
  (`HomePieceToolbarService.attachView`) and publishes its anchor above the
  cursor in client px (`roomPointToClient`). So Enter / A with empty hands
  selects in 2D too, and a tap on a piece opens its bar, as in 3D. The keys
  (R, G, Delete, Backspace, X, R3, SELECT) still act directly.
- **Removed: the touch d-pad.** Taps aim, place and select.
- **Merged: Furniture, Sets and Wall & floor** are the tabs of ONE Bag
  drawer (`HomeEditorStore.bagOpen`, shared by the 2D and docked editors).
  It is open when the editor opens with empty hands, shuts when a piece is
  taken (focus to the room), and opens again from the header's Bag button
  (`icon/Editor_Bag.None.png`) or Back. Back walks out one layer a press:
  the bar closes, the piece in hand goes back (a palette piece into the Bag,
  which opens on its row; a lifted one to its cell), a shut Bag opens, and
  only Back from the open Bag with empty hands leaves (the 2D editor closes;
  the docked one leads to the 2D editor).
- **Kept:** the live announcement line, the one-time controls hint, and ONE
  header row: Done (`icon/Editor_Done.None.png` and its label), the room
  switch, the 2D/3D toggle (2D only; docked, the surface's quick-actions row
  holds it) and Controls. The heading the region is named by is off screen.
- In 3D a shut Bag publishes `--home3d-dock-inset: 0`, so the room frames at
  full width and the header row sits at the room's bottom right; on a phone
  the dock below the canvas takes room only while the Bag is open.

**Transfers are journalled, because a compensating write is not a
transaction.** Placing and picking up each move one piece between two RxDB
collections — the layout (`pmdHome`) and the player's things (`pmdBag` /
`pmdStorage`) — and RxDB has no transaction spanning them. The editor writes
the destination first and undoes it if the source refuses, which covers a
*refusal* and nothing else: a process that dies between the two writes, or a
compensating write that itself fails, used to leave the piece placed AND
still counted in the storeroom, with nothing in the save that knew it.

So a transfer is recorded in `pmdFurnitureTransfers` before its first write
and settled after its last, and a row is settled only when the second write
*answered* — a write that threw may have landed anyway. An open row carries
the two facts that tell the halves apart afterwards: `instanceId` (is the
placement in the layout?) and `expectOwned` (do the player's copies read what
they would after the inventory write?). `FurnitureTransferRecovery` runs from
`HomeEditorStore.load()` — the one loader the plot scene and the editor both
come through — and applies the single action those two facts imply: debit the
copy that was never taken, hand back the piece that reached nobody, or remove
the placement the pick-up never cleared. Every path ends with the piece
existing exactly once, on exactly one side. A snapshot restore clears the
ledger, since an open row's `expectOwned` was counted against the save that
was just replaced.

**Rules the validator enforces** (pure function, spec-tested):

1. Footprint within the room; cells free on that layer; `wall` items on the
   top edge; `surface` items only over a surface with a free slot.
2. **The door path stays open**: a BFS from the door cell over non-walkable
   objects must still reach every walkable cell that was reachable before the
   placement — no sealing yourself out, no sealing a resident in. Blocked
   placements say why ("This would block the door") in a live region.
3. Slot caps by tier; exterior items need `outdoors`.

### 5.5 Input, all three worlds

**No call site names a key.** `InputBindingsService`
(`core/services/input/`, defaults in `shared/config/input-bindings.config.ts`)
owns the action → (keys, pad buttons) map, persists the player's remap in
localStorage, and every surface here asks it what a press meant. Before it
existed the editor read raw key codes (`case 'ArrowUp':`) and the plot scene
raw button indices, so a player who remapped their controls found the one
screen in the game that ignored them — and had nowhere to remap *to*. The map
is a signal: the pad registration is rebuilt by an `effect`, so a remap
applies without reopening the editor. (A Controls settings screen is still
missing — see §11; `__pmdTestApi.remapInput()` is the only way in today.)

- **The loop** (owner, 2026-09-23 — "pressing A on a controller does not
  place an item"): taking a row shuts the Bag and carries the player to the
  room with the piece in hand, so the pad loop is A, aim, A. Back (B / Esc)
  walks out one step at a time (§5.4, "Decluttered"): the piece toolbar,
  then the piece in hand (a palette piece back into the Bag, on its row),
  then a shut Bag opens; from the open Bag with empty hands the editor
  closes.
- **The Bag's tabs are tabs of the shared strip** (`PmdTabStripComponent`,
  `owner="overlay"`), so LB/RB and `Q`/`E` switch them exactly as they switch
  tabs in every dialog, with the same device-following cue beside them.
- **A held button is one command.** `LibGamepadService` auto-repeats every
  held action after 250ms, and a key repeats; once A carried the player to
  the room, a long press took a piece and then placed it. Only the four
  directions repeat in the editor (hold to walk the cursor); every verb fires
  once per press.
- **Keyboard** (defaults): arrows move the cursor, `R` rotates, Enter takes /
  places / picks up, `Q`/`E` switch panes, `H` walks the rooms, Backspace
  undoes, Esc backs out, `?` opens Controls at the editor's section. `F`
  opens and closes the editor from inside the house. Tab is the browser's,
  never bindable (2.1.2).
- **Gamepad**: `LibGamepadService` action registration, the action ids doubling
  as the binding ids so they cannot collide with another overlay's
  (`hub-menu.component.ts:28` `PAD_ACTIONS` pattern): d-pad/stick moves, A
  takes / places / picks up, B backs out, X rotates, Y opens the editor and
  then walks the rooms, LB/RB switch panes, LT/RT page a list, SELECT undoes
  (it was RB until the shoulders became the tab pair), START opens Controls
  at the editor's section. START was Done until 2026-10-07; Done is B from
  an empty palette (everything saves as it goes) and the named button, and
  `home.done` stays bindable: Controls lists it as "Controller: none". Every
  pad button is spoken for in the 3D editor, so giving Done one means
  freeing it first; Controls refuses it by naming the holder. B never leaves
  in one press from a held piece, the Cursor pane, or a panel over the
  editor, including the B (or Escape) that closed that panel
  (`DialogService.handledPadPress`).
- **Touch**: every verb is a named button on the piece toolbar (a tap on a
  piece opens it; carrying, it is up), a tappable tab, room or header
  button, and the deck's buttons send the pad's. SELECT is the one editor
  default the deck does not render; the toolbar's Undo is its twin.
- **The legend** is built from the bindings on the device in hand
  (`InputDeviceService.binding()`), per pane and per state — A reads "Take" on
  the palette, "Place" with a piece in hand, "Pick up" with empty hands — so
  a remap or a device switch re-labels it on the spot. Since 2026-10-07
  (owner playtest: the controls "should be in an options menu and not clog
  up the space for the UI") it is off screen: a `hidden` list that is the
  header's **Controls** button's description, so a screen reader still hears
  it. The button (and `?` / START) opens the Controls dialog scrolled to
  "Home editor" (or "Home in 3D" from the docked editor), whose section
  intros carry the "how to decorate" sentence, the touch route and the 3D
  gestures. A new device gets one line, once: "Press ? for controls.",
  dismissible (`HomeEditorControlsHintService`). Before/after captures:
  `records/captures/art/home-editor-declutter-2026-10-07/`.
- The Phaser side does *not* poll the pad while the editor owns input — the
  editor is UI, so it lives in the Angular input world. This line was aspirational
  for a while: `PlotScene` polled button 3 for "toggle the editor" while the
  overlay treated the same button as "open / next pane", so opening by pad was
  a race between two handlers and pressing it inside the editor closed the
  whole screen. The scene's toggle (key and button) is gone; the overlay owns
  both.
- The highlighted palette row draws its outline from the highlight index, not
  from `:focus-visible`: a pad press focuses the row programmatically, which
  is not keyboard modality, so the selection would otherwise be audible and
  invisible (the ticket #232 class of bug).
- **Touch** (`TouchDeviceService`, `touch-device.service.ts:15`): tap a cell
  to move the cursor there (with a piece in hand, to put it down; on a placed
  piece, to open its toolbar), drag in Free placement, and the piece toolbar
  holds the verbs. There is no on-screen d-pad since #4474 part 3.
- The editor sets a third term on the plot scene's `isUiCaptured` closure
  (**shipped as `this.editor.open()` in `plot.scene.ts:566-567`, not a local
  `editorOpen()`**), exactly as the hub adds `chat.inputCaptured()` and
  `gallery.open()` (`hub-world.scene.ts:325-326`), so the walker is frozen
  without a CDK dialog needing to exist.

---

## §6 Visiting (T2c)

Two flavors, two transports, one rule: **visitors render, they never write
the host's save** (MP-1).

### 6.1 Live visits — the party layer

A party peer standing on the west road can pick a teammate's plot from the
road sign ("Visit — <team name>"). Protocol, following the `emote` action
pattern (`party-session.service.ts:258-261`):

- New Trystero action `homeSnap`: the home snapshot, whole
  (`BALANCE.homeSnapshotMaxBytes`, 240 KiB, for the upload too; no
  compression needed, Trystero chunks large payloads itself). It was 12 KB
  until 2026-12-29: garden beds in the old rooms, which nobody is shown, then
  cost a visitor the residents and the yard's beds. A live visitor is not
  sent to the server's copy instead, because a guest's or a private home has
  none there. The largest home the game writes fits; one that did not would
  be trimmed and reported (`HomeService.buildMine`).
- A visitor's presence gains `homeOwner: <peerId>`; on seeing a peer arrive
  at `location: 'plot'` with `homeOwner === selfId`, the owner sends
  `homeSnap` to that peer (targeted send, as `snap` is today at `:265`), and
  again after any editor commit while a visitor is present.
- The visitor's `PlotScene` renders the received layout **read-only**:
  furniture as sprites, residents as idle NPCs (§7), the interior enterable.
  Ordinary visitor interactions are door-only: no editor, no pick-up, no chest.
  A deed holder has only the own-plot permissions in §6.4. Chatter uses
  doc 23 (bubbles work anywhere presence does).
- Ghost rule: on the plot, ghosts render only for peers whose `homeOwner`
  matches the plot being shown — two teammates visiting two different homes
  do not see each other.
- The owner leaving (or the party dropping) fades the visitor back to their
  own plot with one authored line.

**Sudowoodo's menu** (owner 2026-12-28, 2026-12-29). Where the packs are on,
pressing interact at his stall asks first (`WaresMenuDialogComponent`,
`WARES_MENU_DIALOG`): Quick shop, Workshop, Browse, or Leave. Only Browse
loads the 3D shop to walk round. On a device without 3D the menu has no
Browse, and all the rest. Without the packs the stall opens its counter at
once, as before.

- The quick shop (`WaresQuickDialogComponent`, its state in `QuickWares`)
  sells all the walk-in shop does except the showrooms: today's furniture a
  room at a time, walls and floors, outfits, emotes, ground, seeds, selling
  and buying back. Nobody has to walk in to buy or sell.
- Things are ticked, one by one or a room at a time, over all the shelves,
  and one press pays. A tick takes one of a thing; "Select the whole room"
  takes what the player is missing of it, as the room list below does.
- It has no till of its own. Furniture, walls and floors are one purchase, all
  or nothing, through `WaresSale.sellAll`, the server's check before any
  Poké moves. The rest is bought one copy at a time from the counter
  (`WaresCounter`, a `ShopCounter` nobody draws). So a press can stop part
  way: a notice then names what was bought, what was not and why, and what was
  not stays ticked. Never write a second way to sell.
- The furniture's names and prices come from `WARE_ROOM_TABLE`, the list the
  server sells by; the packs' own lists only add pictures, sizes and numbers.
- Every card's picture says by itself what is sold (`WareArtComponent`; there
  was a larger preview panel until the owner took it out on 2026-12-29):
  furniture by the packs' own pictures, an outfit on the player's own Pokémon,
  an emote as it plays, a seed as its flower, and the ground and the Friend
  Areas as pictures of the places. The flowers, and old furniture on Sell, are
  drawn from their models by `ModelPictureService` once their tab is open,
  with an icon where 3D cannot be drawn. No room of the shop is ever loaded.
- The Workshop is the counter's own dialog on that shelf alone
  (`ShopDialogData.only`). In the shop it has its own button in the top row.
- The quick shop and the Workshop open over the menu, and closing them comes
  back to it.

**Buying a whole room** (owner 2026-12-27). In Sudowoodo's walk-in shop one
button lists the furniture of the room the player is in
(`WaresRoomListDialogComponent`), a line for each kind, starting with what
they do not have yet; the room's wall and floor are lines too, off at the
start. Nothing is paid before Buy.

- The list and the money are one purchase (`SaveService.buyHomeWares`). The
  debit and a receipt (`deedPurchase: { kind: 'wares', mark, price }`) are one
  profile write; the home write after it brings all the furniture and `mark`.
  A save that stopped between the two is settled by the same
  `recoverDeedPurchase()` as a deed: the furniture is there, or the money goes
  back to what the player carries.
- It is held against the home as it is saved when Buy is pressed: another
  tab's purchase, another game day, a home with no space for a kind
  (`PACK_HOME_MOST.wares`) or over `SAVE_LIMITS.homeBytes` refuses all of it,
  and nothing is paid.
- The server is asked about one line, which settles the day. The others are
  held to `WARE_ROOM_TABLE` here, by the rule and the list the server itself
  uses: a room has up to seventy-seven kinds, and its check takes one at a
  time.
- The wall and floor on the list are the ones on show. Most rooms of the pack
  have none of their own for sale: in the shop they stand with
  `STAND_IN_LOOK`, which is the line; in a showroom, with the pack's own
  walls, there is no line for it.

**The home of the furniture packs** (2026-12-23). A host who furnished it
sends it along in the same snapshot, as `pack` (`HomePackSchema`: rooms,
openings and pieces, 48 KB at most, and nothing else of the save). An older
client drops the key and shows the old rooms. A visitor whose device has no
3D keeps the one plain 2D room. Everyone else walks into it from the host's
door (`PackVisitDialogComponent`):

- Doors, drawers, lamps and seats work for that visit only, and the party
  members inside one home see each other and what they use
  (`RoomSyncService`, kept apart by whose home it is). Nothing can be moved.
- When the host saves a change, the visitor is shown it and stays where they
  stand; one who was sitting gets up. When the host leaves, the visitor is
  let out.
- Nobody is shown the old rooms (owner, 2026-12-27). A home sent with no
  `pack`, as every one published before that day's release is, or with one
  that cannot be read, is the bare home its tier starts with, one room for a
  tent, as its owner sees it before placing anything (`homeToVisit`, decided
  on the visitor's side). A host who built rooms and put nothing in them is
  visited in those rooms.
- The model homes are furnished with the packs' pieces in
  `model-home-rooms.ts` (stills: `previews/visited-homes/`).
- The residents say their line of the day when talked to, as in the old rooms.

**The old rooms are gone from the code (owner, 2026-12-27).** Their editor,
its docked 3D view and their 3D walk are deleted. What is left in 2D is the
one plain room for a device that cannot draw 3D (owner, 2026-12-21), and a
build without the packs opens that same room for everybody. Old saves,
snapshots, parcels and gifts are still read, and their furniture is still
converted (`furniture-conversion.ts`, `furniture-swaps.config.ts`).

What the old rooms could do and the new ones cannot yet, to be built again
later. All of it last worked indoors in commit `40f458994` (for a visitor,
`281c65102`), in the files named here:

| What | Where it was |
|---|---|
| Game tables | `PlotScene.dispatch`, verb `play` → `TABLE_DIALOG` (`homeTableOpening`) |
| Crafting stations | verb `craft` → `CRAFTING_DIALOG` (`homeCraftingOpening`) |
| Books and signs | verb `read`, the piece's `readLines` (`furniture-registry.ts`) |
| The bell | verb `ring`, `bell-sway.ts` |
| Flower beds indoors | `garden-verbs.ts`, `garden.service.ts`; drawn by `placed-props.ts` in 2D and `home-3d-room.ts` in 3D |
| Accessories | what a resident wears, `PlotScene.spawnResidents` (`driver.setAccessories`) |
| Room mood | `room-effects.ts`, `room-effects.config.ts`, `furniture-sets.config.ts` |

The verbs themselves still answer on old pieces standing in the yard.

**The old room's 3D drawing is gone too (2027-01-01).** `Home3dRoom` with its
walls, its house and yard, the diorama, the woven surfaces and the wall
panels went, and so did the camp's yard-editor layer (its cursor, the piece
in hand, the picks and the see-through). `view-3d/home` is no more:

- `view-3d/rooms/home-3d-scene.ts` is the furnished rooms' renderer. It draws
  the set it is given (`dress`) and nothing of its own.
- `view-3d/shared/` holds what the camp, the rooms, the model viewer and the
  lake read: the pieces' layout, pictures and models, the lamps, the house's
  facade, the pointer input.
- `view-3d/camp/camp-3d-walk-chunk.ts` is what is left of the editor's chunk:
  the hover outline, the click's picks and the walk's effects.

The ordinary live visit touches no save and needs no server. A visitor who
has never signed in can visit; a guest owner can host. Friend deeds and
own-plot edits require the account layer (§6.4).

### 6.2 Async visits — the account layer

Walking through a friend's house while they are offline needs the server to
hold the layout (doc 21 §5). One entity, following `PmdSave`
(`entities/pmd/pmd-save.entity.ts:12` — `@Unique(['user'])`, a jsonb blob the
server validates and never mutates):

| `pmd_home_snapshot` | |
|---|---|
| `user` (unique) | owner |
| `layout` jsonb | `PmdHomeSchema` from `libs/pmd-shared/pmd-contracts` (the same Zod object the client validates with) |
| `visibility` | `'friends' \| 'public'` — `'private'` homes are simply not uploaded |
| `teamName`, `leaderSpecies` | denormalized from the player card at write time, so the directory needs no join |
| `updatedAt` | |

Routes, in the `PmdController` under its class-level `JwtAuthGuard`
(`pmd.controller.ts:43`):

- `PUT /api/pmd/homes/mine` — body `{ layout, visibility }`; called from the
  editor's "Done" through the sync throttle (never per-placement); a named
  `UserThrottlerGuard` limit (doc 19 §8).
- `GET /api/pmd/homes?cursor&limit` — **`@Public()`** (doc 21 §4.2's rule for
  content reads), public homes only, newest first, paged, each row a player
  card projection (doc 19 §4).
- `GET /api/pmd/homes/:userId` — public, or friends-only when the caller is an
  accepted friend (`pmd_friend`, doc 19 §4); otherwise 404, never 403 (do not
  confirm a home exists).
- `DELETE /api/pmd/homes/mine` — go private.

**The visitor setting is retried until the server has it** (2026-12-24).
`HomeService.setVisibility` notes the change for the account before it sends
anything (`features/home/lib/visitor-setting.ts`), and only the answer to
that very change clears the note. `HomeVisitorRetryService` sends an
unconfirmed one again:

- at a start, a sign-in and a return to online, and after a try with no
  answer three times more (`BALANCE.homeVisitorRetry`), then not until the
  next of those. A confirmed setting sends nothing.
- The note is in localStorage, one key per account, not in the save: it is
  about the account's copy on the server, and a save can be restored, reset
  or swapped for another account's while the note has to stay. It holds the
  setting, an id per change, the save slot, whether it is still owed, the
  widest setting the server may still hold and whether the player was warned.
- Writes to the server's copy go one at a time, so a publish still out
  cannot land after the take-down that followed it.
- A removal needs only the account's session. A home is published only from
  that account's own reconciled save, in the slot the change was made in.
- When another save has taken the place of the one the change was made in
  and the two disagree, the setting that lets in fewer people stands, in the
  note and in the save.
- An account with no note yet whose save says private sends one take-down,
  and its confirmed note keeps later starts quiet.
- When the third of those tries has failed too, about two minutes after the
  change, a standing screen notice says it has not arrived and that the home
  may still be open to the people it was open to before (owner 2026-12-23).
  Only for a change that closes the home to somebody the server may still let
  in: one that opens it, or that the server's copy already matches, is
  retried without a word. Once per change, across tabs and reloads.
  Dismissing it stops no try. It goes by itself when the server has the
  change, a newer change takes its place or the account signs out.

Client: the road sign's **Directory** tab (sign-in gated for the *friends*
filter, public browse open to guests) lists homes; picking one loads the
layout into `PlotScene` in visitor mode, identical to §6.1 with the owner
absent. Residents render from the snapshot's resident species. The visitor's
own presence says `location: 'plot', homeOwner: 'async:<userId>'` so live
peers are not confused.

**Guestbook: deferred.** A `pmd_home_visit` row (visitor, owner, one closed-
vocabulary phrase from `story.quickchat.*`, doc 19 §6) is cheap and on-theme
— "someone remembered your house" — but it is a write from a stranger onto
your thing, which is a notification surface and a small abuse surface. Ship
visiting first; add the guestbook when the friends list exists and can gate
it to friends by default.

### 6.3 Offline face

Doc 19 §7's row, made concrete: with no network the Directory tab shows
"The road is quiet today." and the three model homes (§3.1), which are always
walkable because they are authored layouts. Ordinary live visits need no
server at all. Your own house editor, tiers, Persian deeds and residents never
notice the network.

### 6.4 Friend plots — ticket #2018 design

**Removed 2026-12-25 (owner).** From 2026-10-16 a friend could buy a deed to
one of three slots in a host's home world and furnish it. What it was for,
owner's words, was that "players trade furniture pieces with each other", and
the trade window does that now
([doc 54 §12](54-player-trade.md)). The design and its code are in the git
history of this file (ticket #2018).

The client has no way to buy, look at, furnish, pack up or give up a slot, and
sends nothing about one. What is left, until the server holds no deed and owes
no refund:

- **Refunds are still collected.** `PlotRefundsService` reads
  `GET /pmd/plots/mine` when the home map stands, credits each refund into the
  save once (`SaveService.creditPlotRefund`, by the refund's id), acks it, and
  says why the Poké came (`story.home.plotRefund.text`). It reads a refund
  whatever its `reason` is.
- **The furniture loan still counts** (`features/home/lib/plot-loans.ts`).
  A piece on a deed never left the owner's storeroom, so while the server lists
  the deed the piece can't be placed at home as well, and the storage dialog
  says where it is. The answer that no longer lists the deed frees it, and so
  does a 404, once the route itself is gone. No answer changes nothing: the
  last list is kept per account for offline.
- **Older clients in a party.** `homeSnap.plots` is not read, and `plotDirty`
  has a listener that drops it: Trystero queues a kind nobody listens to.

**What the server does, and in which order.** First this client ships. Then
api-time refuses new deeds, and a one-time job goes through the sold ones: in
one transaction per deed it writes the refund of the price paid and deletes
the deed. Running it twice pays nothing twice, because the second run finds no
deed. `GET /pmd/plots/mine` and the ack stay until every refund is collected.

---

## §7 Residents

A house with nobody in it is a diorama. Up to `BALANCE.homeResidentsByTier`
roster Pokémon can be assigned to live at home from the team desk (Chansey:
"Form 9-C. Change of address. …Yes, *again*.").

- **Who**: any roster entry with `partySlot === -1` (storage,
  `database.service.ts:62`) — party members are on expedition by definition.
  Assigning writes the id into `pmdHome.residents`; the roster entry gains
  nothing (no schema bump): `resident` is derived from the home doc.
- **Rendering**: each resident is loaded through `PokemonLoaderService` +
  `PMDAnimationDriver` the way hub station NPCs are
  (`hub-world.scene.ts:810-815`), with the hub-NPC animation set (Idle + Walk
  only), and wanders between authored `idle` points inside the house on a
  slow timer; shiny residents load `{ shiny: true }`.
- **Interaction**: walk-up + `E`/`A`/tap → one line in register from
  `story.home.resident.<mood>.<n>` with the doc 13 §13 `.species_<slug>`
  variant fallback; moods rotate on the day key (content, no code).
- **Rules**: moving a resident into the party (team desk) removes it from
  the house view until it returns; a resident that is the story Partner is
  refused with a line (the Partner clings, doc 13 §2). Residents are purely
  cosmetic — no stat, XP or belly effects — so the house is never a chore.
- **Visitors** see residents as NPCs with the same lines; residents never
  speak *about* the visitor, which keeps the content owner-agnostic.

### 7.1 The residents dialog: two tabs and an icon grid (2026-09-20)

The dialog that assigns them was two stacked cursor lists, and the owner's
report was that the bottom one showed one or two Pokémon:

> "the residents dialog in base building menus … has the same issue as other
> dialogs with two sections splitting it in half. the could move in list
> doesn't have enough space to show more than 1 or 2 pokemon in the list."

Measured on the built app at 1920×1080, with 80 candidates: **two rows**. The
arithmetic is not the list's fault — it is the two-section shape. A CDK pane
is at `zoom: 3` on a desktop, so the whole dialog had ~306 *authored* px to
spend; each half then paid for its own heading and its own page rail, and the
`min-height: 104px` that stopped either half collapsing was a floor the body
could not afford twice.

So both halves of the owner's own suggestion, because they fix different
things:

- **Tabs** (`@angular/aria` `ngTabs`, the shape Kangaskhan storage already
  uses) give the chosen side the WHOLE body. The tab labels carry each
  side's count, so "how many could move in" is answerable without switching.
- **An icon grid** (`appPmdIconGrid`, doc 29 §6c) spends that body on 44px
  portraits instead of on lines. Same measurement, same viewport: **36**
  icons in a 12×3 window, page 1 of 3. On a 390×844 phone, 45 in 5×9.

The rest follows doc 29 §6c rather than being decided here: the name and the
typing follow the CURSOR (every cell's `aria-label`, plus an info line
written by focus as well as by mouse hover — never hover alone); a cell is
one control that opens an action menu as a card OVER the grid — closed by its
`×`, by Escape or by choosing an action, with the grid left mounted
underneath so the cursor never moves — and that card is where Move in / Move
out live; and the refusal stays a spoken line rather than a
disabled control, so "why can I not move anyone in" is answered by pressing
it. A full house therefore still reads `0 of 0 living here` and says
*"There is no room for {{item}}. A bigger deed would make one."*

---

## §8 The art pipeline — the expensive half

**What exists.** No furniture atlas. On the CDN's `objects/` prefix, live-
checked: `Tent.Flip.png`, `Campfire.Flip.png`, `Chest.None.png`,
`Sign.None.png`, `Pot.Flip.png`, `Fence.Flip.png` are usable as placeable
props today; the rest are stairs, portals and traps. There is no
`objects/manifest.json`, so the catalog is enumerated in code, not
discovered. The 104 tileset `wall`/`floor` sets are free (§5.3) and cover
every wallpaper and floor the launch needs.

_Updated 2026-09-14 (doc 30 A1/A6): `objects/manifest.json` now exists and is
read at runtime, and ten of its animated strips — `Flowers_Town_1..5`,
`Flowers_Tropical_1..5` — ship as catalog rows, so the count of real props
is sixteen, not six. They are the `decor` price band (§9) and the first
pieces whose art animates; `Campfire` is NOT among them, because the dump
gives it a single frame despite the 2-frame idle this section assumed._

**What launch needs.** A catalog of **~40 placeable pieces**: 6 existing
props, ~24 commissioned or generated core pieces (bed, table, two chairs,
bookshelf, rug ×2, lamp, plant ×2, chest variants, cushion, clock, painting
×2, stove, barrel, crate, window, banner, well, bench, mailbox), ~10 feature
prizes (punching bag, trophy shelf, chess table, fishing trophy mount,
aquarium, driftwood table, bell, lantern ×2, Bidoof plaque).

**Spec for new sprites**, so any source (commission, generation, hand-drawn)
yields interchangeable files:

- PMD top-down three-quarter perspective at the game's native 16 px cell;
  footprints in whole cells; sprite height may exceed the footprint (a
  bookshelf is 1×1 cells, 16×32 px) with `offsetY` doing the anchoring.
- PNG, transparent, `objects/<Name>.None.png` for static, `.Flip.png` for
  mirrored pairs, `<Name>.<frames>.png` strips for a 2-frame idle
  (campfire, aquarium, clock).
- Palette held to the PMD range (no gradients, ≤ 32 colors per sprite, a
  1-px dark outline) so commissioned and generated pieces sit beside SpriteCollab
  work without reading as a different game.
- Delivered with a `FurnitureDef` row; `scripts/validate-content.ts`'s
  HEAD-check gate extends to every `baseTexture` in `FURNITURE_REGISTRY`, so a
  missing file fails CI rather than rendering a broken image.
  _(corrected 2026-10-12: there is no `scripts/validate-content.ts`. The gate
  is `scripts/audit-item-assets.ts`, which HEAD-checks `objects/<texture>.png`
  for every furniture row that has art and skips the empty-`baseTexture`
  placeholders (its header, lines 1-11). It runs as `pnpm run audit:items`
  and inside `pnpm run validate:content` (`package.json:26`), which CI runs
  in `.github/workflows/pr-checks.yml:451`.)_

**Process.** Doc 14 §5's Tier-2 pipeline is the precedent: generated output
needs a hand-truing pass, and that pass is where the time goes. Budget it as
the T2b critical path, not a follow-up. **Until art lands, every catalog
row renders a labeled primitive** (a colored footprint rectangle with the
item name under `?debug`, a neutral crate sprite in production) so the
editor, the rules, the persistence and the visiting can all ship and be
tested against the real catalog shape. The placeholder is a first-class
state, not a bug.

---

## §9 Balance and economy

Every number lives in `shared/config/balance.config.ts` (`BALANCE`,
`balance.config.ts:10`), per the repo rule; the names here are the contract:

| Key | First-pass value | Note |
|---|---|---|
| `homeLoanTier1..4` | 800 · 2,400 · 6,000 · 12,000 Poké | paid from `bankMoney` (`save.service.ts:757` `withdrawMoney` path), never from carried money — you cannot lose a deed to a collapse |
| `homeSlotsByTier` | 4 · 20 · 40 · 60 · 60 (+12 exterior) | |
| `homeResidentsByTier` | 0 · 1 · 3 · 6 · 8 | |
| `wallpaperPrice` | 300 | per swatch, per theme; a floor swatch is the same price |
| `wareStockSize` | 4 → 10 by rank tier | mirrors `MIN_STOCK`/`MAX_STOCK` (`shop.config.ts:32`) |
| `furniturePriceBand` | decor 50 · small 260 · medium 850 · large 2,400 | sell-back at the registry's usual ~1/4 ratio. `decor` (doc 30 A6) is the ambient band — the animated flowers — priced so a bed of a dozen costs less than one chair, because a single flower is not a purchase anyone makes |

**Why a sink.** The Persian bank makes carried money safe (collapse-proof by
construction) and the daily board pays RP *and* Poké, so a mid-game player
accumulates. The house is the game's first large, optional, purely cosmetic
sink, which is what keeps the market (doc 24) from being the only thing
money is for. **No pay-to-win**: furniture has no stats; the only functional
pieces are game tables (doc 26) and the pond (doc 27), and both have the
same per-day-key caps at home as in town, so a house is a convenience, not an
advantage.

---

## §10 Accessibility (WCAG 2.2 AA)

- The editor is fully operable by keyboard, gamepad and touch (§5.5); no
  operation is drag-only (2.5.7) — every drag has a tap-move equivalent.
- The cursor has a visible focus indicator (2.4.7, 2.4.11): a 2-px
  high-contrast outline plus the label, never a tint alone.
- Validity, placement, pick-up, undo and tier changes are announced in a
  live region (4.1.3); "fits / blocked" is text as well as color (1.4.1).
- The palette is a listbox with roving focus; rows carry the item name and
  layer as accessible names, not the image alone (1.1.1).
- No time limits anywhere in this feature (2.2.1).
- Resident wander and the door fade honor the app-level reduced-motion
  opt-out (`--ui-motion-shift`); the editor never relies on animation.
- Directory rows expose visibility state as text; locked tiers on the
  Charter page are sentences, not dimmed rows.

---

## §11 Tests

- **Schema**: `pmdHome` round-trips through `PmdHomeSchema` with every
  optional field absent and with every bound at its maximum; a 61st item is
  rejected on both sides.
- **Placement rules** (pure): footprint fit, per-layer occupancy, wall-edge
  rule, surface slots, rotation footprints, slot caps by tier, and the
  door-path BFS — including "placing this seals the only corridor" and
  "a rug is walkable".
- **Inventory truth**: place → item leaves the bag; pick up → returns; bag at
  cap → lands in the locked storage bin, never lost.
- **Input** (`input-bindings.service.spec.ts`,
  `home-editor.component.spec.ts`): a whole decorating cycle from the pad
  alone; the same cycle through `setVirtualButton` on the REAL gamepad service
  (what a phone has); a remapped key and a remapped button honored over the
  shipped one; the pane button opening the editor and then NOT closing it.
  **The Controls screen** (hub menu → Controls, `ControlsDialogComponent`)
  is how a player reaches the store: every `INPUT_ACTIONS` entry grouped by
  surface (`INPUT_ACTION_GROUPS`), a capture for one key or pad button,
  a refusal naming the action that already holds it on the same surface
  (`findBindingConflict`), and reset per action or for all. It remaps only
  what the store owns — the dungeon, hub and menus still hard-code their
  keys, which is app-wide work of its own.
- **Gate**: each tier's `Gate` against a save with the deed key, without it,
  and via the slow path; a home unlocked under an old anchor stays unlocked
  when the anchor moves (doc 19 §10 grandfathering).
- **Snapshot**: `PUT /pmd/homes/mine` validation, visibility rules and the
  404-not-403 rule; a friends-only home to a non-friend.
- **Visiting sim**: two in-memory peers over the `floor-sim.spec.ts` pattern
  — `homeSnap` is targeted, re-sent on commit, and a visitor's "placement"
  is rejected by construction (no intent exists).
- **e2e** (deploy-time only; automated jobs skip Playwright): walk west → plot →
  tent → return; open editor with keyboard and with `hasTouch` (the
  `ui-scale-probe.spec.ts` phone pattern); airplane-mode directory shows the model
  homes.

## Definition of done

- [x] `Exits` layer + hardcoded fallback; forgotten-place sign and closed line; `Scenes.Plot` + `PlotScene`; return spawn at the west mouth — shipped; the `Exits` read is now the shared `exitRectsFrom()` (`district-map.ts:452`), and doc 33 replaced the west map entirely
- [ ] `feature/plot/west-road.{json,png}` on the CDN with the three model homes; `validate:content` checks it — never built (corrected 2026-10-12): T2a shipped in-repo `public/maps/plot.json` (#17), W5a deleted it for the camp maps (#119, §3.1's note), and `validate:content` checks no map
- [ ] Interim primitive interior with the `?debug`-only label; tier props for 0–4
- [x] `pmdHome` collection + Zod `PmdHomeSchema` in `pmd-contracts`; `home?` on the save blob after M-A — shipped (`libs/pmd-shared/pmd-contracts/src/home.ts:183`)
- [x] `'furniture'` category; `FURNITURE_REGISTRY`; `'wares'` shop kind with seeded daily stock; swatches gated on cleared dungeons — shipped (`furniture-registry.ts`, `swatch-registry.ts`, `e2e/tests/wares-shelves.spec.ts`)
- [x] Editor: cursor + palette, all five operations, undo, validator with the door-path rule, autosave + `markDirty` — shipped (`features/home/services/home-editor.store.ts`, `features/home/ui/home-editor/`)
- [ ] All three input worlds, no drag-only operation
- [x] Residents from storage-slot roster entries; lines keyed with species variants — shipped (`home-residents.service.ts:63` filters `partySlot === -1`; `lineKey`/`speciesVariantKey` at `:120,128` over `story.home.resident.*`)
- [x] Live visits (`homeSnap`, targeted, read-only); async visits (`pmd_home_snapshot`, directory, friends visibility, throttled PUT) — client side shipped: `features/home/services/home-visit.store.ts` (live: the visitor's `homeOwner` presence, answered by the owner's targeted `homeSnap` — `party-session.service.ts:1000` makes the action, `sendHomeSnap` at `:1391`; async: `GET /pmd/homes/:userId`; no write path, and the editor refuses while `readOnly()`), `features/home/ui/dialog/home-visit-dialog/` (directory, friends and model tabs), `plot.scene.ts:2086,2097` `beginVisit`; `home.service.ts` publishes via `PUT /pmd/homes/mine` behind `BALANCE.homePublishThrottleMs` (5 min) and pages `GET /pmd/homes`. `'friends'` is a settable visibility, but the Friends tab stays hidden behind `HOME_FRIENDS_AVAILABLE = false` (`home.service.ts:72`) until the doc 19 §4 friend routes exist. The server side (`pmd_home_snapshot`, the routes and their throttler) is api-time's and is not verified here
- [ ] Offline face: "the road is quiet" + model homes; own-house features in §1–§5, §7 stay offline; friend deeds use api-time (§6.4)
- [ ] `home.config.ts` gates on the Charter page; Persian scenes ×5 keyed in en/es/ja; `validate-story-keys` green
- [ ] Every number in `BALANCE`; placeholder primitives for every catalog row until art lands
- [ ] WCAG 2.2 AA list in §10 verified with keyboard, pad and touch

---

## Ticket decomposition

Consistent with doc 19 §9. Each brief is what the ticket body says; the
"needs" column there is binding.

### T2a — The west road

**Lands:** `Exits` object layer read (with fallback) and the west overlap
zone in `HubWorldScene`; forgotten-place sign + `story.home.closed.1`;
`Scenes.Plot`; `features/home/scenes/plot.scene.ts` (preload the `feature/plot/`
map + `TinyMeadow` atlas, walkable exterior with `obstacles`, east return
exit, `spawn-west` hub spawn, `location: 'plot'` presence, hub ghosts
suppressed off-hub); tier-0 campsite props at the `door` anchor; interim
interior set with the `?debug` label; `home.config.ts` with the five tier
gates registered on the Charter page; Persian's `square.plot` scene at the
bank (`story.home.persian.tier0.*`, three locales); `pmdHome` collection
(schema only, tier + visibility written).
_(corrected 2026-10-12: the map shipped in-repo as `public/maps/plot.json`,
not under `feature/plot/` on the CDN, so no map was ever HEAD-checked; it was
deleted in W5a — §3.1's note.)_
**Touches:** `src/app/features/home/scenes/**`,
`src/app/features/town/scenes/hub-world/hub-world.scene.ts`,
`src/app/shared/enums/scenes.ts`,
`src/app/shared/config/home.config.ts`,
`src/app/core/services/database/**`,
`src/app/features/multiplayer/services/party-session.service.ts`,
`apps/pmd-online/public/i18n/**`.
**Acceptance:** walking left off the hub reaches the plot and back with no
dialog on the path; a save without `square.plot` sees the sign and the
closed line; hub ghosts never render on the plot; `pmdHome` spec; the map
asset is HEAD-checked by `validate:content`; lint, `tsc -p tsconfig.app.json`,
`pnpm run test`, `validate:story-keys` green; Playwright skipped (automated job);
`git status --porcelain` reported.

### T2b — Placement and furniture

**Lands:** `'furniture'` category + `FURNITURE_REGISTRY` (6 real props, the
rest as labeled placeholders); `'wares'` `ShopKind` with `dailyShopStock`
seeding and rank-scaled `wareStockSize`; swatches (wallpaper/floor
`ItemDef`s gated on cleared dungeons); the Tiled interior templates re-skinned
via the autotiler (or the interim set re-skinned, if the templates are not
ready — say which); `HomeEditorStore` + validator (footprint, layers,
wall-edge, surface slots, tier caps, door-path BFS) + cursor + palette + undo
+ autosave; inventory truth (place/pick-up moves items); keyboard, pad, touch
per §5.5; tier 1–4 deeds purchasable from Persian; residents (§7) with lines.
**Depends on:** T2a.
**Touches:** `src/app/features/home/scenes/**`,
`src/app/shared/config/furniture-registry.ts`,
`src/app/shared/config/item-registry.ts`,
`src/app/shared/config/shops/shop.config.ts`,
`src/app/shared/config/balance.config.ts`,
`src/app/features/town/ui/dialog/kecleon-shop-dialog/**`,
`src/app/shared/components/dialog/home-editor/**`,
`src/app/core/services/save/**`, `apps/pmd-online/public/i18n/**`.
**Acceptance:** every validator rule has a spec; placing then picking up
leaves the bag byte-identical; a door-sealing placement is refused with an
announced reason; the editor completes a full place/rotate/undo/done cycle by
keyboard alone and by pad alone; wares stock is identical for two clients on
the same date and tier; all numbers in `BALANCE`; standard gates green;
Playwright skipped; `git status --porcelain` reported.

### T2c — Visiting

**Lands (client):** `homeSnap` action + `homeOwner` presence field; road-sign
Visit/Directory dialog; visitor mode in `PlotScene` (read-only, residents as
NPCs, door-only interactions, ghost filtering by `homeOwner`); async visit
loading from `GET /pmd/homes/:userId`; `PUT /pmd/homes/mine` on editor
Done through the sync throttle; offline face (model homes + "the road is
quiet"); sign-in gate on the friends filter.
**Lands (api-time, separate ticket, migration operator-run):** `pmd_home_snapshot`
entity registered in `mikro-orm.config.ts` `entities`; `PmdHomeSchema` in
`libs/pmd-shared/pmd-contracts` (built `dist/` committed); the four routes with
`@Public()` on the reads and a named throttler on the PUT; 404-not-403.
**Depends on:** T2b, doc 21 M-A, the contracts `home?` field.
**Touches (client):** `src/app/features/home/scenes/**`,
`src/app/features/multiplayer/services/**`,
`src/app/features/home/services/**`,
`src/app/shared/components/dialog/home-directory/**`.
**Touches (server):** `apps/api-time/src/app-modules/pmd/**`,
`apps/api-time/src/entities/pmd/**`, `libs/pmd-shared/pmd-contracts/**`.
**Acceptance:** two-peer sim proves the snapshot is targeted and a visitor
cannot mutate; route specs for visibility and 404; a visitor who never signed
in can live-visit; airplane-mode directory shows the model homes; the server
half reports "migration required" in its handoff rather than writing one;
standard gates green in both repos; Playwright skipped; `git status
--porcelain` reported.

## Open items

- none (proposed as a fleet ticket by job 12769) What no view draws now: the
  wall rows' 3D models and their depth classes (`HOME_3D.wallPanel`,
  `Home3dModelSpot.wall`), which only the fit audit and the model viewer
  read, and the room's ambience and light tables (`room-effects.config.ts`),
  kept for the room mood in §6.1's table.
- none (proposed as fleet tickets by job 12687) What the old furniture leaves
  behind (§5.2a): the old rows of pmd-contracts' market table, library and
  server first; the neighbors' homes, the camp's fire and four kinds of floor
  loot, which still use old pieces; the prizes that hand one over to be
  converted at once; and the drawing options and verbs no piece declares now.
- none (owner, 2026-12-27: later) What visitors can do in the new rooms, from
  the table in §6.1.
- #2018 superseded by the removal of friend plots (§6.4).
- none (server work the owner has to schedule after the client ships) Refuse
  new deeds, then the one-time refund and delete of the sold ones (§6.4).
- none (after that job) Delete `PlotRefundsService`, `PlotLoansService` and the
  `plotDirty` listener once no deed and no refund is left on the server.
- none (proposed as a fleet ticket by job 10667) The guestbook (§6.2): a
  friends-only `pmd_home_visit` row (visitor, owner, one closed-vocabulary
  Quick Chat phrase), deferred until "the friends list exists and can gate
  it to friends by default". The friends list exists now
  (`HOME_FRIENDS_AVAILABLE = true` in `home.service.ts`).
- none (an owner call per map; the list only shrinks in code) Seven of the
  twenty core home maps miss parts of the Magnetic Quarry acceptance list:
  the porch below the door, and on three of them the prompts or the yard
  (§3.1, `CORE_GAPS` in `home-map-acceptance.spec.ts`). Each fix moves a
  door, which is a visible change.
- none (bookkeeping, no build work found) The Definition of done's
  unticked rows: the CDN west-road map was replaced by the camp and
  friend-area maps (#119, #945), the interior is built in code (`roomMap`,
  §3.3), the offline line and Persian's tier 0–4 keys are in en.json, the
  furniture rows have art (the placeholder builder is gone), and the
  editor's touch path landed with #4474. Nobody re-ticked them, and the §10
  WCAG pass was never recorded as verified.
