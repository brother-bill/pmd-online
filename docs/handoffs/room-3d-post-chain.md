# The camp's post chain, shared: AO in the 3D room at High and Ultra

Parent #4819. The measurement is in doc 79 §12. Doc 79 §4 had called the
missing room AO "minor" without measuring the room, so it did not show that
it is not a cause, and this job built it rather than closing.

## What changed

- `src/app/shared/lib/three/stage-post.ts` (+ spec): `createStagePost`, the
  camp's chain moved here with its numbers passed in (`StagePostNumbers`).
  It also takes `hiddenFromAo`, `afterScene` (one pass of the view's own
  after the scene's) and `afterOutput` (layers drawn after the output pass
  as a straight render draws them, with the scene's depth and backdrop
  written back first).
- `camp-3d-post.ts`: the shared chain at `CAMP_3D.post`, with its height
  mist as `afterScene`. Its spec is unchanged and green, and the camp
  chunk measures 176,163 B before and after.
- The room (`home-3d-scene.ts`, `home-3d-room.ts`, `home-3d-diorama.ts`,
  `home-3d-view.component.ts`): `loadPost` (the view's dynamic import),
  asked for at the first draw and by a new setting. It draws through the
  chain where `home3dPostWanted` (AO on), at `HOME_3D.post`. The room and
  the scene each split what they name into `hiddenFromAo` (cards, decals,
  billboards, window glass and caster) and `afterOutput` (blobs, garden
  marks, veils, shaft, patch, spill, lamp glow, effects, cursor, hover
  rings).
- `three-stage.ts`: a `render` seam (the owner's render after `draw`).
- `home-3d-probe.ts`: doc 79's `ambientOcclusion` switch now reaches the
  room's AO pass.
- Both chunk specs hold `stage-post.ts` and every `postprocessing/` addon
  out of their chunks. The room's chunk went from 174,791 B to 175,314 B
  (cap 176,128 B). No cap was raised.
- Captures and bench: `docs/review/3d-look/room-post/`. The PR body
  carries `house-high-day-before-after.jpg` (and the night one).

## Behavior (decided)

- **The room's blended layers sit the chain out.** The chain blends in
  linear light and tone-maps after. A first build without `afterOutput`
  dimmed the window's shaft and patch, darkened the crate under it by 11%,
  weakened the contact blobs, turned the void behind the cutaway black and
  put the gold UI marks through ACES. With `afterOutput`, the High frame
  with AO switched off matches `main` pixel for pixel (no channel off by
  more than 2), so AO is the only change a player sees.
- **No MSAA in the room's chain** (`HOME_3D.post.msaaSamples` 0). The
  room's canvas never had any, and with 4 samples the resolved depth put
  the crate in front of the shaft that falls on it.
- **Room AO numbers**: radius 0.35, distance exponent 1.5, thickness 0.6,
  scale 1, 16 samples, blend 0.7. The camp's bloom row.
- **Medium stays drawn straight**, and the chain runs only where AO is on.
  See "Open question" below: the brief points both ways.

## Open question (asked at the checkpoint)

The brief says the room uses the chain "wherever the preset has
`ambientOcclusion` or `bloom`", and also that "Low and Medium never
download them". Medium has `bloom: true` (the camp already loads the chain
at Medium). This job ships the AO-only rule, `home3dPostWanted`, which is
one line to flip. At Medium the room's lamps glow rather than cast, so
nothing in the room clears the bloom threshold, and the chain would cost a
phone-tier device for nothing visible.

## Checks

- `pnpm run test:dir src/app/shared/lib/three`: 28 files, 323 tests, passed.
- `pnpm run test:dir src/app/features/home/view-3d`: 89 files, 2,102 tests,
  passed, both chunk specs included.
- `pnpm run lint`: exit 0, 0 errors, the 142 existing warnings (none in a
  touched file). `pnpm exec eslint --no-cache` over `shared/lib/three`,
  `features/home/view-3d` and every `three-stage` importer: clean.
- `pnpm run typecheck`: exit 0.
- `pnpm run test`: 1,682 files, 31,602 tests passed, 17 skipped, exit 0.
  It started just before `msaaSamples` went from 4 to 0, and no spec
  reads that value. Both `test:dir` runs above were repeated on the final
  tree and passed.
- Captures and bench: under SwiftShader on the fleet box (no GPU). The
  High bench fell from 12.7–21.7 fps to 2.3–8.7 fps there (GTAO is
  per-pixel work), against 0.7–1.0 for the camp at High on the same box.
  Auto never picks High on a software rasterizer. A GPU bench is still
  owed.
- No e2e spec was added or changed.
