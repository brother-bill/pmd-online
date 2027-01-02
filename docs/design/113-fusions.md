# 113. Fusions: Black and White Kyurem, Dusk Mane and Dawn Wings Necrozma

_Provenance: a plan written by fleet job 12685 on 2027-01-01 after the owner's
words of 2026-12-31. **The owner approved all of it on 2027-01-01**, every
recommendation of §9, White Kyurem at full strength. **Steps 1 and 3 to 7 of §8
are built** (fleet jobs 12698, 12711 and 12728; §12 to §14 say how). Fusing works
in town, and nobody can get an item that does it: the drops are **switched off**
(`BALANCE.fusions.dropsEnabled`), and turning them on is the owner's. §7 has the
numbers for that.
The game was read at pmd-online `3daa825e8`, the shared library at pmd-shared
`f429afb`, the server at api-time `3a127597`, and the art on the asset host the
same day. What the plan settles itself is marked **(decided)**; the owner can
overrule any of it. It builds on [doc 109](109-held-item-forms.md)._

## §1 The answer

**Yes, it makes sense, and all four forms are one system.** The game has most
of it: a Pokémon that is in another form in town, in dungeons and on teammates'
screens (Origin Dialga), an item from a legendary's own boss (the orbs), and an
item used on a Pokémon in town (the Mirror Ribbon). New is only the link between
two Pokémon.

**The idea that keeps both safe: nothing moves.** When Kyurem and Zekrom fuse,
Zekrom stays in the box exactly as it is, and Kyurem's entry gets one note: "I am
fused with that Zekrom". Separating removes the note. No Pokémon is ever made,
deleted or rewritten, so there is nothing to give back and nothing to copy.

| | Effect |
|---|---|
| Players without these Pokémon | None |
| Floors, shops, the board, rescue codes, daily and weekly dungeons | None (§6) |
| Saves | One optional field on a Pokémon, and a local schema step (§4) |
| Server | A release before the game, no migration, no new route (§8) |
| Balance | **White Kyurem goes deeper in the Pit than anything measured so far** (§7) |

## §2 The four forms

| Form | Made of | Type | Base stat total | Ability | What grows most |
|---|---|---|---|---|---|
| Black Kyurem | Kyurem + Zekrom | Dragon/Ice | 660 → 700 | Pressure → Teravolt | Attack 130 → 170 |
| White Kyurem | Kyurem + Reshiram | Dragon/Ice | 660 → 700 | Pressure → Turboblaze | Sp. Atk 130 → 170 |
| Dusk Mane | Necrozma + Solgaleo | Psychic → Psychic/Steel | 600 → 680 | Prism Armor | Attack 107 → 157 |
| Dawn Wings | Necrozma + Lunala | Psychic → Psychic/Ghost | 600 → 680 | Prism Armor | Sp. Atk 127 → 157 |

- **All three abilities are built** (`pmd-ability-effects.ts`).
- **Max HP does not change:** each form has its base Pokémon's HP.
- **The types count in the damage roll.** It reads the form a body is in
  (`strikeSpeciesOf`), so the Megas' old gap (doc 109 §4) does not apply.
- **Level, EXP, vitamins, IQ, nickname, shiny coat and held item are the base
  Pokémon's.** Kyurem can hold a band while fused. An orb takes that place for a
  Primal; the Splicers do not.
- **Ultra Necrozma is out.** It needs Z-Moves, which the game does not have.

**Signature moves (decided, but see Q5).** They change by themselves and change
back, in the same move slot:

| Form | This move | reads as |
|---|---|---|
| Black Kyurem | Scary Face / Glaciate | Fusion Bolt / Freeze Shock |
| White Kyurem | Scary Face / Glaciate | Fusion Flare / Ice Burn |
| Dusk Mane | Photon Geyser | Sunsteel Strike |
| Dawn Wings | Photon Geyser | Moongeist Beam |

- Kyurem's two are the main series' rule. Necrozma's differs: there it *adds* the
  move. A swap never asks the player to forget one, and both moves have power
  100, accuracy 100 and 5 PP. One thing is lost: Sunsteel Strike hits the tile in
  front, where Photon Geyser reaches ten. Moongeist Beam reaches ten too.
- **The save keeps the plain name.** The swap is made when moves go into a body
  and undone when they are written back. So the server's list of moves Kyurem can
  learn never sees a Fusion Bolt, and separating has nothing to repair.
- A move the Pokémon already knows under the new name is not swapped.

## §3 Earning, fusing and separating

### The items

Each comes from its own Pokémon's boss, by doc 109's rule and odds: not on the
first clear, then 10% for each win and certain by the tenth, one each, shared
roll in a party.

| Item | Boss | Dungeon | Floors before the boss | Boss level | Used for |
|---|---|---|---|---|---|
| DNA Splicers | Kyurem | Vast Ice Mountain (46th) | 26 | 51 | Black and White |
| N-Solarizer | Solgaleo | Solar Cave (62nd) | 33 | 66 | Dusk Mane |
| N-Lunarizer | Lunala | Moonlit Courtyard (63rd) | 35 | 67 | Dawn Wings |

- **Why not both N-items from Necrozma:** a boss drops one item today
  (`formeItemOfBoss`), and one hunt for the partner and its item is easier to
  explain.
- **The others:** Reshiram is in Wyvern Hill (43rd, 27 floors), Zekrom in Far Amp
  Plains (44th, 24) and Necrozma in Dark Hill (71st, 41).
- **How long it takes.** With a boss joining on 20% of wins, one fusion needs
  about 13 wins after the first clears (8 for the boss with the item, 5 for the
  other). By doc 109's measure of time that is roughly 14 hours for Kyurem and 20
  for Necrozma. Rank and a Friend Bow shorten it.
- **A tool, not a held item, and never used up.** It is in the bag or storage and
  cannot be given to a Pokémon. It needs the forme items' mark (`formeFor`), which
  keeps it off shelves, floors, markets, the board, boxes and trades, and safe
  from thieves and a fallen team.

### Where (decided)

- **Fuse: use the item in town,** from the bag or from Kangaskhan's storage, as
  the Mirror Ribbon is used. Pick Kyurem, pick the partner, and answer one yes/no
  question that names both. The list says in words who cannot, and why.
- **Separate: the same item on the fused Pokémon, or a "Separate" button on its
  page at the team desk.** The button needs no item and ignores the drop switch.
  A lost item, or a feature turned off, can never lock a Pokémon in.
- **Free, as often as the player likes, and never in a dungeon.**
- **Both must be in town.** Neither may be in the team of a saved run or still be
  waiting for its Guild registration, as with the Mirror Ribbon.
- **The partner must be in the box, not in the party.** The player takes it out
  first, so no team slot empties by surprise.

### While they are one

- The partner is still listed in the box, with "Fused with Kyurem" and its own
  page. It counts toward the 1,000, so separating can never fail for lack of room.
- It cannot join the party, lead, be the town look, live in the house or stand in
  a camp, be set free, or go to Minecraft or the Twitch bot. It is never picked as
  a spare. What it holds stays in its hands.
- Kyurem can do everything but leave: no Set free, Minecraft or Twitch bot until
  separated. The refusal says so and offers Separate.
- One partner is in one fusion, and one Kyurem has one partner.

### What already exists under these names

A Pokémon stored as "Kyurem-Black" (the gift list and the species list have all
four) is always in that form, as doc 109 says of "Dialga-Origin". It needs no
item, has no partner inside, and can neither separate nor fuse.

## §4 The rule that protects the partner

**One optional field on the base Pokémon's entry (decided):**

```
fusedWith: { id: <the partner's roster id>, species: 'Zekrom' }
```

One table, `FUSIONS`, gives the form for the base and partner species.
`entryFormeSpecies`, the one answer to "which form is this Pokémon in", reads
both, so town, dungeon, menus and portraits agree.

**Why this shape:**

- **One write.** Fusing and separating each change one entry. The local database
  cannot write two together, and a tab closed between two writes is how a Pokémon
  gets lost or doubled.
- **Losing the note is harmless.** Without it both are plain and both are there.
- **The partner's entry is not touched,** so its level, EXP, moves, PP, move
  links, vitamins, IQ, held item, nickname, star, coat, look, origin and Guild
  Register entry come back because they never left.
- **Turned down:** keeping the partner inside Kyurem's entry (every later field
  must be copied in and out, and its register entry would point at nobody on the
  team); changing the species to "Kyurem-Black" (the server refuses that save as a
  changed Pokémon, `immutableMismatch`).

**When a fusion ends by itself.** After a restore or a finished sync, and on the
way into town, one pure check removes a note that is no longer true:

| Found | Then |
|---|---|
| The partner is not on the roster, or is another species | The note goes, Kyurem is plain |
| The partner is in the party (an older tab put it there) | The same; the partner is free |
| Two notes name one partner | The Pokémon first by id keeps it |

It only ever removes a note. It runs after a whole sync, never between two pages
of one, or it would miss a partner that is still on its way.

**Four traps found in the code:**

1. **A Pokémon's id changes when the Guild registers it** (`rekeyToRegistered`,
   `takeGrantedIdentity`). Both must rewrite the note, as they do for the town
   look and the accessories.
2. **Some readers copy an entry field by field** (`describe-status.ts`,
   `sprite-variant.ts`) and would drop the new one. They would show plain Kyurem
   on one page and Black on another, with no error.
3. **The Daily Descent copies the whole entry** (`seededCopyOf`) and takes off
   only vitamins and the held item. The note would ride along, and a ranking would
   gain a stronger Pokémon. It must come off there too.
4. **One species, two forms.** The form lookup knows one other form for a species
   (`pairForSpecies`). Its `also` list, made for Cramorant, fits Kyurem.

## §5 Who sees what

| Where | While two are one |
|---|---|
| **The save** | Two entries, as before; the base one has the note |
| **The server's save check** | Kyurem is still "Kyurem" with moves Kyurem can learn, and both register entries are on the team. Nothing to flag. It needs the field in its schema, or it strips it (below) |
| **The Guild Register** | Two Pokémon, both registered, both the player's. No entry is made, changed or released |
| **Player trades** | No change: Pokémon cannot be traded there |
| **The Vault, market and parcels** | No change: they take only Pokémon already in the Vault, and no route puts one from the team in |
| **Vault withdrawals** | Rebuilt from the register's copy, which has no form and no note |
| **Minecraft and the Twitch bot** | Refused in the game until separated |
| **Teammates in a dungeon** | The form, its types, stats and ability, through the fields Relic Song uses (`fm`, the combat sheet) |
| **Teammates in town, Zosma** | The form, through `tf`. Its closed list gets the four names, on the town server first |
| **Anyone on an older version** | Plain Kyurem until they reload |
| **The world player card** | Plain Kyurem: it reads the register's species |
| **Rescues** | The post carries the leader's species, "Kyurem". A team waiting for rescue is out on a saved run, so it cannot separate |
| **The Colosseum** | No change: legendaries cannot enter, and its copies carry no form |
| **A Dojo spar between players** | Kyurem fights as plain Kyurem, on both screens (decided). The signed copy each side checks has level, moves, item and vitamins, and nothing that proves a fusion. The other side already refuses the form (`sealedForme`); the player's own side has to build it plain too |
| **Solo Dojo bouts, the weekly raid, the Pit** | The form, as a Primal |

**A save from an older tab:**

| Case | What happens |
|---|---|
| Older tab, same browser | The new version asks it to close its save first (`save-handover.ts`), as at every schema step |
| Older tab, another device, whole-save upload | It drops the field it does not know. The two are separate again, both complete |
| Older tab, another device, one-Pokémon sync | It shows plain Kyurem. What it changes **on Kyurem** loses to the server's entry until it reloads, because its checksum lacks the field (doc 96 §4.1). Any new roster field does this |
| It puts Zekrom in the party | Saved. The newer build then ends the fusion (§4) |
| It sends Zekrom to another game or sets it free | It works as it does for any Pokémon, because that tab knows no fusion. Kyurem turns plain |
| **The server is older than the game** | It strips the field and the device takes the server's answer: the fusion ends at the next sync. So the server goes first |

**An admin restore** brings back a whole save, so both Pokémon and the note are
from the same moment.

## §6 What does not change

- **Floors:** same generator version. The drop has its own roll, as the orbs do.
- **Daily Descent:** its copies enter apart (trap 3). **Weekly Trial:** its own
  teams.
- **The bosses:** Kyurem and Necrozma fight as they do today.
- **Collapse, theft, the board and the shops:** covered by the items' mark.

## §7 Strength: the Pit

**Measured on the built forms** (fleet job 12728, 2027-01-01), the way
[doc 114 §5.4](114-zygarde-complete-and-mega.md) measured Mega Zygarde: 126 runs a
row, three partners on 42 seeds, rest floors healed to full, and a player who picks
moves by the better attacking stat. A fused Pokémon has the stats, types, ability
and signature moves of its form, and gains levels as its form, as in the game. "±"
is the 95% margin.

| Leader | Mean floor | Best tenth from | Deepest | Past floor 50 | Past floor 100 | Against the plain one |
|---|---|---|---|---|---|---|
| Kyurem | 93.3 ± 1.4 | 101 | 117 | 100% | 10% | |
| Kyurem with a Special Band | 98.3 ± 1.4 | 108 | 124 | 100% | 29% | +5.1 ± 1.3 |
| Black Kyurem | 88.8 ± 1.3 | 99 | 106 | 100% | 2% | −4.5 ± 1.3 |
| Black Kyurem with a Power Band | 89.5 ± 1.4 | 98 | 107 | 100% | 6% | −3.8 ± 1.3 |
| **White Kyurem** | **113.1 ± 1.4** | **124** | **132** | **100%** | **88%** | **+19.8 ± 1.4** |
| **White Kyurem with a Special Band** | **116.5 ± 1.5** | **128** | **137** | **100%** | **96%** | **+23.2 ± 1.6** |
| Necrozma | 55.4 ± 1.6 | 68 | 77 | 51% | 0% | |
| Necrozma with a Special Band | 60.8 ± 1.6 | 72 | 89 | 71% | 0% | +5.4 ± 2.0 |
| Dusk Mane | 77.3 ± 1.6 | 91 | 101 | 100% | 1% | +21.9 ± 1.9 |
| Dusk Mane with a Power Band | 80.1 ± 1.5 | 91 | 100 | 100% | 0% | +24.7 ± 1.9 |
| Dawn Wings | 68.0 ± 1.6 | 78 | 91 | 90% | 0% | +12.6 ± 1.9 |
| Dawn Wings with a Special Band | 72.8 ± 1.6 | 82 | 100 | 96% | 0% | +17.4 ± 2.2 |
| _Rayquaza_ | 82.1 ± 1.9 | 99 | 103 | 98% | 1% | |
| _Mega Rayquaza, as it levels today_ | 86.0 ± 1.6 | 100 | 103 | 100% | 1% | +3.9 ± 2.0 |
| _Mega Rayquaza with its full numbers at every level_ | 97.6 ± 1.4 | 106 | 120 | 100% | 15% | +15.5 ± 2.0 |
| _Zygarde_ | 63.4 ± 1.4 | 74 | 91 | 89% | 0% | |
| _Mega Zygarde (216 Sp. Atk), once it is Complete_ | 87.9 ± 1.8 | 100 | 118 | 100% | 6% | +24.5 ± 2.0 |
| _Mega Zygarde (216), from the first floor_ | 93.2 ± 1.9 | 104 | 121 | 100% | 13% | +29.8 ± 2.0 |
| _Mega Zygarde with 180 Sp. Atk, once it is Complete_ | 82.5 ± 2.0 | 96 | 111 | 98% | 3% | +19.0 ± 2.2 |
| _Mega Zygarde with 180, from the first floor_ | 81.7 ± 2.0 | 96 | 113 | 100% | 2% | +18.3 ± 2.3 |

The rows in italics were run again beside the others and came out exactly as in doc
114, so the two tables can be read together.

- **White Kyurem is the deepest leader measured, by far.** It gets 27.1 ± 1.8 floors
  deeper than Mega Rayquaza as players have it today, and 19.9 ± 1.8 deeper than Mega
  Zygarde at its best. Nearly nine runs in ten pass floor 100, whose trial gives a registered
  prize. The owner chose full strength for it knowing the first look's 93%
  (Q2, §9), so no number was changed.
- **Black Kyurem is a little weaker than plain Kyurem here.** Kyurem learns almost only
  special attacks, and Black Kyurem trades 10 base Sp. Atk for 40 Attack. Its
  signature moves are not the cause: without them it is at 89.0, with them at 88.5
  (42 runs each). A player who teaches it physical TMs may do better, which was not
  measured.
- **Dusk Mane gains most of the four, and is no problem:** Necrozma starts low. Even
  with a band it ends 6.0 ± 1.9 floors short of Mega Rayquaza as it levels today.
- **Dawn Wings** ends 18.0 ± 1.9 floors short of it.
- **Against the first look** of 27 runs a row, whose player did not weigh the
  attacking stat, White Kyurem's mean moved by about one floor and Black Kyurem's
  by three.
- **PP runs out.** About a third of a deep run's attacks are Struggle, in every row
  looked at, so the numbers say less about a 5 PP signature move than about stats.
- **Not modeled:** belly, traps and corridors, and a fused Pokémon as a partner or
  in a party of several players. Ordinary dungeons and bosses were not measured.

To run it again: `PIT_SIM_WEIGHS_STATS=1 PIT_SIM_LEADERS=Kyurem,Necrozma
PIT_SIM_SEEDS=42 PIT_SIM_LAST_FLOOR=200 pnpm sim:pit-formes`. `PIT_SIM_SHARD` splits it.

**The switch** `BALANCE.fusions.dropsEnabled` stays off until the owner has seen this
table. Until then no boss drops an item and the wiki says nothing.

## §8 Build steps

S is one small pull request with its tests, M is one of ordinary size.

| # | Step | Where | What | Size | Needs |
|---|---|---|---|---|---|
| 1 | `fusion-wire` (built) | pmd-shared | The field `fusedWith`; the four names in the town list `tf` | S | The owner's answers |
| 2 | `fusion-server` | api-time, pmd-world | Take step 1's library and go live. A test that the field survives a whole save and a one-Pokémon sync | S | 1 |
| 3 | `fusion-rule` (built) | game | `FUSIONS`, the form everywhere, the move swap, the save schema step, the check of §4 and its four traps. All four forms, with the two doll rows of §10. No way to get one | M | 1 |
| 4 | `fusion-town` (built) | game | The three items; Fuse and Separate in town and at the team desk; what a fused pair may not do; the words in English, Spanish and Japanese | M | 3 |
| 5 | `fusion-pit` (built, §7) | game | The measurement of §7 | S | 3 |
| 6 | `fusion-drops` (built, off) | game | The drops, the wiki, and the switch, off | S | 4 |
| 7 | `fusion-lists` (built in pmd-shared) | pmd-shared, then api-time | The server's item lists, made anew from the game's code | S | 6 |
| 8 | `fusion-on` | game | The switch | S | 2, 5 and 7 live, the owner's yes to the table |
| 9 | `fusion-calyrex` | all three | §11, later | M | 8 |

**The order to go live:** the shared library, then the server and the town
server, then the game with the switch off, then the item lists on the server,
then the switch.

**Tests that matter most:**

- Fuse, save, reload, separate: the partner's entry is the same, byte for byte,
  registered or not, holding an item, shiny and with a nickname.
- A tab closed at any moment of fusing or separating leaves two complete Pokémon.
- Every row of the two tables in §5, the older tab's above all.
- The partner gets its register id while fused, and the pair holds.
- A fused Kyurem levels up in a dungeon and its saved moves keep the plain names.
- The Daily Descent's copy of a fused Kyurem equals a plain one's.
- `combat-replay.golden.spec.ts` and `floor-purity.spec.ts` stay as they are.

## §9 Questions for the owner (all answered yes, 2027-01-01)

| # | Question | Recommendation | Why |
|---|---|---|---|
| Q1 | Does each item come from one boss (Splicers from Kyurem, N-Solarizer from Solgaleo, N-Lunarizer from Lunala), with the orbs' odds? | **Yes** | One hunt gives the Pokémon and its item, and players know the rule |
| Q2 | May White Kyurem be as strong as in the main series, though it passes Pit floor 100 in about 9 of 10 simulated runs? | **Yes** | It takes two late legendaries and about 14 hours, and the Pit has no last floor. The other way: in the Pit the two enter apart |
| Q3 | Do the two fight apart in the Daily Descent and in a Dojo spar against a player? | **Yes** | The Daily's ranking stays fair, and the other player's game cannot check a fusion |
| Q4 | Is fusing free and unlimited in town, and may a player separate without the item? | **Yes** | Nobody can get a Pokémon stuck, and there is nothing to gain by repeating it |
| Q5 | Does Necrozma's Photon Geyser turn into the new move, where the main series adds the move? | **Yes** | It works like Kyurem's, asks nothing, and cannot make the player lose a move |

## §10 The art

Nothing was uploaded or drawn.

| | Sprite | Portrait, plain and shiny |
|---|---|---|
| Black Kyurem (`0646/0001`) | Plain and shiny. Lacks the RearUp and Special0 poses Kyurem has | 34 faces each |
| White Kyurem (`0646/0002`) | Plain and shiny. Lacks Cringe and Special0 | 34 each |
| Dusk Mane (`0800/0001`) | **None** | 8 each |
| Dawn Wings (`0800/0002`) | **None** | 34 each |

**The doll, checked by running the game's own lookups.** Dusk Mane and Dawn Wings
each get a row in `SPRITELESS_FORMS` (`substitute-art.ts`), as Galarian Stunfisk:

- **Today, without the rows,** both would be drawn as plain Necrozma.
- **With the rows** the body is the Substitute doll (`sprites/0000`), while the
  portrait is still the form's own (`portraits/0800/0001` and `0002`, and the
  shiny ones).
- **When real art lands, deleting the row is the whole change in the game:** the
  body then loads `sprites/0800` in its own form. `sprite-sets.spec.ts` fails once
  its list of the host's sheets has the new art, until the row goes, so nobody has
  to remember. Its `KNOWN` entry for that form goes in the same change.
- A Necrozma already stored as "Necrozma-Dusk-Mane" becomes the doll too.

**Missing on the asset host:**

- the sprites of Dusk Mane and Dawn Wings, plain and shiny;
- the three icons, 16×16 PNG in `item/`. No file was found under the names they
  would have: `DNA_Splicers.None.png`, `N-Solarizer.None.png` and
  `N-Lunarizer.None.png`. Until they are drawn a bag shows its "?" (§13);
- for §11: both Calyrex sprites, the Shadow Rider's portrait, the Ice Rider's
  shiny portrait, and the Reins' icon.

## §11 Later: Calyrex and its steeds

The same system with two more rows: Calyrex with Glastrier is the Ice Rider
(Psychic/Ice), with Spectrier the Shadow Rider (Psychic/Ghost). The three are the
bosses of dungeons 91, 89 and 90. What they add:

- **The biggest step up of all:** base stat total 500 → 680. The Pit first, again.
- **An ability the game does not have,** As One: Unnerve together with the steed's
  Chilling Neigh or Grim Neigh. Those three are built, and a body can have two
  abilities, so it is a pairing and not a new rule.
- **New moves rather than swapped ones,** Glacial Lance and Astral Barrage, so Q5's
  answer needs a second look.
- **One item,** the Reins of Unity, from Calyrex's boss.
- **Less art:** both are the doll. The Ice Rider has one face. The Shadow Rider has
  none and would show Calyrex's own.

## §12 As built: the link and the form rule (2027-01-01)

- **The table and the check** are `shared/lib/pokemon-data/fusions.ts`
  (`FUSIONS`, `fusedFormeSpecies`, `endedFusions`). `entryFormeSpecies` reads the
  note, and its callers hand it the whole entry: a spec fails one that copies
  fields (trap 2). `portraitOf` reads the note too.
- **The note** is roster schema v18, `fusedWith`. `SaveService.setFusedWith`
  writes it and nothing calls that yet: step 4 is its first caller.
- **The moves** are swapped as the leader and a partner walk in
  (`inFusionMoves`) and put back by `SaveService.updateRosterEntry`, the one place
  every writer goes through. What a fused body learns on the way is named the same
  way: a level-up, a disc, the Pit's counter. So are its switched-off moves and a
  parked Pit run.
- **The check** runs on a restore before it is written, on the way into every town
  map, and after a pull is in. It waits while one row of another device's has won
  over a change here and the rows beside it are unread (`RosterRowsSync.whole`).
- **Electivire lists the plain moves** of a fused Pokémon, the ones it goes on
  knowing. The team desk names them as the form has them (§13).
- **The note is no list,** so it needs no keeper and the headroom monitor, which
  counts lists, no row. pmd-contracts sizes half of a full roster fused with the
  other half, with every IQ skill off: 2.72 MB of the 4.19 MB a save may be.
- **The 3D views** load a sprite by dex number, and the doll's row did not reach
  them. It does now (`spriteDirectoryOf`), for Galarian Stunfisk as well.

## §13 As built: fusing and separating in town (2027-01-01)

- **One service,** `features/dungeon/services/fusion/fusion.service.ts`, and its
  rules, `fusion-use.ts`. The bag, storage, the team desk and the Traveling tab
  all go through it. Everything is checked before the question and again after
  the yes, and then one entry is written. `SaveService.setFusedWith` refuses a
  note that would not be true.
- **The items** are registry rows with `formeFor` and the category `tool`, so no
  list offers one to be held. `BALANCE.fusions.dropsEnabled` is off: while it is,
  nothing hands one out and no public page names one. A copy somebody has works,
  and Separate never asks the switch.
- **The picker is two lists.** The first is everyone, those who can use the item
  first. The second opens over it and lists the partner's species alone, so B,
  Escape and the X go back one step.
- **Separate** is on both Pokémon's pages and in both menus at the team desk. The
  one thing that stops it is a saved run the fused Pokémon is out on.
- **What a fused pair may not do** (§3) is asked of `fusionLinks(roster)`, the
  fusions that are true now: Set free, the spares, joining, leading, the Town
  look, held items, the house, the camps, Minecraft and the Twitch bot. In the
  Traveling tab the refusal is the question whether to separate the two.
  `fusion.save.spec.ts` lists every line that takes a Pokémon off the roster, and
  a new one fails it.
- **The Town look and the room in the house are kept,** not ended, when the
  Pokémon becomes a partner: the town draws the leader and the house shows nobody
  until the two are separated. So fusing stays one write.
- **Decided:** what a player does to the partner on purpose still works while it
  is inside (a nickname, a star, a Gummi, a TM). Only what it holds is locked.
- **The team desk shows the form** of a fused Pokémon: its name, types, ability
  and moves.
- **The three icons** wait on `PENDING_UPLOAD`, with no stand-in, as Ogerpon's
  masks do.

## §14 As built: the drops, and a tool that cannot be lost (2027-01-01)

- **The drops are doc 109's** (`forme-item-drop.ts`): the same odds, count and party
  roll. Each `FUSIONS` row names its `boss`, and `formeItemDropsOn` asks the fusions'
  own switch for it. Kyurem has one item for its two fusions.
- **The wiki's page** is `fusionTopics`, with the two abilities' holders. Both wait
  for the same switch.
- **Could a tool be lost in a dungeon? Yes, in three ways.** Driven through the real
  turn engine: thrown, it was spent on whoever it hit or lay on a floor the team then
  left; put down with Place; or left on the tile in a swap with a full bag. It could
  also be given to a Pokémon to hold, where it does nothing.
- **Now none of them works for the three tools.** `staysInBag` counts them with the
  Egg, and the log says the line the Egg has: "You hold on to the DNA Splicers."
- **The orbs, the Origin items, the masks and the Zygardite have no such guard.** A
  player may throw one, put it down or leave it, "just like any other held item"
  (owner, 2027-01-01). Thieves, traps, Kecleon, Swalot and a collapse still leave them
  alone (`isFormeItem`).
- **A collapse will take them too** once `BALANCE.collapseTakesHeldItems` is on
  (owner, 2027-01-02; doc 03 §4, "What a collapse takes"). A tool lost from the bag,
  with no other copy, ends the fusions it made. That is the same one write as
  Separate, so both Pokémon stand there complete.
- `client-box-ways-out.spec.ts` tries every way out for all twelve items.

## Open items

- none (no ticket yet: step 2 of §8, api-time and pmd-world on the new library, before the game)
- #8422 (turn the drops on, step 8 of §8: after the owner's yes to the table of §7, and with a server that knows the three items)
- none (no ticket yet: §11, Calyrex)
- none (no ticket yet: the art of §10, which SpriteCollab or an artist has to draw)
