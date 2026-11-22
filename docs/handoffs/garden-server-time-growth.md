# Garden: planted beds grow from a mound to bloom on the server clock (#4607)

Owner playtest: "I just bought pink lavender seeds, and when I planted them,
they became a flower immediately … should start out as a little dirt mound …
grow to a flower after 1 day … real life server time (24 hours)."

## What changed

- **Planting.** `sownBedState` (`shared/lib/garden/garden.ts`) is what
  `HomeEditorStore.candidate` stamps now: a `seed`, unwatered, `plantedAt` =
  trusted `ServerClock.now()` (undefined when untrusted). Seed bags, a
  harvested crop and the F3 reset plant the same way. `initialFlowerState` /
  `plantedFlower` are unchanged, so camp-seeded and starter beds still arrive
  grown.
- **Growth** is `shared/lib/garden/garden-growth.ts`:
  `(now - plantedAt + boostMs) / growMs`, with the rungs at
  `BALANCE.gardenGrowth.stageAt` (1/3, 2/3, 1). Compared in whole ms. Stages
  latch upward.
- **Watering** (the can, rain, a Grass-type resident) adds
  `wateredBoostHours` (6), once a game day. Compost adds
  `gardenV2.compostBoostHours` (8; `compostStages` is gone). `boostCeiling`
  stops a boost at growth 1. Pick re-anchors the bed at the bud threshold.
- **The roll** settles growth at each boundary's instant (`gameDayStart`,
  memoized), and only then pollinates. A parent must have been open since the
  ending day began (`bloomedAtMs`). Dry days count from no earlier than the
  day a bloom opened. Bred seeds get `plantedAt = gameDayStart(birthDay)`.
- **GardenService.** `rollTo` = the day roll (`rollDays`) + `settleNow` (trusted
  only, `migrate: true`, Ledger then layout). `start()` (called from
  `app.component.ts`) arms a timer for the next threshold. `growthStatus(item)`
  is there for the inspect ticket. `debugGrowHours` backs the F3 panel.
- **Wire and mirror.** `PlacedItemState` has `plantedAt` and `boostMs`.
  `sanitizeFlowerState` clamps both (`plantedAt` to the contract range, and
  with `nowMs` no more than `plantedAtSlackMs` ahead; `home-snapshot.ts`
  passes `Date.now()`), so visitors see them.
- **Test API.** `gardenState()` rows carry `plantedAt`, `boostMs` and
  `nextStageAt`. `__pmdTestApi.settleGarden()` is new.
- **Text.** These en.json lines changed: `done.pick`, `done.compost`,
  `roll.grew`, `roll.bloomed`, `roll.quiet`, `refused.nothing-to-speed` and
  `interact.sleep.confirm`. `devTools.home.gardenGrowHours` and
  `gardenGrewHours` are new. Docs: doc 31 §2.1 and `docs/debug-tools.md`.

## Behavior (decided)

- **A longer `growHours` on one row:** `crop_bed_reviver` takes 48 h. A
  Reviver Seed is a combat item that took three watered days under the old
  rule, and at 24 h one bed would fill the plot's daily harvest cap alone.
  Every flower species keeps the default, 24 h.
- **Untrusted clock:** no `plantedAt` is ever written, and no boost is added.
  Watering still stamps the day. Compost on a bed with no `plantedAt`, or on
  an untrusted clock, refuses with `nothing-to-speed`, whose line now says
  "right now".
- **Migration** anchors a growing bed at the START of its rung (no progress
  credited within it).
- **The roll's boundary settle does not migrate.** A bed planted offline is
  anchored at the first trusted live settle, never at a past boundary. So for
  legacy growing beds (no `plantedAt`), a long absence and daily visits can
  anchor them at different instants. The offline-equals-daily guarantee
  holds for beds that have a `plantedAt`.
- **The timer only settles when the garden pointer is already today.** A
  morning not rolled yet stays the entry points' job to roll and narrate.
  Settling past it first would also land rain's boost late.
- **Narration:** a live settle that moved a FLOWER sets `rolled: true`, so
  the plot says `roll.grew` / `roll.bloomed`. Those lines no longer say
  "overnight". A crop-only change just redraws.
- `debugAdvanceDay` settles at the boundary it rolls to, which may be in the
  future. It is exempt from the clock gate, as it always was.

## Verification

- `pnpm run typecheck` (all five projects, e2e included), `pnpm run lint`
  (exit 0), `pnpm run validate:story-keys`, `pnpm run i18n:state -- --check`.
- `pnpm run test`: 27,338 passed. Two failed in `ui-colours.config.spec.ts`
  (`--pmd-info` / `--pmd-warn` spelled outside their definition). Both are in
  `features/restaurant/ui/dialog/zosma-row/zosma-row.component.ts` from main's
  #1709, which this branch does not touch.
- New specs: `garden-growth.spec.ts`. It covers the lavender mound timeline
  (t, +8, +16, +24 h), watered blooms at +18 h, untrusted grows nothing,
  legacy seed migration, blooms stay, and a 5-day catch-up equal to 5 daily
  visits. `garden.service.spec.ts` has a "growth on the server clock" block,
  and the editor store has a placement spec.
- `e2e/tests/garden-breeding.spec.ts` now plants mounds, grows them by pinning
  the server clock 24 h ahead and calling `settleGarden()`, and walks a bred
  seed's ladder at +8/+16/+24 h from its `plantedAt`. It is typechecked only:
  fleet jobs cannot run Playwright, so CI runs it.
