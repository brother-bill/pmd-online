# Forest camp 3D models (Tripo, 2026-11-02)

Style test for the 3D camp model slots (#3340), not wired into the game yet.
The pilot (house, stump table, well, barrel) was approved with a smooth render, so this
batch adds the landscaping, every Forest yard piece and the gather pickups:
**42 models** in `models/`, each with its redraw in `reference/`.

## Look at them

From this folder: `python3 -m http.server 8791`, then open http://localhost:8791/.

- **Camp scene** (default): the house, yard pieces around a campfire clearing, and a
  forest ring of conifers, oaks, bushes, rocks, ferns, grass and mushrooms.
- **Gallery**: every model in labelled rows, sized to its yard footprint (yard pieces)
  or a sensible height (scenery: conifer 3.5, oak 3, sapling 2.2 units).
- Drag to orbit, wheel to zoom. The camera starts at the camp camera's pitch (0.9 rad),
  scale is the game's (one yard cell = 0.5 units). Smooth render by default;
  "Pixelated render" is the old look for comparison. `?view=gallery`, `?az=0.8`
  and `?pixel=1` set the starting state.
- The page loads three.js 0.185.1 (the app's version) from unpkg.

![camp scene](preview-scene.png)
![gallery](preview-gallery.png)

## Models

All face +Z (toward the camera). "yaw" is the rotation baked into the GLB root
(`yaw_fix` node) to get there.

### Scenery (new slots, see #3519)

Made without a sprite: Tripo `image_to_image` with the approved house redraw as the
style anchor and a text description, then `image_to_3d`.

| model | what | yaw |
|---|---|---|
| `models/scenery_conifer_a.glb` | conifer, tall layered spruce |  |
| `models/scenery_conifer_c.glb` | broadleaf oak (conifer c slot) |  |
| `models/scenery_pine_small.glb` | pine sapling |  |
| `models/scenery_bush_round.glb` | round bush |  |
| `models/scenery_bush_leafy.glb` | leafy bush (berry-bush retry, berries lost) |  |
| `models/scenery_flower_bush.glb` | flower bush |  |
| `models/scenery_fern.glb` | fern |  |
| `models/scenery_grass_clump.glb` | grass clump |  |
| `models/scenery_mushroom_cluster.glb` | red mushroom cluster |  |
| `models/scenery_rock_mossy_a.glb` | mossy rock |  |
| `models/scenery_rock_mossy_b.glb` | flat mossy slab |  |
| `models/scenery_boulder.glb` | boulder |  |
| `models/scenery_log_fallen.glb` | hollow fallen log | 90 |
| `models/scenery_stump_small.glb` | small stump |  |
| `models/scenery_torch_post.glb` | torch post |  |

### Yard pieces (Forest yard)

Made from the yard sprite: first frame, upscaled with nearest neighbour onto white,
Tripo `image_to_image` redraw ("clean stylized 3D game asset, keep the design and
colours, no pixel art"), then `image_to_3d`.

| model | sprite | footprint | yaw |
|---|---|---|---|
| `models/campfire.glb` | `Campfire.Flip` | 1x1 |  |
| `models/logs_stacked.glb` | `Logs_Stacked.Flip` | 3x3 | -90 |
| `models/logs_large.glb` | `Logs_Large.Flip` | 2x2 | -90 |
| `models/trunk_small.glb` | `Trunk_Small.None` | 2x2 |  |
| `models/bench.glb` | `Bench_Wood.None` | 2x1 | -90 |
| `models/mailbox.glb` | `Mailbox_Wood.None` | 1x1 | -90 |
| `models/sign.glb` | `Sign.None` | 1x1 | -90 |
| `models/crate.glb` | `Crate_Wood.None` | 1x1 |  |
| `models/lantern_stone.glb` | `stone lantern sprite` | 1x1 |  |
| `models/lantern_paper.glb` | `paper lantern sprite` | 1x1 |  |
| `models/hammock.glb` | `hammock sprite` | 2x1 | -90 |
| `models/anvil.glb` | `Craft_Anvil` | 1x1 | -90 |
| `models/potters_wheel.glb` | `Craft_Potters_Wheel` | 1x1 |  |
| `models/woven_basket.glb` | `Crafted_Woven_Basket` | 1x1 |  |
| `models/cottage_mushroom_stool.glb` | `mushroom stool sprite` | 1x1 |  |
| `models/cottage_log_stool.glb` | `Cottage_Log_Stool_Front` | 1x1 |  |
| `models/garden_wheelbarrow.glb` | `Garden_Wheelbarrow_Front` | 1x1 | -90 |
| `models/garden_scarecrow.glb` | `scarecrow sprite` | 1x1 | -90 |
| `models/mission_board.glb` | `Mission_Board` | 4x3 | -90 |
| `models/tent.glb` | `Tent.Flip` | 3x2 |  |

### Pickups and pilot

| model | source | note |
|---|---|---|
| `models/pickup_wood.glb` | wood pickup sprite | |
| `models/pickup_twigs.glb` | text + style anchor | the sprite redraw kept the pixel blocks; retried from text, yaw -90 |
| `models/pickup_plant_fiber.glb` | text + style anchor | same as twigs |
| `models/house_house.glb` | pilot | yaw -50 |
| `models/stump_table.glb` | pilot | now flattened to 0.8 height (`flatten_fix` node) |
| `models/well.glb` | pilot | yaw 180 |
| `models/barrel.glb` | pilot | |

## Art direction and the new Tripo settings (2026-11-02)

The owner found the camp flat and the textures ugly. Two causes: the preview's flat
lighting, and Tripo's default texture model (v3.0), which paints the reference picture's
own light and shadow into the texture. This pass sets a target look first, then tests
newer Tripo settings against it.

### Concepts

Three paintings of the camp at the game camera's angle, made with Tripo
`image_to_image` (seedream_v5, 5 credits each). The owner's reference images (stylized
hand-painted trees, a cozy isometric room) were used only as style inputs and are not
in the repo; their licence is unknown.

- `concepts/camp_golden.jpg`: golden hour, the target look
- `concepts/camp_night.jpg`: night, campfire and torches lit, glowing windows, fireflies
- `concepts/camp_autumn.jpg`: autumn (second try; the first barely changed the trees)

The house design carries over from `reference/house_house.jpg`. The concepts float the
camp on a tile; the game's clearing has no edge, so ignore that part.

### Settings test: `compare.html`

`compare.html` shows four pieces side by side under a warm key light with soft shadows
and a hemisphere fill. `?row=house|conifer|oak|bush` frames one row; `?az=` orbits.
Screenshots are in `compare-shots/`.

| column | what | Tripo call | credits |
|---|---|---|---|
| 1 today | the model on this branch | `image_to_3d` v3.1, texture default (v3.0) | 30 |
| 2 re-texture | the same mesh, new texture | `texture_model` model `v3.5-20260815`, `delight: true`, `texture_quality: detailed`, `pbr: false`, image = the old redraw | 20 |
| 3 regen | new redraw in the concept's style, new model | `image_to_image` (concept + old redraw), then `image_to_3d` v3.1, `texture_version: v3.5-20260815`, `delight: true`, `texture_quality: detailed`, `pbr: false` | 5 + 40 |
| 3b smart low poly | conifer, as 3 plus `smart_low_poly: true` | | 5 + 50 |
| 3c P2 | oak, as 3 on `P2-20260801` | | 5 + 120 |

Results:

- **3 (regen) is the clear winner for foliage.** The conifer and oak pick up the concept's
  soft scalloped clumps and green-to-teal gradient, and nothing is baked in. The old
  trees read as busy dark noise next to them.
- **2 (re-texture) is the cheap fix for props with a good shape.** The house comes out
  clean and bright for 20 credits. On the trees and bush it only recolours the old busy
  geometry; better, but still noisy.
- **3b and 3c are not worth it here.** Smart low poly looks the same as 3 at about 25%
  fewer triangles for 10 more credits; P2 looks the same for three times the price.
- **Bush 3 came out cyan and lumpy.** The bush is the one piece where 2 beats 3.
- **The regenerated oak is a near-flat card.** The redraw was a flat painting, so Tripo
  made a tree about 0.4 deep for 1.0 wide. It looks right from the front (yaw +90 baked
  in) and thin from the side. Redraws for trees should ask for a three-quarter view
  with a round, deep canopy.
- New outputs come with 4096 textures. The compare models are cut to 1024 JPEG
  (`textureCompress`, quality 88): 0.2-0.36 MB each.
- `texture_model` on a GLB that has a baked `yaw_fix` node drops the rotation (the
  node comes back empty). Strip the empty node and re-bake the yaw (the house needed
  this, -50).

Compare models (`models/compare/`), with yaw baked: `house_v3` -90, `oak_v3` and
`oak_v3_p2` +90; `house_v2` keeps the old -50. Their redraws are in
`reference/compare/`.

### Plan for the full set (not started)

- The 15 scenery models (trees, bushes, plants, rocks): regen as in column 3, with a
  three-quarter-view redraw in the concept's style. About 45 each, so about 675.
- The 27 yard pieces, pickups and pilot models: re-texture as in column 2. About 20
  each, so about 540. Regen only the ones whose shape is the problem.
- With about 10% retries, about 1,350 credits in all. The balance is 2,715 after
  this test.

### Library

`LIBRARY_SHORTLIST.md` lists CC0 and CC BY candidates (Quaternius Stylized Nature
MegaKit first). Five CC0 KayKit pieces (pumpkins, lanterns, bench) are in
`models/library/` with `LICENSES.md`, and show in the gallery's last row.

## Dropped

- **conifer b (blue spruce)**: first try came out cyan; the retry ("deep forest green")
  has a flat grey texture from Tripo. Two tries, dropped. Conifer a, the oak and the
  sapling cover the ring.
- **berry bush**: both tries lost the berries in the texture. The retry is a good plain
  bush, kept as `scenery_bush_leafy`; a real berry bush still needs doing.

## Settings and cost

`image_to_image` seedream_v5 (5 credits), `image_to_3d` v3.1, no PBR, seed 1102
(30 credits). Face limits: big pieces 5000 (logs stacked, logs large, mission board,
tent), most 3000, pickups 1500. Yaw and flatten baked with gltf-transform.

Credits: about 1,500 for this batch (balance 4,670 to 3,165), on top of about 480
for the pilot. About 35 per model including the redraw.

## Not done yet

- Attribution rows (`public/asset-attribution/manual.json`, kind `model`) and the CDN
  upload land with the slot work (#3334 loader, #3340 slots, #3519 scenery slots).
- Texture size and Draco compression are untuned (0.5-1.2 MB per model, about 30 MB
  for the set); 2048 textures can drop to 512-1024 for most of these.
