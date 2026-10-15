# Frigid Cavern native home geometry handoff

## Source and review

- Base: `a30710f8ed872496a053e733e49a019e3506d6f7` (`origin/main` at job start).
- Painting: `docs/reference/zone-paintings/staging/feature/zone/frigid-cavern.png`.
- Verified SHA256: `5ac035434128587929a688d4f0eb41907db453dadeb73845cc8b6ba81efc1ab1`.
- Native dimensions and CDN key are preserved: 480×360, `feature/zone/frigid-cavern.png`.
- Reviewed the image directly before authoring. The upper edge is an ice wall with raised shelves/stairs; the large side banks are cliffs; the lower middle is an open snowfield connected to the circular snowflake plaza. The small isolated ice rocks on the lower margins remain obstacles. No water or lava is depicted or declared.
- Ran the existing `author:zone-collision` pipeline against the native PNG to establish the seed, then reviewed and replaced its HSL-derived walkability with a native-pixel mask following the pictured basin, lower snowfield and east snow passage. The generated obstacle layer is 40 rectangles; `emit:map-obstacles zone-frigid-cavern` produced the committed fixture directly from that map. No source art, CDN path, or dimensions changed.

## Anchors and route rationale

- `spawn` (432, 160) is on the east snow passage beside the east-edge hub exit (472, 152, 8×32). Its arrival body clears the ice/cliff boundary, and the fixture identifies it as entering west.
- `house` (240, 326) puts the door in the wide southern snowfield. It has a reachable south-side approach, with the 112×112 house and 80×80 tent art boxes inside native bounds and outside scenery collision.
- `sign` (176, 286) is a separate prompt on the west side of the same clearing, at least one station radius from the house.
- The reach spec walks from the east arrival to the house and walks east into the real hub strip for every `rosterBodies` frame size. It also checks standable negative witnesses on the upper ice wall/stairs, west/east cliff banks and isolated ice rocks, plus tier-one yard capacity against `blockedYardCells` and both full house art boxes.
- No wares station, NPC, pond, river or other unsupported home semantics were added.

## Behaviour (decided)

Treat the snowflake plaza as continuous ground with the surrounding snow basin, while keeping the pictured upper shelves/stairs and cliff banks solid. Use the open east snow passage as the Hub connection and the lower central snowfield for the house and yard. This follows the visible floor continuity and keeps the fallback native to the painting.

## Verification and limits

- Focused geometry suite: `pnpm run test:dir src/app/core/scenes/plot/zone-frigid-cavern.geometry.spec.ts` — passed (8 tests, including roster-sized walkers).
- Scoped ESLint and app/spec `pnpm run typecheck` — passed (the typecheck used `NODE_OPTIONS=--max-old-space-size=4096`; Node's default heap was insufficient on the first attempt).
- Full batch lint, app/spec typecheck and Angular unit suite remain pending for the operator's combined six-map validation. E2E remains with CI.
- This deliverable adds geometry and reach evidence only. Terrain registry and home-service integration remain in the separately held operator batch.

## Commit

Map, fixture and initial geometry spec: `d63dccc070d8f0b2c86aee7cc1052703cb1c2c72`.
Roster-sized reach coverage: `e083263dfb163580ca2ebc948b357fcfda3b464a`.


## Operator post-house correction (ticket2558, local cohort)

The original eight-test receipt above applies to PR968's original source, not
this strengthened successor. Real `mapReach` with `houseSolidBox` showed the old
direct diagonal stops against the house. Its old door at(240,330) also made the
real room-return position(240,346) exceed the native360px bound: the16px body
shifted down8px reaches y362. This is an actual coordinate failure, not a slower
browser or a reason to expand world bounds.

Move ONLY the house marker four native pixels north, to(240,326); the room-return
porch is now(240,342), body bottom358. Collision, other stations, exit, painting
and dimensions stay unchanged. Re-emit the fixture through the existing emitter.
The inspected snow route passes(296,160) and(296,334) around the house's eastern
side; the reverse walk leads from the real room-return porch back to the east
road. No rock/cliff collider is removed to manufacture that route.

The updated roster-body regression mounts actual tent/house solids before checking
arrival, west walk, every route leg, separate nearest prompts, southern approach,
room-return bounds, reverse exit and all five existing negative scenery witnesses.
It also runs actual `validatePlacement` on flood-reachable yard cells, satisfying
four real tier1 placements for both structures, rather than counting unoccupied
cells without walking access. The original native image/fixture/full-art checks
remain. Pure actual-helper authoring probes show old330px porch refusal and new
326px arrival/return/placement success. These probes are not a substitute for the
root's single combined six-map test/type/lint gate, which is still pending.
No source files outside the four declared Frigid paths changed in this correction;
no tests, compilers, builds, browsers, publication or asset mutations were run.
