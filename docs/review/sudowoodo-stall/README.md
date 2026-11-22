# Sudowoodo's stall on the base: screenshots

Owner playtest 2026-11-21: "can we move sudowoodo from the plaza to the
player's own base camp? somewhere that has space outside the players base
(the west road area). a 3d stand and sudowoodo standing behind."

Taken on 2026-11-22 from the e2e build (`pnpm run e2e:build`, served by
`pnpm run e2e:serve`) on the live CDN with `scripts/capture-wares-stall.cjs`,
a Playwright-library script (a fleet job cannot run the Playwright test
runner, `config/fleet-e2e-guard.mjs`). Chromium on SwiftShader, so the video
preset is the software row and the phone tier of the stand is drawn. Reduced
motion is on. The walker stands in front of the counter, so the Wares prompt
is up.

| File | What it shows |
|---|---|
| `wares-forest-3d-2560x1440.png` | Forest in 3D: the operator's `sudowoodo_stand` model, Sudowoodo's billboard directly behind the counter with the counter top at his waist, the walker in front of it, and `E Sudowoodo Wares` outlined. |
| `wares-forest-2d-2560x1440.png` | The same camp in 2D: the square's stall sheets on the same point, Sudowoodo between the awning and the counter, and `[E] Sudowoodo Wares` over him. |
| `wares-forest-3d-390x844.png`, `wares-forest-2d-390x844.png` | The same on a portrait phone (the game's canvas strip). |
| `wares-cliff-3d-2560x1440.png` | Cliff: on the grass below the cliff road, where it arrives, beside the way home. |
| `wares-cavestop-3d-2560x1440.png` | Cavestop: on the stone ring's west side, across the yard from the arrival. |
| `wares-snow-3d-2560x1440.png` | Snow: under the ice spires north of the arrival. |
| `wares-canyon-3d-2560x1440.png` | Canyon: on the grass above the sandy path west of the yard, facing it, by the river. |
| `wares-spring-3d-2560x1440.png`, `wares-spring-2d-2560x1440.png` | Spring: the meadow's north-west corner, under the arrival strip. Its meadow is its 13×13 and 15×15 yards, so the stall is inside those two only, and their cells under it are refused to the editor. |
| `wares-garden-3d-2560x1440.png`, `wares-garden-2d-2560x1440.png` | Garden: on the lawn's path just below the yard. Its top edge is in the 15×15 yard's last row only. |
| `square-2560x1440.png` | The square at night with the walker standing where the stall stood (east road, south verge): open grass, no stall, no lantern, and no prompt there. |

To take them again, from `apps/pmd-online/`:

```bash
pnpm run e2e:build
pnpm run e2e:serve &
SIDE=0 node scripts/capture-wares-stall.cjs http://localhost:4201 docs/review/sudowoodo-stall forest 2560x1440 square
SIDE=0 node scripts/capture-wares-stall.cjs http://localhost:4201 docs/review/sudowoodo-stall forest 390x844
SIDE=0 node scripts/capture-wares-stall.cjs http://localhost:4201 docs/review/sudowoodo-stall spring 2560x1440
```

`SIDE` puts the walker that many px beside the counter's middle (default
-34, left of it); 0 stands it square in front.
