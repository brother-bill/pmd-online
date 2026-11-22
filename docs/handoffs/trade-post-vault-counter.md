# Trade Post Vault counter: tile shelf, wallet tile, withdraw a chosen quantity

Fleet job 6663. Code:
`src/app/features/town/ui/dialog/trade-post-dialog/vault-counter/`.

## What changed

- The Vault counter's cursor list ("Ready to withdraw" on every row, one
  Withdraw that took the whole stack up to 99) is gone. The counter is now
  `app-pmd-item-shelf`, the same layout as the Market and Your stall: an
  `appPmdIconGrid` + `appPmdItemTileFit` grid with its rail, and the detail
  pane beside it (under it on a portrait phone).
- Tiles, in order:
  - the wallet, its own tile: the coin glyph and "250 P" (read as "250 Poké
    in your Post wallet"), shown only while the wallet holds Poké;
  - items: the bag icon, the name and the stack as the badge;
  - Pokémon: `app-pokemon-icon` art (`SpeciesArtCache`) and "Name Lv n", or
    the species alone when there is no level.
- The pane says what the good is (`describeItem`, or a line for a Pokémon
  or for Poké), how many the vault holds, and a cap note when the stack is
  larger than one withdrawal may carry. Under that:
  - How many: a `lib-game-stepper` from 1 to `min(stack, maxListingQty)` for
    an item, or an editable one from 1 to `min(wallet, maxPrice)` for Poké.
    A typed amount out of range is corrected and announced. A Pokémon (or a
    stack of one) gets no stepper and a single "Withdraw";
  - where it lands: the bag, else Kangaskhan storage; the team's storage;
    the bank account. This line describes every Withdraw button;
  - "Withdraw one", "Withdraw ×n" (the stepper's number) and
    "Withdraw all ×n", the moves storage's pane offers (Poké: "Withdraw 1 P",
    "Withdraw n P", "Withdraw all n P").
- `store.summary`: give is the good plus "From your Post vault", get is the
  good plus "Into your bag, or Kangaskhan storage" / "Into your team's
  storage" / "Into your bank account", with is "Pelipper", and the status is
  "Review", or "Withdrawn" / "Not withdrawn" for the last attempt at that
  good and amount.
- The confirmation (`story.market.vault.confirm.body`) restates the amount,
  where it lands, and that nothing withdrawn can go back in.
- The door is unchanged: `VaultWithdrawalService.deliver`, the same outcome
  lines (landed in the bag or storage, on the team, in the bank, duplicate,
  gated, unsupported, a refused claim, a coded ack refusal after the goods
  landed) and the shell's recovery line. Only the quantity changed: it is the
  stepper's value (or one, or all), clamped to the wire's cap, where it used
  to be `min(qty, cap)`. `market-save-isolation.spec.ts` passes unchanged.
- The empty state (`story.market.vault.empty`) says how goods get into the
  vault: buying from Kecleon Imports or the Market, accepting a parcel, a
  listing taken down or expired, Post credit from board missions, rescues and
  raids, and that the bag never goes in. `story.market.empty.vault` is left
  alone, because the Imports and Parcels counters still use it.
- Removed strings (en/es/ja): `story.market.withdraw.action`,
  `story.market.withdraw.confirm.body` and `story.market.vault.ready`. The
  new en keys have no es or ja yet. The packs fall back to English, and
  `i18n:state --report` counts them.
- The golden `trade-post-tabs.golden.json` was regenerated. Only the two
  Vault entries changed. Doc 29's inventory rows and doc 24's Vault tab row
  record the new counter.

## Behavior (decided)

- An item's How many starts at one, as storage's picker does. The wallet
  starts at all of it (up to `maxPrice`), which is what one press used to
  withdraw. Stepping a wallet up from 1 Poké is no use to anyone.
- Withdraw one, ×n and all are all present whenever the maximum is above
  one, even when ×n equals one of the others. They are tracked by kind, so
  focus stays on "Withdraw ×n" while its number changes.
- Enter on How many moves focus to "Withdraw ×n" rather than withdrawing.
  A second, deliberate press withdraws, as on Your stall.
- Page steps are in `BALANCE.MARKET`: `withdrawQtyBigStep` (10) and
  `withdrawPokeBigStep` (100 P). LT/RT step by the same amounts through
  `appPmdPager`.
- A frozen account keeps every Withdraw enabled (doc 24: frozen accounts may
  withdraw). The header's frozen note already says so.
- The counter clears `store.summary` when it is destroyed, as well as the
  shell clearing it on a tab switch.

## Verification

From `apps/pmd-online`:

- `pnpm run test:dir src/app/features/town/ui/dialog/trade-post-dialog`:
  all 8 files passed, after regenerating the golden. The vault spec has 41
  tests: the keyboard walk (tile → Enter → How many with
  Up/Down/PgUp/PgDn/Home/End → Enter → Withdraw ×n → confirm → focus back
  on the tile), quantity bounds (stack, `maxListingQty`, `maxPrice`, the
  wallet's typed correction), each delivery outcome's line, the step header,
  the confirmation's wording, guest (the sign-in state, and the vault is
  never read), frozen (may still withdraw), and a double press.
- `test:dir` on `features/town/services`, `retro-list-sweep.spec.ts`,
  `i18n-keys.spec.ts` and the trade-post folder: 30 files, 542 tests passed.
- The town AOT run, `ng test --include='src/app/features/town/**/*.spec.ts'`
  with a 6 GiB heap: 173 files, 2,959 tests passed.
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run validate:story-keys`
  and `pnpm run i18n:state -- --check` all passed.
- Full `pnpm run test`: 1,595 files, 27,485 tests passed (17 skipped).
- Not run: Playwright, which a fleet job cannot run. Nothing was checked on
  screen. The operator should look at the Vault tab at 2560x1440 and
  390x844: an empty vault, a wallet alone, and a mix of items and Pokémon.
