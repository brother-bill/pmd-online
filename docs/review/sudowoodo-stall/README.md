# Sudowoodo's stall on the base: screenshots

Owner playtest 2026-11-21: "can we move sudowoodo from the plaza to the
player's own base camp? somewhere that has space outside the players base
(the west road area). a 3d stand and sudowoodo standing behind."

Taken from the e2e build (`pnpm run e2e:build`, served by `pnpm run
e2e:serve`) on the live CDN with `scripts/capture-wares-stall.cjs`, a
Playwright-library script (a fleet job cannot run the Playwright test runner,
`config/fleet-e2e-guard.mjs`). Chromium on SwiftShader, reduced motion.

| File | What it shows |
|---|---|
| `wares-forest-3d-2560x1440.png` | The Forest camp in 3D: the operator's `sudowoodo_stand` model, Sudowoodo's billboard directly behind the counter with the counter top at his waist, the walker beside the counter, and the Wares prompt outlined. |
| `wares-forest-2d-2560x1440.png` | The same camp in 2D: the square's stall sheets on the same point, Sudowoodo between the awning and the counter, and `[E] Sudowoodo Wares` over him. |
| `wares-forest-3d-390x844.png`, `wares-forest-2d-390x844.png` | The same on a portrait phone. |
| `wares-spring-3d-2560x1440.png` | Spring: the stall at the meadow's east edge, beside the house. |
| `wares-canyon-3d-2560x1440.png`, `wares-canyon-2d-2560x1440.png` | Canyon: the stall on the verge between the river and the yard, facing the road from the bridge. |
| `square-2560x1440.png` | The square at night with the walker standing where the stall stood (east road, south verge): open grass, no stall, and no prompt there. |

To take them again, from `apps/pmd-online/`:

```bash
pnpm run e2e:build
pnpm run e2e:serve &
node scripts/capture-wares-stall.cjs http://localhost:4201 docs/review/sudowoodo-stall forest 2560x1440 square
node scripts/capture-wares-stall.cjs http://localhost:4201 docs/review/sudowoodo-stall forest 390x844
SIDE=0 node scripts/capture-wares-stall.cjs http://localhost:4201 docs/review/sudowoodo-stall spring 2560x1440
```
