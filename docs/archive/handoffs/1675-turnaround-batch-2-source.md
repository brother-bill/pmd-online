# Ticket 1766 / 1675: turnaround batch 2 source handoff

Behavior (decided): use the published Oct 8 keys for all eleven existing rows, with four placement rotations. The existing renderer maps four-source strips S/E/N/W and mirrors S/E for hammock/anvil at N/W. No explicit `view3d` override is required.

The 3D display square follows batch 1: source canvas × original display width ÷ south opaque width, rounded to half a display pixel. All 40 source frames have zero empty rows below their opaque baseline, so no turnaround `feet` offset is needed. Original front-on 2D rot-0 art, base textures, footprints and all other row metadata are preserved. The landed 2D helper sizes turned views to the rotated footprint width; these registry display squares are the 3D sizes.

| Piece | Published sheet | Source canvas | Frames | South opaque width | Display square | Baseline (source y) |
|---|---|---|---|---|---|---|
| `chair_soft` | `Turn4_chair_soft_oct8` | 56×56 | 4 | 38 | 23.5×23.5 | 55 |
| `chair_wood` | `Turn4_chair_wood_oct8` | 56×56 | 4 | 25 | 36×36 | 55 |
| `extra_armchair_leather` | `Turn4_extra_armchair_leather_oct8` | 56×56 | 4 | 33 | 27×27 | 55 |
| `toys_rocking_horse` | `Turn4_toys_rocking_horse_oct8` | 56×56 | 4 | 29 | 31×31 | 55 |
| `hammock` | `Turn2_hammock_oct8` | 68×68 | 2 | 51 | 42.5×42.5 | 67 |
| `spinning_wheel` | `Turn4_spinning_wheel_oct8` | 56×56 | 4 | 46 | 19.5×19.5 | 55 |
| `potters_wheel` | `Turn4_potters_wheel_oct8` | 56×56 | 4 | 34 | 26.5×26.5 | 55 |
| `anvil` | `Turn2_anvil_oct8` | 56×56 | 2 | 42 | 21.5×21.5 | 55 |
| `loom` | `Turn4_loom_oct8` | 68×68 | 4 | 40 | 54.5×54.5 | 67 |
| `sewing_machine` | `Turn4_sewing_machine_oct8` | 56×56 | 4 | 46 | 19.5×19.5 | 55 |
| `bath_toilet` | `Turn4_bath_toilet_oct8` | 56×56 | 4 | 25 | 36×36 | 55 |

Read-only live CDN verification: all eleven PNG SHA-256 and atlas SHA-256 values match the owner-published mapping in ticket 1766. The canonical manifest generator emits 382 sheets; all 371 prior entries remain identical by key (the live manifest relocates the Driftwood entry). The full live audit changes only these eleven rows, each to `kind3d: "turnaround"`, `rotations: 4`; no unrelated row or verdict changed.

## Actual browser render evidence — 2026-10-09

The final root observation covers **all eleven pieces at rotations 0–3 in both shipped renderers**. Each piece is placed four times at cells (0,1), (4,1), (0,3), (4,3), in that rotation order. The final 2D capture waits for the existing camera-effects probe to report the completed arrival fade. The 3D capture waits for a completed actual PNG response and subsequent rendered frames. The game obtains frame metadata from its sheet manifest; it does not request a separate atlas JSON for these strips.

- [All eleven actual 2D rooms](furniture-batch2-oct8/all-eleven-2d-review.png)
- [All eleven actual 3D rooms](furniture-batch2-oct8/all-eleven-3d-review.png)
- [Paired overview](furniture-batch2-oct8/all-eleven-render-review.png)
- [Capture hashes and method](furniture-batch2-oct8/render-evidence.json)
- [Exact source/browser acceptance](furniture-batch2-oct8/acceptance.json)

Raw canvas PNGs are unmodified. Labeled review sheets scale those captures and add captions only. Root reviewed floor contact, scale and the four orientations, including mirrored hammock/anvil views and retained original 2D rot-0 fronts. All four placements are visibly rendered per piece; no missing texture, floating baseline or substituted art was found. This proves actual rendering, alongside the separate pixel/geometry audit.

| Piece | Raw 2D | Raw 3D | Paired review |
|---|---|---|---|
| `chair_soft` | [2D](furniture-batch2-oct8/chair_soft-2d.png) | [3D](furniture-batch2-oct8/chair_soft-3d.png) | [Views](furniture-batch2-oct8/chair_soft-review.png) |
| `chair_wood` | [2D](furniture-batch2-oct8/chair_wood-2d.png) | [3D](furniture-batch2-oct8/chair_wood-3d.png) | [Views](furniture-batch2-oct8/chair_wood-review.png) |
| `extra_armchair_leather` | [2D](furniture-batch2-oct8/extra_armchair_leather-2d.png) | [3D](furniture-batch2-oct8/extra_armchair_leather-3d.png) | [Views](furniture-batch2-oct8/extra_armchair_leather-review.png) |
| `toys_rocking_horse` | [2D](furniture-batch2-oct8/toys_rocking_horse-2d.png) | [3D](furniture-batch2-oct8/toys_rocking_horse-3d.png) | [Views](furniture-batch2-oct8/toys_rocking_horse-review.png) |
| `hammock` | [2D](furniture-batch2-oct8/hammock-2d.png) | [3D](furniture-batch2-oct8/hammock-3d.png) | [Views](furniture-batch2-oct8/hammock-review.png) |
| `spinning_wheel` | [2D](furniture-batch2-oct8/spinning_wheel-2d.png) | [3D](furniture-batch2-oct8/spinning_wheel-3d.png) | [Views](furniture-batch2-oct8/spinning_wheel-review.png) |
| `potters_wheel` | [2D](furniture-batch2-oct8/potters_wheel-2d.png) | [3D](furniture-batch2-oct8/potters_wheel-3d.png) | [Views](furniture-batch2-oct8/potters_wheel-review.png) |
| `anvil` | [2D](furniture-batch2-oct8/anvil-2d.png) | [3D](furniture-batch2-oct8/anvil-3d.png) | [Views](furniture-batch2-oct8/anvil-review.png) |
| `loom` | [2D](furniture-batch2-oct8/loom-2d.png) | [3D](furniture-batch2-oct8/loom-3d.png) | [Views](furniture-batch2-oct8/loom-review.png) |
| `sewing_machine` | [2D](furniture-batch2-oct8/sewing_machine-2d.png) | [3D](furniture-batch2-oct8/sewing_machine-3d.png) | [Views](furniture-batch2-oct8/sewing_machine-review.png) |
| `bath_toilet` | [2D](furniture-batch2-oct8/bath_toilet-2d.png) | [3D](furniture-batch2-oct8/bath_toilet-3d.png) | [Views](furniture-batch2-oct8/bath_toilet-review.png) |

The earlier unattended-job verification below remains historical evidence. Root acceptance is recorded at the end of this handoff.

## Initial verification (job 2672)

- Rebuilt `libs/pmd-shared/pmd-contracts` and `libs/pmd-shared/pmd-capture`: passed.
- `pnpm run emit:objects-manifest`: passed against live CDN (382 sheets).
- `pnpm run audit:furniture-projection --no-sheet`: passed against live CDN, full registry (259 rows); all eleven batch-2 rows are turnaround/four rotations. No unrelated generated row differences.
- `pnpm run lint`: passed, including 25 ESLint-rule tests.
- `pnpm run typecheck`: passed for app and spec; `pnpm exec tsc --noEmit -p e2e/tsconfig.json`: passed.
- `pnpm run build`: passed; RxDB CommonJS optimization warning for `ajv-formats`.
- `pnpm run validate:content`: passed (104 dungeons, object image/atlas coverage, 4,117 story keys, 667 trade rules). Existing missing-boss-sprite warnings report Substitute fallback.
- `VITEST_MAX_WORKERS=2 pnpm run test`: **failed**, 798 spec files / 11,860 tests passed; one file / one test failed. `src/app/shared/config/animated-objects.config.spec.ts:90` pins `MANIFEST.count` to 371; actual published fixture is 382. Both modified furniture spec files passed. This is deterministic, not a suspected flake.
- The failing file was outside the initial six-path lease. Root subsequently expanded this same ticket/PR's lease to allow the exact count update; recovery verification is recorded below.
- E2E and actual 2D/3D browser evidence remain pending for CI/operator/root acceptance; no browser run was attempted.
- `git diff --check`: passed. Commit handoff will report `git status --porcelain`.

## Recovery verification (job 2674, same PR 788 / ticket 1766)

The recovery snapshot records the parent repository's pointer to `afc2a12f`, already retained on `fleet/job-2672`; no duplicate restoration was needed. Behavior (decided): update only the exact manifest count assertion from 371 to 382. Superseded-art, directional and playback assertions remain unchanged. Ticket 1876 is consolidated into this PR, not a separate change.

All checks below ran sequentially, with no concurrent lint/typecheck/unit build:

- Rebuilt `libs/pmd-shared/pmd-contracts` and `libs/pmd-shared/pmd-capture`: passed.
- `pnpm run emit:objects-manifest` and `pnpm run audit:furniture-projection --no-sheet`: passed against the live CDN. Both generated files match the retained commit. Reconfirmed all 371 previous manifest entries unchanged by key, exactly eleven additions, and only the eleven batch-2 audit rows changed from batch 1.
- `pnpm run lint`: passed with the project's 6144 MiB heap setting, including 25 ESLint-rule tests.
- `pnpm run typecheck`: passed for app and spec; `pnpm exec tsc --noEmit -p e2e/tsconfig.json`: passed (typecheck only).
- `VITEST_MAX_WORKERS=2 NG_BUILD_MAX_WORKERS=2 pnpm run test`: passed, **799 files / 11,861 tests**. The build used the project script's 4096 MiB heap; Vitest confirmed two workers under the 8 GiB container limit. The initial 11,860 passes / one deterministic count failure above remain part of the record.
- `NODE_OPTIONS=--max-old-space-size=4096 NG_BUILD_MAX_WORKERS=2 pnpm run build`: passed, with style-budget and CommonJS optimization warnings (`pmd-contracts`, `@smogon/calc`, `ajv`, `ajv-formats`).
- `pnpm run validate:content`: passed, including dungeon/CDN assets, story keys and market tables; five missing-boss-sprite warnings report Substitute fallback.
- `git diff --check`: passed. Final commit handoff reports `git status --porcelain`.

E2E is left to CI. Actual labeled 2D/3D browser captures remain root-pending after source review, and release remains held on 1873. This recovery supplies no browser proof and changes no lifecycle/arrival/reset code.

## Final root acceptance — 2026-10-09

Frozen parent `c49f676b` / combined PMD `16bd0514` includes repair PR #787 (`d7c68e13`) and furniture source PR #788 (`4424cf99`). Matching contracts and capture libraries were rebuilt from that parent before checks. Uncached lint, 25 rule tests, all five TypeScript projects, 11,879 units across 801 files, all six content validators with actual CDN access and production build passed (existing warnings). Full Chromium acceptance passed 74/74 with zero failures, skips, flaky cases or retries, one worker and original budgets; this includes both original release blockers and every previously failing dungeon case. Final furniture observations passed 11/11 with zero failures, skips, flaky cases or retries, providing 22 raw captures and all four placement rotations per piece.

Earlier failure evidence was retained: the first combined revision's 57 passes / 14 failures / 3 skips exposed overlapping tileset loads, repaired with five regressions; the first observation's nonexistent atlas-JSON expectation was corrected in the observer only; a passing observation set with transitional 2D captures was retained before final captures waited for the real fade. No application assertion, timeout, retry or skip was relaxed.

This evidence update changes documentation and captured artifacts only; the reviewed implementation is unchanged. Production publication/deployment remains a separate exact-candidate approval and normal release gate.
