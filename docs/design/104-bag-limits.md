# 104. Bag limits: a limit for each item, a bigger bag early on, and a restock in the Pit

_Provenance: **approved by the owner on 2026-12-24, all six recommendations**
("these all look good, go with recommended"), **and Q1 changed by the owner on
2026-12-25: a limit is for one stack, not for the whole bag, and a team sets
out with one stack of each item** (§1). §10 marks
what is built. The switch of §8 has been on since 2026-12-26 (owner). A plan written by an
automated job (fleet job 11698, 2026-12-24). The direction is the owner's
(2026-12-23 and 24, from a Discord thread): different limits for different
items, starting with what most players hold a lot of; storage keeps
its stacks; "increase bag inventory size for lower tiers, but lower the
amount of items you can stack"; and "maybe restocking every 100F would be
fair". The numbers were this job's proposal and are now approved. Data from
real saves (§9) may still change a single limit. **On 2026-12-27 the owner made
15 stacks of food, healing and PP items bigger** (§1). The code was read at
pmd-online `1b8ff0338`. This replaces the poll #7088._

## §1 What the owner decided

Yes to every recommendation (2026-12-24), and then a change to Q1
(2026-12-25):

> I think the fair approach is to just let you get more than 10 reviver seeds
> as long as you have space in your bag for another stack. So you'd start a new
> stack of 10. And if you run out of bag slots, then you need to manage your
> bag.

Later the same day the owner settled what that means for setting out: **one
stack in.**

- **Setting out,** at most one stack of each item goes into the dungeon. The
  rest goes to storage, and one message lists it.
- **Inside,** items that are found can start another stack while a slot is
  free. With none, it is today's "Bag full!" question.
- **Coming home,** everything stays in the bag.
- For example: with 30 Reviver Seeds, 10 go in and 20 go to storage. The team
  comes home with 12, and all 12 stay. Next time 10 go in and 2 go to storage.
- Held items and quest items work as before.

The limits of §3 and the bag sizes of §4 stay. The owner added four rules for
the build:

- The Pit has no last floor, so the restock comes after **every** 100th floor,
  without end.
- Every limit sits in **one table**, so one number can change later.
- No player loses an item.
- The owner sees all new text before it is merged.

**Bigger stacks for food, healing and PP (owner, 2026-12-27).** Players found the
new stacks too small, and asked for "more apples and elixirs/max elixirs". They
ship with the next game release:

| Item | First limit | Now |
|---|---|---|
| Apple | 20 | **40** |
| Big Apple | 10 | **20** |
| Huge Apple | 5 | **10** |
| Meal Box | 5 | **10** |
| Oran Berry, Sitrus Berry, each | 20 | **30** |
| Leppa Berry, Elixir, Max Elixir, each | 10 | **20** |
| Lum, Pecha, Cheri, Chesto, Rawst and Aspear Berry, each | 10 | **20** |

- **Every other limit stays,** the Reviver Seeds' 10 above all: they decide how
  deep a Pit run goes (§5). So does "one stack of each item sets out".
- **A lookalike follows its original,** as before.
- **What it does to the Pit** is measured in §5: about 12 floors on average.
- **A run or a bag from before the change loses nothing.** A parked run comes back
  with the stacks it had, and they fill up to the new size. A stack of 20 and one
  of 10 stay two stacks until one of that item is used; then they are one. The
  town bag stores counts and no stacks, so it has the new ones at once.
- **The Pit restock fills to the new stack,** for a run that was parked before the
  change too.
- **The server does not change:** it takes up to 99 a slot.

| # | Question | Decided | Not taken |
|---|---|---|---|
| Q1 | Is the limit for the whole bag, or for each slot? | **For each slot** (changed 2026-12-25). An 11th Reviver Seed opens a second slot while one is free. The bag's slots are what runs out. A team sets out with one stack of each item (above). | The whole bag, "10 at most", which the owner chose first. A player with room to spare had to leave a seed on the floor. |
| Q2 | Are the limits in §3 right? | **Yes:** 10 Reviver Seeds, 10 Max Elixirs, 20 Oran and 20 Sitrus Berries, 3 Escape Orbs, 5 Keys. (Since 2026-12-27: 20 Max Elixirs, 30 Oran and 30 Sitrus Berries, above.) | Change any row. Reviver Seeds matter most (§5). |
| Q3 | Are the new bag sizes in §4 right? | **Yes:** 28 slots at Normal (16 today), and the same 56 at Guildmaster. | 24 at Normal. |
| Q4 | How often does the Pit restock? | **Once every 100 floors, without end:** on the first rest floor after floor 100, 200, 300 and so on. | Every 50 or every 75 floors. The owner looked at this again with §5's table and kept 100 (2026-12-25, w331). |
| Q5 | Should resuming a parked Pit run stop bringing in the town bag? | **Yes, in the Pit only.** Today a player can Save & leave on any floor, fill the bag in town and resume. With that open, a restock every 100 floors changes nothing. | Leave it open, and skip the restock floor. |
| Q6 | What happens to a run parked with a bag that is now too big? | **It keeps every item.** While its stacks need more slots than the bag has, it takes nothing new. | Send the extra to storage when the run is resumed. |

## §2 In one screen

- **Today** every item that stacks goes 99 to a slot, so one slot holds 99
  Reviver Seeds. A Normal bag of 16 slots (28 since §4) could hold 1,584 items.
- **The limits:** each item gets its own, from 3 to 99, and that is what one
  slot holds. The next copy opens another slot, as the 100th does today.
- **One stack in.** A team sets out with at most one stack of each item, and
  the rest goes to storage. What it finds can fill more stacks, and all of it
  stays in the bag at home.
- **No item is refused while a slot is free.** With none, it is today's full
  bag: the same line and the same question.
- **The bag:** bigger at every rank but the last, most of all at the start.
- **Storage does not change.** Kangaskhan still keeps 99 to a space.
- **Nobody loses an item.** A town bag with more stacks than slots
  keeps as many as fit, and the rest moves to storage.
- **New players are not worse off.** In the first 13 dungeons the limits
  almost never come up, and the bigger bag helps on most runs (§4).
- **The Pit gets harder for hoarders.** A run starts with 10 Reviver Seeds,
  however many a player owns. How much harder that is depends on the restock,
  so it is the part to look at most closely (§5).
- **The Pit restock:** Kangaskhan stands on one rest floor in every 100 and
  lets each player fill each item back up to one stack from their own storage,
  once. They can also put items in, with no limit but storage's.

## §3 The limits

"Found" is what lies loose on the floors if a player picks up everything:
the average over all 104 dungeons, the most in any one dungeon, and floors 1
to 100 of the Pit. Bosses, shops, buried items and rewards come on top. "Today"
is the day before the limits, and "Limit" has the numbers of 2026-12-27 (§1).

| Item | Today | Limit | Found, average dungeon | Most in one dungeon | Pit, floors 1 to 100 |
|---|---|---|---|---|---|
| **Reviver Seed** | 99 | **10** | 0.9 | 4 | 2 |
| Max Reviver Seed | 99 | **3** | none | none | none |
| **Oran Berry** | 99 | **30** | 5.5 | 29 | 16 |
| **Sitrus Berry** | 99 | **30** | 2.5 | 10 | 7 |
| **Leppa Berry** | 99 | **20** | 2.4 | 8 | 8 |
| **Elixir** | 99 | **20** | 2.9 | 10 | 9 |
| **Max Elixir** | 99 | **20** | 1.0 | 3 | 3 |
| **Escape Orb** | 99 | **3** | 2.8 | 12 | 8 |
| **Key** | 99 | **5** | 0.6 | 2 | 2 |
| Link Box | 99 | **5** | 1.0 | 3 | 3 |
| **Apple** | 99 | **40** | 6.8 | 53 | 11 |
| Big Apple | 99 | **20** | 2.5 | 20 | 6 |
| Huge Apple | 99 | **10** | 0.5 | 2 | 2 |
| Meal Box | 99 | **10** | none | none | none |
| Golden Apple | 99 | **5** | none | none | none |
| Grimy Food | 99 | **10** | 0.5 | 2 | 2 |
| Berry Snack | 99 | **10** | none | none | none |
| The 18 type Gummis, each | 99 | **10** | 1.0 | 3 | 3 |
| Wonder Gummi, Nectar | 99 | **5** | 0.5 | 2 | 2 |
| Rainbow Gummi | 99 | **5** | none | none | none |
| Lum Berry | 99 | **20** | 1.5 | 6 | 4 |
| Pecha, Cheri, Chesto, Rawst and Aspear Berry, each | 99 | **20** | 3.1 to 3.8 | 24 | 9 to 12 |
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
  gets 30, PP items and status berries get 20, one-use seeds get 10, and rare or
  permanent items get 5. The Escape Orb gets 3 because one ends the run.
- **Food was raised with the healing** (2026-12-27). An Apple is 500 turns of
  Belly, so a stack of 40 is 20,000 turns.
- **Lookalikes must share the limit of what they copy.** If a Reviver Seed
  stops at 10 and a Reviser Seed at 99, the number on the bag tile gives the
  trick away.
- **Throwing items and materials keep 99.** They are found and spent in
  handfuls, and nothing in a dungeon uses the materials.
- **Other orbs, held items, TMs and boxes** do not stack today and do not
  change. Players asked for limits on "orbs"; of the 12 orbs, only the
  Escape Orb stacks.
- **Held copies do not count.** A Reviver Seed held by a team member is outside
  the bag. An item found for a job needs a slot, as it does today.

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
- So the fix is what a bag slot can carry. Spawn rates do not need to drop, and
  this plan does not change them.

## §4 The bag by rank

| Rank | Slots before | Now | Change |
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

What new players carry, over about 300 simulated runs a row, with the first
limits (before 2026-12-27; with bigger stacks the slots needed can only be
fewer). The player
starts with 12 kinds of supplies, picks up everything and uses nothing, so
real runs need less:

| Dungeons | Slots needed, 9 runs in 10 | Need more than 16 (before) | Need more than 24 | Need more than 28 | Runs where an item passes its limit and needs a second slot |
|---|---|---|---|---|---|
| 1 to 5 | 23 | 84% | 4% | 0% | 0% |
| 6 to 13 | 32 | 100% | 74% | 31% | 3% |
| 14 to 30 | 58 | 100% | 100% | 98% | 19% |
| 61 to 104 | 114 | 100% | 100% | 100% | 94% |

So the old bag was too small at the start, and the limits are not what a new
player meets. In the deepest dungeons about 7% of what is found is past a limit
and needs another slot, on a run that uses nothing.

## §5 What it does to the Pit

**With the bigger stacks of 2026-12-27** (§1). The same 60 runs a row, one stack
of each item at the start and a restock every 100 floors. This is what ships:

| Oran / Sitrus / Reviver Seed / Max Elixir | Average floor | Past 100 | Reach floor 300 |
|---|---|---|---|
| 20 / 20 / 10 / 10, the first limits | 104 | 40% | 5% |
| **30 / 30 / 10 / 20, since 2026-12-27** | **116** | **48%** | **5%** |

- **About 12 floors more on average, and no more runs to floor 300.** The Reviver
  Seeds decide how deep the best runs go, and they stay at 10.
- **Apples are not in these numbers,** since the simulator does not count Belly.
  Nor are Elixirs and Leppa Berries: it packs only the four items above.

**Everything below was measured with the first limits** and is kept as it was
decided on. `limits` in the commands reads today's table, so for the old start
write `limits+oran_berry=20+sitrus_berry=20+max_elixir=10`.

`pnpm sim:pit`'s simulator, 12 strong teams on 5 seeds each (60 runs a row),
stopped at floor 300, with rest floors on and healed to full. Measured
2026-12-25. A slot holds §3's limit, the bag has the last rank's 56 slots, and
the restock is on the real floor (§6).

**Decided: the Pit restock stays at every 100 floors** (owner, 2026-12-25, page
row w331), with the table below in hand. Every run now sets out
with one stack of each item (§1), so the first row of each block here is the
start every player got until 2026-12-27: 20 Oran Berries, 20 Sitrus Berries, 10
Reviver Seeds and 10 Max Elixirs. **A restock fills each item back to one stack** (owner,
2026-12-25, page row w323, §6), so what shipped is the row "1 stack, every 100".
The rows with 3 and 5 stacks show what the other choice was worth. The other
three items go back up to one stack in every row:

**The last run before the switch went on** (2026-12-26, the same 12 teams and
5 seeds) has the row that shipped at 104 ± 15: 83% past floor 50, 40% past 100,
5% past 200 and 5% at floor 300, with 17 of 60 runs restocked. Without a
restock it is 90 ± 8, and with the 99-stack bag from before 265 or more. The
tables below are from the day before; every row moved by less than its margin
or close to it, and none changed places.

| A restock fills Reviver Seeds up to | Restock | Average floor | Past 50 | Past 100 | Past 200 | Reach floor 300 | Restocked |
|---|---|---|---|---|---|---|---|
| | none | 87 ± 7 | 85% | 33% | 0% | 0% | |
| **1 stack** (10) | **every 100** | **95 ± 12** | 85% | 33% | 3% | 2% | 11 |
| | every 75 | 105 ± 14 | 85% | 50% | 5% | 5% | 31 |
| | every 50 | 122 ± 17 | 85% | 60% | 10% | 7% | 48 |
| **3 stacks** (30) | **every 100** | **102 ± 14** | 85% | 33% | 5% | 3% | 11 |
| | every 75 | 142 ± 23 | 85% | 52% | 28% | 12% | 31 |
| | every 50 | 204 ± 26 | 85% | 80% | 58% | 40% | 48 |
| **5 stacks** (50) | **every 100** | **108 ± 17** | 85% | 33% | 10% | 5% | 11 |
| | every 75 | 169 ± 28 | 85% | 52% | 43% | 37% | 31 |
| | every 50 | 220 ± 26 | 85% | 80% | 67% | 52% | 48 |

"Restocked" is how many of the 60 runs got as far as one.

- **Every 100 floors, few runs see a restock.** With one stack in, 11 of 60 get
  that far, so its rows are close to no restock at all, whatever is taken there.
- **The gap matters more now than it did.** Every 75 floors reaches 31 of 60
  runs, and every 50 reaches 48.
- **How much a player may take matters as much as how often.** At every 50,
  one stack ends at 122 on average and five stacks at 220.
- **What every 100 means:** the Pit is about what a team brought. The restock is
  for the few runs that get past floor 100.

**The same with more stacks at the start.** No run can start with these since
"one stack in". They stay here to show what each stack is worth. Every bag has 20 Oran
Berries, 20 Sitrus Berries and 10 Max Elixirs, one stack of each. Only the
Reviver Seeds and the restock change, and a restock fills the bag back up to
what it set out with.

| Reviver Seeds at the start | Restock | Average floor | Past 50 | Past 100 | Past 200 | Reach floor 300 | Restocked |
|---|---|---|---|---|---|---|---|
| **1 stack** (10) | none | 87 ± 7 | 85% | 33% | 0% | 0% | |
| | **every 100** | **95 ± 12** | 85% | 33% | 3% | 2% | 11 |
| | every 75 | 105 ± 14 | 85% | 50% | 5% | 5% | 31 |
| | every 50 | 122 ± 17 | 85% | 60% | 10% | 7% | 48 |
| **2 stacks** (20) | none | 104 ± 8 | 87% | 58% | 0% | 0% | |
| | **every 100** | **131 ± 16** | 87% | 58% | 7% | 7% | 32 |
| | every 75 | 138 ± 17 | 87% | 72% | 15% | 8% | 43 |
| | every 50 | 188 ± 23 | 87% | 83% | 48% | 23% | 52 |
| **3 stacks** (30) | none | 120 ± 9 | 92% | 75% | 5% | 0% | |
| | **every 100** | **164 ± 19** | 92% | 75% | 23% | 8% | 40 |
| | every 75 | 185 ± 22 | 92% | 80% | 45% | 18% | 48 |
| | every 50 | 222 ± 23 | 92% | 90% | 63% | 43% | 54 |
| **5 stacks** (50) | none | 149 ± 13 | 100% | 87% | 10% | 0% | |
| | **every 100** | **216 ± 22** | 100% | 87% | 57% | 40% | 47 |
| | every 75 | 231 ± 22 | 100% | 88% | 67% | 53% | 53 |
| | every 50 | 254 ± 18 | 100% | 95% | 80% | 62% | 57 |

For scale:

| Bag at the start | Restock | Average floor | Past 100 | Past 200 | Reach floor 300 |
|---|---|---|---|---|---|
| Today, 99 each of Oran, Sitrus, Reviver Seed and Max Elixir (4 slots) | none | 265 or more | 100% | 87% | 55% |
| 5 stacks of each of the four (20 slots) | none | 227 ± 14 | 100% | 65% | 10% |
| 5 stacks of each of the four (20 slots) | every 100 | 274 ± 12 | 100% | 85% | 65% |

- **Every stack of Reviver Seeds buys depth.** Without a restock, each one adds
  about 15 floors to the average.
- **The restock is worth more to a bigger bag,** because it fills the bag back
  up to what it set out with. Every 100 floors adds 8 floors to a bag with one
  stack, 26 with two, 43 with three and 67 with five.
- **A shorter gap adds most between 75 and 50.** With two or three stacks, going
  from every 100 to every 75 adds 8 and 21 floors, and from 75 to 50 another 49
  and 37.
- **20 slots of supplies and a restock every 100 went as deep as today's 99s.**
  That is the hoard "one stack in" takes away.
- **Rows that reach floor 300 average more than they say,** since a run stops
  there.
- **Read the rows against each other, not as real depths.** The simulator
  fights well, but it uses no seeds, orbs or thrown items, never retreats,
  and does not count Belly. The storage it restocks from never runs out. A good
  player gets deeper.

The rows, split over three processes (run it once for each `N` from 1 to 3; the
last to finish prints the table). The first command is the first table:

```bash
S=reviver_seed
PIT_SIM_SHARD=N/3 PIT_SIM_SEEDS=5 PIT_SIM_BAGS="limits,limits@100,limits@75,limits@50,limits@100>$S=30,limits@75>$S=30,limits@50>$S=30,limits@100>$S=50,limits@75>$S=50,limits@50>$S=50" pnpm sim:pit
PIT_SIM_SHARD=N/3 PIT_SIM_SEEDS=5 PIT_SIM_BAGS="limits,limits@100,limits@75,limits@50,limits+$S=20,limits+$S=20@100,limits+$S=20@75,limits+$S=20@50,limits+$S=30,limits+$S=30@100,limits+$S=30@75,limits+$S=30@50,limits+$S=50,limits+$S=50@100,limits+$S=50@75,limits+$S=50@50" pnpm sim:pit
```

## §6 The Pit restock

- **Where:** the first rest floor (doc 97 §1) after floor 100, 200, 300 and
  so on, without end. Rest floors are 20 to 25 apart, so it is always between
  the 1st and the 24th floor after the hundred (checked on 12 seeds down to
  floor 2,000). The run's seed picks it, so every player,
  reload and late joiner agrees with nothing sent.
- **Who:** Kangaskhan, in the room with Electivire.
- **What she does:** each player takes items out of **their own** storage and
  puts items in, as at her counter in town, and as free. What is stored frees
  slots for what is taken, and what is taken makes room for what is stored.
- **Taking fills each item back to one stack** (owner, 2026-12-25, w323). It
  never fills an item past what a new run would set out with, and it is setting
  out's own rule that answers (`setOutExtras`, asked by `refillRoom`). What was picked up on this floor counts and stays in the bag.
  A stack that finds made bigger is never cut: it only gets no more. As at
  setting out, stuck copies do not count, and an item that does not stack is
  held to the free slots alone.
- **The dialog says so before Confirm.** Each item to take shows "Fills up to
  10", and with the plus off a line under the number says why: one stack, no
  free slot, a full storage, or nothing left to move.
- **Once a floor.** The player picks everything, then confirms. Otherwise
  somebody could eat 10 Huge Apples, refill, and repeat. A reload does not
  give a second turn.
- **Storing has no limit but storage's** (owner, 2026-12-25). The plan had her
  take nothing in, because banking finds halfway removes the risk of fainting
  with them. The owner was asked, and chose both ways. Town's rules hold: a
  full storage takes no more, and stuck items, held items and the Egg stay with
  the team. The Pit has no jobs, so no quest item needs a rule. §5's numbers do
  not count what a player banks.
- **Nothing is lost or doubled.** One receipt covers both directions
  (`save/pit-restock.ts`). The write of the saved run decides for both, so a
  crash in between finishes everything or undoes everything.
- **An item picked up on that very floor is not banked.** A teammate's saved run
  may still have it, and there would be two.
- **Runs that start from a fixed kit** (the Daily Descent and the Weekly
  Trial) have no restock and never touch storage.
- **Players are told** on the Pit's panel and in the wiki that there is one
  restock in every 100 floors, never which floor.

**Save & leave (Q5).** Since 2026-12-03 a resumed run brings in what is in
the town bag, so that a job's item taken out of storage reaches its client.
The Pit has no jobs. There, a resume would leave the town bag in town, and
the panel says so before the player sets out. Every other dungeon keeps
today's rule, and "one stack in" counts what the run already holds: with 4
Reviver Seeds in the parked run and 9 in the town bag, 6 go in and 3 go to
storage.

What the team holds is not the bag. A Pit body is a copy, but its held item is
the roster member's own, so a held item given, taken or swapped in town is
what that member holds when the run resumes. After a reload the run goes back
to the bag it was last saved with, and the held items go back with it, before
town can change them (`save/parked-hands.ts`). Every dungeon does the same.

A member released while its Pit run is paused plays the run out as a copy. What
that copy is given to hold is no roster member's, so it goes to storage when
the run ends, whichever way it ends, as the item of a released member does.

## §7 What goes in, what comes home, and a bag with more stacks than slots

**Setting out.** At most one stack of each item goes into a dungeon, and the
rest goes to storage (§1).

| Case | What happens |
|---|---|
| 30 Reviver Seeds in the town bag | 10 go in, 20 go to storage. One message lists every item that moved. |
| 12 come home | All 12 stay in the bag, in two stacks. Next time 10 go in and 2 go to storage. |
| Storage is full | What has no room waits in storage locked, as extra items do today. It stays out of the dungeon, and the same message says how many are locked. Setting out is not stopped. |
| Held items, TMs, orbs and whatever else does not stack | All of them go in, as before. |
| Stuck copies, and the Egg | They go in, as before. |
| A job's item to deliver | It goes in with its stack. A job asks for one. |
| A parked run is resumed | What the run holds counts toward the one stack. It never gives anything up. |
| A parked Pit run is resumed | Nothing moves: the town bag stays in town (§6). |
| A run with a fixed kit, a dojo bout | Nothing moves: the town bag is not used. |
| A party member follows a run | The same as setting out. |

The message comes up when the run is certain to start, and before the party is
told, so nobody waits underground while it is read. The items move the way the
town bag's do (below), under one receipt: a tab that closes half way loses
nothing, and the next visit to town finishes the move. If the save refuses the
move, the team still leaves with one stack, and the rest stays in the town bag.

**A bag with more stacks than slots.**

A bag from before the limits, 99 to a slot, can need more slots than it has
once a slot holds 10.

| Where the extra is | What happens |
|---|---|
| The town bag | On the next visit to town, as many stacks as fit stay and the rest moves to storage. If storage is full, it waits there locked, as extra items do today. One message lists what moved. |
| A parked run (Q6) | It resumes with every item, in as many stacks as that takes. They can be used, dropped or given. The bag takes nothing new, and asks nothing, until its stacks fit. |
| A run waiting for a rescue (SOS) | The same as a parked run. If the player gives up, half goes to storage as today, and storage's stacks do not change. |
| The end of any run | Everything stays in the town bag, in as many stacks as it takes. Only when its slots run out does the rest go to storage, and what has no room is offered in the make-room panel. |
| A save from a device on the old build | The town rule runs on every visit, so it is put right the next time. |
| A reward, gift, trade or market parcel | What the bag has slots for goes in it, the rest in storage. |
| A shop purchase with no slot for it | The shop offers to make room, as today. Throwing items are sold by the handful: what the last stack has no room for goes to storage, and the shop says so. |

**Which stacks leave the town bag** (`bagOverflow`). One at a time, from the
item that takes the most slots, its smallest stack first. So a hoard gives up
its extra stacks, and every item keeps one for as long as it can. Stuck copies
and the Egg stay.

**On the floor.** There is no rule of its own. A copy past a full stack opens
another while a slot is free. With none, the bag is full, and the player is
asked what to swap, as today. A pile is taken whole or left whole, as today. The
one new case is a parked bag that is over its slots: putting one stack down
would not make room, so the item is stepped over with today's line and no
question.

**In co-op.** Each player has their own bag, and no message carries a bag. Party
messages do not change. During the update a player on the old build still
carries 99 to a slot; nothing breaks for either side.

**A trap that spoils food** still turns an item into Grimy Food in a full bag.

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
- **One switch turns it all on:** `BALANCE.bagLimits.enabled`, on since
  2026-12-26. While it is off, the bag works as it did before. It covers the
  limits, the move to storage, the Pit restock and the Pit's resume rule, so
  none of them can go live without the others. The bigger bags do not wait
  for it.

**The bag's rule is `bagSlotDepth(itemId)`**, how many copies a slot holds: the
item's limit with the switch on, 99 with it off. Everything that lays a bag out
in slots reads it, and nothing else knows about limits.

**Setting out is `setOutExtras`** (`item-stacking.ts`), the one place that knows
"one stack in". The square moves those copies to storage
(`SaveService.moveSetOutExtrasToStorage`, `HubWorldScene.packForRun` on every
way into a dungeon), and the carry reads the same rule, so no path takes a
second stack in.

| Uses the new limit | Keeps 99 |
|---|---|
| `addStacked`, `splitIntoStacks`, `rowSlotsUsed`, `rowsFit` (`item-stacking.ts`) | `storage-pools.ts`: Kangaskhan, home and the materials shelf |
| `bagRoomFor` (`storage-quantity.ts`) | `parse.ts`, `floor-host.ts`, `host-strike.ts`, `pay-day.ts`: party messages |
| `cleanseStickyItems` and `convertRandomItem` (`dungeon-turn.store.ts`) | `trade-dialog` and the trade parser: two builds must agree |
| `grantDestination`, `returnLootToBag` and `returnParkedItems`, which split a delivery at the last free slot | `craft-resolver.ts`; gifts and market parcels (pmd-contracts) |

- **No layout may cut a pile.** `mergeLooseStacks` runs after every use and once
  cut each pile to the cap: with the cap at 5, using one of 99 Reviver Seeds
  left 5. It now spills into stacks of the limit, and `splitDeepPiles` does the
  same for a bag that was parked with 99 to a slot.
  `bag-limits-keep-every-copy.spec.ts` counts every copy through random runs.
- **A bag over its slots takes nothing**, not even onto a stack with room
  (`addStacked`, `rowsFit` and `bagRoomFor` agree). Copies that left the bag and
  come back, such as a throw the host refused, always fit.
- **Stuck copies** (a Sticky Trap) keep stacks of their own, as today.
- **The save format does not change.** The restock's "already used" mark goes
  beside `tutorMoves` on the Pit copies' row, which the save holds as an open
  object. The reader of a restored run (`carriedRunOf`) must learn it.
- **The party waits** for an open restock as it does for a move (doc 97
  §5.1). The flag is the same. The chat line is new, since today's says
  "to choose a move".
- **Player text:** the bag tile and the item's details say "10 a stack". New
  keys in en, es and ja, and the owner sees each one before merge (§11).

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
    ('reviver_seed', 10), ('max_reviver_seed', 3), ('oran_berry', 30), ('sitrus_berry', 30),
    ('leppa_berry', 20), ('elixir', 20), ('max_elixir', 20), ('apple_red', 40), ('big_apple', 20),
    ('huge_apple', 10), ('golden_apple', 5), ('escape_orb', 3), ('key', 5), ('link_box', 5),
    ('lum_berry', 20), ('heal_seed', 10), ('blast_seed', 10), ('sleep_seed', 10), ('stun_seed', 10),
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
| `bigger-bags` | The game's new bag sizes. Built. Live as soon as it ships, whatever the switch says | `server-bag` |
| `bag-rule` | The table (§3), the switch, the counting, and no pile is ever cut. Built, reworked on 2026-12-25 for one limit a stack (#7745) | none |
| `deliveries` | Rewards, trades, purchases and a run's bag split between the bag and storage (#7897). Built | `bag-rule` |
| `floor-pickups` | A dungeon floor: today's full-bag rule, and the parked bag that is over its slots (§7). Built. The refusals and part takes the whole-bag rule needed are gone | `bag-rule` |
| `town-and-text` | The town bag's move to storage and its message, one stack in, "10 a stack", the wiki. Built | `deliveries` |
| `pit-rules` | Where the restock is, the once-only move, and a resume that leaves the town bag in town. Built | `deliveries` |
| `restock-room` | Kangaskhan, her dialog and the party's wait. Built | `pit-rules` |
| `pit-sim` | `pnpm sim:pit` learns bags, limits and the restock. Built | `pit-rules` |
| `switch-on` | The final simulator numbers and any limit the data changed go to the owner, then the switch goes on. **Done 2026-12-26** (#7903) | all of them |

Only `bigger-bags` changes anything for players before `switch-on`.

## §11 The new lines in town, the bag and the wiki

All of them show while the switch is on (`town-and-text`, §10). The numbers in
`{{ }}` come from the limits table. "Before" is a wording that was never shown to
players: the whole-bag rule's, or the last draft's.

| Where | | English | Spanish | Japanese |
|---|---|---|---|---|
| Bag row, item details, storage tile | Before | {{max}} at most | Máx. {{max}} | {{max}}こまで |
| | **Now** | **{{max}} a stack** | **{{max}} por pila** | **ひとまとめ {{max}}こ** |
| The same, for a pile over its limit | Before | Over the limit of {{max}} | Supera el máx. de {{max}} | {{max}}こを オーバー |
| | **Now** | gone | gone | gone |
| Town message, title | Before | Extra items moved to storage | Objetos de más, al almacén | こえた ぶんを 倉庫へ うつした |
| | **Now** | the same | the same | **あまった ぶんを 倉庫へ うつした** |
| Town message, first line | Before | Your bag holds only so many of each item. These extra copies are in storage now: | Tu bolsa solo admite cierta cantidad de cada objeto. Las copias de más ya están en el almacén: | どうぐばこに 入る かずは どうぐごとに きまっている。こえた ぶんは いま 倉庫に ある： |
| | **Now** | **Your bag is out of slots. These are in storage now:** | **A tu bolsa no le quedan huecos. Esto ya está en el almacén:** | **どうぐばこに あきが ない。これは いま 倉庫に ある：** |
| The same message on setting out, first line | Before | none | none | none |
| | **New** | **Only one stack of each item goes into a dungeon. These are in storage now:** | **A una mazmorra solo entra una pila de cada objeto. Esto ya está en el almacén:** | **ダンジョンに 持っていけるのは どうぐごとに ひとまとめだけ。これは いま 倉庫に ある：** |
| Town message, one row an item | the same | {{item}} ×{{count}} | {{item}} ×{{count}} | {{item}} ×{{count}} |
| Town message and the shop, when storage is full | the same | {{count}} locked: storage is full. | Bloqueados por almacén lleno: {{count}}. | {{count}}こは ロック中。倉庫が いっぱい。 |
| Town message, button | the same | Continue | Continuar | つづける |
| Kecleon's counter, after "Bought ..." | Before | Your bag holds {{max}} at most, so {{count}} went to storage. | Tu bolsa admite {{max}} como máximo. Al almacén: {{count}}. | どうぐばこに 入るのは {{max}}こまで。{{count}}こは 倉庫へ おくった。 |
| | **Now** | **Your bag is full, so {{count}} went to storage.** | **Tu bolsa está llena. Al almacén: {{count}}.** | **どうぐばこが いっぱいなので、{{count}}こは 倉庫へ おくった。** |

The nine lines for a limit on a dungeon floor (`at-limit`, `left-rest` and the
rest) are gone. A full bag says what it says today.

**The wiki** is English only:

- The item tables get a last column, "Per bag slot", with the number: 1 for an
  item that does not stack.
- **Two lines that exist change and one is new, and they need the owner's yes.**
  The words around them stay:

| Where | Today | With the limits on |
|---|---|---|
| The bag | A stackable item fills a slot up to 99. | A stackable item fills a slot up to its own limit, and the next copy opens a new slot. The item tables show each limit. |
| The bag, a new line | none | Setting out, you take at most one stack of each stackable item. The rest goes to storage, and a message lists it. Items you find can fill more stacks while a slot is free, and all of them stay in your bag when you come home. |
| Storage limits | She counts the way the bag does: a stack of up to 99 takes one space | In storage a stack of up to 99 takes one space |

**Pictures**, from a test build with the switch on, taken with the first limits (an
Apple says "20 a stack" there, and 40 since 2026-12-27):
[the message on setting out](previews/104-bag-limits/4-set-out-message-desktop.jpg),
[the town message](previews/104-bag-limits/1-town-message-desktop.jpg),
[a bag with two stacks of one item](previews/104-bag-limits/2-bag-two-stacks-desktop.jpg)
and [a full bag on a floor](previews/104-bag-limits/3-full-bag-floor-desktop.jpg).

**How it reads:**

- The town message is one dialog with a row for each item, for example "Reviver
  Seed ×15". It comes up before what the player is owed is placed, and only
  when something moved. On setting out it is the same dialog with its own first
  line, and Continue, Escape and B all go on into the dungeon.
- A bag row's spoken name has the same words: "Reviver Seed, 3, 10 a stack".
- The town Bag has one row an item, as today, with every copy counted. In a
  dungeon each stack has its own row.
- In the town Bag the number follows the name over the row's two lines, so a
  name is never cut for it. The longest Spanish Gummi names leave it no room
  there on a wide screen. The item's details and the row's spoken name still
  say it.
- A held copy says no number on its row, because it is not in a stack.

## §12 The Pit's restock room, and its new lines

Built behind the switch (`restock-room`, §10). The rule of §6 is
`isPitRestockFloor` and `restockPitRun`; this is what a player meets.

- **The room.** Kangaskhan stands in the rest floor's room, three tiles east
  of Electivire: a sprite and a tile, never an entity. No tile is beside both,
  so a step up to one never opens the other.
- **Her dialog** (`PitRestockDialogComponent`) is town storage's shelf and
  details, with town's two sides: "In storage" to take from, "Your bag" to
  store from. An item goes one way. Each item to take says how far it fills,
  and a line under the number says why its plus is off. A screen reader hears
  the same words as part of the number's value. The foot counts the free slots,
  the storage space and the picks as they will be, and one button does all of
  it.
- **A pick taken back** can leave too little room for the others. They stand,
  the foot says what is missing, and the button waits until everything fits.
- **How often she comes** is `BALANCE.pitRest.restockEveryFloors` and nothing
  else. The numbers in the lines are read from it, so another interval changes
  no text.
- **Closing** it with the X, Escape or B moves nothing and does not use the
  restock up. A visit after it is used says so, and holds nobody.
- **The party waits** through the flag of doc 97 §5.3. An optional `restock`
  beside `deciding` only picks the words. A build from before it drops the
  field, waits all the same and says "to choose a move".
- **A player who is away** for two minutes while the party waits has the
  dialog closed for them. Nothing is moved and the restock is not used.
- **The panel and the wiki** say "past floor 100", because the first stretch
  has no restock. They never say which floor.

| Where | English | Spanish | Japanese |
|---|---|---|---|
| Set Out, the Pit's panel | Past floor {{floors}} there is one restock in every {{floors}} floors: on one of the rest floors, Kangaskhan lets you fill each item back up to one stack from your storage and put items in, once. | Pasado el piso {{floors}} hay un reabastecimiento cada {{floors}} pisos: en uno de los pisos de descanso, Kangaskhan te deja rellenar cada objeto hasta una pila desde tu almacén y guardar otros, una sola vez. | {{floors}}階より先では、{{floors}}階ごとに1回だけ補給できます。休憩の階のどれかで、ガルーラが倉庫の道具をそれぞれひとまとめまで補給し、道具をあずかってもくれます。できるのは1回だけです。 |
| The same | If you save and leave, your Pit run keeps the bag it had. What is in your town bag stays in town when you resume. | Si guardas y sales, tu expedición del Pozo conserva la bolsa que llevaba. Lo que haya en tu bolsa del pueblo se queda en el pueblo al continuar. | 保存して外に出ると、試練の穴の探検はそのときのバッグのまま残ります。再開しても、町のバッグの中身は町に残ります。 |
| Dialog, title | Kangaskhan's Restock | Reabastecimiento de Kangaskhan | ガルーラの ほきゅう |
| Dialog, intro | Fill each item up to one stack, store what you like, then confirm once. Until then nothing moves, and closing this keeps the restock for later. | Llena cada objeto hasta una pila, guarda lo que quieras y confirma una sola vez. Hasta entonces nada se mueve, y si cierras, el reabastecimiento sigue disponible. | どうぐは それぞれ ひとまとめまで ほきゅうできる。 あずけるのは いくつでも いい。 さいごに 1かいだけ けっていする。 それまでは なにも うごかない。 とじても ほきゅうは のこる。 |
| An item: how many are in storage | {{count}} in storage | {{count}} en el almacén | 倉庫に {{count}}こ |
| An item: how many the bag holds | {{count}} in your bag | {{count}} en tu bolsa | どうぐばこに {{count}}こ |
| An item: how many are picked | Taking {{count}} | Te llevas {{count}} | {{count}}こ もっていく |
| The same, to store | Storing {{count}} | Guardas {{count}} | {{count}}こ あずける |
| An item to take: how far a restock fills it | Fills up to {{max}} | Se llena hasta {{max}} | {{max}}こまで ほきゅう |
| An item the bag has a full stack of, or more | You have a full stack | Ya tienes una pila llena | ひとまとめ ある |
| Under the number, the plus off: one stack | A restock fills an item up to one stack: {{max}}. | Un reabastecimiento llena cada objeto hasta una pila: {{max}}. | ほきゅうできるのは ひとまとめ {{max}}こまで。 |
| The same, when everything there is has been picked | That is all there is. | No hay más. | これで ぜんぶ。 |
| An item none of which fits, and under the number | No free slot | Sin huecos libres | どうぐばこに あきが ない |
| An item storage has no room for, and under the number | Storage is full | El almacén está lleno | 倉庫が いっぱい |
| An item picked up on this floor | Picked up on this floor, so it stays in your bag | Recogido en este piso: se queda en tu bolsa | この フロアで ひろった ものなので あずけられない |
| Button in the item's details | Take as many as fit: {{count}} | Llevar todos los que quepan: {{count}} | はいるだけ もっていく：{{count}}こ |
| The same, once they are picked | Take none | No llevar ninguno | もっていかない |
| The same button, on the bag's side | Store as many as fit: {{count}} | Guardar todos los que quepan: {{count}} | はいるだけ あずける：{{count}}こ |
| The same, once they are picked | Store none | No guardar ninguno | あずけない |
| Foot of the dialog | Free bag slots: {{free}} of {{cap}} | Huecos libres en la bolsa: {{free}} de {{cap}} | どうぐばこの あき：{{cap}}の うち {{free}} |
| Foot of the dialog, when the bag is short of slots | Free slots your bag still needs: {{count}}. Store more or take less. | Huecos que le faltan a tu bolsa: {{count}}. Guarda más o llévate menos. | どうぐばこの あきが {{count}}つ たりない。 もっと あずけるか、 もっていく ものを へらそう。 |
| Foot of the dialog, when storage is short of room | Storage has no room for all of this. Store less or take more. | En el almacén no cabe tanto. Guarda menos o llévate más. | 倉庫に ぜんぶは はいらない。 あずける ものを へらすか、 もっと もっていこう。 |
| Foot of the dialog, the one confirm | Confirm | Confirmar | けってい |
| Second visit | You already restocked here. There is one restock in every {{floors}} floors. | Ya te has reabastecido aquí. Hay un reabastecimiento cada {{floors}} pisos. | ここでは もう ほきゅうした。 ほきゅうは {{floors}}かいごとに 1かいだけだ。 |
| Second visit, button | Continue | Continuar | つづける |
| Dungeon log, done | Items taken from your storage: {{count}}. | Objetos sacados de tu almacén: {{count}}. | 倉庫から どうぐを {{count}}こ とりだした。 |
| Dungeon log, what was stored | Items put into your storage: {{count}}. | Objetos guardados en tu almacén: {{count}}. | 倉庫に どうぐを {{count}}こ あずけた。 |
| Dungeon log, a save that failed | The restock did not go through. Your storage and your bag are as they were. Talk to Kangaskhan to try again. | No se ha podido completar el reabastecimiento. Tu almacén y tu bolsa están como estaban. Habla con Kangaskhan para volver a intentarlo. | ほきゅうは できなかった。 倉庫も どうぐばこも もとのままだ。 ガルーラに はなしかけると もういちど ためせる。 |
| Chat, for the others | Waiting for {{name}} to finish restocking. | Esperando a que {{name}} termine de reabastecerse. | {{name}}の ほきゅうが おわるのを まっている。 |
| Chat and dialog, for the player shopping | Your party is waiting for you to finish restocking. | Tu grupo está esperando a que termines de reabastecerte. | パーティは きみの ほきゅうが おわるのを まっている。 |
| The others, while that player is away | Still waiting for {{name}} to finish restocking. If they stay away, their restock closes in {{seconds}}s. | Aún esperando a que {{name}} termine de reabastecerse. Si sigue sin responder, su reabastecimiento se cerrará en {{seconds}} s. | まだ {{name}}の ほきゅうが おわるのを まっている。このまま へんじが ないと {{seconds}}びょうで ほきゅうが とじる。 |
| The player who is away | Your party is waiting for you to finish restocking. With no input, the restock closes in {{seconds}}s. Press or tap anything to keep it open. | Tu grupo está esperando a que termines de reabastecerte. Si no haces nada, el reabastecimiento se cerrará en {{seconds}} s. Pulsa o toca cualquier cosa para mantenerlo abierto. | パーティは きみの ほきゅうが おわるのを まっている。なにも しないと {{seconds}}びょうで ほきゅうが とじる。なにか おすか さわると そのまま えらべる。 |
| The others, once it closed by itself | {{name}} was away too long, so their restock closed by itself. Nothing was moved. | {{name}} estuvo ausente demasiado tiempo y su reabastecimiento se cerró solo. No se movió nada. | {{name}}は ながく はなれていたので ほきゅうが ひとりでに とじた。なにも うごいていない。 |
| That player | You were away too long, so your restock closed by itself. Nothing was moved. | Estuviste ausente demasiado tiempo y tu reabastecimiento se cerró solo. No se movió nada. | ながく はなれていたので ほきゅうが ひとりでに とじた。なにも うごいていない。 |

Lines town already has are used again for the two sides ("In storage", "Your
bag"), the filter, "How many", "10 a stack", "Stuck", "Does not stack", the
storage counter, and an empty storage or bag.

**What changed first on 2026-12-25,** when she began to take items in. The owner
had seen the old line of each pair:

| Where | Language | Before | Now |
|---|---|---|---|
| Set Out, the Pit's panel | English | Past floor {{floors}} there is one restock in every {{floors}} floors: on one of the rest floors, Kangaskhan lets you take items out of your storage, once. | Past floor {{floors}} there is one restock in every {{floors}} floors: on one of the rest floors, Kangaskhan lets you take items out of your storage and put items in, once. |
| Set Out, the Pit's panel | Spanish | Pasado el piso {{floors}} hay un reabastecimiento cada {{floors}} pisos: en uno de los pisos de descanso, Kangaskhan te deja sacar objetos de tu almacén, una sola vez. | Pasado el piso {{floors}} hay un reabastecimiento cada {{floors}} pisos: en uno de los pisos de descanso, Kangaskhan te deja sacar objetos de tu almacén y guardar otros, una sola vez. |
| Set Out, the Pit's panel | Japanese | {{floors}}階より先では、{{floors}}階ごとに1回だけ補給できます。休憩の階のどれかで、ガルーラが倉庫の道具を1回だけ取り出させてくれます。 | {{floors}}階より先では、{{floors}}階ごとに1回だけ補給できます。休憩の階のどれかで、ガルーラが倉庫の道具を取り出したり、道具をあずかったりしてくれます。できるのは1回だけです。 |
| Dialog, intro | English | Pick everything you want, then confirm once. Until then nothing moves, and closing this keeps the restock for later. | Pick what to take and what to store, then confirm once. Until then nothing moves, and closing this keeps the restock for later. |
| Dialog, intro | Spanish | Elige los objetos que quieras y confirma una sola vez. Hasta entonces nada se mueve, y si cierras, el reabastecimiento sigue disponible. | Elige qué llevarte y qué guardar, y confirma una sola vez. Hasta entonces nada se mueve, y si cierras, el reabastecimiento sigue disponible. |
| Dialog, intro | Japanese | ほしい ものを ぜんぶ えらんで、 さいごに 1かいだけ けっていする。 それまでは なにも うごかない。 とじても ほきゅうは のこる。 | もっていく ものと あずける ものを えらんで、 さいごに 1かいだけ けっていする。 それまでは なにも うごかない。 とじても ほきゅうは のこる。 |
| The one confirm | English | Take the picked items | Confirm |
| The one confirm | Spanish | Llevar lo elegido | Confirmar |
| The one confirm | Japanese | えらんだ ものを もっていく | けってい |
| Chat, a restock that closed by itself | English | {{name}} was away too long, so their restock closed by itself. Nothing was taken. | {{name}} was away too long, so their restock closed by itself. Nothing was moved. |
| Chat, a restock that closed by itself | Spanish | {{name}} estuvo ausente demasiado tiempo y su reabastecimiento se cerró solo. No se sacó nada. | {{name}} estuvo ausente demasiado tiempo y su reabastecimiento se cerró solo. No se movió nada. |
| Chat, a restock that closed by itself | Japanese | {{name}}は ながく はなれていたので ほきゅうが ひとりでに とじた。なにも とりだされていない。 | {{name}}は ながく はなれていたので ほきゅうが ひとりでに とじた。なにも うごいていない。 |
| The same, for that player | English | You were away too long, so your restock closed by itself. Nothing was taken. | You were away too long, so your restock closed by itself. Nothing was moved. |
| The same, for that player | Spanish | Estuviste ausente demasiado tiempo y tu reabastecimiento se cerró solo. No se sacó nada. | Estuviste ausente demasiado tiempo y tu reabastecimiento se cerró solo. No se movió nada. |
| The same, for that player | Japanese | ながく はなれていたので ほきゅうが ひとりでに とじた。なにも とりだされていない。 | ながく はなれていたので ほきゅうが ひとりでに とじた。なにも うごいていない。 |
| Foot of the dialog | English | Items picked: {{count}} | Taking {{count}} · Storing {{count}} |
| Foot of the dialog | Spanish | Objetos elegidos: {{count}} | Te llevas {{count}} · Guardas {{count}} |
| Foot of the dialog | Japanese | えらんだ どうぐ：{{count}}こ | {{count}}こ もっていく · {{count}}こ あずける |
| An item's stack, now in the bag's words | English | Stacks up to {{max}} | {{max}} a stack |
| An item's stack, now in the bag's words | Spanish | Se apila hasta {{max}} | {{max}} por pila |
| An item's stack, now in the bag's words | Japanese | {{max}}こまで まとめられる | ひとまとめ {{max}}こ |
| The wiki | English | Past floor 100 there is one restock in every 100 floors. On one of the rest floors there, Kangaskhan stands beside Electivire and lets each player take items out of their own storage while the bag has free slots. You pick everything first and confirm once. She takes nothing in. | Past floor 100 there is one restock in every 100 floors. On one of the rest floors there, Kangaskhan stands beside Electivire and lets each player take items out of their own storage and put items in, as in town. What you store frees bag slots for what you take. You pick everything first and confirm once. |

**What changed later on 2026-12-25,** when taking was held to one stack. "Before"
is the last line the owner was sent:

| Where | Language | Before | Now |
|---|---|---|---|
| Set Out, the Pit's panel | English | Past floor {{floors}} there is one restock in every {{floors}} floors: on one of the rest floors, Kangaskhan lets you take items out of your storage and put items in, once. | Past floor {{floors}} there is one restock in every {{floors}} floors: on one of the rest floors, Kangaskhan lets you fill each item back up to one stack from your storage and put items in, once. |
| Set Out, the Pit's panel | Spanish | Pasado el piso {{floors}} hay un reabastecimiento cada {{floors}} pisos: en uno de los pisos de descanso, Kangaskhan te deja sacar objetos de tu almacén y guardar otros, una sola vez. | Pasado el piso {{floors}} hay un reabastecimiento cada {{floors}} pisos: en uno de los pisos de descanso, Kangaskhan te deja rellenar cada objeto hasta una pila desde tu almacén y guardar otros, una sola vez. |
| Set Out, the Pit's panel | Japanese | {{floors}}階より先では、{{floors}}階ごとに1回だけ補給できます。休憩の階のどれかで、ガルーラが倉庫の道具を取り出したり、道具をあずかったりしてくれます。できるのは1回だけです。 | {{floors}}階より先では、{{floors}}階ごとに1回だけ補給できます。休憩の階のどれかで、ガルーラが倉庫の道具をそれぞれひとまとめまで補給し、道具をあずかってもくれます。できるのは1回だけです。 |
| Dialog, intro | English | Pick what to take and what to store, then confirm once. Until then nothing moves, and closing this keeps the restock for later. | Fill each item up to one stack, store what you like, then confirm once. Until then nothing moves, and closing this keeps the restock for later. |
| Dialog, intro | Spanish | Elige qué llevarte y qué guardar, y confirma una sola vez. Hasta entonces nada se mueve, y si cierras, el reabastecimiento sigue disponible. | Llena cada objeto hasta una pila, guarda lo que quieras y confirma una sola vez. Hasta entonces nada se mueve, y si cierras, el reabastecimiento sigue disponible. |
| Dialog, intro | Japanese | もっていく ものと あずける ものを えらんで、 さいごに 1かいだけ けっていする。 それまでは なにも うごかない。 とじても ほきゅうは のこる。 | どうぐは それぞれ ひとまとめまで ほきゅうできる。 あずけるのは いくつでも いい。 さいごに 1かいだけ けっていする。 それまでは なにも うごかない。 とじても ほきゅうは のこる。 |
| An item to take, its limit | English | {{max}} a stack | Fills up to {{max}} |
| An item to take, its limit | Spanish | {{max}} por pila | Se llena hasta {{max}} |
| An item to take, its limit | Japanese | ひとまとめ {{max}}こ | {{max}}こまで ほきゅう |
| The wiki | English | Past floor 100 there is one restock in every 100 floors. On one of the rest floors there, Kangaskhan stands beside Electivire and lets each player take items out of their own storage and put items in, as in town. What you store frees bag slots for what you take. You pick everything first and confirm once. | Past floor 100 there is one restock in every 100 floors. On one of the rest floors there, Kangaskhan stands beside Electivire and lets each player fill each item back up to one stack from their own storage, the most a new run sets out with, and put in as much as storage holds. A bag that has found more than a stack keeps it all, and only gets no more. What you store frees bag slots for what you take. You pick everything first and confirm once. |

The other new lines are in the first table: a full stack, and why the plus is
off. On the bag's side the limit still reads "10 a stack".

**The wiki** is English only, two new lines in the Pit's topic:

- "Past floor 100 there is one restock in every 100 floors. On one of the rest
  floors there, Kangaskhan stands beside Electivire and lets each player fill
  each item back up to one stack from their own storage, the most a new run
  sets out with, and put in as much as storage holds. A bag that has found more
  than a stack keeps it all, and only gets no more. What you store frees bag
  slots for what you take. You pick everything first and confirm once."
- "If you rest and leave a Pit run, it keeps the bag it had. A resumed Pit run
  does not bring in what is in your town bag."

**Pictures**, from a test build with the switch on, taken with the first limits
(§1 has the numbers of today). The dialog's two show
the storage side with the Reviver Seeds back at one stack, the reason under the
number, and Sitrus Berries the bag already has more than a stack of:
[the room](previews/104-bag-limits/4-pit-restock-room.jpg),
[her dialog](previews/104-bag-limits/5-pit-restock-dialog-desktop.jpg) and
[her dialog on an upright phone](previews/104-bag-limits/6-pit-restock-dialog-phone.jpg).

## Open items

- none (the bigger stacks of 2026-12-27, §1: built whole, in the one table)
- #7745 done: one limit a stack, on a dungeon floor, in town and in the words, and one stack in (§7, §11).
- none (approved, partly built: §10's ten tickets were proposed on 2026-12-24 with this doc, and each replaces its part of this line with its number when it lands)
- none (outside this plan, proposed as a ticket of its own: a Pit run parked past floor 999 is left out when a cloud save is restored, bag included, because `RUN_LOADOUT_LIMITS.maxFloor` is 999)
- #7902 done: the Pit's restock room, back to one stack and storing free, her dialog and the party's wait (§6, §12), behind the switch.
- #7533: a follow-up for after the runs parked before the change have ended.
