# Wiki: the flowers page states every planting rule and shows the time-lapse (#4607)

Owner (#4607): "write or update that wiki page with every rule. Reachable
again from the wiki."

## What changed

- **`flowers` section** (`features/wiki/wiki.content.ts`). The id is
  unchanged, so the planting guide's "Read more" still opens it. The old "A
  watered plant grows one step a day" text is gone. New topics, in order:
  How a flower grows (with the stage table and the time-lapse), Watering,
  Compost, How a watered flower looks, Looking after a flower, Wilting and
  weeds, Breeding and color. Watering cans, Friends/residents/seasons,
  Radiant flowers and Rewards were kept, with the breed cap now quoted.
- **Every number is computed.** It comes from `BALANCE.gardenGrowth`,
  `BALANCE.gardenV2`, the `flower*` knobs, `plotRainChance` and
  `stageFraction` (garden-growth). The exported constants are
  `FLOWER_STAGE_HOURS`, `PICK_REGROW_HOURS`, `SLOW_FLOWER_SPECIES`,
  `FLOWER_GROW_TIME_SENTENCE` and `FLOWER_STAGE_TABLE`.
  `SLOW_FLOWER_SPECIES` is the species rows whose `growHours` is above the
  default. None are today, so the page says every species takes the same
  24 hours, and it names any slower species that is added later.
- **The Reviver Seed Bed** paragraph in `home` described the same old rule
  ("Water it each game day … and it ripens"). It now quotes
  `CROPS.reviver.growHours` (48) and the watering boost.
- **Features line**: "Flowers that grow on the server's clock, and breeding
  for new colors."
- **Figure block.** `WikiFigure` (`kind: 'planting-timelapse'`, `caption`,
  `journalAction?`) in `wiki.models.ts`, rendered in `wiki.component.html`
  as `PlantingTimelapseComponent` plus the caption. In the Journal only, it
  also shows `planting-guide-button/` (`WikiPlantingGuideButtonComponent`),
  a `libGameBtn variant="secondary"` labeled "Open the planting guide" that
  calls `PlantingGuideService.show()`. README has a Figures section.

## Behavior (decided)

- **The button is its own component.** The public /wiki never renders it,
  so `PlantingGuideService` (and the garden and save services under it) is
  never built there. Injecting the service in `WikiComponent` would have
  built them on /wiki.
- **Guide over Journal.** The guide opens over the Journal. Its "Read more"
  closes the guide and calls `openJournal`, which returns the open
  Journal's promise. The player ends up back on the page, with no second
  Journal.
- **Language.** The time-lapse's captions are the game's i18n keys, so the
  figure carries `lang` = the active language (like the Co-op turns block).
  The wiki's own caption and button label stay English, in
  `wiki.content.ts`.
- **Inspecting a plant.** No inspect card is in the game yet
  (`GardenService.growthStatus` has no UI caller). The topic says a flower's
  look tells its stage, and a `note` says there is no card yet showing the
  exact progress or the next stage's time. Rewrite that note when the
  inspect ticket lands.
- **Watered look.** On the plot, a bloom wears the `Aqua_Ring` sparkle and a
  younger plant a smaller damp mark. The time-lapse draws dark soil and a
  sparkle, and the page says both.

## Verification

From `apps/pmd-online` (after `pnpm run generate:contracts` and the library
builds in this fresh worktree):

- `pnpm run test:dir src/app/features/wiki`: 12 files, 208 tests passed.
- `pnpm run lint`: exit 0. `pnpm run typecheck`: exit 0.
- `pnpm run test`: 1600 files, 27,597 passed, 17 skipped.
- `pnpm run lint:spelling` after this note.
- New specs: `wiki.content.spec.ts` "Growing flowers" holds each number to
  its `BALANCE` source, the species rows and the time-lapse's own frames.
  `wiki.component.spec.ts` checks that /wiki draws the figure and has no
  button, and that the Journal shows the button, which calls `show()`.
