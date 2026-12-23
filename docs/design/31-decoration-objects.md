# 31 — Decoration objects: flowers that breed, rooms that move, and where the art comes from

<!-- doc-followups-baseline: 1 -->

_Provenance: **written by the owner** (PR #91, 2026-09-14, from the owner's ask of the same day). Automated jobs have since edited it in place as each part shipped._

_2026-09-14. Extends [doc 22](22-home-building.md) (home building, ~90 %
shipped) with the owner's ask: many more custom objects for bases and yards —
animated flowers with cross-pollination and watering, animated wallpapers and
carpets with effects, and a proper furniture catalog (paintings, statues,
tables, beds) in the PMD pixel style. This doc records what exists, what the
mechanics should be, how the art gets made, and the tickets._

## 1. What exists today (verified in code)

**The registry is the whole seam.** `furniture-registry.ts` had 97 rows when
this was written: 40 still props, 18 animated ones (the flower beds A6 added,
D4's five Wild variants and D3's three carpets), 39 placeholders. None of
those is a placeholder now: the last, `floor_tiles`, got `Floor_Tiles.None`
on 2026-11-18, and the `placeholder()` builder went with it. A new static prop needs art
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
  and anchors at the center. Tall art (a statue on a 1×1 base, a painting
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
  index 7 of each wall/secondary/floor section) — the swatch catalog, incl.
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

**Palette rule.** Object art is the PMDO family (600 colors, gray-purple
outlines `#635A63`, cream highlight `#FFFFC7`, a 4-step green ramp and a warm
wood ramp). Item art is DS icon art with black outlines — do not quantize
decor to it or props look like inventory icons on the floor.
`scripts/sheet/palette.json` is built from Object + Item; use `--palette`
with an Object-only build for furniture (ticket D5 makes that the default).

## 2. Mechanics

### 2.1 Flowers: species × genes × care (Animal Crossing model, PMD skin)

- **Species** = the ten animated beds already shipped (`Flowers_Town_1..5`,
  `Flowers_Tropical_1..5`) become five species with a color dimension:
  Town 1/2 → *Daisy*, Town 3 → *Tulip*, Town 4/5 → *Pansy*, Tropical 1/3 →
  *Hibiscus*, Tropical 2/4/5 → *Lily*. Each species has 3–4 colors; the
  dump gives 1–2, recolors give the rest (hue-shift is safe on this palette).
- **Genes**: three loci per flower, two alleles each (`R` red, `Y` yellow,
  `W` white-suppressor), Mendelian — child takes one allele per locus from
  each parent, seeded (`gameplayRng` is wrong here: use a per-plot seed +
  day key so a reload cannot reroll). Color is a lookup on the genotype per
  species (a 27-row table in `balance.config`-adjacent data, not in code
  paths). Hybrids (blue rose, black lily) only from specific genotypes.
- **Stages**: `seed → sprout → bud → bloom`; a bloom that goes 3 days
  unwatered *wilts* (frame 0, desaturated tint) and one more day dies to a
  `Weeds` prop. Rain weather on the plot counts as watering (the weather
  system from A3 already knows the day's weather).
- **Growth runs on the server clock (#4607, owner playtest 2026-11-22: "I
  just bought pink lavender seeds, and when I planted them, they became a
  flower immediately … should start out as a little dirt mound … grow to a
  flower after 1 day … real life server time (24 hours)").** This replaces
  the first rule here, one stage per watered game day.
  - A bed the PLAYER plants starts as a `seed` (the mound), unwatered, with
    `plantedAt` = `ServerClock.now()`: a bought bed placed from the editor or
    storage (`sownBedState`), a seed bag, a crop bed, a harvested crop
    replanted. A bred seed is planted at `gameDayStart` of its birth day. The
    camp's own beds and the starter garden still arrive grown
    (`initialFlowerState`).
  - Growth is `(now − plantedAt + boostMs) / growMs` (`garden-growth.ts`),
    `growMs` the row's `growHours` (`FlowerSpeciesRow`, `CropDef`) or
    `BALANCE.gardenGrowth.growHours`, 24. A seed is below a third, a sprout
    below two thirds, a bud below 1, a bloom (a ripe crop) at 1
    (`BALANCE.gardenGrowth.stageAt`), so a 24-hour flower is a sprout at 8
    hours, a bud at 16 and in bloom at 24. Every species takes 24 hours; the
    Reviver bed takes 48 (a combat item, which took three watered days under
    the old rule).
  - Watering is no longer needed to grow. Once a game day, the can, rain or
    a Grass-type resident takes `wateredBoostHours` (6) off a growing bed,
    Compost takes `compostBoostHours` (8), and no boost ever carries growth
    past 1 on its own. So a bed watered on its first day blooms at 18
    hours. Picking a bloom sends it back to the bud threshold: it opens again
    after the last third.
  - Only a trusted clock moves growth (#1453). A growing bed with no
    `plantedAt` (planted offline, or growing in a save from before #4607)
    gets one at its first trusted settle, set so it keeps its stage; blooms
    already in saves stay blooms. `GardenService` settles after every roll
    and verb, and on a timer for the next threshold (`start()`).
  - The day roll settles growth at each boundary's instant before it
    pollinates, so an offline catch-up is still the garden daily visits
    grow. A bloom is a parent from the day after it opens, and its dry days
    count from no earlier than the day it opened. Wilting, weeds and
    breeding still turn over at 2 AM ET.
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
    neither carried by color alone.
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
  one watered bloom in its 8-neighborhood; if an empty, unblocked floor
  cell is adjacent to the pair, with `BALANCE.flowerBreedChance` a new
  `seed` of the child genotype appears there. Same species only; a
  Daisy × Tulip pair does nothing. Hybrids are the collection goal.
- **Rewards / why bother**: a *Garden Ledger* page in the Team Log (one
  entry per species-color first bloomed, like the fish record); first bloom
  of each hybrid pays dojo/yard tickets; a full species set unlocks the
  species' *Wild* variant as a Wares item. Nothing sells — bag pressure and
  the market stay untouched.
- **MP**: owner-authoritative. Visitors see stages (the stage rides the
  snapshot), cannot water (MP-1: visitors never write). A "guests watered
  your garden" mechanic is v2 (§2.4): the owner's client applies a
  visitor's water, so MP-1 still holds and no server intent is needed.
- **State**: `PlacedItem` gains `state?: { genes, stage, wateredDay, birthDay }`
  (and, since #4607, `plantedAt` and `boostMs`, numbers, the boost bounded
  and a `plantedAt` from a peer no more than a few minutes ahead of now)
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
  - `light`: a tint for the room's ambient color (dawn / candle / moonlit).
  Effects are declared on the row (`effects: {ambience?, bgm?, mood?, light?}`)
  and resolved by `interior-set.ts` from the room's current wall + floor +
  rugs. A visitor sees the same result from the snapshot.

> **Amended by the owner, 2026-10-07 (doc 58 §4.2, §6).** The home may now give gameplay benefits, and two exist:
> - the Reviver Seed bed: a dungeon consumable grown on the game day, one harvest a day per plot;
> - Well rested: a bigger belly on the next expedition after a night in your own bed.
>
> Both are bounded daily, never apply in spars, the dojo or the Pit, and keep their numbers in `balance.config.ts`. Room effects themselves are still cosmetic-plus: nothing in `room-effects.config.ts` is read by the turn system, the market, the dojo or a reward.

### 2.3 Furniture that reads like furniture

- **Feet-anchoring**: rows gain `art: {w, h}` in px independent of
  `footprint` (cells). Sprites draw at native size, origin bottom-center on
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

### 2.4 Flowers v2 (owner, 2026-11-18)

"Much more robust flower growing", in the Animal Crossing spirit. Rules in
`shared/lib/garden/garden-tend.ts` and `garden-tools.ts`, all seeded on the
plot (never `gameplayRng`), every number in `BALANCE.gardenV2`. Decisions and
the wiring still to do: `records/handoffs/2026-11-18-flower-growing-v2.md`.

- **A species is one row** (`flower-species.config.ts`): colors, its 27-row
  table, hybrid, beds and seed stock, seed and Wild rows, how its first seed
  is found, stage strips and model slots. `FlowerSpecies` is the table's
  keys; `flower-species.config.spec.ts` fails a row missing any part.
- **Shovel**: digs a flower up whole (genes, stage, water, birth day), or a
  seed into a seed bag. **Without one you can only Pick**: the bloom becomes
  a `bloom_<colour>` item and the plant drops back to a bud that opens again
  after a watered day.
- **Watering cans** have tiers: reach (a 3×3 patch) and a breed bonus. The
  best can also starts the **radiant** chain: a `222` bloom watered with it
  that breeds or clones gives a radiant seed (genes `'222+'`), a trait drawn
  with a sparkle (2D) and a gold ring (3D), with its own Ledger entry.
- **The gold rose** (owner, 2026-12-22) comes only from two black roses. Black
  is `202`, which breeds true. When two black roses breed, the seed is gold
  with `specialCrossChance` and is stored as `'202*'` (`crossFlowers`).
- **Friends' water** raises tonight's chance (the owner applies it).
- **Weeds** sprout beside a flower left dry; pulling them pays Plant Fiber.
  Now and then the patch that comes up is a **clover patch**, drawn with a
  four-leaf clover in it, and pulling that one pays a Lucky Clover too.
- **Compost** speeds a seed, sprout or bud one stage, once a day.
- **Residents help**: Grass types water, Bug types pollinate, Combee leaves
  Honey beside a full bed.
- **Seasons** shift the breed chance and the weeds, on top of the rain.
- **Seed bags** keep a bred line off the yard, and travel as a gift token.
- A capped bonus stack (0.6) keeps breeding a project, never a certainty.
- Art: twelve new breeds, the 2D stage strips (base plus white petals, five
  frames) and 19 models in place of 85 (shared seed and sprout, one bloom a
  species, bud and wilted posed in code):
  `docs/art/orders/2026-11-18-flower-art-order.md`. All of it landed on
  2026-11-18 and is wired as data: 17 species rows (pink and green are new
  colors), each new breed's two stock beds and Wild row on its base strip,
  the 19 models shipped, the bloom, Compost, Lucky Clover and Honey items,
  the Copper and Gold cans (garden shelf and Crafting Table) and the Compost
  recipe. Only the rose and the lavender are sold; the other first seeds
  wait on their systems. Drawing the strips and posing the models is the
  next ticket (`records/handoffs/2026-11-18-flowers-v2-data.md`).
- **Flower crafts** (2026-11-18, `records/handoffs/2026-11-18-flower-crafts.md`):
  picked blooms make a Bouquet and a Wreath (two looks each) and the Bloom
  Crown; a Lucky Clover makes a **Lucky Charm**, which nudges every breed
  roll up a little while it is in the bag, under the same cap.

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
2. **Recolor** (minutes each): hue-shift a dump prop for a color set —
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
overhang upward (tall) but never sideways; ≤32 colors from the Object
palette; 1 px gray-purple outline; light from top-left; a soft gray ground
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
  placement state through contracts + sanitizer. After D2 (verb dispatcher)
  and D3 (state seam shared).
- **D5** — Pipeline: Object-only palette default for `pixelize.py`, the
  tileset fill-strip exporter, `crop-decor.py` batch file support, and
  `emit:objects-manifest` picking up `custom/`. Operator-side (`~/pokemon-assets`).
- **D6** — Art batches (operator, with the tools above): B1 lift the rest of
  InsideHut / PostOffice / TownBase / GardenEnd; B2 generate beds, tables,
  shelves, lamps, wardrobes (one family per session, 4 variants each); B3
  carpets and wallpapers (RD Tile), 12 each; B4 flower color sets per
  species (recolor), 3–4 each.
  **The content of D6 is [doc 42](42-art-backlog.md)**: a ready-to-paste
  prompt for each of §7's 44 stand-ins, batched by theme, with the draw-box
  size per row and the exact upload → registry → audit order to land a batch.

Parked: the 47-rule autotiler for
square rooms (doc 22 deferred item), selling blooms (deliberately none).

## 7. Art ledger

<!-- GENERATED by `pnpm run audit:placeholders --write-doc` — do not edit by hand. -->

_9 rows render a stand-in: 0 furniture placeholders, 9 absent sheets._

A **furniture** row has no `baseTexture` and draws as a labeled,
tinted footprint primitive (doc 22 §8). A **sheet** row names an
`objects/` manifest key the CDN does not carry yet, so the app falls
back silently — the one that needs a ledger most. Source is the
recommendation from §3, by rule: the shelf’s default, overridden for
the pieces §3 names in the dump.

### Wallpaper (4)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `home_wall_dome` | Dome default wall | objects/Wall_Home_Dome.None not in the manifest — draws its style still atlas tile | lift |
| `home_wall_hut` | Hut default wall | objects/Wall_Home_Hut.None not in the manifest — draws its style still atlas tile | lift |
| `swatch_wall_crystalglow` | Crystal Cave Glow | objects/Wall_CrystalCave1.None not in the manifest — draws its static atlas twin | lift |
| `swatch_wall_steam` | Steam Cave Vents | objects/Wall_SteamCave.None not in the manifest — draws its static atlas twin | lift |

### Floor (5)

| Row | Piece | Stand-in | Source |
| --- | --- | --- | --- |
| `home_floor_dome` | Dome default floor | objects/Floor_Home_Dome.None not in the manifest — draws its style still atlas tile | lift |
| `home_floor_hut` | Hut default floor | objects/Floor_Home_Hut.None not in the manifest — draws its style still atlas tile | lift |
| `swatch_floor_lavaflow` | Magma Cavern Lavaflow | objects/Floor_MagmaCavern2.None not in the manifest — draws its static atlas twin | lift |
| `swatch_floor_shallows` | Waterfall Pond Shallows | objects/Floor_WaterfallPond.None not in the manifest — draws its static atlas twin | lift |
| `swatch_floor_tide` | Miracle Sea Tide | objects/Floor_MiracleSea.None not in the manifest — draws its static atlas twin | lift |

## 8. Open items

- #1519 done: the Flowers v2 strips drawn and the 19 models posed, the "next ticket" §2.4 names.
- none (proposed as a fleet ticket by job 10667) The first-seed sources of §2.4 other than the shop: `FlowerFirstSeed` kinds `dungeon`, `fishing`, `resident` and `story` in `flower-species.config.ts`. Since 2026-12-22 the nine breeds nothing handed out rotate through the garden shelf (`rotation`, `flowerSeedShelf`), three a day, so the other kinds are extras and no longer the only way in.
- none (owned by doc 42, the art backlog) The nine stand-ins §7 still lists (four wallpapers, five floors, all "lift").
- none (operator-side, in `~/pokemon-assets`, outside this repository) D5's pipeline changes (§4).
- none (parked by the owner; doc 22 §3.3 owns the autotiler) The 47-rule autotiler for square rooms (§4, "Parked").
