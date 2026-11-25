# Colosseum 3D: one light for the stone and the cards — #4855

Parent #4819. The method and every number are in
`docs/design/80-colosseum-3d-look.md`. This note covers what a reviewer or
the next job needs.

## What changed

- `features/colosseum/view-3d/colosseum-3d-scene.ts`: one light
  (`COLOSSEUM_3D.light`) for the stone (Lambert) and every fighter, host and
  prop card (`cardLight`, as the camp's and room's actors are lit). At High
  the sun casts a shadow from the bowl, drawn once a pit. A heightfield sun
  test (`heightGrid` / `sunVisibility` in `colosseum-3d-arena.ts`) shades
  the cards and crowd where the stone is shaded. There is a contact blob
  under fighters, hosts, props and every crowd body.
- `colosseum-3d-cards.ts`: card and crowd programs decode texels to linear,
  multiply by `uLight` (the crowd adds `uSunLight` × each seat's sun share),
  take the scene's fog and end in three's tone-mapping and color-space
  chunks.
- `colosseum-3d-probe.ts` and `scripts/probe-colosseum-3d-look.cjs`: doc
  79's method on this view, behind `__pmdTestApi` only, in a chunk of its
  own. The probe pauses at the bout's bell (the presenter's `play` is
  wrapped once to call the scene's `setPaused`), so before and after are
  the same frame.
- Captures: `docs/review/3d-look/colosseum/{before,after,pairs}/`.
  `before` is built from 96aa88f6e (the commit before the lighting work).

## Behavior (decided)

- **No tone curve, exposure 1.** ACES doubles the light spread (0.073 →
  0.127), sends the warm spread back to 0.26 and changes 42% of the frame.
  The J toggle shows the same bout as the 2D painting, so the 3D view keeps
  the painting's values (doc 80 §5). Other exposures were not measured.
- **A standing card takes 0.95 of the stone's top light**, as a riser does.
  Unlit cards would bring the light spread to 0.008 but triple the warm
  spread (0.134), which was the bigger fault.
- **The shadow map is High only.** At Low, nothing casts and the sun test is
  skipped, so the cards and the stone still agree.
- The side rings are hidden in the probe's captures as UI, the way doc 79
  hid its outline rings.

## Measured (High, bout 4, SwiftShader)

| | light spread | warm spread | fighter contact |
|---|---|---|---|
| before | 0.084 | 0.250 | 0.945 |
| after | 0.073 | 0.033 | 0.914 |

The chunk went from 106,696 B to 108,594 B gzip, under the 120,000 B cap.

## Merge with main

`origin/main` (a37ed0880) was merged in: the shared light rig
(`shared/lib/three/stage-look.ts`, #4819) and the room and yard on it
(#1859, ACES). Nothing the Colosseum view imports changed. The probe was
re-run on the merged build: the fighters' masks match the committed `after`
set pixel for pixel, and its numbers agree within 0.004. Doc 80 §5 now says
why this view stays off the rig's ACES.

## Checks (on the merged tree)

- `pnpm run test:dir src/app/features/colosseum`: 43 files, 480 tests passed,
  including `colosseum-3d-chunk.spec.ts`'s cap.
- `pnpm run lint`: exit 0 (no warnings in the touched files).
- `pnpm run typecheck`: exit 0, all five projects.
- `pnpm run test`: exit 1: 1669 of 1671 files and 31,358 tests passed; 3 tests in 2 files failed, both outside this change and failing on origin/main a37ed0880 too (the diff touches only `features/colosseum`, docs and the probe script, so every input those specs read is main's): `furniture-sets.config.spec.ts` (the Wares set slots' pool vs `WARES_CATALOG`) and `shop.config.spec.ts` (two scroll-rotation tests; `hearth_work_table` has no scroll source).
- The fleet e2e guard ran `e2e/tests/colosseum-solo.spec.ts` and
  `e2e/tests/colosseum-reload.spec.ts`: 2 passed (1.1 min).
- `pnpm run lint:spelling`: clean.
