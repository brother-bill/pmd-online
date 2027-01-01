# 109. Held-item forms: Primal Kyogre and Groudon, Origin Dialga, Palkia and Giratina

_Provenance: planned by fleet job 12376 and built whole by fleet job 12441 on
2026-12-29, the day the owner answered §9: all five forms at once, each item
from its own Pokémon's boss, the odds of §3, the main series' stats, types and
abilities, and the 20% bonus. **The drops are on since 2026-12-29** (the owner;
`BALANCE.formeItems.dropsEnabled`), and need the server that knows the five items. The plan's
numbers in §6 were measured at pmd-online `99c56f872` with the wiki's damage
calculator, the Pit's with `pnpm sim:pit-formes`. The forms and their art come
from [the variant scan](../variant-scan-2026-12.md), sections 7 and 10. Ogerpon's three
masks (§11) were added on 2027-01-01 by fleet job 12682, their drops off, and the
Rusted Sword and Shield (§12) the same day by fleet job 12768, their drops off too._

## §1 The answer

_The plan's answer. The owner took all five together (§9)._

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
- **In town too.** A leader holding its item walks the town in the form, the
  Primal as well as the Origin one, as a Mega does.
- **The bosses do not change.** Kyogre in Stormy Sea stays the Kyogre it is.
- **Some players already have an Origin Pokémon,** from Minecraft or as a gift.
  It is stored as "Dialga-Origin", is always in that form and needs no item.
  That stays as it is.

## §3 Where the items come from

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
- **How it is counted.** The wins without a drop are story flags named by the
  run, so a reload never counts a win twice, and they go when the item comes
  (`forme-item-drop.ts`).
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
  all `held`. The lookups take several forms for one species since Ogerpon's
  masks (§11: `pairsForSpecies`, and `formeItemsOfBoss` for the drop), so Arceus's
  17 need no more.

**As built:** `HELD_FORMES` in `held-formes.ts`. The registry row of an item
carries `formeFor`, which is what keeps it off every shelf, floor, box, market
and trade, and off a foe's hands. The `held` rule sits in `entryFormeSpecies`,
the one answer to "which forme is this Pokémon in", so the dungeon, the town and
every menu agree; `TurnEngine.applyHeldForme` follows the hand in between.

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

**A fourth, found while building:** the damage roll types a Mega by its own
species, not by the Mega. Mega Charizard X still attacks and takes hits as a
Fire/Flying Charizard. Primal Groudon would have missed its Fire half the same
way, so the roll now reads a Primal's own types (`strikeSpeciesOf`). The Megas
are left as they are, because the fix changes the strength of every Mega whose
types change (Open items).

## §5 What each one needs

| | Primal Kyogre | Primal Groudon | Origin Dialga | Origin Palkia | Origin Giratina |
|---|---|---|---|---|---|
| **Sprite and portrait, plain and shiny** | On our server, complete | The same | On our server. Two attack poses missing | Three attack poses missing | One attack pose missing |
| **Item icon** | Stand-in (§10) | Stand-in (§10) | Stand-in (§10) | Stand-in (§10) | Stand-in (§10) |
| **Ability** | Primordial Sea: new, built | Desolate Land: new, built | Pressure: built | Pressure: built | Levitate: built |
| **Rule** | Mega path | Mega path | **New** | **New** | **New** |
| **Item's own bonus** | None | None | Steel and Dragon moves 20% stronger: **new** | Water and Dragon, the same | Ghost and Dragon, the same |
| **Size** | with Groudon: M | | all three: M | | |

- **Missing poses.** Dialga lacks Scratch and Shoot, Palkia those and RearUp,
  and Giratina SpAttack. A move that asks for one plays another pose.
- **Icons.** There is no art for the five items on our server. §10 says what is
  needed and what stands in until then.
- **The two abilities.** Kyogre already brings rain to a floor and Groudon sun.
  New is only that damaging Fire moves fail in Primal Kyogre's rain, and Water
  moves in Primal Groudon's sun. That holds for **both sides**, so a Fire-type
  partner beside Primal Kyogre cannot attack with its own type. The ability's
  text says so. Unlike the main series, another weather can still replace the
  rain or sun, and those moves work again under it.
- **Generator version: stays 22.** Nothing on a floor moves. The drop uses its
  own roll from the run's seed, as the boss's offer to join does.
- **Save: no new version.** The Pokémon stays "Kyogre" in the save and holds an
  item, as today. The count to win 10 fits into the save's existing yes/no marks
  (`storyFlags`).
- **Server.** Its list of known items comes from the game. Without the update it
  accepts the save, but flags it for review as having an unknown item. So the
  lists go live first, then the game. No migration and no new route.
- **Town server.** The forms travel in a presence key of their own, `tf`. The
  Megas' key (`tm`) may never widen: an older game drops the whole player over a
  word it does not know there, and only drops a key it does not know. Until the
  town server has the new library, strangers in Zosma see the plain form.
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

### The Pit, before and after

`PIT_SIM_SEEDS=9 pnpm sim:pit-formes` (2026-12-29): each leader with three
partners on nine seeds, 27 runs a row, the same floors in every row of a leader,
rest floors healed to full, and the leader's own sun or rain in the plain rows
too.

| Leader | Mean floor | Half get to | Best tenth from | Past floor 50 | Against the plain leader |
|---|---|---|---|---|---|
| Groudon | 55.5 | 50 | 66 | 48% | |
| Groudon with a Power Band | 62.3 | 63 | 71 | 81% | +6.8 ± 2.7 |
| **Primal Groudon** | **79.0** | **78** | **92** | **100%** | **+23.5 ± 5.1** |
| Kyogre | 68.3 | 69 | 87 | 78% | |
| Kyogre with a Special Band | 69.0 | 70 | 87 | 81% | +0.7 ± 3.3 |
| Primal Kyogre | 73.9 | 70 | 89 | 89% | +5.6 ± 3.0 |
| Dialga | 53.7 | 50 | 86 | 26% | |
| Origin Dialga | 47.6 | 48 | 56 | 19% | -6.1 ± 5.7 |
| Palkia | 55.7 | 50 | 77 | 41% | |
| Origin Palkia | 52.8 | 49 | 71 | 33% | -2.9 ± 5.4 |
| Giratina | 56.5 | 50 | 71 | 44% | |
| Origin Giratina | 65.4 | 66 | 77 | 85% | +8.9 ± 4.8 |
| _Rayquaza_ | 72.3 | 72 | 79 | 100% | |
| _Mega Rayquaza_ | 78.7 | 78 | 85 | 100% | +6.4 ± 2.0 |
| _Mewtwo_ | 57.1 | 55 | 69 | 81% | |
| _Mega Mewtwo Y_ | 66.3 | 68 | 73 | 100% | +9.2 ± 3.0 |

- **Primal Groudon gains about 24 floors,** two and a half times what any Mega
  measured here gains. It ends where Mega Rayquaza already does (79), so it
  sets no new depth. No run of any row got past floor 100.
- **Origin Dialga and Palkia do not go deeper.** They trade 20 Attack for
  Special Defense or Speed, and the 20% does not win that back here. Dialga's
  row is just outside the margin and Palkia's inside it.
- The sim plays the leader by the game's own AI and models no belly, traps or
  corridors, so read the rows against each other and not as a promise of a depth.

**Not measured:** whole ordinary dungeons and bosses.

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

All six are built. `forme-item-lists` and the library half of `forms-in-town`
are one pmd-shared pull request, which has to be live on the server and the town
server before the switch goes on.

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

**The order to go live:** the pmd-shared pull request, then the server and the
town server, then the game, then `BALANCE.formeItems.dropsEnabled`. The game can
ship before the switch: nobody can get an item until it is on, and the wiki says
nothing of them.

**Tests that matter most:**

- `combat-replay.golden.spec.ts` and `floor-purity.spec.ts` stay as they are.
- The market list, the board's reward pools, the Mega counter and the deposit
  boxes are the same before and after.
- A Primal Groudon in a party of two shows the same types and HP on both
  screens, after a leader switch, a reload and the orb coming off.
- Ten wins without a drop always give one on the tenth, also with a reload
  between the win and the reward.

## §9 Questions for the owner

Answered on 2026-12-29: yes to Q1 and Q4, 10% and the tenth win for Q2, the main
series' own numbers for Q3 with the Pit measured (§6), and all five at once in
place of Q5's two releases.

| # | Question | Recommendation | The other way |
|---|---|---|---|
| Q1 | Are the places right: each item from its own Pokémon's boss, and nowhere else? | **Yes.** It is easy to explain, and the hunt for the Pokémon and its item is one hunt | Also from the weekly raid in the weeks it has that boss |
| Q2 | Which odds? | **10% for each win after the first clear, certain by the tenth** | 5% and the twentieth, or 20% and the fifth |
| Q3 | May Primal Groudon be as strong as in the main series? | **Yes.** It is one Pokémon, after a long hunt, without a band. The Pit is measured first | Give it a smaller bonus than the main series does |
| Q4 | Do the three Origin items also make two types of moves 20% stronger? | **Yes,** as in the main series. Without it, Dialga and Palkia gain nothing worth holding | Only the change of form |
| Q5 | Primals in the next release, Origin forms in the one after? | **Yes** | All five together, in the later one |

## §10 The icons still to be drawn

Nothing was generated. Each item shows an existing icon from our server until its
own is drawn: a 16×16 PNG in `item/`, named as below, on a transparent ground in
the style of the other items. Then the row's `texture` in `item-registry.ts`
changes to the new name.

| Item | File needed | What it is in the main series | Stand-in now |
|---|---|---|---|
| Blue Orb | `Blue_Orb.None.png` | A deep blue sphere with the α sign, glowing | `Orb_Blue`, also the Wonder and Cleanse Orbs' |
| Red Orb | `Red_Orb.None.png` | A deep red sphere with the ω sign, glowing | `Orb_Red`, also the All-Mach Orb's |
| Adamant Crystal | `Adamant_Crystal.None.png` | A large, pale blue cut diamond | `Crystal_Blue` |
| Lustrous Globe | `Lustrous_Globe.None.png` | A large, pale pink pearl | `Crystal_Pink`, also an exclusive item's |
| Griseous Core | `Griseous_Core.None.png` | A large, rough golden crystal | `Stone_Gold` |

## §11 Ogerpon's three masks

Players asked for them, and the owner said yes on 2026-12-31. Built with the
`held` rule of §4. **The drops are off** (`BALANCE.ogerponMasks.dropsEnabled`), a
switch of their own: while it is off her boss gives none, and the wiki and the
item pages do not name them.

| Mask | Type | Ability | Ivy Cudgel |
|---|---|---|---|
| None | Grass | Defiant | Grass |
| Wellspring Mask | Grass/Water | Water Absorb | Water |
| Hearthflame Mask | Grass/Fire | Mold Breaker | Fire |
| Cornerstone Mask | Grass/Rock | Sturdy | Rock |

- **Her stats do not change,** so neither does her HP. There are no Terastal forms.
- **All her moves are 20% stronger with any of the three.** The damage calculator
  has this rule already, for an Ogerpon in the form who holds that mask, and the
  game only names the item to it (`formeItemOf`). So it counts once; a test holds
  the ratio. The regular attack is not a move and stays as it is, and so does
  damage that is a share of HP, as with every damage bonus.
- **Ivy Cudgel's type** is `moveTypes` in the mask's row. Every screen that shows
  a move of one Pokémon shows it, in the picture, the color and the row's name for
  a screen reader: the move cards, the queued move's ring, the dungeon menu (the
  leader's and a partner's moves, Link moves, the PP picker, and the box under
  them), the town menu, the Team page's Info, the relearner, the Pit's tutor and
  move picker, the "forget a move" question, and the Colosseum's move card. They
  ask `userMoveDetails(move, user)`, where `user` is the Pokémon and its form now
  (`bodyMoveUser` for a dungeon body, `entryMoveUser` for a saved one), so a later
  row with `moveTypes` needs nothing more. Aura Wheel goes by the same lookup,
  and so do Raging Bull (the Tauros breed) and Revelation Dance (the user's first
  type). On a dungeon floor the move cards, the ground menu's move pages and the
  queued-move ring show the type the next strike would have instead
  (`liveMoveUser`, over `strikeMoveType`): Weather Ball has the sky's, Terrain
  Pulse the terrain's. A question that outlasts the floor (learn this move, forget
  that one) keeps to what the Pokémon alone decides. A
  TM, the wiki's move list and a shop's shelf are about no one Pokémon and show
  the move's own type.
- **Its hit effect** is the mask's too. Neither Ivy Cudgel nor Aura Wheel has a
  picture of its own, so each draws its type's effect, and `userMoveEffect(move,
  user)` picks it: water, embers or rocks for a mask, and a dark burst with no
  lightning bolt for Hangry Mode. In a strike it goes by the type the strike has
  (`strikeUser`, over `strikeMoveType`), so the same holds for Revelation Dance,
  Terrain Pulse, and a move an ability or Ion Deluge retypes. Raging Bull goes by
  Tauros' breed, and Weather Ball plays its one sheet for the sky. The attacker
  sends the effect with its strike, so every player in a party sees the same one.
- **In the Colosseum** a mask that is only held does nothing. A fighter stored in a
  mask's form has that type on its card, in its strikes and their effect, and in
  the count behind the Tera Shard (`teraTypeFor`).
- **An Ogerpon stored as a mask's form,** from another game, is always in it.

**Getting them.** §3's rules and odds: only from her own boss in Uproar Forest
(102nd), 10% for each win after the first clear, certain by the tenth. New here:

- One mask at a time, always one the player does not have, each as likely.
- After a mask the count starts again, so all three take 30 wins at the most and
  about 20 on average.
- With all three, nothing more drops. A mask that is gone can come again.
- In a party the roll is shared, and each player gets a mask they lack, so two
  players can get different ones.
- A run that is settled twice (a reload at the results) gives one mask and counts
  once. That now goes by the run's own entry in the item ledger, for the five
  older items too.

**The story** has masks as props in Act 4 and its own key items by these names.
Those are other records (`story-key-items.config.ts`), and nothing there changed.

**In a party.** The other players' games now take the ability with the form, and
take both at once when the mask goes on or off. Before, they took the types a
moment later and the ability only with the owner's next attack, so foes hit an
Ogerpon in the Wellspring Mask as if Water Absorb were not there. Origin
Giratina's Levitate had the same delay.

**Server.** Its item lists need the three ids, and the town server's `tf` three
more words: `Wellspring`, `Hearthflame`, `Cornerstone`. `tf` may grow: an older
game reads a word it does not know as none, and an older town server drops that
one field. The order is §8's: the pmd-shared pull request, the server and the
town server, the game, then the switch.

**Art.** Every sprite and portrait file the three forms use is on our server,
plain and shiny (768 files asked for on 2027-01-01, all there). SpriteCollab also
has an `Appeal` pose for each that the server lacks, as it does for plain
Ogerpon; the one emote that uses it plays `Pose`, `Swing` or `Idle`.

**The icons do not exist yet, and there is no stand-in.** Nothing on the server
looks like a mask in the item style. Until the files are there a bag shows its
"?" and a mask on the floor shows as a missing picture. Once they are, they show
with no change to the game. Each is a 16×16 PNG in `item/`:

| File needed | What it is in the main series |
|---|---|
| `Wellspring_Mask.None.png` | A pale, sad face with closed eyes, in a blue hood shaped like a drop |
| `Hearthflame_Mask.None.png` | A fierce red face with fangs, and golden flames around the top |
| `Cornerstone_Mask.None.png` | A gray stone face with yellow eyes, tusks and bright blue at the sides |

**The Pit,** measured as in §6 (`PIT_SIM_LEADERS=Ogerpon PIT_SIM_SEEDS=9 pnpm
sim:pit-formes`, 2027-01-01, 27 runs a row, the same floors in every row):

| Leader | Mean floor | Half get to | Best tenth from | Past floor 50 | Against plain Ogerpon |
|---|---|---|---|---|---|
| Ogerpon | 52.9 | 50 | 62 | 37% | |
| Ogerpon with a Power Band | 62.7 | 64 | 72 | 89% | +9.8 ± 2.9 |
| Wellspring Mask | 57.4 | 60 | 66 | 67% | +4.6 ± 2.5 |
| Hearthflame Mask | 59.3 | 60 | 66 | 85% | +6.4 ± 2.4 |
| Cornerstone Mask | 61.5 | 62 | 68 | 93% | +8.6 ± 2.5 |

- **No mask takes her deeper than a Power Band does,** and a mask takes the band's
  place. Every one is a clear gain over nothing. No run got past floor 100.

## §12 The Rusted Sword and the Rusted Shield

A player asked for "the sword along with the mask", and the owner said yes on
2027-01-01, to follow the game's own strength. Built with the `held` rule of §4 by
fleet job 12768. **The drops are off** (`BALANCE.crownedFormes.dropsEnabled`), a
switch of their own: while it is off neither boss gives one, and the wiki and the
item pages do not name them.

| Form | Item | Boss | Dungeon | Type | Base stats that change |
|---|---|---|---|---|---|
| Crowned Zacian | Rusted Sword | Zacian | Howling Forest (81st) | Fairy, now Fairy/Steel | Attack 120 → 150, Speed 138 → 148 |
| Crowned Zamazenta | Rusted Shield | Zamazenta | Howling Forest Depths (82nd) | Fighting, now Fighting/Steel | Defense and Sp. Def 115 → 140, Speed 138 → 128 |

- **The ability stays:** Intrepid Sword and Dauntless Shield. Taking the item off
  and on again does not raise the stat a second time.
- **The items make no move stronger,** as in the main series.
- **Iron Head stays Iron Head.** In the main series it becomes Behemoth Blade or
  Behemoth Bash, with 100 power in place of 80. That is left out: Crowned Zacian is
  too strong already (below).
- **Getting them:** §3's rules and odds. One item a boss, 10% for each win after the
  first clear, certain by the tenth.
- **Throwing one or putting it down** works as with the orbs. If it is gone, the boss
  can drop it again.

### What the main series' stats do here

- **Attack and the defenses count in full.** A stat here is the base number plus 12
  at level 50, and twice the base number plus 20 at level 100. Damage goes by Attack
  against Defense, as in the main series. So 30 more Attack is 23% more damage, at
  either level, and 25 more Defense and Sp. Def is 16% less taken.
- **Speed does nothing for these two.** Everybody has one action a turn, whatever
  their Speed. So Zacian's 10 more is worth nothing and Zamazenta's 10 less costs
  nothing.
- **The Steel type is worth more than the stats.** It makes Steel moves 50% stronger
  and lets most types hit for less. Both learn Iron Head at level 33.
- **The ability works on every floor,** where the main series has it once a battle.
  A stage is smaller here: 30% more damage for Zacian, not 50%.

One hit, measured as in §6 but with attacks of 70 to 95 power and no weather, against
the 231 species of the last 20 dungeons, at level 50. Level 100 is within one point.

| | Deals | Knocks out in one hit | Takes |
|---|---|---|---|
| Zacian | 73% | 21% | 22% |
| **Crowned Zacian** | **85%** | **45%** | **19%** |
| Zamazenta | 56% | 7% | 21% |
| **Crowned Zamazenta** | **64%** | **11%** | **16%** |
| _Mega Rayquaza_ | 85% | 37% | 23% |
| _Primal Groudon_ | 84% | 42% | 24% |

### The Pit

126 runs a row, as in [doc 114](114-zygarde-complete-and-mega.md) §5.4: three
partners, 42 seeds, the same floors for every row of a leader, 2027-01-01. "±" is the
95% margin.

| Leader | Mean floor | Best tenth from | Deepest | Past floor 100 | Against the plain leader |
|---|---|---|---|---|---|
| Zacian | 73.5 ± 1.6 | 87 | 100 | 0% | |
| Zacian with a Power Band | 86.1 ± 1.7 | 97 | 105 | 2% | +12.6 ± 2.0 |
| **Crowned Zacian** | **102.8 ± 1.7** | **116** | **129** | **49%** | **+29.3 ± 2.0** |
| The same with 140 Attack | 98.9 ± 1.6 | 112 | 126 | 31% | +25.4 ± 1.8 |
| The same with 130 Attack | 94.8 ± 1.4 | 104 | 119 | 13% | +21.3 ± 1.7 |
| The same with 120 Attack, only the type | 89.6 ± 1.6 | 100 | 118 | 4% | +16.1 ± 1.8 |
| Zamazenta | 50.7 ± 0.6 | 54 | 66 | 0% | |
| Zamazenta with a Power Band | 57.7 ± 1.4 | 68 | 83 | 0% | +7.0 ± 1.5 |
| **Crowned Zamazenta** | **62.3 ± 1.7** | **77** | **89** | **0%** | **+11.6 ± 1.7** |
| _Rayquaza_ | 82.1 ± 1.9 | 99 | 103 | 1% | |
| _Mega Rayquaza, as it levels today_ | 86.0 ± 1.6 | 100 | 103 | 1% | +3.9 ± 2.0 |
| _Mega Rayquaza at its full strength_ | 97.6 ± 1.4 | 106 | 120 | 15% | +15.5 ± 2.0 |

- **Crowned Zamazenta fits.** It ends 24 floors short of Mega Rayquaza as it levels
  today, and 4.6 ± 1.8 deeper than with a Power Band.
- **Crowned Zacian does not fit.** It ends 16.8 ± 1.9 floors deeper than Mega Rayquaza
  as it levels today, and 5.2 ± 1.9 deeper than at its full strength. Half its runs
  pass floor 100. It fails the rule doc 114 §8 set for Mega Zygarde: not deeper than
  Mega Rayquaza.
- **With 130 Attack it passes that rule,** 2.7 ± 1.7 floors short of the full Mega
  Rayquaza. It is still 8.8 ± 1.8 deeper than Mega Rayquaza as it levels today, and
  8.7 ± 2.0 deeper than Zacian with a Power Band, whose place the sword takes.
- **No Attack gets it down to 86.** With none of the 30 it is still at 89.6, because
  of the Steel type.
- **Why Mega Rayquaza has two rows:** a Mega gains levels as its plain species, a form
  by a held item as itself (doc 114 §5.4).
- **New in the simulator:** the leader's own Intrepid Sword or Dauntless Shield as it
  arrives on a floor. It changes no other row: Rayquaza's three are doc 114's own.
- **Not modeled:** belly, traps and corridors. **Not measured:** the two as partners,
  parties of several players, and ordinary dungeons.

To run it again: `PIT_SIM_WEIGHS_STATS=1 PIT_SIM_LEADERS=Zacian,Zamazenta,Rayquaza
PIT_SIM_SEEDS=42 pnpm sim:pit-formes`.

### For the owner, before the switch

| Question | Recommendation | The other way |
|---|---|---|
| How strong may Crowned Zacian be? The game has the main series' 150 Attack now | **130 Attack.** Just under Mega Rayquaza at its full strength, and still the better thing to hold | 150 as it is, the deepest of this table. Or 120, where only the type changes |

Another number than 150 is a small change that is not built: every form has the main
series' stats today. Crowned Zamazenta can go on as it is, but both are behind one
switch.

### Before it can go live

- **Server.** Its item lists need the two ids, and the town server's `tf` one more
  word, `Crowned`, for both. Until then strangers in Zosma see the plain form. The
  order is §8's: the pmd-shared pull request, the server and the town server, the
  game, then the switch.
- **Saves and floors.** No new save version, and nothing on a floor moves.
- **Art.** Sprites and portraits of both forms are on our server, plain and shiny.
- **The icons do not exist, and there is no stand-in,** as with the masks. Until the
  files are there a bag shows its "?". Each is a 16×16 PNG in `item/`:

| File needed | What it is in the main series |
|---|---|
| `Rusted_Sword.None.png` | An old, broken sword, brown with rust |
| `Rusted_Shield.None.png` | An old, worn shield, brown with rust |

## Open items

- none (the owner's to turn on, after the answer to §12's question:
  `BALANCE.crownedFormes.dropsEnabled`, once the pmd-shared lists are live on the
  server and the town server, and the two icons of §12 are uploaded)
- none (proposed by fleet job 12768, no ticket yet: another base Attack for Crowned
  Zacian, if the owner picks one)
- none (proposed by fleet job 12768, no ticket yet: the two icons of §12)
- none (the owner's to turn on: `BALANCE.ogerponMasks.dropsEnabled`, once the
  pmd-shared lists are live on the server and the town server, and the three icons
  of §11 are uploaded)
- none (proposed by fleet job 12682, no ticket yet: the three mask icons of §11)

- none (the owner's to turn on: `BALANCE.formeItems.dropsEnabled`, once the
  pmd-shared lists are live on the server)
- none (proposed by fleet job 12441, no ticket yet: the five icons of §10)
- none (proposed by fleet job 12441, no ticket yet: a Mega's own types in the
  damage roll, §4's fourth trap)
