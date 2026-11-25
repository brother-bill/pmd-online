# 3D models answer the light as the surfaces do: one material rule at load — #4819

Every glTF model `PmdModelLibrary` loads is now matte, as the room's shell,
the camp's ground and the cards are. `matteModel` runs beside `smoothModel`
and clamps every `MeshStandardMaterial` to `STAGE_MODEL_MATERIAL`
(`shared/lib/three/stage-look.ts`): metalness 0 and roughness 1. A row can
opt out with `ModelRow.metal`, and no row does. The rig gets **no**
environment, on purpose (below). Doc 79 §8 has the decision and the numbers.
The captures are in `docs/review/3d-look/model-rule/`, and the High pair goes
in the PR body.

Base: `2c48776d4`.

## What changed

| file | change |
|---|---|
| `shared/lib/three/stage-look.ts` | `StageModelMaterial` and `STAGE_MODEL_MATERIAL` (`maxMetalness: 0`, `minRoughness: 1`), with the reason there is no environment. |
| `shared/lib/three/pmd-model-library.ts` | `matteModel(root, rule?)`: clamps the factors, drops a metalness map at a cap of 0 and a roughness map under a floor, and frees a dropped map no slot still holds. `file()` calls it after `smoothModel` and before the grade, unless `row.metal` is set. |
| `shared/config/model-registry.ts` | `ModelRow.metal?: boolean`, the opt-out, documented. No row sets it. |
| `shared/lib/three/look-switches.ts` | Comment only: `modelMaterials = dielectric` is a no-op now. |
| `scripts/probe-3d-look.cjs` | `PROBE_CAMP_TIMES` (this run took day and night). |
| `docs/design/79-3d-look.md` | §8. |
| `docs/review/3d-look/model-materials.md` | The intro now says the library applies the audit's "matte" rule since 2026-11-25, and that the census is of the files as authored. |
| specs | `card-model-shading.spec.ts`: a real `MeshStandardMaterial` at the audit's factors (0, 0.9), through `matteModel`, shaded with three r185's physical model term for term (Lambert diffuse, plus `BRDF_GGX_Multiscatter` from each key, with the DFG terms integrated numerically, and no indirect specular). It holds the same 0.8–1.25 card bound at every camp row and stop and both home rows. A second test checks that the rule never moves the model away from the Lambert one. `pmd-model-library.spec.ts`: the clamp, `sudowoodo_stand`'s packed map, a shared map kept, any rule, and the opt-out. `lakeside-dressing.spec.ts`: a jetty through a real library, then `lakeModelLook`. `model-viewer-stage.spec.ts`: the viewer shows the yard copy and the room fit matte. |

## Behavior (decided)

- **The rule is the clamp, with no environment.** The ticket allowed either or
  both. In three r185 a hemisphere fill already reaches a Standard material's
  diffuse exactly as it reaches a Lambert one, so the models already get the
  fill the surfaces get. A `scene.environment` also reaches Lambert and Phong
  in r185, so it would add a second fill to every surface rather than a
  missing share to the models. The spec measures the highlight at 1–3% of a
  round model's brightness. Metal is the one case that needs an environment,
  and the audit found no model that is really metal.
- **The numbers are matte, not "close to the files"**: metalness 0, roughness 1.
  This is the audit's "matte, like the surfaces" rule, the only material rule
  it recommends.
- **A packed metal-rough map is dropped**, not kept under the clamp. Under a
  roughness floor of 1 the map could only lower the factor.
  `sudowoodo_stand`'s map only restated the same values.
- **The opt-out is a boolean `metal` on the row.** No row sets it. A metal row
  with no environment draws dark, as the field's comment says.
- **The lake**: the rule runs in the library and `lakeModelLook` runs after
  it. The lake's pass changes colors and textures only, so the matte factors
  stand under its pixels-in, pixels-out pipeline.

## What the captures say

`docs/review/3d-look/model-rule/`, before on the left. The before build is
this branch with the `matteModel` call taken out. The pairs are room
(`house-*`), camp (`camp-*`, day and night) and lake (`lake-*`, night by the
real clock), each at High and Low. **The High pairs for the PR body** are
`house-high-day-before-after.jpg`, `camp-high-day-before-after.jpg`,
`camp-high-night-before-after.jpg` and `lake-high-before-after.jpg`.

- Room: each piece's L moved by 0.1 or less, and the spread is unchanged.
  The rule touched 1.4–1.8% of the frame, by at most 3–4 levels.
- Camp: each piece's L moved by 0.5 or less, and the spread by 0.010 or
  less. The camp's High frames and the lake's differ more than that, but
  only from water, sway and wildlife caught at another moment.
- Lake: the jetty reads the same, and the color pipeline holds.

The rule closes doc 79's rank 5 and changes almost nothing on screen, as the
audit and the spec predicted. The "one space" spread stays with the tone
curve's toe, the fill and the albedo (#4820).

## Verification

- `pnpm run test:dir` over `src/app/shared/lib/three`,
  `src/app/features/home/view-3d`, `src/app/features/fishing/view-3d` and
  `src/app/features/dev-tools/lib/model-viewer`: 129 files and 2,479 tests
  green. The room, camp and lake chunk specs are among them.
- `pnpm run test` (once): 1,671 files green (31,420 tests, 17 skipped).
- `pnpm run typecheck`: clean. `pnpm run lint`: exit 0.
  `pnpm exec eslint . --no-cache`: 0 errors. Its 142 warnings are all in
  files this change did not touch.
- `pnpm run lint:spelling`: clean after this note was written.
- The fleet e2e guard over `fishing-3d.spec.ts` and `camp-3d-default.spec.ts`
  was **not run**. The owner asked for this job to end once lint,
  typecheck, the folders' tests, one full unit run and the captures were
  done, to keep tonight's deploy window. Both specs are unproven on this
  branch.
- Captures: the before and after builds (`pnpm run e2e:build`), both served
  by `scripts/e2e-serve.mjs`, through the two capture scripts above.

## Notes for the next agent

- `apps/pmd-online` is a submodule: commit from inside it.
- A camp capture at High takes about 4 minutes under SwiftShader at
  640×360, so run the probe on an idle box. Beside a typecheck its
  screenshot ran past the probe's 280 s bound.
- Chunk headroom after this change: the room is 16 B under its cap
  (176,112 of 176,128 B) and the camp 257 B under (178,943 of 179,200 B).
  The next change to either will likely cross its cap.
- Not run here, on the owner's instruction to keep to the deploy window: the
  fleet e2e guard over `fishing-3d.spec.ts` and `camp-3d-default.spec.ts`.
  The rule changes material factors only (no DOM, input or layout), but
  neither spec has been run on this branch.
