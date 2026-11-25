# camp-3d-cover.spec.ts: the "every build" test made cheap

`camp-3d-cover.spec.ts` > "the forest camp's grass and shrubs, full size" >
"grows the same cover from the same camp, every build" timed out at vitest's
5 s default under load (operator runs, 2026-11-24). It took 2.3 s alone.

## What made it slow (measured, Forest, alone)

| step | time |
|---|---|
| second full-size build | 0.12 s |
| its Ultra scatter (288,000 blades) | 0.55 s |
| `Array.from` of both builds' arrays (4.6 million numbers) | 0.36 s |
| `toEqual` over those 4.6 million numbers, one by one | 1.49 s |

## What changed

- `buildCamp().matrices()` became `digests()`: for each shrub draw and each
  blade layer attribute (`root`, `shape`, `colour`, `kind`, both layers), its
  byte length and a SHA-256 of the typed array's bytes, keyed by name. Same
  arrays and same slices as before (shrubs to `mesh.count * 16`, blades to
  the scatter's `count * 4`), compared as bytes, which is stricter than
  `toEqual` on numbers.
- The second build, both Ultra applications and the hashing run in a
  `beforeAll` inside a nested `describe('built twice')`. The test compares
  the two digest records and checks the record has one entry per shrub draw
  plus 8 for a grass camp. The test takes 1 ms now; the hook costs about
  0.7 s for the Forest (hook timeout 10 s). The whole file went from ~15.6 s
  to ~8.4 s of test time.
- What it asserts is unchanged: a fresh build of the same camp grows the same
  cover, byte for byte.

## Behavior (decided)

- The test's full name now has `built twice` in it:
  `... full size > built twice > grows the same cover from the same camp, every build`.
- Proved by a planted fault: a `Math.random()` added to the under-layer's
  scatter seed failed the test on all six grass camps, and the diff named the
  moved arrays (`under-blade root`, `shape`, `colour`). Snow has no grass, so
  it passed, as it should. The fault was reverted.

## Verification

- `pnpm run test:dir src/app/features/home/view-3d/camp/camp-3d-cover.spec.ts`: 52 passed.
- `pnpm run test:dir src/app/features/home`: 217 files, 7,799 passed, run
  while lint and typecheck loaded the box.
- `pnpm run lint` and `pnpm run typecheck`: both pass (lint has no hits in this spec).
- `pnpm run test` (the full suite, one worker): 1,669 files, 31,130 passed, 17 skipped.
