# Base camp: buying yard upgrades at Persian's counter (#4606, part 2)

Fleet job 6642, 2026-11-22. Built on the shared yard-upgrade model
(`yard-upgrade-model.md`) and the 7×7 default yard (`yard-default-7x7.md`).

## What changed

- **`SaveService.buyYardPlot(plotId, price)`**, inside `queueHomeWrite`:
  1. It settles any receipt left over, of either kind.
  2. It checks the row. A tier below 1, an unknown row, or a row that is not
     `nextYardPlot(tier, saved yard)` returns `'stale'`, and nothing is
     charged.
  3. In ONE profile mutation it checks the bank balance, debits it, and
     stamps `deedPurchase: { kind: 'yard', plot, price, startedAt }`. A short
     vault returns `'short'` and writes no receipt.
  4. It writes `rooms: growHomeRooms(tier, rooms, { w, h })`. If that write
     is refused, the money is refunded and the receipt cleared at once, and
     the error is rethrown, as in `buyHomeDeed`.
  5. It clears the receipt.
- **One settle for both kinds.** `settleDeedPurchase` (and so
  `recoverDeedPurchase`, which already runs on hub entry) reads a yard
  receipt first and a deed receipt otherwise. Refund and clear share one
  compare-and-swap, `closeReceipt`, so a refund still pays once however
  many passes race it. `buyHomeDeed` settles a yard receipt before it stamps
  its own, and `buyYardPlot` settles a deed receipt the same way.
- **`deed-recovery.ts`**: `readYardReceipt` (it needs `kind: 'yard'`, a
  known `YARD_PLOTS` row and a finite price of 0 or more) and
  `decideYardRepair`. The repair is complete when the saved yard room's
  `w`×`h` holds the row. Otherwise, a smaller yard or no yard room, it
  refunds. `readDeedReceipt` is unchanged. A yard receipt carries no `tier`,
  so that reader, in this build and in every shipped one, reads it as
  nothing in flight. `deed-recovery.spec.ts` pins that.
- **`HomeYardPlotsService`** (`features/home/services/`, `providedIn: 'root'`):
  - `standing()` returns null before the cabin deed. From tier 1 it returns
    `{ current, next? }`: the yard as it is (`yardShape`) and the next offered
    row the yard does not hold, with its `BALANCE.yardPlots` price.
  - `buy(id)` refuses `needs-cabin` and `no-next-plot` before the save is
    asked, and maps `'short'`/`'stale'` to `not-enough-banked`/`no-next-plot`.
    After a buy it calls `SyncService.markDirty()` and `HomeService.markDirty()`.
  - Row names and refusals use literal keys (`yardPlotNameKey`,
    `yardPlotRefusalKey`), so no `FAMILIES` entry is needed.
- **Persian's dialog** has a yard section under the deeds, shown from tier 1:
  - one row on the deeds' grid: the name, the price in gold, and a
    `libGameBtn` Buy whose accessible name gives the size, cell count and
    price;
  - a static SVG (`role="img"`, labeled with both sizes and both cell counts).
    It draws every cell of the new size, the current yard's cells brighter,
    the current outline dashed in `--pmd-info`, the new outline in
    `--pmd-gold`, and the house cell in the middle. The geometry is
    `yard-plot-preview.ts` (pure, with its own spec, which checks it against
    `growHomeRooms`);
  - a caption that writes out "Now: 7 by 7 (49 cells)", "After: 9 by 9 (81
    cells)" and "Your house", each with a legend swatch, so color is never
    the only cue;
  - Persian's line on a buy, a refusal line for each refusal, and a
    save-failed line. With nothing left on sale it shows the yard's size and
    says it is as large as he sells;
  - a failed `standing()` read hides the section and reports the error, and
    the vault and the deeds still render.
- **Strings**: `story.home.yard.*` in en, es and ja (Persian's es "querido"
  and ja "きみ" voice, as in the deed lines). `pnpm run i18n:state` recorded
  the es/ja hashes.

## Behavior (decided)

- **`HomePublishService` does not exist.** The brief names
  `HomePublishService.markDirty()`. The home publish throttle is
  `HomeService.markDirty()`, which is what the deed purchase already calls,
  so the yard purchase calls that too.
- **One row is on sale at a time**, so the section shows one upgrade, not
  the ladder. A tier-4 owner's own 13×13 yard holds `wide`, so they are
  offered `full` directly once the 3D ticket puts it on sale. Until then the
  section tells them the yard is as large as Persian sells.
- **Buy stays live when the vault is short**, as the deeds' Buy does, and
  Persian says why. `YardPlotOffer.affordable` is computed but not used to
  disable the button.
- **The save checks the row against `nextYardPlot` as well**, not only the
  service. This mirrors `buyHomeDeed`'s `tier !== owned + 1` check, so a
  second tab that already bought the row gets `'stale'` and pays nothing.
- **A yard receipt is checked against the saved yard ROOM**, not
  `yardShape` with the tier's default folded in. That is what the brief
  says ("the saved yard contains the entry's size"). The two can only
  differ when the tier's own yard already holds the row, and no such row
  is ever sold.
- **Not recorded in the unlock ledger**, as the brief decided.
- **An older build can still bury a yard receipt.** A build from before
  this one cannot read a yard receipt. If such a build buys a house deed
  while a yard purchase is interrupted, its own receipt overwrites the yard
  one, and that refund is lost. That needs a mid-purchase kill followed by
  a deed bought on an old build, so I left it.

## Specs

- `core/services/save/yard-purchase.recovery.spec.ts`: buy, pieces kept on
  the same ground, debit and receipt in one write with no `tier`, a refused
  write refunded, short, stale cases (skipping a size, a held size, a row not
  on sale, tier 0, tier 4), cross-settling with deed receipts both ways, a
  bought yard surviving a later deed, and interrupted purchases refunded,
  completed, paid once, and refunded before a retry.
- `shared/lib/save-repair/deed-recovery.spec.ts`: the yard receipt is not a
  deed receipt; `readYardReceipt`; `decideYardRepair`.
- `features/home/services/home-yard-plots.service.spec.ts`: the offer,
  gating, the tier-4 case, buy, refusals and the dirty marks.
- `features/town/ui/dialog/persian-bank-dialog/*.spec.ts`: the yard row,
  the diagram and its text alternative, a buy, a refusal, a failed save, and
  Enter and Space through ngx-ui's `pressActivationKey`; the preview
  geometry on its own.

No e2e was added: the purchase is engine and save state, and the button is
the dialog's native `libGameBtn`.

## Checks run (from apps/pmd-online)

- `pnpm run test:dir` over `core/services/save`, `shared/lib/save-repair`,
  `features/home/services` and `features/town/ui/dialog/persian-bank-dialog`:
  passes.
- `pnpm run test`: 1,585 files, 26,991 passed, 17 skipped.
- `pnpm run typecheck` (all five projects) and `pnpm run lint`: pass.
- `pnpm run validate:story-keys` and `pnpm run i18n:state -- --check`: pass.
- `pnpm run lint:spelling`: passes after this note.
- e2e not run: Playwright cannot run in a fleet job.
