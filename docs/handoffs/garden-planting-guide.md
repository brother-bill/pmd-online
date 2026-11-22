# Planting guide with a looping time-lapse (#4607)

Fleet job 6679, 2026-11-22. Owner (#4607): "when getting a watering can for
the first time, maybe showing a preview in the dialog of how flowers works /
transitions / time lapse and points to the wiki if more info is needed."

## What shipped

- `features/home/lib/planting-timelapse.ts`: the pure frame model. Five
  frames (mound, sprout, bud, bloom, watered bloom). Hours come from
  `growMsFor` / `thresholdMs` and `BALANCE.gardenGrowth` (today 0, 8, 16, 24,
  and 6 for the watered frame). The rules' numbers come from
  `plantingGuideNumbers()`.
- `features/home/ui/planting-timelapse/` (`PlantingTimelapseComponent`,
  standalone, so the wiki ticket can reuse it). It draws from the stage
  strips the way `flowerEditorThumb` does: the base frame, plus the petals
  frame multiplied by the bed color and masked. The watered frame adds a dark
  soil patch and frame 0 of `WATERING.glintParticle` (`Aqua_Ring`), read off
  the particle manifest the hub loads. If the manifest is not loaded, it
  draws a small star in the radiant sparkle's color instead. Each frame is a
  `role="img"` named by its description, with a visible caption. Pause is a
  `libGameBtn variant="secondary"` with `aria-pressed`. Under reduced motion
  (OS or in-game, live) it shows a still row of all five frames, with no
  timer and no Pause.
- `features/home/ui/dialog/planting-guide-dialog/`
  (`PlantingGuideDialogComponent`): five rules, the time-lapse, and "Read
  more in the Wiki", which closes the guide and then calls
  `HANDBOOK.openJournal('flowers')`. The dialog key is
  `core/dialogs/planting-guide.dialog.ts`, and `providePlantingGuideDialog()`
  is called in `app.config.ts`.
- `features/home/services/planting-guide.service.ts`: `maybeShow()` opens
  the guide once per save when `GardenService.hasWateringCan()` is true, then
  sets the story flag `garden.planting-guide.seen`. Calls that arrive while
  one is still deciding share its answer, so the shop and the plot asking at
  the same moment open one guide. `show()` opens it whatever the flag says
  (for the wiki ticket).
- Kecleon shop: buying any watering can tier sets `plantingGuideDue`. Once
  the press's own focus handling has run, `offerPlantingGuide()` calls
  `maybeShow()` after the next render. The guide stacks over the counter, and
  the CDK returns focus to the shelf cell when it closes.
- Text is under `story.home.garden.guide.*` in en.json. The template-built
  `frame.*.caption` and `frame.*.description` families are registered in
  `i18n-keys.spec.ts`. `i18n/translation-state.json` was updated with
  `pnpm run i18n:state`.
- `BALANCE.gardenGuideFrameMs` (1600) sets the loop: 8 s in all, so the
  Pause is required (WCAG 2.2.2).

## Behavior (decided)

| Decision | Alternative, and why not |
|---|---|
| The frame's X is the guide's only Close. There is no footer Close button. | The brief lists "Close", but the frame comment and #3392 rule out a second button named Close. Close is still there: the X, B or Escape. |
| "Read more" closes the guide before opening the wiki. | Leaving it open would stack the journal on top of a guide that has already done its job. |
| The flag is set after the dialog opens. | Setting it first would lose the guide for good if the open threw. Setting it after means a failed save write shows the guide once more, which does no harm. |
| The guide opens from `act()`'s `finally`, after the next render. | Opening inside `buy()` would let `returnToShelf()` move focus behind the guide, and the CDK would remember a panel button the purchase had just removed. |
| The default species is the daisy (`FLOWER_SPECIES_ROW.daisy`), the first one on sale. A `furnitureId` input changes it. | Any species works. The daisy grows in 24 h, the same as the rules text. |
| Pause keeps the visible label "Pause" and shows its state with `aria-pressed`. | Swapping the label between Pause and Play while also using `aria-pressed` would announce a state that contradicts the name. |

## Left for other tickets

- The second `maybeShow()` call, on arriving at your own plot (the inspect
  ticket). That call is what covers cans from grants, trades and old saves.
- The wiki's use of `show()` and of `PlantingTimelapseComponent`.
- es/ja translations of the new keys. They count as stale, which is expected.

## Verification

From `apps/pmd-online`: `pnpm run lint` passed, `pnpm run typecheck`
passed, `pnpm run validate:story-keys` passed, `pnpm run lint:spelling`
passed, and the scoped `test:dir` runs for `features/home/ui`,
`features/home/services`, the Kecleon shop, `i18n-keys` and `app-seams`
passed. The one full `pnpm run test` run (1596 files) failed a single test,
`lakeside-chunk.spec.ts`: the time-lapse imported `particleSheetPath` from
`shared/lib/three`, which only lazy 3D features may reach. The fix builds
the `particle/<image>` path locally. That spec and the time-lapse spec pass
after the fix, and lint and typecheck were run again and pass. The full
suite was then run a second time and passed: 1596 files, 27,395 tests, 17 skipped.
