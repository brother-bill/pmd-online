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
