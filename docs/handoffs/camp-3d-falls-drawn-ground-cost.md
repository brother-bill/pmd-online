# camp-3d-falls.spec.ts: the drawn-ground ray test made cheap

`camp-3d-falls.spec.ts` > "the Spring's falls on its ground" > "lies over the
ground as it is DRAWN, never through it: a ray down from every point above
the water meets the ground mesh under it" timed out at vitest's 5 s default
in a full `pnpm run test` on the operator box (2026-11-24). It took 2.1 s
alone. This is the same kind of fix as #4891 (`camp-3d-cover.spec.ts`).

## What made it slow (measured, alone, fleet box)

| step | time |
|---|---|
| `buildCampGround` at full size (195,938 triangles) | 0.25 s |
| 182 rays down, each against the whole ground mesh (~10 ms a ray) | 1.84 s |
| test total | 2.10 s |

`Raycaster.intersectObject` on a mesh with no BVH tests every triangle the
mesh's bounding sphere lets through. A ray from above the camp passes the
sphere every time, so each ray tested all ~196k triangles.

## What changed

- The rays are cast against `trianglesUnder(ground.mesh, points)`, a spec
  helper: the drawn mesh's own triangles (its position buffer and its index
  entries, unchanged) whose xz footprint overlaps the box around the points
  being checked. A ray straight down at (x, z) can only meet a triangle that
  lies over (x, z), and every such triangle is in the box, so the first hit
  is the same one the whole mesh gives. The patch is well under 1/50 of the
  mesh, and the test asserts that bound.
- To guard the helper itself, three of the points (first, middle, last) are
  also cast against the whole mesh, and the test asserts the two hit points
  are equal.
- The build stays inside the test: 0.25 s of a 5 s budget, so it needs no
  `beforeAll`.
- What it asserts is unchanged: every bank point above the water has a hit
  under it, at least `0.9 × lift` below the point, and `drawnGroundAt` reads
  that hit's height to 4 places. It still checks more than 60 points (182
  today).

## Timings

| | before | after |
|---|---|---|
| the test, alone | 2.10 s | 0.35–0.39 s (two runs) |

## Behavior (decided)

- No timeout was raised. The fix is in the spec only; the shipped code is
  untouched.
- Proved by a planted fault: when `drawnGroundAt`'s triangle split was
  flipped (`u + v <= 1` to `u <= v`), the test failed on the patch rays. The
  fault was reverted.

## Verification

- `pnpm run test:dir src/app/features/home/view-3d/camp/camp-3d-falls.spec.ts`: 10 passed.
- `pnpm run lint` and `pnpm run typecheck`: both pass (lint has no hits in this spec).
- `pnpm run test` (the full suite, one worker, 420 s): 1,671 files, 31,393
  passed, 17 skipped, exit 0. The default reporter does not print per-test
  durations, so the test's time inside the full run was not recorded.
