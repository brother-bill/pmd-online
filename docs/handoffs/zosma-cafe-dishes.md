# pmd-online: Zosma café dishes, the meal, the payment and the wage (#4189, doc 75 §6.3)

client-dishes, the fourth client ticket of doc 75, on top of
client-cafe-state and client-cafe-ui. A served order now does something. The
visitor pays a price into a sink and eats a meal: a max-belly bonus for their
next expedition, plus ONE small buff for its first floors. The crew earns a
capped daily wage. Nothing is switched on yet: `BALANCE.worldCafe` is still
`false`, so no order is ever served and none of this runs in a shipped build.

## What changed

| File | Change |
|---|---|
| `shared/config/balance.config.ts` | `BALANCE.cafeMeal`: `price` 80, `wage` 20, `wageDailyCap` 400, `floors` 3, `validGameDays` 2, `maxBellyBonus` (`byTier` 10/10/15/15, `max` 15), `buffs.hearty.bellyDepleteInterval` 4, `buffs.bright.xpMult` 1.05. The only tuning surface |
| **new** `shared/config/cafe-meals.config.ts` (+ spec) | `CAFE_MEALS`: dish → `hearty` / `bright` for all 13 `RECIPES` (doc 75 §4.1's table), `CAFE_MEAL_KEYS` (literal i18n keys per buff). The spec fails on a dish with no row |
| **new** `shared/lib/economy/cafe-meal.ts` | Pure: a dish's belly bonus, the effect on a floor, the belly interval and EXP multiplier (each the larger of buff and IQ skill), the `validGameDays` rule, floors left as a function of the floor, a parked meal read defensively |
| `shared/lib/economy/restaurant-records.ts` | `meal: { dish, day }` and `zosmaWage: { day, earned }`, read defensively (no schema bump: `restaurant` is opaque). `eatMeal` (replaces), `takeMeal` (spends, clears a stale one), `creditWage` (up to the cap; a clock wound back does not reopen a capped day) |
| `core/services/restaurant/restaurant-records.service.ts` | `eatMeal(dish)`, `takeMeal()`, `creditWage()` (tally first, then `earnMoney`) |
| **new** `core/services/restaurant/zosma-cafe-meal.service.ts` (+ spec) | Listens to `ZosmaCafeService.onServed`. Mine: `spendMoney(price)`, then `eatMeal` (a failed stamp refunds). Someone else's with me on the crew: `creditWage`. Also `money` / `refreshMoney` / `canAfford` and `lastMeal` for the board |
| `core/scenes/restaurant/restaurant.scene.ts` | Builds `ZosmaCafeMealService` beside the prompts service (the café room is the only place an order is served) |
| `core/services/dungeon-run/dungeon-run.service.ts` | Well rested's path: `startRun` arms the take (expedition only), `takeCafeMeal(floor)` spends it on the first floor, `cafeMealOn(floor)`, `RunResume.cafeMeal`, cleared by every run start and end |
| **new** `core/services/dungeon-run/cafe-meal.spec.ts` | Beside `well-rested.spec.ts`: expedition only, spent once, floors count down, rebuilds spend none, a follower counts from its join floor, resume keeps floors, ends on any run end, a late take is dropped |
| `shared/lib/dungeon/turn-system/turn-engine.ts` | `setCafeMeal(effect)`. Max belly += bonus; the belly interval is `cafeMealBellyInterval(iq, buff)`; the PLAYER's own EXP is `cafeMealXpMultiplier(iq, buff)`. With no meal every number is unchanged. `setRestedBellyBonus`'s fill now fills when either bonus is non-zero |
| `core/scenes/dungeon/dungeon.scene.ts` | Takes the meal on a fresh entry, logs it once (`dungeon.log.cafeMeal.*`), hands it to every floor's engine, and parks it in all three `saveRunState` calls |
| `core/services/database/database.schema.ts`, `database.service.ts`, `save-schema.fixture.ts` | `pmdRunState` v14: optional `cafeMeal { dish, floorsLeft }`, an identity migration, the fixture regenerated |
| `core/scenes/hub-world/hub-world.scene.ts`, `rejoin-follow.ts` (+ spec) | A parked expedition resumes with its meal. A rejoin at a deeper party floor counts down the floors the party went down meanwhile |
| `shared/components/overlays/dungeon-hud-overlay/dungeon-floor-pill.component.ts` (+ spec) | "· Hearty meal, floors left: 2" after the turn while the buff lasts |
| `shared/components/dialog/zosma-cafe/zosma-cafe-order-board.component.ts`, `zosma-cafe-dialog.component.ts` (+ specs) | The price up front, the chosen dish's meal in words, Order only when the carried Poké covers it ("You have 60 Poké. You need 80 to order."), and what became of a served meal (eaten and paid, unpaid, handed back) |
| `features/wiki/wiki.content.ts` | "Eating at Zosma's café", present only while `BALANCE.worldCafe` is on |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | 11 keys: `dungeon.log.cafeMeal.*`, `dungeon.hud.pill.meal.*`, `story.zosma.cafe.board.{price,short,meal.*,eaten,unpaid,failed}`, all literal |
| **new** `src/testing/cafe-meal-balance.spec.ts` | The balance pins: caps, non-stacking, expiry (below) |

## Behavior (decided)

- **Payment is #4189's recommendation (doc 75 §2.6).** The visitor's own
  Poké goes into a sink when the order turns served. The crew are not paid
  out of it: each crew member's client credits itself a wage. Nothing moves
  between players, so api-time has no work. I found no answer to owner
  question 1 that goes the other way. If the owner rules for direct payment
  (visitor to chef), that needs a Post Vault design and an api-time ticket,
  and this payment half would be replaced.
- **"Restore belly" is a max-belly bonus for the run (B1, doc 75 §4.3/§5.3).**
  Belly exists only inside a run and a run starts full. The bonus fills on a
  fresh first floor, lasts the whole run, and stacks with Well rested.
- **One food-buff slot.** The save holds one meal stamp, and a new meal
  replaces it. A run takes it once. A meal's buff never stacks with its IQ
  skill: it is the larger of the two, so a hearty meal with Energy Saver is
  4, and a bright meal with Exp. Elite is ×1.1.
- **Floors are counted by floor number, not by a counter.** The service holds
  the last floor the buff runs on. Rebuilding a floor (a revive, a rejoin)
  spends nothing, and a follower who joins at floor 3 gets floors 3 to 5. A
  parked run stores the floors left on its floor (doc 75's
  `RunResume.cafeMeal`), so that needed the `pmdRunState` v14 bump.
- **Expedition only**, the same as Well rested: never the Pit, a raid, the
  dojo, a spar, the tutorial or a story run. In those the stamp waits.
- **An unaffordable order is never offered.** Order stays aria-disabled
  until the carried Poké has been read and covers the price. Money that runs
  short between ordering and serving eats nothing and pays nothing, and the
  board says so.
- **A stamp that fails to write refunds the Poké** and is reported, like
  `buyCosmetic`.
- **Wages are tallied before they are paid**, so a reload between the two
  loses a wage rather than paying twice.
- The chip lives in the floor pill, not a new HUD element: the pill is
  already the run's top-center status line, and a canvas sibling of its own
  would need its own magnification work. It shows only the buff. The belly
  bonus is already visible on the Belly gauge's max.
- **The wiki entry is gated on `BALANCE.worldCafe`**, so no page describes a
  counter nobody can reach.

## Balance pins (`src/testing/cafe-meal-balance.spec.ts`)

- Caps: `wage × CAFE_LIMITS.crewMax ≤ price`; the wage stops at
  `wageDailyCap` and reopens the next game day; a clock wound back does not
  reopen a capped day; every belly bonus is positive and at most
  `maxBellyBonus.max`, which is at most Well rested's bonus; `hearty` equals
  Energy Saver's number; `bright` sits between 1 and Exp. Elite's ×1.1; with
  the IQ skill, neither buff adds anything.
- Non-stacking: a second meal replaces the first, the same dish twice is one
  meal, one take spends it, each dish gives exactly one buff.
- Expiry: `validGameDays` (2) for an uneaten meal, garbage never honored, a
  stamp ahead of today is today's; the buff runs 3, 2, 1, then 0 floors left,
  while the belly bonus stays; a parked meal reads back clamped.

## Left for other tickets

- The e2e journey (one player takes the café, the other orders and is served)
  is still client-cafe-ui's open item, `zosma-party.spec.ts`. A fleet job
  cannot run Playwright.
- Guests in the shift itself (client-kitchen) are unchanged. A served order
  is whatever the crew marks, as the contract has it today.
- Turning `BALANCE.worldCafe` on is the deploy order's call (relay first).

## Verification

- `pnpm run lint`: exit 0. 0 errors and the 143 warnings already on main.
  The first run was on a cold cache, so every file was linted (this changes
  exported types under `src/app/shared/**`). Spelling and the 111 rule tests
  pass.
- `pnpm run typecheck`: all five projects, exit 0.
- `pnpm run test`: exit 0. 1422 files, 25525 tests passed (17 skipped),
  `combat-replay.golden.spec.ts` included.
- `pnpm run i18n:state -- --check`: reconciled. `pnpm run validate:story-keys`:
  no warning for any new key.
- `pnpm run generate:save-schema-fixture`: `pmdRunState` v14 (previous v13).
- E2E skipped: a fleet job cannot run Playwright.
