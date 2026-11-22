# Trade Post "Your stall": listings and List something new on the item shelf

Fleet job 6662. Code:
`src/app/features/town/ui/dialog/trade-post-dialog/stall-counter/`.
The work is commit e7f9fa9d9. This note and the checks below came from a
second pass on the same branch.

## What changed

- The Sell counter's two stacked cursor lists, "Choose" button and native
  number inputs are gone. Two `libGameBtn` toggles with `aria-pressed`, in a
  `libRovingToolbar`, switch between "Your listings" and "List something
  new". Each is an item shelf with a detail pane, the same layout as the
  Market counter.
- Your listings: each tile says its status in words (For sale / Sold /
  Taken down / Expired) and its expiry date. The pane shows the listing and,
  while it is for sale, a "Take down" button. The confirmation says what goes
  back to your Vault.
- Slots: "n of m stall slots" is a meter line. When the stall is full it
  says what to do (take one down or wait for a sale), and List stays visible
  but disabled.
- List something new: picking a good opens the pane with
  - How many: a `lib-game-stepper`, bounded by the stack and
    `MARKET_CONFIG.maxListingQty`;
  - Asking price each: an editable `lib-game-stepper`, bounded by
    `priceBoundsFor` (or the Pokémon bounds). A typed price out of range is
    corrected, and the stepper's polite live line says what it was changed to
    and why. Nothing is clamped silently;
  - "Use Kecleon's price (n P)" when `tradeRuleFor` has a rule;
  - a live fee line (`listingFeeFor`) and what you receive if it sells.
- `store.summary` follows the form: give is the good ×qty plus the fee, get
  is "<net> P when it sells", with is "Anyone at the Market", and the status
  is "Review" ("Not listed" after a refusal, until the form changes).
- The List confirmation restates the good, quantity, price, fee, proceeds
  and expiry.
- The empty state keeps the reason there is nothing to list and now says
  where goods come from.
- `.row.selected` is gone from `trade-post-counter.scss`, and its entry is
  gone from `eslint-rules/lib-allowlist.mjs`. Parcels lost its
  `[class.selected]` too, because its pick button already carries
  `aria-pressed`.
- Removed strings: `story.market.sell.reference` and the old
  "list from your vault" heading (en/es/ja). The new en keys have no es or
  ja yet. The packs fall back to English, and `i18n:state --report` counts
  them.

## Behavior (decided)

- I chose the mode toggle over a second shelf. At 390x844 two shelves
  stacked in one pane leave neither one room for a full row of tiles.
- Page steps are in `BALANCE.MARKET`: `listQtyBigStep` (10) and
  `listPriceBigStep` (100 P). Home and End go to the bounds.
- A full stall keeps List visible but disabled, with the reason given,
  rather than hiding it. Doc 24's accessibility section records this.
- The bounds go in the spinbutton's `aria-valuemin`/`aria-valuemax` and
  value text, with the same hint visible underneath, because the stepper's
  own `aria-describedby` is its correction line.

## Verification

- `pnpm run test:dir src/app/features/town/ui/dialog/trade-post-dialog`:
  8 files, 108 tests passed. The specs cover the keyboard walk (cell → Enter
  → steppers with Up/Down/PgUp/PgDn/Home/End → List → confirm), a typed
  out-of-range price corrected and announced, the fee math, the Kecleon
  price button, the step header, and the frozen and guest guards.
- `test:dir` on `ui-scale.config.spec.ts`, `shared/components/dialog`,
  `market-save-isolation.spec.ts` and `i18n-keys.spec.ts` (775 tests),
  and on `shared/components/cursor-list`, `trade-summary` and
  `features/town` (3,140 tests): all passed.
- The town AOT run, `ng test --include='src/app/features/town/**/*.spec.ts'`
  with a 6 GiB heap: 172 files, 2,904 tests passed.
- `pnpm exec eslint . --no-cache` (with a 6 GiB heap, since the default heap
  ran out): 0 errors. `pnpm run lint`, `pnpm run typecheck`,
  `pnpm run validate:story-keys` and `pnpm run i18n:state -- --check`
  all passed.
- Full `pnpm run test`: 1,590 of 1,591 files passed. The one failure is
  two tests in `ui-colours.config.spec.ts`, which flag
  `zosma-row.component.ts` for spelling out the `--pmd-info`/`--pmd-warn`
  hex. That file is not touched here. It came from #1709 in the base, and
  `main` already fixed it in #1714 (193f8e94d), so a rebase onto `main`
  clears it.
- Not run: Playwright, which a fleet job cannot run. Nothing was checked on
  screen. The operator should look at Your stall at 2560x1440 and 390x844:
  an empty stall, a full one, and a listing in progress.
