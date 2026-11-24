# The 3D scale standard (part of #4859, fleet job 6893)

The owner, 2026-11-24: "some fences are hugely tall compared to the pokemon
sprites, we need to make sure the size of all of our 3d objects are relative
to each other and scaled correctly/realistically."

Base: `f863d538f` (`main` at authoring time). The job ran in two sittings.
The first stopped at a usage limit, and the runner committed its work as
`cd5722b70`. The second made the review sheets and the before/after stills
and fixed the two checks that were red.

## What shipped

1. **The standard**, [doc 80](../design/80-3d-scale-standard.md).
   - The ruler is the leader as both 3D views draw it: Pikachu's Idle,
     30 texels at 1/32 world unit, so 0.9375 world units, called **1 L**.
   - 1 PMD meter is 2.34 world units (Pikachu is 0.4 m). The tall
     Pokémon is Dragonite, 1.2 L.
   - Each class has a target and a band, in L: fence, stool, seat, table,
     counter, surface, bed, piece, large, lamp post, sign, stall, tent,
     structure, tree, plant, flower, pickup, landform. Doors and eaves are
     rules on the `structure` band.
   - The numbers live in `src/app/features/home/config/model-scale.config.ts`.
2. **The measure.**
   - `scripts/measure-camp-models.ts` (`pnpm run measure:camp-models`)
     measures the camp's own files: scenery, houses, tents, flowers,
     pickups. It writes `camp-model-bounds.generated.ts` beside #4869's
     `furniture-model-bounds.generated.ts`.
   - `src/testing/model-scale-audit.ts` (`pnpm run audit:model-scale`)
     stands each model through its view's real stand code and computes its
     drawn box, its ratio to the leader and its ratio to its class target.
     It covers 410 rows, room, yard and camp.
3. **The review**, [`docs/review/3d-look/scale/`](../review/3d-look/scale/README.md).
   - `sheet-01.jpg` to `sheet-16.jpg`: every model at its drawn size
     between a Pikachu and a Dragonite, outliers first, with its class band
     behind it.
   - `before-after/`: the Cliff camp and a furnished room at High.
   - The generated table is there too.
4. **The fixes, by data, fences first.**
   - The Cliff's rail fences (`SCENERY_RUNS`, `sceneryPanels` in
     `camp-3d-scenery.ts`) stood 0.48 L to 1.80 L, because a piece's
     `scale` raised the fence as well as lengthening it. Each piece is now
     a run of panels at 0.45 L, as long as before.
   - The Fence Post furniture stood 0.37 L in the yard and 0.22 L in the
     room. It now stands 0.37 L in both (`furniture3dOwnSize`,
     `FURNITURE_3D_OWN_SIZE_FIT`).
5. **The guard**, `src/app/features/home/lib/model-scale.spec.ts`.
   - It fails a model outside its class band with no exception, and an
     exception whose row has come back into band.
   - It fails a shipped camp or room model with no measured box.
   - It fails a piece that stands at different sizes in the room and the
     yard, and a stale review table.

## Re-export list (the three exceptions)

The details are in `MODEL_SCALE_EXCEPTIONS` and the review's README:

- `tent`, the yard Tent piece, 0.87 L. Cure: a 3 × 3 footprint, or a
  re-export wider than deep.
- `market_stall`, 0.64 L. Cure: a 2 × 2 footprint, or a re-export a third
  as deep as wide.
- `scenery_dead_tree`, the Canyon's nine trees, 1.07 to 1.28 L. Cure: a
  re-export a third as wide as tall.

## Behavior (decided)

- **The meter is a PMD meter.** It is anchored on the sprites, not on
  human furniture. A real 1 m fence would stand 2.5 L, which is the bug the
  owner saw. Every class is sized to the Pokémon who use it.
- **A long fence is more panels, never a taller fence.** A rail fence's
  `scale` is now its length only.
- **The furniture classes reuse the fit audit's height bands**
  (`FURNITURE_3D_HEIGHTS.bands`), restated in L. The spec holds the two
  tables equal, so there is one set of numbers.
- **An item out of band that no data fix can bring in becomes an exception
  that names its cure.** A model is never stretched past its footprint.
- **The tent and the stall are left low rather than given bigger
  footprints.** A footprint change moves gameplay (placement, saved
  layouts), so it is the owner's or a later ticket's call.

## Second sitting: what changed

- `camp-3d-biome.spec.ts`: the Cliff test counted solid placements, and a
  run's panels share their piece's box. It now counts distinct boxes, five
  as before.
- `furniture-3d-fit-audit.spec.ts`: an unused import was dropped, which
  lint had failed.
- The review's sheets and before/after stills, with README notes on what
  each one shows.

## Captures, and what they show

All are SwiftShader at the High preset. Before is a build of `main`'s
`src/`, after is this branch's.

- **The Cliff camp, day, start camera.** The rail fence across the top of
  the frame went from two panels nearly twice the leader's height to seven
  low panels.
  - The yard was staged with five Fence Posts and a Tent, but they stand by
    the house, outside the start camera's frame.
  - The red-marked posts on the left are the camp's lot signposts (in band)
    and are the same in both.
- **The furnished room.** The two Fence Posts on the back wall grew from
  0.22 L to 0.37 L. Nothing else moved.

## Verification

- `pnpm run lint`: passes.
- `pnpm run typecheck`:
  - The app and scripts projects fail on `RTCStatsReport` in
    `features/multiplayer/lib/observed-peer-connection.ts` and
    `services/party-session.service.ts`. This branch does not touch those
    files, so the failure predates it.
  - The spec, editor and e2e projects run one by one with `tsc` are clean.
- `pnpm run test:dir src/app/features/home`: green.
- `pnpm run test` (the full suite): 1665 files and 30,753 tests passed, 17 skipped.
- No e2e spec was added or changed.
