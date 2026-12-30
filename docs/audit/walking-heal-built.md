# Healing while walking: 1/200 of max HP, as built

Built 2026-12-29 on the owner's decision, after the report in pull request
#3808. Measured with `walking-heal-built-measure.run.ts.txt`, beside this file.

## The rule

A member heals the larger of 1 HP every 6 turns (the rate until now) and
max HP / 200 a turn, which is Explorers of Sky's rate. The second is the larger
from 34 max HP up, so nobody heals slower than before.

- **Every kind of run,** the Pit of 104 Trials, dojo bouts and spars included.
- **Quick Healer, Rain Dish, Dry Skin, Ice Body, Grassy Terrain and the
  exclusive items** multiply it. There is no upper stop.
- **Wish** is as it was, and so is everything that pauses healing: an empty
  Belly, poison, a burn, Heal Block, the leader's own attack.
- **A storm** (sandstorm, hail, snow) only changes the healing of whoever it
  hurts. A type, an ability (Overcoat, Magic Guard) or an item (a Weather Band,
  an exclusive item) that keeps the damage off keeps the healing too.

`BALANCE.stormHealing` picks what a storm does to whoever it hurts:

| Setting | Effect |
|---|---|
| `'slow'` | 1 HP every 6 turns, boosts included: the rule before this |
| `'none'` (now, owner 2026-12-29) | No natural healing. A Wish still heals |

The rule is `natural-regen.ts`. The engine, the Status panel, the wiki and the
simulators all read it.

## Turns from 1 HP to full

Charizard, played turn by turn on the real engine.

| | Rule | Lv 5 (23 HP) | Lv 20 (64 HP) | Lv 50 (145 HP) | Lv 100 (281 HP) |
|---|---|---|---|---|---|
| Nothing special | Before | 132 | 378 | 864 | 1,680 |
| | After | 132 | 197 | 199 | 200 |
| Quick Healer, or Rain Dish in rain | Before | 66 | 189 | 432 | 840 |
| | After | 66 | 99 | 100 | 100 |
| Dry Skin in rain, or Quick Healer with Rain Dish | Before | 44 | 126 | 288 | 560 |
| | After | 44 | 50 | 50 | 50 |
| Grassy Terrain | Before | 44 | 126 | 288 | 560 |
| | After | 44 | 66 | 67 | 67 |
| Grassy Terrain with Quick Healer | Before | 22 | 63 | 144 | 280 |
| | After | 22 | 33 | 34 | 34 |
| Wish | Both | 22 | 32 | 29 | 32 |

## The two storm settings

HP won or lost over a 30-turn storm, starting from half. Sandstorm and hail
gave the same numbers.

| | Rule | Lv 5 | Lv 20 | Lv 50 | Lv 100 |
|---|---|---|---|---|---|
| Hurt by it | Before, and `'slow'` | +1 | +1 | +1 | +1 |
| | `'none'` | -4 | -4 | -4 | -4 |
| Hurt by it, with Quick Healer | Before, and `'slow'` | +6 | +6 | +6 | +6 |
| | `'none'` | -4 | -4 | -4 | -4 |
| Not hurt (Rock type, or Overcoat) | Before | +5 | +5 | +5 | +5 |
| | Both settings | +5 | +9 | +21 | +42 |
| Ice type with Ice Body, in hail | Before | +12 | +15 | +15 | +15 |
| | Both settings | +12 | +32 | +73 | +141 |

Turns from half to full when that storm starts on the first turn:

| | Rule | Lv 5 | Lv 20 | Lv 50 | Lv 100 |
|---|---|---|---|---|---|
| Hurt by it | Before | 96 | 216 | 462 | 870 |
| | `'slow'` | 96 | 127 | 130 | 130 |
| | `'none'` | 126 | 143 | 137 | 134 |
| Hurt by it, with Quick Healer | Before | 48 | 108 | 231 | 435 |
| | `'slow'` | 48 | 71 | 77 | 79 |
| | `'none'` | 78 | 87 | 84 | 82 |
| Not hurt | Before | 72 | 192 | 438 | 846 |
| | Both settings | 72 | 100 | 101 | 101 |

- `'none'` costs a hurt Pokémon 5 HP a storm, or 10 with Quick Healer, whatever
  its level. It is felt at level 5 and hardly at level 100.
- Under `'slow'`, Quick Healer beats the storm by 6 HP. That is today's rule
  too, and only `'none'` keeps everyone from healing more than the storm takes.

## The simulators

Twelve strong teams with a packed bag, on the same seeds under every rule. The
"usual" player rests under half HP. The "patient" one waits for full HP before
every fight while the food and the floor's clock allow it. Floors roll their
dungeon's weather. ± is a 95% margin.

### Dungeons

| Dungeon, dungeon level, team | Player, runs | Before | After, `'slow'` | After, `'none'` |
|---|---|---|---|---|
| Mt. Thunder, 5, Lv 5 | usual, 48 | 100% clear | 100% | 100% |
| Magma Cavern, 20, Lv 20 | usual, 48 | 79% | 88% | 88% |
| | patient, 48 | 63% | 88% | 88% |
| Northern Desert, 45, Lv 49 | usual, 24 | 46% | 96% | 96% |
| Treeshroud Forest, 50, Lv 54 | usual, 48 | 77% | 98% | 98% |
| | patient, 48 | 19% | 98% | 98% |
| Barren Valley, 81, Lv 85 | usual, 24 | 0%, floor 14.5 of 52 | 8%, +17.2 ± 4.4 floors | 8%, +19.3 ± 4.4 |
| Snow Path, 87, Lv 91 | usual, 24 | 0%, floor 8.5 of 54 | 0%, +7.4 ± 1.5 | 0%, +7.6 ± 1.5 |
| Desert Region, 92, Lv 96 | usual, 24 | 0%, floor 7.5 of 62 | 0%, +6.2 ± 1.7 | 0%, +6.5 ± 1.8 |
| Crystal Cave Depths, 100, Lv 100 | usual, 48 | 0%, floor 9.5 of 90 | 0%, +15.0 ± 2.7 | the same |
| | patient, 48 | 0%, floor 7.4 | 0%, +11.5 ± 2.3 | the same |

Magma Cavern, Mt. Thunder, Treeshroud Forest and Crystal Cave Depths never have
a storm, so the two settings are the same there.

### With a sandstorm on every floor

A what-if, 24 runs a cell, to give the setting its largest effect.

| Dungeon | Before | After, `'slow'` | After, `'none'` |
|---|---|---|---|
| Northern Desert | 46% clear | 92% | 96% |
| Barren Valley | 0%, floor 12.3 | 8%, +17.6 ± 4.4 | 8%, +17.0 ± 3.6 |
| Snow Path | 0%, floor 7.7 | 0%, +6.9 ± 1.5 | 0%, +6.9 ± 1.5 |

**The two settings cannot be told apart in a whole run.** The differences are
inside the margin even with a storm on every floor: a few HP a floor is less
than one hit.

### The Pit

It follows the same rule as every other run (owner 2026-12-29: "it should be
consistent"), and so do dojo bouts and spars. 24 runs each.

| Rule, if the Pit had it | Mean floor |
|---|---|
| Before, 1 HP every 6 turns | 45.1 |
| The new rule, `'slow'` | +7.0 ± 5.0 |
| The new rule, `'none'` | +6.9 ± 5.0 |
| Before, with no healing in a storm | 0.0 ± 0.5 |

### Wild Pokémon damage, measured again

A report only (2026-12-29, at `f8b18e852`). No balance value changed. The
harness is `wild-damage-after-heal-measure.run.ts.txt`, beside this file.

**Recommended, if the owner wants some of the difficulty back:**

| Wild Pokémon's level | Now | Recommended | Undoes the healing completely |
|---|---|---|---|
| 16-35 | ×1.2 | **×1.4** | about ×1.7 |
| 36-50 | ×1.5 | **×1.8** | ×2.3 or more |
| 51 and up | ×1.4 | **×1.8** | ×2.4 or more |

`BALANCE.enemyDamageScalarByLevel` has two rows for levels 16-50, so that band
has a value for each. Both are close to 20% more than now.

- **What it does.** It takes back about 30% of the floors the healing gave at
  levels 16-50, and about 40% from 51 up. Every team with a bag still gets as far
  as before the healing, or further.
- **Why not all of it.** Before the healing, ordinary teams cleared 0% to 5% in
  nearly every dungeon from level 30 up. Undoing it puts them back there.
- **What it does not fix.** A strong team still clears Treeshroud Forest 99% of
  the time. Its wild Pokémon are on both sides of level 50, and no row tried
  alone moved it. ×2.1 and ×2 together gave 92%.
- **It reaches the Pit too.** The rows apply to every wild Pokémon that is not
  a boss.

#### Before, now and at the recommended values

96 runs a cell, on seeds not used to pick the values. "Strong" is the twelve
teams above with a packed bag. "Ordinary" is twelve fully evolved teams with no
legendary and a light bag (5 Oran, 2 Sitrus, 2 Reviver Seeds, 2 Max Elixirs).
Each cell is the clear rate and the mean floor the run ended on. A clear counts
as two past the last floor.

| Dungeon, dungeon level, floors | Team | Before the healing | Now | Recommended |
|---|---|---|---|---|
| Mt. Thunder, 5, 5 | Strong, Lv 5 | 100%, 7.0 | 100%, 7.0 | 100%, 7.0 |
| Magma Cavern, 20, 22 | Strong, Lv 20 | 76%, 23.2 | 86%, 23.8 | 84%, 23.6 |
| | Ordinary, Lv 24 | 20%, 20.3 | 46%, 22.0 | 35%, 21.6 |
| Meteor Cave, 23, 19 | Strong, Lv 23 | 77%, 19.9 | 90%, 20.8 | 88%, 20.6 |
| | Ordinary, Lv 27 | 28%, 17.0 | 61%, 19.9 | 55%, 19.1 |
| Concealed Ruins, 30, 22 | Strong, Lv 34 | 68%, 22.9 | 96%, 24.0 | 90%, 23.6 |
| | Ordinary, Lv 34 | 1%, 14.0 | 10%, 19.4 | 9%, 17.6 |
| Dark Crater, 34, 26 | Strong, Lv 38 | 36%, 24.9 | 83%, 26.8 | 78%, 26.3 |
| | Ordinary, Lv 38 | 0%, 12.4 | 1%, 17.6 | 3%, 15.8 |
| Great Canyon, 39, 19 | Strong, Lv 43 | 76%, 20.3 | 99%, 21.0 | 94%, 20.8 |
| | Ordinary, Lv 43 | 5%, 12.9 | 26%, 18.5 | 13%, 17.2 |
| Northern Desert, 45, 25 | Strong, Lv 49 | 53%, 25.1 | 96%, 26.9 | 92%, 26.9 |
| | Ordinary, Lv 49 | 2%, 13.2 | 16%, 19.4 | 5%, 17.1 |
| Treeshroud Forest, 50, 24 | Strong, Lv 54 | 73%, 24.9 | 99%, 25.8 | 99%, 25.8 |
| | Ordinary, Lv 54 | 1%, 14.3 | 30%, 21.3 | 14%, 20.1 |
| Steam Cave, 54, 28 | Strong, Lv 58 | 28%, 25.6 | 77%, 28.9 | 64%, 28.5 |
| | Ordinary, Lv 58 | 0%, 11.8 | 1%, 19.6 | 0%, 16.1 |
| Sky Peak 7th Pass, 59, 34 | Strong, Lv 63 | 3%, 18.3 | 32%, 28.2 | 19%, 24.9 |
| | Ordinary, Lv 63 | 0%, 6.3 | 0%, 11.6 | 0%, 8.9 |
| Barren Valley, 81, 52 | Strong, Lv 85 | 0%, 13.2 | 7%, 33.2 | 0%, 24.3 |
| Snow Path, 87, 54 | Strong, Lv 91 | 0%, 8.4 | 0%, 16.6 | 0%, 12.6 |
| | Ordinary, Lv 91 | 0%, 3.9 | 0%, 6.7 | 0%, 5.8 |
| Desert Region, 92, 62 | Strong, Lv 96 | 0%, 7.1 | 0%, 14.2 | 0%, 11.6 |
| Crystal Cave Depths, 100, 90 | Strong, Lv 100 | 0%, 9.7 | 0%, 23.6 | 0%, 18.1 |
| | Ordinary, Lv 100 | 0%, 3.7 | 0%, 8.1 | 0%, 6.0 |
| The Pit (48 runs) | Strong | floor 46.1 | 52.6 | 49.8 |

The margin on a clear rate is up to about 10 points, so 86% and 84% are the same
number. The patient player (strong teams, 48 runs) reads 63%, 83% and 83% in
Magma Cavern, 19%, 98% and 92% in Treeshroud Forest, and floor 7.4, 18.9 and
13.5 in Crystal Cave Depths.

#### The values tried

48 runs a cell, with only the named row changed. The first column is before the
healing, at today's rows.

| Levels 16-35 | Before | ×1.2 (now) | ×1.4 | ×1.6 | ×1.8 | ×2 |
|---|---|---|---|---|---|---|
| Magma Cavern, strong | 79% | 83% | 85% | 79% | 79% | 67% |
| Meteor Cave, strong, Lv 23 | 79% | 90% | 85% | 83% | 79% | 75% |
| Crystal Crossing, strong, Lv 26 | 88% | 96% | 92% | 81% | 77% | 69% |
| Concealed Ruins, strong | 56% | 100% | 96% | 75% | 85% | 73% |
| Magma Cavern, ordinary | 19% | 46% | 31% | 23% | 10% | |
| Meteor Cave, ordinary | 21% | 56% | 40% | 42% | 35% | |
| Crystal Crossing, ordinary, Lv 30 | 27% | 56% | 42% | 44% | 33% | |
| Concealed Ruins, ordinary | 2% | 15% | 8% | 2% | 4% | |

| Levels 36-50, strong | Before | ×1.5 (now) | ×1.7 | ×1.9 | ×2.1 | ×2.4 |
|---|---|---|---|---|---|---|
| Dark Crater | 60% | 81% | 79% | 71% | 75% | 52% |
| Great Canyon | 79% | 96% | 94% | 96% | 98% | 85% |
| Lush Prairie, Lv 40 | 92% | 100% | 98% | 96% | 98% | 88% |
| Northern Desert | 50% | 98% | 90% | 92% | 83% | 73% |

| Levels 36-50, ordinary | Before | ×1.5 (now) | ×1.8 | ×2.1 | ×2.4 |
|---|---|---|---|---|---|
| Dark Crater | 0%, 12.6 | 2%, 17.9 | 4%, 15.5 | 0%, 13.8 | 0%, 12.3 |
| Great Canyon | 2%, 13.4 | 29%, 18.5 | 13%, 17.1 | 15%, 15.7 | 6%, 13.5 |
| Lush Prairie, Lv 44 | 38%, 18.9 | 65%, 21.4 | 52%, 21.0 | 42%, 19.5 | 29%, 18.0 |
| Northern Desert | 0%, 13.5 | 6%, 19.2 | 2%, 17.5 | 4%, 16.0 | 2%, 14.6 |

| Levels 51 and up | Before | ×1.4 (now) | ×1.6 | ×1.8 | ×2 | ×2.4 |
|---|---|---|---|---|---|---|
| Steam Cave, strong | 38%, 25.8 | 81%, 29.2 | 69%, 28.2 | 65%, 28.1 | 63%, 28.1 | 44%, 26.6 |
| Sky Peak 7th Pass, strong | 4%, 18.0 | 38%, 29.9 | 25%, 26.5 | 17%, 24.2 | 15%, 24.0 | 8%, 21.5 |
| Thunderwave Cave, strong, Lv 70 | 0%, 11.4 | 0%, 20.1 | 0%, 18.3 | 0%, 16.1 | 0%, 14.3 | 0%, 13.3 |
| Barren Valley, strong | 0%, 13.6 | 8%, 33.6 | 0%, 27.1 | 0%, 24.2 | 4%, 23.2 | 0%, 19.2 |
| Snow Path, strong | 0%, 8.4 | 0%, 16.5 | 0%, 14.5 | 0%, 12.0 | 0%, 11.6 | 0%, 9.9 |
| Desert Region, strong | 0%, 7.7 | 0%, 14.5 | 0%, 13.0 | 0%, 11.6 | 0%, 10.7 | 0%, 8.9 |
| Crystal Cave Depths, strong | 0%, 9.5 | 0%, 24.5 | 0%, 19.7 | 0%, 18.1 | 0%, 16.8 | 0%, 14.0 |
| Steam Cave, ordinary | 0%, 12.4 | 2%, 19.7 | 0%, 17.3 | 0%, 16.1 | 0%, 14.8 | 0%, 12.6 |
| Sky Peak 7th Pass, ordinary | 0%, 6.1 | 0%, 11.9 | 0%, 9.4 | 0%, 8.5 | 0%, 7.8 | 0%, 6.0 |
| Thunderwave Cave, ordinary, Lv 70 | 0%, 4.8 | 0%, 8.5 | 0%, 7.3 | 0%, 6.6 | 0%, 6.4 | 0%, 4.7 |

#### `pnpm sim:wild-moves`

Mew and Celebi at the dungeon's level plus 6 (100 at most), with no bag. 60
runs, mean floor and clears. All rows are changed together, written 16-35 /
36-50 / 51 and up.

| Dungeon, dungeon level | Before | Now, 1.2 / 1.5 / 1.4 | **1.4 / 1.8 / 1.8** | 1.6 / 2.1 / 2 | 1.8 / 2.4 / 2.4 |
|---|---|---|---|---|---|
| Tiny Woods, 3 | 3.0, 100% | 3.0, 100% | 3.0, 100% | 3.0, 100% | 3.0, 100% |
| Meteor Cave, 23 | 13.4, 7% | 19.0, 98% | 18.9, 97% | 17.8, 67% | 16.9, 45% |
| Concealed Ruins, 30 | 6.7, 0% | 20.1, 2% | 18.9, 2% | 14.4, 0% | 11.4, 0% |
| Great Canyon, 39 | 15.2, 0% | 18.3, 72% | 17.4, 43% | 15.3, 32% | 13.6, 15% |
| Lush Prairie, 40 | 18.4, 78% | 19.3, 92% | 18.8, 85% | 18.0, 77% | 16.3, 53% |
| Northern Desert, 45 | 15.1, 0% | 21.3, 8% | 18.1, 0% | 16.5, 0% | 15.4, 2% |
| Treeshroud Forest, 50 | 14.9, 0% | 21.8, 52% | 20.8, 35% | 18.6, 25% | 16.2, 5% |
| Steam Cave, 54 | 10.5, 0% | 17.4, 8% | 12.8, 0% | 12.3, 2% | 8.9, 0% |
| Sky Peak 7th Pass, 59 | 6.2, 0% | 8.5, 0% | 5.8, 0% | 4.5, 0% | 4.1, 0% |
| Thunderwave Cave, 66 | 2.1, 0% | 3.1, 0% | 1.9, 0% | 1.6, 0% | 1.4, 0% |
| Snow Path, 87 | 2.3, 0% | 5.3, 0% | 3.7, 0% | 3.5, 0% | 2.7, 0% |
| Deep Limestone Cavern, 94 | 2.8, 0% | 6.6, 0% | 5.4, 0% | 4.6, 0% | 3.8, 0% |

- **This is the reason to stop at ×1.8.** With no bag, Sky Peak 7th Pass and
  Thunderwave Cave are already back to where they were before the healing. ×2
  makes them harder than that.
- **×1.6 is the gentler choice** for 51 and up: 14.9, 7.2 and 2.2 in Steam Cave,
  Sky Peak 7th Pass and Thunderwave Cave.
- The old ×2 came from another question: how hard the late dungeons were before
  wild Pokémon got their new move draw (`wild-move-variance.md` §8).
- Which moves wild Pokémon use hardly changes. At the recommended values, a
  species' own commonest move and the regular attack both stay within 3 points
  of today's share.

These runs roll no weather, and the limits below apply to every table here. On
today's code Magma Cavern reads 83% where the table under "Dungeons" says 88%.
That table's own harness gives 83% now too, and Treeshroud Forest still matches.

### What the sims leave out

They heal on the walk only, so a partner's healing during a fight is missing and
the real gain is a little larger. Quick Healer, the exclusive items and Wish are
not in them. Read the rows against each other, not as a promised clear rate.

## Open items

- none (measured on 2026-12-29, under "Wild Pokémon damage, measured again";
  the owner decides first, then the change is filed): raise
  `enemyDamageScalarByLevel` to ×1.4, ×1.8 and ×1.8. No value has changed.
- none (proposed in the final message): an upper stop on stacked boosts. Ice
  Body wins back half its HP in one hailstorm at level 100. Explorers of Sky
  stops at max HP / 30 a turn.
