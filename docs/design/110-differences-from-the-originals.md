# 110. Where this game differs from the original Mystery Dungeon games

**Each row is true for the date it was checked (2026-12-29 unless it says
otherwise). Rules changing in the next release (healing while walking, vitamins,
partner pickup, screens with items, Primal forms) must be checked again before
any wiki page is made from this list.**

_Provenance: **asked for by the owner on 2026-12-29**: "if we move away from the
original games, those differences must be tracked, in the wiki and in the
codebase". Written that day by an automated job (fleet job 12408). It decides
nothing. Each row says who decided, and "no decision found" means just that.
The same day the owner chose to keep the list in the codebase only, with no wiki
page for now: "a lot of these details aren't up to date with our new changes"._

## The rule for this list

- **Every change to a rule that differs from the originals adds or edits a row
  here, in the same pull request.** So does a change that brings a rule back to
  the original: its row goes.
- **The original is Explorers of Sky first.** Another game is named where the
  rule comes from it.
- **A source, or nothing.** Give the file in the decompiled game. If nobody has
  read the original, the rule goes in "Not compared yet", never in the tables.
- **Name the `BALANCE` key** where there is one. No test holds this list to the
  code, so the key is how the next reader checks a value.

## How to read it

"Here" was checked against the code on 2026-12-29 at `6600f2295`. The letter
says where the original's rule was read:

- **D**: read again for this list, on 2026-12-29, in the decompiled game
  (pret/pmd-sky at `0952645`) with the names of pmdsky-debug. A bare file name
  is under `src/`. A constant in capitals is a value in `asm/overlay_10_*.s`.
- **R**: taken from the document named, which gives its own source. Not read
  again here.

A turn count from the game's data is `[low, high)`, so `[10, 12)` is 10 or 11.
The game adds one before it starts counting.

## 1. Fighting

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Damage formula | Adds: about 0.6 × (Attack + power) − Defense ÷ 2, plus a term for level. **D** `CalcDamage`, `overlay_29_0230BBAC.c` | The main games', `calculatePMDDamage`. A hit is worth about half as much of the target's HP | The game holds every generation, and only the main games have numbers for all of them | Owner, doc 01, 2026-07-05; kept 2026-12-06 |
| Move power and stats | A scale of its own (Tackle 6). **R** doc 01 | The main games' (Tackle 40), stats at `BALANCE.statIv` 15 | Goes with the formula | Owner, doc 83 §6(a) |
| How hard foes hit | × 64/85 for anyone off the team. **D** same file | The same, then × 0.9 to 1.5 by level (`BALANCE.enemyDamageScalarByLevel`), and × 0.85 at range (`BALANCE.enemyRangedPenalty`) | The main games' numbers were made for one against one | Owner, 2026-12-13 and 2026-12-20 |
| Strong moves early | No limit. **R** wild-move-variance.md §5 | A foe's moves are held to a power by dungeon level (`BALANCE.enemyMoveBpCapByDL`) | So an early foe cannot use a finisher | Owner, doc 01 |
| Boss HP | 0.4 to 1.7 times a wild one's in the early dungeons. **R** doc 01 | × 3, and 1.5 more for each teammate (`BALANCE.bossHpMultiplier`, `BALANCE.bossHpPerExtraMember`); halved in four early dungeons | A boss is the end of every dungeon, and often a legendary | Owner, doc 03; 2026-12-06 and 2026-12-09 |
| Critical hits | Each move has its own chance. **D** `crit_chance` in `CalcDamage` | 12% for all (`BALANCE.critRate`), 30% for the "high" ones (`BALANCE.highCritRate`) | Newer moves have no Explorers number | Doc 16, 2026-09-17 |
| Super Luck | +10 points. **D** `SUPER_LUCK_CRIT_RATE_BOOST` | +15 (`BALANCE.abilities.superLuckCritBonus`) | "Our pick" in the code | No decision found |
| Frisk | A team member's regular attack names the item the foe holds, or hints at a Treasure Box. **D** `TryActivateFrisk`, `special_move_types.c` | Shows the items lying on the floor on its player's map (`revealsOnMap`) | A player's idea. Foes here rarely hold anything | Owner, 2026-12-29 |
| Type-Advantage Master | The chance becomes 40%. **D** `TYPE_ADVANTAGE_MASTER_CRIT_RATE` | +15 points (`iqCritBonus`) | None written down | No decision found |
| Stat stages | Two tables inside the formula. +4 Defense is nearly a wall. **R** doc 01 row 12 | One table on the damage: +10 is × 1.85, −10 is × 0.5 | Its Defense table would give × 37 in our formula | Owner, 2026-12-07 |
| Aggressor, Defender | Move a stage. **R** doc 01 row 3 | × 1.2 and × 0.8 on the stats | The skills change the stats, which damage reads | Doc 01, 2026-12-07 |
| Erratic Player | Counts when the attacker or the target has it. **R** doc 01 row 7d | Only the attacker's counts, and a weakness with a resistance is × 1 | The second half: a near-even hit should be even | Second half: owner, 2026-12-10. First half: no decision found |
| Guts and a burn | A burned Guts holder is weakened too. **R** doc 01 row 16 | It is not | Guts should be a gain | Owner, 2026-12-20 |
| One-hit knockouts | A flat 20%. **R** doc 83 §4.5 | 20%, +1 for each level above the target, to 50% (`BALANCE.ohkoAccuracyMax`); never on a boss or a higher level | A level gap should matter | Doc 83, 2026-12-05 |
| Wild Pokémon asleep | Each species has its own chance, mostly 8%. **R** doc 02 §5.2 | 12, 10 or 8% by dungeon level (`BALANCE.wildSleepByDL`); a newcomer is always awake | A new player meets one early | Owner, 2026-12-24 |

## 2. Conditions

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| How many at once | Sleep, burn and freeze are three groups, and one of each can hold. **D** `sleep_class_status`, `burn_class_status`, `frozen_class_status` | One of sleep, poison, burn, paralysis, freeze and petrification (`STATUS_META`, `major`) | The document calls it the originals' own rule. It is not | Doc 07 §2. Worth another look |
| Paralysis | Cannot attack at all, `[1, 2)` turns. **D** `MonsterCannotAttack`, `dungeon_capabilities_3.c`; `PARALYSIS_TURN_RANGE` | Loses half its turns, never two running, for 4 to 7 (`BALANCE.paralysisSkipChance`) | Costs about as many turns, as in the main games | Doc 83, 2026-12-05 |
| Infatuation | Cannot attack while it lasts. **D** `MonsterCannotAttack` | Loses half its turns (`BALANCE.infatuationSkipChance`) | One Attract should not cost five turns | Doc 30 G4b |
| Freeze | `[3, 5)` turns. **D** `FROZEN_TURN_RANGE` | 1 to 3 | Bulbapedia says 1 to 3, and the code followed it | Doc 83, 2026-12-05. The game's data says otherwise |
| Petrified foe | Until something hits it (127, never counted down). **D** `PETRIFIED_TURN_RANGE`, `overlay_29_02311C28.s` | 10 turns at most, never a boss | None written down | Doc 07 §1 |
| Leech Seed | 10 HP every 2 turns, for `[10, 12)` turns, at any distance. **D** `ActivateEndOfTurnEffects`, `overlay_29_02311010.c` | 1 HP every 4 turns (`BALANCE.leechSeedDamage`), with no end, only in the same room or beside | The code took 1 HP for the original's | No decision found |
| Reflect, Light Screen | `[10, 12)` turns. **D** | 8 (`BALANCE.screenTurns`) | The code took "around 8" for the original's | No decision found |
| Safeguard, Mist | `[15, 20)` and `[10, 14)`. **D** | 8 each (`BALANCE.safeguardTurns`, `BALANCE.mistTurns`) | None written down | No decision found |
| Taunt, Encore | `[10, 12)` and 10. **D** | 5 and 4 (`BALANCE.tauntTurns`, `BALANCE.encoreTurns`) | None written down | No decision found |
| Bind, Wrap and the like | 5 or 6 HP every 2 turns. **D** `CONSTRICTION_DAMAGE`, `WRAP_DAMAGE` | 1/16 of max HP every turn, at least 2 (`BALANCE.bindMaxHpFraction`) | A flat number means nothing at a high level | Owner, 2026-12-20 |
| Ingrain | 10 HP every 5 turns, for `[15, 30)`. **D** `INGRAIN_BONUS_REGEN` | 2 HP every 2 turns, for 10 (`BALANCE.ingrainHeal`) | None written down | No decision found |
| Rest | Sleeps `[1, 4)` turns. **D** `REST_TURN_RANGE` | 3 (`BALANCE.nappingTurns`) | One length, so it is a known price | Doc 30 G4d |
| Nightmare | `[4, 8)` turns. **D** | 4, and 3 HP every 2 turns (`BALANCE.nightmareTurns`) | Damage on top, so it is shorter | Doc 30 G4d |
| Blinker, Muzzled | 10 turns each. **D** | 15 and 12 (`BALANCE.blinkerTurns`, `BALANCE.muzzledTurns`) | A short blind would be no trouble | Doc 30 G4d |
| Invisible | `[20, 30)`. **D** | 12, the whole team (`BALANCE.invisibleTurns`) | It covers everybody | Doc 30 G4d |
| Magnet Rise, Embargo | `[4, 10)` each. **D** | 10 each (`BALANCE.magnetRiseTurns`) | None written down | No decision found |
| Smokescreen, Sleepless | `[1, 4)`; until the floor ends. **D** `SMOKESCREEN_TURN_RANGE`, `SLEEPLESSNESS_TURN_RANGE` | 10 each | None written down | Doc 30 §1.1, 2026-09-28 |
| Speed up, slow down | `[8, 10)` and `[6, 8)`. **D** | 10 each (`BALANCE.travelSpeedBoostTurns`, `BALANCE.travelSpeedSlowTurns`) | "A guess" in the code; a fixed count draws no random number | Owner's playtest, 2026-10-06 |
| Curse on a boss | A quarter of max HP. **D** same file as Leech Seed | 1/16 (`BALANCE.curseBossMaxHpFraction`) | One move would take a quarter of a raid | 2026-12-20 |
| Just cured | Nothing stops it from landing again. **R** doc 83 §5.1 | Not before the Pokémon has had a turn | Nobody should be held for good | Doc 83, 2026-12-05 |
| Sandstorm and hail | 3 HP every 10 turns. **D** `BAD_WEATHER_DAMAGE`, `weather_damage_counter` | 1 HP every 7 (`BALANCE.damagingWeatherTickEvery`); snow does it too | It stops the natural healing of whoever it hurts (`BALANCE.stormHealing`) | Owner, 2026-12-29 |

## 3. Moves

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Strength | Throws the foe, as Fling does. **D** jump table of `ExecuteMoveEffect`; `DoMoveHurl`, `overlay_29_0232D1DC.c` | A plain hit | Fling already throws, and it did nothing to a lone foe | Owner, 2026-12-25 |
| Knock Off | No damage, only the item. **D** `DoMoveKnockOff`, `overlay_29_0232A524.s` | A hit, and the item | Wild Pokémon rarely hold one | Owner, 2026-12-25 |
| Wrap | No damage of its own, and holds the user too. **D** `DoMoveWrap`, `overlay_29_0232B6A4.c` | A hit, and holds only the target | Two bodies doing nothing is only a wait | Owner, 2026-12-25 |
| Last Resort | Needs another move at 0 PP. **R** doc 83 §3.18 | Needs every other move used on this floor | Most would never use it | Owner, 2026-12-25 |
| Outrage, Thrash, Petal Dance | Each strike has the move's whole power. **R** doc 83 §3.1 | 0.32 of it (`BALANCE.rampageStrikePowerFactor`) | "2 to 5 weaker hits" | Owner, 2026-12-21 |
| Two-turn moves | The hit is doubled. **D** `SOLARBEAM_DAMAGE_MULTIPLIER` and the like | Not doubled | The main games' power already counts the wait | Doc 83 §3.8 |
| Confused while charging a two-turn move | The leader loses the charge. **D** `HasStatusThatPreventsLeaderActing`, `status_checks.c` | The move goes off, the way it was aimed | A two-turn move keeps its aim to the release | Doc 83 §3.8 |
| Paralyzed, infatuated, held by Wrap or running away while charging a two-turn move | Loses the charge. **D** `ExecuteMonsterAction`, `overlay_29_022FE4BC.s`; `MonsterCannotAttack`, `dungeon_capabilities_3.c` | Paralyzed or infatuated, loses it only on a turn the state takes. Held or running away, it goes off. Asleep, frozen, petrified, flinching or paused, it is lost as in the original | These states do not stop every attack here | Owner, 2026-12-30, for the lost turn; doc 83 §3.8 |
| Bide, on a turn its user cannot act | Goes on counting, and pays nothing back only if the user cannot attack when it ends. **D** `overlay_29_02311010.c` | The wait ends and what it stored is gone | One rule for every charge | Owner, 2026-12-30 |
| Encored into another move while charging a two-turn move | Refused, and loses the charge. **D** `ov29_02324BE8`, `overlay_29_02324BE8.s` | It goes off | None written down | No decision found |
| Synthesis, Moonlight, Morning Sun | A fixed amount by weather: 50 clear, 80 in sun. **D** `SYNTHESIS_HP_RESTORATION_TABLE` | Half, three quarters or a quarter of max HP (`BALANCE.weatherHealShare`) | 10 HP in the rain is nothing at a high level | Owner, 2026-12-10 |
| Growth | Sp. Atk alone. **R** doc 83 §3.18 | Attack and Sp. Atk, twice as much in sun | As in the newer games | Owner, 2026-12-10 |
| Protect again and again | Another move resets it. **R** doc 83 §3.14 | So do 2 turns without a guard (`BALANCE.protectStreakResetTurns`) | Walking away gives it back | Doc 83 |
| Surf and some 20 others | Mostly the tile in front. **R** doc 83 §3.17 | The reach of a later Mystery Dungeon game | Copied from the later lists | No decision found |
| Hyper Voice, Snore, Eruption | The tile in front. **D** `waza_p.bin` | All 8 tiles around | As in Super Mystery Dungeon, and for Hyper Voice Gates to Infinity | Owner, 2026-12-30 and 2026-12-31 |
| Move ranks | None: a move grows only with Ginseng. **D** `struct move` | Grow with use, five ranks (`BALANCE.moveRanks.powerPercent`) | Asked for on Discord; Rescue Team DX has it | Owner, 2026-12-12 |
| Moves since then | None | Held to its shapes: chances to 30% (`BALANCE.nonEosStatusChanceCap`), 5 strikes (`BALANCE.moveRules.hitCap`), stages (`BALANCE.nonEosStages.singleStatCap`) | So a new move is not stronger than an old one | Doc 83 §4, 2026-12-05 |
| Moves left out | All of its own | Some, each with its reason (`WITHHELD_MOVE_REASONS`): Skill Swap, Stealth Rock, Snatch | The game cannot play them right | Doc 06 §3.10 |
| Second ability | Its own list. **R** doc 16 | The first two of today's main games | One rule for every generation | `eosAbilities`, #5647 |

## 4. Levels and IQ

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Experience for a knockout | By the foe's level alone. **D** `GetExp`, `main_0205283C.c` | The same to dungeon 7 (`BALANCE.openingExpPace.fullThroughIndex`), then the main games' formula (`BALANCE.expFormula.scale`), which weighs your level | Its pace ran 4 to 9 levels over the next dungeon | Owner, 2026-12-26 |
| Half experience | For a foe no move was used on. **D** `exp_yield`, `overlay_29_02308FBC.c` | Only when regular attacks did all the damage (`BALANCE.regularOnlyExpScale`) | A thrown item, a trap or a tick keeps the whole award | Owner, 2026-12-07 |
| Level curve | One for each species. **R** doc 01 | One for all, level cubed | Shared with other games of ours, and every save is on it | Doc 01 |
| First clear | No cap | Held to the recommended level, from level 70 on (`BALANCE.firstClearCapMinRecommendedLevel`) | A first visit should be a fight | Owner, 2026-09-28 and 2026-10-06 |
| Level-up moves | Its own lists. **R** doc 16 | The newest main games' | One rule for old and new Pokémon | Owner, 2026-12-14 |
| Egg moves | Never taught again. **R** doc 91 | Electivire sells them (`BALANCE.eggMoveCost`) | A move should not be lost for good | Owner, 2026-12-25 |
| Gummis | A 25% chance to raise a stat too. **D** `GUMMI_STAT_BOOST_CHANCE`, `overlay_29_0231CBEC.s` | IQ and Belly only | None written down | No decision found |
| Belly from a Gummi | Depends on the eater's type. **D** `GUMMI_BELLY_RESTORE_TABLE` | Always 20 (`BALANCE.gummiDungeonBelly`) | One number to know | Doc 06 |
| Five IQ skills | Escapist, Collector, Item Master, Item Catcher, Nature Gifter have their own rules. **R** doc 30 §1.5 | The nearest thing this game can do (`IQ_SKILLS_ADAPTED`) | What they act on is not here | Doc 30, 2026-11-18 |
| Last IQ skills | None for groups A, C, D, E, F and G | Berry Booster, Giant Toppler, Nimble Stepper, Big-Hit Softener, Sly Dodger at 900 IQ (`BALANCE.lastIqSkills`, switched off) | Forgotten Pokémon get a strong last skill too | Owner, 2027-01-01 |

## 5. The team

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Size | 4. **D** `MAX_TEAM_MEMBERS`, `include/dungeon.h` | 3 (`MAX_PARTY_SLOT`, counted from 0) | Bigger teams made bosses easy; 4 was tried for a day | Owner, 2026-12-19 |
| Who can join | The foe is next to the leader, and in sight. **D** `RecruitCheck`, `dungeon_recruitment.c` | Any knockout by the leader (`RECRUIT_KNOCKOUTS`) | Simpler to see | Doc 03 §3 |
| A species you have | Half the chance. **D** same function | The same chance (`wildRecruitChance`) | None written down | No decision found |
| Friend Bow | +5 points. **D** `FRIEND_BOW_FAST_FRIEND_BOOST` | +10 | None written down | Doc 03 |
| Team rank | Adds nothing. **D** same function | Up to +5 points (`RANK_TIERS`) | A rank should pay | Owner, doc 04 |
| Species since then | None | A chance from their base stats (`recruitBase`) | They need one | Doc 16 |
| Shiny Pokémon | Not compared | Always ask to join, from any knockout by the leader | A missed roll lost it for good | Owner, 2026-12-06 |
| In a dungeon with others | One player | Each player brings one Pokémon | Full teams made bosses easy | Doc 10 §1 |
| Mega Evolution | None | The leader, for the rest of the dungeon | From the main games | Doc 30 |
| Lycanroc | Not in it | Its form is the hour's, once | The owner's own rule | Owner, 2026-12-14 and 2026-12-19 |

## 6. HP, Belly and the bag

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Healing while walking | Max HP ÷ 200 a turn, so 200 turns for anyone. **D** `TickStatusAndHealthRegen`, `overlay_29_02311088.s` | The same, and never less than 1 HP every 6 turns (`BALANCE.naturalRegenShare`, `naturalRegenEveryTurns`): faster under 34 HP | Beginners keep the rate they had | Owner, 2026-12-29 |
| What stops it | Poison, bad poison, Heal Block. **D** same function | Those, a burn, an empty Belly, and the leader's own attack | None written down | No decision found |
| Rain Dish | Four times as fast. **D** `RAIN_ABILITY_BONUS_REGEN`, −150 | Twice (`BALANCE.abilities.rainDishRegenScalar`) | "Our pick" in the code | No decision found |
| Ice Body | Twice as fast. **D** `ICE_BODY_BONUS_REGEN`, −100 | Four times (`BALANCE.abilities.iceBodyRegenScalar`) | Bulbapedia says four | No decision found |
| Belly | Each Pokémon has one, and only the leader's drains. **D** `ActivateEndOfTurnEffects` | One for the team | Partners never go hungry | Belly audit, 2026-12-12 |
| Bag size | 16 to 48, by the story. **D** `BAG_CAPACITY_TABLE`, `main_020517D4.c` | 28 to 56, by team rank | Ranks open it here, and new players ran out of room | Owner, doc 04; 2026-12-24 |
| Stacks | Every item takes a slot; only throwing items come in numbers. **D** `AddItemToBag`, `main_0200F874.c` | A stack for each kind, with its own limit (`BALANCE.bagLimits`) | So the bag is not all apples | Doc 30; owner, 2026-12-24 to 27 |
| Setting out | The bag as it is | One stack of each item | Hoards made deep runs too easy | Owner, 2026-12-25 |
| Storage | 64 to 1,000 items, by rank. **D** `RANK_UP_TABLE`, `asm/main_rodata_020A2808.s` | 200 to 1,000 stacks | Many more kinds of item | Owner, 2026-12-27 |

## 7. Items

| Item | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Reviver Seed | All PP back. **D** `RestorePpAllMovesSetFlags`, `overlay_29_02308FBC.c` | Half; a Max Reviver Seed gives all | Room for the better seed | Doc 06 §3 |
| Sitrus Berry | 100 HP, and +2 max HP at full HP. **D** `SITRUS_BERRY_HP_RESTORATION` | 200 HP | The Oran Berry is 100 | No decision found |
| Berries that cure | Cure only. **D** `ApplyPechaBerryEffect` and the like | Also guard for 100 turns (`BALANCE.berryGuardTurns`) | A Heal Seed did all they did | Owner, 2026-12-23 |
| Chesto Berry | Keeps awake, until the floor ends. **D** `overlay_29_0231CBC8.c` | Wakes, and guards for 100 turns | As the other berries | As above |
| Protein, Iron, Calcium, Zinc | +3. **D** `PROTEIN_STAT_BOOST` | +1 | "Rare" in the first plan | Doc 06 §2 |
| Life Seed | +3 max HP. **D** `LIFE_SEED_HP_BOOST` | +5 (`BALANCE.lifeSeedMaxHp`) | The code took 5 for the original's | No decision found |
| Stun Seed | Petrifies. **D** `overlay_29_0231CBC8.c` | Paralyzes | None written down | No decision found |
| Violent, Vile Seed | To the top, to the bottom. **D** `ApplyViolentSeedEffect`, `overlay_29_0231CBEC.s` | 3 stages (`BALANCE.violentSeedStages`, `BALANCE.vileSeedStages`) | "Eat one seed, win the floor" | Doc 06 §3.9 |
| Blast Seed | 35 eaten, 25 thrown. **D** `EATEN_BLAST_SEED_DAMAGE`, `THROWN_BLAST_SEED_DAMAGE` | 40 both ways | None written down | No decision found |
| Gravelerock, Geo Pebble | 20 and 10 damage. **D** `GRAVELEROCK_DAMAGE`, `GEO_PEBBLE_DAMAGE` | 10 and 6 | None written down | No decision found |
| Throwing | Hits 90% of the time. **D** `THROWN_ITEM_HIT_CHANCE` | Always hits | None written down | No decision found |
| Iron Thorn, Silver Spike | Stop at the first body. **R** the wiki's item table | Go through | Told apart from the stones | Doc 06 §3 |
| No-Slip Cap | A chance that climbs each turn. **D** `ActivateEndOfTurnEffects` | 10% a turn (`BALANCE.noSlipCapStickyChancePerTurn`) | Between our guess and the original | Owner, 2026-12-23 |
| X-Ray Specs | Items and Pokémon. **R** doc 06 §3.7 | Those and buried items, never the stairs | The hidden stairs should be found | Doc 06 §3.7 |
| Treasure Box | An ordinary item about 4 times in 10. **R** doc 88 | 2 in 10 (`BALANCE.exclusiveItems.treasureBoxOrdinaryShare`), and half the rest fit the foe | Hunting should pay | Owner, 2026-12-22 |
| Croagunk's swaps | 150 Poké, and a few each day. **R** doc 88 §11.2 | Free, all of them | The items are the price | Owner, 2026-12-21 |
| Exclusive items in chambers | In dungeons we do not have. **R** doc 88 §5.1 | Our deepest dungeon of that theme | The place is missing | Owner, 2026-12-12 |
| Fairy exclusive items | None | A family of four | The type is here | Owner, 2026-12-12 |
| Food and band prices | Apple 25, Big Apple 50. **R** food-supply.md | 40 and 120; the four +10 bands 1,900 | Our own economy | #7681, owner, 2026-12-23 |
| A Pokémon's gender | Set when it joins, and nothing found that changes it. **R** doc 111 §2 | The Mirror Ribbon changes it in town, where the species has both (`BALANCE.genderItem`, still off) | The owner asked for the item | Owner, 2026-12-29 |
| Missing | Tight Belt, Diet Ribbon, Heal Ribbon, Munch Belt, Pass Scarf, Mobile Scarf. **R** belly-costs.md | None of them | The Mobile Scarf is held: a Ghost walks through walls already | Owner, 2026-12-19 |

## 8. Floors, traps and fainting

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Poké after a defeat | Half is lost. **D** `MainGame`, `asm/overlay_10_022C2588.s` | All of it (`BALANCE.collapseMoneyLossPct`); the bank is safe | A reason to use the bank | Doc 03 §4 |
| Items after a defeat | Each has a 50% chance to go. **D** `DEFEAT_ITEM_LOSS_CHANCE` | Half of each kind, rounded against you (`BALANCE.collapseItemLossPct`). Held items stay, until `BALANCE.collapseTakesHeldItems` gives each a 50% chance to go | No dice for the bag | Doc 03 §4 |
| New wild Pokémon | Every 36 turns, to 15 on a floor, or 4 with a Monster House. **D** `SPAWN_COOLDOWN`, `SPAWN_CAP_NO_MONSTER_HOUSE` | Every 55 (`BALANCE.reinforcementIntervalTurns`), to 8 (`BALANCE.maxEnemiesAfterReinforcements`) | 36 taxed people who explore | `balance.config.ts` |
| Traps early on | By the floor's own data. **R** monster-house-vs-eos.md | None to dungeon level 8, then more (`BALANCE.floorHazardsByDL`) | Asked for on Discord | Owner, 2026-12-04 |
| Wonder Tiles | One of a floor's traps, never promised. **R** `balance.config.ts` | That, and 15% of floors get one more (`BALANCE.wonderTileFloorChance`) | Asked for on Discord | Owner, 2026-12-04 |
| Traps in a Monster House | Mostly Wonder Tiles. **R** monster-house-vs-eos.md | Mostly real, so 2 at most | A small room had six | 2026-12-20 |
| Monster House chance | Its own on each floor. **R** monster-house-vs-eos.md | The same in the 46 dungeons we share, 5% elsewhere | "Original Monster House rates" | Owner, 2026-12-22 |
| Kecleon Shops | Mostly 5 to 10% of floors. **R** `balance.config.ts` | 10% (`BALANCE.kecleonShopFloorChance`) | One number for every dungeon | Owner, 2026-12-22 |
| Loot | A list for each floor. **R** loot-pool-sources.md | A pool by theme and depth, with signature items | 104 dungeons, and 46 with a list | Owner, 2026-12-09 |
| Hidden trap under a thrown item | Found. **R** doc 30 §1.2 | Not found | The owner's choice | Owner, 2026-12-22 |
| Eggs | Hatch at the Day Care, after 6 to 9 days out. **R** doc 91 | After about a day, and 250 steps in the bag (`BALANCE.eggs.hatchSteps`) | One real day, and a walk | Owner, 2026-12-13 |
| Camera | Fixed | Fixed, unless the leader holds Farsight Specs (`BALANCE.dungeonZoomRequiresSpecs`) | Zooming out made a floor a map | Owner, 2026-09-20 |

## 9. Ranks and rescues

| Rule | Explorers of Sky | Here | Why | Decided |
|---|---|---|---|---|
| Rank points | 100, 300, 1,600, 3,200, 5,000, 7,500, 10,500, 13,500 and on to 100,000. **D** `RANK_UP_TABLE` | 100, 300, 800, 2,000, 4,000, 7,500, 12,000, 20,000, 35,000 (`RANK_TIER_RP`) | Ten ranks, made for this game | Owner, doc 04 |
| Rescue codes | Wonder Mail. **R** doc 16 | Codes of our own, and jobs on a board | Its codes cannot name a newer Pokémon | Doc 16, 2026-09-21 |
| Shortcuts on a long rescue | Not compared | 10 to 20 floors skipped, from Diamond rank or after 10 clears of the dungeon (`BALANCE.rescueShortcuts.enabled`) | A rescue can be 98 floors deep | Owner, doc 105, 2026-12-25 |

## 10. Things the originals do not have

Parties of players, Zosma, trading and the Guild Register; crafting; the home
and its yard; the café's kitchen; Marowak's Colosseum; the weekly raid; seeded
runs; the story. Each has its own document in the [index](README.md).

The Pit of 104 Trials has rules of its own (docs 97, 103, 104 and 106): level-5
copies, 500 turns a floor (`BALANCE.pitFloorTurnLimit`), its own experience
(`BALANCE.pitExp.scale`), rest floors, a restock and only shiny recruits.

## Not compared yet

The code has these rules, and nobody has read the original's.

- A Summon Trap is spent after two uses (`BALANCE.trapSummonUses`).
- A blast trap takes a share of max HP (`BALANCE.trapExplosionHpFraction`).
- The Secret Bazaar charges Poké (`BALANCE.secretBazaarPrices.heal`).
- Stealing from Kecleon costs rank points (`BALANCE.kecleonTheftRpPenaltyPer100`).
- Electivire charges for a forgotten move (`BALANCE.relearnCost`). Doc 30 calls
  the original's free, with no source.
- Linking moves in a dungeon takes a Link Box
  (`BALANCE.linkBoxRequiredInDungeon`), from Rescue Team.
- When the Luminous Spring opens, and how a shiny is met.

## What this list found

Reading the game's data again turned up places where our own words were wrong.
The first two were put right with this document. No rule or number changed.

- **food-supply.md §9** said a defeat costs every item in the original. It
  costs each with a 50% chance, and half the Poké.
- **`balance.config.ts`** called three numbers the original's that are not:
  Leech Seed's 1 HP, the Life Seed's +5, and "around 8 turns" for the screens.
  It also called Scope Lens's figure unknown. It is 15 points, the same as ours.
- **The wiki** called six items the same as in Explorers of Sky whose numbers
  differ: the Life Seed, Blinker Seed, Gravelerock, Geo Pebble, Petrify Orb and
  Invisify Orb. Each now says its difference (`EXPLORERS_DIFFERENT`, owner,
  2026-12-28).

## Open items

- none (owner's call): the rows marked "No decision found". Leech Seed is the
  largest gap: about 50 HP a use in the original, 1 HP every 4 turns here.
- none (owner's call): one major condition at a time. Doc 07 took it for the
  originals' rule.
- none (waiting for the owner): healing while walking, in
  [PR 3808](https://github.com/brother-bill/pmd-online/pull/3808). Its row
  changes with it.
- none (owner, 2026-12-29: not now): a wiki page for players. Check the rows
  again first.
- none (proposed in the pull request of this document): the rules under "Not
  compared yet".
