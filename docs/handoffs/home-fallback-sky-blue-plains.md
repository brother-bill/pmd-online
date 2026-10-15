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

The obstacle fixture was emitted from this map with `pnpm run emit:map-obstacles zone-sky-blue-plains`; it is not a reduced hand-authored model. The geometry spec compares map and fixture data and retains negative scenery witnesses at the northern mountains, tree, and both foreground rocks. For each of the roster's smallest/largest walking and largest animation bodies it now mounts the actual tent or house solid, verifies distinct nearest-target prompts, and proves the south door approach and the room-return body at door +16px stays on native ground and inside the canvas. The return walk follows the southern grass lane at y=256 around the central tree to the spawn and then the actual east Hub trigger. For both structures and all three real bodies, four actual tier-one flower placements must pass `blockedYardCells`, reach with the structure mounted, and `validatePlacement`.

## Validation and limits

- Original worker baseline only: `pnpm run test:dir src/app/core/scenes/plot/zone-sky-blue-plains.geometry.spec.ts` passed (7 tests), before the post-structure coverage amendment.
- Original worker baseline only: scoped ESLint passed before this coverage amendment.
- Original worker baseline only: `NODE_OPTIONS=--max-old-space-size=4096 pnpm run typecheck` (app and spec projects) passed. The default-heap run exited 134 at 2 GiB before diagnostics; the same projects passed with the app's normal incremental cache and a 4 GiB heap.
- Post-review amendment: direct probes of the genuine `mapReach`, `houseSolidBox`, `blockedYardCells` and `validatePlacement` helpers succeeded for all six structure/body combinations: the full return body is standable, southern access and both prompts remain, every leg around the central tree and the east exit works, and four flower placements are valid. These are authoring probes, not a substitute test runner or a new type/lint/browser result. No map coordinate or emitted fixture change was necessary.
- Root owns one combined six-map focused geometry/type/lint gate. No Vitest, compiler, lint, build or browser run was performed for this amendment. Native rendered acceptance remains separate.

No source image bytes, dimensions, CDN key, terrain registry, or shared integration paths were changed. There are no known geometry limitations for the authored home.
