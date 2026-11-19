# Home room 3D surfaces: floor and wall detail

2026-11-19. The home room's 3D floor and walls now read with depth. No new
art files were added: the change is in sampling, occlusion, per-cell light,
trim, and the window's light on the frame and the lip. The design record is
doc 58 §1.10.

## Cost: texture memory and draws, before and after

A 12×8 room in the house style (`Floor_Home_House` 24×24, `Wall_Home_House`
24×48), measured over the room's scene graph. Draws are counted per visible
material group, as the walk-budget spec counts them. GPU bytes are counted
once per source and sampler state, mip chains included, at 4 bytes a texel
for RGBA and 1 for R8. `home-3d-surfaces.spec.ts` pins both numbers:
14 calls exactly, and at most 24 KB.

**Light tier**

| | Before | After |
|---|---|---|
| Shell draws | 15 | 14 |
| Shell textures | 11,136 B (4 textures) | 23,742 B (6 textures) |
| Surfaces' anisotropy | none (Nearest) | 2, mipmapped |

**Full tier**

| | Before | After |
|---|---|---|
| Shell draws | 15 | 14 |
| Shell textures | 11,136 B (4 textures) | 23,742 B (6 textures) |
| Surfaces' anisotropy | none (Nearest) | 8, mipmapped |

- Before: floor 2,304, wall 4,608, the painted shade's alpha ramp 128, the
  sun patch 4,096.
- After: floor 3,064, wall 6,136, the floor's occlusion 7,162, the back
  wall's 2,050, the left wall's 1,234, the sun patch 4,096.
- The one draw saved is the painted corner shade, a transparent overlay.
  The occlusion lives in the surfaces' own materials now.
- Outside the shell, unchanged: the contact shadows (+1 draw on both
  tiers) and, on Light, the lamps' glow (+1 when a lamp is lit).
- The walk budget assertion in `home-3d-scene.spec.ts` tightens from
  pieces + 18 to pieces + 16 + actors.

## What changed

- `shared/lib/three/crisp-surface.ts` (new):
  - `crispSurfaceTexture` makes a map Linear, mipmapped and anisotropic.
  - `crispSurfaceSampling` patches the map sample in the Lambert program.
    Close up it snaps to the texel centre with a one-pixel seam (the
    cards' `crispTexelPosition` rule). Far off it samples hardware-filtered
    through `textureGrad`.
  - Why: three.js gives no anisotropy to a map whose `magFilter` is
    Nearest.
  - `patchProgram` in `card-lighting.ts` is exported for it.
- `features/home/view-3d/home/home-3d-surfaces.ts` (new): the floor's and
  the two wall faces' occlusion maps. Each is soft corner shade times, on
  the floor, a per-cell light from a fixed `mulberry32` stream. Pure, with
  `home3dOcclusionAt` for specs.
- `home-3d-room.ts`:
  - The floor and both papered faces get a crisp-sampled material with
    their own `aoMap`, which the room frees on dispose.
  - The repeats are made with the surfaces' anisotropy.
  - New: `setSurfaceAnisotropy` and `surfaceSampling()`.
- `home-3d-scene.ts`:
  - Reads the GPU's anisotropy cap once (1 when the renderer gives none).
  - Hands the room `HOME_3D.surfaces.anisotropy[tier]`, within that cap,
    on build and on every `setQuality`.
- `home-3d-diorama.ts`:
  - The painted shade strips and their texture are gone.
  - New trim: a capped baseboard along both standing walls and a bead
    moulding under the beam.
  - Trim shading by face normal (`home3dTrimShade`).
  - A `windowLight` vertex share and a `pmdWindowLight` emissive term in
    the wood's one program, set by `setDaylight`.
- `shared/config/home-3d.config.ts`:
  - New: `surfaces`, `diorama.baseboard`, `diorama.bead`,
    `diorama.trimShade` and `diorama.window.frameLight`.
  - Removed: `diorama.shadeReach` and `diorama.shadeAlpha`.

## Behaviour (decided)

- **Anisotropy: 8 on Full, 2 on Light**, both capped by the GPU. Both
  tiers are mipmapped, so Light gets shimmer-free floors too. The lower
  cap is for the software floor, which pays per sample.
- **Magnification stays square.** The map's own filter is Linear, but the
  program never shows a bilinear blur inside a texel. The only blend is
  one screen pixel at a texel seam, the same anti-aliasing the cards have
  had since #1534.
- **The corner shade is an `aoMap`, so it darkens only indirect light.**
  The window's shaft, the key and a lamp still light the corner. The
  strengths (0.55 at a standing wall, 0.45 up a wall face) were chosen to
  match the old painted strip's darkness under the indoor rig, where
  ambient is about 60% of a floor texel's light. The new shade is also on
  the wall faces, in the inside corner and under the beam, which the strip
  never covered.
- **The per-cell light only darkens, by up to 10%, and only indirect
  light**, so the strongest cell-to-cell step is about 6% of a texel.
  Steps fall only on cell edges, the editor's grid.
- **"Lit by the room light" for the window frame and the lip** is read as
  the window's light from the home light ticket. Both were already Lambert
  and lit by the mood ambient, the key with its moon rim and the lamps.
  What they lacked was the hour's sun or moon through the window. The
  frame's reveal, the sill and the cross bars take all of it, the frame's
  room face 0.3, and the lip's room side and top 0.22.
- **Rug and floor decals are not shaded by the floor's occlusion.** They
  are their own meshes. A rug laid against a wall reads a little lighter
  than the boards beside it. The old overlay darkened them. If that reads
  wrong, give decals the floor's `aoMap` through a UV from their world
  position.

## Not verified

- No GPU render was made. No browser exists in this box, and a fleet job
  may not run Playwright. The program patches are checked by running their
  `onBeforeCompile` over three's own Lambert source in a spec, but no GLSL
  compiler checked them. `textureGrad`, `textureSize` and `fwidth` are
  GLSL ES 3.00 built-ins, and three r185 is WebGL 2 only.
- The look itself has not been tuned against a screenshot. The strengths
  above are from the arithmetic of the indoor rig. A playtest on the dev
  server (`ng serve --port 4201`, a room in 3D, both tiers through the
  video settings) is the check.
