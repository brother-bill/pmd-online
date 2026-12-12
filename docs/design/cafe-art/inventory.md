# Inventory: what the café draws today, and what replaces it

<!-- doc-followups-baseline: 1 -->

The sources are current `origin/main`:

- `features/restaurant/config/restaurant/cafe-furniture.ts`
- `features/restaurant/scenes/restaurant-map.ts` and `restaurant.scene.ts`
- `features/restaurant/ui/*`
- `features/town/scenes/district/restaurant-facade.ts`
- the four blueprints

**Why it looks wrong today:**

- **Floor and walls:** a cleared dungeon's palette, autotiled through DTEF (Tiny Woods by default). That is grass and dirt cliffs.
- **Furniture and stations:** a mix of home-catalog sheets and `Cafe_*` sheets from three different pipelines, all authored at 24 px and drawn at 16 px (2/3).
- **Stand-ins:** `block_blank` gray blocks and `tile_shop` still stand in for some pieces.

All new art is native 16 px per cell, in `assets/`, on the one palette.

## Room

| Code element (today) | Today's art | New asset(s) | Notes |
|---|---|---|---|
| `floor` cells, kitchen side (`roomTiles` → DTEF dungeon palette) | dungeon ground autotile | `floor_kitchen` (16²) | Rule used in the mockup: floor rows at or above the last full counter row are kitchen. A layout could carry this as data instead (a `kitchenRows` field or a legend char) |
| `floor` cells, dining side | dungeon ground autotile | `floor_wood_32` (32² repeat; `floor_wood` is one 16² cell of it) | Pick the quadrant by `(x%2, y%2)` so the stagger never tiles visibly |
| `path` (`,`) aisle | translucent band | `rug_mid`, `rug_left` | The left cap goes on the first path cell; the runner continues to the door |
| `wall` ring (DTEF wall autotile) | dungeon cliff/grass | `wall_back` (16x32), `wall_left`, `wall_right`, `wall_bottom`, `wall_corner` | The back wall is 2 cells tall: one row drawn above the grid at y = −1. The camera frames 24x13 |
| `partition` (`=`) | wall autotile | `wall_bottom` / `wall_corner` tops (same dark wood top) | Not in the Diner; same material |
| `door` (`tile_shop`) | Tile_Shop rug | `door_mat` + `door_post` ×2 + a warm light spill | |
| Records board (`recordsBoardWall`, flat color rects in `restaurant.scene.ts`) | two brown rects | `records_plaque` (12x14) | Hangs on the wall cell beside `records` |
| Back-wall decor (none today) | — | `wall_window`, `wall_menu`, `wall_bunting`, brass sconces (drawn) | Decorative only; on the upper wall row |
| Ambient (none today) | — | `plant` | In a dining corner, not on a walk cell (the Diner's (1,10) is a floor corner, not on the path) |

## Kitchen (`CAFE_FURNITURE` / `CAFE_STATION_ART` / `CAFE_STATION_STRIPS` / `CAFE_COUNTER_ART`)

| Cell kind | Today's binding | New asset | Notes |
|---|---|---|---|
| `counter` (P) | `block_blank`, then `Cafe_Counter_{Left,Middle,Right}` | `counter_left/middle/right/single` (16x20) | Same `cafeCounterArt` run logic, plus a `single` variant (today an isolated counter reuses `middle`) |
| `stoveSlot` (Z), `boardSlot` (Y) | counter | `station_stove_slot` (= counter) / counter variant | Becomes `station_stove` / `station_board` once the upgrade is installed |
| `stove` (S) | `Stove_Iron.4` strip, 48² drawn at 32² | `station_stove` (16x28) | Fits its cell: no overhang onto neighbors, the pipe climbs the wall. A follow-up could be a 2-frame ember flicker |
| `board` (B) | `Cafe_Chopping_Board.None` 24→16 | `station_board` = counter + `item_board` | |
| `sink` (K) | `Cafe_Sink.None` 48x24 drawn 32x16 (overhangs) | `station_sink` (16x23) | One cell, built into the run |
| `rack` (R) | `Cafe_Drying_Rack.None` | `station_rack` = counter + `item_rack` | |
| `press` (J) | `Cafe_Juice_Press.None` 24x48 drawn 16x32 | `station_press` = counter + `item_press` (Shuckle shell) | |
| `bin` (X) | `Cafe_Bin.None` | `station_bin` (12x14 barrel) | Stands on the floor, as today |
| `pass` (H) | `Cafe_Serving_Pass.None` 48x24 drawn 32x16 | `station_pass` (counter + red/cream cloth) | One cell |
| `hatch` (W, upgrade) | `block_blank` stand-in | `station_hatch` (pass + striped awning) | |
| `bell` (Q, upgrade) | `block_blank` stand-in | `station_bell` = counter + `item_bell` | |
| `crate` (C) | `Crate_Wood.None` 24→16 | `crate_empty` + the ingredient icon composited (`crate_oran`, `crate_apple`, `crate_sitrus` shown) | The renderer drops the crate's item texture (already loaded by `kitchen-item-art.ts`) into the open top |
| `mop` (O, upgrade) | none (own layer) | **not made** | The generated mop sheet was unusable; see below |
| `radio` (M) | own layer (`radio/`) | `station_radio` = counter + `item_radio` | |

## Vessels and plates (`CAFE_VESSEL_ART`)

| Key | Today | New |
|---|---|---|
| pot (blueprint `vessels`) | `Pot.Flip` clay pot | `vessel_pot` (13x11 copper stock pot) |
| `pan` | `Cafe_Pan.None` | `vessel_pan` |
| `plateClean` / `plateDirty` / `plateStack` | `Cafe_Plate_*` | `plate_clean`, `plate_dirty`, `plate_stack` |

## Timed food and the doneness gauge (`stations/food-art.ts`, `stations/prompts/`)

Owner playtest 2026-11-13: the gauge now has a chip atop the dial that shows the food at its doneness and the stage's word. Until these frames exist, `food-art.ts` paints the food from `DONENESS_LOOKS` (an oval steak, a round hotcake stack) and the chip frame is drawn from the palette. Nothing in that PR is new art. When the frames land, `foodTexture()` returns the atlas frame instead of the painted texture, and both the pan and the chip pick it up.

| Key | Today | New | Notes |
|---|---|---|---|
| steak on the pan / plate / chip, five stages | painted oval (`cafe-food-steak-<band>`) | `food_steak_raw`, `food_steak_rare`, `food_steak_medium`, `food_steak_well`, `food_steak_burnt` (12x12 each) | Seen from above, like the pan it sits in (`vessel_pan`). Rare to well done must differ in SHAPE as well as color: more sear marks and a smaller pink center each step, and burnt is charred and curled. The colors are `DONENESS_LOOKS.steak` snapped to the palette's reds and oaks |
| hotcakes, five stages | painted disc (`cafe-food-hotcakes-<band>`) | `food_hotcakes_batter`, `food_hotcakes_fluffy`, `food_hotcakes_golden`, `food_hotcakes_crispy`, `food_hotcakes_burnt` (12x12) | Batter is a flat pale pour; fluffy, golden and crispy are a stack that browns and firms up; burnt is black-edged |
| gauge chip frame | drawn: 1 px ink, 1 px honey oak, cream fill, ink tail | optional `hud_chip` 9-slice (6x6, 2 px border) plus `hud_chip_tail` (5x3) | Only if the drawn frame reads wrong next to the HUD's own frames. The border swaps to leaf green (ordered band) and Spinda red (about to burn) in code, so the slice's border must be a separate layer or a tintable gray |

All of these go in the café atlas (`CAFE_ATLAS`, `feature/cafe/<version>/`) through `scripts/build-cafe-art.ts`. They use the 29-color palette and binary alpha, with no baked shadow, and come from the PixelLab pipeline.

**The frames are in the v2 atlas (2026-11-15, #4283); v2 is staged, not yet on the CDN.** The ten picks, their job ids and the clean-up are in `pixellab-ids.md` ("Timed food frames"), and `food-frames.png` shows them. `CAFE_ART_VERSION` is `v2`, `CAFE_ATLAS` and `CAFE_UI_PATH` point at `feature/cafe/v2/`, and `cafe-furniture.spec.ts` requires all ten at 12x12. What is left is the operator's upload of `cdn/feature/cafe/v2` (`cdn.plan` with `dir=feature/cafe/v2`, then `cdn.upload`, `docs/asset-cdn.md`): the game must not ship this change before that, or the café has no art at all until it lands. The v1 objects stay on the CDN for cached clients.

How it got here, for the record. The code side went in first (2026-11-15): `CAFE_FOOD_FRAMES` (`cafe-furniture.ts`) names the ten frames above, and `foodTexture()` returns `{ key: CAFE_ATLAS.key, frame }` as soon as the loaded atlas carries the frame. For anything else it falls back to the painted texture: before the atlas loads, or while the atlas is v1, which has none of them. The pan, the plate, a chef's hands, the steak and batter crates and the gauge chip all draw what it returns. `cafe-furniture.spec.ts` then accepted the set either whole, at 12x12, or absent. What the art pass had to do, all done but the upload in step 4:

1. Generate the frames in PixelLab (`create_image_pro`, 12x12 or 16x16 cropped to 12, top-down, the style references and palette in `pixellab-ids.md`), pick one per stage, and record each job id and pick in `pixellab-ids.md`. The 2026-11-06 style-reference uploads were kept for three days, so they had expired by 2026-11-15: upload the same crops again first (`pixellab-ids.md`, "Style references", gives each crop's source and rectangle). Job 6172 (2026-11-15) stopped here because its container had no PixelLab MCP server or key.
2. Save the picks as `assets/food_<dish>_<stage>.png` (snapped to `CAFE_PALETTE`, binary alpha, no shadow) and add the ten names to `ATLAS_PIECES` in `scripts/assets/cafe-art.ts`.
3. Bump `CAFE_ART_VERSION` to `v2`, and move `CAFE_ATLAS`, `CAFE_UI_PATH` and the spec's atlas import to `feature/cafe/v2/`. Run `pnpm run build:cafe-art` (the v1 objects stay on the CDN for cached clients), and tighten the spec's whole-set-or-none test to require every frame.
4. Publish `cdn/feature/cafe/v2` with `cdn.plan feature/cafe` → `cdn.upload` (`docs/asset-cdn.md`), and add the attribution rows.

## Dining

| Cell kind | Today | New | Notes |
|---|---|---|---|
| `table` (T) | `table` (doc-42 sheet) 24² | `table_flower` (19x20); `table` without the vase | The tablecloth cosmetic (§16.4) still draws over the top |
| `seat` (s) | `chair_wood` 16x24 | `stool` (16x14) | Seated customers sit on it and stay readable. `alt_chair_l/r` are kept, not recommended |
| Chef's table (lobby, `LOBBY_ANCHORS.chefTable`) | the scene's table | `chef_table` (32x18, ledger on a runner) | |
| Customer order cue (`customers/customer-cues.ts`) | text/primitive | order bubble (drawn in `room.py`: cream bubble + dish icon) | |

## Facade and logo

| Element | Today | New |
|---|---|---|
| `feature/district/restaurant-facade.png` (120x80, `RESTAURANT_FACADE_TEXTURE`) | facade-v1 | `facade` (snapped, trimmed; candidate 2 of `c0189fda…`) |
| A-frame with the daily special | shapes | `wall_menu` on legs (in `facade-logo.png`) |
| Outdoor tables | `stump_table` + `berry_basket` | `table_flower` + `stool` + `plant` |
| Title card logotype (`restaurant-title.component.ts`, gold DOM text) | Stadium-marquee gold | `emblem_32` + cream wordmark with red rim / ink edge / wood drop (copy the treatment in CSS) |

## HUD (`overlays/restaurant/hud/restaurant-hud.component.ts` and friends)

| HUD element | Today | New |
|---|---|---|
| Panels (`--rh-panel-bg` 80% black, 2px white border) | dark glass | `hud_frame` (9-slice: wood bevel, brass studs, red trim, cream) |
| Order rail `.ticket` | dark panel, text steps | `hud_ticket`: red header and pin, `T#`, dish icon, chain icons (`hud_icon_crate/knife/pot/plate` + `hud_icon_tick`), patience bar, seconds, face (`hud_icon_happy/okay/cross`) |
| Clock / day (`.clock`, `.run`) | text | clock frame + `Day N` ribbon (in `hud-mockup.png`) |
| Score `dl.score` (takings, tips, combo) | text | frame + `hud_icon_coin`, `hud_icon_tip`, `hud_icon_flame` |
| `.banner` "Last orders!" | dark banner | `hud_banner_last_orders` |
| Chef chips `.chip` (self, host tag, held item) | dark chips | `hud_chip` (self = gold fill, host = red tag, held item icon) |
| Sync chip | dark chip | same chip, "Synced" |
| Pause / menu | — | `hud_button_menu` (generated coffee-cup button) |
| Dialogs: title, results, day-card, records, pause, planning, Spinda shop (`app-pmd-dialog-frame`) | shared PMD frame | `hud_dialog_panel` (generated 256x192 wood panel) + the red pill buttons from `hud_kit` (title card shown in `facade-logo.png`) |

## Not covered by this pass (still needs art or a decision)

- **Mop and bucket:** the upgrade only; no launch layout places one. The PixelLab sheet came back misaligned. Next step: one 16x24 rerun, or hand-draw it.
- **Animated pieces:**
  - The stove ember flicker is not made; the old `Stove_Iron.4` strip was 4 frames.
  - Steam from pots: the `fx/` layer is unchanged.
- **Cosmetics** (`cosmetics/chef-looks.ts`, `customer-looks.ts`: hats, aprons, tablecloth patterns) were not redrawn. They are recolors over the new pieces and need their own check.
- **Other layouts:** Open, Split and Terrace use the same parts. Only the Diner is mocked up. Split's `=` partition uses the wall-top material, which is not checked in a mockup.
- **Overlays beyond the HUD:** day-card, results, planning editor and Spinda shop are only covered by the shared dialog panel and buttons; there are no per-screen mockups.
