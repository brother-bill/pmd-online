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

## The camp chunk's budget

On the base this was first written on, the chunk measured 179,488 B gzip,
288 B over its 175 KB (179,200 B) ceiling, with `main` at 179,082 B. The
rig first added 556 B. Trimming brought that down to 406 B: key-named
blends, a flat shadow shape, and the dome sharing the look's colors. There
was no duplicate lighting code in the chunk for the rig to absorb. The owner
chose to raise the ceiling one step to 180 KB, with the payback as #4882.

After the rebase onto `origin/main`, `main` measures 178,123 B and the
branch 178,523 B (+400 B), under 175 KB. Raising the cap to 180 KB would now
fail `camp-3d-chunk.spec.ts`, which holds the cap within one 5 KB step of
the measure (178,523 is under 180 KB − 5 KB). So `CAMP_3D.maxGzipBytes`
stays at 175 KB, and its comment records this measure and #4882.

## Verification

Rebased onto `origin/main` at f863d538f (after #1816, #1820, #1824, #1835).
From `apps/pmd-online`:

- `pnpm run test:dir src/app/shared/lib/three`, `…/dev-tools/lib/model-viewer`
  and `…/camp/camp-3d-look.spec.ts`: 31 files, 359 tests passed, both chunk
  specs included. The values recorded before the move still match bit for
  bit on the new base.
- `pnpm run test:dir src/app/features/home/view-3d/camp
  src/app/features/home/view-3d/card-model-shading.spec.ts`: 44 files, 1,034
  tests passed, `camp-3d-chunk.spec.ts` included (178,523 B).
- `pnpm run lint`: passed (0 errors, cold cache, so effectively
  `--no-cache`), with no warnings in the changed files.
  `pnpm run lint:spelling`: passed after this note.
- `pnpm run typecheck`: passed on all five projects. That needed the
  superproject's current `libs/pmd-shared/pmd-contracts`. This checkout's superproject
  (90459c102) predates singularity #1782, so `pmd-online`'s own `main` fails
  typecheck here on `minecraft-link-parse.ts` and `minecraft-link.store.ts`
  ("has no exported member `MinecraftAccountLinkAssociation`"). For the
  checks, `libs/pmd-shared/pmd-contracts` was checked out from the superproject's
  `origin/main` and built, then restored and rebuilt afterward. Nothing
  outside `apps/pmd-online` is part of this change.
- `pnpm run test` (once, over that same library): 1,665 files, 30,205
  passed, 25 failed in 7 files. All of them are API route specs, with none
  near this change: `registry-acquisition`, `brobot-transfer`,
  `minecraft-transfer`, `friend-plots`, `market`, `vault-withdrawal` and
  `pmd-route` (for example, "sends the route's declared request headers":
  expected the request id, got null). The same 25 fail with `main`'s own
  `src` checked out (`test:dir` over those 7 files: 25 failed, 135 passed
  on both). They look like the same superproject library skew.
- No e2e runs or captures, as instructed.

## git status

`git status --porcelain` was empty after the last commit.
