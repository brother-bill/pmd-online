# 23 changed moves: Explorers of Sky, the main games, or today (2026-12-25)

The owner, on row w318 (2026-12-25), about #3623 and #3625: "Just need to
make sure that switching to EoS makes sense instead of mainline". This
report answers that move by move. No move changed with it.

**The owner's answer, on row w326 (2026-12-25): this report's picks, all of
them.** Strength and Last Resort follow the main series, Knock Off, Rollout
and Ice Ball become the mixes below, and Wrap keeps today's rule. Pursuit and
Vital Throw stay as EoS has them. That is the answer #7916 and #7915 wait for
under "Open items"; what is left there is the changes themselves.

## The answer in one screen

**Explorers of Sky (EoS) is right for 17 of the 23, as the PRs built them.**
For 13 of those the main series has the same rule or nearly the same, so
there is little to choose. Six should change before the PRs merge:

| Move | Pick | Why |
|---|---|---|
| **Strength** | mainline | An 80-power hit becomes a throw that deals 0 to a lone foe and nothing to a boss. Fling already is that throw. |
| **Knock Off** | mix | A 65-power hit becomes a move that fails unless the target holds an item, and wild Pokémon spawn holding nothing. Keep the hit, and add EoS's item on the floor. |
| **Wrap** | today's rule | The damage lost is small. The new cost is not: 11 of the 176 early wild species carry it, and each landed Wrap would take 2 to 4 whole turns from the player. |
| **Last Resort** | mainline | It would need another move at 0 PP. The main series asks only that the other moves have been used. |
| **Rollout, Ice Ball** | mix | One use goes from 9% to 39% of a same-level target's HP. EoS's shape is right, the strikes are too strong. |

Of the four moves that lose their damage, **Vital Throw** is the only one
where EoS's version is worth the loss. It still needs telling.

## How it was measured

- **Trees.** "Today" is `main` at `56c027afa`. "EoS" is each PR's own branch:
  #3623 at `2abda52df` (Rage to Last Resort) and #3625 at `3bd270f77` (Wrap
  to Shadow Force). "Mainline" is the main series' rule laid over `main`.
- **Engine.** The shipped `CombatResolver`, `TurnEngine` and `StatusEngine`,
  1,000 seeded uses a cell, misses and critical hits included.
- **Bodies.** Manaphy against Manaphy at Lv 20: 100 in every stat, 73 HP, no
  same-type bonus, no ability that reads a hit. Every type here is neutral on
  it but Ice, so Ice Ball's numbers are resisted; read Rollout's for it. Cells
  give HP and the share of the target's max HP. Lv 10 and Lv 40 were run too:
  the shares move by a few points, but for the flat 10 HP of a throw (below).
- **Yardsticks at Lv 20.** The regular attack 9.0 (12%), Rock Slide 14.3
  (20%), Slash 16.2 (22%).
- **What EoS does** is taken from the two PRs, which cite the ROM's own move
  handlers (pret/pmd-sky). It was not re-read here.
- **What the main games do** is the `@pkmn` dex the game ships, generation 9.
  Seven of these moves are not in Scarlet and Violet, so their last rule
  stands: Rage, Pursuit, Ice Ball, Wake-Up Slap and Smelling Salts from
  generation 7, Skull Bash and Vital Throw from generation 8.
- **Who learns it.** "Level" counts species and forms, out of 1,328, whose
  level-up list has the move. "Starters" is how many of the 41 starters and
  partners learn it by level, evolutions included. "Early wild" is how many
  of the 176 wild species in the first ten dungeons (Lv 1 to 16) learn it by
  level, then how many already have it when met. "TM" is how many a sold disc
  can teach.

The script is `docs/audit/moves-eos-or-mainline-measure.spec.ts.txt`, with
how to run it.

## Move by move

### What each version does

| Move | Today | With the PR (EoS) | Main series | Better on a grid, and why | Pick |
|---|---|---|---|---|---|
| Rage | Nothing at all | For 4 to 9 turns, every hurt raises the user's Attack one stage | 20 power; Attack rises when hit while the move is repeated | EoS: one turn buys the state, where 20 power repeated is weaker than the free regular attack | EoS |
| Pursuit | Nothing at all | Counter for 7 to 12 turns: adjacent physical hits go back in full | 40 power, doubled on a foe that is switching out | EoS: nobody switches out in a dungeon, and without that bonus it only equals the regular attack | EoS |
| Dream Eater | 1 damage, asleep or not | Full power on a sleeper, heals half; nothing on one awake | The same | Both: the rule is one and the same | EoS |
| Rollout | One 30-power hit | Up to five strikes in one use, ×1 to ×1.4, over at a miss | One strike a turn, locked in for five turns, doubling each time | EoS's shape: a five-turn lock on a grid is lost the moment the foe steps away | Mix |
| Ice Ball | One 30-power hit | As Rollout | As Rollout | As Rollout | Mix |
| Skull Bash | 130 power on the second turn | The same, with +1 Defense while it charges | The same, and the +1 Defense stays | EoS: a bonus that ends with the charge cannot be stacked | EoS |
| Vital Throw | 70 power, never misses | No hit. For 15 to 19 turns, an adjacent physical attacker is thrown: 10 HP to it and to the foe it lands on, 0 if it is alone | 70 power, never misses, moves last | EoS: moving bodies is what a grid is for, and acting last means little here | EoS |
| False Swipe | A plain 40-power hit | The same, leaving at least 1 HP | The same | Both: the rule is one and the same | EoS |
| Facade | A plain 70-power hit | Doubled while burned, poisoned or paralyzed; a burn still cuts it | Doubled, and the burn's cut is ignored | EoS: near enough the same, and a burn should still cost something | EoS |
| Wake-Up Slap | A plain 70-power hit | Doubled on a sleeper, then wakes it | The same | Both: the rule is one and the same | EoS |
| Smelling Salts | A plain 70-power hit | Doubled on a paralyzed target, then cures it | The same | Both: the rule is one and the same | EoS |
| Snore | A plain 50-power hit while awake | Strikes back by itself at a foe that hits the sleeping user; fails awake (on a party floor it stays the plain hit) | 50 power, on the user's own turn, only while asleep | EoS: a sleeper gets no turn here, so the main series' version could never be used | EoS |
| Last Resort | 140 power, no condition | Fails unless another move is at 0 PP; ×1, ×1.5, ×2 for one, two, three | 140 power once every other move has been used | Mainline: "use the others first" paces the move, where emptying a whole move's PP mostly removes it | Mainline |
| Wrap | 15 power, then squeezes for 2 to 4 turns; the target can act but not walk | No hit; neither body can act for 2 to 4 turns, and the target is squeezed | 15 power, then 1/8 of max HP a turn for 4 or 5 turns; the target can act | Mainline's shape: a foe that cannot walk is a position, while one that takes your turns is only a wait | Today's |
| Strength | A plain 80-power hit | Throws the target at a second foe, 10 HP to each; alone it is thrown clear, unhurt; a boss cannot be thrown | A plain 80-power hit | Mainline: Fling already throws, and a player needs strong plain hits that work on one foe | Mainline |
| Knock Off | A plain 65-power hit | No hit; the held item lands on the floor behind the target; fails on empty hands | 65 power, ×1.5 and the item is lost if one is held | A mix: the hit always counts, and an item on a floor tile can be fought over | Mix |
| Thief | A plain 60-power hit | The same, and takes the held item into empty hands | The same | Both: the rule is one and the same | EoS |
| Covet | A plain 60-power hit | As Thief | As Thief | Both: the rule is one and the same | EoS |
| Bug Bite | A plain 60-power hit | The same, and eats a helpful food the target carries, or one from the leader's bag | The same, for a held Berry only | EoS: food matters more in a dungeon, and the bag is where it is | EoS |
| Pluck | A plain 60-power hit | As Bug Bite | As Bug Bite | EoS: as Bug Bite | EoS |
| Rapid Spin | A plain 50-power hit | The same, and frees the user of Leech Seed, a hold and Ingrain | The same without Ingrain, clears hazards, and +1 Speed each time | EoS: Speed here is whole extra turns, too much for every hit | EoS |
| Feint | 30 power, two tiles, stopped by Protect | The same, through Protect, which it takes off | The same | Both: the rule is one and the same | EoS |
| Shadow Force | 120 power on the second turn, stopped by Protect | The same, through Protect, which it takes off | The same | Both: the rule is one and the same | EoS |

### Damage per use, Lv 20

A two-turn move is counted as one use. "Met" is the use with its condition
met.

| Move | Today | EoS | Mainline |
|---|---|---|---|
| Rage | 0 | 0; the next regular attack is 10.9 (15%) after one hurt, 12.9 (18%) after three | 5.3 (7%) |
| Pursuit | 0 | 0 at once; 65 (89%) sent back over 9 turns against a foe that keeps swinging, who deals the user the same | 9.0 (12%); 18.0 (25%) on a foe that leaves |
| Dream Eater | 1 (1%) | 0 awake; 20.7 (28%) asleep | as EoS |
| Rollout | 6.3 (9%) | 28.2 (39%) | 33.6 (46%) a turn, 136 over a lock of 4 turns on average |
| Ice Ball (resisted) | 4.3 (6%) | 18.6 (26%) | 22.9 (31%) a turn, 93 over the lock |
| Skull Bash | 26.5 (36%) | 26.5 (36%) | 26.5 (36%) |
| **Vital Throw** | 14.8 (20%) | **0**; 10 to each of two foes for each attacker thrown into another | 14.8 (20%) |
| False Swipe | 9.0 (12%) | 9.0 (12%), never a knockout | as EoS |
| Facade | 14.9 (20%); 11.3 (15%) burned | 14.9 (20%); 30.2 (41%) poisoned, 23.5 (32%) burned | 14.9 (20%); 30.2 (41%) poisoned, 29.7 (41%) burned |
| Wake-Up Slap | 14.9 (20%) | 14.9 (20%); met 30.2 (41%) | as EoS |
| Smelling Salts | 14.9 (20%) | 14.9 (20%); met 30.2 (41%) | as EoS |
| Snore | 11.1 (15%) | 0 awake; 11.1 (15%) each time it answers | 11.1 (15%) asleep |
| Last Resort | 28.6 (39%) | **0** with no move empty; 28.6 (39%), 43.1 (59%), 57.7 (79%) with one, two, three | 28.6 (39%) once unlocked |
| **Wrap** | 14.8 (20%): 3.8 the hit, 11.0 the squeeze | **10.8 (15%)**, all of it the squeeze | 40.3 (55%) |
| **Strength** | 16.9 (23%) | **0** on a lone foe; 10 to each of two (14%) | 16.9 (23%) |
| **Knock Off** | 13.7 (19%) | **0**, item or not | 13.7 (19%); met 20.4 (28%) |
| Thief, Covet, Bug Bite, Pluck | 12.7 (17%) | 12.7 (17%) | 12.7 (17%) |
| Rapid Spin | 11.1 (15%) | 11.1 (15%) | 11.1 (15%) |
| Feint | 7.0 (10%); 0 into Protect | 7.0 (10%), Protect or not | as EoS |
| Shadow Force | 25.0 (34%); 0 into Protect | 25.0 (34%), Protect or not | as EoS |

### Who learns it

| Move | Level | Starters | Early wild: learn it (have it when met) | TM |
|---|---|---|---|---|
| Rage | 3 | 0 | 0 | none |
| Pursuit | 10 | 0 | 0 | none |
| Dream Eater | 21 | 0 | 3 (0) | 249, 3 starters |
| Rollout | 64 | 4: Phanpy, Chespin, Tepig, Cyndaquil | 5 (2: Omanyte, Phanpy) | none |
| Ice Ball | 0, egg moves only (8) | 0 | 0 | none |
| Skull Bash | 3 | 0 | 0 | none |
| Vital Throw | 10 | 1: Machop, Lv 24 | 2 (0) | none |
| False Swipe | 25 | 3 | 1 (0) | 174, 10 starters |
| Facade | 8 | 1 | 1 (0) | 1,287, all 41 starters |
| Wake-Up Slap | 1 | 1: Skitty | 0 | none |
| Smelling Salts | 0, egg moves only (29) | 0 | 0 | none |
| Snore | 17 | 1 | 1 (1: Barboach) | none |
| Last Resort | 46 | 4: Eevee, Munchlax, Klefki, Phanpy | 5 (0) | none |
| Wrap | 43 | 1: Snivy, Lv 10 | 11 (11) | none |
| Strength | 13 | 1: Machop, Lv 29 | 1 (0) | 435, 21 starters; 7,500 Poké |
| Knock Off | 63 | 4: Machop, Phanpy, Grookey, Sprigatito | 6 (1: Gligar) | 388, 12 starters; 6,500 Poké |
| Thief | 4 | 0 | 0 | 578, 15 starters |
| Covet | 43 | 3: Eevee, Munchlax, Skitty | 4 (2: Fidough, Tinkatink) | none |
| Bug Bite | 60 | 0 | 12 (1: Joltik) | 122, no starter |
| Pluck | 36 | 1: Rowlet | 6 (2: Inkay, Wattrel) | 87, 2 starters |
| Rapid Spin | 47 | 2: Squirtle, Phanpy | 4 (2: Baltoy, Squirtle) | none |
| Feint | 62 | 6 | 4 (1: Clobbopus) | none |
| Shadow Force | 2 | 0 | 0 | none |

## The four that lose their damage

**Under the PRs none of the four does anything to a boss, unless it holds an
item for Knock Off to take.** A boss cannot be thrown or wrapped. Today all
four hit bosses.

A real pair shows the size of it: Machop's line against a wild Ekans of the
same level, one use.

| Lv | Move | Today | With the PR |
|---|---|---|---|
| 20 | Knock Off | 16.5 of 47 HP (35%) | 0 |
| 20 | Low Sweep, for scale | 16.8 (36%) | 16.8 (36%) |
| 31 | Strength | 35.4 of 67 HP (53%) | 0 alone; 10 to each of two foes |
| 31 | Vital Throw | 32.5 (49%) | 0 alone; 10 to each of two foes |
| 31 | The regular attack, for scale | 18.1 (27%) | 18.1 (27%) |

- **Strength.** Its 10 HP a body is this game's own number for a throw
  (`BALANCE.flingDamage`), not one from EoS, and it does not grow. At Lv 10
  it is 24% of a same-level target to each of the two, at Lv 40 it is 7%,
  less than the free regular attack (11%).
- **Knock Off.** A wild Pokémon spawns holding nothing. It holds an item only
  after it walks over one, or takes one. So the move would fail against
  almost every wild Pokémon a player meets, and work mainly for the wild
  Pokémon that have it (23 species), against a team that holds items.
- **Wrap.** It keeps 11 of its 15 damage points. What changes is the hold. A
  second foe's regular attacks over a three-turn hold are worth about 37% of
  the leader's HP (arithmetic: three times 12%), with no answer possible.
- **Vital Throw.** 70 power goes, and a stance of 15 to 19 turns comes. Ten
  species learn it, no disc sells it, and no other move lays that stance.

**What a player sees today.** The move panel already describes the EoS
version ("Throws the target into another foe, hurting it.") beside the power,
80. After the PRs the same sentence stands beside a dash. Nothing tells
somebody who already has the move, or who bought the disc, that the damage
went. For each of the four that ships without damage:

1. The patch notes name the move, and say that it no longer deals damage.
2. If Strength or Knock Off ships as EoS has it, its disc needs a second look:
   7,500 and 6,500 Poké is the price of an attack.

## Where mainline is clearly better, and what the PR would change

- **Strength (#3625).** Drop its row that makes it a status move, and take it
  out of `HURL_MOVES`, the AI's throw check and `COLOSSEUM_IDLE_MOVES`. It is
  then today's hit. Its description has to become a plain hit's.
- **Knock Off (#3625).** Drop its row that makes it a status move. That was
  tried on the branch: the hit comes back (13.7, 19%) and the item still
  lands on the floor, 1,000 times out of 1,000, because the damaging path
  already runs the same item rule Thief uses. The ×1.5 on a holder is
  optional, and needs a damage rule of its own. Also take it out of
  `COLOSSEUM_IDLE_MOVES`, and put Deoxys's `attackKitDamageScale` back to
  what `main` has, since the new values stand in for the lost hit. Its
  description has to say that it hits.
- **Wrap (#3625).** Drop its row that makes it a status move, and set its
  trap back to `bind`. The two new states, `wrapped` and `wrapping`, then have
  no user and can go. Keep this game's squeeze of 1/16: the main series'
  1/8 for 4 or 5 turns deals 55% from a 15-power move. Its description has to
  lose "Neither the user nor the target can act".
- **Last Resort (#3623).** Ask whether each other move has been used on this
  floor, in place of asking for one at 0 PP, and drop the ×1.5 and ×2. This
  is the one change that needs new state: the moves a body has used, sent with
  a teammate's strike. 38 wild species carry the move, and under EoS's rule
  their AI would almost never pick it, a dead slot in each kit.

**Rollout and Ice Ball (#3623)** need one number, not mainline. A wild
Omanyte in Western Cave, the fifth dungeon, at Lv 10 against a Lv 10
Charmander:

| Rollout | Damage of 29 HP | Knocks out in one use |
|---|---|---|
| Today | 5.0 (17%) | 0% |
| #3623 | 22.4 (77%) | 52% |
| #3623 at half power (15) | 12.9 (44%) | 0% |

At half power a neutral use is 16.3 (22%), the same as Slash. It is what the
owner already chose for Outrage, Thrash and Petal Dance, whose strikes share
one strong hit.

Each of these also means rebuilding the Colosseum's opponents and checking
its levels, as both PRs already did once.

## The eight where the choice is real

1. **Strength:** mainline. Keep the 80-power hit.
2. **Knock Off:** mix. Keep the 65-power hit, and drop the item on the floor.
3. **Wrap:** as today. The target cannot walk, but nobody loses whole turns.
4. **Last Resort:** mainline. Unlocked by using the other moves.
5. **Rollout:** mix. EoS's five strikes, at half power.
6. **Ice Ball:** mix. Always the same as Rollout.
7. **Vital Throw:** EoS, with a patch note. Choose mainline if a plain
   70-power hit for Machop matters more than the stance.
8. **Pursuit:** EoS. It becomes the third Counter beside Counter and Payback,
   and a strong one: #3623 records its sim team clearing 99 fights of 200
   against a foe that has it, and 200 of 200 without.

For the other fifteen, EoS is right:

- **Rage:** it does nothing today, and 20 power is worse than the regular attack.
- **Dream Eater:** the same rule as the main games, and today it deals 1.
- **Skull Bash:** the same hit, with a small shield while it charges.
- **False Swipe:** the same rule as the main games.
- **Facade:** the same doubling; only the burned hit differs, 32% against 41%.
- **Wake-Up Slap:** the same rule as the main games.
- **Smelling Salts:** the same rule as the main games.
- **Snore:** a sleeper has no turn of its own here, so it has to strike by itself.
- **Thief:** the same rule as the main games, and it keeps its damage.
- **Covet:** the same as Thief.
- **Bug Bite:** it keeps its damage and gains the food.
- **Pluck:** the same as Bug Bite.
- **Rapid Spin:** it keeps its damage, and the main games' Speed is too much here.
- **Feint:** the same rule as the main games.
- **Shadow Force:** the same rule as the main games.

## Limits

- The numbers are one use on one target. Only Pursuit's row plays out a fight.
- No play data was read, so how popular Strength and Knock Off are is the
  owner's word, not a count.
- Learner counts include regional and other forms.

## Open items

- #7916: before #3625 merges, the owner's answer on Strength, Knock Off and
  Wrap, and the changes above for each one that does not stay as EoS has it.
- #7915 done: #3623 has the owner's answers. Last Resort follows the main
  series, Rollout and Ice Ball strike at 20 power (not the 15 above), and
  Pursuit and Vital Throw stay as EoS has them.
- #7910: the patch note naming every move that no longer deals damage, once
  the list is settled.
- #7910 done: #3623 and #3625 conflicted in five files, the Colosseum's
  opponents among them. The two are joined, and the opponents were rebuilt
  with both and their levels checked again (doc 64 §9.13).
