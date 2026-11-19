# Flowers sway in 3D: each head leans in the camp's wind

Item 10 of `2026-11-18-3d-parity-audit.md`. The 2D beds have swayed
since #1525. Now the camp's flower models sway too.

## What landed

| File | What |
|---|---|
| `features/home/view-3d/camp/camp-3d-flower-sway.ts` (new) | `CampFlowerSway`. Every `FLOWER_HEAD_NODE` of a dressed flower model leans about its own pivot, on top of its posed rotation. A model with no head (the shared sprout) is sheared whole about its feet. A still look (a seed, a wilt) is never added. |
| `features/home/lib/flower-sway.ts` (new) | The pure numbers: the seeded motion per head (`flowerHeadSway`), the share per stage (`flowerSwayShare`), the span a head swings over (`flowerSwaySpan`), the lean now (`flowerLean`), the camp's gust on the CPU (`campWindGust`), the sprout's shear, and the fit rule (`flowerSwayFaults`, `sproutSwayFaults`, `widestLeanRange`). |
| `features/home/config/flower-sway.config.ts` (new) | `FLOWER_SWAY` (the 2D tempo from `BALANCE.plantSway.flower.periodMs`; 3 to 6 degrees per head; a bud at 0.5, a sprout at 0.6; a 0.25 flutter) and `FLOWER_LEAN_ROWS`, the per-head ranges (below). |
| `features/home/lib/flower-strip-sway.ts` | `flowerSwaySeed(instanceId)`: the 2D bed's seed, now the one seed both views read. |
| `features/home/config/camp-3d.config.ts`, `camp-3d-materials.ts` | `CAMP_3D.wind.gust`: the foliage shader's gust numbers, written into its GLSL from there. The flowers read the same numbers through `campWindGust`. The shader text is unchanged, and `camp-3d-materials.spec.ts` pins the line. |
| `camp-3d-props.ts`, `camp-3d-scene.ts` | The props add each flower model after `dressFlowerModel` and drop it when it is taken down or replaced (a tier reload). The scene steps them every frame on its `uTime` and `uWind`, and also steps the old props while a restaged yard loads. |
| `scripts/measure-flower-models.ts`, `config/flower-model-bounds.generated.ts` | Each head now also stores its (x, y) convex hull (`xy`), and the sprout is measured whole (`FLOWER_SPROUT_BOUNDS`). The script prints any head whose lean row differs from the widest range allowed. It was rerun with `--write` on 2026-11-19. Every bloom file had the same byte count as on 2026-11-18, and the only diff is the new `xy` rows, the sprout and the date. |
| Specs | `config/flower-sway.config.spec.ts`: every species at both ends of every head's swing, bloom and bud, over the stored hulls. Each row is the widest range the rule allows, and the sprout fits its cell. `lib/flower-sway.spec.ts` covers the math. `camp-3d-flower-sway.spec.ts` covers the node turns, a bud's pose kept, the wilt and the seed held, Reduce Motion, the sprout's shear and determinism. `camp-3d-props.spec.ts` covers the props hookup. |

## How a head moves

`lean = W · (mid + half · s)`, in degrees about the head's Z axis through
its pivot (three's `rotateZ`; a positive lean tips the top toward -X):

- `s = 0.75 sin(2πt/P + φ) + 0.25 sin(2.3(2πt/P + φ) + 1.7φ)`, held to
  -1..1. Each head draws its own `P` (1.7 to 3.1 s), `φ` and swing `A`
  (3 to 6 degrees) from `mixSeed(flowerSwaySeed(instanceId), index)`. The
  index is the head's place in the model, every cell's plant in turn. So
  the owner and a visitor see the same bed sway the same way, and no two
  heads are in step.
- `[mid ± half]` is the head's span: its lean range cut to ±`A · share`,
  where share is 1 for a bloom, 0.5 for a bud and 0.6 for a sprout. The
  span always includes 0.
- `W = uWind × gust`. The gust is the foliage shader's
  `0.65 + 0.35 sin(0.55t + 0.06x + 0.04z)` at the bed's world position, so
  the gust that bends the grass and the trees bends the flowers with it.
  `uWind` is 0 under Reduce Motion: every head goes back exactly to its
  pose, then the step does nothing until the wind returns.

## Behavior (decided)

- **CPU node rotation, not a vertex shader.**
  - A head is already a node at its pivot, and its `center` is its child.
    The `center` wears the plant's shared `stem` material, so a shader
    patch on `petals` and `stem` would bend the stem unless the stem got
    a per-vertex weight. The files have no such weight.
  - A shader patch would also need its own depth and shadow materials, and
    it would have no instance id to seed from. It would have to seed from
    world position instead, which the brief ruled out.
  - Three recomputes every node's matrix every frame anyway (nothing in
    the camp sets `matrixAutoUpdate` off). So the sway adds one quaternion
    write per head, and the shadow map and every tier follow it with no
    extra draw call.
- **Cost, measured.**
  - Worst case: the largest tier's 12 yard slots, each a 2x2 bed of
    four-headed pansies. That is 192 head nodes, the most any garden can
    hold.
  - `CampFlowerSway.step` took 30 to 32 µs a frame on the fleet box (V8 in
    vitest, 4-CPU quota, three runs of 5,000 frames). three's own
    `updateMatrixWorld` over those same flowers took 39 to 43 µs, and it
    runs with or without the sway. Under Reduce Motion the step costs
    0.03 µs.
  - On the phone tier: no draw calls, no shader variants, no GPU work and
    no memory beyond one small record per head. A phone CPU runs 3 to 5
    times slower than this box, so about 0.1 to 0.15 ms of a 16.7 ms
    frame. A real phone was not measured.
  - A shader patch would cost no CPU, but it adds a compiled variant per
    patched material, the depth variants, and the problems above.
- **One plane: across X only.** The camera looks along -Z, so a lean
  across X is the one it sees. A lean toward Z does not fit the cell:
  forward-facing heads already reach the cell's front and back edges. At
  a 2 degree lean in any direction, eight species left the cell (measured
  on the real vertices).
- **A head touching the cell's side swings from rest inward and back.**
  Ten heads cannot take the full ±6 without a petal leaving the cell.
  Their ranges (`FLOWER_LEAN_ROWS`) are the widest the rule allows, in
  quarter degrees, over the stored, outward-rounded hulls. The spec
  requires each row to be exactly that widest range, so a re-export
  cannot leave a row too tight without anyone noticing:

  | Species | Head | Range (deg) |
  |---|---|---|
  | daisy | head_3 | -1 .. 6 |
  | pansy | head, head_2 | -6 .. 2.75, -1.25 .. 6 |
  | lily | head | -6 .. 0.5 |
  | sunflower | head | -1.25 .. 1.25 |
  | cosmos | head_2, head_3 | -4 .. 6, -6 .. 3.25 |
  | windflower | head, head_2 | -6 .. 1.75, -3.75 .. 6 |
  | bellflower | head_2 | -6 .. 0.5 |
  | gracidea | head, head_2 | -6 .. 1.5, -5.25 .. 6 |

  The sunflower's disc spans the cell, so it barely sways (±1.25). If the
  owner wants it to sway more, the disc has to be narrower in the art.
- **The sprout leans as a whole.** It is one `soil` mesh, soil and shoot
  together, with no head node (measured: `flower_sprout.phone.glb`,
  56,612 bytes). So it is sheared about its feet, `x' = x - tan(lean) · y`,
  which is the 2D bed's shear. The soil at the ground never moves and no
  vertex rises or sinks. The seed is still, as 2D rules (`FlowerLook.still`).
- **The rule is measured on the phone tier.** The higher tiers come from
  the same masters, and the handoff of 2026-11-18 confirmed their pivots
  match. Each head's hull is the convex hull of its petals and center.
  Only the bloom and the bud sway, so the wilt's pose rule is unchanged.
- **The swing is 3 to 6 degrees per head.** The 2D bed's sway is 1 to 2 px
  on a plant about 28 px tall, roughly 2 to 4 degrees about its feet. A
  head turns about its own pivot rather than the plant's feet, so it moves
  less for the same angle. The few degrees more keep it about as visible
  as the 2D sway.

## Checks

- `pnpm run test:dir src/app/features/home/view-3d/camp`: 31 files, 517
  tests passed.
- `pnpm run test:dir src/app/features/home/config`: 4 files, 60 tests
  passed.
- `pnpm run lint`: exit 0. The import-cycle count stays at its ceiling of
  116: `FlowerLeanRange` lives in `flower-pose-fit.ts` so that the config
  and the lib do not form a type cycle. `eslint --no-cache` over every
  touched file: no errors.
- `pnpm run typecheck`: all five projects, exit 0.
- `pnpm run test`: 1485 files and 26,866 tests passed (17 skipped), exit 0.
- The camp chunk's size budget (`camp-3d-chunk.spec.ts`) still holds.
  e2e was not run (owner rule). No i18n keys were added.
- In a fresh worktree, `pnpm run measure:flower-models` first needs
  `pnpm run generate:contracts` and
  `pnpm exec turbo run build --filter=@singularity/pmd-capture` from the
  superproject root (its library check).
