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

**v2 (2026-11-02, after the owner's review):** opaque trees (the see-through look was an AO
bug, below), the fishing game's water, taller and airier blue-violet trees with roots, a
denser and more varied ground, pond reeds and lily pads, day and night life, ambient-sound
hooks, crisper prop textures, a lower game camera, and stubs for the coming mechanics.
Every changed value is in the tables below.

Open `slice.html`. URL options: `?time=golden|day|night`, `?preset=auto|low|medium|high|ultra`,
`?view=game|wide|drift`, and `?freeze=<seconds>`, which pins the animation clock for
screenshots. Debug options: `?zones` shows the plantable zones, `?audio` logs the ambience
hooks, `?cam=px;py;pz;tx;ty;tz` places the camera anywhere, `?aoout=3|5` shows the AO normal or
AO buffer, `?aohull` paints the AO hulls red, and `?ao=0|1&bloom=0|1&shadow=&foliage=&draw=&scale=`
override single settings. The **H** key hides the panels. "Show the concept painting" puts the concept
in a corner for a side-by-side comparison.

### What makes it look like the concept (and what Tripo is used for)

The concept's quality comes from the rendering, terrain and foliage technique far more
than from the meshes. So the slice builds the WORLD procedurally and uses Tripo only for
the hero PROPS.

| layer | how | why |
|---|---|---|
| Terrain | 220×220 heightmap, 260² segments: fbm hills (amp 2.8 + 0.35 detail) and a valley rim (`smoothstep(9, 46, r)^1.3 × 9`). The camp plateau is flattened to y=0 (radius 6.4→10.5, with a noisy edge). A winding path is cut 0.1 deep along a Catmull-Rom spline toward the camera. A pond bowl is 0.6 below the water. | No floating tile. Hills and forest continue into the fog, so the ground never ends at a visible edge. |
| Ground colour | Vertex colours: grass (`#5c9e38`→`#8cc24c`, dry patches `#b6bf56`), dirt (`#dca46c`/`#c28652`) on the plateau and path with fbm-wobbled edges, rock `#b0a8b8` on slopes over 0.22, and sand/mud around the pond. Brightness is varied ±7 % by noise. | Painterly blends, no texture tiling. |
| Water | The fishing game's lake shader, ported (see "Water" below). | One draw, and it matches the lake the player already knows. |
| Oak-type trees | Procedural, see "Trees" below. A tapered trunk with a root flare, 4–5 roots diving into the soil and 4–5 branches. The canopy is 7–9 clumps, each an opaque noisy icosphere core plus about 26×r² alpha-cut leaf cards. **Normals are spherized**, blended 55 % toward the canopy centre, so the canopy shades as one soft volume. Vertex colours run as a height gradient from a blue-violet dark to yellow-green. | The classic "fluffy stylized tree" technique. It matches the owner's reference trees, which Tripo can't make as solid meshes. |
| Conifers | Procedural. 8–9 tiers of **overlapping drooping leaf petals** in two staggered rings (13→6 petals per tier). Normals are blended 50 % toward up from the tier axis. | The scalloped tiers of the concept. |
| Bushes, ferns, grass, flowers | Procedural and instanced. Grass is 12-blade tufts with up-pointing normals, so they light like the ground they sit on, tinted per instance with the ground colour underneath. Flowers are 6-petal heads in 6 colours, in patches, with extra clusters crowding the plateau rim and both sides of the path. | Thousands of instances in a handful of draw calls. |
| Ground dressing (v2) | Procedural and instanced: pebbles, mushrooms (4 variants), fallen leaves, stepping stones along the path, a worn `#9a8448` fringe where dirt meets grass, grass tufts at every near tree's base, reeds and lily pads on the pond. See "Ground dressing" below. | Detail where the eye goes (rim, path, tree bases, pond) at up to 9 extra draws. |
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
  - **Solid hulls stand in for the hidden canopies** (see "Why the trees looked see-through"). Its normal material is `DoubleSide`, so the single-sided conifer petals count.
- `UnrealBloomPass`: strength 0.42, radius 0.55, threshold 0.92. Only the HDR fire and torch particles exceed it.
- `OutputPass` applies tone mapping and colour space.
- When both AO and bloom are off, the page renders straight to the canvas.

### Why the trees looked see-through (fixed in v2)

The canopies were never transparent. Two bugs made them look it.

1. **AO saw through the canopy.** The oak and bush leaf cards are kept out of GTAO's
   normal/depth pass, because alpha cards there read as solid quads. With nothing in that
   pass where the canopy is, the AO computed occlusion for the trunk, the branches and the
   trees *behind* the canopy, and the blend pass painted those dark shapes over the leaves.
   That is the "ghost" branches and trunks in the owner's screenshot.
   - Fix: every oak and bush canopy gets an **AO hull**, the clump cores (icospheres at
     0.8 r, merged per variant). It is an `InstancedMesh` sharing the leaves' `instanceMatrix`,
     invisible in the colour pass and shown only inside GTAO's `_overrideVisibility` /
     `_restoreVisibility`.
   - The hull copies its leaves' visibility **before** the leaves are hidden for the pass.
     The first version did it after, so every hull was always off. `?aoout=5` shows the
     AO buffer, and `?aohull` paints the hulls red to check them.
   - Conifer petals are solid, so they go into the AO pass as they are.
2. **The bark was inside out.** `barkTube` wound its triangles facing inward, so trunks,
   branches and roots showed their back walls and came out of AO almost black. Those were
   the dark stubs. The winding is now counter-clockwise from outside.

The canopy material itself is an **opaque cutout** and stays one:

| material | settings |
|---|---|
| `leafMat` (oak and bush cards) | `MeshLambertMaterial`, vertex colours, canvas leaf-cluster map, `alphaTest` 0.5, `alphaToCoverage` true (the composer target has MSAA 4×), `transparent` false, depth write on, `DoubleSide`. Wind amp 0.06, rim 0.55. |
| canopy core | opaque icosphere at **0.8 r** (was 0.9) with ±18 % noise, inside each clump, so no gap between cards shows the sky |
| `coniferMat` | `MeshLambertMaterial`, vertex colours, opaque, `DoubleSide`. Wind amp 0.05, rim 0.4. |
| impostors | `MeshBasicMaterial`, `alphaTest` 0.45, `transparent` false |

No fade or dither is used on any tree. If a later camera needs to see through trees that
block the player, dither only those trees (screen-door on the instances between camera and
player). Never fade the canopy material itself.

Verified with no see-through from the game and wide cameras at golden and night, on Low
and High, plus three close angles: under an oak (`ang_oak`), from the camp floor at eye
height (`ang_ground`), and from outside the forest across the canopies (`ang_outside`).

### Trees

| | oak (4 variants) | conifer (4 variants) |
|---|---|---|
| height | 3.5–4.7 (was 2.7–3.6) | 5.2–7.6 (was 4.2–6.0) |
| trunk | tube r 0.27→0.1, flare 1.1, lean ±0.25 | tube r 0.2→0.12, flare 0.5 |
| roots | 4–5 tubes, r 0.11→0.03, 0.45–0.8 long, from the flare down to y −0.12 | none (flare only) |
| branches | 4–5, length 0.95–1.55, r 0.07→0.03, from 40–85 % up the trunk | none |
| canopy | top clump r 1.0–1.2, one clump per branch end r 0.72–1.02, 2 fill clumps r 0.7–0.95 | 8–9 tiers, 13→6 petals |
| leaf cards | 26 × r² per clump, size 0.62–1.0 r, placed 0.62–1.12 r out (was 0.6–1.0), so the edge is leafy and airy | (petals) |

Palettes are dark → mid → light, run up the canopy height. The darks are blue now, and
undersides also lerp toward `#4a4f8c` by `(1 − up) × 0.28 × (1 − 0.6 t)`:

| | variant 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| oak | `#2c4f66` `#4f9a3c` `#b4d65a` | `#33506a` `#5a9c3e` `#c7d75d` | `#353f6e` `#468a49` `#98c656` | `#36506a` `#6d9f3b` `#d1cf5a` |
| conifer | `#24425e` `#3f7e45` `#86b24f` | `#2c3a6a` `#3f6a7a` `#6f9c8a` | `#2b4258` `#5b8a3e` `#b5c25a` | `#283a62` `#3c6f5a` `#7fae5c` |

**Placement:** a 2.35 jittered grid out to r 95, density 0.85 / 0.75 / 0.62 (r < 14 / < 30 /
beyond). New in v2, so the forest is not one flat carpet and the hills read:
- **glades:** past r 16, a tree is skipped with probability `smoothstep(0.42, 0.56, fbm(x·0.05 + 7.1, z·0.05 − 3.3, 2))`.
- **open slopes:** where the ground slope is over 0.28, 45 % of trees are skipped.

**Game camera:** distance 18, pitch 1.1 rad from vertical (was 16.5 and 0.8), az 45°,
target (−0.4, 0.3, −0.9). The lower angle shows trunks, the forest floor and the clearing
edge instead of a wall of canopy tops.
- The hills still don't show as a skyline from it. That needs a pitch near 1.3, which
  flattens the camp too much. They read from `wide`, through the glades, and when orbiting.

### Water (ported from the fishing game)

The pond uses the lake shader from `src/app/features/fishing-3d/lakeside-shaders.ts`, with
values from `lakeside-scene.ts` and `src/app/shared/config/fishing-3d.config.ts`.

- **Same as the lake:**
  - the `waves()` function: three summed swells, directions (0.8, 0.6), (−0.4, 0.9), (0.2, −1), frequency 0.35 / 0.6 / 1.1, speed 0.9 / 1.3 / 1.7, amplitude 0.10 / 0.06 / 0.03
  - two-layer value-noise ripples, faded out between 25 and 70 units from the camera
  - Schlick Fresnel `0.02 + 0.98 (1 − n·v)^5` onto the analytic `skyGradient` (no reflection pass)
  - the far bank as a dark band in the reflection
  - sun specular with shininess 180 and specular 1.4
  - a shallow band and a broken foam line, read on a grid of `uTexels` cells
  - the day / dusk / night palettes, in display sRGB
- **Different for a pond:**
  - The shore distance comes from the baked terrain height texture (depth), not the lake's `shoreZ(x)` curve.
  - `uWaveAmp` is 0.18, because a pond has no swell.
  - `uBankTop` is 0.32: the ring of trees stands far higher above a pond than a lake's far bank does.
  - `uTexels` is 20, a finer grid than the lake's, because the camp isn't pixel-snapped.
  - The geometry is a 48 × 36 segment plane over the pond rectangle.
  - It is transparent with depth write on, and alpha is `smoothstep(0, 0.025, depth)`.

| uniform | value |
|---|---|
| body colour | `mix(shallow, deep, smoothstep(0, 0.55, depth))` |
| reflection mix | `fresnel × 0.85 + 0.12` |
| bank band | `(1 − smoothstep(0.04, uBankTop, r.y)) × 0.8` |
| shallow band | depth < 0.12 (±0.025 jitter per cell), mixed in at 0.35 |
| foam | depth < 0.045 and `vnoise(cell × 2.5 + t × 0.3)` > 0.45, mixed in at 0.6 |
| light | sun direction; colour = sun colour × min(1, sun intensity / 3) |
| sky | zenith = the time's zenith, horizon = fog colour, fog colour × 0.8 below the horizon |

| palette (sRGB) | deep | shallow | foam | specular | bank | glow |
|---|---|---|---|---|---|---|
| day | 0.04 0.20 0.33 | 0.14 0.46 0.50 | 0.95 0.97 1.00 | 1.4 | 0.20 0.34 0.32 | 0.06 |
| golden (= half day, half dusk) | 0.055 0.15 0.265 | 0.19 0.35 0.41 | 0.965 0.885 0.83 | 1.55 | 0.16 0.26 0.22 | 0.3 |
| night | 0.01 0.03 0.07 | 0.03 0.09 0.13 | 0.45 0.52 0.65 | 0.9 | 0.02 0.04 0.08 | 0.04 |

**The game should SHARE one water module between the fishing lake and the camp.**
Put `waves()`, `skyGradient()`, the fragment body and the palettes in one place, such as
`shared/three/water/`. The only per-scene inputs are the shore source (a curve, or a depth
texture), the wave amplitude, `uBankTop`, `uTexels` and the palette. The slice has the two
GLSL chunks (`WATER_GLSL_WAVES`, `WATER_GLSL_SKY`) and a JS twin of `waves().x`
(`waveHeight`, for floating lily pads), ready to lift out.

### Ground dressing

Everything is instanced and scales with the foliage-density setting (d). Counts in the
table are the instances drawn.

| layer | where | scales with d | Low (0.35) | Medium (0.6) | High (0.85) | Ultra (1.0) |
|---|---|---|---|---|---|---|
| grass tufts | everywhere (tree bases first) | × d | 6 888 | 11 808 | 16 728 | 19 680 |
| flower heads | patches + rim/path clusters | × max(0.4, d) | 798 | 1 198 | 1 697 | 1 997 |
| ferns | rim/path + ring | × d | 170 | 292 | 414 | 488 |
| bushes | ring | × max(0.5, d) | 119 | 143 | 202 | 240 |
| pebbles | rim, path, dirt edge | × max(0.4, d) | 108 | 162 | 229 | 270 |
| stepping stones | path | fixed | ≤ 22 | ≤ 22 | ≤ 22 | ≤ 22 |
| mushroom clusters | tree bases, rim | × max(0.5, d); 2 of 4 variants under 0.5 | 36 | 89 | 128 | 151 |
| fallen leaves | tree bases, rim, path | × d | 1 033 | 1 772 | 2 510 | 2 954 |
| reeds / lily pads | pond | fixed | 60 / 26 | 60 / 26 | 60 / 26 | 60 / 26 |
| butterflies | flower beds | 16 × min(1, d + 0.15), off under 0.5 | 0 | 12 | 16 | 16 |
| pollen, falling leaves | meadow, canopy ring | on or off | off | on | on | on |

- **Edge band:** `max(1 − smoothstep(0.5, 2.0, |campR − (6.4 + 0.7)|), 1 − smoothstep(0.3, 1.2, |pathDist − 1.35|))`. The plateau rim and both path edges get 90 extra flower clusters (8–23 heads each), 240 extra ferns and most of the pebbles, mushrooms and leaves.
- **Trunk bases:** 4 grass tufts per near tree (r < 40), at 0.32–0.77 × tree scale from the trunk. They go first in the grass list, so they survive Low. 28 % of near trees also get a mushroom cluster and every near tree gets 6 fallen leaves.
- **Path:** a worn fringe colour `#9a8448` blends in where the dirt weight is 0.12–0.82, and up to 22 flat stepping stones sit every 0.95 along the path from the camp rim, alternating 0.16 left and right. Pebbles and stepping stones share one draw.
- **Mushrooms:** 2–4 stems with domed caps. The 4 variants are red spotted `#d8402e`, brown `#b07a4a`, orange `#e3a33c` and red spotted `#c9452f`. Low draws 2 of the 4.
- **Fallen leaves:** a folded oval leaf, in 5 colours (`#d9772f` `#e8a63a` `#b8542a` `#c9a24a` `#9a6a34`).
- **Pond:** 60 reed clumps (9 blades each, 2 with cattail heads) where the pond field is 0.9–1.12. 26 lily pads (r 0.2, notched) where it is under 0.78, bobbing on `waveHeight`. 8 of the pads carry a small flower. All three meshes share one bounding sphere around the pond, so they cost no draws when the pond is off-screen.

### Life and ambient sound

| | what | count | when |
|---|---|---|---|
| butterflies | instanced wing pairs flapping (rate 26) in loops around 8 flower-bed centres, colours `#f39a2c` `#f6d84a` `#f7f3ea` `#6aa3ff` `#f08cc0` | 16 × min(1, d + 0.15) | day and golden, d ≥ 0.5 |
| birds | dark gliders (size 0.45, flap 5) on straight 170-unit passes at y 14–17 | 7 | day and golden |
| pollen | additive motes drifting over a 28 × 28 area, 0–1.2 up | 260 | day and golden, d ≥ 0.5 |
| falling leaves | orange-gold flutter points falling out of the canopy ring | 70 | day and golden, d ≥ 0.5 |
| fireflies | as before | 140 | night |

All of them animate in the vertex shader, with no per-frame CPU work. The butterflies
and birds use one tiny `ShaderMaterial` mesh each.

**Ambient sound hooks** (stubbed: the slice plays no audio). `window.slice.ambience.on(fn)`
gets `{ time, beds, emitters }` on every time-of-day change, and `?audio` logs it.

| id | type | where / radius | when |
|---|---|---|---|
| `forest_day_birds`, `leaves_wind_soft` | bed | everywhere | day |
| `forest_evening_birds`, `leaves_wind_soft` | bed | everywhere | golden |
| `crickets_night`, `owl_far` | bed | everywhere | night |
| `campfire_crackle` | emitter | fire (1.0, 0.3, 0.9), r 9 | always |
| `pond_lapping` | emitter | pond centre, r 8 | always |
| `pond_frogs` | emitter | pond centre, r 12 | golden, night |
| `torch_hiss` | emitter | each torch, r 3 | golden, night |
| `bird_call` | one-shot | every 8–20 s | day, golden |
| `leaf_rustle` | one-shot | every 5–12 s | day, golden |

### Mechanics hooks (data and helpers only, no gameplay)

Coordinates are **floats**, with no tile grid and no tile collision (owner decision). A
`step` only snaps for tidy rows, and 0 places freely. All of these are on `window.slice`.

| hook | what it does |
|---|---|
| `ZONES` | `garden`: a crop bed, rect centre (2.9, −4.3), 2.3 × 1.4, yaw −0.62. `meadow`: flowers anywhere in the grass ring from camp radius 6.2 to 13.4 that `plantableAt` allows. |
| `plantableAt(x, z, kind)` | 0..1 for `'crop'` or `'flower'`. 0 inside a blocker (props, hero rocks, near trees, forage spots), in the pond (field < 1.25), on the path (< 1.1) or, for flowers, in the garden. Falls off with slope (0.25→0.45) and at the ring's edges. |
| `snapPlacement(x, z, { kind, step = 0.25, radius = 0.22 })` | snaps to `step` (in the bed's own rotated frame for crops), then returns `{ x, y, z, ok, reason }`. `ok` is false when the mask is under 0.5 or the spot overlaps something already in `PLACED`. |
| `place(id, kind, x, z, r)` | `snapPlacement` + push to `PLACED` |
| `showZones(on)` / `?zones` / the panel checkbox | overlay: green wash and a 0.5 grid where flowers may go, a gold wash and grid on the crop bed |
| `highlight(obj, on)` | the interactable style: an inverted-hull outline `#fff1b8` (BackSide, 0.02 thick, pulsing ±25 % at 4 rad/s), an additive ring `#ffd76a` on the ground at 0.75 × the footprint, and 10 star glints that bloom |
| `FORAGE` | one example, `golden_mushroom` at (−2.1, 5.7): a golden spotted mushroom cluster with an emissive tint, highlighted, `respawnDays: 2` |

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

Each tier is derived from its master with gltf-transform: `weld` → `simplify` (meshoptimizer, error 0.002→0.06 until within 15 % of the target) → `dedup` / `prune` → each texture is resized with lanczos3 and given an unsharp mask (sharp `sharpen({ sigma, m1: 0.6, m2: 1.4 })`) → `textureCompress` to WebP. The script is `tools/tiers.mjs`: `node --max-old-space-size=8192 tools/tiers.mjs <master.glb> models/slice <id> [triScale]`. It needs `@gltf-transform/core`, `@gltf-transform/functions`, `@gltf-transform/extensions`, `meshoptimizer@0.22.0` and `sharp`.

| tier | triangles (hero) | triangles (small props: torch, barrel = ×0.3) | texture | WebP quality | unsharp sigma |
|---|---|---|---|---|---|
| `high` | 45 000 | 13 500 | 2048 | 88 | none |
| `desktop` | 15 000 | 4 500 | 1024 | 88 (was 85) | 0.7 (new) |
| `phone` | 4 000 | 1 200 | 512 | 82 (was 80) | 0.55 (new) |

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
| `desktop` (High) | 3.14 MB (was 3.01, +4 % for the sharper textures) | 120–310 ms | 102k |
| `phone` (Low, Medium) | 1.01 MB (was 0.98) | 86–210 ms | 28k |

Per file, desktop tier: house 0.51 MB, well 0.57, stump table 0.48, campfire 0.58,
log 0.56, barrel 0.28, torch 0.16. Phone tier: 0.05–0.19 MB each.

### Frame cost per preset (1184×864 viewport)

| preset | draw calls (v1) | triangles, all passes (v1) | near trees + impostors | grass tufts + flowers |
|---|---|---|---|---|
| Low | 71 (57–59) | 1.42M (1.28M) | 143 + 403 | 6 888 + 798 |
| Medium | 127 (108) | 3.28M (3.16M) | 253 + 1 047 | 11 808 + 1 198 |
| High | 193–199 (155–161) | 8.15M (5.9M) | 420 + 2 180 | 16 728 + 1 697 |
| Ultra | 196 (158) | 23.3M at 1.5× scale (14.0M) | 1 524 + 1 394 | 19 680 + 1 997 |

Where the v2 cost went:
- **Low, +12 draws:** pebbles and stones (1), 2 mushroom variants, fallen leaves, the birds, and the pond group (3) when it is on screen. The forage example costs 4 (mesh, outline, ring, glints); a real game shows a highlight only on what is near the player. Low turns butterflies, pollen and falling leaves off. Triangles rose 11 %.
- **High and Ultra:** the AO pass now draws the conifers and the canopy hulls. Before, the trees were simply missing from it, which was the bug. That plus the taller trees is most of the extra triangles. The extra draws are the same dressing, the life layer, and the AO hulls (one per oak and bush variant).
- Pebbles use a detail-1 icosphere (80 triangles). The first try used the boulder mesh (1 280) and cost 1.1M triangles.

The shots were rendered in headless Chrome with **SwiftShader (CPU)**, so the fps in
these shots (24–37) means nothing for real GPUs. The real check is on a phone: open
`slice.html?preset=auto` and read the HUD. The draw-call budget is the part that
carries over. Low is under 60 calls, which mid-range phones handle at 60 fps. Even the
triangle count is mostly shadow-pass repeats of grass and foliage: Low turns shadows off.

### Shots (`slice-shots/`)

v1:
- `golden_high.jpg`, `night_high.jpg`, `day_medium.jpg`: the game camera at each time of day
- `wide_high.jpg`: the whole area (pond, path, forest)
- `golden_low_phone.jpg`: the phone preset
- `golden_high_ui.jpg`: the page with its panels
- `sbs_golden.jpg`, `sbs_night.jpg`, `sbs_phone.jpg`: concept vs real-time, side by side

v2 (`slice-shots/v2/`):
- `game_{golden,night}_{low,high}.jpg`, `wide_{golden,night}_{low,high}.jpg`: both cameras, both times, both ends of the presets
- `before_after_*.jpg`: v1 left, v2 right
- `ang_oak.jpg`, `ang_ground.jpg`, `ang_outside.jpg`: the see-through check from three close angles
- `pond.jpg`: the water, reeds and lily pads
- `zones.jpg`: the plantable-zone overlay and the highlighted forage example

### Known gaps vs the concept

- v2 closed most of the v1 list: the trees are taller, bluer and airier with trunks showing, the rim and path are dressed, and the prop textures are sharpened.
- The hills don't show as a skyline from the game camera (see "Trees"). They read from `wide`, through the glades, and when orbiting.
- The concept's painted light shafts and soft depth haze between trees are not in. A cheap fog-volume card pass could add them later.
- The oak canopy cores are smooth icospheres. Close up (under a tree) they read as balls with leaves on them. From the game camera they read as leafy clumps.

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
