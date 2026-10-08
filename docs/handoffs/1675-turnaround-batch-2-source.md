# Ticket 1766 / 1675: turnaround batch 2 source handoff

Behaviour (decided): use the published Oct 8 keys for all eleven existing rows, with four placement rotations. The existing renderer maps four-source strips S/E/N/W and mirrors S/E for hammock/anvil at N/W. No explicit `view3d` override is required.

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

## Browser evidence pending

**This note is not visual proof.** No actual 2D or 3D browser capture was taken in this unattended job. E2E/browser runs are left to CI/operator/root acceptance, and normal release remains held on ticket 1873 lifecycle repair. After source review, root must collect two labelled actual-render contact sheets, each covering all eleven pieces at rotations 0–3, check floor contact, display scale, orientation, mirrored hammock/anvil views and original rot-0 2D fronts, then link them here. The projection audit is pixel/geometry evidence, not proof of actual 3D rendering.

## Verification

- Rebuilt `libs/pmd-contracts` and `libs/pmd-capture`: passed.
- `pnpm run emit:objects-manifest`: passed against live CDN (382 sheets).
- `pnpm run audit:furniture-projection --no-sheet`: passed against live CDN, full registry (259 rows); all eleven batch-2 rows are turnaround/four rotations. No unrelated generated row differences.
- `pnpm run lint`: passed, including 25 ESLint-rule tests.
- `pnpm run typecheck`: passed for app and spec; `pnpm exec tsc --noEmit -p e2e/tsconfig.json`: passed.
- `pnpm run build`: passed; RxDB CommonJS optimization warning for `ajv-formats`.
- `pnpm run validate:content`: passed (104 dungeons, object image/atlas coverage, 4,117 story keys, 667 trade rules). Existing missing-boss-sprite warnings report Substitute fallback.
- `VITEST_MAX_WORKERS=2 pnpm run test`: **failed**, 798 spec files / 11,860 tests passed; one file / one test failed. `src/app/shared/config/animated-objects.config.spec.ts:90` pins `MANIFEST.count` to 371; actual published fixture is 382. Both modified furniture spec files passed. This is deterministic, not a suspected flake.
- The failing file is outside the six-path lease. Follow-up: update its count assertion for the published batch (or derive it from manifest entries while retaining explicit superseded-art checks), then rerun the full suite. Do not merge/release on this test result.
- E2E and actual 2D/3D browser evidence remain pending for CI/operator/root acceptance; no browser run was attempted.
- `git diff --check`: passed. Commit handoff will report `git status --porcelain`.
