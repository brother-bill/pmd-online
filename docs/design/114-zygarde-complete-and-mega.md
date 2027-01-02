# 114. Complete Zygarde and Mega Zygarde

_Provenance: **a plan, for the owner to answer** (fleet job 12684, 2027-01-01).
Players ask for "Zygarde 100% with Mega", and the owner said on 2026-12-31 to
work on it if it makes sense. It changes nothing in the game. The code was read
and the numbers measured at pmd-online `3daa825e8`. It builds on
[doc 109](109-held-item-forms.md), the Primal and Origin forms._

_**Step 2 is built** (fleet job 12695, 2027-01-01, approved by the owner the same
day): Power Construct as in §3.1 to §3.3, **switched off**
(`BALANCE.zygardeComplete.enabled`). §5.3 has its numbers in the Pit._

_**Steps 1, 3, 4 and 5 are built** (fleet job 12705, 2027-01-01): Mega Zygarde at
its full 216 Sp. Atk, the Zygardite, and its drop, **switched off**
(`BALANCE.zygardeMega.dropsEnabled`). §3.4 says what was built and §5.4 has the
numbers. The icon of §10 is still to be drawn._

## §1 The answer

**Yes, it makes sense: Complete Zygarde first, Mega Zygarde right after.** Most
of it exists. The game already has abilities that change a form in the middle of
a floor, a Mega path, and items that only one boss drops.

| | What the player gets |
|---|---|
| **Complete Zygarde** | At half its HP or less, Zygarde turns Complete by itself, with 63% more maximum HP |
| **Mega Zygarde** | A leader that is Complete and holds the Zygardite can Mega Evolve. It hits about as hard as Primal Groudon and is harder to knock out than any Mega measured |
| **How to get it** | Every Zygarde can turn Complete, the ones players own today too. The Zygardite comes from Zygarde's own boss |

**Balance, in one line:** in the Pit, Complete gains about 5 floors. Mega Zygarde
gains 13 to 29 and stays a little behind Mega Rayquaza (§5).

**The owner's five questions are in §9.**

## §2 Facts checked, and four that differ from the request

| Form | HP | Attack | Defense | Sp. Atk | Sp. Def | Speed | Total | Ability |
|---|---|---|---|---|---|---|---|---|
| 10% | 54 | 100 | 71 | 61 | 85 | 115 | 486 | Aura Break or Power Construct |
| 50%, the usual one | 108 | 100 | 121 | 81 | 95 | 95 | 600 | Aura Break or Power Construct |
| Complete | 216 | 100 | 121 | 91 | 95 | 85 | 708 | Power Construct |
| Mega | 216 | 70 | 91 | 216 | 85 | 100 | 778 | Aura Break |

All four are Dragon and Ground.

1. **The Mega does not have the highest total.** Both Mega Mewtwo and Mega
   Rayquaza have 780. It does have the highest Sp. Atk: Mega Mewtwo Y, the next
   one, has 194.
2. **Maximum HP does not double.** Part of a Pokémon's HP comes from its level, so
   the 50% form gains 63%: 175 to 283 at level 50, 341 to 557 at level 100. The
   10% form more than doubles, from 121 to 283.
3. **Healing is no longer slow.** Since 2026-12-29 the team heals 1/200 of its
   maximum HP a turn. From half to full takes about 100 turns, in either form.
4. **The game does not know Mega Zygarde.** The Pokémon data marks it and the
   Zygardite as "Future", and the game leaves those out (`pmd-generations.ts`).

Power Construct does nothing today. It is only named in the list of abilities
that cannot be swapped, and no Zygarde has it: a Pokémon here gets its species'
regular abilities, and Power Construct is a special one (`eosAbilities`).

## §3 How it works

### §3.1 Turning Complete

- **When:** at the end of its own turn, with half its HP or less. Schooling and
  Shields Down are read at that moment too. It costs no turn, and works for the
  leader and for partners.
- **Until:** the end of the floor. On the next floor it is its own form again, or
  Complete at once if it is still at half or less. Healing on the floor does not
  end it. In the main series it lasts for the battle, and for abilities a floor is
  the battle here: Disguise also starts again on each floor.
- **After fainting:** a Reviver Seed stands it up in the form it fell in.

### §3.2 The HP it has

Zygarde at level 50 with 87 of 175 HP, turning Complete:

| Rule | After the change | Back on the next floor | |
|---|---|---|---|
| **It keeps its share (recommended)** | 141 of 283 | 87 of 175 | Nothing is won or lost by changing back and forth |
| It keeps the damage it took, as in the main series | 195 of 283 | 121 of 175 | A free heal on every floor |
| It keeps the number | 87 of 283 | 54 of 175 | It loses HP each time |

The first is what every form change in the game does today (`reformStats`), so
nothing has to be built. In the Pit the three are equally good (§5.2).

A berry heals a fixed number of HP, so it is worth less to a Complete Zygarde.

### §3.3 The limit of 999 HP

**The limit stays.** Without a rule it would be broken: a level 100 Zygarde with
every Life Seed it can take has 999 HP, and would have 1,215 as Complete.

- The change stops at 999, and the body remembers how much was cut off, so that it
  gets its own 999 back afterwards.
- Only a Zygarde with more than 442 HP from Life Seeds (89 of them) notices. With
  all of them the change gives no HP, and only the form.
- The other players' games already hold a teammate to 999. Before step 2 the
  player's own game did not, so the two would have shown different numbers.

**As built:** `moveMaxHp` is the one place that moves a body's maximum HP, and
`EntityStats.maxHpCut` is what it remembers. A Life Seed, a level and a bag item
that come while Zygarde is Complete count in full once it is back. A parked run
keeps the HP of the Pokémon's own form (`ownFormeVitals`), because a resumed run
builds everyone in that form: kept as it stood, 200 of 283 would come back as 175
of 175. After a reload the floor begins again, so above half it is in its own form.

### §3.4 Mega Zygarde

- **From Complete only.** The Zygardite says so itself in the Pokémon data, and
  Legends: Z-A has the same rule.
- **How:** the leader picks Mega Evolve in the menu and it costs the turn, as
  always. The row appears once Zygarde is Complete. Before that, the hint at the
  start of a floor says what is missing.
- **HP does not change,** since Complete and Mega have the same.
- **Until:** the end of the expedition, as every Mega. If the Zygardite comes off,
  it goes back to its own form with the same share of HP.
- **In town** a leader holding its Zygardite walks as the Mega, as others do.
- **Its own move, Nihil Light, stays out.** The game does not have it. Zygarde
  learns Core Enforcer, which has the same power, type and category.

**As built:**

- The stone is a row of `HELD_FORMES` with two words of its own: `from`, the form
  the leader has to be in, and `alsoOf`, because the 10% form takes it too.
  `megaOffer` is the one question the menu, the action and the hint all ask.
- The change starts from the form the body is in and leaves Complete behind. So a
  stone that comes off gives back the own form, and at half its HP or less Zygarde
  turns Complete again at the end of that turn.
- Mega Zygarde grows with its own numbers when it gains a level. Every other Mega
  still grows as its plain species (§5.4).
- A parked run keeps the HP of the own form, as for Complete.
- The Mega has a portrait of its own, and is drawn from `0718/0005`.

### §3.5 The boss stays as it is

The Zygarde of Southern Cavern (level 56, after 28 floors) does not change form.
No boss did for the Primals, and in the code only a player's Pokémon changes form.
What it would do to the fight, for 16 teams of two (12 strong ones and 4 of
starters) with 15 tries each:

| Team's level | Today: won | Turns Complete, keeps its share | Turns Complete, keeps its damage |
|---|---|---|---|
| 48 | 43% | 35% | 20% |
| 52 | 58% | 45% | 32% |
| 56, the boss's own | 68% | 61% | 49% |
| 61 | 75% | 70% | 61% |

Its HP would go from 878 to 1,422 against two Pokémon. That is a real step up in
the main story, and in the Pit, where its strength was measured to match the other
guardians. It could become a harder rematch one day. It is not part of this plan.

## §4 How a player gets it

**Power Construct: every Zygarde has it, next to Aura Break.**

- Two abilities at once are normal here. Nothing new has to be saved, and no owner
  of a Zygarde has to catch another one.
- The 10% form gets it too. It only comes from Minecraft.
- Minecraft also has Zygarde with and without Power Construct. The game does not
  keep that difference today, and would not need to.
- The other way is an item, as the Zygarde Cube in the main series. That means one
  more hunt before anybody sees what they asked for.

**The Zygardite: from Zygarde's boss in Southern Cavern, with doc 109's rules.**

- 10% for each win after the first clear, certain by the tenth. That is 6.5 wins on
  average.
- One each, and not for sale or trade anywhere. A defeat does not take it, until
  `BALANCE.collapseTakesHeldItems` is on (doc 03 §4).
- The boss asks to join on 20% of the same wins, up to 35%. So the hunt for the
  Pokémon and for its stone is one hunt.
- The other way is the Mega counter, where every other stone costs 3,000 Poké. That
  is cheap for one of the strongest forms in the game.

## §5 Balance, measured

### §5.1 One hit

One hit against each of the 231 wild species of the last 20 dungeons, everybody at
level 50, with attacks of similar power and no weather. **Deals** is the share of
the target's HP, **takes** the share of its own HP. Level 100 is within about one
point.

| | Deals | Knocks out in one hit | Takes |
|---|---|---|---|
| Zygarde | 60% | 8% | 32% |
| **Complete Zygarde** | 61% | 8% | **20%** |
| **Mega Zygarde** | **92%** | **56%** | **24%** |
| Mega Zygarde with 180 Sp. Atk | 85% | 39% | 24% |
| _Primal Groudon_ | 89% | 54% | 32% |
| _Mega Rayquaza_ | 85% | 38% | 34% |
| _Mega Garchomp_ | 85% | 36% | 33% |
| _Mega Mewtwo Y_ | 83% | 39% | 40% |

- **Complete** is a wall, not an attacker.
- **Mega Zygarde** hits hardest of all of these and takes the least of the Megas.
  Hit for hit it is the best one here.

### §5.2 The Pit

63 runs a row: three partners, 21 seeds, the same floors for every row of a leader.
"±" is the 95% margin. Rest floors healed to full.

| Leader | Mean floor | Best tenth from | Past floor 100 | Against the plain leader |
|---|---|---|---|---|
| Zygarde | 63.8 | 73 | 0% | |
| Zygarde with a Power Band | 66.3 | 76 | 0% | +2.5 ± 2.1 |
| **Complete until the floor ends, keeps its share** | **68.4** | **79** | **0%** | **+4.5 ± 1.7** |
| The same, keeps its damage | 68.7 | 78 | 0% | +4.8 ± 1.7 |
| The same, keeps the number | 67.5 | 78 | 0% | +3.7 ± 1.8 |
| Complete until the run ends, keeps its share | 69.6 | 81 | 0% | +5.7 ± 1.6 |
| **Mega, once it has turned Complete** | **76.4** | **91** | **1%** | **+12.5 ± 3.1** |
| The same with 180 Sp. Atk | 71.1 | 86 | 1% | +7.3 ± 3.1 |
| The same with 150 Sp. Atk | 66.1 | 82 | 0% | +2.3 ± 3.0 |
| **Mega from the first floor** | **92.3** | **106** | **14%** | **+28.5 ± 3.1** |
| The same with 180 Sp. Atk | 82.4 | 97 | 3% | +18.5 ± 3.2 |
| _Rayquaza_ | 82.7 | 99 | 0% | |
| _Mega Rayquaza_ | 97.6 | 105 | 15% | +14.9 ± 2.5 |
| _Mewtwo_ | 73.1 | 90 | 0% | |
| _Mega Mewtwo Y_ | 87.0 | 102 | 11% | +13.9 ± 3.2 |
| _Garchomp_ | 63.7 | 73 | 0% | |
| _Mega Garchomp_ | 85.0 | 100 | 3% | +21.3 ± 2.8 |
| _Groudon_ | 55.8 | 67 | 0% | |
| _Primal Groudon_ | 82.5 | 95 | 3% | +26.7 ± 3.0 |

- **The real Mega lies between the two bold rows.** The simulated leader is not
  hurt on purpose, and in half the runs it became Mega on floor 41 or later. A
  player can get there much sooner by letting weak foes hit it. "From the first
  floor" is the most that can give.
- **It sets no new depth.** Even then it ends 5 floors short of Mega Rayquaza on
  average. The deepest single runs were floor 121 for Mega Zygarde, 120 for Mega
  Mewtwo Y and 119 for Mega Rayquaza.
- **So 216 Sp. Atk can stay.** The hunt and the detour over half HP are its price.
  If the Pit says otherwise once it is built (§8), 180 is the number to take: it
  puts the best case level with Primal Groudon.
- **How it was measured.** The simulator of doc 109 (`pnpm sim:pit-formes`), with a
  change of form in the middle of a fight added for this plan, and a player who
  picks moves by the leader's better attacking stat. Healing got faster since doc
  109, so compare rows here with each other and not with its table. Belly, traps
  and corridors are not modeled.

**Not measured:** Zygarde as a partner, a party of several players, and whole
ordinary dungeons.

### §5.3 The Pit, as built

The same simulator, now with the game's own rules for the change
(`abilityFormeAt`, `reformStats`), 126 runs a row: three partners, 42 seeds.

| Leader | Mean floor | Best tenth from | Deepest | Past floor 100 | Against the plain leader |
|---|---|---|---|---|---|
| Zygarde | 63.4 ± 1.4 | 74 | 91 | 0% | |
| Zygarde with a Power Band | 67.0 ± 1.4 | 79 | 90 | 0% | +3.5 ± 1.6 |
| **Zygarde, turns Complete** | **67.7 ± 1.4** | **79** | **85** | **0%** | **+4.2 ± 1.2** |

- **It passes:** the limit of §8 is less than 10 floors. The plan had +4.5 ± 1.7.
- It was Complete on about 15 floors of a run, and it is worth about as much as a
  Power Band.
- To run it again: `PIT_SIM_WEIGHS_STATS=1 PIT_SIM_LEADERS=Zygarde
  PIT_SIM_SEEDS=42 pnpm sim:pit-formes`. The first variable is the player of §5.2,
  who picks moves by the better attacking stat.

### §5.4 The Mega in the Pit, as built

The same simulator and player, 126 runs a row, with the built rules: the leader
turns Complete, and the next turn of the fight it takes its Mega (`megaOffer`),
which costs the turn.

| Leader | Mean floor | Best tenth from | Deepest | Past floor 100 | Against the plain leader |
|---|---|---|---|---|---|
| Zygarde | 63.4 ± 1.4 | 74 | 91 | 0% | |
| Zygarde, turns Complete | 67.7 ± 1.4 | 79 | 85 | 0% | +4.2 ± 1.2 |
| **Mega Zygarde, once it is Complete** | **87.9 ± 1.8** | **100** | **118** | **6%** | **+24.5 ± 2.0** |
| **Mega Zygarde from the first floor** | **93.2 ± 1.9** | **104** | **121** | **13%** | **+29.8 ± 2.0** |
| The same with 180 Sp. Atk, once it is Complete | 82.5 ± 2.0 | 96 | 111 | 3% | +19.0 ± 2.2 |
| The same with 180 Sp. Atk, from the first floor | 81.7 ± 2.0 | 96 | 113 | 2% | +18.3 ± 2.3 |
| _Rayquaza_ | 82.1 ± 1.9 | 99 | 103 | 1% | |
| _Mega Rayquaza from the first floor_ | 97.6 ± 1.4 | 106 | 120 | 15% | +15.5 ± 2.0 |
| _Mega Rayquaza from the first floor, as it levels today_ | 86.0 ± 1.6 | 100 | 103 | 1% | +3.9 ± 2.0 |

- **It passes the rule of §8.** From the first floor Mega Zygarde ends 4.4 ± 2.3
  floors short of Mega Rayquaza, in the same measurement.
- **The way a player gets it is nearly as strong.** It took its Mega on floor 31 on
  average, and in every run. §5.2 had 76.4 for that row, with a change that was only
  modeled.
- **One thing the rule did not see.** The simulator gives every Mega its full numbers
  at every level. The game does not: a Mega that gains a level grows as its plain
  species (`applyLevelUpsWithSummary`), so one that Mega Evolves at level 5 is hardly
  stronger than its plain self at level 60. The last row is Mega Rayquaza with that.
  Against it, Mega Zygarde from the first floor is 7.2 ± 2.5 floors **deeper**, and
  once it is Complete about level (+1.9 ± 2.4).
- **Why Mega Zygarde does not do the same:** it has twice its species' base HP. With
  the plain growth, taking the stone off would leave it with less HP than it came
  with.
- **So 180 was measured too.** It ends 4.3 ± 2.6 floors short of Mega Rayquaza as it
  levels today, and 15.8 ± 2.4 short of the full one. Which number ships is the
  owner's to say. The game has 216.

To run it again: `PIT_SIM_WEIGHS_STATS=1 PIT_SIM_LEADERS=Zygarde,Rayquaza
PIT_SIM_SEEDS=42 pnpm sim:pit-formes`, and `PIT_SIM_MEGA_ZYGARDE_SPA=180` for the
rows with 180.

## §6 Other modes

| | What happens |
|---|---|
| **Daily Descent** | A player's own Zygarde can go in as a copy, and would turn Complete. Held items stay home, so there is no Mega. **The ability waits for the next floor generator there,** so that everyone on one day's list plays by the same rules (doc 87 §4.3) |
| **Weekly Trial** | No change. None of the preset teams has a Zygarde |
| **Weekly raid** | Zygarde is not in the rotation. A player's own works as anywhere |
| **The Pit** | Works. Floors, guardians and prizes stay the same |
| **Colosseum** | No change. Its fights have no form changes of this kind |
| **Dojo bouts** | Works, as Megas and the other abilities do |
| **Floors, rescue codes** | No change |
| **Saves** | No new version. It stays "Zygarde" in the save |
| **Town (Zosma)** | No update. The word it would send, "Mega", is known there |
| **Teammates on an old version** | They see the plain Zygarde until they reload |

## §7 Traps found in the code

1. **The Zygardite would drop at once.** The boss drop reads every row of
   `HELD_FORMES`, and its switch is already on. The new row needs a switch of its
   own, and so does its place in the wiki. _Done: `BALANCE.zygardeMega`._
2. **Mega from Complete would count HP twice.** `megaEvolveLeader` works out the
   change from the plain species. A Complete Zygarde at level 50 would get 391 HP,
   not 283. It has to start from the form the body is in. _Done._
3. **The stone generator would put the Zygardite on the Mega counter** for 3,000
   Poké, and in the best deposit boxes, as soon as the game knows the Mega. It has
   to skip it, and the item has to be marked as doc 109's are (`formeFor`).
   _Done: `megaFormes` does not list it, `bossMegaFormes` does._
4. **The town's form key must not get a new word.** `TOWN_FORMES` is made from
   `HELD_FORMES`, and the town server refuses any word there that it does not know.
   The Zygardite goes in the Megas' key. _Done._
5. **The table of ability forms has one species for each ability.** Power Construct
   needs two: the 50% and the 10% form. _Done in step 2: one row for each species._
6. **A teammate's copy assumes that a change of form keeps the HP**
   (`reformMirror`). Zygarde is the first for which that is wrong. _Done in step 2._
7. **Let in this one Mega by name,** not everything marked "Future". There are 49
   of those. _Done._
8. **There are two drawings of each form** on our server. The right ones are
   `0718/0002` and `0718/0005`, not `0006` and `0007`. _Done, and held by a test._

## §8 Build steps

S is one small pull request with its tests, M is one of ordinary size.

| # | Step | Where | What | Size | Needs |
|---|---|---|---|---|---|
| 1 | `zygarde-item-lists` | pmd-shared, then server | The Zygardite in the lists of known items. No migration, no new route | S | the owner's answers |
| 2 | `zygarde-complete` | game | Power Construct (§3.1 to §3.3) for both forms, in a party too, the 999 limit, the words in three languages, the wiki. Switched off | M | the owner's answers |
| 3 | `zygarde-mega` | game | The Mega, the Zygardite as an item, the menu row and the hint (§3.4). No way to get it | M | 1, 2 |
| 4 | `zygarde-pit-measure` | game | The simulator plays both forms with the built rules, and the numbers come into this document | S | 3 |
| 5 | `zygardite-drop` | game | The drop and its wiki page, behind its own switch | S | 3 |
| 6 | `zygarde-art` | asset host | The icon of §10 | S | nothing |

**The order to go live:**

1. The pmd-shared lists, then the server with them. Without that the server flags
   every save with a Zygardite as having an unknown item.
2. The game, with both switches off.
3. The Pit measurement (step 4).
4. Complete Zygarde on. In the Daily Descent it starts with the next floor
   generator.
5. The Zygardite drop on.

**Nothing can be earned before the Pit is measured.** Step 4 runs the rows of §5.2
with the built forms, at least 60 runs a row. Both switches stay off until:

- Complete gains less than 10 floors on plain Zygarde, and
- Mega from the first floor does not get deeper than Mega Rayquaza on average, in
  the same measurement.

If the Mega fails, it is measured again with 180 Sp. Atk, and the owner is asked.

**To turn Complete Zygarde on:** set `BALANCE.zygardeComplete.enabled`. Look at
`seededGenerator` beside it first: it has to be the generator after the one that is
live, or the Daily Descent would change in the middle of a day. While the switch is
off, `zygarde-complete.spec.ts` fails when the two drift apart.

**To turn the Zygardite on:** set `BALANCE.zygardeMega.dropsEnabled`, after Complete
Zygarde and after a server that knows the item.

**Tests that matter most:**

- Changing there and back a hundred times gives the same HP, also at 999.
- A Complete Zygarde in a party of two shows the same HP on both screens, after a
  hit, a leader switch, a reload and the stairs.
- Mega from Complete at level 50 has 283 HP, and the stone coming off gives back
  the plain form's numbers.
- The Mega counter, the boxes, the market and the board's prizes are the same
  before and after.
- `combat-replay.golden.spec.ts` and `floor-purity.spec.ts` stay as they are.

## §9 Questions for the owner

| # | Question | Recommendation | Why | The other way |
|---|---|---|---|---|
| Q1 | Can every Zygarde turn Complete, the ones players own today too? | **Yes** | It is what players ask for, and it gains only about 5 floors in the Pit | An item that has to be found first |
| Q2 | Does it stay Complete until the end of the floor, with the same share of HP? | **Yes** | Like the game's other abilities, and nobody can heal for free by changing | Until the end of the run. About 1 floor deeper |
| Q3 | Can only a Complete Zygarde Mega Evolve, and then for the rest of the run? | **Yes** | As in Legends: Z-A, and it is part of the price | From the 50% form too. Up to 16 floors deeper |
| Q4 | Does the Zygardite come only from Zygarde's boss, 10% a win and certain by the tenth? | **Yes** | The same rule as the Primal orbs | On the Mega counter for 3,000 Poké |
| Q5 | Does Mega Zygarde keep its full 216 Sp. Atk? | **Yes**, if the Pit confirms it | It hits hardest of all, but does not get deeper than Mega Rayquaza | 180. About 5 to 10 floors less |

## §10 Art

Nothing was uploaded or generated. Sprites for the 10%, Complete and Mega forms are
on our server, plain and shiny, with the walking, attacking, hurt and sleeping
poses.

**Missing on our server:**

| What | File | What happens without it |
|---|---|---|
| **Icon of the Zygardite** | `item/Mega_Zygardite.None.png`, 16×16 like the other stones | Has to be drawn. Until then another stone's icon stands in |
| Shiny portrait of the Mega | `portraits/0718/0005_0001/` | SpriteCollab has none either. The plain one shows |
| Other faces of Complete and Mega | `portraits/0718/0002/`, `0005/` | Only the normal face exists, in SpriteCollab too. It shows for every mood |
| A few attack poses | Complete lacks RearUp and SpAttack, the Mega lacks RearUp and Emit | SpriteCollab has none either. Another pose plays |

## Open items

- none (built, in a pull request to pmd-shared, the server needs it before the drop is on: `zygarde-item-lists`)
- none (built and switched off, turning it on is the owner's: `zygarde-complete`)
- none (built, and out of reach while both switches are off: `zygarde-mega`)
- none (measured, §5.4, whether 216 Sp. Atk stays is the owner's: `zygarde-pit-measure`)
- none (built and switched off, turning it on is the owner's: `zygardite-drop`)
- none (the Zygardite's icon is to be drawn, §10, and is on `PENDING_UPLOAD`: `zygarde-art`)
- none (found here, a live rule the owner has to weigh, §5.4: every other Mega and both Primals gain levels as their plain species)
