# 31 — Decoration objects: flowers that breed, rooms that move, and where the art comes from

_Provenance: **written by the owner** (PR #91, 2026-09-14, from the owner's ask of the same day). Fleet jobs have since edited it in place as each part shipped._

_2026-09-14. Extends [doc 22](22-home-building.md) (home building, ~90 %
shipped) with the owner's ask: many more custom objects for bases and yards —
animated flowers with cross-pollination and watering, animated wallpapers and
carpets with effects, and a proper furniture catalogue (paintings, statues,
tables, beds) in the PMD pixel style. This doc records what exists, what the
mechanics should be, how the art gets made, and the tickets._

## 1. What exists today (verified in code)

**The registry is the whole seam.** `furniture-registry.ts` has 97 rows: 40
still props, 18 animated ones (the flower beds A6 added, D4's five Wild
variants and D3's three carpets), 39 placeholders. A new static prop needs art
on the CDN, one `prop()` row, three i18n lines, and a market regen
(`pnpm run generate:market-items`, which writes into the superproject —
see doc 30 §3). Nothing in the editor, store, save schema, contracts or
scenes changes for a still object.

Those counts were written by hand once and were wrong within a day (this line
said "54 rows … ~38 placeholders" through D1, which landed 34 props). **§7 is
the generated one** — `pnpm run audit:placeholders` re-derives it from the
registry and `--write-doc` rewrites the table, so the number in a diff is the
progress rather than someone's memory of it.

**The editor** (home-editor.store / placement.ts / home-editor.component)
already does: footprint fit, five layers (`floor` → `rug` → `object` →
`wall` → `surface`), rotations, wall items on the top row, surface slots on
hosts, tier slot caps, the door-path BFS, single-level undo, keyboard + pad +
touch. Tiers 0–4 with slot caps in `balance.config.ts:916-975`.

**Swatches** (`swatch-registry.ts`): a wallpaper or floor is `{tileset,
variant}` into a dungeon atlas's wall/floor section, one pair per distinct
atlas, unlocked by clearing that dungeon — 198 swatches today, drawn as one
static "solid middle" tile per cell (`interior-set.ts:125-137`). There is no
carpet swatch: rugs are the `'rug'` furniture layer.

**Rendering gaps that block the ask** (from the audit):
- `interior-set.ts:218-234` stretches every sprite to exactly its footprint
  and anchors at the centre. Tall art (a statue on a 1×1 base, a painting
  above the wall line, a bed) is squashed. Needs feet-anchoring + an `art`
  size distinct from the footprint.
- Nothing about a floor or wall animates; `skinFrame()` draws one frame.
- `interact` verbs (`sit`/`sleep`/`read`/`chest`) are declared on rows and
  have no handler anywhere.
- No growth / watering / pollination concept exists; no per-instance state
  on a placement. `PlacedItem` has `furnitureId, x, y, rot, layer` only, and
  two gates would silently drop anything new: `HomePlacementSchema` (strict
  zod in pmd-contracts) and `sanitizePlaced` (re-derives every field).
- The yard's placed furniture is not drawn on the outdoor map; only interiors
  render `placed[]`.

**Art already on disk, zero drawing needed** (`~/pokemon-assets`):
- 25 unused still props in `objects/` (flowerpots, hedge, stump chair/table,
  logs, trunks, town tree, berry baskets, blocks, open chest, storage,
  mission board, crossroads sign, plain tent, house, fairy ring, six tiles).
- 3 statues that only existed packed: `Statue_Guild / Dungeon / Friend`
  (32², unwrapped into `custom/Object/` 2026-09-14 → 92 objects).
- 2 painted interiors (`RawAsset/Tile/24x24/InsideHut.png`,
  `PostOffice.png`) and 3 painted towns/gardens (`TownBase`, `CanyonCamp`,
  `GardenEnd`) holding framed pictures, sconces, garlands, a round window,
  bookshelf, notice board, counter, hay bales, benches, hedges, a bridge, a
  patterned rug — liftable by tile box with `scripts/sheet/crop-decor.py`.
- 1,025 unique seamless 24² fill tiles across the 185 dungeon tilesets (blob
  index 7 of each wall/secondary/floor section) — the swatch catalogue, incl.
  animated sets (BeachCave etc.) that give animated wallpaper for free.
- ~130 particle sheets for ambience and VFX: `Water_Spout_Drop` (3f 16²) +
  `Water_Spout_Splash` (4f 32²) + `Aqua_Ring` (21f 64²) is a complete
  watering sequence; `Ingrain` for "it grew"; `Petal_Dance_Flower_*`,
  `Wind_Leaves*`, `Cotton_Spore` (pollen), `Smoke_*` (chimney), `Light_Ball_*`
  (fireflies), `Music_Notes`, `Charm_Heart`, `Event_Gather_Sparkle`.
- `DumpAsset/Content/UI/MenuBorder.png`: 15 nine-patch frames = picture
  frames; `Shadows.png`: the drop shadows every placed prop should sit on.
- 18 `.rsground` maps as layout reference for how PMDO dressed a base
  (`canyon_camp`: Pot ×10, Fence ×10, Logs ×10, Tree ×9, 84 flowers).

**Palette rule.** Object art is the PMDO family (600 colours, grey-purple
outlines `#635A63`, cream highlight `#FFFFC7`, a 4-step green ramp and a warm
wood ramp). Item art is DS icon art with black outlines — do not quantise
decor to it or props look like inventory icons on the floor.
`scripts/sheet/palette.json` is built from Object + Item; use `--palette`
with an Object-only build for furniture (ticket D5 makes that the default).

## 2. Mechanics

### 2.1 Flowers: species × genes × care (Animal Crossing model, PMD skin)

- **Species** = the ten animated beds already shipped (`Flowers_Town_1..5`,
  `Flowers_Tropical_1..5`) become five species with a colour dimension:
  Town 1/2 → *Daisy*, Town 3 → *Tulip*, Town 4/5 → *Pansy*, Tropical 1/3 →
  *Hibiscus*, Tropical 2/4/5 → *Lily*. Each species has 3–4 colours; the
  dump gives 1–2, recolours give the rest (hue-shift is safe on this palette).
- **Genes**: three loci per flower, two alleles each (`R` red, `Y` yellow,
  `W` white-suppressor), Mendelian — child takes one allele per locus from
  each parent, seeded (`gameplayRng` is wrong here: use a per-plot seed +
  day key so a reload cannot reroll). Colour is a lookup on the genotype per
  species (a 27-row table in `balance.config`-adjacent data, not in code
  paths). Hybrids (blue rose, black lily) only from specific genotypes.
- **Stages**: `seed → sprout → bud → bloom` with a day timer keyed on
  `localDayKey` (per-player pacing, doc 24's rule), one stage per watered
  day, none if unwatered; a bloom that goes 3 days unwatered *wilts* (frame 0,
  desaturated tint) and one more day dies to a `Weeds` prop. Rain weather on
  the plot counts as watering (the weather system from A3 already knows the
  day's weather).
- **Watering**: a *Watering Can* item (Kecleon Wares, one-time buy, in the
  bag) and a walk-up verb: face a flower, `HOME_INTERACT` → "Water" (the
  first real handler for `interact`). Plays `Water_Spout_Drop` ×3 then
  `Water_Spout_Splash`; a watered flower carries `Aqua_Ring` frame 0 as a
  glint until the day rolls. Cap per day is the number of flowers (no
  farming exploit exists because there is no sale value in blooms — see
  rewards).
- **Legibility (2026-09-20, owner playtest)**: the mechanic above was
  shipped and *invisible* — "not sure if I'm seeing watering mechanics for
  plants in the yard". Three things were wrong, none of them the rules:
  - `PlotScene` never preloaded the **particle manifest** (only the hub and
    the dungeon did), so `resolveParticleKey` answered `null` whenever the
    hub's async `onDistrictCreate` had not reached its `initFromCache` before
    you left — and the drops, the splash, the glint and the room's ambience
    all rendered nothing, silently. The plot now queues the manifest itself.
  - **Camp-seeded beds were not flowers.** `seedYardPlacements` mints a
    `PlacedItem` with no `state`, and `asFlower` refuses one, so the two beds
    a camp hands you never grew, never bred, never glinted, and answered the
    water key with "nothing here is thirsty" — on a fresh save that is every
    flower you own. They are now stamped with `initialFlowerState`, the same
    stamp a bought bed gets.
  - The glint is bloom-only by design (below), which left a watered seed,
    sprout, bud or wilt with **no cue at all**. Every watered plant now
    carries a small damp disc (`FlowerLook.damp`, named `garden-damp` on the
    display list); a watered bloom keeps the full `Aqua_Ring` glint on top,
    because that one also means "breeds tonight". Two marks, two facts,
    neither carried by colour alone.
  - The walk-up prompt reads the same state in WORDS: `Water` /
    `Watered` / `Water (wilting)` — the only part of the garden a screen
    reader's route reaches.
  - A morning where nothing drank now says so (`story.home.garden.roll.quiet`)
    instead of rolling in silence, which read as the roll never running.
  - F3 → **Garden** grants beds + a watering can, plants a starter garden in
    the yard, and turns the day over (`__pmdTestApi.plantStarterGarden`).
    Before it, a fresh save could not reach a flower at all without the deed
    ladder, the Wares counter and the editor.
- **Cross-pollination**: at the day roll, every bloom that was watered picks
  one watered bloom in its 8-neighbourhood; if an empty, unblocked floor
  cell is adjacent to the pair, with `BALANCE.flowerBreedChance` a new
  `seed` of the child genotype appears there. Same species only; a
  Daisy × Tulip pair does nothing. Hybrids are the collection goal.
- **Rewards / why bother**: a *Garden Ledger* page in the Team Log (one
  entry per species-colour first bloomed, like the fish record); first bloom
  of each hybrid pays dojo/yard tickets; a full species set unlocks the
  species' *Wild* variant as a Wares item. Nothing sells — bag pressure and
  the market stay untouched.
- **MP**: owner-authoritative. Visitors see stages (the stage rides the
  snapshot), cannot water (MP-1: visitors never write). A "guests watered
  your garden" mechanic needs a server intent and is v2.
- **State**: `PlacedItem` gains `state?: { genes, stage, wateredDay, birthDay }`
  and `HomePlacementSchema` + `sanitizePlaced` carry it (clamped, never
  trusted from a peer). RxDB needs no version bump (`rooms[]` is free-form);
  pmd-contracts changes → api-time must redeploy with the frontend.

### 2.2 Wallpapers and carpets that move, and what they do

- **Animated swatches**: `SwatchDef` gains a second shape `{sheet:
  '<objects key>', fps}` beside `{tileset, variant}`. `skinFrame()` learns to
  draw a `sheet:objects:` atlas per cell with the A6 phase rule (phase from
  cell, never random) so visitors see the same room. First sources: the
  animated dungeon tilesets (BeachCave water, Luminous Spring glow) via a
  small generator that exports their fill-tile strips as `objects/Wall_*.None`
  / `Floor_*.None` sheets; then generated ones (see §3).
- **Carpets** are `'rug'`-layer `animatedProp()` rows, footprint 2×2 / 3×2 /
  round 3×3; walkable. No new machinery.
- **Same art, different name, different effect**: a wallpaper and a carpet may
  share a sheet; the row is what differs. Effects are *room-scoped and
  cosmetic-plus*, never combat stats:
  - `ambience`: a particle overlay for the room (petals, fireflies, sparkles,
    snow, music notes) from the sheets in §1 — one per room, the floor's wins
    over the wall's.
  - `bgm`: a track from `sound/manifest.json` moods (the F3 mood tags exist
    already) played while inside.
  - `residentMood`: +1 to the residents' idle-animation set (they sit / sleep
    / read on matching furniture once D2 lands).
  - `light`: a tint for the room's ambient colour (dawn / candle / moonlit).
  Effects are declared on the row (`effects: {ambience?, bgm?, mood?, light?}`)
  and resolved by `interior-set.ts` from the room's current wall + floor +
  rugs. A visitor sees the same result from the snapshot.

### 2.3 Furniture that reads like furniture

- **Feet-anchoring**: rows gain `art: {w, h}` in px independent of
  `footprint` (cells). Sprites draw at native size, origin bottom-centre on
  the footprint's bottom row, depth by the footprint's *bottom* cell so a tall
  bookshelf sorts with the residents walking past it. Wall items draw with
  their bottom on the wall line.
- **Categories** in the Wares counter tabs: Seating, Tables, Beds, Storage,
  Wall art, Statues, Lighting, Plants, Rugs, Wallpaper, Floor, Outdoor.
- **Interact verbs** get handlers: `sit` (resident/leader sits, camera
  holds), `sleep` (bed: passes the day → the flower timer ticks, and this is
  the *only* way to advance a day without leaving), `read` (bookshelf/diary:
  opens the Team Log), `chest` (opens storage), `water` (2.1). One verb
  dispatcher in `plot.scene.ts` keyed on the row's `interact`.
- **Yard rendering**: the yard room draws its `placed[]` on the outdoor map
  (today only interiors do), with the hub's ambient-prop depth rules.

## 3. Where the art comes from

Three sources, in cost order. All land in `~/pokemon-assets/custom/Object/`
as `<Family>_<Variant>.<None|Flip>.png`, then `pipeline/bin/ingest.sh
objects` (merges them with the dump's 89), `serve-staging.sh` +
`?assets=http://localhost:8788&debug` → F3 Asset gallery to judge at game
scale, then `upload.sh --live objects`. Documented in
`~/pokemon-assets/custom/PROMPTS.md`.

1. **Lift from the dump** (hours): `crop-decor.py <Map> --contact` writes a
   gridded contact sheet; `--box x,y,w,h --name X --bg auto` lifts a motif.
   First batch done 2026-09-14: `Painting_Hut`, `Garland_White`,
   `Window_Round`, plus the three statues. Next: PostOffice bookshelf,
   notice board, counter, hay bales, banner; TownBase bench, hedge, fence
   variants, plaza medallion; GardenEnd rug; CanyonCamp bridge.
2. **Recolour** (minutes each): hue-shift a dump prop for a colour set —
   flowers by genotype, cushions, banners. `pixelize.py --palette` keeps it
   in the family.
3. **Generate** (Retro Diffusion / PixelLab / Midjourney): for what the dump
   lacks — beds, wardrobes, real tables, shelving, lamps, square-room wall
   trims. Retro Diffusion (RD Plus for props, RD Tile for seamless
   carpet/wallpaper, RD Animation for the 4-frame sway) and PixelLab (Aseprite
   plugin) output real pixels; Midjourney outputs pixel-*styled* images, so
   every result goes through `pixelize.py` (downscale by area averaging,
   PMDO palette, hard alpha, 1px outline) before it is an object. Costs and
   prompt templates are in `custom/PROMPTS.md`. Expect 3–5 rerolls per
   usable Midjourney object; Retro Diffusion is closer to 1–2.

**Spec for any new sheet**: 24 px grid footprints (1×1 to 4×3), art may
overhang upward (tall) but never sideways; ≤32 colours from the Object
palette; 1 px grey-purple outline; light from top-left; a soft grey ground
shadow baked in (or none, the renderer adds `Shadows.png`); animated =
horizontal strip of square frames, 4–10 frames, `Flip` if mirrorable.

## 4. Tickets

- **D1** — Unlock what is already drawn: the 25 unused dump props + 3 statues
  + the first crops as real Wares rows (replace placeholders where a name
  matches), categories in the Wares tabs, market regen, i18n ×3.
- **D2** — Furniture reads like furniture: `art` size + feet-anchoring +
  depth by bottom cell, yard rendering on the outdoor map, and the five
  `interact` handlers (sit / sleep / read / chest / water-stub).
- **D3** — Rooms that move: animated swatches (`sheet` shape), animated rugs,
  the room-effects model (ambience / bgm / mood / light), and the tileset
  fill-strip exporter in the pipeline (operator runs it).
- **D4** — Flowers that breed: genes, stages, watering can + verb, rain
  counts, cross-pollination at the day roll, wilting, the Garden Ledger,
  placement state through contracts + sanitiser. After D2 (verb dispatcher)
  and D3 (state seam shared).
- **D5** — Pipeline: Object-only palette default for `pixelize.py`, the
  tileset fill-strip exporter, `crop-decor.py` batch file support, and
  `emit:objects-manifest` picking up `custom/`. Operator-side (`~/pokemon-assets`).
- **D6** — Art batches (operator, with the tools above): B1 lift the rest of
  InsideHut / PostOffice / TownBase / GardenEnd; B2 generate beds, tables,
  shelves, lamps, wardrobes (one family per session, 4 variants each); B3
  carpets and wallpapers (RD Tile), 12 each; B4 flower colour sets per
  species (recolour), 3–4 each.
  **The content of D6 is [doc 42](42-art-backlog.md)**: a ready-to-paste
  prompt for each of §7's 44 stand-ins, batched by theme, with the draw-box
  size per row and the exact upload → registry → audit order to land a batch.

Parked: guests watering (needs a server intent), the 47-rule autotiler for
square rooms (doc 22 deferred item), selling blooms (deliberately none).

## 7. Art ledger

<!-- GENERATED by `pnpm run audit:placeholders --write-doc` — do not edit by hand. -->

_44 rows render a stand-in: 39 furniture placeholders, 5 absent sheets._

A **furniture** row has no `baseTexture` and draws as a labelled,
tinted footprint primitive (doc 22 §8). A **sheet** row names an
`objects/` manifest key the CDN does not carry yet, so the app falls
back silently — the one that needs a ledger most. Source is the
recommendation from §3, by rule: the shelf’s default, overridden for
the pieces §3 names in the dump.

### Seating (4)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `bed` | Bed | no baseTexture — labelled primitive | generate |
| `bench` | Bench | no baseTexture — labelled primitive | lift |
| `chair_soft` | Soft Chair | no baseTexture — labelled primitive | generate |
| `chair_wood` | Wooden Chair | no baseTexture — labelled primitive | generate |

### Tables (9)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `candle` | Candle | no baseTexture — labelled primitive | generate |
| `card_table` | Card Table | no baseTexture — labelled primitive | generate |
| `chess_table` | Chess Table | no baseTexture — labelled primitive | generate |
| `driftwood_table` | Driftwood Table | no baseTexture — labelled primitive | generate |
| `lamp` | Lamp | no baseTexture — labelled primitive | generate |
| `stove` | Stove | no baseTexture — labelled primitive | generate |
| `table` | Table | no baseTexture — labelled primitive | generate |
| `teaset` | Tea Set | no baseTexture — labelled primitive | generate |
| `vase` | Vase | no baseTexture — labelled primitive | generate |

### Storage (4)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `barrel` | Barrel | no baseTexture — labelled primitive | generate |
| `bookshelf` | Bookshelf | no baseTexture — labelled primitive | lift |
| `crate` | Crate | no baseTexture — labelled primitive | generate |
| `trophy_shelf` | Trophy Shelf | no baseTexture — labelled primitive | generate |

### Wall art (7)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `banner` | Banner | no baseTexture — labelled primitive | lift |
| `bidoof_plaque` | Bidoof Plaque | no baseTexture — labelled primitive | lift |
| `clock` | Wall Clock | no baseTexture — labelled primitive | lift |
| `fish_mount` | Fish Mount | no baseTexture — labelled primitive | lift |
| `painting_large` | Large Painting | no baseTexture — labelled primitive | lift |
| `painting_small` | Small Painting | no baseTexture — labelled primitive | lift |
| `window` | Window | no baseTexture — labelled primitive | lift |

### Statues (5)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `aquarium` | Aquarium | no baseTexture — labelled primitive | lift |
| `bell` | Bell | no baseTexture — labelled primitive | lift |
| `lantern_paper` | Paper Lantern | no baseTexture — labelled primitive | lift |
| `lantern_stone` | Stone Lantern | no baseTexture — labelled primitive | lift |
| `punching_bag` | Punching Bag | no baseTexture — labelled primitive | lift |

### Plants (4)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `flowerbed` | Flower Bed | no baseTexture — labelled primitive | recolour |
| `plant_leafy` | Leafy Plant | no baseTexture — labelled primitive | recolour |
| `plant_tall` | Tall Plant | no baseTexture — labelled primitive | recolour |
| `weeds` | Weeds | no baseTexture — labelled primitive | recolour |

### Outdoor (2)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `mailbox` | Mailbox | no baseTexture — labelled primitive | lift |
| `well` | Well | no baseTexture — labelled primitive | lift |

### Rugs (3)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `cushion` | Cushion | no baseTexture — labelled primitive | recolour |
| `rug_long` | Long Rug | no baseTexture — labelled primitive | lift |
| `rug_round` | Round Rug | no baseTexture — labelled primitive | lift |

### Wallpaper (2)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `swatch_wall_crystalglow` | Crystal Cave Glow | objects/Wall_CrystalCave1.None not in the manifest — draws its static atlas twin | lift |
| `swatch_wall_steam` | Steam Cave Vents | objects/Wall_SteamCave.None not in the manifest — draws its static atlas twin | lift |

### Floor (4)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `floor_tiles` | Floor Tiles | no baseTexture — labelled primitive | lift |
| `swatch_floor_lavaflow` | Magma Cavern Lavaflow | objects/Floor_MagmaCavern2.None not in the manifest — draws its static atlas twin | lift |
| `swatch_floor_shallows` | Waterfall Pond Shallows | objects/Floor_WaterfallPond.None not in the manifest — draws its static atlas twin | lift |
| `swatch_floor_tide` | Miracle Sea Tide | objects/Floor_MiracleSea.None not in the manifest — draws its static atlas twin | lift |
