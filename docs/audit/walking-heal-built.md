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

### What the sims leave out

They heal on the walk only, so a partner's healing during a fight is missing and
the real gain is a little larger. Quick Healer, the exclusive items and Wish are
not in them. Read the rows against each other, not as a promised clear rate.

## Open items

- none (proposed in the final message): measure wild Pokémon damage from level
  51 again, now that late dungeons are easier.
- none (proposed in the final message): an upper stop on stacked boosts. Ice
  Body wins back half its HP in one hailstorm at level 100. Explorers of Sky
  stops at max HP / 30 a turn.
