# Multi-hit and multi-turn moves at one scale: Outrage against Rollout

**On `main` today, no: Outrage is far stronger than Rollout, at 4.4 times the HP per use and per PP (61.6 against 14.1), 2.6 times per turn over ten turns (37.3 against 14.3), and 1.9 times over a full PP bar (370 against 197).**
**With PR #3623, yes: Outrage becomes the weaker one, by 9% per use and per PP (61.6 against 67.6), 45% per turn over ten turns (37.3 against 67.4), and 61% over a full PP bar (370 against 946), and it is the only one of the two that confuses its user.**

Report only, 2026-12-25: no move was changed. It answers the owner's question on row w319 about Rollout and Ice Ball in PR #3623 and PR #3625. Measured on `main` at 56c027afa and on PR #3623 at 2abda52df. Neither PR was merged that day, and PR #3625 changes neither move.

## What to do

1. **Leave the rampage moves alone.** Outrage, Petal Dance, Raging Fury and Thrash fit the rule below as they are.
2. **Lower Rollout and Ice Ball in PR #3623** from 30 to 20 power a strike before it merges. A use then averages 46.8 HP instead of 67.6.
3. **Fix a bug this report found.** Thirteen moves that always strike two or three times deal two or three times the damage they should. Surging Strikes averages 170 HP a use, 4.4 times Slash. See [the bug](#the-bug-thirteen-moves-count-their-strikes-twice).
4. **Trim Scale Shot and Triple Axel** slightly.

## Was Outrage nerfed?

Its damage was not, but its price went up.

| Outrage | HP per use | HP per turn, 10 turns | After it |
|---|---|---|---|
| Before 2026-12-21: one strike at 120 power | 59.8 | 59.9 | nothing |
| Draft that never reached `main`: 2 to 5 strikes at 120 | 188.2 | 114.0 | confusion |
| Now: 2 to 5 strikes at 38 | 61.6 | 37.3 | confusion |

- **The rule then:** the owner asked for "2 to 5 weaker hits" on 2026-12-21. Each strike is the move's listed power times 0.32 (`BALANCE.rampageStrikePowerFactor`), one over the average of 3.1 strikes, so a use adds up to about one hit at the listed power. Thrash strikes three times. The user is confused once a strike has landed.
- **Where it landed:** PR #3084, merged through #3245. PR #3241 was the batch before it and has no rampage change.
- **Why Rollout differs:** Rollout and Ice Ball got Explorers of Sky's five rising strikes in PR #3623, but each strike kept its full 30 power. The "weaker hits" rule was never applied to them.
- The first row is Double-Edge's measurement, which has the same power and accuracy as the old Outrage. The second is today's code with the strike power set to 120.

## How it was measured

- The real `CombatResolver`, 2,000 seeded uses a move, the same seeds for every move. The ten-turn column is 400 seeded fights with the real confusion rolls. Every average is good to within 1.6 HP, and most to well under 1.
- A Lv 30 Sandshrew hits a Lv 30 Meowth with 68 HP, the pair PR #3623 used. **Slash averages 38.4 HP**, the 38 HP yardstick.
- To compare moves and not users, both bodies are typeless with no ability, and special moves use the same attack and defense numbers as physical ones. So every move is neutral with no same-type bonus.
- The foe is given enough HP to take the whole use, so a percentage above 100 is a knockout with damage to spare. Side effects on the foe (poison, stat drops) are switched off.
- The comparison holds at other levels. At Lv 10, 30, 50 and 80, Outrage is 1.56 to 1.69 times Slash, and PR #3623's Rollout 1.57 to 1.74 times.
- The harness is [`multi-hit-measure.spec.ts.txt`](multi-hit-measure.spec.ts.txt).

How to read the tables:

- **Accuracy:** "each" means one roll per strike, and a miss does not end the use. Only PR #3623's Rollout and Ice Ball stop at a miss.
- **HP per PP** is the average per use, since every use costs 1 PP. The full-bar column is that times the move's PP.
- **Turns locked** is 0 everywhere: no move here holds its user, so a use is always one turn.
- **Learners** counts species by level-up, then by egg, and says if there is a TM.

### Rampages, Rollout, Ice Ball and Uproar

| Move | Type | Learners | Strikes per use (landed) | Accuracy | Average HP | Median HP | 95th percentile | × Slash | HP per turn, 10 turns | PP | HP per full PP bar | Turns locked / after it |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Outrage | Dragon | 39 + 11 egg, TM | 2 to 5 (3.1) | 100, each | 61.6 (91%) | 57 (84%) | 102 (150%) | 1.60 | 37.3 | 6 | 370 | 0 / confusion |
| Petal Dance | Grass | 17 + 3 egg | 2 to 5 (3.1) | 100, each | 61.6 (91%) | 57 (84%) | 102 (150%) | 1.60 | 37.3 | 9 | 555 | 0 / confusion |
| Raging Fury | Fire | 3 | 2 to 5 (3.1) | 100, each | 61.6 (91%) | 57 (84%) | 102 (150%) | 1.60 | 37.3 | 10 | 616 | 0 / confusion |
| Thrash | Normal | 67 + 40 egg | 3 (3.0) | 100, each | 59.1 (87%) | 57 (84%) | 71 (104%) | 1.54 | 36.9 | 12 | 709 | 0 / confusion |
| Rollout, `main` | Rock | 53 + 40 egg | 1 (0.9) | 90 | 14.1 (21%) | 15 (22%) | 22 (32%) | 0.37 | 14.3 | 14 | 197 | 0 / none |
| Rollout, PR #3623 | Rock | 53 + 40 egg | up to 5, ends at a miss (3.7) | 90, each | 67.6 (99%) | 86 (126%) | 104 (153%) | 1.76 | 67.4 | 14 | 946 | 0 / none |
| Ice Ball, `main` | Ice | 0 + 8 egg | 1 (0.9) | 90 | 14.1 (21%) | 15 (22%) | 22 (32%) | 0.37 | 14.3 | 15 | 212 | 0 / none |
| Ice Ball, PR #3623 | Ice | 0 + 8 egg | up to 5, ends at a miss (3.7) | 90, each | 67.6 (99%) | 86 (126%) | 104 (153%) | 1.76 | 67.4 | 15 | 1013 | 0 / none |
| Uproar | Normal | 46 + 28 egg, TM | none: a status move | sure hit | 0 | 0 | 0 | 0 | 0 | 17 | 0 | 0 / none |

Uproar deals no damage here: it keeps the team awake, as in Explorers of Sky.

PR #3623's Rollout is also the less steady one. It does nothing on 11% of uses, but its median use (86 HP) is well above Outrage's (57), and 64% of uses would knock out this Meowth from full HP, against 35%.

**Rollout also comes much earlier.** Of the 64 Pokémon and forms that learn it by level, 55 have it by Lv 15 (median Lv 8). Outrage's median is Lv 67. At Lv 10, PR #3623's Rollout averages 23.6 of this Meowth's 29 HP, where Slash averages 15.0.

### Two to five strikes

| Move | Type | Learners | Strikes per use (landed) | Accuracy | Average HP | Median HP | 95th percentile | × Slash | HP per turn, 10 turns | PP | HP per full PP bar | Turns locked / after it |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Arm Thrust | Fighting | 10 | 2 to 5 (3.1) | 100, each | 25.2 (37%) | 23 (34%) | 42 (62%) | 0.66 | 24.8 | 10 | 252 | 0 / none |
| Barrage | Normal | 0 | 2 to 5 (2.7) | 85, each | 21.4 (32%) | 21 (31%) | 38 (56%) | 0.56 | 21.1 | 12 | 257 | 0 / none |
| Bone Rush | Ground | 4 | 2 to 5 (2.8) | 90, each | 35.9 (53%) | 35 (51%) | 62 (91%) | 0.94 | 35.3 | 8 | 287 | 0 / none |
| Bullet Seed | Grass | 33 + 7 egg, TM | 2 to 5 (3.1) | 100, each | 40.1 (59%) | 37 (54%) | 67 (99%) | 1.04 | 39.4 | 10 | 401 | 0 / none |
| Comet Punch | Normal | 2 + 3 egg | 2 to 5 (2.7) | 85, each | 26.8 (39%) | 26 (38%) | 48 (71%) | 0.70 | 26.4 | 10 | 268 | 0 / none |
| Double Slap | Normal | 3 + 7 egg | 2 to 5 (2.7) | 85, each | 21.4 (32%) | 21 (31%) | 38 (56%) | 0.56 | 21.1 | 10 | 214 | 0 / none |
| Fury Attack | Normal | 31 + 4 egg | 2 to 5 (2.7) | 85, each | 21.4 (32%) | 21 (31%) | 38 (56%) | 0.56 | 21.1 | 12 | 257 | 0 / none |
| Fury Swipes | Normal | 69 + 10 egg | 2 to 5 (2.5) | 80, each | 25.4 (37%) | 24 (35%) | 46 (68%) | 0.66 | 24.8 | 10 | 254 | 0 / none |
| Icicle Spear | Ice | 5 + 10 egg, TM | 2 to 5 (3.1) | 100, each | 40.1 (59%) | 37 (54%) | 67 (99%) | 1.04 | 39.4 | 8 | 321 | 0 / none |
| Pin Missile | Bug | 25 + 10 egg | 2 to 5 (3.0) | 95, each | 38.2 (56%) | 36 (53%) | 65 (96%) | 0.99 | 37.3 | 10 | 382 | 0 / none |
| Rock Blast | Rock | 29 + 8 egg, TM | 2 to 5 (2.8) | 90, each | 35.9 (53%) | 35 (51%) | 62 (91%) | 0.94 | 35.3 | 10 | 359 | 0 / none |
| Scale Shot | Dragon | 1, TM | 2 to 5 (2.8) | 90, each | 35.9 (53%) | 35 (51%) | 62 (91%) | 0.94 | 35.3 | 20 | 719 | 0 / none |
| Spike Cannon | Normal | 0 | 2 to 5 (3.1) | 100, each | 35.0 (51%) | 32 (47%) | 58 (85%) | 0.91 | 34.4 | 10 | 350 | 0 / none |
| Tail Slap | Normal | 5 + 2 egg | 2 to 5 (2.7) | 85, each | 34.1 (50%) | 34 (50%) | 60 (88%) | 0.89 | 33.6 | 10 | 341 | 0 / none |
| Water Shuriken | Water | 2 | 2 to 5 (3.1) | 100, each | 25.2 (37%) | 23 (34%) | 42 (62%) | 0.66 | 24.8 | 20 | 504 | 0 / none |

### Always two, three or five strikes

‡ These numbers include [the bug](#the-bug-thirteen-moves-count-their-strikes-twice).

| Move | Type | Learners | Strikes per use (landed) | Accuracy | Average HP | Median HP | 95th percentile | × Slash | HP per turn, 10 turns | PP | HP per full PP bar | Turns locked / after it |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Bonemerang ‡ | Ground | 2 | 2 (1.8) | 90, each | 93.0 (137%) | 97 (143%) | 128 (188%) | 2.42 | 92.4 | 14 | 1302 | 0 / none |
| Double Hit ‡ | Normal | 35 + 11 egg | 2 (1.8) | 90, each | 65.8 (97%) | 69 (101%) | 89 (131%) | 1.71 | 65.3 | 13 | 855 | 0 / none |
| Double Iron Bash ‡ | Steel | 1 | 2 (2.0) | 100, each | 123.7 (182%) | 119 (175%) | 155 (228%) | 3.22 | 123.9 | 5 | 619 | 0 / none |
| Double Kick ‡ | Fighting | 45 + 22 egg | 2 (2.0) | 100, each | 64.7 (95%) | 62 (91%) | 81 (119%) | 1.69 | 64.4 | 14 | 906 | 0 / none |
| Dragon Darts ‡ | Dragon | 1 | 2 (2.0) | 100, each | 103.2 (152%) | 99 (146%) | 129 (190%) | 2.69 | 102.7 | 10 | 1032 | 0 / none |
| Dual Chop ‡ | Dragon | 3 | 2 (1.8) | 90, each | 76.2 (112%) | 79 (116%) | 105 (154%) | 1.98 | 75.6 | 15 | 1143 | 0 / none |
| Dual Wingbeat ‡ | Flying | 5, TM | 2 (1.8) | 90, each | 76.2 (112%) | 79 (116%) | 105 (154%) | 1.98 | 75.6 | 10 | 762 | 0 / none |
| Fury Cutter | Bug | 44 + 8 egg | 2 (1.9) | 95, each | 21.2 (31%) | 21 (31%) | 28 (41%) | 0.55 | 21.1 | 12 | 254 | 0 / none |
| Gear Grind ‡ | Steel | 3 | 2 (1.7) | 85, each | 87.9 (129%) | 96 (141%) | 127 (187%) | 2.29 | 87.1 | 15 | 1318 | 0 / none |
| Population Bomb | Normal | 2 | 5 (4.5) | 90, each | 50.2 (74%) | 52 (76%) | 62 (91%) | 1.31 | 50.1 | 10 | 502 | 0 / none |
| Surging Strikes ‡ | Water | 1 | 3 (3.0) | 100, each | 169.5 (249%) | 170 (250%) | 183 (269%) | 4.41 | 169.5 | 5 | 848 | 0 / none |
| Tachyon Cutter ‡ | Steel | 1 | 2 (2.0) | 100, each | 103.2 (152%) | 99 (146%) | 129 (190%) | 2.69 | 102.7 | 10 | 1032 | 0 / none |
| Triple Axel | Ice | 0, TM | 3, rising (2.7) | 90, each | 60.4 (89%) | 63 (93%) | 81 (119%) | 1.57 | 60.1 | 10 | 604 | 0 / none |
| Triple Dive ‡ | Water | 1 | 3 (2.8) | 95, each | 138.5 (204%) | 140 (206%) | 172 (253%) | 3.61 | 138.2 | 10 | 1385 | 0 / none |
| Triple Kick | Fighting | 2 | 3, rising (2.7) | 90, each | 31.7 (47%) | 33 (49%) | 43 (63%) | 0.83 | 31.6 | 15 | 476 | 0 / none |
| Twin Beam ‡ | Psychic | 2 | 2 (2.0) | 100, each | 84.6 (124%) | 81 (119%) | 106 (156%) | 2.20 | 84.1 | 10 | 846 | 0 / none |
| Twineedle ‡ | Bug | 1 + 4 egg | 2 (2.0) | 100, each | 52.0 (76%) | 50 (74%) | 66 (97%) | 1.35 | 52.1 | 10 | 520 | 0 / none |

### Plain hits, for scale

| Move | Type | Learners | Strikes per use (landed) | Accuracy | Average HP | Median HP | 95th percentile | × Slash | HP per turn, 10 turns | PP | HP per full PP bar | Turns locked / after it |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Slash | Normal | 100 + 19 egg | 1 (1.0) | 100 | 38.4 (56%) | 35 (51%) | 55 (81%) | 1.00 | 38.3 | 11 | 423 | 0 / none |
| Double-Edge | Normal | 126 + 70 egg, TM | 1 (1.0) | 100 | 59.8 (88%) | 57 (84%) | 86 (126%) | 1.56 | 59.9 | 12 | 717 | 0 / none |
| Dragon Claw | Dragon | 31 + 3 egg, TM | 1 (1.0) | 100 | 40.2 (59%) | 38 (56%) | 58 (85%) | 1.05 | 40.3 | 10 | 402 | 0 / none |
| Rock Slide | Rock | 60 + 48 egg, TM | 1 (0.9) | 90 | 33.3 (49%) | 35 (51%) | 53 (78%) | 0.87 | 33.8 | 13 | 433 | 0 / none |
| Tackle | Normal | 333 | 1 (1.0) | 100 | 20.7 (30%) | 20 (29%) | 30 (44%) | 0.54 | 20.7 | 30 | 621 | 0 / none |

### With real users

Lv 30 on a Lv 30 Snorlax (140 HP), with the user's own stats and same-type bonus.

| User and move | HP per use | HP per turn, 10 turns |
|---|---|---|
| Dragonite, Outrage | 91.7 | 55.6 |
| Dragonite, Dragon Claw | 61.8 | 61.9 |
| Golem, Rollout on `main` | 19.8 | 20.1 |
| Golem, Rollout in PR #3623 | 95.6 | 95.4 |
| Golem, Rock Blast | 50.7 | 49.8 |
| Golem, Rock Slide | 47.0 | 47.7 |
| Miltank, Rollout in PR #3623 | 41.6 | 41.5 |
| Miltank, Rollout on `main` | 8.9 | 9.0 |

## The bug: thirteen moves count their strikes twice

Combat asks the damage library for one strike at a time (`hitsOverride: 1` in `pmd-damage.ts`). `@smogon/calc` ignores that request when the dex gives a fixed strike count, and returns the whole use. Combat then strikes two or three times with it. A two-strike move deals double and a three-strike move triple.

- **Hit by it:** Bonemerang, Double Hit, Double Iron Bash, Double Kick, Dragon Darts, Dual Chop, Dual Wingbeat, Gear Grind, Surging Strikes, Tachyon Cutter, Triple Dive, Twin Beam and Twineedle.
- **Not hit:** every 2 to 5 strike move, the rampages, Rollout, Ice Ball, Fury Cutter, Population Bomb, Triple Kick and Triple Axel.
- **It reaches wild Pokémon and bosses too**, since they strike through the same code. The partner's move choice and the wiki's damage calculator use the same damage call.
- **Fix tried in a throwaway checkout:** pass `multihit: 1` in the move's overrides when one strike is asked for. The thirteen fell to the numbers in the next table, and every other move's numbers stayed the same.
- **Players will feel it.** Double Kick (45 species by level-up) and Double Hit (35) lose half their damage.

## One rule for the family

"A plain hit of the same PP" is the median of the game's adjacent, single-strike damaging moves in that PP range, measured the same way:

| PP | Plain hit, HP per use | Moves measured |
|---|---|---|
| 1 to 7 | 50.2 | 21 |
| 8 to 11 | 40.1 | 91 |
| 12 to 15 | 35.6 | 79 |
| 16 and up | 25.4 | 68 |

**The rule:**

1. **Average per use, misses included: 0.5 to 1.3 times a plain hit of the same PP.**
2. **A move that confuses its user may go up to 1.7 times.** Confusion costs the user about 40% of its damage over ten turns, so 1.7 up front is still less than 1.3 without it.
3. **No more than one use in twenty above 150% of a same-level target's HP**, on this Meowth. That is where Head Smash sits, one of the hardest plain hits (150 power, 151%).

These limits were chosen after seeing the numbers. 1.3 and 1.7 are set so that moves nobody has complained about stay put, and 0.5 so that the weak early moves do. Outrage and Petal Dance sit right at the 150% limit, so they have no room to grow.

**17 moves change and 21 do not.** Uproar is left out, since it deals no damage. The rule's numbers for the changed moves were measured in the engine, with the bug fixed.

| Move | PP | Plain hit | Today | Today ÷ plain | Rule | Rule ÷ plain | 95th percentile under the rule | Change |
|---|---|---|---|---|---|---|---|---|
| Ice Ball | 15 | 35.6 | 14.1 (PR 67.6) | 0.40 (PR 1.90) | 46.8 | 1.31 | 73 (107%) | strike power 30 to 20 |
| Rollout | 14 | 35.6 | 14.1 (PR 67.6) | 0.40 (PR 1.90) | 46.8 | 1.31 | 73 (107%) | strike power 30 to 20 |
| Scale Shot | 20 | 25.4 | 35.9 | 1.41 | 31.4 | 1.24 | 54 (79%) | strike power 25 to 21 |
| Triple Axel | 10 | 40.1 | 60.4 | 1.51 | 51.2 | 1.28 | 69 (101%) | strikes ×1, ×1.75, ×2.4 instead of ×1, ×2, ×3 |
| Bonemerang | 14 | 35.6 | 93.0 | 2.61 | 46.1 | 1.29 | 64 (94%) | each strike counted once |
| Double Hit | 13 | 35.6 | 65.8 | 1.85 | 32.4 | 0.91 | 44 (65%) | each strike counted once |
| Double Iron Bash | 5 | 50.2 | 123.7 | 2.46 | 61.3 | 1.22 | 77 (113%) | each strike counted once |
| Double Kick | 14 | 35.6 | 64.7 | 1.82 | 31.9 | 0.90 | 40 (59%) | each strike counted once |
| Dragon Darts | 10 | 40.1 | 103.2 | 2.57 | 51.1 | 1.27 | 64 (94%) | each strike counted once |
| Dual Chop | 15 | 35.6 | 76.2 | 2.14 | 37.5 | 1.05 | 52 (76%) | each strike counted once |
| Dual Wingbeat | 10 | 40.1 | 76.2 | 1.90 | 37.5 | 0.94 | 52 (76%) | each strike counted once |
| Gear Grind | 15 | 35.6 | 87.9 | 2.47 | 43.5 | 1.22 | 63 (93%) | each strike counted once |
| Surging Strikes | 5 | 50.2 | 169.5 | 3.38 | 55.5 | 1.11 | 60 (88%) | each strike counted once |
| Tachyon Cutter | 10 | 40.1 | 103.2 | 2.57 | 51.1 | 1.27 | 64 (94%) | each strike counted once |
| Triple Dive | 10 | 40.1 | 138.5 | 3.45 | 45.2 | 1.13 | 56 (82%) | each strike counted once |
| Twin Beam | 10 | 40.1 | 84.6 | 2.11 | 41.6 | 1.04 | 53 (78%) | each strike counted once |
| Twineedle | 10 | 40.1 | 52.0 | 1.30 | 25.5 | 0.64 | 33 (49%) | each strike counted once |
| Arm Thrust | 10 | 40.1 | 25.2 | 0.63 | 25.2 | 0.63 | 42 (62%) | none |
| Barrage | 12 | 35.6 | 21.4 | 0.60 | 21.4 | 0.60 | 38 (56%) | none |
| Bone Rush | 8 | 40.1 | 35.9 | 0.90 | 35.9 | 0.90 | 62 (91%) | none |
| Bullet Seed | 10 | 40.1 | 40.1 | 1.00 | 40.1 | 1.00 | 67 (99%) | none |
| Comet Punch | 10 | 40.1 | 26.8 | 0.67 | 26.8 | 0.67 | 48 (71%) | none |
| Double Slap | 10 | 40.1 | 21.4 | 0.53 | 21.4 | 0.53 | 38 (56%) | none |
| Fury Attack | 12 | 35.6 | 21.4 | 0.60 | 21.4 | 0.60 | 38 (56%) | none |
| Fury Cutter | 12 | 35.6 | 21.2 | 0.59 | 21.2 | 0.59 | 28 (41%) | none |
| Fury Swipes | 10 | 40.1 | 25.4 | 0.63 | 25.4 | 0.63 | 46 (68%) | none |
| Icicle Spear | 8 | 40.1 | 40.1 | 1.00 | 40.1 | 1.00 | 67 (99%) | none |
| Outrage | 6 | 50.2 | 61.6 | 1.23 | 61.6 | 1.23 | 102 (150%) | none |
| Petal Dance | 9 | 40.1 | 61.6 | 1.54 | 61.6 | 1.54 | 102 (150%) | none |
| Pin Missile | 10 | 40.1 | 38.2 | 0.95 | 38.2 | 0.95 | 65 (96%) | none |
| Population Bomb | 10 | 40.1 | 50.2 | 1.25 | 50.2 | 1.25 | 62 (91%) | none |
| Raging Fury | 10 | 40.1 | 61.6 | 1.54 | 61.6 | 1.54 | 102 (150%) | none |
| Rock Blast | 10 | 40.1 | 35.9 | 0.90 | 35.9 | 0.90 | 62 (91%) | none |
| Spike Cannon | 10 | 40.1 | 35.0 | 0.87 | 35.0 | 0.87 | 58 (85%) | none |
| Tail Slap | 10 | 40.1 | 34.1 | 0.85 | 34.1 | 0.85 | 60 (88%) | none |
| Thrash | 12 | 35.6 | 59.1 | 1.66 | 59.1 | 1.66 | 71 (104%) | none |
| Triple Kick | 15 | 35.6 | 31.7 | 0.89 | 31.7 | 0.89 | 43 (63%) | none |
| Water Shuriken | 20 | 25.4 | 25.2 | 0.99 | 25.2 | 0.99 | 42 (62%) | none |

- **Rollout and Ice Ball** fail both ways: too weak on `main` (0.40) and too strong in the PR (1.90). Damage moves in steps at this level: 19 power gives 41.6 HP and 20 gives 46.8, which is 1.31 and counts as 1.3.
- **Triple Axel** ignores a lower strike power, because the damage library sets its power by name. Its rising steps have to change instead.
- **After the change**, Outrage deals 1.3 times Rollout's HP per use, and Rollout wins over a long fight (46.7 HP a turn against 37.3) because it does not confuse. Over a full bar Rollout deals 655 HP to Outrage's 370, because it has 14 PP to Outrage's 6.

### If the weak moves should come up too

A floor of 0.75 instead of 0.5 would also raise eight moves: Arm Thrust, Barrage, Comet Punch, Double Slap, Fury Attack, Fury Cutter, Fury Swipes and Twineedle. I recommend 0.5. The common ones are early moves: Fury Cutter, Fury Attack and Fury Swipes are learned at a median of Lv 1, 12 and 14. Raising them would make early wild Pokémon hit harder too.

## Open items

- #7915 Rollout and Ice Ball: lower the strike power from 30 to 20 in PR #3623, if the owner takes the rule.
- none (no ticket yet, proposed in this job's report): fix the thirteen moves that count their strikes twice.
- none (no ticket yet, proposed in this job's report): the owner's answer on the rule, then Scale Shot, Triple Axel and a spec that holds the whole family to it.
