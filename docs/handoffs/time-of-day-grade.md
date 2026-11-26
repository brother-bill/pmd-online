# One time-of-day grade on every 3D surface — #4819 (grade ticket)

The time of day is now a grade in the tone curve. Three's
`CustomToneMapping` is the rig's ACES followed by a per-row tint,
saturation and lift (`shared/lib/three/stage-grade.ts`), so every program
that includes `tonemapping_fragment` takes it: lit and unlit, the sky,
the sprites, the particles and the glows, on Low (no post chain) and
through the chain's `OutputPass` at High and Ultra. Doc 79 §13 has the
design and the numbers. The before/after captures are in
`docs/review/3d-look/grade/`; the High set goes in the PR body.

Base: `a264f9034`.

## What changed

| file | change |
|---|---|
| `shared/lib/three/stage-grade.ts` (new) | `installStageGrade` (the graded curve into `tonemapping_pars_fragment`, the `pmdGrade` uniform onto every `ShaderLib` entry), `STAGE_GRADE` (the one value), `stageGradeUniforms()` for a `ShaderMaterial`, `gradeMaterial` / `stageGradeDefines` (`PMD_GRADE_NO_CURVE`, `PMD_GRADE_ADDITIVE`), `setStageGrade`, and `gradeColour`, the CPU twin. |
| `shared/lib/three/stage-look.ts` | `StageLightRow.grade` (optional), `StageLightRig.grade` blended with the rows, `blendStageGrade` / `stageGradeOf`. `applyTo` sets `CustomToneMapping`; the new `applyGrade` writes the exposure and the grade before every draw and leaves the curve alone. |
| `shared/lib/three/card-lighting.ts` | `acesFilmic(colour, exposure, grade?, out?)` ends in the grade. The `out` argument moved to fourth (no caller passed it). |
| `shared/lib/three/stage-post.ts` | The `OutputPass` carries the grade's uniform. |
| `pmd-billboard.ts`, `particle-flipbook.ts` | The grade's uniform beside their own. |
| `camp-3d.config.ts`, `camp-biome.config.ts` | Every row's `grade`; `actorTint` gone. |
| `camp-3d-look.ts`, `camp-3d-scene.ts` | The row's grade to the rig; `actorTint` and the scene's `tint` gone; `applyGrade` before every draw. |
| camp shaders | Sky, water, falls and smoke take the uniform (they already had the chunk). Snow, flames and piece flames: the chunk and `PMD_GRADE_NO_CURVE`. Embers and the light column: the chunk, `PMD_GRADE_NO_CURVE` and `PMD_GRADE_ADDITIVE` (the column is tone-mapped now, so the define applies). The snow's `setTint` is gone. |
| `home-3d.config.ts`, `home-3d-scene.ts` | `HOME_3D.lighting.grade` (day, dusk, night) by `home3dGradeBlend(hour)`. The room's `tint` is gone; `lighting()` reports `grade` in its place. |
| room shaders | The house sheet takes the uniform; the shaft takes the chunk with both defines; the sun patch, door spill and lamp glows are additive (`gradeMaterial`), and the room's glow, kept off ACES, takes `PMD_GRADE_NO_CURVE` too. |
| `model-viewer-stage.ts` | `applyGrade` each draw (it stands on the camp's rows). |
| `look-switches.ts` | `toneCurve: aces` is now the grade switched off; doc only. |
| specs | New `stage-grade.spec.ts` (the chunk, the shared uniform, identity at zero, the hue-only tint, saturation, lift, blend commutation, the rig) and `camp-3d-grade.spec.ts` (every biome row, and the snow, fire, embers, smoke and light column take it). The camp scene and the room each walk every `ShaderMaterial` they draw. `card-model-shading.spec.ts` passes each rig's grade (the room at every hour) and holds 0.8–1.25. `camp-3d-look.spec.ts`'s night floor reads the graded curve; its recorded fixture lost `actorTint` and nothing else. |

## Behavior (decided)

- **Mechanism.** Global by nature: `ShaderChunk` and `ShaderLib` are one
  per page, and so is the uniform. Each member is its offset from none,
  so a program that never got it draws plain ACES, never black. The view
  that draws writes it before each draw. The lake and the Colosseum stay
  on plain ACES and never call it.
- **A tint is a hue.** It is held to luminance 1, so the rows' exposure
  stays the brightness and the night's floor stays a property of the
  lights.
- **Grade values.** Day near neutral; golden hour warm with warm blacks
  and a little richer (saturation 1.00–1.06); the night a little cool,
  grayer (0.84–0.90), with a lift no brighter than golden hour's. The
  room is milder at night (0.92), because the lamps carry it. The first
  values were stronger and moved the ground's saturation by 0.14; the
  shipped ones are about half of that.
- **Unlit layers authored in display values** (snow, flames, embers,
  light column, shaft, the room's glow) take the grade without ACES on
  Low, as they took no curve before. At High the chain still runs ACES
  over them, as it always did.
- **Additive layers** drop the lift's offset (it would add once per
  layer).
- **Kept out of the grade**: the hover outline, the editor's cursor, the
  dig target and the exit wash (UI and wayfinding marks), and the chain's
  restore pass (the backdrop). The exit's beacon is a light column, so it
  takes the grade.
- **The yard's town tint on the unlit sign and house stays**: it is
  their light, not a grade.
- **The room's mood no longer tints its ambience, sparkles and emotes.**
  The ticket names the room's `tint` as a duplicate of the grade; the mood
  still reaches the room through its lights.

## Checks

From `apps/pmd-online`, on the final commit's source:

- `pnpm run test:dir src/app/shared/lib/three`: 29 files, 333 tests, green.
- `pnpm run test:dir src/app/features/home/view-3d`: 91 files, 2,120 tests, green.
- `pnpm run lint` and `pnpm exec eslint . --no-cache` (the latter needs
  `NODE_OPTIONS=--max-old-space-size=6144`, or it dies of Node's default
  2 GiB heap): 0 errors, 142 warnings, none in a file this ticket touched.
- `pnpm run typecheck`: clean.
- `pnpm run test` (once): 1,688 of 1,689 files green; the one red file was
  `model-viewer-stage.spec.ts`, two assertions still expecting plain ACES
  where the viewer now sets the graded curve. Fixed, and that folder re-run
  green (3 files, 50 tests). An earlier full run beside the look probe also
  failed `colosseum-sim.spec.ts` and `zone-ambience-budget.spec.ts` on time
  under load; neither recurred on the quiet run.
- e2e on the branch's e2e build: `camp-3d-default.spec.ts` (6) and
  `home-3d.spec.ts` (17), 23 passed, the sign's day/night luminance
  included. (In an earlier session the arrival test failed once on a cold
  asset cache, the curtain lifting on the 2D camp with no WebGL or shader
  error in the console, and passed on the re-run.)
- Bench: `docs/review/3d-look/grade/bench.json`, the room at Low and Medium,
  before and after alternated twice: within this box's noise, Low above
  Auto's 38 fps step-down.
- `pnpm run lint:spelling`: clean.

## Notes for the next ticket

- The camp's framing in the look probe changed between runs on the same
  build (cellPx 31.9 at 02:00, 34.5 at 03:00 and 05:00, the camera
  turned): something in the camp's arrival reads the wall clock. Both
  builds were captured back to back for the committed camp pairs. Worth a
  look before the next long probe run.
- The look probe's camp at High is about 4 minutes a capture under
  SwiftShader, and a CPU-heavy job beside it (a cold typecheck) pushes a
  screenshot past its 280 s timeout. Run it alone.
- The camp's Medium bench under SwiftShader draws one call at 0–3 fps on
  `main` too.
