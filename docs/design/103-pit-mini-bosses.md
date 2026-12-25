# 103. The Pit: a mini boss every 10 floors, and which prizes are registered

_Provenance: **approved by the owner on 2026-12-24; nothing is built yet.** The
direction is the owner's: yes to mini bosses every 10 floors, and the Pit "can
register a shiny legendary every 100F". §8 has the answers. One of them changed
this design: there is no weekly limit. It started from a player who went 400
floors deep and found that the shinies were not registered. The code was read at pmd-online
`3a7baa114`, and the numbers in §3 and §4 were measured on it._

## §1 In one screen

| Floor | What stands there | What it gives |
|---|---|---|
| 10, 20, 30, 40, 60, ... | **A mini boss** guarding the stairs: a strong wild Pokémon of that floor. New | An item every time, and sometimes it asks to join |
| 50, 150, 250, ... | A trial, as today | A shiny legendary, **not registered**, as today |
| 100, 200, 300, 400, 500, ... without end | A trial, as today | A shiny legendary, **registered**. New |

- **How hard:** a mini boss is half as tough as a trial's boss. With the item it
  gives, a well-packed team gets as deep as it does today (§3).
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
- It is **an ordinary floor with one more Pokémon on it**: same map, items,
  wild Pokémon and turn limit. The mini boss stands by the stairs.
- **The stairs stay shut until it falls.** That covers a hidden or sealed
  staircase too, and the floor has no pitfall traps.
- An arena of its own, as the trials have, was measured and not taken. It is
  about as hard, and it takes eight floors of items away from every 100.

### §2.2 Who

- **One of the three strongest wild Pokémon of that floor** (by base stats),
  never a legendary. The run's seed picks which, so two runs differ and a whole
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
| 130 | 100 | Salamence, Metagross, Porygon-Z |

- 129 different Pokémon can be one, over the Pit's whole cycle.
- **Not the dungeon's own legendary**, which would put ten legendaries in every
  100 floors when the owner wants fewer.

### §2.3 What it gives

- **An item, every time,** to each player on the floor: the pool story bosses
  pay from (`bossDropItem`), at the Pit's depth, with no Reviver Seed. It goes
  into the bag. With a full bag it waits in town, as other rewards do.
- **Sometimes it asks to join,** on the roll a story boss has on a revisit
  (20%, up to 40% with rank and a Friend Bow). The player can say no.
- **Its coat** is shiny as often as any wild Pokémon's (1 in 1,024). A shiny one
  always asks.
- **One that joins goes to storage** at the level it fought at, as a trial's
  prize does. It is not added to the run's team.
- **Registered?** The owner's answer on bosses in general (2026-12-24) is that
  any boss can register, two ordinary ones a day. This design counts a mini boss
  as an ordinary boss, so it uses up those two. The limit itself belongs to the
  boss rule, and this document adds no other. If that rule ends up counting
  differently, only PB-5 (§9) changes.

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

**What it does to a run.** The Pit sim played the same 12 strong teams on the
same seeds with and without mini bosses, rest floors included, 48 runs for each
number (2026-12-24). Floors reached, against no mini bosses:

| Mini boss, for a team of two | Packed bag | Hoarder's bag | Beats floor 100, hoarder's bag |
|---|---|---|---|
| None (today) | floor 50 on average | floor 96 on average | 48% |
| ×1.5 HP, with the item | +1.8 ± 2.1 | -0.8 ± 4.5 | 44% |
| **×2 HP (1.5 + 0.5), with the item: proposed** | **-0.2 ± 2.1** | **-4.8 ± 3.7** | **33%** |
| ×2.5 HP, with the item | -2.7 ± 2.3 | -12.7 ± 5.4 | 21% |
| ×2 HP, no item | -3.2 ± 2.0 | -9.5 ± 3.7 | 29% |
| As tough as a trial, no item | -12.0 ± 3.5 | -27.9 ± 7.0 | 10% |

- The proposed row is the strongest that leaves a packed team where it is. It
  costs a hoarder about five floors, which fits the owner's rule that the
  Pit is meant to be hard (2026-12-22, doc 97 §3).
- A mini boss ended about 1 to 3 of every 100 fights with one.
- **What the sim leaves out:** Belly, Poké, status moves and parties of several
  players. No team in it beat floor 200, and players report going deeper.

## §4 Registered prizes, and the raid

**The rule:** the shiny legendary on every 100th floor is registered. The one on
every other trial (50, 150, 250, ...) is won as today and stays unregistered.
For a trial this rule decides, not the one for bosses in general.

**It never ends.** The owner, 2026-12-24: "just make sure, you can go past floor
300, and every hundred floors would have the shiny guarantee". So the rule is
the floor number divided by 100, never a list and never a deepest floor. Today's
trials already work that way: `isPitBossFloor` has no upper end, and beating one
always gives a shiny. A test holds floors 400, 1000 and 2500 to it.

**Which legendary is on which floor never changes,** because every trial holds
the guardian of the dungeon the Pit is wearing there:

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

**No limit of its own** (the owner, 2026-12-24). A registered prize is one of the
8 Pokémon a player can register in a day, and nothing else counts it. The same
floor can register again on the next run. Every run starts on floor 1, so floor
100's Rayquaza will be the most common of them.

**Next to the raid:**

| | Weekly raid | The Pit's 100th floors |
|---|---|---|
| Floors for one prize | 20 and a raid boss | 100, with 8 mini bosses and 2 trials |
| Your team | Your own, at its own level | Level 5 copies |
| Which legendary | A new one each week, 12 in turn | Always the same on that floor |
| Registered | Always, once a week | On every 100th floor, as one of the day's 8 |
| Vault Poké | Can pay some | None |

Of the raid's 12 legendaries, the Pit would register only Rayquaza and Arceus.
The other ten never come out of the Pit registered.

**The later raid for parties only** is not designed here. Its prize should be
something the Pit never registers. The trials at 50, 150 and so on show six of
the raid's legendaries without a seal, which gives a party a reason to go.

## §5 Rest floors

- **A rest floor never lands on a multiple of 10.** Doc 97 already keeps it off
  the trials. The gap stays 20 to 25 floors, with at least five floors to pick
  from, and there are still four in the first 100.
- **The foes that wait after a rest floor skip a mini boss floor.** A rest floor
  on 29 sends its foes to 31, as one on 49 already does with the trial on 50. A
  rest floor comes right before a mini boss about one time in ten.
- **A parked run** keeps its floor, bag and copies. The rest floors below it can
  move by a floor or two. One parked on a rest floor that moved comes back on an
  ordinary floor.

## §6 Playing together

| Situation | What happens |
|---|---|
| Everyone on the floor | The same mini boss on the same tile, from the run's seed and the floor |
| Its HP | Counts everyone in the run once, as a trial does, so every screen agrees |
| Who lands the last hit | Does not matter. Each player on the floor gets their own item |
| Whether it asks to join | One roll for the party. Each player answers for themselves |
| Someone who already has one from a boss | Is not asked in a party, as with story bosses |
| Someone joins after it fell | The stairs are open, and they get nothing from it |
| A reload during the fight | The floor starts over, mini boss included, as any Pit floor does |
| A reload after it fell | The run is saved the moment it falls: it stays gone, the stairs stay open, and nothing is given twice |
| The registered prize | Each player's own, one of their own 8 that day |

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
| The Pit's panel | "Every 10 floors a mini boss guards the stairs." |
| The Pit's panel | "The shiny legendary on every 100th floor is registered. The others are not registered." |
| Arriving on the floor | "{{name}} is guarding the stairs!" |
| Walking onto shut stairs | "The stairs are shut until {{name}} is beaten." |
| Prize, registered | "{{name}} is registered." |
| Prize, not registered | "{{name}} is not registered. The one on floor {{floor}} can be." |

The line for a player who has already registered 8 that day is the one every
other Pokémon gets.

The mini boss has a nameplate, and the log reads its arrival line aloud, so
nothing depends on color or on seeing it first.

**A run of 400 floors, under this design,** would have registered four shinies: Rayquaza, Virizion, Cosmog and Melmetal. The four between them would
have stayed unregistered, and the panel would have said so before floor 1.

## §8 What the owner decided

All five on 2026-12-24.

| # | Question | Decided | Not taken |
|---|---|---|---|
| Q1 | How often can the same 100th floor register? | **No limit of its own.** It counts toward the 8 a day | Once a week for each floor, which this document first proposed |
| Q2 | Can a player walk past a mini boss? | **No, the stairs stay shut** | Yes, and miss its item |
| Q3 | How tough? | **Half a trial, with an item every time** (§3) | ×2.5 HP, about 3 to 13 floors less a run |
| Q4 | Can a mini boss join? | **Yes, sometimes**, counting toward the two ordinary bosses a day | Items only |
| Q5 | What about shinies already won in the Pit? | **They stay unregistered**, and the release note says so | A gift from the owner to the players who went deepest |

## §9 Build tickets

| # | Ticket | Where | After |
|---|---|---|---|
| PB-1 | The mini boss floor, behind an off switch: the floor rule and `BALANCE` numbers, who it is, the shut stairs, the item, rest floors off the tens, co-op and reload. `pnpm sim:pit` gains it, and `pit-exp.spec.ts` stays green with its bounds unchanged | `pit-config.ts`, `features/dungeon` | none |
| PB-2 | The shared rules: the 10 and the 100 beside `PIT_BOSS_INTERVAL`, and the mini bosses in the table of where a Pokémon can come from (`legality.ts`). It ships before any mini boss can join | `pmd-contracts` | none |
| PB-3 | The server registers the prize of every 100th floor, with no deepest floor | api-time | PB-2, the boss rule |
| PB-4 | The game asks for it, holds it for a full roster, and says which prizes are registered | `features/dungeon`, `core/services/registry` | PB-3 |
| PB-5 | A mini boss can ask to join, and registers under the boss rule | `features/dungeon` | PB-1, PB-2, the boss rule |
| PB-6 | The wiki's Pit page and the Pit's panel, with PB-1 for mini bosses and PB-4 for registered prizes | `features/wiki`, the gate | PB-1, PB-4 |

PB-1 is worth shipping alone. "The boss rule" is the owner's 2026-12-24 answer
that any boss can register, which has its own work.

## Open items

- none (approved 2026-12-24; the tickets of §9 are on the maintainers' board) Mini bosses, and the registered prize on every 100th floor.
- none (the owner plans it for later, with a design of its own) The raid for parties only (§4).
