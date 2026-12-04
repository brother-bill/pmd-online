# 57 — Storage limits: Kangaskhan, home storage and the bag

_Provenance: decided with the operator on 2026-10-06 (ticket #1580) and
written by part 1 of its 7 child tickets. **Status: the rules, the numbers
and the counting library are BUILT** (`shared/lib/items/storage-pools.ts`,
`BALANCE.homeStorageStacksByTier`, the `capacity.*` keys). **Part 2 put them
to work:** `SaveService` charges every deposit, grant and banked haul to the
item's own limit and balances each limit on its own (§5), the grant planner
routes per limit, and the make-room panel and the storage dialog's pickers
follow. **Part 3 shows them:** Kangaskhan's bag tab counts `capacity.bag`,
her storage tab counts the limits the filter shows (both under
"Everything", home under "Base & garden", Kangaskhan's under the rest), each
with its own locked note, and the run results name the limit overspill went
to. Line numbers were read at `4719f192` and drift._

---

## §1 Two limits on the same rows

Storage is still one collection, `pmdStorage`, one row per item
(`{itemId, qty, lockedQty?}`). There are now two limits on those rows, and
which one a row counts toward is **worked out from its item id every time,
never stored** (`storagePoolFor`). A re-categorized item moves limits with no
migration.

| Pool | Items | Cost of a row | Limit |
|---|---|---|---|
| `home` | category `furniture`, `material` or `tool` — the storage dialog's "Base & garden" set, `BASE_CATEGORIES` | `slotsForQty`: a stack of up to 99 is 1, a non-stackable piece is 1 | `BALANCE.homeStorageStacksByTier[clampHomeTier(tier)]` |
| `kangaskhan` | everything else, deposit boxes and evolution items included | stackable throwables (`throwable` and `stackable`: Gravelerock, Geo Pebble, Iron Thorn, Silver Spike, Golden Thorn) cost `slotsForQty`, so 22 Gravelerocks are 1 and 100 are 2; anything else costs its `qty` | `rankForRp(rp).storageCap`, unchanged |

- **Only `qty` counts.** Locked copies (`lockedQty`) are by definition the
  ones over a limit, so they count toward neither, as they do today.
- **Wardrobe pieces are not item rows.** They live in
  `pmdTownRecords.wardrobe`, so they count toward neither limit.
- **No home** (no `pmdHome` row, or tier -1) reads index 0, the campsite's
  number.
- Stacks are laid out from an item's TOTAL stored qty, not row by row, the
  same rule as the bag (doc 30 §1.4).

## §2 The numbers

`homeStorageStacksByTier: [500, 500, 1000, 2000, 2000]` — campsite, cabin,
house, extension, yard. `balance.config.spec.ts` holds it, like every
`*ByTier` table, to `HOME_TIER_COUNT` rows.

The Kangaskhan limit is the rank table's `storageCap` (64 at Normal, 512
at Master and 999 at Guildmaster, `rank.config.ts`). Only its counting changes: a pile of
throwables stops costing one unit per stone.

## §3 The bag is unchanged

The bag already stacks every stackable item 99 to a slot, in town and in a
dungeon. In town that is `rowsFit` in `SaveService.canAddToBag`/`addToBag`.
In a dungeon it is `addStacked`, through `DungeonTurnStore.addToInventory`
and `addInventoryStack`. Its limit is
still the rank's `bagSlots`. This doc only adds the `capacity.bag` counter
line, so the bag reads the same way as the two storage limits.

## §4 The counting library

`shared/lib/items/storage-pools.ts`, pure and the one place that knows these
rules:

- `StoragePool = 'kangaskhan' | 'home'`, `STORAGE_POOLS`, `storagePoolFor(itemId)`.
- `BASE_CATEGORIES`. The storage dialog no longer keeps its own copy: its
  views come from `matchesStorageKind` and `storagePoolsForKind` here, so the
  tab and the pool cannot disagree.
- `countsByStack(itemId)` (every home item, and the stackable throwables) and
  `storageCost(itemId, qty)`.
- `poolUsage(rows, pool)`, where rows are `StorageRow` (`{itemId, qty, lockedQty?}`).
- `homeStorageCap(tier | undefined)`.
- `storageRoomFor(rows, itemId, caps)`: the largest qty of that item that
  fits in its pool. Room inside the item's partial stack is free when it
  counts by stack. A pool already over its limit takes nothing, the same
  rule `bagRoomFor` holds the bag to.
- `planPoolDeposit(bag, rows, caps)`: what replaced `planBagDeposit` (gone
  since part 2). Bag order, each loose copy into its own pool, and a full
  pool does not stop the other one. It returns `moves`, `leftover` per pool
  and `sticky`.
- Added by part 2: `storageUsage(rows, caps)` (each limit's
  `{ used, cap, locked }`, the shape `SaveService.getStorageUsage` answers),
  `copiesFreeing(itemId, qty, units)` (the fewest copies that lower a row's
  cost by that many units: 51 of 150 Wood frees a stack) and
  `balanceStorage(rows, caps)`, the pure balancer of §5.

`caps` is a `StorageCaps`, `{ kangaskhan, home }`, each in its pool's own
unit; `SaveService.getStorageCaps()` reads them (rank, and `pmdHome` 'main''s
tier).

## §5 Migration

- No schema bump, no change to `PmdStorageEntrySchema`, no api-time change.
  The pool is derived, so there is nothing new to store.
- The balancer, `SaveService.normalizeStorageOverflow` over
  `balanceStorage`, runs **once per limit**, by itemId order. Usage beyond a
  limit moves to `lockedQty` (the fewest copies: a pile counted by stack
  gives up whole stacks), and room under a limit promotes locked copies
  back, filling a partial stack even at the limit. Only `qty` and
  `lockedQty` move, so every row's total is kept. Nothing is removed.
- It runs at the top of every `ItemGrantService.drain()` (hub entry always
  drains, so that is the boot-time migration) and at the end of
  `importBlob`, after the restored home is in. It still runs when the
  storage dialog opens and from the home editor (`home-editor.store.ts`:
  when the editor opens, and in `unstickLockedCopy`).
- A returning save whose furniture and materials were filling the
  Kangaskhan limit gets that room back the first time the balancer runs:
  those rows move to the home limit, and the locked Kangaskhan copies are
  promoted into the freed space.

## §6 Language keys

Added to en, es and ja, with no existing row edited. These are the final
names, with no clash in any pack:

| Key | English |
|---|---|
| `capacity.bag` | Bag {{used}}/{{max}} |
| `capacity.kangaskhan` | Kangaskhan {{used}}/{{max}} |
| `capacity.home` | Home storage {{used}}/{{max}} |
| `capacity.locked` | 🔒 {{n}} waiting over the limit |
| `capacity.aria.bag` | {{used}} of {{max}} bag slots used |
| `capacity.aria.kangaskhan` | {{used}} of {{max}} Kangaskhan storage spaces used |
| `capacity.aria.home` | {{used}} of {{max}} home storage stacks used |

Keyed versions of hard-coded English strings that tickets 3, 5 and 6
replace. Each keeps today's wording:

| Key | Replaces |
|---|---|
| `story.storage.lockedNote` | "🔒 {{n}} over cap", `storage-dialog.component.ts:240`. The leading "· " separator stays in the template. |
| `story.shop.bagFull` | Kecleon's full-bag notice, `kecleon-shop-dialog.component.ts:1505` |
| `story.results.lootStored`, `story.results.lootOwed` | the "sent to storage" and "waiting for you in the square" labels, `expedition-results-dialog.component.ts:134,142`. The item list after the colon stays in the template. |
| `dungeon.swap.title` | "Bag full!" |
| `dungeon.swap.body` | the body, with `{{item}}`. The `<strong>` around the item name is dropped, since a translation pack carries no markup. |
| `dungeon.swap.leave` | "Leave the {{item}}" |
| `dungeon.swap.ariaLabel` | a swap button's label, "Swap {{name}} for {{item}}" |
| `dungeon.swap.label` | the frame's label, "Bag is full" (added beside the four asked for) |
| `dungeon.swap.swap` | a swap button's text, "Swap {{name}}" (added beside the four asked for) |

All of these are in `item-swap-dialog.component.ts`.
