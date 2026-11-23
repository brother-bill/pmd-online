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

PROBE_RESULTS

## Stills

`docs/review/flat-pieces-3d/`, from the e2e build via the probe, at High:
`before-camp-day.png`, `before-camp-night.png`, `before-room.png` (main),
and `after-camp-day.png`, `after-camp-night.png`, `after-room.png` (this
branch).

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

VALIDATION
