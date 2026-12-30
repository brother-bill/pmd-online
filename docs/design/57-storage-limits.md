# 57 — Storage limits: Kangaskhan, home storage, the materials shelf and the bag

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
to. Line numbers were read at `4719f192` and drift. **§7 (2026-12-04)**
split crafting materials off home storage onto a shelf of their own, with
one flat, high limit (owner: "it should have a cap, but a high cap"); the
sections above it say where that changed them. **2026-12-06** (owner, dec7
review): Kangaskhan counts the way the bag does, a stack of up to 99 as one
space, and her rank ladder came down with the unit (§2). **2026-12-27**
(owner): the ladder went up to 200 at Normal and 1,000 at Guildmaster (§2),
and vitamins stack in storage, and only there (§9). **2026-12-30** (owner):
exclusive items count toward a shelf of their own (§10)._

---

## §1 Three limits on the same rows

Storage is still one collection, `pmdStorage`, one row per item
(`{itemId, qty, lockedQty?}`). There are now four limits on those rows, and
which one a row counts toward is **worked out from its item id every time,
never stored** (`storagePoolFor`). A re-categorized item moves limits with no
migration.

| Pool | Items | Cost of a row | Limit |
|---|---|---|---|
| `home` | category `furniture` or `tool` | `slotsForQty`: a stack of up to 99 is 1, a non-stackable piece is 1 | `BALANCE.homeStorageStacksByTier[clampHomeTier(tier)]` |
| `materials` | category `material` (§7) | `slotsForQty`, as home | `BALANCE.materialShelfStacks` (999), flat |
| `exclusive` | category `exclusive` (§10) | one space a copy: none of them stack | `BALANCE.exclusiveShelfSpaces` (2,000), flat |
| `kangaskhan` | everything else, deposit boxes and evolution items included | `slotsForQty`, as the bag: 18 Apples are 1, 100 Gravelerocks are 2, three Power Bands are 3 (a Power Band does not stack), and 20 Irons are 1, though they are 20 bag slots (§9) | `rankForRp(rp).storageCap` (§2) |

- **Only `qty` counts.** Locked copies (`lockedQty`) are by definition the
  ones over a limit, so they count toward neither, as they do today.
- **Wardrobe pieces are not item rows.** They live in
  `pmdTownRecords.wardrobe`, so they count toward neither limit.
- **No home** (no `pmdHome` row, or tier -1) reads index 0, the campsite's
  number.
- **The four vitamins stack here and nowhere else** (§9), so a row's cost is
  `storageCost`, which is `slotsForQty` without the bag's limits for every
  other item.
- Stacks are laid out from an item's TOTAL stored qty, not row by row, the
  same rule as the bag (doc 30 §1.4).

## §2 The numbers

`homeStorageStacksByTier: [500, 500, 1000, 2000, 2000]` — campsite, cabin,
house, extension, yard. `materialShelfStacks: 999`, the same for every save
(§7). `balance.config.spec.ts` holds it, like every
`*ByTier` table, to `HOME_TIER_COUNT` rows.

The Kangaskhan limit is the rank table's `storageCap` (`rank.config.ts`),
in spaces counted as the bag counts slots:

| Rank | Normal | Bronze | Silver | Gold | Diamond | Super | Ultra | Hyper | Master | Guildmaster |
|---|---|---|---|---|---|---|---|---|---|---|
| Bag slots, since doc 104 §4 | 28 | 32 | 36 | 40 | 42 | 44 | 46 | 48 | 52 | 56 |
| Bag slots, before | 16 | 20 | 24 | 28 | 32 | 36 | 40 | 44 | 48 | 56 |
| Kangaskhan, since 2026-12-27 | 200 | 250 | 300 | 350 | 400 | 500 | 600 | 700 | 850 | 1,000 |
| Kangaskhan, 2026-12-09 to 12-27 | 64 | 80 | 96 | 128 | 160 | 192 | 224 | 256 | 288 | 320 |
| Kangaskhan, 2026-12-06 to 12-09 | 48 | 60 | 72 | 96 | 120 | 144 | 168 | 192 | 224 | 256 |
| Kangaskhan, per copy, before | 80 | 96 | 128 | 192 | 256 | 320 | 384 | 448 | 512 | 999 |
| Explorers of Sky, for comparison | 64 | 96 | 200 | 320 | 480 | 560 | 640 | 800 | 1,000 | 1,000 |

Until 2026-12-06 Kangaskhan counted every copy except the stackable
throwables, so 18 Apples were one bag slot and eighteen of her spaces
(Discord, 2026-12-06). The owner chose the bag's rule over a hint alone, and
asked for the caps to be checked so a stack counting as one does not make
storage endless. The old ladder was sized in copies: at 999 a player would
need 999 piles, where she takes about 220 kinds of item (69 that stack and
some 150 that do not, counted 2026-12-07). The new one starts at three
Normal bags and ends a little above one pile of every kind, so a hoarder of
held items and TMs still chooses. A save over its new limit keeps every
copy: the balancer (§5) moves the overflow into `lockedQty`, where it waits
for room.

**2026-12-09** (owner, answering the Discord storage request of
2026-12-08): no change to how she counts, since a stack already takes one
space and the storage dialog says which items do not stack, but every tier
holds more. Hoarders filled her: one player left about 30,000 Poké of items
behind in a single day because there was nowhere to put them. Each tier went
up by about a third (Master and Guildmaster a little less, so the steps stay
an even 32), from 48–256 to 64–320. Normal then held four Normal bags
(of 16 slots; a little over two since the bags grew, doc 104 §4), and
Guildmaster about one and a half piles of each of the ~220 item kinds.

The comparison is Explorers of Time, Darkness and Sky, where Kangaskhan
Storage also grows with Explorer Rank, 64 at Normal to 1,000 at Master and
no higher after that (the row above; source: Mystery Dungeon Wiki,
"Explorers of Sky: Explorer Rank",
<https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Explorer_Rank>, read
2026-12-09; Bulbapedia's "Kangaskhan Storage" gives the same ladder). Most
items there take one space per copy, so those numbers are copies. A space
here is a whole pile of 99 for anything that stacks. So Normal matches it
exactly and is already more generous for seeds, berries and other piles,
and the top of the ladder stays below Explorers' 1,000 on purpose. Its
1,000 copies were mostly piles that take one space here, and a hoarder of
held items and TMs should still have to choose.

**2026-12-27** (owner: "Kangaskhan's storage is too small"): 200 at Normal to
1,000 at Guildmaster. The ladder above was sized when she took about 220
kinds of item. She takes 1,383 now (909 exclusive items, 265 TMs, 96 held
items and the rest; 82 of them stack), so 320 spaces held under a quarter of
one of each. Normal now holds about seven Normal bags, and Guildmaster 1,000
different items, still short of one of every kind. That is also the top of
Explorers' own ladder, which the paragraph above had kept her below on
purpose. How she counts, home storage, the materials shelf and the bag did
not change.

- **Items waiting over the limit** come in by themselves on the next visit
  (§5). `storage-pools.save.spec.ts` takes a save with one pile of every kind
  over each rank's old limit to its new one: every new space is filled, what
  still does not fit waits on, and no copy is lost or doubled.
- **Speed**, measured in headless Chromium with 1,000 different items in
  1,000 spaces, at 1920x1080 and at 390x664 with the CPU slowed four times:

  | | Before | After |
  |---|---|---|
  | Make-room panel opens, desktop | 22.7 s (6.1 s with 320 items) | 0.36 s |
  | Make-room panel opens, phone | 100.8 s | 0.94 s |
  | First visit, 680 waiting copies let in | 2.4 s | 0.29 s |
  | Pit restock, every item's room after a pick | 434 ms | 26 ms |
  | Storage screen: open, turn a page, filter, search | as fast as with 320 | unchanged |

  The storage screen, the Pit restock and the trade shelf already drew one
  page of tiles. The make-room panel drew every row: its storage is now a
  shared cursor list of `BALANCE.makeRoomStorageRows` rows and a pager. The
  balancer counts each limit once and writes its rows together. Trades list
  the bag, never storage, and the run results read only the counts.
- **The save.** Storage is one row per item id, waiting copies included, so
  the ladder does not change how many rows a save can have. 1,000 different
  items are 33,780 bytes of it (320 are 11,332). The largest honest save with
  them is 1,846,827 bytes, 44% of `SAVE_LIMITS.maxBodyBytes` (4 MiB); the
  contract's own worst case, 3,072 rows of `storageMax`'s 6,144, is 2,044,154.
  No limit moved.

Which items stack is said where the player looks: the storage dialog ends
each pile's label and its detail pane on "Stacks up to 99", "Does not
stack" or, for a vitamin, "Stacks only in storage, up to 99"
(`story.storage.stacks`, `story.storage.no-stack`,
`story.storage.stacks-in-storage`, chosen by `stackNote`; not on the tile,
where it would repeat on every one), and the wiki's item tables mark each
item that does not stack, and each that stacks only in storage.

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

- `STORAGE_POOLS` (`kangaskhan`, `exclusive`, `home`, `materials`) and
  `StoragePool`, read off it,
  `storagePoolFor(itemId)`, `perPool(value)` (a record with every pool),
  `storageFirst(itemId)` (the pools kept at home, `HOME_CHEST_POOLS`: the
  grant order of doc 53 §1.5) and `STORAGE_COUNTER_KEYS` (each limit's counter keys, which
  the storage dialog, the make-room panel and the run results share).
- `BASE_CATEGORIES`, what the home chest takes (furniture, materials,
  tools: `HOME_CHEST_POOLS`, the home limit and the shelf). The storage dialog no longer keeps its own copy: its
  views come from `matchesStorageKind` and `storagePoolsForKind` here, so the
  tab and the pool cannot disagree.
- `countsByStack(itemId)` (every home item, and the stackable throwables;
  gone since 2026-12-06, when every limit came to count by the stack) and
  `storageCost(itemId, qty)`.
- `storageStackCap(itemId)`, how many copies one storage space holds, and
  `stacksOnlyInStorage(itemId)` (§9). Every count here goes through the first.
- `poolUsage(rows, pool)`, where rows are `StorageRow` (`{itemId, qty, lockedQty?}`).
- `homeStorageCap(tier | undefined)` and `materialShelfCap()`.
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

`caps` is a `StorageCaps`, a number per pool, each in its pool's own unit;
`SaveService.getStorageCaps()` reads them (rank, `pmdHome` 'main''s tier, and
the two shelves' flat numbers).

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

## §7 The materials shelf (2026-12-04)

From a player's list on the community Discord: "Separate storage for
crafting materials." The owner's answer to whether that shelf is capped:
"it should have a cap, but a high cap."

**The rule.** Every item of category `material` (wood, stone, ores, cloth,
dye, the garden's blooms, compost and the rest: 36 ids today) counts toward
its own limit, `materials`, and toward nothing else. Furniture and tools
keep the home limit. Kangaskhan's limit is unchanged.

**Behavior (decided):**

- **A limit, not a container.** The shelf is a third limit over the same
  `pmdStorage` rows, derived from the item id like the other two. No schema
  bump, no new collection, no api-time change, and crafting reads exactly
  what it read before: bag and storage, storage first (doc 53 §1.5, §3.4).
  A material was never stored anywhere but `pmdStorage`; only which number
  it counts against moved.
- **Counted in stacks of 99**, as home storage is, so one counter unit
  means the same thing on both home-side limits and a pile of 150 Wood is
  two.
- **One flat number, `BALANCE.materialShelfStacks: 999`**, at every rank and
  home tier. 999 stacks is 98,901 copies, about 2,700 of each material, where
  the dearest recipe spends 20 of one; it is twice the campsite's whole home
  limit, so no ordinary player meets it, and it is still a number, so a
  runaway grant cannot grow a save without end. Flat rather than a ladder:
  materials are what a player spends to climb the home tiers, and a shelf
  that grew with the house would ration the climb.
- **Grants go to the shelf first** (`storageFirst`), as they went to home
  storage; a full shelf spills into the bag, then into "owed". A full home
  no longer turns wood away, and a full shelf never turns a chair away.
- **The storage dialog** gets a "Materials shelf" view in its filter, on both
  doors (Kangaskhan's counter: Everything, Dungeon items, Held items,
  Materials shelf, Crafting materials & tools, Home furniture & garden; the
  home chest: All home, Materials shelf, Crafting…, Furniture…). The view
  lists exactly the shelf's rows and counts exactly its limit
  (`capacity.materials`, "Materials shelf {{used}}/{{max}}"). Everything and
  Crafting count all three limits; All home counts home and the shelf. The
  home chest takes deposits for both home-side limits (`HOME_CHEST_POOLS`),
  so a plank goes in the same chest as a chair, and it never shows
  Kangaskhan's counter. A filter rather than a new tab, because the tabs
  are the two sides of a move (bag, storage) and the filter is already how
  the dialog shows a part of storage.
- **The make-room panel and the run results** name the shelf's counter when
  the arrival or the overspill held a material, through the same
  `STORAGE_COUNTER_KEYS`.

**Migration.** None to write. The balancer (§5) runs per limit over
`STORAGE_POOLS`, so a returning save's first drain moves its materials onto
the shelf, gives home storage back the stacks they held there and promotes
any furniture or tools waiting over the home limit into that room. Every
row's `qty + lockedQty` is kept.

**Keys** (en, es, ja): `capacity.materials`, `capacity.aria.materials` ("{{used}}
of {{max}} materials shelf stacks used"), `story.storage.filter.materials`.

## §8 Favorites (2026-12-26)

**Owner:** an item can be starred in storage, the way a dungeon is at the
gate (doc 69 §4).

- **The star** is a toggle after the moves in the storage dialog's detail
  pane, on the bag tab and the storage tab, at Kangaskhan's and at the home
  chest. The Egg has none. A starred tile has a gold ★ on its art's corner,
  and its accessible name and the pane's facts say "favorite".
- **Order:** the starred items come first in both tabs, within the kind filter
  and the search. The rest keep their order. Starring a pile moves it at once;
  the cursor, the pane and focus go with it.
- **Discarding several at once:** the make-room panel's Throw away takes a
  whole pile, so a starred item is listed there with its star and no button.
  Continue still works with everything starred, and the arrival stays owed.
  Kecleon buys one copy at a time, so selling is unchanged, and "Deposit whole
  bag" only moves items, so it still takes starred ones. A new screen that
  sells or discards several at once has to leave the starred items out
  (`SaveService.getFavoriteItems`).
- **In the save:** item ids in one comma-separated string of the profile's
  synced settings bag (`FAVORITE_ITEMS_SETTING`,
  `core/services/save/favorite-items.ts`), so there is no schema bump, and an
  older save reads as nothing starred. An id this build does not know is kept.
- **The bound:** the string stops at 2,048 characters, half of
  `SAVE_LIMITS.settingValueMax`: about 150 items of the usual id length, and
  72 of the longest. The next star is refused in words
  (`story.storage.favorite.full`). `save-list-keepers.spec.ts` holds it.

Pictures: `docs/design/previews/storage-favorites/`.

## §9 Vitamins stack in storage, and only there (2026-12-27)

**Owner:** Protein, Iron, Calcium and Zinc take one space per stack of up to
99 in Kangaskhan's storage. In the bag, in shops, in trades, in gifts and at
setting out each copy still counts as one.

- **The rule** is one item field, `ItemDef.stacksInStorage`, and not
  `stackable: true`, which the bag and trades read too. `storageStackCap` is
  its only reader that counts, so cost, room, freeing and balancing all agree.
  Another item joins by getting the field.
- **What follows with no code of its own:** the counters, both pickers, the
  make-room panel (throwing 20 Irons away frees one space), the grant
  planner, the run results and the Pit restock all count through
  `storage-pools.ts`.
- **Taking them out** still needs a bag slot a copy: 20 Irons need 20. The
  picker stops at the free slots, as before.
- **The note** is the same on the bag's side and on storage's, in town and at
  the Pit restock, so a pile that is one space here and 20 slots there says
  why:

  | | Before | Now |
  |---|---|---|
  | English | Does not stack | Stacks only in storage, up to 99 |
  | Spanish | No se apila | Solo se apila en el almacén, hasta 99 |
  | Japanese | まとめられない | 倉庫でだけ 99こまで まとめられる |

- **Items waiting over the limit** come in by themselves on the next balance
  (§5): the vitamins already stored shrink to one space per stack, and what
  waits fills the room. `storage-pools.save.spec.ts` checks that no copy is
  lost or doubled.
- **The save** holds one row per item already, so there is no schema,
  contract or migration change. api-time's admin count
  (`kangaskhanSlotsUsed`) takes an item of category `drink` as stacking, so it
  already counts these four this way.

## §10 The exclusive items' shelf (2026-12-30)

**Owner:** exclusive items get a shelf of their own. Players said they filled
about a third of their storage.

- **The rule.** Every item of category `exclusive` (doc 88) counts toward its
  own limit, `exclusive`, and toward nothing else. Like the others it is
  worked out from the item id, so nothing in a save moves: no schema, contract
  or migration change.
- **The number, measured first.** There are 909 exclusive items and none
  stack, so a copy is a space. `BALANCE.exclusiveShelfSpaces` is 2,000 at
  every rank and home tier: two of each, and 182 more for Croagunk's Swap
  Shop. `storage-pools.spec.ts` fails when two of each no longer fit.
- **The save.** A storage row is one item id whatever it holds, so the limit
  never adds a row: all 909 are 909 rows of `SAVE_LIMITS.storageMax`'s 6,144,
  and 29,597 bytes (43,232 with 99 waiting copies on every row) of
  `maxBodyBytes`'s 4,194,304.
- **The bag first.** They work from the bag, so a grant still tries the bag
  before the shelf (`storageFirst` is the pools kept at home, no longer every
  pool but Kangaskhan's).
- **The first visit.** The balancer (§5) runs per limit, so the exclusive
  items leave Kangaskhan's, what waited over her limit takes the room, and the
  exclusive items that waited come in too. `storage-pools.save.spec.ts` checks
  that no copy is lost or doubled.
- **Shown** as "Exclusive items", the name the Swap Shop and the wiki use: a
  choice of its own in the filter, at the counter and at the Pit restock (they
  were under Dungeon items), and a counter wherever limits are counted.
- **A full limit says its own line** (`FULL_KEYS`, storage dialog). "Rank up,
  and I'll find another shelf" was said for every limit, and only
  Kangaskhan's grows with the rank: a full shelf now says "That shelf is
  full.", and full home storage its own line.

Pictures: `docs/design/previews/exclusive-shelf/`.

## Open items

- none (nothing left undone: #1580's rules, numbers, library, balancer and
  counters are built, and so are the materials shelf (§7) and the
  2026-12-06, 2026-12-09 and 2026-12-27 Kangaskhan ladders (§2) and the
  vitamins' storage stacks (§9), and the exclusive items' shelf (§10))
