# Inspecting a plant shows its stage, time left and water (#4607)

Fleet job 6697, 2026-11-22. Owner (#4607): "Inspecting a plant shows its
stage, time to the next stage and whether it is watered."

## What shipped

- `features/home/lib/garden-status.ts`: a pure module. `gardenStatusLine`
  turns `GardenService.growthStatus(item)` into keyed sentences: the name,
  where the bed stands, and its water. For example: "Pink Lavender. Sprout:
  a bud in about 9 hours. Not watered today." / "Pink Lavender. In bloom.
  Watered today." / "Pink Lavender. Wilting: water it today or it is lost."
  A crop's top rung reads "Ripe", and its next step "ripe in about N hours".
  `renderGardenStatus` resolves the nested phrases through the scene's
  `storyText`.
- The rounding rule is `gardenEtaPhrase`. Due already: "any moment now".
  Under 60 minutes: "in under an hour". Anything longer rounds to the
  nearest whole hour, with the half hour rounding up: 1 h 29 min is "about
  an hour", 1 h 30 min is "about 2 hours". On an untrusted clock, or for a
  bed with no `plantedAt` yet, no time is shown: "Sprout: waiting for the
  server's clock to tell how long it has left."
- `PlotScene.tendFlower` now always opens the choice list, even when Water
  is the only verb. The status line is the prompt, in place of the removed
  `story.home.garden.verb.prompt`. Water stays first, and the first option
  is the focused one. A crop bed goes through the new `tendCrop` and its own
  list (`crop-verb`): Water while it grows, Harvest once ripe, then Leave it.
- A visitor gets the status line too (`inspectAsVisitor`). On a live visit a
  flower's list offers the visitor's Water (the old `waterAsVisitor`). On any
  other visit the status line is read out, followed by the read-only refusal.
- Walk-up prompt: `waterLabel` (was `waterLabelKey`) uses
  `gardenWaterPrompt` and adds the stage, as "Water · Sprout", "Watered · In
  bloom" or "Water (wilting) · Wilting". A crop's "Watered" now reads its own
  water stamp. Before, a crop always said "Water".
- Arrival: `playHomeStory` ends with `maybeShowPlantingGuide`. It runs after
  the thank-you, the welcome and the ground offer, calls
  `PlantingGuideService.maybeShow()`, and only does so on the owner's own
  plot (no visit, no room scene, no map preview, the stage still current).
  This is the second caller the guide ticket left open, and it covers cans
  that came from grants, trades or old saves.
- Text: `story.home.garden.status.*` in en.json. Stage words reuse
  `story.home.garden.stage.*`, and flower names reuse the color and species
  keys. Every key in the module is a spelled literal, so `i18n-keys.spec.ts`
  needed no new family. `i18n/translation-state.json` was updated with
  `pnpm run i18n:state`, and es and ja are left for a translation pass.
- The 3D camp and room go through the same scene (the walk frame's prompt and
  the same story box), so 2D and 3D both get this.

## Fixed on the way

`main` did not typecheck. The planting guide (#1717) read
`WATERING.glintParticle`, and the watered sparkle (#1727) renamed that sheet
to `WATERING.sparkleParticle` (`Screen_Sparkle_RSE`). The time-lapse's
watered frame now takes frame 0 of the sparkle sheet, which matches the
plot's new watered look, and its spec follows.

## Behavior (decided)

| Decision | Alternative, and why not |
|---|---|
| "Time to the next stage" means the next rung (seed → sprout → bud → bloom). The brief's example "Sprout: in bloom in about 9 hours" was read as illustrative. | Time to bloom. The owner's own sentence says next stage, and `growthStatus` gives only `nextAtMs`. |
| A ripe crop offers Harvest only, and a growing one Water only, each with Leave it. | Water and Harvest together on a ripe bed. A ripe bed has nothing left to drink for, and Water first would move the harvest one press further away. |
| A flower is named by the color its genes bloom ("{{colour}} {{species}}"), not by its shop row. A crop is named by its row. | The row's name ("Pink Lavender"), which is wrong for a bred seed of another color. |
| A wilt is one sentence for stage and water, either "water it today or it is lost" or "watered today: it will be back in bloom tomorrow". | A separate "Not watered today." line. On a wilt the water is the whole message. |
| A visitor with nobody to ask hears the status line and then the read-only refusal. | The status line alone, which would hide that the bed cannot be touched. |
| The guide is not held back by a 3D view being up. | Holding it like the camp stories. It is a dialog, not a scene staged on the camp. |
| Sentences are joined with one space in every language. | A per-language joiner. Nothing else in the packs has one, and ja reads fine with the space. |

## Verification

From `apps/pmd-online`: `pnpm run lint`, `pnpm run typecheck`, `pnpm run validate:story-keys`, `pnpm run i18n:state -- --check` and `pnpm run lint:spelling` passed. `pnpm run test:dir` over `features/home/lib`, `features/home/scenes`, `features/home/ui/planting-timelapse` and `i18n-keys.spec.ts` passed (83 files) after `plot.scene.spec.ts`'s fade fixture got a `plantingGuide` stub. The one full `pnpm run test` passed: 1601 files, 27,627 tests, 17 skipped. No Playwright run (fleet jobs cannot run it), and no e2e journey presses a bed or arrives home holding a can.
