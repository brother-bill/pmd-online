# 109. Held-item forms: Primal Kyogre and Groudon, Origin Dialga, Palkia and Giratina

_Provenance: **a plan, nothing built. The places and odds in §3 wait for the
owner** (§9). The owner approved the five forms and how each one changes on
2026-12-26, and asked on 2026-12-29 for this plan, with a plain answer on
whether they fit the next release. Everything else here is the proposal of an
automated job (fleet job 12376). The code was read at pmd-online `99c56f872`.
The numbers in §6 were measured on it with the wiki's damage calculator. The
forms and their art come from
[the variant scan](../variant-scan-2026-12.md), sections 7 and 10._

## §1 The answer

**Yes for Primal Kyogre and Primal Groudon: they are small enough for the next
release, and they should go first.** Origin Dialga, Palkia and Giratina should
come in the release after.

- **Why the Primals first.** They change the way a Mega does, and the game
  already has all of that: the menu row, the party messages, reloads, switching
  leader, and ending when the item comes off. New are two abilities, two items
  and the drop.
- **Why the Origin forms wait.** They change by themselves while the item is
  held. No form does that today, so that rule has to be built. It is the same
  rule Arceus's Plates will use.

**How much it affects the game: little.**

| | Effect |
|---|---|
| Players without one of the five Pokémon | None |
| Today's daily and weekly dungeons | None (§7) |
| Floors, shops, the board, rescue codes | None (§7) |
| Saves | No new save version (§5) |
| Server | One small update of its item lists, before the game (§5) |
| Balance | Primal Groudon becomes very strong. The other four stay close to what a Mega does (§6) |

## §2 How each form works

| Form | Item | How it changes | What changes |
|---|---|---|---|
| Primal Kyogre | Blue Orb | The leader picks it in the menu and it costs the turn, like Mega Evolve | Stronger. Fire-type moves fail while it rains |
| Primal Groudon | Red Orb | The same | Stronger, and Ground/Fire in place of Ground. Water-type moves fail in the sun |
| Origin Dialga | Adamant Crystal | By itself, while it holds the item | Attack 20 lower, Special Defense 20 higher |
| Origin Palkia | Lustrous Globe | The same | Attack 20 lower, Speed 20 higher |
| Origin Giratina | Griseous Core | The same | Attack and Special Attack 20 higher, both defenses 20 lower. Levitate in place of Pressure |

- **A Primal** lasts for the rest of the run, also after a leader switch, and
  ends when the orb comes off. Those are the Mega's rules.
- **An Origin form** needs no menu and no turn. It works for the leader and for
  partners, and ends when the item is taken away.
- **The bosses do not change.** Kyogre in Stormy Sea stays the Kyogre it is.
- **Some players already have an Origin Pokémon,** from Minecraft or as a gift.
  It is stored as "Dialga-Origin", is always in that form and needs no item.
  That stays as it is.

## §3 Where the items come from (for the owner)

Each item comes from its own Pokémon's boss, in the dungeon where that Pokémon
can also be recruited.

| Item | Boss | Dungeon | Floors before the boss | Boss level |
|---|---|---|---|---|
| Blue Orb | Kyogre | Stormy Sea (18th) | 17 | 24 |
| Red Orb | Groudon | Magma Cavern (19th) | 22 | 25 |
| Adamant Crystal | Dialga | Temporal Tower (26th) | 23 | 32 |
| Lustrous Globe | Palkia | Spacial Rift (27th) | 23 | 33 |
| Griseous Core | Giratina | World Abyss (30th) | 24 | 36 |

**The odds.** The same for all five, for each win after the first clear:

| | Chance per win | Certain by win | Wins needed on average | Half the players have it by win |
|---|---|---|---|---|
| Rarer | 5% | 20 | 12.8 | 14 |
| **Recommended** | **10%** | **10** | **6.5** | **7** |
| More common | 20% | 5 | 3.4 | 4 |

- **To compare:** the boss itself asks to join on 20% of those same wins, and up
  to 35% with rank and a Friend Bow. So a player hunting Kyogre often finds the
  orb on the way.
- **Why "certain by win 10":** without it, 12% of players would still have
  nothing after 20 wins.
- **Time, roughly:** doc 107 puts a 20-floor raid at about 50 minutes. By that
  measure one of these runs is 40 to 60 minutes, and an item is about four to six
  and a half hours. Teams far above the dungeon's level will be faster.

**The rules around it:**

- **Not on the first clear.** A plain boss cannot join then, so the item would
  have nobody to hold it.
- **One each.** While a player has the item in the bag, in storage or on a
  Pokémon, that boss does not drop a second one. If it is gone, it can drop
  again.
- **In a party** everybody shares the roll. Whoever does not have the item yet
  gets one. The count to win 10 is each player's own.
- **It cannot be lost by accident.** A lone item in the bag is lost today when
  the team falls. These five would be spared, and foes could not steal them or
  knock them off. The main series protects them from that too.
- **Nowhere else.** Not in shops, on floors, in boxes, on the board, in the
  weekly raid or as a Pit prize. Not tradeable, on the market or between players.

## §4 The rule, made to be used again

One table, `HELD_FORMES`, with one row for each form:

| Column | Example 1 | Example 2 |
|---|---|---|
| The item | `blue_orb` | `adamant_crystal` |
| Whose it is | Kyogre | Dialga |
| The form | Kyogre-Primal | Dialga-Origin |
| How it changes | `action` (menu, one turn) | `held` (by itself) |

- **`action` rows join the Mega path** (`pmd-mega.ts`: `megaEligibility`,
  `megaEvolveLeader`, `endMegaIfStoneGone`). That path reads only forms named
  "Mega" today.
- **`held` rows use the path of forms that change mid-floor**
  (`battle-formes.ts`, the engine's `changeForme`). They are read when a body is
  built and whenever its held item changes.
- **Later forms are rows.** Arceus's 17 Plates, Silvally's 17 Memories,
  Genesect's 4 Drives, Ogerpon's 3 masks, and the Rusted Sword and Shield are
  all `held`. One lookup has to grow for them: `pairForSpecies` returns one pair
  for a species, and Arceus needs 17.

**Three traps found in the code:**

1. **The orbs must not be marked as Mega Stones** (`megaStone`). Everything with
   that mark is sold at the Mega counter for 3,000 Poké and can come out of the
   best deposit boxes. They need a mark of their own.
2. **A held item is tradeable by default,** on the market and between players,
   and market items are also what the board pays out. The five must be left out
   of all three lists. A new row there would also change what every notice on the
   daily board pays.
3. **Dialga has a sprite named "Primal"** (`0483/0002`), which is Explorers of
   Sky's boss and not one of these forms. The art must be picked by form number,
   never by the word.

## §5 What each one needs

| | Primal Kyogre | Primal Groudon | Origin Dialga | Origin Palkia | Origin Giratina |
|---|---|---|---|---|---|
| **Sprite and portrait, plain and shiny** | On our server, complete | The same | On our server. Two attack poses missing | Three attack poses missing | One attack pose missing |
| **Item icon** | To be drawn | To be drawn | To be drawn | To be drawn | To be drawn |
| **Ability** | Primordial Sea: **new** | Desolate Land: **new** | Pressure: built | Pressure: built | Levitate: built |
| **Rule** | Mega path | Mega path | **New** | **New** | **New** |
| **Item's own bonus** | None | None | Steel and Dragon moves 20% stronger: **new** | Water and Dragon, the same | Ghost and Dragon, the same |
| **Size** | with Groudon: M | | all three: M | | |

- **Missing poses.** Dialga lacks Scratch and Shoot, Palkia those and RearUp,
  and Giratina SpAttack. A move that asks for one plays another pose.
- **Icons.** I found no art for the five items on our server. Plain red and blue
  orb icons exist, but the Wonder, Cleanse and All-Mach Orbs already use them.
- **The two abilities.** Kyogre already brings rain to a floor and Groudon sun.
  New is only that damaging Fire moves fail in Primal Kyogre's rain, and Water
  moves in Primal Groudon's sun. That holds for **both sides**, so a Fire-type
  partner beside Primal Kyogre cannot attack with its own type. The ability's
  text has to say so. It can follow Delta Stream, which needs no new party
  message.
- **Generator version: stays 22.** Nothing on a floor moves. The drop uses its
  own roll from the run's seed, as the boss's offer to join does.
- **Save: no new version.** The Pokémon stays "Kyogre" in the save and holds an
  item, as today. The count to win 10 fits into the save's existing yes/no marks
  (`storyFlags`).
- **Server.** Its list of known items comes from the game. Without the update it
  accepts the save, but flags it for review as having an unknown item. So the
  lists go live first, then the game. No migration and no new route.
- **Town server.** Nothing for the first release. It only passes on the town
  looks it knows (Mega, Mega-X, Mega-Y), so strangers in Zosma would see plain
  Kyogre. Showing the forms in town is a small step of its own (§8).
- **Teammates on an old version** see the plain form until they reload.

## §6 Balance

One hit against each of the 229 species that live in the last 20 dungeons,
everybody at level 50, with attacks of similar power, in the weather the
Pokémon brings itself.

- **Deals:** the share of the target's HP that its best hit takes. A knockout
  counts as 100%.
- **Takes:** the share of its own HP that their best hit of their own type
  takes.

| | Deals, before → after | Change | Takes, before → after | Change |
|---|---|---|---|---|
| Primal Kyogre | 86% → 91% | +5% | 35% → 34% | -2% |
| **Primal Groudon** | **71% → 95%** | **+34%** | **34% → 30%** | **-12%** |
| Origin Dialga | 74% → 72% | -2% | 28% → 26% | -7% |
| Origin Palkia | 77% → 76% | -1% | 36% → 36% | 0% |
| Origin Giratina | 56% → 65% | +15% | 23% → 26% | +14% |
| _Mega Rayquaza_ | 76% → 85% | +11% | 40% → 34% | -16% |
| _Mega Metagross_ | 66% → 81% | +23% | 35% → 30% | -15% |
| _Mega Mewtwo Y_ | 71% → 82% | +15% | 39% → 44% | +12% |
| _Mega Salamence_ | 67% → 71% | +5% | 43% → 37% | -13% |

At levels 30 and 100 the changes are within about one point of these.

- **Primal Groudon is the one to know about.** It gains more damage than any of
  the four Megas measured, because it becomes part Fire and brings its own sun.
  It nearly knocks out an average late foe in one hit.
- **Primal Kyogre gains little,** since in rain it already nearly does that.
- **Origin Dialga and Palkia are weaker attackers than before** without the
  item's own bonus, and a Special Band would serve them better. With the main
  series' 20% bonus they deal 12% and 11% more than the plain form, and Giratina
  33% more. I recommend the bonus (Q4).
- **Mind the held slot.** Whoever holds an orb holds no band, scarf or Specs.

**Not measured:** whole runs, bosses, and how deep a team gets in the Pit. The
Pit takes a team's own held items along, so Primal Groudon will help there. That
should be measured before the switch is turned on.

## §7 Daily and weekly dungeons

**None of this changes a running daily or weekly dungeon.**

| | Why nothing changes |
|---|---|
| **Daily Descent** | Teams are copies without held items, and the bag is a fixed kit. No orb can get in |
| **Weekly Trial** | The team and bag are the week's own. None of the eight teams has one of the five Pokémon |
| **Their floors** | Same generator version, so the same floors, items and foes |
| **Their rankings** | Nobody gets a new advantage, in the middle of a week or later |
| **Daily board and Trial rewards** | The same, as long as the five stay off the market list (§4, trap 2) |
| **Rescue codes** | Stay valid |
| **The Pit of the day** | Same order and same floors. The forms work in it (§6) |
| **Weekly raid** | Same boss and same prize. The forms work in it, as Megas do |
| **Colosseum** | Copies take no held items along. No change |
| **Dojo bouts** | Wherever a Mega is allowed, a Primal is too |

A release that raises the generator version for another reason follows its own
rule (doc 87 §4.3). This work never needs one.

## §8 Build steps

S is one small pull request with its tests, M is one of ordinary size.

| Step | What | Size | Needs |
|---|---|---|---|
| `primal-abilities` | Primordial Sea and Desolate Land, solo and in a party | S | |
| `primal-forms` | The table of §4 with its two `action` rows, the Blue and Red Orb with icons, the art, the words in three languages. No way to get them yet | M | `primal-abilities` |
| `forme-item-lists` | The server's item lists, live before the game | S | `primal-forms` |
| `forme-item-drop` | §3 for the two orbs, the wiki, the Pit measurement, and a switch | M | `forme-item-lists`, **the owner's answers** |
| **First release ends here** | | | |
| `origin-forms` | The `held` rule, three items with icons, their lists and drops, the 20% bonus | M | `forme-item-drop` |
| `forms-in-town` | Primal and Origin looks in town, town server first | S | `origin-forms` |

**What could still push it out of the next release:** the two icons, and the
server update, which has to be live first. If the release cannot wait, the first
two steps can ship alone. Nobody can get an orb until the drop is on.

**Tests that matter most:**

- `combat-replay.golden.spec.ts` and `floor-purity.spec.ts` stay as they are.
- The market list, the board's reward pools, the Mega counter and the deposit
  boxes are the same before and after.
- A Primal Groudon in a party of two shows the same types and HP on both
  screens, after a leader switch, a reload and the orb coming off.
- Ten wins without a drop always give one on the tenth, also with a reload
  between the win and the reward.

## §9 Questions for the owner

| # | Question | Recommendation | The other way |
|---|---|---|---|
| Q1 | Are the places right: each item from its own Pokémon's boss, and nowhere else? | **Yes.** It is easy to explain, and the hunt for the Pokémon and its item is one hunt | Also from the weekly raid in the weeks it has that boss |
| Q2 | Which odds? | **10% for each win after the first clear, certain by the tenth** | 5% and the twentieth, or 20% and the fifth |
| Q3 | May Primal Groudon be as strong as in the main series? | **Yes.** It is one Pokémon, after a long hunt, without a band. The Pit is measured first | Give it a smaller bonus than the main series does |
| Q4 | Do the three Origin items also make two types of moves 20% stronger? | **Yes,** as in the main series. Without it, Dialga and Palkia gain nothing worth holding | Only the change of form |
| Q5 | Primals in the next release, Origin forms in the one after? | **Yes** | All five together, in the later one |

Only Q1 and Q2 hold up the first release. Q3 can be answered after the Pit
measurement.

## Open items

- none (the six steps of §8 are proposed as tickets by the run that wrote this
  plan; `forme-item-drop` and `origin-forms` wait for the answers to §9)
