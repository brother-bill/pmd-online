# 3D room fidelity pass: every home style, the yard shell and the lot view

Parent #4819, on top of the shared rig and grade. Ran in parallel with the
camp-wide pass (#4852), so this lane did not touch `camp-3d.config.ts`,
`scripts/probe-3d-look.cjs` or `docs/design/79-3d-look.md`. The doc 79 text
is at the end of this note, under "For doc 79".

## What was captured

`docs/review/3d-look/room-fidelity/probe-room-fidelity.cjs` is this pass's
own probe. It reuses the look probe's image measures through a read-only
`require`. It boots the built e2e app under SwiftShader at 960×540 and
stands each style that has a room at the tier where it first appears: the
house (tier 2; the hero houses share its style), the stone dome (tier 2)
and the tree hut (tier 3). The tent has no room (`homeRoomsByTier[0]` is
empty). Each room gets the same five pieces (crate, leafy plant, open chest,
a barrel in the window's patch, a lamp) with the leader beside the crate.
Each room is shot at High and Low, at day and night. The probe reads the
open floor, both standing walls and each piece as mean L and S, plus a
material audit: every textured mesh's texel density and its picture's mean
L and S.

- `before/results.json`, `after/results.json`: the numbers.
- `after/<style>-<preset>-<time>-before-after.jpg`: the pairs, before on the
  left. **The PR body carries the High set** (`*-high-*-before-after.jpg`).
- `before-lot/`: the friend-plot slot's tour (the lot view), Low, day and
  night.

**The yard shell is drawn by the camp, not the room.** On the Forest the
tour of plot 1's show home is drawn by `camp3d`, and `home3d` is never
mounted (`before-lot/results.json`, `drawnBy`). That matches
`camp-3d-default.spec.ts` and doc 79 §5. The editor's yard box is the
camp's view in editor mode too (doc 77 A5). Both are the camp lane's this
week (#4852), so this pass only captured them, at Low. At High under
SwiftShader one camp frame at 960×540 ran past the screenshot's 280 s
timeout. The yard-box shot was dropped: on the fresh save the editor did not
open on the yard. The probe's `yardbox` view now sets tier 2 first, but it
has not been run again. `Home3dRoom.buildYard` (the outdoor shell) has no
player path today. It was left alone.

## What the captures and the audit showed (weakest first)

1. **One warm wood for every style's dressing.** The beam, slab, lip,
   baseboard, bead, window frame, jambs and step were fixed browns
   (`HOME_3D.diorama`), whatever the style. In the stone dome that put
   saturated warm wood around pale sandstone and gray cobbles. It even
   disagreed with the dome's own right-hand wall and wall tops, which take
   the style's trim (`0x5c5a60`, gray).
2. **The dome's and the hut's surfaces stood far brighter than the models.**
   The audit's mean sRGB L of each picture: floors 145 (house), 182 (dome)
   and 174 (hut); walls 169, 206 and 166. The models' maps are 71 to 98.
   Under the one rig, tuned on the house's floor (doc 79 §7), the crate's
   L over the floor was 0.62 to 0.65 in the house but 0.46 to 0.52 in the
   dome and the hut. The pieces read cut out against those floors.
3. **The window was a frame laid on the wall.** The frame stood 0.05 out of
   a 0.12-thick wall, and the glass is flush on the face, so no depth showed
   at the opening (the dome crop shows it best).
4. **Floor variation on Low.** With no shadow map and no AO, the open
   floor's spread was a third of High's (sd 8 against 18 in the sampled
   windows), and the boards read as one sheet. **Not fixed**, see below.
5. **Texel density.** The surfaces are 48 texels a world unit (a 24 px
   tile a cell), and the models are 600 to 865 (the open chest 200). That is
   12 to 18 times finer. **Not fixed**: closing it needs new art (finer
   tiles or lower-detail model maps), which the brief rules out. The crisp
   sampler is still the right call for pixel-art tiles.

## What changed

| file | change |
|---|---|
| `home-3d-diorama.ts` | `home3dDressingColour`: the wood's HSL lightness kept, its hue and saturation moved as far as the style's trim stands from the house's (`BALANCE.homeInterior.styles`). The house's own trim returns the color unchanged. `buildHome3dDiorama` takes the style's trim (absent means the house's wood), and the wood batch tones every piece but the back door's leaf, panels and knob and the doormat (`BatchFinish.own`). The window's frame stands `window.reveal` out of the face; the cross bars stay by the glass. |
| `home-3d-room.ts` | Hands the style's trim to the dressing. A surface's picture is drawn at its `albedo` (`material.color.setScalar`) instead of white. |
| `home-3d-art.ts` | `Home3dSurfaceArt.albedo` (optional, absent means 1). |
| `home-3d-view.component.ts` | `artFor`: a style's own floor and wall take `HOME_3D.surfaces.styleAlbedo[style]`; a player's swatch is drawn at 1. |
| `home-3d.config.ts` | `surfaces.styleAlbedo` (house 1/1, dome 0.66/0.7, hut 0.72/1, tent 1/1), `diorama.window.reveal` 0.1, `maxGzipBytes` 172 → 173 KB with its history line, and the floor light's doc (see below). |
| `home-3d-surfaces.spec.ts` | The tone (house identity, dome gray at the same lightness, hut leaning to its bark), the house's dressing byte-identical and the dome's with no warm wood but the door and mat, the reveal's reach and the cross bars, a surface at its albedo and at 1 without one, and the albedo table's bounds. The frame test's bound reads `window.reveal`. |
| `home-3d-chunk.spec.ts` | 173 KB. |

## Behavior (decided)

- **The dressing's tone comes from the style's trim**, the palette the 2D
  room's strips and the 3D wall tops already wear, so no new color was
  invented. The house is the reference wood and is untouched. The dome's
  dressing goes to gray stone at the wood's lightness. The hut's leans a
  little yellower and less saturated, as its trim does. In the capture that
  reads as a lighter tan lip; worth a look at review. The back door's leaf,
  panels and knob stay wood and brass (a door is a door), and so does the
  coir mat.
- **Albedo only for a style's own surfaces.** A player's floor or wallpaper
  swatch is their choice and draws as it is. Each value is
  `(target / mean) ^ 2.2`, the dome's and the hut's floors brought to about
  L 150 and the dome's wall to about 175 (the house: 145 and 169). Measured
  after: the crate's L over the floor is 0.61 to 0.64 in all three styles,
  at both presets and both times (it was 0.46 to 0.52 in the dome and hut).
- **The reveal is 0.1**, inside the wall's 0.12. The reveal's inner faces
  already take the window's whole light (`frameLight`), so the opening now
  glows on its sides.
- **The floor light's `variation` stays at 0.1.** I tried 0.18. Measured
  block by block against the before build (house, Low, day, cell-sized
  blocks), the floor moved by 0.978 to 0.991, a 1.6% mean darkening and
  about 1% of modulation. The field is an `aoMap`, which takes down only
  the hemisphere fill, and the window's key carries most of a Low floor.
  A real fix puts the field in the direct light too (a diffuse factor in
  the crisp sampler), which touches the shared `crisp-surface.ts`. Left as
  a follow-up.
- **The after captures were taken on the build with 0.18**, the config was
  set back to 0.1 after, and the build was not repeated. That darkened the
  open floor by about 1.6% in the after shots: the house's floor ring reads
  141 → 138 there, which is that change and nothing else (the house's
  albedo is 1).

## Cost

- **Room chunk**: 176,087 B before, 176,329 B after (+242 B). It crossed
  the 172 KB cap (176,128 B), and there was no 242 B to trim on the room
  side without dropping a fix, so `HOME_3D.maxGzipBytes` is 173 KB, with a
  history line, as every earlier crossing was recorded.
- **Camp chunk**: 177,015 B → 177,021 B (+6 B, it carries a little of the
  room). That is under its 179,200 B cap and above the stale-step floor, so
  the cap was not re-recorded and `camp-3d.config.ts` is untouched.
- **Bench** (`results.json` → `bench`, house, dome and hut, three 3 s runs,
  Phaser parked, SwiftShader at 960×540 on a loaded box). Low: 20.7–26.3
  fps before, 20.6–28.7 after. Medium: 11.3–14.3 before, 10.5–14.0 after.
  Draw calls are unchanged (24 and 31). The ranges overlap, and nothing per
  pixel was added: the tone is per vertex at build, the albedo a material
  color, and the reveal moves the same boxes. On this box both presets sit
  below the 41 fps doc 79 recorded on a quieter run, before and after alike.

## Checks

From `apps/pmd-online`, on the final tree:

- `pnpm run test:dir src/app/features/home/view-3d/home`: 40 files, 894
  tests, green. The whole `view-3d` folder was green apart from
  `camp-3d-scene.spec.ts`'s "one draw a kind" test, which timed out at
  5.7 s under load and passed alone, and again in the full suite.
- `pnpm run test` (once): 1,689 files, 31,660 tests passed, 17 skipped,
  exit 0.
- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0, with 0 errors and the 142 existing warnings.
  The probe declares its browser and Node globals (`/* global */`), because
  `docs/**` is linted and `scripts/**/*.cjs` is ignored.
- `pnpm run lint:spelling`: clean.
- e2e, on this branch's e2e build (`CI=1 PMD_E2E_WORKERS=1`):
  `home-3d.spec.ts`, `home-back-room.spec.ts` and `home-friends.spec.ts`
  ran 19 passed and 1 not run. The run hit Playwright's suite timeout
  (459 s) before `home-friends`' one test. Run again, `home-friends.spec.ts`
  and `home-back-room.spec.ts` gave 3 passed. So every test of the three
  passed, none failed. That build has the floor light at 0.18 (see above),
  and no spec reads it.
- Chunks (the chunk specs' own bundles): room 176,329 B of 177,152 B, camp
  177,021 B of 179,200 B.

## For doc 79

### §14 The room's fidelity pass: the style's own material, its surfaces against the models, the window's depth

Added by automated job 7071 (2026-11-26), a sibling ticket of #4819. Every
home style that has a room (house, stone dome, tree hut) was captured at
High and Low, day and night, with a material audit of every textured mesh
(`docs/review/3d-look/room-fidelity/`). The yard shell and the lot view are
drawn by the camp on every camp ground (the friend-plot tour mounts
`camp3d`, never `home3d`). They were captured there and left to the camp's
pass.

**Found** (weakest first): one warm wood dressing for every style; the dome's
and the hut's surfaces painted lighter than the house's (floor mean sRGB L
182 and 174 against 145, the dome's wall 206 against 169), so the crate's
L over the floor fell from 0.63 (house) to about 0.5; a window frame laid on
the wall with no reveal; a Low floor with a third of High's spread; and
surfaces at 48 texels a unit beside models at 600 to 865.

**Fixed**:

- The dressing is toned to the style's trim (`home3dDressingColour`: the
  wood's lightness, the hue and saturation the trim stands at from the
  house's). The house is unchanged and the dome's dressing is stone.
- A style's own floor and wall take an albedo
  (`HOME_3D.surfaces.styleAlbedo`) that brings each picture's mean to about
  the house's. After, the crate's L over the floor is 0.61–0.64 in all three
  styles at both presets and both times.
- The window's frame stands a 0.1 reveal out of the 0.12 wall.

| style · preset · time | floor ring L | floor S | back wall L | crate L / floor L |
|---|---|---|---|---|
| house · High · day | 139.4 → 136.6 | 0.685 → 0.693 | 181.4 → 181.4 | 0.63 → 0.64 |
| house · Low · night | 98.6 → 95.1 | 0.545 → 0.548 | 150.7 → 150.7 | 0.64 → 0.67 |
| dome · High · day | 177.3 → 147.3 | 0.178 → 0.231 | 186.2 → 162.7 | 0.52 → 0.63 |
| dome · Low · night | 139.3 → 106.4 | 0.135 → 0.146 | 156.2 → 130.3 | 0.48 → 0.63 |
| hut · High · day | 170.8 → 146.1 | 0.624 → 0.699 | 147.9 → 147.9 | 0.48 → 0.62 |
| hut · Low · night | 129.5 → 103.0 | 0.527 → 0.567 | 120.5 → 120.5 | 0.47 → 0.62 |

The house's rows moved by the trial floor-light build only (about 1.6%,
see the handoff); its albedo is 1.

**Not fixed**: floor variation on Low (the floor light is an `aoMap`, and
raising it to 0.18 moved the floor by about 1%; it needs to reach the direct
light), and texel density (it needs new art). The room chunk went
176,087 B → 176,329 B, so its cap is 173 KB. Draw calls are unchanged, and
the Low and Medium bench ranges overlap before and after.
