# 103. The Pit: a mini boss every 10 floors, and which prizes are registered

_Provenance: **approved by the owner on 2026-12-24.** The mini bosses are on
since 2026-12-27 (`BALANCE.pitMiniBoss.enabled`), for runs in the order of the
day (§6). The prizes of §4 can be
registered since 2026-12-25 (doc 28 §3.1.16). The owner then changed where
one stands: an arena of its own, not an ordinary floor (§2.1, §8 Q6). The
direction is the owner's: yes to mini bosses every 10 floors, and the Pit "can
register a shiny legendary every 100F". §8 has the answers. One of them changed
this design: there is no weekly limit. It started from a player who went 400
floors deep and found that the shinies were not registered. The code was read at pmd-online
`3a7baa114`, and the numbers in §3 and §4 were measured on it. The tables that
name a Pokémon by floor are the main quest's order, the only one there was.
Each also says what the order of the day (doc 106) makes of it, which is the
order of every new run since 2026-12-27._

## §1 In one screen

| Floor | What stands there | What it gives |
|---|---|---|
| 10, 20, 30, 40, 60, ... | **A mini boss** before the stairs of a small arena, in the look of the floors just crossed. New | 500 Poké and an item every time, and sometimes it asks to join |
| 50, 150, 250, ... | A trial, as today | A shiny legendary, **not registered**, as today |
| 100, 200, 300, 400, 500, ... without end | A trial, as today | A shiny legendary, **registered**. New |

- **How hard:** a mini boss is half as tough as a trial's boss. With one item
  each, a well-packed team gets about as deep as it does today (§3).
- **Rest floors** (doc 97) stay 20 to 25 floors apart and never land on a boss
  floor (§5).
- **No last floor:** the Pit goes on past floor 300, and every 100th floor below
  it holds a guaranteed shiny too (§4).
- **No limit of its own:** a registered prize counts toward the 8 Pokémon a
  player can register in a day, like any other (§4).
- **The player is told before setting out** which prizes are registered, and
  again when one is won (§7).

## §2 The mini boss

### §2.1 Where

- Every floor that is a multiple of 10, except the trials at 50, 100 and so on.
  That is 8 in every 100 floors.
- It is **a small arena of its own**, like a trial's: one room 13 tiles wide and 7
  high, the party in on the south, the mini boss on the north, and the stairs
  right behind it. There are no other wild Pokémon, items, traps or shops.
- **It is built from the ground just crossed.** The Pit changes dungeon every
  5 floors, so floor 10 wears what floors 6 to 9 wore: that dungeon's tiles, its
  water, lava or chasm on both sides of the fight, its music and its weather. A
  trial has a painting instead.
- **The run's seed shapes it.** The corners, the rocks and the pools differ from
  floor to floor and run to run. Everyone in a party gets the same arena, and so
  does a reload.
- **The stairs stay shut until it falls.** They are drawn as a locked staircase,
  and as the open one from the moment it falls.
- **The Pit's clock runs** (500 turns, then the wind), so a team can rest after
  the fight but not without end.
- **The party comes in two tiles from the mini boss.** Every player starts on the
  entrance's row or behind it. Partners stand next to their leader, as on any
  floor.
- **The leader, the mini boss, its name and the stairs all fit between the HUD's
  two bars.** The camera measures the HP bar and the bottom bar and pulls back
  only as far as it must. A computer keeps the dungeon's usual zoom. An upright
  phone rests a little further back, and further while the shout (§2.4) is up.
  There the fight also stands left of the middle, clear of the floor number,
  which sits under the HP bar. While the shout is up, its bubble and the name
  lie over most of the stairs. A leader holding the Specs, who sets the
  zoom, keeps theirs.

Pictures, in `docs/design/previews/103-pit-mini-bosses/`: floor 10 in Frosty
Forest, floor 20 in Mt. Blaze and floor 90 in Stormy Sea on a computer, and
floor 60 in Purity Forest on an upright phone, all four with the shout up
(2026-12-25).

### §2.2 Who

- **One of the three strongest wild Pokémon of the floor right above** (by base
  stats), never a legendary. The run's seed picks which, so two runs differ and a whole
  party sees the same one.
- Some of them, at today's spawn tables:

| Floor | Level | One of |
|---|---|---|
| 10 | 13 | Litleo, Deerling, Dwebble |
| 20 | 21 | Gligar, Archen, Yanma |
| 30 | 29 | Misdreavus, Espurr, Elgyem |
| 40 | 37 | Kabuto, Lileep, Growlithe |
| 60 | 53 | Porygon, Larvesta, Drifloon |
| 120 | 100 | Tyranitar, Rhydon, Ninjask |
| 130 | 100 | Salamence, Metagross, Crobat |

- 126 different Pokémon can be one, over the Pit's whole cycle.
- **In the order of the day** (doc 106) the level stays the floor's and the
  Pokémon change with the date. December 26, 2026, for example:

| Floor | Level | Its dungeon that day | One of |
|---|---|---|---|
| 10 | 13 | Future Temporal Tower | Archaludon, Goodra, Kommo-o |
| 20 | 21 | Deep Sealed Ruin | Chandelure, Espeon, Hatterene |
| 30 | 29 | Magma Cavern | Braixen, Magmar, Torracat |
| 40 | 37 | Miracle Sea | Gyarados, Kingdra, Lapras |
| 60 | 53 | Aegis Cave: Ice | Amaura, Lileep, Vanillish |
| 120 | 100 | Thunderwave Cave | Gigalith, Incineroar, Mamoswine |
| 130 | 100 | Water Maze | Blastoise, Inteleon, Samurott |

- Any of the 104 dungeons can then be on a mini boss's floor, so 223 different
  Pokémon can be one. Its stats are scaled to the floor with the other wild
  Pokémon's (doc 106 §3.1): a Goodra on floor 10 is a mild one.
- **Not the dungeon's own legendary**, which would put ten legendaries in every
  100 floors when the owner wants fewer.

### §2.3 What it gives

- **500 Poké, every time,** to each player on the floor. It goes with the Poké
  the run carries, so it can be spent in the Pit (Electivire's move costs 500),
  and a collapse loses it like any Poké found there.
- **An item, every time,** to each player on the floor: the pool story bosses
  pay from (`bossDropItem`), at the Pit's depth, with no Reviver Seed. It goes
  into the bag. With a full bag it waits in town, as other rewards do.
- **Sometimes it asks to join,** on the roll a story boss has on a revisit
  (20%, up to 40% with rank and a Friend Bow). The player can say no.
- **Paid once.** The Poké, the item and the mark that this floor is won are one
  save, so a reload finds the mini boss gone and pays nothing more. The save
  keeps that mark after the run is over too.
- **Its coat** is shiny as often as any wild Pokémon's (1 in 1,024). A shiny one
  always asks.
- **One that joins goes to storage** at the level it fought at, as a trial's
  prize does. It is not added to the run's team.
- **Registered?** The owner's answer on bosses in general (2026-12-24) is that
  any boss can register, two ordinary ones a day. This design counts a mini boss
  as an ordinary boss, so it uses up those two. The limit itself belongs to the
  boss rule, and this document adds no other. If that rule ends up counting
  differently, only PB-5 (§9) changes. One that joins asks the Guild Register
  for its receipt as any boss does (doc 28 §3.1.16).

### §2.4 What it shouts

The owner, 2026-12-25: every boss of the Pit says one line, shaking.

- **"YOU SHALL NOT PASS!"** Every mini boss says it as the party arrives, and so
  does every trial's guardian, as soon as it comes into view.
- It is in the game's own speech bubble, over the boss. The bubble shakes for two
  and a half seconds, easing off, and goes by itself two seconds later. With
  reduced motion it never shakes. The line is in the log too.
- **It holds up nobody.** No key closes it, and the first turn does not wait.
  In a party every player's own screen shows it.
- **Once.** A run resumed on that floor does not hear it again, nor does somebody
  who joins a party already there.
- **A trial's guardian keeps the lines it had.** They are the same for all of
  them, in the box that waits for a key, from "Who are you. Why are you here!"
  to "PREPARE TO PERISH". The shout is over its head as that box opens.
- It goes with `BALANCE.pitMiniBoss.enabled`, for the trials too, whatever order
  the run is on.

## §3 How strong, by floor

| | Wild Pokémon | **Mini boss** | Trial, as today |
|---|---|---|---|
| Level | The floor's | **The floor's + 3** | The floor's + 5 |
| HP, one player alone | ×1 | **×1.5** | ×3 |
| HP, each partner or teammate more | none | **+0.5** | +1.5 |
| Moves | Level-up moves | **Level-up moves** | A boss's moves |
| Statuses | In full | **As a boss: shorter, no Perish Song** | As a boss |

Levels stop at 100, which wild Pokémon reach on floor 122, mini bosses on floor
120 and trials on floor 150.

**What it does to a run.** The Pit sim played the same 12 strong teams of two on
the same seeds with and without mini bosses, rest floors included, 120 runs for
each number (2026-12-25). Every row is ×1.5 HP plus 0.5 for the partner. Floors
reached, against no mini bosses:

| Where it stands, and items each | Packed bag | Hoarder's bag | Beats floor 100, hoarder's bag |
|---|---|---|---|
| No mini bosses (today) | floor 51.5 on average | floor 96.7 on average | 44% |
| Ordinary floor, no item | -5.6 ± 1.9 | -11.5 ± 4.1 | 27% |
| Ordinary floor, 1 item (the first design) | -3.0 ± 2.3 | -8.7 ± 4.0 | 35% |
| Arena, no item | -1.4 ± 2.1 | -0.8 ± 4.7 | 45% |
| **Arena, 1 item: proposed** | **+2.8 ± 2.7** | **+2.6 ± 5.1** | **47%** |
| Arena, 1 item, the team never rests after the fight | +0.6 ± 2.3 | -3.9 ± 4.4 | 38% |
| Arena, 2 items | +5.7 ± 3.0 | +7.2 ± 5.3 | 52% |
| Arena, 2 items, never rests | +2.6 ± 2.7 | +1.8 ± 4.7 | 46% |
| Arena, 3 items | +10.6 ± 3.8 | +10.6 ± 5.1 | 55% |

The same with the first bag limits of doc 104 (some stacks are bigger since
2026-12-27, doc 104 §1), 60 runs for each number:

| | Bag at its limits | At its limits, with a restock every 100 floors |
|---|---|---|
| No mini bosses | floor 85.5 on average | floor 96.1 on average |
| Ordinary floor, 1 item | -9.5 ± 5.4 | -18.3 ± 13.0 |
| Arena, no item | -3.5 ± 6.1 | -5.7 ± 13.9 |
| **Arena, 1 item** | **+2.3 ± 7.8** | **+3.5 ± 12.8** |
| Arena, 2 items | +6.0 ± 8.1 | +8.4 ± 13.7 |

- **An arena is easier than an ordinary floor,** although nothing lies on it. The
  team skips that floor's wild Pokémon, which cost it more than the items it
  would have found, and it can rest before the stairs.
- **So one item and no more is the proposal.** A packed team lands between +0.6
  floors (it never rests) and +2.8 (it always rests as long as it can). No item
  at all is -1.4. A second item makes the Pit clearly easier.
- **500 Poké is plenty early and little later.** An ordinary floor holds about 40
  Poké at floor 10, 260 at floor 50 and 460 at floor 90. Over the first 100
  floors the eight mini bosses pay 4,000 and their arenas take away about 2,000,
  on top of the 25,000 or so lying on the Pit's floors.
- The first design was measured at -0.2 ± 2.1 for a packed team on 48 runs. The
  120 runs above say it was a little harder than that.
- A mini boss ended about 0.3 to 3.3 of every 100 fights with one.
- **What the sim leaves out:** Belly, Poké, status moves and parties of several
  players. Few teams in it passed floor 150, and players report going deeper.

**In the order of the day** the same mini bosses, one item each, were measured
against the main quest's order with them (doc 106 §4.4, 2026-12-26):

| | Main quest's order | Order of the day |
|---|---|---|
| Packed bag | floor 54.6 on average | -3.0 ± 1.5 |
| Hoarder's bag | floor 102.3 on average | -3.7 ± 2.0 |

That is still 0.6 and 2.7 floors deeper than the main quest's order without mini
bosses.

The owner picks the drop. It is two numbers, `BALANCE.pitMiniBoss.items` (1) and
`BALANCE.pitMiniBoss.poke` (500).

## §4 Registered prizes, and the raid

**The rule:** the shiny legendary on every 100th floor is registered. The one on
every other trial (50, 150, 250, ...) is won as today and stays unregistered.
For a trial this rule decides, not the one for bosses in general.

**It never ends.** The owner, 2026-12-24: "just make sure, you can go past floor
300, and every hundred floors would have the shiny guarantee". So the rule is
the floor number divided by 100, never a list and never a deepest floor. Today's
trials already work that way: `isPitBossFloor` has no upper end, and beating one
always gives a shiny. A test holds floors 400, 1000 and 2500 to it.

**In the main quest's order, which legendary is on which floor never changes,**
because every trial holds the guardian of the dungeon the Pit is wearing there:

| Not registered | | Registered | |
|---|---|---|---|
| 50 | Lugia | **100** | **Rayquaza** |
| 150 | Giratina | **200** | **Virizion** |
| 250 | Xerneas | **300** | **Cosmog** |
| 350 | Guzzlord | **400** | **Melmetal** |
| 450 | Spectrier | **500** | **Munkidori** |
| 550 | Mew | **600** | **Latias** |
| 650 | Dialga | **700** | **Arceus** |

Over the Pit's whole cycle of 2,600 floors, 26 different Pokémon can be
registered this way.

**In the order of the day** (doc 106) the floors that register stay the same, and
who stands on them changes with the date. December 26, 2026, for example:

| Not registered | | Registered | |
|---|---|---|---|
| 50 | Ting-Lu | **100** | **Cresselia** |
| 150 | Kartana | **200** | **Marshadow** |
| 250 | Nihilego | **300** | **Tapu Koko** |
| 350 | Guzzlord | **400** | **Latios** |
| 450 | Zarude | **500** | **Munkidori** |
| 550 | Okidogi | **600** | **Groudon** |
| 650 | Zygarde | **700** | **Diancie** |

All 102 guardians that stand alone can then be registered: 94 of them on floor
100, and the eight that wait below it on floor 200 or deeper (doc 106 §3.4).

**No limit of its own** (the owner, 2026-12-24). A registered prize is one of the
8 Pokémon a player can register in a day, and nothing else counts it. The same
floor can register again on the next run. Every run starts on floor 1, so floor
100's guardian is the most common of them: Rayquaza in the main quest's order,
and in the order of the day whoever guards it that day.

**Next to the raid:**

| | Weekly raid | The Pit's 100th floors |
|---|---|---|
| Floors for one prize | 20 and a raid boss | 100, with 8 mini bosses and 2 trials |
| Your team | Your own, at its own level | Level 5 copies |
| Which legendary | A new one each week, 12 in turn | Always the same on that floor. In the order of the day, another one every day |
| Registered | Always, once a week | On every 100th floor, as one of the day's 8 |
| Vault Poké | Can pay some | None |

Of the raid's 12 legendaries, the Pit would register only Rayquaza and Arceus.
The other ten never come out of the Pit registered. In the order of the day all
twelve can.

**The later raid for parties only** is not designed here. Its prize should be
something the Pit never registers. The trials at 50, 150 and so on show six of
the raid's legendaries without a seal, which gives a party a reason to go. In the
order of the day the Pit can register every guardian that stands alone, so that
prize would have to be something else.

## §5 Rest floors

- **A rest floor never lands on a multiple of 10.** Doc 97 already keeps it off
  the trials. The gap stays 20 to 25 floors, with at least five floors to pick
  from, and there are still four in the first 100.
- **The foes that wait after a rest floor skip a mini boss floor.** A rest floor
  on 29 sends its foes to 31, as one on 49 already does with the trial on 50. A
  rest floor comes right before a mini boss about one time in ten.
- **A run parked before the mini bosses were on** has none to its end, so its rest
  floors stay where they were.

## §6 Playing together

| Situation | What happens |
|---|---|
| Everyone on the floor | The same arena and mini boss, from the run's seed and the floor |
| Its HP | Counts everyone in the run once, as a trial does, so every screen agrees |
| Who lands the last hit | Does not matter. Each player on the floor gets their own 500 Poké and item |
| Whether it asks to join | One roll for the party. Each player answers for themselves |
| Someone who already has one from a boss | Is not asked in a party, as with story bosses |
| Someone joins after it fell | The stairs are open, and they get nothing from it |
| A reload during the fight | The floor starts over, mini boss included, as any Pit floor does |
| A reload after it fell | The run is saved the moment it falls: it stays gone, the stairs stay open, and nothing is given twice |
| A reload on a trial's floor (50, 100, ...) | Back to the trial, its boss at full HP, alone or with the party. Once it has paid, the run resumes on an ordinary floor of that number, whose stairs lead on |
| The registered prize | Each player's own, one of their own 8 that day |
| A run parked before they were on, or on its way into floor 1 then | Goes on without them, alone or in a party |
| Somebody in the party has a game from before they were on | A new run has none for anybody, and the main quest's order (doc 106 §5.3). A run already under way with them goes on without that player, and says so |

**Which runs have them:** those in the order of the day (doc 106), which is every
new run but one with an older game in its party. So the order that a run writes
down and tells its party says this too, and nothing else has to
(`DungeonRunService.miniBosses`). With `BALANCE.pitOrder.enabled` off, new runs
have none.

**The Daily Descent and the Weekly Trial do not change.** They borrow the Pit's
shape, never its boss rule.

## §7 Fair play, and what the player reads

**What a player can count on:**

- To have a prize registered, be signed in, and online when the run starts.
- A guest, or a run started offline, wins the same Pokémon unregistered.
- A run parked for days still counts. The 12 hours a wild recruit has (doc 28
  §3.1.6) is too short for the Pit, so it needs a limit of its own.
- With a full roster the prize waits at the Guild Register, still registered.
- Prizes won before this ships stay unregistered, as every older Pokémon does
  (doc 28 §3.1.12).

How the server checks a prize is kept in the maintainers' private record, as
doc 100 says, and not here.

**New lines, in English** (no line that exists is reworded; es and ja come with
the build):

| Where | Line |
|---|---|
| The Pit's panel | "Every 10 floors a mini boss guards the stairs, on a floor of its own. Each player gets 500 Poké and an item for beating it." |
| The Pit's panel | "The shiny legendary on every 100th floor is registered. The others are not registered." |
| Arriving on the floor | "{{name}} is guarding the stairs!" |
| Every Pit boss, shouted (§2.4) | "YOU SHALL NOT PASS!" |
| Walking onto shut stairs | "The stairs are shut until {{name}} is beaten." |
| Prize, registered | "{{name}} is registered." |
| Prize, not registered | "{{name}} is not registered. The one on floor {{floor}} can be." |

**As built, the lines about registering say "can be registered"** (2026-12-25).
Since this was written the player picks who to register after the run (doc 28
§3.1.17), so winning the prize does not register it yet:

| Where | Line |
|---|---|
| The Pit's panel | "The shiny legendary on every 100th floor can be registered with the Guild. The others can't." |
| Prize, can be registered | "You can register {{name}} with the Guild after this run." |
| Prize, can't be | "{{name}} is yours to keep, but it can't be registered with the Guild. The shiny {{next}} on floor {{floor}} can." |
| A run starts (2026-12-29) | "Of the Pit's shiny legendaries, only the ones on every 100th floor can be registered with the Guild. The next is {{name}}, on floor {{floor}}." |

The line at the start is said once, on a fresh run and to a teammate who joins
one, never on a resume. It and the line for a prize that can't be registered are
in the log and in a banner over the floor the player arrives on next, because the
folded log shows one line and the new floor's name takes it. A rest floor keeps
its own banner, and the line waits for the floor below. A run that can register nothing never says it:
a guest hears nothing, and a run with no number says that instead (doc 28
§3.1.17). Both lines name who guards that floor in the run's own order.

The Poké and the item use lines the game already has: "{{name}} dropped {{amount}}
Poké!" and "Put in your bag: ...". The line for shut stairs also shows as a
banner over the floor, because a phone on its side folds the log away.
Picture: `5-shut-stairs-sideways-phone-844x390.jpg`, beside the four of §2.1
(floor 10, 2026-12-25).

**The wiki's Pit page** has these, now that mini bosses are on (English, as all of it):

1. "Every 10 floors a mini boss guards the stairs, on a floor of its own, except
   on every 50th floor, where a trial’s shiny legendary waits. The floor is one
   arena with the look and the weather of the dungeon you have just come through,
   with no other wild Pokémon and nothing lying on it."
2. "The mini boss is one of the strongest wild Pokémon of the floors just above,
   never a legendary, up to 3 levels over what the depth gives and with more HP,
   and more again for each partner or teammate in the run."
3. "The stairs are shut until the mini boss is beaten. Then each player on the
   floor gets 500 Poké and an item. The Poké goes with what you found in the run,
   and a collapse loses it the same way. An item with no room in the bag waits in
   town. Once beaten, the mini boss stays gone and pays nothing more, after a
   reload too."
4. "Sometimes a beaten mini boss asks to join you. If you say yes, it goes to
   storage."
5. "A rest floor is never on a mini boss’s floor. The wild Pokémon that wait after
   a rest floor skip a mini boss’s floor and stand on the one below it."

The line for a player who has already registered 8 that day is the one every
other Pokémon gets.

The mini boss has a nameplate, and the log reads its arrival line aloud, so
nothing depends on color or on seeing it first.

**The panel's first line** said "No recruiting here". Since 2026-12-27 it says
"Recruiting: shinies and bosses only".

**With an older game in the party** the panel says nothing of mini bosses, as the new
run has none. Whoever resumes a run that has them reads who stays in town:
"{{name}} can't come along: their game is an older version, with other floors in the
Pit. They can join this run once they reload."

**A run of 400 floors, under this design** and in the main quest's order, would have registered four shinies: Rayquaza, Virizion, Cosmog and Melmetal. The four between them would
have stayed unregistered, and the panel would have said so before floor 1.

## §8 What the owner decided

All on 2026-12-24 but the last.

| # | Question | Decided | Not taken |
|---|---|---|---|
| Q1 | How often can the same 100th floor register? | **No limit of its own.** It counts toward the 8 a day | Once a week for each floor, which this document first proposed |
| Q2 | Can a player walk past a mini boss? | **No, the stairs stay shut** | Yes, and miss its item |
| Q3 | How tough? | **Half a trial, with an item every time** (§3) | ×2.5 HP, about 3 to 13 floors less a run |
| Q4 | Can a mini boss join? | **Yes, sometimes**, counting toward the two ordinary bosses a day | Items only |
| Q5 | What about shinies already won in the Pit? | **They stay unregistered**, and the release note says so | A gift from the owner to the players who went deepest |
| Q6 | Where does it stand? | **On a boss floor of its own, built from the terrain just crossed,** and it also drops about 500 Poké | An ordinary floor with one more Pokémon on it, which this document first chose |
| Q7 | Does a Pit boss say anything? | **"YOU SHALL NOT PASS!"**, shaking, mini bosses and trials alike (2026-12-25) | Nothing but the arrival line in the log |

## §9 Build tickets

| # | Ticket | Where | After |
|---|---|---|---|
| PB-1 | The mini boss floor, behind an off switch: the floor rule and `BALANCE` numbers, who it is, the shut stairs, the item, rest floors off the tens, co-op and reload. `pnpm sim:pit` gains it, and `pit-exp.spec.ts` stays green with its bounds unchanged | `pit-config.ts`, `features/dungeon` | none |
| PB-2 | The shared rules: the 10 and the 100 beside `PIT_BOSS_INTERVAL`, and the mini bosses in the table of where a Pokémon can come from (`legality.ts`). It ships before any mini boss can join | `pmd-contracts` | none |
| PB-3 | The server registers the prize of every 100th floor, with no deepest floor | api-time | PB-2, the boss rule |
| PB-4 | The game asks for it, holds it for a full roster, and says which prizes are registered | `features/dungeon`, `core/services/registry` | PB-3 |
| PB-5 | A mini boss can ask to join, and registers under the boss rule | `features/dungeon` | PB-1, PB-2, the boss rule |
| PB-6 | The wiki's Pit page and the Pit's panel, with PB-1 for mini bosses and PB-4 for registered prizes | `features/wiki`, the gate | PB-1, PB-4 |
| PB-7 | The arena of §2.1 in place of the ordinary floor, the 500 Poké, and the words of §7 | `features/dungeon`, `features/wiki` | PB-1, PB-5, PB-6 |
| PB-8 | The shout of §2.4, for mini bosses and trials, and the arena framed between the two bars | `features/dungeon` | PB-7 |

PB-1 is worth shipping alone. "The boss rule" is the owner's 2026-12-24 answer
that any boss can register, which has its own work.

## Open items

- none (approved 2026-12-24; the tickets of §9 are on the maintainers' board) Mini bosses, and the registered prize on every 100th floor.
- none (the owner plans it for later, with a design of its own) The raid for parties only (§4).
