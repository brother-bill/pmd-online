# 3D camp and room: floor and rug pictures lit and shadowed like their ground — #4720 fault 1

Owner, 2026-11-23: "the flat rugs and other pieces didn't seem to match the
lighting/color of the surroundings". A floor or rug picture
(`home3dPieceMesh`'s `floor` kind, drawn by `Home3dRoom` and `Camp3dProps`)
now takes the same grade, shadows and sampling as the ground it lies on, in
both views and at every preset.

## What was wrong (measured, then fixed)

Each suspect from planning was checked against the code and the probe:

| Suspect | Finding | Fix |
|---|---|---|
| Room: piece meshes never set `receiveShadow` | True: the key light's shadow fell on the boards round a rug and stopped at its edge | A floor piece receives shadows wherever its ground does (`home3dPieceMesh`), the room's yard grass excepted (it takes none, so neither do its rugs) |
| Room: the floor has an `aoMap`, the rug none | True: the floor's occlusion map also carries `home3dCellLight`'s per-cell light, so a rug by the back wall was brighter than the boards beside it | The floor's own map, on `uv1` (channel 1), read at the rug's place on the floor |
| Room: decal Nearest, no mips; floor crisp, mipmapped, anisotropic | True: the rug shimmered at the stage camera's grazing angle | `crispDecalSampling` / `crispDecalTexture` (`shared/lib/three/crisp-surface.ts`): the floor's own texel snap and `textureGrad`, on a premultiplied, mipmapped, anisotropic copy, alpha divided back out before three's cut |
| Camp: one flat plane at the height under its center | True: on a slope a rug floated on one side and sank on the other, and its normal was straight up where the ground's leaned, so the low sun lit the two differently | `campDecalRelief`: the rug is laid on the ground mesh's own grid lines, each vertex at the drawn ground's height (plus its lift) and with the mesh's own interpolated normal |
| Camp: `castShadows` made decals cast as well as receive | True: a rug 0.004 over the ground shadowed itself and the ground at its edge at golden hour and under the moon | Floor pieces receive and never cast (`castShadows` skips them; `drawBudget` −2 shadow at Full) |
| Camp: vertex-colored Lambert with grain and bump vs raw art under white | Not a fault: both are three's Lambert under the same lights (the look is lights and uniforms only, `camp-3d-look.ts`); the ground's vertex color is its albedo as the art is the rug's. The grain's bump only moves the desktop tiers' normal by a fraction, and the rug now takes the ground's mesh normal | None |

## Behavior (decided)

- **Shared builder.** All of it lives in `home3dPieceMesh` and the new
  `home3d-decal.ts`, so the room, the camp and the cursor's ghost draw a
  floor piece by one rule. A view passes what its ground is
  (`look.ground`: the camp's relief, the room floor's occlusion,
  `shadowed: false` for the room's yard grass) and its tier's sampling
  (`look.sampling`, a `Home3dDecalSampling`). The ghost passes neither: a
  flat plane, the same crisp filter at anisotropy 1. It is see-through and
  unlit, so the tier's anisotropy buys it nothing. The dev model viewer
  draws models only, never a floor picture, and is unchanged (its specs
  pass).
- **Anisotropy.** A rug's anisotropy is the room floor's rule in both views
  (`home3dSurfaceAnisotropy` over `home3dQualityOf`, `HOME_3D.surfaces.anisotropy`,
  under the GPU's cap). The camp ground has no map, so in the camp this is
  the one per-preset change, and it follows the same model tier as the
  ground's own detail (`campGroundDetail`).
- **Wall pictures** (ticket 5's) are untouched: same plane, the registry's
  own Nearest picture, no shadow map. A spec holds that.
- **Standing cards, boxes and models** are unchanged; in the camp they
  still cast.
- **The camp relief reads the heightfield** (`field.heightAt`, as every
  other yard piece already did), not `CampWorld.heightAt`. Inside the camp
  the two agree except where a biome's drop or river cut reaches into it,
  and no yard sits there.
- **Chunk cap:** the home 3D chunk measured 169,481 B gzip on main and
  170,586 B here, against a 169,984 B cap. `HOME_3D.maxGzipBytes` is 167 KB
  now, with the history line beside it, as for each feature before.
- **`rug_round` cannot go in a yard**: the editor refuses it outdoors. The
  camp probe and stills use `picnic_blanket` and `fiber_mat`, the other
  outdoor rug. The room uses `rug_round` and `painting_large` as asked.

## Probe

`scripts/probe-flat-pieces-3d.cjs` (header has the usage). It boots a built
e2e app under SwiftShader, places the pieces through the editor's own store,
and for each time of day and preset reads the mean luminance (Rec. 709,
sRGB as drawn) over the middle of each piece and over a ring half a cell
outside it. `ratio` is decal / ground; `vs ref` is that ratio over the same
piece's ratio at its reference in the same run (camp: day at High; room:
High). A picture lit as its ground holds `vs ref` near 1.

Reading the numbers:

- The renderer tone-maps with ACES, which is not linear, so even two
  surfaces lit identically drift a few percent in luminance ratio between
  day and night. The Low and software rows (no shadow map, no AO) show that
  floor; the rows with shadow maps should drift no more than they do.
- `fiber_mat` sits beside the camp's campfire, whose point light reaches
  its sample ring at night; the layout is the same before and after so the
  comparison holds, but `picnic_blanket` is the cleaner reading.
- Runs vary by a few percent (clouds and sway move between reads), so
  compare `vs ref` within a run, not raw ratios across runs.
- Ultra was not read: under SwiftShader on the fleet box it never drew its
  12 frames inside the probe's 5-minute wait (`PROBE_PRESETS` leaves it
  out). Auto is the software row under SwiftShader.

### The camp (yard on the forest plot, tier 2; reference: day at High)

Before is main's rendering with only the two probe hooks (`setPreset` on
`__pmdTestApi.camp3d` and `.home3d`); after is this branch. Both are e2e
builds read by the same probe, same layout, same camera.

| Piece | Time / preset | Before ratio | Before vs ref | After ratio | After vs ref |
|---|---|---|---|---|---|
| `picnic_blanket` | day/auto | 0.829 | 0.918 | 0.829 | 0.940 |
| `picnic_blanket` | golden/auto | 0.821 | 0.909 | 0.789 | 0.895 |
| `picnic_blanket` | night/auto | 0.810 | 0.897 | 0.779 | 0.883 |
| `picnic_blanket` | day/low | 0.829 | 0.918 | 0.829 | 0.940 |
| `picnic_blanket` | golden/low | 0.821 | 0.909 | 0.789 | 0.895 |
| `picnic_blanket` | night/low | 0.810 | 0.897 | 0.779 | 0.883 |
| `picnic_blanket` | day/medium | 0.855 | 0.947 | 0.873 | 0.990 |
| `picnic_blanket` | golden/medium | 0.749 | 0.829 | 0.777 | 0.881 |
| `picnic_blanket` | night/medium | 0.763 | 0.845 | 0.822 | 0.932 |
| `picnic_blanket` | day/high | 0.903 | 1.000 | 0.882 | 1.000 |
| `picnic_blanket` | golden/high | 0.756 | 0.837 | 0.784 | 0.889 |
| `picnic_blanket` | night/high | 0.770 | 0.853 | 0.824 | 0.934 |
| `fiber_mat` | day/auto | 1.162 | 1.003 | 1.229 | 0.969 |
| `fiber_mat` | golden/auto | 1.145 | 0.988 | 1.168 | 0.921 |
| `fiber_mat` | night/auto | 1.156 | 0.997 | 1.228 | 0.968 |
| `fiber_mat` | day/low | 1.162 | 1.003 | 1.229 | 0.969 |
| `fiber_mat` | golden/low | 1.145 | 0.988 | 1.168 | 0.921 |
| `fiber_mat` | night/low | 1.156 | 0.997 | 1.228 | 0.968 |
| `fiber_mat` | day/medium | 1.115 | 0.962 | 1.228 | 0.968 |
| `fiber_mat` | golden/medium | 1.029 | 0.888 | 1.149 | 0.906 |
| `fiber_mat` | night/medium | 1.068 | 0.921 | 1.169 | 0.922 |
| `fiber_mat` | day/high | 1.159 | 1.000 | 1.268 | 1.000 |
| `fiber_mat` | golden/high | 1.046 | 0.903 | 1.172 | 0.924 |
| `fiber_mat` | night/high | 1.075 | 0.928 | 1.185 | 0.935 |

How to read it, `picnic_blanket` first (the clean one):

- **Low and software** (no shadow map) are the tone-mapping floor: the
  blanket's `vs ref` falls to 0.909 / 0.897 (before) and 0.895 / 0.883
  (after) from day to golden to night, though it is lit exactly as its
  ground there in both builds.
- **Medium and High, before**: it fell further, to 0.829–0.853, 5 to 8
  points under that floor. That is the rug shadowing itself (it cast the
  sun's and the moon's shadow from 0.004 over the ground) on top of the
  ground's own grade.
- **Medium and High, after**: 0.881 / 0.889 at golden hour and 0.932 / 0.934
  at night: on the floor at golden hour, and above it at night. The night
  rows are the only ones lit by the campfire's point light as well (Medium
  and up only, ×2.2 at night, `CAMP_3D.fire`). The blanket and its ground
  now take the same lights, so what is left is the tone curve acting on a
  different mix of light, and the light's falloff across the sample ring.
- `fiber_mat` sits a cell from the fire, so its ring is half firelight; it
  moves the same way, less cleanly.
- The rug's raw ratio is a few percent higher after at most rows: its
  picture is now mipmapped and filtered in linear light instead of picked
  nearest, which reads a high-contrast picture a little brighter when it is
  minified.

### The room (`rug_round` on the floor; reference: High)

| Preset | Before: decal / ground / ratio / vs ref | After | After, leader moved away |
|---|---|---|---|
| auto | 110.4 / 136.9 / 0.807 / 1.028 | 117.4 / 136.9 / 0.858 / 1.055 | — |
| low | 110.4 / 136.9 / 0.807 / 1.028 | 117.4 / 136.9 / 0.858 / 1.055 | 117.4 / 139.6 / 0.841 / 1.024 |
| medium | 110.2 / 140.3 / 0.785 / 1.000 | 114.1 / 140.3 / 0.813 / 1.000 | 114.1 / 139 / 0.821 / 1.000 |
| high | 110.2 / 140.3 / 0.785 / 1.000 | 114.1 / 140.3 / 0.813 / 1.000 | 114.1 / 139 / 0.821 / 1.000 |
| ultra | 110.9 / 140 / 0.792 / 1.009 | 113.2 / 140 / 0.809 / 0.995 | — |

- Before, the rug took no shadow map, and the floor ring brightened from Low
  to Medium (136.9 → 140.3) where the rug did not. That step is the leader's
  contact blob (it stands beside the rug and its blob fades under a shadow
  map, `setShadowMapped`). With the leader moved away
  (`PROBE_ROOM_WALKER=168,104`) the ring holds at 139.6 / 139.0.
- After, with the leader away, the floor ring holds and the rug moves 2.4%
  between Low and Medium. Nothing in this room casts (only models do), so
  it is not a shadow: Low draws at render scale 0.75 and Medium at 1, and
  the rug, now mipmapped as the floor is, averages its red and cream rings
  over more texels at 0.75. The floor's own planks are sampled by the same
  rule but have too little contrast to show it. Before, Nearest sampling
  averaged nothing, and shimmered for it.
- The occlusion map and per-cell light now shade the rug as the boards
  round it: compare the stills, and `home-3d-decal.spec.ts` holds the
  mapping.


## Stills

`docs/review/flat-pieces-3d/`, from the e2e build via the probe, at High:
`before-camp-day.png`, `before-camp-night.png`, `before-room.png` (main),
and `after-camp-day.png`, `after-camp-night.png`, `after-room.png` (this
branch). The camera follows the leader, so the camp's framing shifts a
little between the two runs (the probe reads every piece through
`plotToClient`, so the numbers do not depend on it). The after camp stills
carry the e2e build's "Connection to the game servers is slow" banner: the
build's `/api` answers 405 by design (`e2e-serve.mjs`), and the banner sits
over the house, not the pieces.

## Specs

- `home/home-3d-decal.spec.ts` (new): in the room a rug receives the
  floor's shadows and casts none, is the floor's material class, is
  sampled by the floor's filters and anisotropy (and follows a new tier),
  reads the floor's own occlusion map at its own place on the floor, frees
  only its own copy; in the yard it takes no shadow map, as the grass; the
  wall picture is unchanged; the ghost samples by the same rule; the
  patched program keeps three's Lambert lighting chunks; the draped
  geometry follows a relief's lines, heights and normals, mirrored too; the
  anisotropy rule per preset, software row included.
- `camp/camp-3d-decal.spec.ts` (new): `campDecalRelief` against a real
  `buildCampGround` mesh (heights and normals at every inside vertex, and
  between them), `camp3dYardPieces` centers on the drawn ground, and a
  `Camp3dProps` rug on the test field's ramp lies at its lift everywhere
  with the ground's normals, receives, casts none, is crisp-sampled and
  follows `setSurfaceAnisotropy`.
- `camp/camp-3d-scene.spec.ts`: "floor pieces at every preset": at Low,
  Medium, High, Ultra and software a rug takes the shadow map exactly when
  the ground does, never casts, keeps the ground's light model, and only its
  anisotropy follows the tier.
- Updated: `home-3d-strip.spec.ts` (a floor strip's frames are sampled
  copies, freed with it), `home-3d-surfaces.spec.ts` (`surfaceSampling()`
  reports the decals), `home-3d-chunk.spec.ts` (167 KB), the camp's
  `drawBudget` (−2 shadow).

## Validation

From `apps/pmd-online/`, on this branch:

- `pnpm run test:dir src/app/features/home/view-3d`: 77 files, 1,548 tests passed.
- `pnpm run test:dir src/app/features/dev-tools/lib/model-viewer`: 3 files, 40 tests passed.
- `pnpm run test` (once, at the end of the code changes): 1,635 files,
  29,102 passed, 17 skipped, exit 0, the combat goldens included.
- `pnpm run lint`: 0 errors (142 warnings, none in a file this touches).
- `pnpm run typecheck`: exit 0.
- `pnpm run lint:spelling`: run after this note was written, clean.
- No e2e spec was added or changed. The probe is a script, not a spec, and
  ran against the e2e build of main (with the two probe hooks) and of this
  branch, under SwiftShader. Ultra was not read in the camp (see above); the
  room read every preset.
