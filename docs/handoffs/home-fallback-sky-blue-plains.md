# Sky Blue Plains native home handoff

## Source and base

- Native source inspected: `docs/reference/zone-paintings/staging/feature/zone/sky-blue-plains.png`
- SHA-256: `df7403555a66878c0e66f0eb1eef7c27d6e44cead039025d9b833ebfba453cae`
- Native dimensions: 456×336; map points at the existing CDN key `feature/zone/sky-blue-plains.png`.
- Base: `a30710f8ed872496a053e733e49a019e3506d6f7` (`origin/main` at authoring time).
- Implementation commit: `4c56061876ba44f7af25837ec5960a87798df2c2` (map, emitted fixture, geometry spec).

## Native review and behaviour (decided)

The painting has a mountain and sky band across the north, a grassy bowl with a single central tree, cliff/edge painting along both sides, and rocky outcrops in the lower corners. The HSL mask was used only to seed rectangles. Its saturation floor was lowered to include the visibly pale mint grass; collision was then reviewed against the native image. The northern band, side cliff faces/edge painting, central tree trunk, and lower rocky outcrops remain solid. Walkable ground is the connected grass clearing and its eastern approach; no water, lava, or other terrain meaning is inferred from the art.

Stations keep the native home set: spawn `(360,220)`, house door `(100,232)`, and sign `(160,256)`. The house sits in the western grass opening, with its native 112×112 art bounds clear of authored colliders and its south approach available. The sign is separated enough to retain an unambiguous prompt. The eastern Hub exit is `(440,200,16,40)`, reached from the grass strip at the spawn's y coordinate before the solid map boundary. There is no wares station or NPC.

The obstacle fixture was emitted from this map with `pnpm run emit:map-obstacles zone-sky-blue-plains`; it is not a reduced hand-authored model. The geometry spec compares map and fixture data, checks negative scenery witnesses at the northern mountains, tree, and both foreground rocks, uses the roster's smallest/largest walking and largest animation bodies, proves the station prompts and south door approach, fills the tier-one yard capacity through `blockedYardCells` and `validatePlacement`, and walks the east Hub trigger.

## Validation and limits

- `pnpm run test:dir src/app/core/scenes/plot/zone-sky-blue-plains.geometry.spec.ts`: passed (7 tests).
- Scoped ESLint on `zone-sky-blue-plains.geometry.spec.ts`: passed.
- `NODE_OPTIONS=--max-old-space-size=4096 pnpm run typecheck` (app and spec projects): passed. The default-heap run exited 134 at 2 GiB before diagnostics; the same projects passed with the app's normal incremental cache and a 4 GiB heap.
- Full combined-batch lint, typecheck, Angular unit suite, content/build and browser gates remain for the operator's final cohort validation. E2E is left to CI.

No source image bytes, dimensions, CDN key, terrain registry, or shared integration paths were changed. There are no known geometry limitations for the authored home.
