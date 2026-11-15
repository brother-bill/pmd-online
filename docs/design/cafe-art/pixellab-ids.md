# PixelLab jobs and assets: Spinda's Café concept (2026-11-06)

**Generations used: 332** (balance went from 1,397 to 1,065 subscription generations; $0 of paid credit). Breakdown: 31 `create_image_pro` calls at 10 each, of which one failed and was not charged (`chair16`), plus 2 `create_ui_asset` at 10 each, 1 `create_tiles_pro` at 10, and 2 `create_topdown_tileset` at 1 each.

**How to re-fetch:**

- An image-pro candidate: `GET https://api.pixellab.ai/mcp/images/<job_id>/download?index=<n>` (no auth), or `get_image(job_id, index=n)`. Every finished job is also saved in the Creator gallery under the asset id the job printed.
- A UI asset: `get_ui_asset(id)`.
- A tileset: `GET /mcp/tilesets/<id>/image?inline=true` and `/metadata`.

**Slicing quirk:** for the 24x24, `radio` and `pan` jobs, the per-index crops do not line up with the candidates. Paste the 64 crops back into an 8x8 grid, then split the result by connected components, as `tools/seg.py` does. In the table below, `_seg:n` means index n after that split.

## Used in the set

| Piece | Tool | Job id | Pick | Final asset(s) |
|---|---|---|---|---|
| Table top | create_image_pro 32² | `dd1d6b8e-f353-44d3-9eb7-0c486695a1d4` | 36 (pedestal redrawn) | `table`, `table_flower` |
| Stool | create_image_pro 16² | `9ae90f08-c433-4abe-b427-ee2424976375` | 2 | `stool` |
| Chopping board | create_image_pro 16² | `5d30f4ab-7856-481d-aa9a-cf13ff6e5aa3` | 5 | `item_board`, `station_board` |
| Plate | create_image_pro 16² | `cdb5ed30-d589-40ad-b427-0458e15d5c50` | 0 | `plate_clean` (dirty and stack are derived from it) |
| Pan | create_image_pro 16² | `df0e4092-ae1a-4749-a51f-638751f78177` | _seg:10 | `vessel_pan` |
| Bin | create_image_pro 16² | `d7c1d60c-8366-426f-a6e9-115be8938847` | 36 | `station_bin` |
| Drying rack | create_image_pro 16² | `0fcd9b08-840c-47e7-95d4-3330d9b7b053` | 5 | `item_rack`, `station_rack` |
| Shuckle juice press | create_image_pro 16x24 | `2e3e9950-0fc4-4cd8-8c99-002b848cccf9` | 20 | `item_press`, `station_press` |
| Call bell | create_image_pro 16² | `41489c20-bfdb-43ff-93e0-7688224a7a51` | 0 | `item_bell`, `station_bell` |
| Radio | create_image_pro 16² | `207100cf-3c9f-4f97-a6c3-189a357fc60a` | _seg:66 | `item_radio`, `station_radio` |
| Window | create_image_pro 16² | `9e094af9-05dc-426f-9fb8-a48f340e35a6` | 1 | `wall_window` |
| Wall menu board | create_image_pro 16² | `79aa0e1f-8347-410d-985f-aaf97c87a097` | 3 | `wall_menu` (also the A-frame outside) |
| Spinda emblem | create_image_pro 32² | `510541f5-e919-4399-8728-e30bac751597` | 3 | `emblem_32`, the logo |
| Potted plant | create_image_pro 32² | `b7ff2319-47b4-431c-aaeb-12138df86c2f` | 17 | `plant` |
| Facade | create_image_pro 120x80 | `c0189fda-45dc-4be4-b4af-e83c6741974a` | 2 | `facade` |
| Dialog panel | create_ui_asset 256x192 | `d0da8ad7-9771-464a-b277-b0384cf106fc` | — | `hud_dialog_panel` (title card) |
| HUD kit | create_ui_asset 256² | `85cb7ec4-e3a5-4d8a-979d-36513d586067` | — | `hud_button_menu` and the red menu buttons |
| Wood/rug wang set | create_topdown_tileset | `55b1e8a1-c9b4-447f-8fd7-cd735a50beff` | all-rug tile | rug body inside `rug_mid` and `rug_left` |
| Chair (alternative, not placed) | create_image_pro 32² | `da843b27-912e-4a23-aa67-da024ab7d398` | 7 | `alt_chair_l`, `alt_chair_r` |

**Style references** (uploads, kept for 3 days):

- `upload:539ef6ef-c756-4591-b2de-5935388831e2`: a crop of `feature/district/north-v3.png` at (196,380)-(640,560). The hub's own PMD painting, used for every object.
- `upload:0abd6e58-a8cc-4f32-b104-d14b8aa5ff15`: a crop of the guild at (330,40)-(500,190). Used for the stool and the first facade run.
- `upload:5ca1d0ec-fa54-4036-b0aa-82e43603d898`: the current `restaurant-facade.png`, used as the layout reference for the facade.

**Palette** for every call: the 28 or 29 hexes in `style-guide.md`. Some calls dropped `#384050` so the model would stop painting cool-blue cast shadows.

## Generated and rejected (kept so they are not paid for twice)

| Name | Job id | Why rejected |
|---|---|---|
| tiles1 (create_tiles_pro) | `efa25ac7-37ac-4ef6-a676-0fd15483599e` | Every tile had its own outline, so the floor read as a grid |
| wood→checker wang | `7d646331-91d4-4f4c-b065-9a0697d62f57` | Drew no checkerboard |
| stove 32² | `25e520b5-906d-4e85-a11b-50605a2a3c01` | Good look, but 22 px wide; it cannot sit in a 16 px run |
| stove 16x24 | `96b9d439-7988-4f11-849a-fca47ca95ed1` | Dark mush at that size |
| crate 32² | `50bbffaa-d838-4366-929f-05736cb9af29` | 22 px wide; six crates in a row would overlap |
| crate 16² | `1a67f64f-8f6e-418c-a2dc-fe7dd5fc8075` | Drawn in diamond (isometric) perspective |
| sink 32² / 16x24 | `1bdcff41-b8e8-48f3-bd56-85418ba0707d` / `112f4d57-b680-4008-a0d2-52e26d549c94` | Too wide / a tall cabinet |
| counter 16x24 | `7ef30b0d-dc5a-41ba-a1ea-4e355deebeaf` | A boxed cabinet that does not tile; used only as the color reference for the hand-laid counter |
| pass 16x24 | `12da965a-350c-4e58-95ff-3af12d79e256` | Diagonal perspective |
| rack 16² v1 | `9739b419-9abb-4fd9-98d7-bec7ea02432e` | Read as a snowy box |
| juice press 32² | `73038881-e81f-4651-85b3-c85f84b37262` | Nice, but 24 px wide (the 16 px rerun is the one used) |
| pot 16² | `9d798abb-7cf2-4bc0-aba7-c66b82c0f9a7` | Every candidate read as a dumpling; the pot is hand-drawn instead |
| table 24² | `98a92921-0ce8-4721-9085-aa83bb26c449` | Misaligned candidate sheet; not needed |
| mop 16x24 | `7a745f89-2855-4688-9730-47a065dea08b` | Misaligned sheet; the mop has no art yet |
| chair 16x24 | `8c0aab5f-3092-4983-9def-e11f471b5546` | Job failed (410); not charged |
| facade v1 | `4348e52c-405b-4277-afa2-11dad570b70a` | The guild-tree style reference leaked into the picture as a white tree |

## Timed food frames (2026-11-15, ticket #4283, atlas v2)

The steak and the hotcakes at their five doneness stages, 12x12 each (`food_<dish>_<stage>`, `inventory.md` "Timed food and the doneness gauge"). A preview of the ten as shipped, with a red-green color-blind simulation under each row, is `food-frames.png`.

**Generations used: 140** (balance went from 647 to 507 subscription generations; $0 of paid credit): 14 `create_image_pro` calls at 16x16, 10 generations and 64 candidates each.

**Every call:** 16x16, transparent, `style_copy` outline + detail + shading from the style reference, and a sub-palette of `style-guide.md`'s 29 hexes (ink and oak for all; the reds and creams for the steak; the creams and brass for the hotcakes; no metal, green or water).

**Style reference** (an upload, kept for 3 days, so expired by 2026-11-18): `upload:c92a06b3-6e51-4854-8200-5499234cee79`, the same crop of `feature/district/north-v3.png` at (196,380)-(640,560) as the 2026-11-06 set.

**The canvas cannot be smaller than 16x16, and the model does not obey a size in the prompt.** "About 11 pixels wide" gave 12 px pieces for some subjects and 14 px for others (every rare steak and every hotcake stack). So three picks are 14 px wide and were cut to 12 by dropping whole columns or rows from the middle of a flat run, never by scaling.

| Frame | Job id | Pick | Clean-up beyond the common steps |
|---|---|---|---|
| `food_steak_raw` | `2320a923-ba5d-40de-b100-f89e9a7858ba` | 33 (12x10) | — |
| `food_steak_rare` | `c260cec8-b2a0-43f8-9c27-2cfa8bea7a46` | 16 (14x10) | columns 2 and 11 of its bounding box dropped (12x10) |
| `food_steak_medium` | `0199e0a3-7d8d-4b77-9cb8-379dbff1e7aa` | 10 (10x9) | — |
| `food_steak_well` | `4e7986f1-0247-4f63-926e-d8d5f3a98632` | 33 (10x10) | — |
| `food_steak_burnt` | `32f733fd-f76d-42c7-8873-c16c7da0953e` | 10 (11x10) | — |
| `food_hotcakes_batter` | `0cd175ca-c860-46ad-8f7e-5617b9c587df` | 12 (12x11) | — |
| `food_hotcakes_fluffy` | `88c6574a-7637-490f-bd36-5f06daff230c` | 34 (12x10) | — |
| `food_hotcakes_golden` | `352a1b96-1684-4822-92b1-cec4981d210c` | 16 (14x14) | columns 3 and 10 and rows 5 and 12 dropped (12x12) |
| `food_hotcakes_crispy` | `e2bda4a1-2b43-4e48-af9c-81e241315a15` | 62 (14x12) | columns 3 and 10 dropped (12x12) |
| `food_hotcakes_burnt` | `01027dce-4de1-4ce9-8267-6ae1ab551e83` | 38 (11x10) | — |

**Common clean-up, by script, the same for all ten:** alpha thresholded to 0 or 255; cropped to the bounding box; every pixel snapped to the nearest of the 29 palette colors (the calls were already palette-locked, so this moved nothing); every opaque pixel that touches transparency repainted ink `#282018` (the candidates came back outlined in `#483830` or oak, and the style guide's outer edge is ink); centered on a 12x12 canvas. No pixel was drawn by hand. No candidate had a baked shadow.

**How the stages differ without color:**

- Steak: raw is the widest oval with a fat rim and no marks; rare is a squarer cut with a pale rim and ONE diagonal sear line; medium is smaller, has lost its pale rim and carries scattered sear dots; well done is a compact round with a full grid of grill marks; burnt is a solid dark lump with a jagged outline.
- Hotcakes: batter is a pale flat pour with an uneven edge; fluffy is one thick cake with a speckled top over a pale side; golden is a three-layer stack with seam lines; crispy is the same stack gone dark, with a broken crust on top; burnt is a black crumbled round with notches in its edge.

### Generated and rejected (kept so they are not paid for twice)

| Name | Job id | Why rejected |
|---|---|---|
| steak medium, first run | `07525f41-ace7-42fa-a2d3-2ab74140ba42` | Every candidate 14 px wide; the set spans raw to well done at random, so it was no use as one stage |
| steak rare, first run | `09cf3b7c-14fe-4bb8-8993-c6fe8bc92f2f` | 14 px wide and edged in oak brown; the rerun (`c260cec8…`) is as wide but has a clean dark edge |
| hotcakes crispy, first run | `316ad6da-d266-4aa1-8bc7-5424a17e7373` | 14x14 or 14x13, reads as a nest; the rerun is the one used |
| hotcakes golden, rerun | `d54a5def-9292-4718-86d2-6d6e3a969e70` | Flat 10x10 discs with no outline and no layers; the first run is the one used |
