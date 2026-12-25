# 104. Bag limits: a limit for each item, a bigger bag early on, and a restock in the Pit

_Provenance: **approved by the owner on 2026-12-24, all six recommendations**
("these all look good, go with recommended"); nothing here is built yet. A
plan written by an automated job (fleet job 11698, 2026-12-24). The direction
is the owner's (2026-12-23 and 24, from a Discord thread): different limits for
different items, starting with what most players hold a lot of; storage keeps
its stacks; "increase bag inventory size for lower tiers, but lower the
amount of items you can stack"; and "maybe restocking every 100F would be
fair". The numbers were this job's proposal and are now approved. Data from
real saves (§9) may still change a single limit. The code was read at
pmd-online `1b8ff0338`. This replaces the poll #7088._

## §1 What the owner decided

Yes to every recommendation (2026-12-24). The owner added four rules for the
build:

- The Pit has no last floor, so the restock comes after **every** 100th floor,
  without end.
- Every limit sits in **one table**, so one number can change later.
- No player loses an item.
- The owner sees all new text before it is merged.

| # | Question | Decided | Not taken |
|---|---|---|---|
| Q1 | Is the limit for the whole bag, or for each slot? | **The whole bag.** One limit and one slot for each item: "Reviver Seed, 10 at most". | For each slot: an 11th Reviver Seed opens a second slot. A 56-slot bag could then still hold 560 of them. |
| Q2 | Are the limits in §3 right? | **Yes:** 10 Reviver Seeds, 10 Max Elixirs, 20 Oran and 20 Sitrus Berries, 3 Escape Orbs, 5 Keys. | Change any row. Reviver Seeds matter most (§5). |
| Q3 | Are the new bag sizes in §4 right? | **Yes:** 28 slots at Normal (16 today), and the same 56 at Guildmaster. | 24 at Normal. |
| Q4 | How often does the Pit restock? | **Once every 100 floors, without end:** on the first rest floor after floor 100, 200, 300 and so on. | Every 50 floors. In the simulator, 49 of 60 runs reached that one, against 9 of 60 for every 100 (§5). |
| Q5 | Should resuming a parked Pit run stop bringing in the town bag? | **Yes, in the Pit only.** Today a player can Save & leave on any floor, fill the bag in town and resume. With that open, a restock every 100 floors changes nothing. | Leave it open, and skip the restock floor. |
| Q6 | What happens to a run parked with more than the new limits? | **It keeps what it has.** Nothing is taken away, and nothing can be added to a pile that is over. | Send the extra to storage when the run is resumed. |

## §2 In one screen

- **Today** every item that stacks goes 99 to a slot, so one slot holds 99
  Reviver Seeds. A Normal bag of 16 slots can hold 1,584 items.
- **The limits:** each item gets its own, from 3 to 99. All copies of one
  item share one slot.
- **The bag:** bigger at every rank but the last, most of all at the start.
- **Storage does not change.** Kangaskhan still keeps 99 to a space.
- **Nobody loses an item.** Extra copies in the town bag move to storage.
- **New players are not worse off.** In the first 13 dungeons the limits
  almost never come up, and the bigger bag helps on most runs (§4).
- **The Pit gets much harder for hoarders.** That is what the limits do, and
  it is the part to look at most closely (§5).
- **The Pit restock:** Kangaskhan stands on one rest floor in every 100 and
  lets each player refill from their own storage, once.

## §3 The limits

"Found" is what lies loose on the floors if a player picks up everything:
the average over all 104 dungeons, the most in any one dungeon, and floors 1
to 100 of the Pit. Bosses, shops, buried items and rewards come on top.

| Item | Today | Limit | Found, average dungeon | Most in one dungeon | Pit, floors 1 to 100 |
|---|---|---|---|---|---|
| **Reviver Seed** | 99 | **10** | 0.9 | 4 | 2 |
| Max Reviver Seed | 99 | **3** | none | none | none |
| **Oran Berry** | 99 | **20** | 5.5 | 29 | 16 |
| **Sitrus Berry** | 99 | **20** | 2.5 | 10 | 7 |
| **Leppa Berry** | 99 | **10** | 2.4 | 8 | 8 |
| **Elixir** | 99 | **10** | 2.9 | 10 | 9 |
| **Max Elixir** | 99 | **10** | 1.0 | 3 | 3 |
| **Escape Orb** | 99 | **3** | 2.8 | 12 | 8 |
| **Key** | 99 | **5** | 0.6 | 2 | 2 |
| Link Box | 99 | **5** | 1.0 | 3 | 3 |
| **Apple** | 99 | **20** | 6.8 | 53 | 11 |
| Big Apple | 99 | **10** | 2.5 | 20 | 6 |
| Huge Apple | 99 | **5** | 0.5 | 2 | 2 |
| Golden Apple, Meal Box | 99 | **5** | none | none | none |
| Grimy Food | 99 | **10** | 0.5 | 2 | 2 |
| Berry Snack | 99 | **10** | none | none | none |
| The 18 type Gummis, each | 99 | **10** | 1.0 | 3 | 3 |
| Wonder Gummi, Nectar | 99 | **5** | 0.5 | 2 | 2 |
| Rainbow Gummi | 99 | **5** | none | none | none |
| Lum Berry | 99 | **10** | 1.5 | 6 | 4 |
| Pecha, Cheri, Chesto, Rawst and Aspear Berry, each | 99 | **10** | 3.1 to 3.8 | 24 | 9 to 12 |
| Blast, Sleep, Stun, Totter, Blinker, Eyedrop, Warp and Heal Seed, each | 99 | **10** | 2.1 to 3.5 | 20 | 6 to 9 |
| Doom Seed | 99 | **10** | 0.5 | 2 | 2 |
| Quick, Violent and Vile Seed, each | 99 | **5** | 1.0 to 1.6 | 6 | 3 to 5 |
| Joy, Life and Golden Seed, each | 99 | **5** | 0.5 to 0.7 | 3 | 1 to 2 |
| Power, Guard and Swift Drink, Dream Juice, each | 99 | **5** | none | none | none |
| Plain Seed | 99 | **10** | none | none | none |
| Gravelerock, Geo Pebble, Iron Thorn, Silver Spike, Golden Thorn, Stick, Corsola Twig, Cacnea Spike, each | 99 | 99 | up to 5.3 | 47 | up to 16 |
| The 35 crafting materials, each | 99 | 99 | none | none | none |
| The 10 lookalikes, each | 99 | **as the item it copies** | not counted | not counted | not counted |

That is all 117 items that stack.

- **How the numbers were picked.** A limit is well above what an average
  dungeon gives, so it stops a hoard and not a haul. Healing for a whole run
  gets 20, one-use answers get 10, and rare or permanent items get 5. The
  Escape Orb gets 3 because one ends the run.
- **Lookalikes must share the limit of what they copy.** If a Reviver Seed
  stops at 10 and a Reviser Seed at 99, the number on the bag tile gives the
  trick away.
- **Throwing items and materials keep 99.** They are found and spent in
  handfuls, and nothing in a dungeon uses the materials.
- **Other orbs, held items, TMs and boxes** do not stack today and do not
  change. Players asked for limits on "orbs"; of the 12 orbs, only the
  Escape Orb stacks.
- **Held copies and quest items do not count.** A Reviver Seed held by a team
  member is outside the bag, and an item found for a job is always accepted.

### §3.1 How the big hoards came to be

- **Floors give little.** At 0.9 a dungeon, 99 Reviver Seeds are every seed
  on the floors of about 110 dungeons.
- **The steady sources have no end.** Each clear brings the green counter 2
  Apples, 2 Oran Berries and 1 Elixir. Past dungeon level 55, every boss
  defeat can pay 2 Sitrus Berries or 2 Max Elixirs. A crop bed pays up to one
  Reviver Seed a day. Trades and gifts come on top.
- **Nothing made anyone choose.** The first copy of an item costs a slot and
  the next 98 are free, so a player who clears often and uses little only
  ever gains.
- So the fix is what a bag can carry. Spawn rates do not need to drop, and
  this plan does not change them.

## §4 The bag by rank

| Rank | Slots today | Proposed | Change |
|---|---|---|---|
| Normal | 16 | **28** | +12 |
| Bronze | 20 | **32** | +12 |
| Silver | 24 | **36** | +12 |
| Gold | 28 | **40** | +12 |
| Diamond | 32 | **42** | +10 |
| Super | 36 | **44** | +8 |
| Ultra | 40 | **46** | +6 |
| Hyper | 44 | **48** | +4 |
| Master | 48 | **52** | +4 |
| Guildmaster | 56 | 56 | none |

No rank gets a smaller bag, and every rank-up still adds slots.

What new players carry, over about 300 simulated runs a row. The player
starts with 12 kinds of supplies, picks up everything and uses nothing, so
real runs need less:

| Dungeons | Slots needed, 9 runs in 10 | Need more than 16 (today) | Need more than 24 | Need more than 28 | Runs where a limit stops an item |
|---|---|---|---|---|---|
| 1 to 5 | 23 | 84% | 4% | 0% | 0% |
| 6 to 13 | 32 | 100% | 74% | 31% | 3% |
| 14 to 30 | 58 | 100% | 100% | 98% | 19% |
| 61 to 104 | 114 | 100% | 100% | 100% | 94% |

So the bag is too small at the start today, and the limits are not what a new
player meets. In the deepest dungeons a limit turns away about 7% of what is
found, on a run that uses nothing.

## §5 What it does to the Pit

`pnpm sim:pit`'s simulator, 12 strong teams on 5 seeds each (60 runs a row),
stopped at floor 300, with rest floors on. The bags and the restock were
added in a one-off copy that is not committed; step 6 of §10 adds them to the
tool.

| Bag at the start | Average floor | Runs past floor 50 | Past 100 | Past 200 | Reach floor 300 |
|---|---|---|---|---|---|
| Today, 99 each of Oran, Sitrus, Reviver Seed and Max Elixir | 266 or more | 100% | 100% | 88% | 57% |
| **The proposed limits, no restock** | **85 ± 7** | 83% | 28% | 0% | 0% |
| **The proposed limits, restock every 100** | **94 ± 13** | 83% | 28% | 5% | 3% |
| The proposed limits, restock every 50 | 116 ± 17 | 83% | 58% | 8% | 8% |
| 10 Reviver Seeds, 10 Sitrus, 5 Max Elixirs, no restock | 68 ± 5 | 80% | 2% | 0% | 0% |
| 5 Reviver Seeds, 10 Sitrus, 5 Max Elixirs, no restock | 58 ± 4 | 68% | 0% | 0% | 0% |

- **The hoard is what makes very deep runs possible.** A bag of 99s takes the
  same teams about 180 floors further than the proposed limits do.
- **Reviver Seeds decide it.** Going from 5 to 10 is worth about 10 floors.
- **A restock at floor 100 only helps those who get there:** 9 of the 60 runs
  reached it. That was the case for every 50 (Q4). The owner chose 100: the
  Pit is supposed to be hard.
- **Read the rows against each other, not as real depths.** The simulator
  fights well, but it uses no seeds, orbs or thrown items, never retreats,
  and does not count Belly. It refills on the 12th floor after each 50 or
  100, near where the real floor would be. A good player gets deeper.

A smaller packed bag (5 Reviver Seeds, 5 Sitrus, 4 Max Elixirs, doc 97's)
averages floor 51, so the limits still leave plenty to pack for.

## §6 The Pit restock

- **Where:** the first rest floor (doc 97 §1) after floor 100, 200, 300 and
  so on, without end. Rest floors are 20 to 25 apart, so it is always between
  the 1st and the 24th floor after the hundred (checked on 12 seeds down to
  floor 2,000). The run's seed picks it, so every player,
  reload and late joiner agrees with nothing sent.
- **Who:** Kangaskhan, in the room with Electivire.
- **What she does:** each player takes items out of **their own** storage, up
  to the limits and the bag's slots. It is free, as in town.
- **Once a floor.** The player picks everything, then confirms. Otherwise
  somebody could eat 10 Huge Apples, refill, and repeat. A reload does not
  give a second turn.
- **She takes nothing in.** Banking finds halfway would remove the risk of
  fainting with them, which is what the Pit is about.
- **Nothing is lost or doubled.** The items leave storage and join the saved
  run under one receipt, the way a parked run's bag goes home today
  (`returnParkedItems`), so a crash in between finishes the move or undoes it.
- **Runs that start from a fixed kit** (the Daily Descent and the Weekly
  Trial) have no restock and never touch storage.
- **Players are told** on the Pit's panel and in the wiki that there is one
  restock in every 100 floors, never which floor.

**Save & leave (Q5).** Since 2026-12-03 a resumed run brings in what is in
the town bag, so that a job's item taken out of storage reaches its client.
The Pit has no jobs. There, a resume would leave the town bag in town, and
the panel says so before the player sets out. Every other dungeon keeps
today's rule, and the limits bound what it can bring.

## §7 What happens to a bag that is over a limit

| Where the extra is | What happens |
|---|---|
| The town bag | On the next visit to town, each item keeps its limit and the rest moves to storage. If storage is full, it waits there locked, as extra items do today. One message lists what moved. |
| A parked run (Q6) | It resumes with every item. A pile over its limit takes one slot, can be used, dropped or given, and takes nothing more until it is under. |
| A run waiting for a rescue (SOS) | The same as a parked run. If the player gives up, half goes to storage as today, and storage's stacks do not change. |
| The end of any run | The town bag fills to the limits, the rest goes to storage, and what has no room is offered in the make-room panel. |
| A save from a device on the old build | The town rule runs on every visit, so it is put right the next time. |
| A reward, gift, trade or market parcel | Up to the limit in the bag, the rest in storage. Today a delivery goes whole to one place, and that has to change first. |
| A shop purchase past the limit | It goes to storage, and the shop says so. |

**On the floor.** At the limit, an item stays where it is with one line in the
log. The "bag is full" question is not asked, because swapping out something
else would not help. From a bigger pile, the player takes what fits and the
rest stays.

**In co-op.** Each player has their own bag and limits, and no message
carries a bag. A player at a limit asks for no pickup, so a teammate can take
the item. Something thrown to a player who is at the limit lands on the
floor. During the update a player on the old build still carries 99; nothing
breaks for either side.

**A trap that spoils food** still turns an item into Grimy Food when there
are already 10.

## §8 For the build

- **One number is used for two things today.** `BALANCE.itemStackCap` (99)
  sizes bag slots, storage spaces, party messages, trades and crafting.
  Only the bag may change.
- **One table holds every limit:** a new `shared/config/bag-limits.config.ts`,
  item id to limit, read only through `bagLimitFor(itemId)`. A lookalike has
  no row and reads its original's. A test fails when an item that stacks has
  no limit, so a new item cannot be forgotten. The bag, the item tiles, the
  wiki and the Pit simulator all read this table. The item registry carries
  no limit.
- **One switch turns it all on:** `BALANCE.bagLimits.enabled`, off until the
  last ticket. While it is off, the bag works exactly as today. It covers the
  limits, the move to storage, the Pit restock and the Pit's resume rule, so
  none of them can go live without the others. The bigger bags do not wait
  for it.

| Uses the new limit | Keeps 99 |
|---|---|
| `addStacked`, `splitIntoStacks`, `rowSlotsUsed`, `rowsFit` (`item-stacking.ts`) | `storage-pools.ts`: Kangaskhan, home and the materials shelf |
| `bagRoomFor` (`storage-quantity.ts`) | `parse.ts`, `floor-host.ts`, `host-strike.ts`, `pay-day.ts`: party messages |
| `cleanseStickyItems` and `convertRandomItem` (`dungeon-turn.store.ts`) | `trade-dialog` and the trade parser: two builds must agree |
| `grantDestination`, `returnLootToBag` and `returnParkedItems`, which must also learn to split a delivery | `craft-resolver.ts`; gifts and market parcels (pmd-contracts) |

- **A trap in today's code: lowering the cap by itself destroys items.**
  `mergeLooseStacks` runs after every use and cuts each pile to the cap. With
  the cap at 5, using one of 99 Reviver Seeds left 5, and 93 were gone (run
  on the real function). A pile over its limit must be left alone, with a
  test, before any limit goes live.
- **Reports to the server keep rows of 99 at most.** A pile over its limit is
  one slot in the bag, but it is split into rows of 99 when the run is
  reported (`runItemRows`). The server still expects 99 to a row.
- **Stuck copies** (a Sticky Trap) keep a slot of their own and count toward
  the item's limit.
- **The save format does not change.** The restock's "already used" mark goes
  beside `tutorMoves` on the Pit copies' row, which the save holds as an open
  object. The reader of a restored run (`carriedRunOf`) must learn it.
- **The server keeps its own copy** of the bag sizes and of 99, for its
  reports. It never refuses a run over them. The new bag sizes must reach it
  **before** the game ships them, or honest bags are reported as too big.
  Its 99 can only come down once old parked runs have ended (#7533).
- **The party waits** for an open restock as it does for a move (doc 97
  §5.1). The flag is the same. The chat line is new, since today's says
  "to choose a move".
- **Player text:** the bag tile and the item's details say "10 at most".
  New keys in en, es and ja, and the owner sees each one before merge. One
  existing line would become false, so its new wording needs the owner's yes.
  The wiki says "A stackable item fills a slot up to 99."
  Proposed: "Each item has a limit, and all copies of it share one slot. The
  item tables show the limits."

## §9 The query for the owner

How much do players really hold? Nothing here was read from production. This
reads the cloud saves and changes nothing. It returns counts only, with no
names. It was run on a throwaway Postgres with made-up saves, broken ones
included. It counts the save slot each player used last, and not guests, who
have no cloud save.

```sql
begin transaction read only;
set local statement_timeout = '60s';
with lim(item_id, cap) as (values
    ('reviver_seed', 10), ('max_reviver_seed', 3), ('oran_berry', 20), ('sitrus_berry', 20),
    ('leppa_berry', 10), ('elixir', 10), ('max_elixir', 10), ('apple_red', 20), ('big_apple', 10),
    ('huge_apple', 5), ('golden_apple', 5), ('escape_orb', 3), ('key', 5), ('link_box', 5),
    ('lum_berry', 10), ('heal_seed', 10), ('blast_seed', 10), ('sleep_seed', 10), ('stun_seed', 10),
    ('totter_seed', 10), ('warp_seed', 10), ('quick_seed', 5), ('violent_seed', 5), ('vile_seed', 5)
), saves as (
    select id,
           case when jsonb_typeof(blob -> 'bag') = 'array' then blob -> 'bag' else '[]' end as bag,
           case when jsonb_typeof(blob -> 'storage') = 'array' then blob -> 'storage' else '[]' end as storage,
           case when jsonb_typeof(blob -> 'suspendedRuns') = 'array' then blob -> 'suspendedRuns' else '[]' end as runs
    from pmd_save
), held as (
    select id, r ->> 'itemId' as item_id, 'bag' as place, (r ->> 'qty')::numeric as qty
    from saves, jsonb_array_elements(bag) r where jsonb_typeof(r -> 'qty') = 'number'
    union all
    select id, r ->> 'itemId', 'storage', (r ->> 'qty')::numeric
           + case when jsonb_typeof(r -> 'lockedQty') = 'number' then (r ->> 'lockedQty')::numeric else 0 end
    from saves, jsonb_array_elements(storage) r where jsonb_typeof(r -> 'qty') = 'number'
    union all
    select id, s ->> 'itemKey', 'run', (s ->> 'count')::numeric
    from saves, jsonb_array_elements(runs) run,
         jsonb_array_elements(case when jsonb_typeof(run -> 'inventory') = 'array' then run -> 'inventory' else '[]' end) s
    where jsonb_typeof(s -> 'count') = 'number'
), per_save as (
    select place, id, item_id, sum(qty) as qty from held where qty > 0 group by place, id, item_id
)
select l.item_id, l.cap, p.place,
       count(*) as saves_holding,
       percentile_disc(0.5) within group (order by p.qty) as p50,
       percentile_disc(0.9) within group (order by p.qty) as p90,
       percentile_disc(0.99) within group (order by p.qty) as p99,
       max(p.qty) as most,
       count(*) filter (where p.qty > l.cap) as saves_over,
       sum(greatest(p.qty - l.cap, 0)) as copies_over
from lim l join per_save p using (item_id)
group by l.item_id, l.cap, p.place
order by l.item_id, p.place;

with pit as (
    select (run ->> 'floorNumber')::numeric as floor
    from pmd_save, jsonb_array_elements(case when jsonb_typeof(blob -> 'suspendedRuns') = 'array' then blob -> 'suspendedRuns' else '[]' end) run
    where run ->> 'dungeonId' = 'the-pit' and jsonb_typeof(run -> 'floorNumber') = 'number'
)
select count(*) as parked_pit_runs,
       percentile_disc(0.5) within group (order by floor) as p50,
       percentile_disc(0.9) within group (order by floor) as p90,
       max(floor) as deepest,
       count(*) filter (where floor > 50) as past_50,
       count(*) filter (where floor > 100) as past_100,
       count(*) filter (where floor > 999) as past_999
from pit;

select width_bucket((blob -> 'profile' ->> 'rankPoints')::numeric,
                    array[0, 100, 300, 800, 2000, 4000, 7500, 12000, 20000, 35000]::numeric[]) as rank_tier,
       count(*) as saves,
       percentile_disc(0.5) within group (order by rows) as bag_rows_p50,
       percentile_disc(0.9) within group (order by rows) as bag_rows_p90,
       max(rows) as bag_rows_most
from (select blob, jsonb_array_length(case when jsonb_typeof(blob -> 'bag') = 'array' then blob -> 'bag' else '[]' end) as rows
      from pmd_save) s
where jsonb_typeof(blob -> 'profile' -> 'rankPoints') = 'number'
group by 1 order by 1;
rollback;
```

What to look for:

- **First table:** `saves_over` for `bag` is how many players the limits
  touch, and `p90` is what a well-stocked player carries. If `p90` in the bag
  is under a limit, that limit only touches hoarders. A limit is changed in
  the one table (§8).
- **Second table:** how deep parked Pit runs are, and so how many players the
  first restock reaches.
- **Third table:** how many different items a bag holds at each rank, against
  §4. It counts items, not slots, so held items and TMs read low.

## §10 The order to build it

Ten tickets. The server goes first. pmd-contracts does not change: it holds
neither the bag sizes nor the limits.

| Key | What | Needs |
|---|---|---|
| `server-bag` | The server learns the new bag sizes (§4) | none |
| `bigger-bags` | The game's new bag sizes. Live as soon as it ships | `server-bag` |
| `bag-rule` | The table (§3), the switch, the counting, and a pile over its limit is never cut | none |
| `deliveries` | Rewards, trades, purchases and a run's bag split between the bag and storage | `bag-rule` |
| `floor-pickups` | What happens at a limit on a dungeon floor | `bag-rule` |
| `town-and-text` | The town bag's move to storage and its message, "10 at most", the wiki | `deliveries` |
| `pit-rules` | Where the restock is, the once-only move out of storage, and a resume that leaves the town bag in town | `deliveries` |
| `restock-room` | Kangaskhan, her dialog and the party's wait | `pit-rules` |
| `pit-sim` | `pnpm sim:pit` learns bags, limits and the restock | `pit-rules` |
| `switch-on` | The final simulator numbers and any limit the data changed go to the owner, then the switch goes on | all of them |

Only `bigger-bags` changes anything for players before `switch-on`.

## §11 The new lines in town, the bag and the wiki

All of them wait behind the switch (`town-and-text`, §10). The numbers in
`{{ }}` come from the limits table.

| Where | English | Spanish | Japanese |
|---|---|---|---|
| Bag row, item details, storage tile | {{max}} at most | Máx. {{max}} | {{max}}こまで |
| The same, for a pile over its limit | Over the limit of {{max}} | Supera el máx. de {{max}} | {{max}}こを オーバー |
| Town message, title | Extra items moved to storage | Objetos de más, al almacén | こえた ぶんを 倉庫へ うつした |
| Town message, first line | Your bag holds only so many of each item. These extra copies are in storage now: | Tu bolsa solo admite cierta cantidad de cada objeto. Las copias de más ya están en el almacén: | どうぐばこに 入る かずは どうぐごとに きまっている。こえた ぶんは いま 倉庫に ある： |
| Town message, one row an item | {{item}} ×{{count}} | {{item}} ×{{count}} | {{item}} ×{{count}} |
| Town message and the shop, when storage is full | {{count}} locked: storage is full. | Bloqueados por almacén lleno: {{count}}. | {{count}}こは ロック中。倉庫が いっぱい。 |
| Town message, button | Continue | Continuar | つづける |
| Kecleon's counter, after "Bought ..." or the buyback line | Your bag holds {{max}} at most, so {{count}} went to storage. | Tu bolsa admite {{max}} como máximo. Al almacén: {{count}}. | どうぐばこに 入るのは {{max}}こまで。{{count}}こは 倉庫へ おくった。 |

**The wiki** is English only:

- The item tables get a last column, "Bag limit", with the number, or "None"
  for an item that does not stack.
- **Two lines that exist change, and need the owner's yes.** The words around
  them stay:

| Where | Now | With the limits on |
|---|---|---|
| The bag | A stackable item fills a slot up to 99. | Each item has a limit, and all copies of it share one slot. The item tables show the limits. |
| Storage limits | She counts the way the bag does: a stack of up to 99 takes one space | In storage a stack of up to 99 takes one space |

**Pictures**, from a test build with the switch on:
[the town message](previews/104-bag-limits/1-town-message-desktop.jpg),
[the town Bag](previews/104-bag-limits/2-town-bag-desktop.jpg) and
[the town Bag on an upright phone](previews/104-bag-limits/3-town-bag-phone.jpg).

**How it reads:**

- The town message is one dialog with a row for each item, for example "Reviver
  Seed ×89". It comes up before what the player is owed is placed, and only
  when something moved.
- A pile over its limit changes its words, not only its color.
- A bag row's spoken name has the same words: "Reviver Seed, 3, 10 at most".
- In the town Bag the limit follows the name over the row's two lines, so a
  name is never cut for it. The longest Spanish Gummi names leave it no room
  there on a wide screen. The item's details and the row's spoken name still
  say it.
- A held copy says no limit on its row, because held copies do not count.

## §12 The Pit's restock room, and its new lines

Built behind the switch (`restock-room`, §10). The rule of §6 is
`isPitRestockFloor` and `restockPitRun`; this is what a player meets.

- **The room.** Kangaskhan stands in the rest floor's room, three tiles east
  of Electivire: a sprite and a tile, never an entity. No tile is beside both,
  so a step up to one never opens the other.
- **Her dialog** (`PitRestockDialogComponent`) is town storage's shelf and
  details, without the bag side. Each item says how many are in storage and
  in the bag, and how deep a stack is. The foot counts the free slots and the
  picks as they change. One button takes everything picked.
- **The limit is a stack's** (owner, 2026-12-25), not the whole bag's as §1
  and §6 say. A full stack opens another while the bag has a free slot, so
  the only refusal is "No free slot". `item-stacking.ts` says how deep a stack
  is, and the room follows it.
- **How often she comes** is `BALANCE.pitRest.restockEveryFloors` and nothing
  else. The numbers in the lines are read from it, so another interval changes
  no text.
- **Closing** it with the X, Escape or B takes nothing and does not use the
  restock up. A visit after it is used says so, and holds nobody.
- **The party waits** through the flag of doc 97 §5.3. An optional `restock`
  beside `deciding` only picks the words. A build from before it drops the
  field, waits all the same and says "to choose a move".
- **A player who is away** for two minutes while the party waits has the
  dialog closed for them. Nothing is taken and the restock is not used.
- **The panel and the wiki** say "past floor 100", because the first stretch
  has no restock. They never say which floor.

| Where | English | Spanish | Japanese |
|---|---|---|---|
| Set Out, the Pit's panel | Past floor {{floors}} there is one restock in every {{floors}} floors: on one of the rest floors, Kangaskhan lets you take items out of your storage, once. | Pasado el piso {{floors}} hay un reabastecimiento cada {{floors}} pisos: en uno de los pisos de descanso, Kangaskhan te deja sacar objetos de tu almacén, una sola vez. | {{floors}}階より先では、{{floors}}階ごとに1回だけ補給できます。休憩の階のどれかで、ガルーラが倉庫の道具を1回だけ取り出させてくれます。 |
| The same | If you save and leave, your Pit run keeps the bag it had. What is in your town bag stays in town when you resume. | Si guardas y sales, tu expedición del Pozo conserva la bolsa que llevaba. Lo que haya en tu bolsa del pueblo se queda en el pueblo al continuar. | 保存して外に出ると、試練の穴の探検はそのときのバッグのまま残ります。再開しても、町のバッグの中身は町に残ります。 |
| Dialog, title | Kangaskhan's Restock | Reabastecimiento de Kangaskhan | ガルーラの ほきゅう |
| Dialog, intro | Pick everything you want, then confirm once. Until then nothing moves, and closing this keeps the restock for later. | Elige los objetos que quieras y confirma una sola vez. Hasta entonces nada se mueve, y si cierras, el reabastecimiento sigue disponible. | ほしい ものを ぜんぶ えらんで、 さいごに 1かいだけ けっていする。 それまでは なにも うごかない。 とじても ほきゅうは のこる。 |
| An item: how many are in storage | {{count}} in storage | {{count}} en el almacén | 倉庫に {{count}}こ |
| An item: how many the bag holds | {{count}} in your bag | {{count}} en tu bolsa | どうぐばこに {{count}}こ |
| An item: how many are picked | Taking {{count}} | Te llevas {{count}} | {{count}}こ もっていく |
| An item none of which fits | No free slot | Sin huecos libres | どうぐばこに あきが ない |
| Button in the item's details | Take as many as fit: {{count}} | Llevar todos los que quepan: {{count}} | はいるだけ もっていく：{{count}}こ |
| The same, once they are picked | Take none | No llevar ninguno | もっていかない |
| Foot of the dialog | Free bag slots: {{free}} of {{cap}} | Huecos libres en la bolsa: {{free}} de {{cap}} | どうぐばこの あき：{{cap}}の うち {{free}} |
| Foot of the dialog | Items picked: {{count}} | Objetos elegidos: {{count}} | えらんだ どうぐ：{{count}}こ |
| Foot of the dialog, the one confirm | Take the picked items | Llevar lo elegido | えらんだ ものを もっていく |
| Second visit | You already restocked here. There is one restock in every {{floors}} floors. | Ya te has reabastecido aquí. Hay un reabastecimiento cada {{floors}} pisos. | ここでは もう ほきゅうした。 ほきゅうは {{floors}}かいごとに 1かいだけだ。 |
| Second visit, button | Continue | Continuar | つづける |
| Dungeon log, done | Items taken from your storage: {{count}}. | Objetos sacados de tu almacén: {{count}}. | 倉庫から どうぐを {{count}}こ とりだした。 |
| Dungeon log, a save that failed | The restock did not go through. Your storage and your bag are as they were. Talk to Kangaskhan to try again. | No se ha podido completar el reabastecimiento. Tu almacén y tu bolsa están como estaban. Habla con Kangaskhan para volver a intentarlo. | ほきゅうは できなかった。 倉庫も どうぐばこも もとのままだ。 ガルーラに はなしかけると もういちど ためせる。 |
| Chat, for the others | Waiting for {{name}} to finish restocking. | Esperando a que {{name}} termine de reabastecerse. | {{name}}の ほきゅうが おわるのを まっている。 |
| Chat and dialog, for the player shopping | Your party is waiting for you to finish restocking. | Tu grupo está esperando a que termines de reabastecerte. | パーティは きみの ほきゅうが おわるのを まっている。 |
| The others, while that player is away | Still waiting for {{name}} to finish restocking. If they stay away, their restock closes in {{seconds}}s. | Aún esperando a que {{name}} termine de reabastecerse. Si sigue sin responder, su reabastecimiento se cerrará en {{seconds}} s. | まだ {{name}}の ほきゅうが おわるのを まっている。このまま へんじが ないと {{seconds}}びょうで ほきゅうが とじる。 |
| The player who is away | Your party is waiting for you to finish restocking. With no input, the restock closes in {{seconds}}s. Press or tap anything to keep it open. | Tu grupo está esperando a que termines de reabastecerte. Si no haces nada, el reabastecimiento se cerrará en {{seconds}} s. Pulsa o toca cualquier cosa para mantenerlo abierto. | パーティは きみの ほきゅうが おわるのを まっている。なにも しないと {{seconds}}びょうで ほきゅうが とじる。なにか おすか さわると そのまま えらべる。 |
| The others, once it closed by itself | {{name}} was away too long, so their restock closed by itself. Nothing was taken. | {{name}} estuvo ausente demasiado tiempo y su reabastecimiento se cerró solo. No se sacó nada. | {{name}}は ながく はなれていたので ほきゅうが ひとりでに とじた。なにも とりだされていない。 |
| That player | You were away too long, so your restock closed by itself. Nothing was taken. | Estuviste ausente demasiado tiempo y tu reabastecimiento se cerró solo. No se sacó nada. | ながく はなれていたので ほきゅうが ひとりでに とじた。なにも とりだされていない。 |

Lines town already has are used again for the filter tabs, "How many", "Stacks
up to 10", "Does not stack" and an empty storage.

**The wiki** is English only, two new lines in the Pit's topic:

- "Past floor 100 there is one restock in every 100 floors. On one of the rest
  floors there, Kangaskhan stands beside Electivire and lets each player take
  items out of their own storage while the bag has free slots. You pick
  everything first and confirm once. She takes nothing in."
- "If you rest and leave a Pit run, it keeps the bag it had. A resumed Pit run
  does not bring in what is in your town bag."

**Pictures**, from a test build with the switch on and a limit for each stack:
[the room](previews/104-bag-limits/4-pit-restock-room.jpg),
[her dialog](previews/104-bag-limits/5-pit-restock-dialog-desktop.jpg) and
[her dialog on an upright phone](previews/104-bag-limits/6-pit-restock-dialog-phone.jpg).

## Open items

- none (approved, not built: §10's ten tickets were proposed on 2026-12-24 with this doc, and each replaces its part of this line with its number when it lands)
- none (outside this plan, proposed as a ticket of its own: a Pit run parked past floor 999 is left out when a cloud save is restored, bag included, because `RUN_LOADOUT_LIMITS.maxFloor` is 999)
- #7745 done: the Pit's restock room, her dialog and the party's wait (§12), behind the switch.
- #7533: the server's copy of the 99, once the runs parked before the change have ended (§8).
