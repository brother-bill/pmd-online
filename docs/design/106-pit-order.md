# 106. The Pit: every dungeon in any order, as hard as its floor

_Provenance: **approved by the owner on 2026-12-26, and on since 2026-12-27**
(`BALANCE.pitOrder.enabled`), together with the mini bosses of doc 103. "Today"
in the comparisons below is the main quest's order, which every run was on
before. It replaces this document's first version, in which a
dungeon could only trade places with one about as strong. The owner wants all
104 dungeons in any order, and the Pit as hard whichever order it is. The code
was read at pmd-online `9eee1480a`. The numbers were measured on it with
`pnpm sim:pit-order`. §9 has the five choices, all built as recommended._

## §1 In one screen

Before, every run of the Pit of 104 Trials went through the same dungeons: Tiny
Woods on floors 1 to 5, Frosty Forest on 6 to 10, and so on. Now all 104 come once
in the first 520 floors, in an order that changes every day.

- **Every day has its own order of all 104 dungeons,** the same for everybody
  that day. Golden Chamber can be floor 1 and Tiny Woods floor 91.
- **The floor decides how hard it is, the dungeon decides what it is.** Levels,
  items, Poké and EXP come from the floor number. The Pokémon, the ground, the
  music, the weather and the guardian come from the dungeon.
- **Levels alone are not enough.** The Pit already sets every wild Pokémon to
  its floor's level. In a random order the same teams still get 14 floors less deep
  with a packed bag and 39 with a hoarder's, because late dungeons are full of
  fully evolved Pokémon.
- **So each floor also has a strength,** and its wild Pokémon are scaled to it.
  Late dungeons are toned down when they come early, and early ones toughened
  when they come late. Guardians get the same, each by a measured number.
- **With that, a random order is as deep as today's on average:** 1.2 floors less
  with a packed bag (out of 51), 0.2 less with a hoarder's (out of 96) and 0.7
  more for a new team (out of 15).
- **A bad day is not within one floor.** The worst order found costs 6 floors with
  a packed bag. Orders are known in advance, so days worse than 5 can be found and
  dealt again (§4.2).
- **Eight dungeons wait below floor 100.** Many teams can hardly hurt what lives
  there, and no scaling mends that (§3.4).
- **A run keeps the order of the day it began on,** in a party, after a reload
  and when it is parked for a week.

Two days, first ten stretches of five floors:

| Floors | Today | One day | Another day |
|---|---|---|---|
| 1 to 5 | Tiny Woods | Hidden Highland | Northern Desert |
| 6 to 10 | Frosty Forest | Meteor Cave | Sky Peak 7th Pass |
| 11 to 15 | Mt. Thunder | Northern Desert | Mt. Horn |
| 16 to 20 | Mt. Blaze | Deep Limestone Cavern | Mystery Jungle |
| 21 to 25 | Western Cave | Sky Peak 7th Pass | Deep Dusk Forest |
| 26 to 30 | Buried Relic | Mt. Steel Depths | Ice Maze |
| 31 to 35 | Lightning Field | Uproar Forest | Silent Chasm |
| 36 to 40 | Deep Dark Crater | Treeshroud Forest | Solar Cave |
| 41 to 45 | Northwind Field | Northwind Field | Sky Peak Pass |
| 46 to 50 | Surrounded Sea | Crystal Cave | Dark Crater |
| Guardian of floor 50 | Lugia | Diancie | Darkrai |

## §2 What the floor decides, and what the dungeon keeps

| | Decided by the floor | The dungeon's own |
|---|---|---|
| **Wild Pokémon** | Their level, how strong they are on average, how many there are, how strong a move they may use | Which species, their types, abilities and moves, and who is strong or weak among them |
| **Guardian** (50, 100, ...) | Its level, its HP and how hard it hits | Who it is, its moves, its arena |
| **EXP** | What an average wild Pokémon of the floor is worth, and the catch-up | Which of them are worth more |
| **Items and Poké** | How many, how good, and the size of a pile | Which kinds suit the place |
| **The floor's plan** | Its size, its rooms, how many traps, and the chance of a Monster House | Its tiles, and whether water, lava or a chasm fills the gaps |
| **Everything you see and hear** | | The tiles, the music, the weather, the name in the log |

Three rows need new work: how strong the wild Pokémon are, how strong the
guardian is, and what a wild Pokémon is worth in EXP. The others work this way
today. **Rooms and traps already come from the floor** and not from the dungeon:
the Pit has one floor plan for all its dungeons, and this design keeps it.

## §3 How strength is evened out

### §3.1 The three ways, compared

All of them keep the floor's level. Base stats are the number each species has
in the main series, added up: 200 for Magikarp, 600 for Dragonite.

| | What it does | Good | Bad |
|---|---|---|---|
| **1. Level only** | Nothing more. It is what the Pit does now | Nothing to build | A floor's average runs from 255 to 519 base stats |
| **2. Level and a strength factor: recommended** | Each floor has a strength. All its wild Pokémon's stats are multiplied by one number, so that their average is the floor's | Every floor is on its mark. Every dungeon keeps all its species, and a strong one is still stronger than its neighbors | A Dragonite on floor 3 is a mild one, and the player has to be told so |
| **3. Level and evolution stages** | Each wild Pokémon is swapped for the stage of its line nearest to the floor's strength | It looks natural: Dratini early, Dragonite late | It swaps more than half of what lives in the dungeons. Those that do not evolve stay as they are, so averages still run from 270 to 400. Guardians have no stages |

What the factor does:

- **Tyranitar on floor 3** (Desert Region), level 4: 19 HP in place of 22, and
  Attack 12 in place of 16.
- **Magikarp on floor 98** (Stormy Sea), level 80: 141 HP in place of 134, and
  Attack 37 in place of 33. It is still the weakest thing there.
- **On floor 3** the factor runs from 0.57 (Golden Chamber) to 1.22 (Murky
  Forest). **On floor 98** it runs from 0.65 to 1.39.
- **EXP goes with it.** A wild Pokémon is worth what the floor's average is
  worth, a bit more or less by species. Without this an order with strong
  dungeons early would level a team faster.

**The strength of a floor** follows today's Pit with its bumps smoothed out:

| Floor | 1 | 15 | 40 | 50 | 75 | 100 | 130 | 175 | 300 | 520 |
|---|---|---|---|---|---|---|---|---|---|---|
| Average base stats | 295 | 316 | 318 | 322 | 322 | 342 | 400 | 460 | 530 | 600 |
| The same until 2026-12-29 | 295 | 316 | 318 | 322 | 322 | 342 | 400 | 440 | 460 | 490 |

**From floor 130 down it leaves today's Pit behind** (owner, 2026-12-29). Every
Pokémon is at level 100 from about floor 124 on, so the first table made the Pit
hardly any harder below that. §3.5 has what the new rows do.

### §3.2 Guardians

A guardian with the right base stats is still not a fair one. With all of them at
Lugia's 680, Buzzwole on floor 50 costs a team more than twice as much as Lugia,
and Cosmoem less than half.

- **So each guardian has a measured number,** one for floor 50, one for floor 100
  and one for 150 and below. With it, each costs a team about what Lugia costs
  on floor 50 today and Rayquaza on floor 100.
- **Three numbers and not one,** because a guardian's moves change with its level.
- **The numbers are a list in the repository** (102 guardians), and a script
  measures it again after a change to moves or combat.
- **From floor 150 on** every guardian is about as hard as Rayquaza would be
  there. Today's go up and down: Giratina on 150 costs a team four times what
  Virizion does on 200.
- **Bidoof and Meltan never guard a trial.** They come in packs of two and four,
  and the prize is one Pokémon. Tiny Woods and Mt. Steel never stand on floors 46
  to 50, 96 to 100 and so on. They do not today either.

### §3.3 Moves, abilities and Monster Houses

- **Powerful moves** need nothing. The Pit already caps how strong a move a wild
  Pokémon may use by the floor: 40 at first, and no cap from floor 64.
- **Moves that hit the whole room,** and abilities, stay as they are. What they
  add was measured: the HP that one wild Pokémon costs a team typically differs by
  15% between dungeons with the factor, and by 27% with the level alone.
- **Monster Houses** come as often as the floor says, and their five Pokémon are
  scaled like the others. On floor 78 one ends the run of a strong team with an
  empty bag 29% of the time, against 53% with the level alone.

### §3.4 The eight dungeons that wait

In a few dungeons strong teams fall far more often than anything above explains.
Ghosts, Pokémon with Levitate and Shedinja live there, and a team of Normal,
Fighting or Ground attackers can hardly touch them. At the strength of floor 91,
a strong team of two with an empty bag falls in 9% of its fights in Dark
Wasteland and in 2% in the average dungeon. **Making them weaker does not help:**
with a fifth off their stats it is still 8%.

So these eight stand on floor 101 or deeper, in any order: Dark Wasteland,
Spacial Cliffs, Buried Relic, Temporal Tower, Dusk Forest, Dark Hill, Barren
Valley and Concealed Ruins. The other 96 can be on any floor from 1. Today one of
the eight comes before floor 100 (Buried Relic, 26 to 30).

### §3.5 Stronger from floor 130 down

The owner asked for wild Pokémon that keep getting stronger (2026-12-29), and for the
new rows to be checked against one thing: does a single hit become a knockout nobody
can avoid? The first rows went up to 900 at floor 520. The owner found 900 and 750 too
high and chose 600 the same day, before any of them was released. Measured with twelve
strong teams of two at level 100, at full HP and with an empty bag, in all 104 dungeons:

| Floor | Strength, before and now | One fight costs the team | The leader falls in | A hit on a healthy Pokémon knocks it out |
|---|---|---|---|---|
| 130 | 400, no change | 8% of its HP | 1% of fights | 1 in 250 |
| 175 | 440 → 460 | 9% → 10% | 1%, no change | 1 in 250, no change |
| 300 | 460 → 530 | 10% → 12% | 2% → 3% | 1 in 70 → 1 in 50 |
| 520 and below | 490 → 600 | 11% → 16% | 2% → 5% | 1 in 65 → 1 in 40 |
| 520, not taken | 490 → 750 | 11% → 24% | 2% → 12% | 1 in 65 → 1 in 22 |
| 520, not taken | 490 → 900 | 11% → 33% | 2% → 25% | 1 in 65 → 1 in 14 |

The two rows not taken were measured just before the new walking heal
(`docs/audit/walking-heal-built.md`) and the new wild forms of doc 109, the others after
them. Neither moved a figure by more than a point.

- **A single hit is not a sure knockout.** The average hit takes 29% of a Pokémon's HP,
  where it took 25%. In the worst dungeon about 1 hit in 7 on a healthy Pokémon knocks
  it out, where it was 1 in 8.
- **Mini bosses go with the wild Pokémon,** and their stairs stay shut until they fall.
  Without items the leader falls to one on floor 290 in 20% of fights (12% before), and
  on floor 510 in 32% (16% before; 58% with 750 and 77% with 900).
- **Guardians do not go with them.** Their list has one number for every trial from
  floor 150 down (§3.2). On floor 500 the leader falls to one in 69% of fights without
  items, so a trial is still much harder than the mini bosses around it.
- **It stops at floor 520.** Below that the last row holds.
- **Whole runs lose under a floor on average.** `PIT_ORDER_ARMS=past,daily pnpm
  sim:pit-order` plays the same teams on the same days and seeds with the old rows and
  the new ones, here on the release of 2026-12-29 with its new walking heal. On it a
  hoarder's team gets some 34 floors deeper than the day before. With a packed bag both reach floor 57.2 (240 runs each,
  10 days): none of those runs gets as far as floor 130. With a hoarder's they reach
  130.6 with the old rows and 129.9 with the new (720 runs each, 12 days). Of those, 113
  got past floor 175 with the old and 104 with the new, and 36 and 25 past floor 200.
  Every run that ended by floor 130 ended on the same floor.
- **EXP stays what it was.** The Pit's Pokémon reach level 100 at floor 123 and a team is
  there soon after, so more EXP would change nothing. A straggler still has the catch-up.

## §4 How hard, measured

`pnpm sim:pit-order` plays the same teams on the same seeds in today's order and
in random ones, with today's rest floors (2026-12-26). Three kinds of player:

- **New:** two quiz starters with a packed bag (19 teams).
- **Packed:** 12 strong teams of two with 10 Oran Berries, 5 Sitrus Berries, 5
  Reviver Seeds and 4 Max Elixirs.
- **Hoarder:** the same 12 teams with 20 Sitrus Berries, 15 Reviver Seeds and 12
  Max Elixirs.

These tables were measured before any of it was built, on orders dealt from
numbers in place of days. The simulator now plays the shipped rule and strengths,
so the recommended row is `PIT_ORDER_ARMS=daily
PIT_ORDER_DAYS=2027-01-01..2027-01-24 pnpm sim:pit-order`, and evolution stages
are gone from it. The top of `src/testing/pit-sim/pit-order.run.ts` lists the
other settings. The coming year, day by day, is in §4.2.

### §4.1 The ways of §3.1, on average

Floors reached against today's order, over 12 to 64 random orders, 720 to 3,840
runs each:

| | New | Packed | Hoarder |
|---|---|---|---|
| Today's order | floor 15.4 | floor 51.0 | floor 96.0 |
| Level only | -1.3 ± 0.4 | -14.2 ± 1.3 | -39.4 ± 3.4 |
| Level and evolution stages | +0.8 ± 0.4 | -2.9 ± 1.1 | -7.0 ± 3.3 |
| Level and factor, every guardian at 680 base stats | not run | -2.9 ± 0.8 | -6.9 ± 2.3 |
| Level and factor, guardians by the list | +0.8 ± 0.3 | -1.6 ± 1.0 | -4.2 ± 3.2 |
| **The same, with the eight below floor 100: recommended** | **+0.7 ± 0.2** | **-1.2 ± 0.5** | **-0.2 ± 1.6** |

- **The average is about one floor from today's** for all three players, which was
  the aim. It is met narrowly for the packed team (-1.2). It needs all three
  parts: the factor, the guardians' list and the eight that wait.
- **Evolution stages come closer than one would think,** but they leave the
  guardians as they are and cannot be tuned: a line has two or three stages and
  nothing in between.

### §4.2 From day to day

| | Packed | Hoarder |
|---|---|---|
| Typical difference between two orders' averages, dice taken out: evolution stages | 1.7 | 4.6 |
| The factor, the eight anywhere | 1.2 | 5.4 |
| **The factor, the eight below floor 100** | **1.2** | **2.1** |

So the average is right, but **an unlucky day is not within one floor.** The three
worst and three best orders were played again on seeds they had not been picked
on, 120 runs each:

| | Packed (picked out of 24 orders) | Hoarder (picked out of 24) |
|---|---|---|
| Worst | **-6.0 ± 1.8** | **-11.6 ± 6.1** |
| Next worst | -5.1 ± 2.2, -3.6 ± 2.5 | -9.7 ± 5.3, -5.0 ± 5.7 |
| Best | +1.3 ± 2.7 | +6.3 ± 5.6 |

- **The limit this design can state today: about 6 floors less on the worst day
  with a packed bag, and about 12 in 96 with a hoarder's.** Another 40 orders
  with the packed bag gave none under -4.9. A year has 365, so a slightly worse
  one will turn up.
- **What made the worst packed one bad:** Regice on floor 50, with Northern Desert
  right after it.
- **The guard that closes it:** the orders are known in advance, so a script can
  play them months ahead. A day more than 5 floors under today's with the packed
  bag is dealt another order, and the shared rule keeps the list of those days
  (PD-6). This closes it for the packed bag. A hoarder's day is so much luck that it
  takes many hundreds of runs to judge, so its limit stays at about 12.

**The coming year, played ahead** (PD-6, 2026-12-26): every day from 2026-12-27 to
2027-12-31, on the shipped rule and strengths, with the packed bag.

- **No day is more than 5 floors under today's order, so the list is empty.** Two of
  the 64 orders above were that bad, which had suggested about a dozen a year.
- **The average day is within a floor of today's,** 0.2 floors less over 24 runs a day.
  Days differ more than the table above says: 2.2 floors, not 1.2.
- **The closest days,** on runs they had not been picked on:

| Day | As dealt | Shuffled again | Runs of each | Guardian of floor 50 |
|---|---|---|---|---|
| 2027-04-02 | -4.8 ± 0.5 | -2.2 ± 0.7 | 1,320 and 720 | Articuno |
| 2027-08-15 | -4.3 ± 0.6 | -2.0 ± 0.8 | 720 | Tornadus |
| 2027-12-16 | -4.2 ± 1.1 | +0.5 ± 1.3 | 240 | Moltres |
| 2027-02-27 | -4.0 ± 0.6 | 0.0 ± 0.7 | 720 | Ogerpon |
| 2027-05-30 | -4.0 ± 0.6 | -2.8 ± 0.6 | 720 | Tapu Bulu |
| 2027-11-18 | -4.0 ± 1.0 | +1.8 ± 1.2 | 240 | Latias |

- **2027-04-02 is the one to know about:** it is under the limit, but by less than the
  dice can tell.
- **How it was found:** `PIT_ORDER_SCAN=1 PIT_ORDER_DAYS=2026-12-27..2027-12-31 pnpm
  sim:pit-order`. Every day gets 24 runs, the bad ones more, and what is left 240 fresh
  ones. That is still a floor either way: 2027-08-15 came out at -5.4 there. So days
  near the limit were played again, and so were the 36 that looked worst in the first
  round and were dropped later. None of those is as bad as the six above.
- **Play it again** before 2028, and after a change to moves, combat, the strength
  table or the guardians' list.

### §4.3 Walls at a guardian

| | Today | Level only | Evolution stages | Factor, 680 for all | **Recommended** |
|---|---|---|---|---|---|
| Packed teams that beat floor 50 | 45% | 8% | 39% | 34% | **43%** |
| Of those that reach it, stopped there | 30% | 60% | 38% | 48% | **35%** |
| Hoarders that beat floor 100 | 48% | 7% | 36% | 36% | **46%** |
| Of those that reach it, stopped there | 9% | 11% | 7% | 15% | **9%** |

**No guardian stops everybody.** Of the 43 met often enough on floor 50 to say, the
hardest stops 55% of the teams that reach it (Terrakion) and the easiest 11%
(Buzzwole), where Lugia stops 30% today. With one base stat total for all of them
it was 7 of 14 that stopped more than half.

### §4.4 With more of the real game

The table above leaves out weather, Monster Houses and the mini bosses of doc 103,
which are on since 2026-12-27. Each row here is against today's order with the same things in
it, over 12 to 16 orders:

| | Today's order | Random, recommended | Random, level only |
|---|---|---|---|
| Packed, with weather and every Monster House walked into | floor 41.4 | **-1.0 ± 1.1** | -12.4 ± 1.0 |
| Packed, with mini bosses (one item each) | floor 54.6 | **-3.0 ± 1.5** | not run |
| Hoarder, with mini bosses | floor 102.3 | **-3.7 ± 2.0** | not run |

- **Weather and Monster Houses change nothing** about the comparison: they make both
  orders harder by the same.
- **With mini bosses the aim is missed:** 3 to 4 floors less. Teams still get 0.6
  and 2.7 floors deeper than in the Pit as it is live now, without them. A
  second item from each mini boss was worth 3 to 5 floors in doc 103's own table,
  so that is the number to turn if the owner wants it back.

### §4.5 What the simulator leaves out

- **The player's sense.** Its teams fight whatever they meet to the end. A real
  player walks away from a Shedinja, so the eight of §3.4 are likely milder for
  real. It has no Belly, no traps, no status moves used by the player and no
  parties of several players.
- **Its teams are twelve strong pairs.** The eight were picked, and the guardians'
  list measured, with the same twelve (on other fights). A team of Ghosts would
  pick other dungeons.
- **Floors below 150.** Few teams in it get there, and players report going
  deeper. Below that the strength of a floor is a reasoned guess.

## §5 The order of the day

### §5.1 Why a day

| | Every run its own | **Every day: recommended** | Every week |
|---|---|---|---|
| Players can talk about it | No, nobody else has your order | **Yes, all day** | Yes, all week |
| How soon it is new again | At once | **The next day** | A week |
| An unlucky order | Is one run's | **Is gone tomorrow** | Lasts a week |
| A guardian somebody waits for on floor 100 | Pure luck, run by run | **About four days a year each** | About once in two years each |

- **The day is the game's own day,** the one the bulletin board and the Daily
  Descent turn over with (02:00 in New York), read from the server's clock. A
  guest gets the same day. Offline, it is the device's day,
  and a prize from a run begun offline is not registered anyway (doc 103 §7).
- **The order comes from the date** and a short list in the game (§4.2). Nothing
  has to be asked for, and it works offline. So a curious player can work out next week's order from the
  public code. That gives no advantage worth hiding: nothing in the Pit is ranked.
- **Two runs on one day** have the same dungeons, but other floors, items and wild
  Pokémon, as each run has a seed of its own.
- **From floor 521 on** a second lap begins, with an order of its own for that day.

### §5.2 The rule

1. Shuffle the 104 dungeons by the date.
2. If one of the eight of §3.4 is on one of the first 100 floors, it trades places
   with a dungeon further down.
3. If Tiny Woods or Mt. Steel is on a guardian's stretch, it trades places too.
4. A day on the list of §4.2 is shuffled again, once.

Today's order is **order rule 0** and this one is **order rule 1**. A new dungeon,
or a change to the eight, is a new rule with a new number and a date it starts
on, never an edit. An old rule stays in the code, for runs begun on it.

### §5.3 Runs, parties and records

| Situation | What happens |
|---|---|
| The day changes during a run | Nothing. The run keeps the day it began on |
| A parked run comes back days later | Its own day's order, on every device. The day and the rule are kept in its parked row from the first save on, with the run's number |
| A run parked before this shipped, or saved then on its way into floor 1 | Has rule 0 written down, or nothing, which means the same: the main quest's dungeons, unscaled and with no mini bosses, to its end |
| A party sets out | The start message carries the day and the rule. Nobody looks at their own clock |
| Somebody joins late or comes back | The answer to "where is the party" carries both too |
| Somebody in the party has an older game | Each player's presence says which rule their game knows. If one does not know this one, or has no mini bosses, a new run is on the main quest's order for the whole party, without mini bosses |
| The party resumes a run in the order of a day, and somebody has an older game | The run keeps its order. That player is not told of it and stays in town, and the one who resumes reads who it is and that a reload lets them join |
| An older game opens a run of this kind from the cloud | It would lose the day and lay other dungeons on the floors. So games learned to read the day a release before it was switched on |
| The strength numbers are tuned later | A run under way keeps the ones it set out with, parked or not, and says which to its party (`pitStrength`, built 2026-12-29; until then a parked run would have come back with the new ones). The guardians' numbers have one version only: a change to them reaches parked runs too. A party needs one version of both, so either change counts as a new version in the presence |
| The switch is turned off | New runs get today's order. Runs under way keep theirs |

**Records and leaderboards.** The Pit has neither today: it keeps no best floor
and ranks nobody. So nothing has to be carried over or reset. The Daily Descent
and the Weekly Trial have their own orders and boards and do not change. If the
Pit ever gets a record, a floor number means nearly the same in every order, and
the record should name the day it was made on.

### §5.4 What the server has to know

| | Today | Needed |
|---|---|---|
| **Which legendary can be a Pit prize** | The shared rules list the 52 guardians that today's order ever puts on a trial | All 102, from any trial floor. **This has to be live before the switch,** or honest prizes would look wrong |
| **On which floor** | Only that it is a multiple of 50 | The same. The day and the rule go into the run's record beside the floor |
| **Registered prizes** (doc 103 §4) | A list by floor in the design | The guardian of that floor on the day the run began, from the shared rule |
| **The bag a run sets out with** | Recorded for the Pit under its own name, not a dungeon's | No change |
| **The order itself** | One fixed table | The rule of §5.2 lives in the shared library (`pmd-contracts`), beside the Daily Descent's, so the game and the server cannot disagree |

A prize won in today's order stays right: its guardian is still on the longer
list. How the server checks a prize is kept in the maintainers' private record,
as doc 100 says, and not here.

## §6 What it does to the rest of the Pit

| | |
|---|---|
| **Trials** | A different guardian on 50 and 100 every day, with its own arena. The level and the prize's level stay the floor's |
| **Prizes** | All 102 single guardians can be won as shinies, in place of 52. The prize is the ordinary Pokémon: nothing of the scaling leaves the run |
| **Registered prizes** | A new one each day on floor 100, 94 of them in turn. The other eight belong to the dungeons of §3.4 and come on floor 200 or deeper. Today's order would register 26. The raid's twelve are among them, which takes away part of what makes the raid special (§9, choice 3) |
| **Mini bosses** (doc 103, on since 2026-12-27) | One of the floor's strongest wild Pokémon, as designed, scaled with them. The shared list of who can be one grew from 126 to every dungeon's strongest. Together they are 3 to 4 floors harder than mini bosses in today's order, and still a little easier than the Pit was before both (§4.4). Only a run in the order of a day has them |
| **Rest floors and restocks** (docs 97, 104) | On the same floors for the same seed |
| **A shiny that asks to join** | At the level that floor gives today. The code reads that level off today's order, and it has to keep doing so: read off the day's dungeon, a shiny on floor 63 could join at level 52 in place of 14 |
| **Shiny odds** | No change. A species is no longer always on the same floors, so hunting one in the Pit means reading the day |
| **Weather** | About as often as today: 1.0 of the first ten stretches can have hail, snow or a sandstorm, in either |

## §7 What the player reads

New lines, in English (es and ja come with the build):

| Where | Today | New |
|---|---|---|
| The Pit's panel | "Every {{floors}} floors the pit takes on the next dungeon's ground and Pokémon." | "Every {{floors}} floors the pit takes on another dungeon's ground and Pokémon. The order changes every day." |
| The Pit's panel | Nothing | "Wild Pokémon are as strong as the floor, whichever dungeon they come from." |
| The Pit's panel (2026-12-29), but not with a run parked that set out before | Nothing | "Wild Pokémon get stronger from floor {{from}} down to floor {{to}}. Below that they stay the same." |
| The Pit's panel | Nothing | "Today's guardians: {{first}} on floor 50, {{second}} on floor 100." |
| The Pit's panel, with a run parked | Nothing | "Your run keeps the order of {{date}}." |
| The wiki's Pit section | Nothing | "Every day the Pit has a new order of dungeons, the same for everybody. A run keeps the order of the day it began on. The floor sets how strong the Pokémon are: a Dragonite near the top is a mild one, and a Magikarp far down is tougher than usual. From floor 130 down to floor 520 the wild Pokémon get stronger. Below that they stay the same." |
| The wiki, on a legendary | On which floor its trial is | "Guards a trial of the Pit on some days." |
| The wiki, on a shiny of the Pit (two places) | "at the level of the dungeon that floor copies" | "at a low level that goes up as you go deeper" |

The log names each dungeon as the run gets there, as today.

## §8 Build steps, server first

S touches one part of the game and its tests, M several.

| # | Step | Where | Size | After |
|---|---|---|---|---|
| PD-1 | The rule of §5.2 as a function of the day and the floor, with fixed examples both sides are tested against; all 102 guardians as possible Pit prizes; the day and the rule in a prize's run record, both optional | `pmd-contracts` | M | none |
| PD-2 | The server takes the new library, accepts the longer list, and keeps the day and the rule | api-time | S | PD-1 |
| PD-3 | The strength of a floor and the guardians' list as data; the wild Pokémon's, guardians' and mini bosses' stats and the EXP read them. A foe carries its factor, so a change of form and a teammate's screen agree. Behind `BALANCE.pitOrder.enabled`, off | `features/dungeon` | M | PD-1 |
| PD-4 | The day and the rule in the parked team's leader row, the start message, the answer to a rejoiner and the presence, each checked on arrival. A shiny's level and the old order stay on `pitSegmentDef` | `features/multiplayer`, `core/services/save` | M | PD-1 |
| PD-5 | The words of §7 in three languages, the wiki, and doc 103's tables | the gate, `features/wiki` | S | PD-3 |
| PD-6 | `pnpm sim:pit-order` on the shipped code in place of its own copy of the rule, `pit-exp.spec.ts` over many days, and the coming year's days played ahead: the ones over the limit go on the rule's list (§4.2) before the rule is live | `src/testing`, `pmd-contracts` | M | PD-3 |
| PD-7 | Turn it on, one release after PD-4 is live and once PD-2 is | `balance.config.ts` | S | all |

- **PD-3 is built.** The strength of a floor is
  `BALANCE.pitOrder.floorStrength` and the guardians' list is
  `pit-guardian-strength.config.ts`; `pit-strength.ts` reads both, and the
  simulator reads the same two. The run's own order says whether its foes are
  scaled, never the switch: a run on rule 0 stays unscaled with it on, and one on
  rule 1 stays scaled with it off. The Pit's own EXP rules (`BALANCE.pitExp`) do not change: the
  floor's worth is one more factor on an award. Shedinja keeps its one HP,
  where the runs of §4 gave it more on a floor that tones it down.
- **PD-4 is built.** `pit-order.ts` reads a run's day and rule wherever they
  arrive, and `DungeonRunService.pitOrder` keeps them; a run on rule 0 says
  neither, so its messages read as before. A new run asks for the
  day only while the switch is on (`HubWorldScene.newPitOrder`). Decided on the
  way:
  - A member's presence carries one number for the rules and the strength tables
    together (`PIT_ORDER_VERSION`). Only the same number lays the same floors, so
    it goes up with either, and with the mini bosses.
  - A resumed run keeps its order whoever is in the party. A member whose number
    differs is neither told of the run nor offered it on joining, and stays in
    town.
  - A run on a rule newer than the game is not entered. A parked one stays
    parked, bag and all, and says to reload.
  - A run saved only on its way into floor 1 has no team in its row yet, so the
    row says the day and the rule itself (`PmdRunState.pitOrder`, run state v27,
    an identity migration), and says rule 0 too. Continued on a later day the run
    has the order it set out in, under the number it was given that day. An older
    row without the field goes by its leader's, which is still written for older
    games. With neither, it is on the main quest's order: there was no other when it
    set out.
  - A new run takes its day again right before its number is asked for
    (`HubWorldScene.launchPit`): the message about the bag may have stood open
    past the change of day.
  - The day and the rule also go into a prize's run record and the run the server
    is asked to open (§5.4), as PD-1 made room for.
  - A run says how strong its floors are beside its order (`PitRunRules.pitStrength`,
    2026-12-29): in its parked row (run state v28, an identity migration), its start
    message and the answer to a rejoiner, but never to the server. Without the word it
    has the first table, which every run before had. `BALANCE.pitOrder` keeps the
    old tables, because a parked run has no last day.
- **PD-5 is built.** The panel's lines are `pitOrderInfo` and `pitOrderRules`, the
  wiki's `pitOrderBullets` and `pitShinyLevelWords`, and doc 103's tables say what
  each order makes of them. All of it reads the switch: off, the game and the wiki
  say what they said. Decided on the way:
  - The panel tells the order of the run Enter starts or resumes. A run parked on
    rule 0 keeps the old line and none of the new ones, and so does a party in
    which somebody's game cannot lay the day's order.
  - A parked run on rule 1 shows today's guardians and, right after, the day whose
    order it keeps. The date has its year only when that is not this one.
  - In the wiki's Pokédex rows, which have room for a few words, a guardian's
    trial is "Pit of 104 Trials, some days" in place of its floor.
- **PD-6 is built.** The simulator lays its days with the shared rule and takes the
  strengths from `pit-strength.ts`, and `pit-order.spec.ts` beside it holds both to
  what a run of the game has. The coming year has no day for the list (§4.2). A
  team levels as in the main quest's order on 32 days over 2027
  (`pit-exp.spec.ts`): at most 8 levels under its foes from floor 30 on, 4 over
  them, and within 2 of where the main quest's order puts it. Without the floor's
  share of the EXP it does not hold. Once the order of the day has been
  released, a day added to the list raises `PIT_ORDER_VERSION` too: two games with
  different lists would lay different floors that day.
- **PD-7 is done** (2026-12-27), with the mini bosses of doc 103 in the same release.
  Decided on the way:
  - **Only a run in the order of a day has mini bosses.** The release before knows
    the order, has no mini bosses, and says version 1. With both switches turned and
    nothing else, a mixed party would have met an arena on one screen and an
    ordinary floor on the other, on floor 10 and wherever a rest floor moved. So the
    version is 2, and the main quest's order means no mini bosses, for a party with
    an older game and for a run parked before.
  - Whoever resumes a run reads who cannot come along (§5.3).
  - Measured with the shipped values on the first 20 days of 2027, packed bag: -2.7 ±
    0.9 floors against the main quest's order, and -2.6 ± 1.6 with mini bosses in
    both. With both on, a team reaches floor 51.7 on average, where it reached 52.0
    with neither.
  - Specs: `dungeon-run.pit-shipped.spec.ts` (every dungeon once in 520 floors on 369
    days, and which floors have a mini boss, a trial or a rest) and
    `pit-order-start.spec.ts` (parked runs and mixed parties).
- **On the main quest's order nothing differs,** and a test holds every floor of
  it to what it was.
- **No floor plan changes,** so the floor generator keeps its version, and shared
  seeds of other dungeons still work.
- **Watch after the switch:** how deep runs end, by day. The simulator says where
  to look (§4), and players will find what it leaves out.

## §9 Choices for the owner

All five are built as recommended.

1. **How is a floor kept as hard as its number?** Recommended: **level and a
   strength factor** (§3.1). Instead: swap in other evolution stages, which looks
   more natural and is 3 to 7 floors harder than today, with more difference from
   day to day.
2. **How often does the order change?** Recommended: **every day,** the same for
   everybody (§5.1). Instead: every week.
3. **Does the guardian move with its dungeon, and register on floor 100 whoever it
   is?** Recommended: **yes.** All 102 can be won and registered over time, a new
   one each day. Instead: Lugia stays on 50 and Rayquaza on 100 in every order,
   which keeps the raid's prizes rarer.
4. **May eight dungeons wait below floor 100?** Recommended: **yes** (§3.4).
   Instead: anywhere from floor 1, and a hoarder's days then differ more than twice
   as much.
5. **Does the panel name today's guardians?** Recommended: **yes, those two and no
   dungeons.** The first player down tells the others anyway. Instead: nothing, and
   the day is a surprise.

## Open items

- none (built, and on since 2026-12-27) The order of the day and the strength of a floor, PD-1 to PD-7.
