# Shared 3D light rig: the camp's look, extracted with no pixel change

Parent #4819, the first fix ticket after doc 79's diagnosis. This is the
shared contract that the later room, model and grade tickets consume. The
contract itself is doc 79 §6.

## What changed

- **`shared/lib/three/stage-look.ts`** (new): `StageLightRig<T>`, a
  hemisphere fill and a directional key with its shadow settings, optional
  linear fog, ACES at the blend's exposure (`applyTo(renderer)`), the
  weighted blend of named rows and `meanLight`. The blend mixes colors in
  sRGB, numbers linearly and the key's direction as a normalized weighted
  sum. `blendRowColour`, `blendRowNumber`, `blendDirection`, `nearestRow`
  and `stageFogRange` are exported, so an owner can mix its own extras by
  the same rule. Every number comes in as an argument, and the module
  imports no feature.
- **`CampLook`** composes the rig over `campStageRows(look.times)`: the
  sun is the key, the hemisphere the fill and the horizon the fog. It keeps
  the sky dome, the foliage rim, the actors' tint and the moon's softer
  shadow. Its public API did not change, so `camp-3d-scene.ts` is
  untouched. The dome's uniforms now hold the look's own `zenith`,
  `horizon` (the fog's color object) and `sunDir`, so a blend writes each
  value once instead of copying it.
- **The Dev tools model viewer** builds its light from the same rig over
  `CAMP_3D.look.times`, with no fog and no shadow map. The material audit's
  neutral stage still sets the rig's two lights by hand and restores them.
- **Doc 79 §6**: the contract, and the shape the room will need.

## Proof that no pixel changed

`src/testing/fixtures/camp-3d-look-recorded.json` was recorded from the code
BEFORE the move (`main` at 6f97e2d34). It holds every value `CampLook`
sets for every camp, at each row wholly, a three-way mid-blend and the town
clock's dusk, plus the fog at two draw distances, the sun followed onto a
pivot, the sky's uniforms and the shadow's settings. `camp-3d-look.spec.ts`
asserts them equal with `toEqual` (`Object.is` on every number), so a
one-ulp change fails. The model viewer's spec asserts that its lights equal
what its old `setTime` wrote: the same hex values and intensities, and its
key 20 units out within 1e-12.

## Behavior (decided)

- **The row shape names a key, not a sun.** `keyFrom` is a direction of any
  length, so the room's `HOME_3D.lighting.keyPosition` or a window's normal
  drops straight in. A row with no key says `keyIntensity: 0`. Fog and the
  shadow box are optional, because a room has no fog and fits its own box.
- **Composition, not inheritance**, as the ticket says. `CampLook extends
  StageLightRig` was measured too: it saved only 48 B gzip and did not
  settle the budget below.
- **The rig takes an explicit `initial` blend and `order`.** Every sum runs
  in `order`, which is what keeps the camp's arithmetic bit-identical.

## Open: the camp chunk's budget

`camp-3d-chunk.spec.ts` fails. The chunk measures 179,488 B gzip against its
175 KB (179,200 B) ceiling. `main` measures 179,082 B, 118 B under the
ceiling. The rig as first written added 556 B; trimming brought that down to
406 B (key-named blends, a flat shadow shape, the dome sharing the look's
colors). The cost is new code that gzip cannot fold into anything already in
the chunk. There is no duplicate lighting code in the chunk for the rig to
absorb (checked: foliage, water, fire, card lighting). The only large piece
outside first paint, `ObjectOutline`, is shared by the camp's scene, its
props, the room and the cursor. That is waiting on the question at the end
of this job.

## Verification

From `apps/pmd-online`:

- `pnpm run test:dir src/app/shared/lib/three`: 26 files, all passed.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: everything passes
  except `camp-3d-chunk.spec.ts` (the budget above).
- `pnpm run test:dir src/app/features/dev-tools/lib/model-viewer`: 3 files
  passed, including `model-viewer-chunk.spec.ts`.
- `pnpm run test:dir src/app/features/home/view-3d/card-model-shading.spec.ts`:
  passed.
- `pnpm run lint`: passed. `pnpm run lint:spelling`: passed after this note.
- `pnpm run typecheck` and `pnpm run test`: **both fail on this checkout
  for a reason outside this change.**
  `libs/contracts/src/http/registry.ts(4318,49)` reports TS2590 ("Expression
  produces a union type that is too complex to represent") in the spec and
  e2e programs. That stops `ng test`'s AOT build before any test
  runs. It reproduces with `main`'s own `src` checked out (`tsc -p
  tsconfig.spec.json`, exit 2). The app, editor and scripts projects pass. In its place, the
  whole unit suite ran under plain vitest (`pnpm run test:dir src`): 1,656
  files and 29,390 tests, 3 failed. One is `camp-3d-chunk.spec.ts` (the
  budget above). The other two, `camp-3d-cover.spec.ts` ("grows the same
  cover from the same camp, every build") and `kitchen-day-one.spec.ts`,
  hit vitest's 5 s timeout under the full run's load, and both pass alone
  (66 of 66). That run is JIT, not AOT, so the template checks `ng test`
  adds were not run; this change touches no template.
- **Out of lane:** the TS2590 in `libs/contracts` blocks `pnpm run test` and
  `pnpm run typecheck` for every pmd-online branch on this checkout. It
  belongs to a superproject ticket (`registry.ts`'s `components` list,
  last changed by #1779).

## git status

`git status --porcelain` was empty after the last commit.
