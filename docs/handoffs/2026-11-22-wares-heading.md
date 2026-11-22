# Sudowoodo Wares: the day's stock heading (part of #4598)

Under the counter's title, while the counter is open, three lines in one
wrapping row:

- the server's weekday set, `story.shop.wares.weekday.<monday…sunday>`
  ("Monday Items" … "Sunday Items"), from the stock's `weekday`;
- the active season's line, `story.shop.wares.season.<id>` ("Halloween wares
  are in, until Oct 31"), only when the stock carries a season, its end from
  `season.endsDayKey`;
- when the stock changes, `story.shop.wares.next_stock` ("New stock at Mon
  2:00 AM"), from `nextRotationAt`.

A seasonal row's cell `aria-label` and the Buy panel's sub line add
`story.shop.wares.seasonal_row` ("Seasonal: Halloween"), with the season
named by `story.shop.wares.season_name.<id>`.

## What changed

| File | Change |
|---|---|
| `kecleon-shop-dialog.component.ts` | `waresDayLines` / `formatSeasonEnd` / `formatNextStock` and the three key builders (module level, exported for the spec). The `waresDay` computed comes off `serverStock`, so it is null at a Kecleon counter, while loading and while closed. A `.wares-day` header row sits right after `h2.title`. The wrapper stays outside the `@if` so it can reach the `pmdDialogHeader` slot, and it is `display: none` until it has lines. `seasonalKeys` and `seasonOf` add the season to `cellDetail`, which feeds both the cell label and the panel's sub line. Buy side only. |
| `kecleon-shop-dialog.component.spec.ts` | Each weekday key for its day (a week of fixtures), the time line from `nextRotationAt`, the season line only with a season, the seasonal row's label and panel sub line, and no lines while closed (all three reasons), loading or at a Kecleon counter. Also the pure helpers: zones, languages, the UTC date label, bad input, and an English row for every `WARES_WEEKDAYS` and `WARES_SEASON_IDS` member. |
| `public/i18n/en.json` | The new `story.shop.wares.*` keys, edited in place. |
| `src/app/i18n-keys.spec.ts` | FAMILIES: `story.shop.wares.weekday.*` from `WARES_WEEKDAYS`, `season.*` and `season_name.*` from `WARES_SEASON_IDS`. |
| `e2e/helpers/wares-stock.ts` | `routeWaresStock(page, { season })`: undefined means today's own (as before), `null` means none, an id means that season's line and rows (`waresStockFixture`). The options are set on every call, so a test never inherits an earlier test's season. With an option set, the purchase check holds a sale to the stubbed stock. |
| `e2e/tests/wares-shelves.spec.ts` | Test 1 checks the weekday heading and the time line. Test 2 stubs Halloween and checks the season line. The closed test checks that no line is drawn. |
| `scripts/capture-wares-counter.cjs`, `scripts/README.md` | The capture script, and its row in the README. |
| `docs/review/sudowoodo-day-stock/` | Eight shots and a README. |

## Behavior (decided)

- **One wrapping row, not three stacked lines.** The frame's header is
  capped at 30dvh, and on a 390px phone it already holds the title, the
  purse and the tab strip. Fonts are real px with an explicit unitless
  line-height, since this is a CDK pane: 13px for the weekday, 11px (with
  the text floor) for the other two, line-height 1.2.
- **The time line names the weekday too** ("Mon 2:00 AM"). The rollover is
  02:00 New York. For most players that is tomorrow; for some it is later
  today. The zone is the device's own. The language is `<html lang>`, which
  follows the active pack, as in `hub-clock`.
- **The season end is read in UTC.** A game day is a label, so "Oct 31"
  never moves with the player's zone.
- **A season line per id, plus a separate name per id.** Each line reads
  naturally in each language, and the seasonal row needs a name on its own.
  All seven `WARES_SEASON_IDS` have both, not just the three listed in
  `WARES_SEASONS`, so adding a season row needs no new strings.
- **The Sell side never says "Seasonal"**: a ware in the bag belongs to the
  player.

## Seasonal wares that still need art

Taken from the comments on `WARES_SEASONS` in pmd-contracts' `wares.ts`
(the contract ticket's list as the contract records it; I could not read
the ticket itself from here):

- **new-year** (`12-29` to `01-04`): no buyable wares yet.
- **valentines** (`02-07` to `02-15`): no buyable wares yet.
- **spring**, for Easter (`03-22` to `04-25`): only `wardrobe:bunny-ears`.
- **harvest**, for Thanksgiving (`11-15` to `11-30`): no buyable wares yet.
- Themed pieces that are crafted rather than bought, so they are absent from
  `WARES_CATALOG`: spooky_gravestone, festival_daruma,
  festival_lantern_stand, festival_wind_chime, beach_sandcastle,
  picnic_blanket, garden_scarecrow, and the flower-crown, bloom-crown,
  knit-beanie, leaf-hat and ribbon-bow hats.

Each of the four windows stays out of `WARES_SEASONS` until it has at least
two buyable wares.

## Outside this job's lane (FLEET_TICKET)

- **`i18n/translation-state.json` needs `pnpm run i18n:state`.** The
  manifest records every English key, so the 23 new en keys make
  `i18n-keys.spec.ts` › "translation-state manifest › is reconciled with the
  packs" fail, and `i18n:state -- --check` fail, until it is rerun and
  committed. The file is not in this job's lane, so it is left as it was.
- **es and ja translations.** I wrote them and then removed them, because
  `es.json` and `ja.json` are outside the lane. Until they land, Spanish and
  Japanese show the English fallback, as `wares.closed`, `changed` and
  `refused` already do.

## Verification

- `pnpm run test:dir src/app/features/town/ui/dialog/kecleon-shop-dialog`:
  1 file, 81 tests passed.
- `pnpm run typecheck`: passes (all five projects, e2e included).
- `pnpm run lint`: passes. `pnpm run lint:spelling`: run after this note.
- `pnpm run validate:story-keys`: passes (warnings only; the new keys warn
  as missing from es/ja, see above).
- `pnpm run e2e:build`: passes, so the template compiles under AOT.
- `pnpm run test:dir src/app/i18n-keys.spec.ts`: one failure, the
  manifest test above, which needs the out-of-lane `i18n:state` run.
- Full `pnpm run test`: did not finish. On this box it runs on one worker
  (memory-limited) and passed the 10-minute command limit. Under the batch
  trial, the full suite runs on the combined batch.
- Screenshots: `scripts/capture-wares-counter.cjs` ran in this container
  against `pnpm run e2e:serve`, all eight shots. The Playwright test runner
  was not run (the fleet guard refuses it here), so `wares-shelves.spec.ts`
  is typechecked, not run.
