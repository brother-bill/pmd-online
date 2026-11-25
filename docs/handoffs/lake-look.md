# Whiscash Pond 3D: models, bank, water and sprites in one light (#4819)

Parent #4819. The lake keeps its own pipeline (pixels in, pixels out, doc 44
§5.3). This job measured it with ticket 1's method at the four palette stops,
fixed what did not read as one place, and made a fidelity pass. The findings,
the fixes and the numbers are doc 79 §9.

## What changed

- **Probe** (`features/fishing/view-3d/lakeside-probe.ts`, a dynamic import):
  `__pmdTestApi.lakeside` gained `look()`, `pinStop`, `freeze`, `pose`,
  `frames`, `toClient`, `pieces` and `ground`. The dressing's model
  instances carry their model's `MODEL_FILE`, so doc 79's `modelMaterials`
  finds them. `scripts/probe-lake-look.cjs` captures and measures (two shots,
  start and shore; High and Low; four stops). `scripts/probe-3d-look.cjs`
  now exports its measures for it and runs only as a script.
- **Sprites drawn as painted** (`lakeBillboardLook`): the lake's own
  billboards swap the shared shader's decode for the display line. Since
  #1534 (2026-11-18) every sprite at the lake was drawn decoded, darker and
  redder than its art. The shared shader is untouched.
- **Sprites in the lake's light** (`lakeSpriteLight`): the light a round
  object takes from the stop's own lights. The palettes' `spriteTint` is gone.
- **Contact** (`lakeside-contacts.ts`): a blob under every piece on the deck
  or the shore and under the fisher, past the foot and on the land's slope;
  the jetty's own shade in the water's and the land's shaders
  (`DECK_SHADE_GLSL`). Numbers in `FISHING_3D.contact`.
- **The grade at the lake** (`PMD_GRADE_DISPLAY` in `material-grade.ts`, set
  by `lakeModelLook`): a graded model's grade decodes before and encodes after.
- **The bank's tufts** (`lakeTuft`): their linear vertex colors in display values.
- **Fidelity**: the shore foam is the day's foam in each stop's light
  (`lakeFoam`, `FISHING_3D.water.foam`); the palettes' `foam` is gone.
- Specs: `lakeside-probe.spec.ts`, `lakeside-contacts.spec.ts`,
  `lakeside-sprites.spec.ts`, and additions to `lakeside-dressing.spec.ts`,
  `lakeside-grass.spec.ts` and `lakeside-chunk.spec.ts` (the probe and the
  look switches stay out of the chunk).
- Captures and numbers: `docs/review/3d-look/lake/` (`results-before.json`,
  `results.json`, pairs). **The High set for the PR body** is
  `lake-start-high-{day,dawn,dusk,night}-before-after.jpg` and
  `lake-shore-high-{day,dawn,dusk,night}-before-after.jpg`.

## Behavior (decided)

- **The fisher is lit by the lake's light, with no floor.** At night that
  makes the fisher as dark as the deck it stands on (sprite L/ring 1.74 →
  1.04), with the moon's rim on its edge. This is the rule the camp and the
  room already light their actors by. Confirmed by the owner on
  2026-11-25 (option A, over a night legibility floor of about 1.3 times
  the deck).
- **The lake keeps no tone curve.** ACES would widen the spread by 0.6 here
  (doc 44 §5.3 keeps the lake's pipeline).
- **The jetty's contact is in the surfaces' shaders**, not a blob: the deck
  stands in the swell, where a flat quad would cut in and out of the waves.
- **No blob in the water**: reeds, pebbles, lily pads and the mooring post
  stand in it.
- **The shared billboard and `ContactShadows` are untouched**: the room's
  chunk is 16 B under its cap. The lake's fixes are lake-side.

## Checks

- `pnpm run test:dir src/app/features/fishing`: 27 files, 268 tests, passed.
- `pnpm run typecheck`: exit 0. `pnpm run lint`: exit 0 (0 errors, 142
  existing warnings, none in a touched file). `pnpm exec eslint --no-cache`
  over the touched `src` files: exit 0.
- `pnpm run test` (once): 1,674 of 1,675 files passed (31,479 tests, 17
  skipped). The one failure was this job's: `shader-pow-base.spec.ts` wants
  every `pow` base wrapped in a guard, and the grade's new sRGB transfer
  clamped its input a line earlier. Wrapped (`aa7c198f7`), and that spec,
  `material-grade.spec.ts` and `lakeside-dressing.spec.ts` pass; the full
  suite was not run a second time.
- Bench and chunk: doc 79 §9 (about 5% at Low on SwiftShader, one draw more;
  chunk 129,750 B gzip of 150 KB).
- The fleet e2e guard over `e2e/tests/fishing-3d.spec.ts` and
  `e2e/tests/native-home-pond-ambience.spec.ts` on the final bundle: 2
  passed (45 s).
- `pnpm run lint:spelling`: clean after this note.
