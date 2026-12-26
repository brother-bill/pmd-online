# 106. The Pit: a different order of dungeons each run

_Provenance: **a design for the owner to approve; nothing is built**
(2026-12-26). The owner asked for the plan on 2026-12-25: the Pit's dungeons in
a different order each run. The rule in §2 and the answers in §4 to §6 are
proposals, and §8 has the five questions. The code was read at pmd-online
`15ecfd1a7`, and the numbers in §3 were measured on it._

## §1 In one screen

Today every run of the Pit of 104 Trials goes through the same dungeons: Tiny
Woods on floors 1 to 5, Frosty Forest on 6 to 10, and so on in the main quest's
order.

- **Each run gets its own order.** Every dungeon trades places with one whose
  wild Pokémon are about as strong. Floors 1 to 5 can be any of 12 dungeons.
- **Floors stay about as hard as their number says.** Levels, EXP, items and
  the size of a floor already come from the floor number alone, and do not
  change. In the Pit sim a strong team gets 2 floors less deep with a packed bag,
  and 4 with a hoarder's, out of about 51 and 96 (§3).
- **Shuffling all 104 with no such rule would not work.** The same teams lose
  14 and 38 floors.
- **With the mini bosses of doc 103 on as well, each has to give two items,** not
  one. Then a team gets as deep as in today's Pit (§3, Q4).
- **The trials stay where they are.** Lugia is still on floor 50 and Rayquaza on
  floor 100, so the prizes, and which of them can be registered, do not change.
- **A party sees one order,** and a parked run comes back to its own. Both follow
  from the run's seed.
- **A run already parked when this ships** keeps today's order to its end.

Two runs, first ten stretches of five floors:

| Floors | Today | One run | Another run |
|---|---|---|---|
| 1 to 5 | Tiny Woods | Frosty Forest | Buried Relic |
| 6 to 10 | Frosty Forest | Purity Forest | Mt. Thunder |
| 11 to 15 | Mt. Thunder | Lightning Field | Aegis Cave: Rock |
| 16 to 20 | Mt. Blaze | Buried Relic | Mt. Horn |
| 21 to 25 | Western Cave | Deep Dark Crater | Aegis Cave: Ice |
| 26 to 30 | Buried Relic | Northern Range | Stormy Sea |
| 31 to 35 | Lightning Field | Tiny Woods | Northwind Field |
| 36 to 40 | Deep Dark Crater | Western Cave | Aegis Cave: Steel |
| 41 to 45 | Northwind Field | Aegis Cave: Ice | Western Cave |
| **46 to 50, the trial** | **Surrounded Sea** | **Surrounded Sea** | **Surrounded Sea** |

## §2 The rule

A **stretch** is five floors in one dungeon. A **lap** is all 104 dungeons, 520
floors.

1. **The trials' stretches are set aside:** 46 to 50, 96 to 100 and every one
   that ends on a multiple of 50. They wear the dungeon they wear today.
2. **The other dungeons of the lap are ranked,** weakest wild Pokémon first: the
   average of their base stats, weighted by how often each one appears.
3. **The ranking is cut into groups of ten.** The run's seed picks where the
   first cut falls, so the groups differ from run to run.
4. **Each group is shuffled by the seed.** A dungeon takes the stretch of another
   dungeon of its group.

What that gives, over 2,000 seeds:

- No dungeon comes twice in a lap, and none is left out.
- 24 different dungeons can turn up in the first 50 floors, and 50 in the first
  100. Today it is 10 and 20.
- Every stretch but a trial's has 11 to 19 possible dungeons in the first 100
  floors. The likeliest one comes up in about 20% of runs.
- Of the first ten stretches, fewer than two are the same as in the run before,
  and one of those is the trial's.
- The second lap and later ones are dealt the same way, each with its own draw.

**Why strength and not the main quest's order.** The two are not the same. Wild
Pokémon get stronger over the first 30 dungeons or so, and after that it goes up
and down: Murky Forest is the 73rd dungeon and has the weakest wild Pokémon of
all. Even next-door dungeons can be far apart: Magma Cavern, the 19th, is much
stronger than Stormy Sea, the 18th.

**The ranking is a list in the repository, not worked out as the game runs.** A
later change to who lives where would otherwise move the order of runs already
parked. A test measures the list again and fails when a dungeon has drifted far
from its place. The list, the ten and the cut are together **order 1**; today's
is **order 0**. A new list or a new number is a new order, never an edit.

## §3 How hard

**What cannot change,** because it reads the floor number and never the dungeon:
the wild Pokémon's level, a boss's level, the EXP rules, the size of a floor, how
many items lie on it and how good they are, and the shops.

**What moves with the dungeon:** which wild Pokémon, the ground, the music, the
weather, water, lava or chasms, and which items suit the place.

`pnpm sim:pit` played the same 12 strong teams of two on the same seeds, 120 runs
for each number, with today's rest floors (2026-12-26). Floors reached, against
today's order:

| Order | Packed bag | Beats floor 50 | Hoarder's bag | Beats floor 100 | Dungeons that can turn up by floor 50 |
|---|---|---|---|---|---|
| Today's | floor 51.1 on average | 46% | floor 96.3 on average | 48% | 10 |
| **Trades with one about as strong (§2): proposed** | **-2.0 ± 1.9** | **38%** | **-3.8 ± 4.4** | **39%** | **24** |
| One of the next 5 in the main quest's order | -1.6 ± 1.7 | 40% | -1.4 ± 3.8 | 43% | 14 |
| One of the next 10 | -2.9 ± 1.8 | 38% | -6.8 ± 4.5 | 37% | 19 |
| The same ten dungeons before each trial, shuffled | -1.7 ± 1.9 | 43% | -4.6 ± 4.0 | 41% | 10 |
| Any of the 104 | -13.6 ± 2.1 | 3% | -38.4 ± 5.1 | 5% | 95 |

The trials stay in place in every row.

- **Any shuffle costs a little.** Today's order is a kind one: most others are
  slightly harder, whichever rule deals them. The first four shuffles are too
  close to each other for the sim to tell which is hardest.
- **The rule of §2 was picked because it keeps each stretch closest to today's
  and still brings the most dungeons.** Over the first 100 floors the wild
  Pokémon of a stretch differ from today's by 12 points of base stats on average
  and 56 at most, where a typical one has about 330.
- **Starting every wild Pokémon a level lower does not win the floors back.** It
  was tried on a rule close to this one (-1.4 and -6.5): weaker foes give less
  EXP too.
- **A new team loses nothing.** Teams of two quiz starters reach floor 17.2 on
  average in place of 15.6 (76 runs).
- **With the bag limits of doc 104** and a restock every 100 floors, the change is
  -3.9 ± 14.1 floors (60 runs). That is too few runs to say anything.
- **EXP keeps up.** A team that beats four wild Pokémon a floor is level 35 or 36
  on floor 49, as today, and 74 or 75 on floor 99 (74 today). `pit-exp.spec.ts`
  allows a team to be 8 levels behind the floor or 4 ahead. Today's order touches
  both limits, and a shuffled one can pass each by one level, so the build moves
  them to 9 and 5.
- **What the sim leaves out:** weather, traps, ground, Belly, status moves and
  parties of several players. Of those the order moves the weather most. In the
  first 50 floors 1.7 of the ten stretches can have hail, snow or a sandstorm,
  against 1.0 today. In the next 50 it is 1.5 against 2.0.

**Together with the mini bosses** (doc 103, built and still off), on the same
teams and seeds, 120 runs for each number, against the Pit as it is live today:

| | Packed bag | Hoarder's bag |
|---|---|---|
| Today's order, mini bosses with 1 item (doc 103) | +3.4 ± 2.3 | +5.9 ± 5.0 |
| Order of §2, mini bosses with 1 item | -3.0 ± 2.2 | -5.8 ± 4.7 |
| **Order of §2, mini bosses with 2 items: proposed** | **-0.2 ± 2.6** | **-1.9 ± 5.7** |

The likely reason: the dungeons today's order has on floors 10, 20, 30 and so on
give rather weak mini bosses. In a shuffled order they have about 6% more base
stats on average up to floor 90. They hardly ever end a run (8 of about 1,350
met), but more runs end at the trial that comes next. A second item makes up for
it.

## §4 What happens to everything else

| | With a different order each run |
|---|---|
| **Trials** (50, 100, ...) | The same guardian, arena, prize and level as today |
| **Registered prizes** (doc 103 §4) | No change. The table of which legendary is on which floor stays true |
| **Mini bosses** (doc 103) | On the same floors, in the look of the dungeon the run has there. Who one is comes from the run's own floors: about 30 possible Pokémon on floor 10 in place of 3, and about 200 over a whole lap in place of about 110. The shared list of who a mini boss can be has to learn that first (PO-3). Each gives two items (§3, Q4) |
| **Rest floors and restocks** (docs 97, 104) | On the same floors for the same seed. They are drawn from a stream of their own, and the foes that wait below one still do |
| **A shiny that asks to join** | Joins at the level that floor gives today. The code reads the dungeon in today's order, and it has to keep doing so: a strong late dungeon can now come early, and a shiny met on floor 63 could join at level 52 in place of 14 |
| **Shiny odds** | No change. What goes away is knowing on which floors a certain Pokémon lives |
| **The Daily Descent and the Weekly Trial** | No change. They have had an order of their own from the start, drawn from the day or the week |
| **Records** | The Pit keeps no best floor today, so nothing has to be carried over. If it ever does, a floor number means nearly the same in every order (§3), and the record should say which order it was made in |
| **Sharing a seed** | Still not for the Pit. The Daily Descent is the run everybody can play the same |

## §5 Parties and parked runs

The order is worked out from two numbers: the run's seed, which every screen in a
party already has, and which order rule the run started with. Only the second is
new.

| Situation | What happens |
|---|---|
| A party sets out | The start message carries the order rule. Every screen works out the same dungeons, with no list sent |
| Somebody joins late or comes back | The answer to "where is the party" carries it too |
| A teammate's game has not updated yet | Each player's presence says whether their game knows order 1. If one does not, the party gets today's order. The party votes already work this way |
| An outdated game joins a run under way, or opens a parked one | It would lay today's dungeon on that floor, with other ground and water. So the game learns to read the order a release before it is turned on (§7) |
| A parked run comes back | With its own order, on every device. The rule is kept on the leader's row of the parked team, beside the moves bought and the last restock, so the save's format does not change |
| A run parked before this ships | Has no rule written down, which means order 0. It keeps today's dungeons to its end |
| The switch is turned off again | New runs get today's order. Runs under way keep theirs, because the run says which it is, never the switch |

## §6 What the player reads

**The dungeons ahead are not listed anywhere.** The log names each one as the run
gets there, as it does today: "The pit shifts... it feels like Mt. Horn here."

New lines, in English (es and ja come with the build):

| Where | Today | New |
|---|---|---|
| The Pit's panel | "Every {{floors}} floors the pit takes on the next dungeon's ground and Pokémon." | "Every {{floors}} floors the pit takes on another dungeon's ground and Pokémon. The order changes with every run." |
| The wiki's Pit section | Nothing about the order | "Every 5 floors the Pit takes on another dungeon, in a new order each run. Floors with the same number are about as hard in every run. The five floors up to a trial are always the same dungeon, so each trial’s legendary is always on the same floor." |
| The wiki, on a run you come back to | Nothing about the order | "A run you save and come back to keeps its order, and so does everybody in a party." |
| The wiki, on a shiny of the Pit (two places) | "at the level of the dungeon that floor copies" | "at a low level that goes up as you go deeper" |

- The wiki's page for a legendary says on which floor its trial is. That stays
  true.
- The tables of doc 103 §2.2 (who a mini boss can be) become examples from today's
  order, and say so.

## §7 Build steps

S touches one part of the game and its tests, M several.

| # | Step | Size | After |
|---|---|---|---|
| PO-1 | The ranking list, the rule of §2 as a pure function of the seed and the floor, and `BALANCE.pitOrder.enabled`, off. The run asks it which dungeon a floor wears. `pitSegmentDef` stays as today's order, for the trials, for a shiny's level and for the shared tables that read it. Tests: each dungeon once a lap, the trials as today, order 0 the same as today on every floor | M | none |
| PO-2 | The order rule on the parked team's leader row, in the run's start message, the answer to a rejoiner and each player's presence, with its check on arrival. Tests: a run parked before, a rejoin, a party with an older game in it | M | PO-1 |
| PO-3 | The shared list of mini bosses takes any dungeon of the lap, not only the one today's order has on that floor. Only needed once mini bosses and the order are both on | S | none |
| PO-4 | `pnpm sim:pit` takes the order as an option (§3 was measured with a throwaway copy of the rule), `pit-exp.spec.ts` gets its two new limits, the tables of §3 are run again on the real code, and `BALANCE.pitMiniBoss.items` goes to 2 if Q4 is a yes | S | PO-1 |
| PO-5 | The words of §6 in three languages, and doc 103's note | S | PO-1 |
| PO-6 | Turn it on, one release after PO-2 is live | S | PO-2, PO-4, PO-5, and PO-3 if mini bosses are on |

No floor of any other dungeon changes, so the floor generator keeps its version,
and seeds shared for other dungeons still work.

## §8 Questions for the owner

| # | Question | Recommended | Instead |
|---|---|---|---|
| Q1 | Which dungeons may trade places? | **Those about as strong as each other** (§2): 24 dungeons can turn up in the first 50 floors, for 2 to 4 floors less | Only the next five in the main quest's order: about the same cost, and 14 dungeons in the first 50 floors |
| Q2 | Do the trials move too? | **No.** Everybody knows what waits on floor 50 and floor 100, and the registered prizes stay as approved | Yes. Any of the 104 bosses could be on any trial, and doc 103 §4 and the register's rules have to be planned again |
| Q3 | May a new player meet a late dungeon early? The Pit opens after Tiny Woods, and Murky Forest or Stormy Sea could be floor 1 | **Yes.** The Pit shows its name, ground and wild Pokémon, never its boss or its story | No: the first 50 floors keep to today's ten dungeons, in another order |
| Q4 | Two items from a mini boss, once mini bosses and the order are both on? | **Yes.** The Pit is then as hard as today's | One, as approved in doc 103: 3 to 6 floors less than today's Pit |
| Q5 | Does the panel say which dungeons are ahead? | **No.** It says the order changes, and the run is a surprise | Name the next one on the stairs, so a player can prepare |

## Open items

- none (waits for the owner's answers in §8; the steps of §7 become tickets then) The order itself, PO-1 to PO-6.
