# Flowers v2 in play: strips and models drawn, the verbs wired

Owner request, 2026-11-18 (quoted in `2026-11-18-flower-growing-v2.md`).
This ticket does that handoff's "Call-site changes for the wiring ticket"
items 1 to 5 and 8 to 12. Items 6 and 7 (item rows, recipes) landed in
#1517 and #1518. The dev-tools panel is where the brief said:
`features/dev-tools/ui/debug-menu/debug-garden-panel.component.ts`.

## What landed

| Item | File | What |
|---|---|---|
| 1 | `features/home/scenes/plot.scene.ts` `narrateRoll` | After wilted/died: `roll.weeds`, `roll.helped` (`{ name }`, the resident's species name), `roll.honey`, `roll.radiant`, then hybrid and set-complete as before. |
| 2 | `features/home/lib/garden-verbs.ts` (new), `plot.scene.ts` | A flower bed's press asks which verb: Water, Pick (bloom), Dig up (Shovel, not a seed) or Put in a seed bag (Shovel, a seed), Compost (bag holds Compost), and Leave it. Water alone is done at once, as before. Refusals are `story.home.garden.refused.<reason>`, or `story.home.editor.blocked.<reason>` for a placement reason (`gardenRefusalKey`). `'story.home.garden.refused.*'` is in `i18n-keys.spec.ts`'s `FAMILIES`, held to the union. |
| 2 | `plot.scene.ts` (dig) | Dig up carries the flower. The cells in front of the walker get a gold outline (`digTargetCell`), and the prompt says "Plant it here" with the bound key and button. The next press asks: Plant it here / Put it back / Keep looking. Planting is one `garden.transplant`; nothing is written until then. |
| 3 | `shared/config/furniture-registry.ts`, `features/home/lib/home-interact.ts` | `InteractVerb` gains `pull`. `weeds` and `weeds_clover` declare it; `HOME_INTERACT.pull` (`story.home.garden.verb.pull`, visitor refused). The scene calls `garden.pullWeeds` and adds `done.clover` when a Lucky Clover came. |
| 4 | `features/home/services/home-editor.store.ts` | `hasShovel` signal, read with the palette (`refreshCatalogue`). `lift()` refuses a flower row without one (`story.home.garden.refused.no-shovel`). |
| 5 | `features/multiplayer/lib/protocol.ts`, `parse.ts`, `services/party-session.service.ts`; `features/home/services/home-visit.store.ts`, `garden.service.ts` | `gardenWater` party action (`{ roomId, instanceId }`, `parseGardenWater`, targeted, not on `WORLD_ACTIONS`). The visitor's water verb passes `visitorRefusal` on a LIVE visit when they hold a can: drops and splash, then `HomeVisitStore.sendGardenWater`. The owner's `HomeVisitStore` takes it only from a peer on its plot, one per visitor per `BALANCE.gardenV2.visitorWaterMinMs`, and hands it to `GardenService.waterForVisitor`. |
| 8 | `features/home/lib/flower-strip.ts` (new), `scenes/placed-props.ts`, `plot.scene.ts` preload, `ui/home-editor/home-editor.component.ts` | Every species' two strips load as `furniture-strip-<sheet>`. A flower draws its stage's base frame, then the petals frame tinted (none on seed and sprout), feet on the strip's row 28 at the footprint's size (1:1 on a 2×2 bed, half on the 1×1 tulip bed). Radiant: a still gold four-point star named `garden-radiant`. The editor palette shows the bloom frame with the petals in the stock's color (CSS multiply and mask). |
| 9 | `features/home/view-3d/camp/camp-3d-flower.ts` (new), `camp-3d-props.ts`, `config/camp-3d.config.ts` | In `swapIn`'s place callback: the `petals` material is swapped for a tinted copy (one per source and color, owned and freed by the props), `head` is scaled by `flowerPose.budHeadScale` for a bud and tipped forward by `wiltDegrees` (35°) or `wiltDegreesCluster` (15°) for a wilt, and a bed stands one plant per cell of its quarter-turn footprint (`Camp3dModelSlot.cells`). |
| 10 | `features/story/ui/dialog/team-log-dialog` | A species heading carries "✧ Radiant" in words when `rec.radiant` has it. A Seed bags list follows the species (`Seed_Bag.None` icon, count of cap, each bag's species and the color it blooms, Radiant in words). |
| 11 | `features/wiki/wiki.content.ts` | The flowers page gains Tending a flower, Watering cans, Weeds, Friends/residents/seasons and Radiant flowers, in plain typed English with no numbers. |
| 12 | `debug-garden-panel.component.ts` | "Grant Shovel, Compost + cans" (Shovel, 5 Compost, Copper and Gold cans) and "Plant a 222 daisy" (the Wild daisy row through the plot's own planter). |

New English keys (en.json only, `story.home.garden.*`): `verb.prompt`,
`verb.leave`, `verb.set-down`, `verb.set-down-prompt`, `verb.put-back`,
`verb.keep-carrying`, `done.carrying`, `done.put-back`, `done.visitor-sent`,
`ledger.seed-bags`, `ledger.seed-bags-empty`, `ledger.seed-bag`.
`i18n:state` re-run.

## Behavior (decided)

- **The verb menu is the story dialog's choice**, as the camp sign's, so
  keyboard, pad and touch and the visible focus are that dialog's. A last
  "Leave it" option is always there.
- **Compost is offered whenever the bag holds some**, at every stage (the
  handoff's rule). On a bloom or a wilt it answers with
  `refused.nothing-to-speed`.
- **Dig up carries the flower in front of the walker, not in the editor.**
  The editor lives indoors and the garden mostly outdoors, so the "cursor"
  is the walker's facing cell, outlined. A 2×2 bed is laid away from the
  walker and centered across their facing. Leaving the view or sitting down
  drops the carry; nothing moved in the save.
- **A friend's water is live-visit only.** On an async or model visit there
  is nobody to apply it, so the refusal stays. The owner is not told live
  (no app-wide line). The tend mark records the friend, and the flower's
  watered state reaches the visitor in the owner's next `homeSnap`.
- **GardenService registers its visitor-water handler in its constructor**
  (`HomeVisitStore.setVisitorWaterHandler`). That is a plain hand-off: the
  wire listener is `HomeVisitStore.installHost`'s, armed by `AppComponent`.
  It works because `PlotScene` is in the eager scene list and injects the
  service at game boot. A request that arrives before then is dropped. The
  sturdier wiring is one line in `app.component.ts` beside
  `homeVisits.installHost()`, outside this ticket's files.
- **2D stage-strip beds stand still.** The art has no sway frames and the
  art order says the sway is code. Rotating pixel art reads badly, so no sway
  was added. A shear sway like `plant-sway.ts` is a follow-up.
- **Base frames are drawn at full alpha.** `FLOWER_STAGE_DRAW`'s scale and
  alpha now apply only to the fallback (row art, the 3D placeholder card).

## Checked by eye, and what looks wrong (art, not worked around)

**Update, 2026-11-18 (operator, after this handoff):** the art below was
redone and is live on the CDN under the same keys.

- 2D: the Hyacinth, Lily and Lavender buds and the wilted heads of Mum,
  Hibiscus, Lotus, Hyacinth and Lily are now in the petals strip, so they
  take the flower's color. Lavender's petals stop at the spikes (rows 14 to
  16) and no longer speckle the bush. The stray Tulip and Lily pixels are
  gone.
- 3D: all 17 bloom models were re-exported. Each flower head is its own node
  (`head`, `head_2`, `head_3`, ...) with its pivot at the base of its own
  petals (at the top for the Bellflower's hanging bells): three heads on
  Daisy, Cosmos and Bellflower, four on Pansy, two on Tulip, Windflower and
  Gracidea, one elsewhere. A head also holds a `center` mesh where the
  flower has one (disc, stamens, lip, pod). It keeps the `stem` material
  (`pad` on the Lotus), so it is not tinted but moves with the head. Shaded
  petal faces that were left in the stem are in `petals` now.

The findings as first written:

All 34 strips were composited on a grass tile at every stage, and all 17
phone-tier models were rendered at bloom, bud and wilt (front and side,
petals tinted). The 2D strips are clean: feet on row 28 everywhere,
identical seed and sprout frames, petals a pure gray ramp, nothing floating.

2D:
- **Hyacinth, bud: the petals frame is empty.** The cream bud is painted
  into the base, so a hyacinth bud never takes its color.
- **Lily, bud** and **Lavender, bud** are mostly painted in the base
  (untinted). Lavender's bloom petals reach row 26 and speckle the bush.
- Wilted heads painted in the base, so a wilt stays partly untinted: Mum,
  Hibiscus, Lotus, Hyacinth.
- Single stray petal pixels in the soil: Tulip (16,27), Lily (17,28).

3D (the code poses exactly as the art order says; these are the files):
- **`head` pivot not at the base of the petals**: Cosmos, Poppy, Gracidea
  (0.27–0.31 units below), Daisy's phone tier (0.14; desktop is fine). Lily,
  Sunflower and Pansy pivot near the ground because their petals mesh runs
  down the plant. Their bud shrinks toward that pivot: the Lily and
  Sunflower buds sit halfway down the stem, and the Gracidea and Pansy buds
  sink to the ground.
- **Wilt swings through the ground or out of the bed**: Pansy, Lily and
  Lotus petals go below y = 0. Sunflower, Lily, Poppy and Pansy petals
  swing past the 1×1 footprint; the Poppy head leaves its cell.
- **Flower parts inside the untinted `stem` mesh** float when the head
  poses, and stay white at bloom: Poppy (inner petals, seed pod), Sunflower
  (the brown disc stays full size over a shrunken bud), Lotus (inner
  petals), Orchid (lip), Hibiscus and Windflower (petal pieces, visible at
  bloom), Hyacinth (top florets), Lily (stamens), small pieces on Rose, Mum,
  Daisy and Pansy. Lavender, Tulip and Bellflower are clean.
- Multi-head species (Daisy, Cosmos, Tulip) share one central pivot, so a
  bud pulls the side heads inward.
- Node and material names are exact everywhere. All models stand at y = 0
  and fit 1×1. Fronts face +Z. Every texture is WebP.

Also noticed: `objects/manifest.json` and `models/manifest.json` fetched
with no query string came back stale from the CDN (no flower entries).
With `?v=` they were current. Worth a check that the game's manifest
fetches carry a version.

## e2e

`e2e/tests/garden-breeding.spec.ts` is unchanged. Its flowers are bought
beds with no Compost or Shovel in the bag, so a press is still a plain
Water with no menu. The spec waters both parents every night, so no weed
patch takes a free cell. e2e was not run (owner rule).

## Files outside this ticket's list

None edited. `app.component.ts` would be the sturdier home for starting
the visitor-water hand-off (see Behavior).

## Checks

`pnpm exec eslint . --no-cache`: 0 errors. Import cycles: none at run time,
type-only at the ceiling (116). Typecheck: all five projects.
`i18n:state --check`, `validate:story-keys` and the American spelling check
pass. Specs: `features/home`, `features/multiplayer`, `features/story/ui`,
`features/wiki`, `i18n-keys.spec.ts`, the dev-tools panel. Full unit
suite (`pnpm run test`): 1465 files passed, exit 0.
