# Secondary terrain retune — 2026-09-17

The river/lake pass previously attempted 1–3 rivers on every floor, even
when lake density was zero. That made starter dungeons read as canals.
The feature stays enabled; dungeon level now controls both river attempts
and standalone lake passes. All new tuning is in `balance.config.ts`.

| Dungeon level | River attempts per pass | Standalone lake passes (before → after) |
| --- | --- | --- |
| 1–5 | None | 0 → 0 |
| 6–14 | 75% none, 25% one | 2 → 1 |
| 15–30 | 50% none, 50% one | 4 → 2 |
| 31+ | 50% none; 1, 2, or 3 each with probability 1/6 | 6 → 3 |

Starter players no longer face rivers. Larger, later dungeons retain terrain
shortcuts and shoreline enemies without requiring a river on every floor.
Free-roam/debug uses the DL 20 profile. Room secondary structures are
unchanged, so even a starter floor can contain a small patch of water.

`secondary_terrain_density: 0` now suppresses the entire river/lake pass,
including its random draw. Callers can override `secondary_terrain_river_attempts`
with a weighted list (or an empty list for lakes only). A nonempty list consumes
exactly one dungeon RNG draw to select a count, including when the result is
zero. Subsequent draw counts change with the chosen formations. This deliberately
changes seeded layouts and subsequent generation rolls; identical settings and
seeds still replay identically across clients. Gameplay RNG is untouched.

## Fixed-seed measurements

Compared baseline `e8159f8` with the retune, using
`generateReachableFloor` (including deterministic retries/repair), the same
24 seeds at each DL, and normal `floorGenerationProps(dl)`. Seeds are
`floorSeedFrom(0x5ec0, run)` for `run = 0..23`. Counts include room structures.
Secondary tiles are water under the default theme; fire/sky themes use the same
geometry for lava/chasms. Shoreline counts secondary tiles touching normal ground
in one of the four cardinal directions.

| DL | Mean water tiles before → after | Reduction | Mean shoreline before → after |
| --- | --- | --- | --- |
| 3 | 86.46 → 5.67 | 93.4% | 13.04 → 5.67 |
| 10 | 124.12 → 37.54 | 69.8% | 28.25 → 11.71 |
| 20 | 141.08 → 58.17 | 58.8% | 40.75 → 19.92 |
| 60 | 180.38 → 91.92 | 49.0% | 48.00 → 29.17 |

These are sample means, not per-floor caps: an individual seed may increase.
The regression test uses broad aggregate ceilings and requires nonzero shoreline,
so it detects both a return to canals and disabling the feature.

Raw water counts (before → after):

| Seed | DL 3 | DL 10 | DL 20 | DL 60 |
| --- | --- | --- | --- | --- |
| -220034651 | 149 → 7 | 109 → 26 | 119 → 46 | 170 → 75 |
| -211244895 | 79 → 0 | 104 → 7 | 124 → 73 | 158 → 120 |
| 1862334983 | 61 → 0 | 94 → 22 | 150 → 45 | 193 → 66 |
| -387251074 | 114 → 0 | 101 → 9 | 124 → 37 | 165 → 56 |
| 1669780012 | 98 → 12 | 105 → 33 | 112 → 25 | 137 → 45 |
| 1670870933 | 41 → 0 | 102 → 33 | 106 → 56 | 130 → 86 |
| 1937278090 | 91 → 16 | 132 → 33 | 154 → 103 | 209 → 124 |
| 1669514435 | 99 → 1 | 150 → 65 | 96 → 46 | 116 → 53 |
| -213802659 | 82 → 0 | 167 → 32 | 166 → 113 | 251 → 200 |
| -314202796 | 12 → 7 | 100 → 31 | 179 → 79 | 215 → 163 |
| 1866916287 | 130 → 0 | 61 → 28 | 121 → 70 | 181 → 90 |
| 1768166838 | 106 → 21 | 103 → 33 | 118 → 27 | 141 → 47 |
| 1796756713 | 140 → 26 | 170 → 83 | 120 → 61 | 168 → 89 |
| 1695531232 | 164 → 0 | 216 → 90 | 137 → 47 | 179 → 58 |
| -417491637 | 39 → 0 | 108 → 25 | 189 → 92 | 221 → 168 |
| 1898807538 | 6 → 0 | 140 → 24 | 116 → 32 | 153 → 50 |
| 1941202581 | 104 → 31 | 100 → 44 | 141 → 36 | 181 → 55 |
| -305907444 | 97 → 0 | 108 → 47 | 165 → 124 | 191 → 102 |
| 1873148279 | 74 → 0 | 139 → 49 | 168 → 54 | 191 → 78 |
| 1772748142 | 85 → 1 | 133 → 31 | 139 → 29 | 164 → 49 |
| -342792671 | 136 → 0 | 97 → 0 | 179 → 57 | 212 → 172 |
| 1703001240 | 49 → 0 | 167 → 91 | 149 → 39 | 199 → 43 |
| -411259645 | 42 → 2 | 112 → 11 | 182 → 79 | 232 → 173 |
| -244043222 | 77 → 12 | 161 → 54 | 132 → 26 | 172 → 44 |

Reproduce from the app directory (bundle with the already-installed Angular
builder's esbuild dependency to resolve extensionless app imports):

```bash
node -e "const r=require('node:module').createRequire(require.resolve('@angular/build/package.json')); r('esbuild').buildSync({entryPoints:['scripts/measure-secondary-terrain.ts'],bundle:true,platform:'node',outfile:'/tmp/pmd-terrain-measure.cjs'});"
node /tmp/pmd-terrain-measure.cjs
```

Run the same script against the parent revision for the before column. The JSON
also includes per-seed shoreline counts. This is an offline generator probe,
not a browser/e2e run.

## Verification

- `pnpm exec eslint .`: passed with no diagnostics.
- `pnpm exec tsc --noEmit -p <config>`: passed for app, spec, editor,
  scripts, and e2e TypeScript projects.
- Default `pnpm run test`: 269 files passed, one failed; 3,422 tests passed
  and two failed in `party-session-emote.spec.ts` (`rooms[0]` undefined).
  All terrain and combat replay checks passed. The unchanged baseline's
  default suite passed all 3,422 tests. A per-file Trystero mock combined
  with Angular's shared spec modules is a suspected order dependency;
  this change does not alter the party service or its tests.
- Full suite with a temporary runner config `{ test: { isolate: true,
  maxWorkers: 2 } }`: all 270 files / 3,424 tests passed. Command:
  `pnpm run test --runner-config=/tmp/pmd-terrain-vitest.config.mjs`.
  Isolation removes cross-file module reuse; no assertions or production
  behavior were mocked away, and no runner configuration is committed.
  The default-suite failure remains a follow-up, not a claimed default pass.
- Combat goldens passed unchanged; `test:goldens:update` was not run.
- E2E is left to CI under fleet instructions.
