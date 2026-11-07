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
| counter 16x24 | `7ef30b0d-dc5a-41ba-a1ea-4e355deebeaf` | A boxed cabinet that does not tile; used only as the colour reference for the hand-laid counter |
| pass 16x24 | `12da965a-350c-4e58-95ff-3af12d79e256` | Diagonal perspective |
| rack 16² v1 | `9739b419-9abb-4fd9-98d7-bec7ea02432e` | Read as a snowy box |
| juice press 32² | `73038881-e81f-4651-85b3-c85f84b37262` | Nice, but 24 px wide (the 16 px rerun is the one used) |
| pot 16² | `9d798abb-7cf2-4bc0-aba7-c66b82c0f9a7` | Every candidate read as a dumpling; the pot is hand-drawn instead |
| table 24² | `98a92921-0ce8-4721-9085-aa83bb26c449` | Misaligned candidate sheet; not needed |
| mop 16x24 | `7a745f89-2855-4688-9730-47a065dea08b` | Misaligned sheet; the mop has no art yet |
| chair 16x24 | `8c0aab5f-3092-4983-9def-e11f471b5546` | Job failed (410); not charged |
| facade v1 | `4348e52c-405b-4277-afa2-11dad570b70a` | The guild-tree style reference leaked into the picture as a white tree |
