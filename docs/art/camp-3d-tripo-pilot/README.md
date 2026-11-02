# Forest camp 3D models (Tripo, 2026-11-02)

Style test for the 3D camp model slots (#3340), not wired into the game yet.
The pilot (house, stump table, well, barrel) was approved with a smooth render, so this
batch adds the landscaping, every Forest yard piece and the gather pickups:
**42 models** in `models/`, each with its redraw in `reference/`.

## Look at them

**New: `slice.html`, the vertical slice** (real-time Forest camp with terrain, foliage, lighting, fire, Video settings). See "Vertical slice: technique + settings" below.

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

## Vertical slice: technique + settings (`slice.html`, 2026-11-02)

One real-time three.js 0.185.1 page that aims at `concepts/camp_golden.jpg`. It covers
the whole look: terrain, foliage, lighting, post, fire, video settings, and the props as
tiered GLBs. **This section is the spec for the in-game Camp3dScene (#3338).** Every
value below matches the code.

Open `slice.html`. URL options: `?time=golden|day|night`, `?preset=auto|low|medium|high|ultra`,
`?view=game|wide|drift`, and `?freeze=<seconds>`, which pins the animation clock for
screenshots. The **H** key hides the panels. "Show the concept painting" puts the concept
in a corner for a side-by-side comparison.

### What makes it look like the concept (and what Tripo is used for)

The concept's quality comes from the rendering, terrain and foliage technique far more
than from the meshes. So the slice builds the WORLD procedurally and uses Tripo only for
the hero PROPS.

| layer | how | why |
|---|---|---|
| Terrain | 220×220 heightmap, 260² segments: fbm hills (amp 2.8 + 0.35 detail) and a valley rim (`smoothstep(9, 46, r)^1.3 × 9`). The camp plateau is flattened to y=0 (radius 6.4→10.5, with a noisy edge). A winding path is cut 0.1 deep along a Catmull-Rom spline toward the camera. A pond bowl is 0.6 below the water. | No floating tile. Hills and forest continue into the fog, so the ground never ends at a visible edge. |
| Ground colour | Vertex colours: grass (`#5c9e38`→`#8cc24c`, dry patches `#b6bf56`), dirt (`#dca46c`/`#c28652`) on the plateau and path with fbm-wobbled edges, rock `#b0a8b8` on slopes over 0.22, and sand/mud around the pond. Brightness is varied ±7 % by noise. | Painterly blends, no texture tiling. |
| Water | A ShaderMaterial plane reading a baked 128² height texture. Colour runs from shallow `#7fd3c4` to deep `#2b6f8c` by depth (0→0.5). Foam where depth < 0.07, plus Fresnel sky tint and a sun glint. | Cheap: one draw. |
| Oak-type trees | Procedural. The trunk is a tapered tube with a root flare and painted groove colours, plus 3–4 branches. The canopy is 6–8 clumps, each an opaque noisy icosphere core plus about 26×r² alpha-cut leaf cards using a canvas leaf-cluster texture. **Normals are spherized**, blended 55 % toward the canopy centre, so the canopy shades as one soft volume. Vertex colours run as a height gradient (dark teal → green → yellow-green). | The classic "fluffy stylized tree" technique. It matches the owner's reference trees, which Tripo can't make as solid meshes. |
| Conifers | Procedural. 7–8 tiers of **overlapping drooping leaf petals** in two staggered rings (13→6 petals per tier). Normals are blended 50 % toward up from the tier axis. | The scalloped tiers of the concept. |
| Bushes, ferns, grass, flowers | Procedural and instanced. Grass is 12-blade tufts with up-pointing normals, so they light like the ground they sit on, tinted per instance with the ground colour underneath. Flowers are 6-petal heads in 6 colours, in patches. | Thousands of instances in a handful of draw calls. |
| Rocks | A noise-displaced icosphere (detail 3) with lilac-grey vertex colour, a crisp moss cap where normal.y > 0.86, and darker undersides (baked AO). | Matches the concept's mossy boulders. |
| Hero props | Tripo: crop the prop from the concept, redraw it with `image_to_image` (seedream_v5, white background), then `image_to_3d` (v3.1, geometry `detailed`, texture v3.5 + delight, texture `detailed`; `extreme` for the house). The output is the **master** (about 2M tris, 4K/8K texture), and tiers are derived from it (below). | Props need authored detail, and Tripo is good at it once the input is a clean redraw. |

**Foliage technique choice:** I chose (a), cards with spherized normals, over (b), a
toon ramp. The concept and the reference trees read as soft, clumpy volumes with leafy
edges. Cards give the leafy silhouette, and the spherized normals give the soft volume.
A toon ramp on smooth blobs gave hard bands that matched neither.

### Lighting (values per time of day)

| | sun colour | sun intensity | sun elevation / azimuth | hemi sky / ground | hemi intensity | fog colour (= sky horizon) | zenith | exposure | fire × | torch × |
|---|---|---|---|---|---|---|---|---|---|---|
| day | `#fff1dc` | 3.0 | 52° / 200° | `#c8daf6` / `#9a8560` | 1.6 | `#c6d8ea` | `#6f9fd8` | 1.0 | 0.6 | 0 |
| **golden** (default) | `#ffbe7c` | 3.3 | 27° / 195° | `#c2cbe6` / `#9a7a52` | 1.7 | `#c4ccd6` | `#86abd4` | 1.12 | 1.0 | 0.6 |
| night | `#8fa8ff` (moon) | 0.75 | 38° / 150° | `#2c3c6e` / `#161a22` | 0.55 | `#1a2440` | `#0b1430` | 1.25 | 1.5 | 1.4 |

- Azimuth is measured from +X toward +Z. 195° puts the sun at screen upper-left for the game camera (az 45°), so shadows fall to the lower right, as in the concept.
- **Cool shadows come from the hemisphere fill, not a post effect.** Shade is lit only by the blue-grey sky term.
- Tone mapping is ACES Filmic with sRGB output.
- Shadows: one directional light, `PCFShadowMap`, radius 4, `shadow.intensity` 0.72, bias −0.0004, normalBias 0.04. The ortho frustum is ±22 around the camera target and follows it. Map size depends on the preset.
- Foliage casts shadows but does not receive them. That avoids self-shadow banding on low-res maps.
- Rim/back light on foliage: `rim colour × k × fresnel^2.4 × albedo`. Golden is `#ffb070` with k 0.7, day k 0.25, night `#7890ff` with k 0.35.
- Sky: a gradient dome, `mix(horizon, zenith, h^0.55)`, plus a sun glow (`pow(s,5)×0.55 + pow(s,60)×0.9`).
- Fog is linear, from `min(26, draw×0.42)` to `draw×1.1`.

### Wind (vertex shader, shared by all foliage)

```
w     = sway × amp × uWind × gust;   gust = .65 + .35 sin(t·.55 + x·.06 + z·.04)
dx    = (sin(t·1.7 + ph)·.6 + sin(t·4.1 + ph·2.3 + y·3)·.2) · w
dz    = (cos(t·1.3 + ph·1.4)·.45 + cos(t·3.3 + x·3)·.15) · w
dy    = −|sin(t·1.7 + ph)| · w · .12;   ph = dot(instancePos.xz, (.23, .17))
```

- `sway` is a per-vertex weight baked by each builder: 0 at the roots, rising toward the tips.
- `amp` per material: leaves 0.06, conifers 0.05, bark 0.05, grass 1.0, plants 0.6.

### Fire, torches, fireflies

- **Campfire:** a point light `#ff8a3a`, intensity 3.2 × fire factor, distance 7, decay 1.8. Flicker is `.82 + .1 sin(13.1t) + .06 sin(27.3t) + .05 sin(5.3t)`.
  - Particles: 46 additive flame points (rise 0.75, colour ramp `#ffd973`→`#ff4d0a`, HDR × 2.2 so they bloom), 30 embers (rise 2.4) and 16 soft smoke points (normal blending, alpha 0.1).
  - A glow sprite (scale 1.35–1.55).
- **Torches:** emissive flame points plus a glow sprite each. **Only the two torches nearest the camera target get a real point light** (intensity 2.2 × torch factor, distance 6).
- **Night:** 140 additive firefly points drifting and blinking over the camp.

### Post

- MSAA 4×, HalfFloat render target.
- `GTAOPass`: radius 0.55, distanceExponent 1.5, thickness 1.2, 12 samples, blend 0.85.
  - Alpha-card foliage, grass, impostors, sprites, sky and water are hidden from its normal pass. Otherwise cards read as solid quads and leave dark halos.
- `UnrealBloomPass`: strength 0.42, radius 0.55, threshold 0.92. Only the HDR fire and torch particles exceed it.
- `OutputPass` applies tone mapping and colour space.
- When both AO and bloom are off, the page renders straight to the canvas.

### Video settings (the table the game copies)

| preset | textures (prop tier) | shadow map | AO | bloom | foliage density | draw distance | render scale | tree impostors from |
|---|---|---|---|---|---|---|---|---|
| Low | 512 (`phone`) | off | off | off | 0.35 | 45 | 0.75 | 22 |
| Medium | 512 (`phone`) | 1024 | off | on | 0.6 | 65 | 1.0 | 30 |
| High | 1024 (`desktop`) | 2048 | on | on | 0.85 | 90 | 1.0 | 40 |
| Ultra | 2048 (`high`) | 4096 | on | on | 1.0 | 130 | 1.5 | 70 |

- Render scale multiplies `min(devicePixelRatio, 2)`.
- Changing any single control switches the preset to Custom.
- **Auto** guesses from the GPU string (`WEBGL_debug_renderer_info`) and `navigator.deviceMemory`:
  - software renderer → Low
  - mobile GPU (Mali, Adreno, PowerVR, Apple GPU) → Medium if 6 GB or more, otherwise Low
  - Intel integrated → Medium
  - discrete GPU (RTX, RX, GTX 16xx+, Apple M2+) with 8 GB or more → Ultra
  - anything else → High
- Auto then runs a 60-frame fps probe (frames 20–80). Under 38 fps it steps down one preset. Over 58 fps with 8 GB or more it steps up one.
- **Trees:** inside the impostor distance they are instanced meshes. Beyond it each of the 8 tree variants becomes a camera-facing billboard, baked at startup into a 192×320 render target with the current lights, and re-baked when the time of day changes. Trees beyond the draw distance are not drawn.

### Prop tiers (masters → `models/slice/<id>.<tier>.glb`)

Each tier is derived from its master with gltf-transform: `weld` → `simplify` (meshoptimizer, error 0.002→0.06 until within 15 % of the target) → `dedup` / `prune` → `textureCompress` to WebP. The script is `tools/tiers.mjs`: `node --max-old-space-size=8192 tools/tiers.mjs <master.glb> models/slice <id> [triScale]`. It needs `@gltf-transform/core`, `@gltf-transform/functions`, `@gltf-transform/extensions`, `meshoptimizer@0.22.0` and `sharp`.

| tier | triangles (hero) | triangles (small props: torch, barrel = ×0.3) | texture | WebP quality |
|---|---|---|---|---|
| `high` | 45 000 | 13 500 | 2048 | 88 |
| `desktop` | 15 000 | 4 500 | 1024 | 85 |
| `phone` | 4 000 | 1 200 | 512 | 80 |

The masters are **not in the repo**. Each is 30–62 MB, and git-lfs is not set up for
pmd-online. They are kept in the operator scratchpad (`slice/masters/`) and can be
re-downloaded from Tripo by task id while the task is still retained. The redraw inputs
are the concept crops listed below.

| prop | redraw task (seedream_v5) | master task (image_to_3d) | master | credits |
|---|---|---|---|---|
| house | `bd3b03ea-de57-4247-a962-93208e9d46b8` | `1b9d20d6-d9d2-4b77-9a3d-f58410a6c7b6` (geometry detailed, texture **extreme**) | 1.98M tris, 8192² | 5 + 70 |
| house (cost test only) | same | `2bf5b9c9-0c9f-4d23-9e8c-9386e8c98874` (geometry standard, texture detailed, adaptive faces) | 1.46M tris, 4096² | 40 |
| well | `de0d8556-20da-424f-9e06-cce3333f91fa` | `ea99b574-0c8f-408b-a4fd-1047db5e697f` | 1.90M, 4096² | 5 + 60 |
| stump table | `bb19c70f-4e44-4c16-a869-2a4fb3db393f` | `b58085fc-1ff7-4675-a887-8c3d8ca700a8` | 1.90M, 4096² | 5 + 60 |
| barrel | `ae5b34a7-6178-4865-9032-8bdee1d3520f` | `e9166b1f-209d-41f9-8a73-977ae50cf1cc` | 1.96M, 4096² | 5 + 60 |
| campfire ring | `c2e70b35-c3e4-42fd-811d-595b1e2eb4b3` | `7f1f073d-8fde-4cbb-96cc-db6a8fbe843a` | 1.95M, 4096² | 5 + 60 |
| fallen log | `75e8e4b2-f0b6-4622-a569-26b5b3a8ca09` | `89d320e4-1a5d-4b31-bef1-2e78b8c4c15b` | 1.88M, 4096² | 5 + 60 |
| torch post | `cefa23c5-0bae-47f4-b9bc-76a661cec3fd` | `c3e43524-cb81-424b-9eb7-9781c7c681ea` (geometry standard) | 0.99M, 4096² | 5 + 40 |

**Total spent on the slice: 485 credits** (balance 2715 → 2230).

### What each Tripo setting costs (measured from `get_usage`)

| settings | credits per model |
|---|---|
| Old pilot: v3.1, texture v3.0 standard, face_limit 3000–8000 | 30 |
| + texture v3.5 `detailed` (with or without delight) | 40 |
| + omitting face_limit (adaptive, about 1.5M tris) | 40, so **face count is free** |
| + geometry_quality `detailed` | 60 (+20) |
| + texture_quality `extreme` (8K) | 70 (+10) |
| + smart_low_poly (earlier test) | 50 |
| P2 model (earlier test) | 120 |
| image_to_image redraw (seedream_v5) | 5 |

The old models were blobby because of face_limit 3000–8000, not because of their price.
A high or adaptive face count costs nothing extra, and the tiers then cut it down to any
budget.

### Measured tier sizes and load times

These are all 7 props together (house, well, stump table, 2 barrels, campfire, log,
4 torches; one GLB per id, cloned per instance). Load time is fetch + GLTFLoader parse +
WebP decode, as shown in the HUD, on a local server (no network latency).

| tier | files total | load (headless) | prop triangles on screen |
|---|---|---|---|
| `high` (Ultra) | 8.27 MB | 271 ms | 306k |
| `desktop` (High) | 3.01 MB | 120–172 ms | 102k |
| `phone` (Low, Medium) | 0.98 MB | 73–110 ms | 28k |

Per file, desktop tier: house 0.49 MB, well 0.55, stump table 0.47, campfire 0.55,
log 0.54, barrel 0.25, torch 0.16. Phone tier: 0.05–0.19 MB each.

### Frame cost per preset (1184×864 viewport)

| preset | draw calls | triangles (all passes) | near trees + impostors | grass tufts + flowers |
|---|---|---|---|---|
| Low | 59 | 1.28M | 166 + 538 | 6 300 + 673 |
| Medium | 108 | 3.16M | 318 + 1 145 | 10 800 + 1 009 |
| High | 158–161 | 5.9M | 562 + 2 271 | 15 300 + 1 430 |
| Ultra | 158 | 14.0M (at 1.5× scale) | 1 714 + 1 418 | 18 000 + 1 683 |

The shots were rendered in headless Chrome with **SwiftShader (CPU)**, so the fps in
these shots (24–37) means nothing for real GPUs. The real check is on a phone: open
`slice.html?preset=auto` and read the HUD. The draw-call budget is the part that
carries over. Low is under 60 calls, which mid-range phones handle at 60 fps. Even the
triangle count is mostly shadow-pass repeats of grass and foliage: Low turns shadows off.

### Shots (`slice-shots/`)

- `golden_high.jpg`, `night_high.jpg`, `day_medium.jpg`: the game camera at each time of day
- `wide_high.jpg`: the whole area (pond, path, forest)
- `golden_low_phone.jpg`: the phone preset
- `golden_high_ui.jpg`: the page with its panels
- `sbs_golden.jpg`, `sbs_night.jpg`, `sbs_phone.jpg`: concept vs real-time, side by side

### Known gaps vs the concept

- The concept's trees are taller, airier and bluer, with visible trunks between the clumps. Ours are denser and greener.
- The props' textures are softer than the painting at the desktop tier. Ultra uses 2048 and closes most of that gap.
- The concept frames a tight diorama. The game camera (distance 16.5, pitch 0.8 rad) sits close to that, and the `wide` camera (distance 62) shows the larger area the owner asked for.
- The hills are visible from the `wide` camera and while orbiting, but the forest hides most of them from the game camera.
- Flowers and ferns around the plateau edge are sparser than in the concept.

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
