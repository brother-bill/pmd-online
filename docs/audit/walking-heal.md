# Healing while walking: numbers for strong Pokémon

A report only (2026-12-29). No game code, balance number or player text
changed. Measured at `99c56f872` with `walking-heal-measure.run.ts.txt`,
beside this file.

## The answer

**Take the middle way: heal 1 HP every 6 turns as today, or 1/300 of max HP a
turn, whichever is more.** Nobody waits more than 300 turns for a full heal, and
nobody heals slower than now. The Pit and dojo bouts stay at today's rate.

| Turns from 1 HP to full, Charizard | Lv 5 (23 HP) | Lv 20 (64 HP) | Lv 50 (145 HP) | Lv 100 (281 HP) |
|---|---|---|---|---|
| Today, 1 HP every 6 turns | 132 | 378 | 864 | 1,680 |
| Explorers' rule, 1/200 of max HP a turn | **192, slower** | 197 | 199 | 200 |
| **Middle way, at least 1/300** | 132 | 296 | 298 | 299 |

- **Today is broken at the top.** A full Belly lasts 1,000 turns. At level 100
  that is not enough to heal once: the Belly is empty at 167 of 281 HP. The
  middle way costs 30 Belly for the same heal.
- **The original's rule would hurt beginners.** It is slower than today for
  anyone under 34 max HP: 898 of 901 wild species at level 5, 428 at level 10.
- **Strong teams get further, by a lot** (§4). That is the point of the change,
  but it also means late dungeons get easier.

## 1. What the original games do

The owner's 1/200 is right for Rescue Team and Explorers. It is wrong for the
three later games, which heal a flat amount that shrinks as max HP grows.

| Game | HP a turn | Turns to full at 23 / 64 / 145 / 281 HP | Source |
|---|---|---|---|
| Red and Blue Rescue Team | max HP / 200 | 200 at any HP | The game's code: `TickStatusAndHealthRegen` in pret/pmd-red (`b75098a5`), with the speed 100, doubled on reading, on all 424 species rows |
| Explorers of Sky | max HP / 200 | 200 at any HP | The game's code: the same routine in pret/pmd-sky (`0952645c`), and 100 on all 1,155 rows of `monster.md` |
| Gates to Infinity | 1.25, then 100 / max HP from 80 HP, never under 0.5 (200 HP) | 18 / 51 / 210 / 562 | Bulbapedia, "Stat (Mystery Dungeon)" |
| Super Mystery Dungeon | Falls faster, never under 0.5 (100 HP) | not given / not given / 290 / 562 | The same page |
| Rescue Team DX | 50 / max HP, never under 0.5 (100 HP) | 11 / 82 / 290 / 562 | [sharksnack's DX notes](https://sharksnack.github.io/pmd1-dx/system/gameplay-basics), and Bulbapedia's DX page: "1 HP every 2 steps at 100 max HP" |

How sure this is: the first two rows were read in the code. Bulbapedia refused
a direct read, so its figures come from search excerpts of the page. The turn
counts put our HP into their formulas.

Ours today has the later games' shape at a third of their slowest speed (0.17
HP a turn against 0.5).

Three smaller differences found on the way:

- **Boosts in Explorers.** Quick Healer, the Heal Ribbon, the exclusive items
  and Ice Body double the rate (1/100). Rain Dish and Dry Skin make it four
  times (1/50). Nothing passes 1/30, which is also Wish. Ours has Rain Dish at
  double and Ice Body at four times, so those two are the other way round.
- **Burn** does not stop healing in Explorers. It does in ours.
- **Attacking** does not stop it in Explorers. It does for our leader, as in DX.

## 2. The three rules

| | Today | Explorers' rule | Middle way |
|---|---|---|---|
| HP a turn | 1/6 | max HP / 200 | The larger of 1/6 and max HP / 300 |
| A boost (Quick Healer and the rest) | Shortens the 6 turns | Multiplies the share | Both; the share stops at max HP / 100 |
| In sandstorm, hail or snow | Unchanged | Unchanged | Whoever the weather hurts heals at today's rate |
| Changes from level | – | 1 | About 16 (over 50 max HP) |

Poison, bad poison, burn, Heal Block, an empty Belly and the leader's own
attacks stop healing under all three. Wild Pokémon never heal by walking, in
ours or in the originals.

1/200 and 1/400 were tried as the middle way's share too. 1/200 makes the
biggest jump in difficulty. 1/400 gives a level 20 team nothing.

## 3. What each effect does

From the real turn engine, turn by turn, with the healing step replaced.

Turns from 1 HP to full:

| | Rule | Lv 5 | Lv 20 | Lv 50 | Lv 100 |
|---|---|---|---|---|---|
| Quick Healer; Rain Dish in rain; the nine "recovery ×2" exclusive items | Today | 66 | 189 | 432 | 840 |
| | Explorers' | 96 | 99 | 100 | 100 |
| | **Middle** | 66 | 148 | 149 | 150 |
| Dry Skin in rain; Ice Body in hail; Quick Healer with Rain Dish | Today | 44 | 126 | 288 | 560 |
| | Explorers' | 48 | 50 | 50 | 50 |
| | **Middle** | 44 | 99 | 100 | 100 |
| Grassy Terrain | Today | 44 | 126 | 288 | 560 |
| | Explorers' | 64 | 66 | 67 | 67 |
| | **Middle** | 44 | 99 | 100 | 100 |
| Grassy Terrain with Quick Healer | Today | 22 | 63 | 144 | 280 |
| | Explorers' | 32 | 33 | 34 | 34 |
| | **Middle** | 22 | 63 | 100 | 100 |
| Wish (lasts 11 to 12 turns) | All three | 22 | 32 | 29 | 32 |

The exclusive items were not run on their own. The engine reads them as the
same doubling as Quick Healer.

HP won or lost, starting from half:

| | Rule | Lv 5 | Lv 20 | Lv 50 | Lv 100 |
|---|---|---|---|---|---|
| 30 turns of sandstorm or hail, hurt by it | Today | +1 | +1 | +1 | +1 |
| | Explorers' | -1 | +5 | +17 | **+38** |
| | **Middle** | +1 | +1 | +1 | +1 |
| The same storm, with Quick Healer | Today | +6 | +6 | +6 | +6 |
| | Explorers' | +2 | +15 | +39 | **+80** |
| | **Middle** | +6 | +6 | +6 | +6 |
| 30 turns of hail, Ice Body | Today | +12 | +15 | +15 | +15 |
| | Explorers' | +12 | +32 | +73 | **+141** |
| | **Middle** | +12 | +19 | +43 | +84 |
| 60 turns with nothing wrong | Today | +10 | +10 | +10 | +10 |
| | **Middle** | +10 | +12 | +29 | +56 |
| 60 turns poisoned | All three | -6 | -6 | -6 | -6 |
| 60 turns badly poisoned | All three | faints | faints | -72 | -72 |
| 60 turns burned | All three | faints | -12 | -12 | -12 |
| 60 turns on an empty Belly | All three | faints | faints | -60 | -60 |

- **Weather.** A share of max HP against our flat 1 HP every 7 turns turns a
  storm into free healing. The middle way's weather line keeps the owner's
  rule exactly ("you should just barely out-regen it"). A Rock type in
  sandstorm heals as on a clear floor, as it does today.
- **Ice Body** still wins back 30% of its HP in one hailstorm at level 100.
  Without the 1/100 stop it would be 40%, and under Explorers' share 50%.
- **Poison and an empty Belly** do no more damage than today, but they cost a
  strong Pokémon more, because the healing they stop is worth more. At level
  100, 60 poisoned turns are 62 HP worse than clean ones, against 16 today.

## 4. The simulators

"Usual" is the sims' own player, who rests under half HP. "Patient" waits for
full HP before every fight for as long as the food and the floor's clock allow.
Twelve strong teams with a packed bag, on the same seeds under every rule.

### Dungeons (`OpeningRunSim`, 48 runs a cell)

| Dungeon and team | Player | Today | Explorers' | Middle |
|---|---|---|---|---|
| Mt. Thunder (dungeon level 5), Lv 5 | Usual, patient | 100% clear | 100% | 100% |
| Magma Cavern (20), Lv 20 | Usual | 77% clear | 90% | 88% |
| | Patient | 73% | 83% | 79% |
| Treeshroud Forest (50), Lv 54 | Usual | 77% clear | 98% | 98% |
| | Patient | 19% | 98% | 85% |
| Crystal Cave Depths (100), Lv 100, 90 floors | Usual | floor 9.5 | +15.0 ± 2.7 | +10.9 ± 1.7 |
| | Patient | floor 7.4 | +11.5 ± 2.3 | +5.3 ± 1.1 |

Waiting is not free even now: a new wild Pokémon comes every 55 turns. That is
why the patient player does worse than the usual one today.

Reviver Seeds used in Treeshroud Forest fall from 3.5 a run to 1.2.

### The Pit (`PitRunSim`, with rest floors, mini bosses, weather and Monster Houses)

| Team | Today, mean floor | Explorers' | Middle |
|---|---|---|---|
| Quiz starters, packed bag (19 runs) | 13.9 | -0.3 ± 0.8 | 0.0 |
| Strong teams, packed bag (96 runs) | 45.9 | +4.9 ± 1.9 | +2.9 ± 2.0 |
| The same, patient (48 runs) | 43.4 | +8.3 ± 3.7 | +6.3 ± 2.9 |
| Strong teams, a hoarder's bag (36 runs) | 80.3 | +27.4 ± 9.6 | **+23.2 ± 10.7** |

**This is why the Pit should keep today's rate.** The owner's rule for rest
floors was that they must not make the Pit easier (doc 97 §6), and they were
balanced to within a floor of it. This change would add 3 floors for a packed
bag and about 23 for a full one.

### What the sims leave out

- **Healing during a fight.** They heal on the walk only. In the game a partner
  also heals while it fights, so the real gain is a little larger.
- **Quick Healer, exclusive items and Wish.** §3 has those.
- **Weather in the dungeon runs.** The Pit runs have it.
- **A real player's judgment.** Read the rows against each other, not as a
  promise of a clear rate.

## 5. Who loses something

| | Explorers' rule | Middle way |
|---|---|---|
| Anyone under 34 max HP, so nearly every team under level 10 | **Heals slower**: 192 turns against 132 at level 5 | Nothing |
| A low-level team in a storm | **Loses HP** where it now gains 1 | Nothing |
| Grassy Terrain users at low levels | **Slower**, 64 turns against 44 | Nothing |
| Ice Body, Dry Skin | Nothing | Still 3 times as fast as the others, as today |
| Quick Healer with Grassy Terrain | Nothing | At least as fast as today, but 3 times the plain rate instead of 6 |
| Oran and Sitrus Berries, Reviver Seeds, apples | Needed less | Needed less |
| Ingrain (1 HP a turn), Aqua Ring (2), the water capes (20) | Flat, so worth less next to walking | The same, less so |
| The Pit's records, if the Pit changes too | Older depths get easier to beat | Not touched |

## 6. Recommendation

**Build the middle way at 1/300, outside the Pit and dojo bouts.** It fixes what
the owner asked about, no player gets worse healing, and storms stay a drag.

The price is the late game. By these sims a level 54 team that cleared
Treeshroud Forest three times in four clears it nearly every time, and a level
100 team gets twice as deep into Crystal Cave Depths. Wild Pokémon from level 51
hit at ×1.4 where the sims once asked for ×2 (`enemyDamageScalarByLevel`), so there is
room to answer that. Measure it after the change, not in the same step.

## Open items

- none (waiting for the owner): build the middle way. The ticket is proposed in
  the report's final message.
- none (waits for the build): measure wild Pokémon damage from level 51 again
  once the new healing is in. Proposed the same way.
- none (left as it is): Rain Dish at double and Ice Body at four times, where
  Explorers has them the other way round. With the 1/100 stop the difference
  between them is small.
