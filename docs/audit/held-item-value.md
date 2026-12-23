# Held item value: the +10 bands, Pierce Band and Friend Bow (2026-12-23)

A player told the owner on Discord on 2026-12-23 that the +10 bands are cheap
and flatten the early game, that Pierce Band is only good early, and that
Friend Bow should be tied to a quest. The owner approved this look the same
day. The report itself changed nothing. Choices 1 and 2 shipped the same day,
the second at a lower number than proposed ([what shipped](#what-shipped)).

Measured on `main` at 5843515f3.

## Recommended choices

| #   | Item                                               | Today                            | Recommended                                                                                                        |
| --- | -------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Power Band, Special Band, Defense Scarf, Zinc Band | buy 800, sell 250, +10           | **buy 1,900**, sell 250, +10                                                                                       |
| 2   | Pierce Band                                        | thrown items pierce              | thrown items pierce, **and the holder's throws do 4% more damage per level above 20** (×1.8 at Lv 40, ×3 at Lv 70) |
| 3   | Friend Bow                                         | given automatically at Gold rank | **reaching Gold opens a short quest, and the quest gives the bow**; every other source stays                       |

The player is right about the bands early on, right about Pierce Band, and
partly right about Friend Bow: Gold rank already guarantees one, but nothing
in the story marks it.

1. **Bands: raise the price, keep the strength.** At Lv 5 to 10 a +10 band
   adds 50% to 90% to a hit, and 800 Poké is in hand after two dungeons. At
   1,900 it comes after about four. Nobody's band gets weaker.
2. **Pierce Band: let it grow.** Thrown damage is a fixed number, so it fades
   as foes gain HP. The three best throwing items also pierce without the
   band.
3. **Friend Bow: swap the Gold gift for a quest.** Every player still gets
   one at the same rank.

## The ticket's numbers, checked

All of them hold on `main`. Three details matter for the choices:

-   At the lowest ranks, each of the four bands is on the green counter about 6%
    of days. Any one of
    the four is there on 22% of days, or 54% if the player also pays for both
    daily refreshes (100 and 150 Poké). For Power or Special Band alone it is
    11% and 31%.
-   Power Band has more sources than the other three. Silver rank gives one,
    the first Dojo win over Team Alakazam gives one, and it is one of the five
    prizes in a Nifty, Heavy or Dainty Box.
-   Friend Bow on the board comes only from 5★ notices, which are all in the
    last 19 dungeons (86 to 104).

## 1. What +10 does

**Method.** Every quiz starter, at the evolution its level allows, used its
best move against every wild species on the middle floor of a dungeon of about
its level. The damage comes from `calculateMatchup`, which runs the same code
as a real strike. The band is whichever of Power and Special helps more.
"Hits to knock out" uses the average roll and the floor's spawn weights. No IQ
skills, vitamins or critical hits.

| Level (dungeon)       | Typical attack stat | Average hit, no band → +10 | Gain     | Hits to knock out | Foes down in two hits |
| --------------------- | ------------------- | -------------------------- | -------- | ----------------- | --------------------- |
| 5 (Tiny Woods)        | 11                  | 7.1 → 13.5                 | **+90%** | 2.7 → 1.7         | 45% → 95%             |
| 10 (Deep Dark Crater) | 18                  | 7.7 → 11.6                 | **+51%** | 5.9 → 4.1         | 3% → 15%              |
| 20 (Magma Cavern)     | 40                  | 17.7 → 22.5                | +27%     | 4.7 → 3.8         | 7% → 20%              |
| 40 (Lush Prairie)     | 98                  | 68.3 → 75.9                | +11%     | 2.4 → 2.2         | 63% → 73%             |
| 70 (Dark Hill)        | 168                 | 113.0 → 120.3              | +6%      | 2.5 → 2.4         | 67% → 73%             |

The band matters most when it is cheapest to reach, and hardly at all late.

Defense Scarf and Zinc Band follow the same shape. With the one that matches
the incoming move, average damage taken falls 18% at Lv 5, 33% at Lv 10, 24%
at Lv 20, 11% at Lv 40 and 7% at Lv 70.

**Whole runs.** The opening sim (`src/testing/opening-sim`), with the band on
the leader only and the tutorial's bag, 222 runs per number:

| Dungeon, team level                         | Clears, no band | +5   | +10     |
| ------------------------------------------- | --------------- | ---- | ------- |
| Tiny Woods, as the tutorial leaves the team | 100%            | 100% | 100%    |
| Frosty Forest, Lv 7                         | 84%             | 92%  | 94%     |
| Mt. Thunder, Lv 9                           | 42%             | 60%  | **74%** |
| Mt. Blaze, Lv 10                            | 75%             | 87%  | 93%     |
| Western Cave, Lv 11                         | 29%             | 42%  | **51%** |

Each number can be off by about 3 points either way. The sim fights in open
rooms, so read the gaps, not the exact rates.

### When a new player has the money

Income for one first clear of each dungeon, spending nothing: Poké piles
(average of 12 sampled runs that pick up every one), the clear reward and the
guardian's one-time gift. The tutorial's 300 is the start. Board jobs, sold
loot and Bronze rank's 500 come on top, so a real player can be faster.

| After first clearing | Earned there | Total     |
| -------------------- | ------------ | --------- |
| The tutorial         | 300          | 300       |
| Tiny Woods           | 387          | 687       |
| Frosty Forest        | 523          | **1,210** |
| Mt. Thunder          | 650          | 1,860     |
| Mt. Blaze            | 820          | **2,680** |
| Western Cave         | 971          | 3,651     |

At 800 the first band is affordable after the second dungeon, at about
Lv 7 to 8. At 1,900 it is after the fourth, or the third with one small job or
sale. The counter still has to stock one that day.

The free Power Bands come later: Silver rank needs 300 rank points, and Team
Alakazam fights at Lv 48 to 50.

## 2. Explorers of Sky

| Item          | Ours: effect                           | Sky: effect                              | Ours: buy / sell | Sky: buy / sell |
| ------------- | -------------------------------------- | ---------------------------------------- | ---------------- | --------------- |
| Power Band    | +10 Attack                             | +12                                      | 800 / 250        | 2,500 / 250     |
| Special Band  | +10 Sp. Atk                            | +12                                      | 800 / 250        | 3,000 / 300     |
| Defense Scarf | +10 Defense                            | +8                                       | 800 / 250        | 2,500 / 250     |
| Zinc Band     | +10 Sp. Def                            | +8                                       | 800 / 250        | 3,000 / 300     |
| Pierce Band   | thrown items pierce, stopping at walls | pierces, walls too, but not thrown rocks | 1,500 / 450      | 8,000 / 600     |
| Friend Bow    | +10 points recruit chance              | +5 points                                | 3,000 / 900      | 6,500 / 650     |

-   **Our bands cost about a third of Sky's.** Our sell prices already match.
-   **Sky's damage formula adds, ours multiplies.** Sky's +12 is worth a similar
    amount of damage at every level: about 8 a hit before type and other
    multipliers. Ours is a share of the hit, so +10 nearly doubles a Lv 5 hit.
-   **Where Sky puts them.** The bands lie on many dungeon floors (Power Band
    in about 60 places). Pierce Band is sold in one place, Zero Isle South 90F
    to 98F. Friend Bow is found at Zero Isle and a few other late spots, and
    Bulbapedia lists it as a Recycle Shop prize. None of the pages read ties it
    to a story quest.
-   **Thrown items.** Sky's thorns and spikes go through its damage formula with
    the thrower's Attack, so they grow with the thrower. Its rocks do a fixed 10
    (Geo Pebble) or 20 (Gravelerock). All of ours are fixed.

## 3. Options for the +10 bands

| Option                          | Price           | Strength                | Availability                    | Effect                                                                       |
| ------------------------------- | --------------- | ----------------------- | ------------------------------- | ---------------------------------------------------------------------------- |
| **A. Price only (recommended)** | 800 → **1,900** | +10, unchanged          | unchanged                       | First band after about four dungeons, not two                                |
| B. Sky's price                  | 800 → 2,500     | +10, unchanged          | unchanged                       | Same timing as A without side income, but reshuffles the daily board (below) |
| C. Weaker                       | 800, unchanged  | +10 → **+5**            | unchanged                       | Lv 5 gain falls from 90% to 45%, Lv 10 from 51% to 23%; at Lv 70 it is 3%    |
| D. Grows with the holder        | 800, unchanged  | +10 → **2 + level ÷ 5** | unchanged                       | A steadier gain at every level (below)                                       |
| E. Rarer                        | 800, unchanged  | +10, unchanged          | each band 6% → about 3% of days | Luck decides who gets one early                                              |

Option D, average hit gain:

| Level | Bonus, old → new | Gain, old → new |
| ----- | ---------------- | --------------- |
| 5     | +10 → +3         | 90% → 23%       |
| 10    | +10 → +4         | 51% → 19%       |
| 20    | +10 → +6         | 27% → 16%       |
| 40    | +10 → +10        | 11% → 11%       |
| 70    | +10 → +16        | 6% → 10%        |

D fixes the early spike and the late fade best, and is the one to pick if
price alone is not enough. It costs more: the bonus has to follow level-ups in
the middle of a run and match for every player in a party, and it weakens
bands that players below Lv 40 already own.

**Why 1,900 and not 2,500.** Items at 2,000 or more are in the board's "unique"
group. Crossing that line moves four items between reward groups, which
changes what every future daily notice pays and takes the bands off 3★ and 4★
notices. 1,900 stays in the "rare" group.

**What else a price change moves:**

-   **Bands already owned** keep working. The save stores only the item, so A, B
    and E leave them exactly as strong and selling for 250. C and D would change
    every owned band the day they ship.
-   **Kecleon Imports** charges half as much again: 1,200 → 2,850. Dungeon
    stalls mark up from the new price too. Player market limits follow it.
-   **Silver rank and the Dojo** still give a free Power Band, and it becomes
    worth more. That is fine at Silver. At the Dojo, a team that can beat
    Lv 50 gains only about 10% a hit from it, so C would make that prize close
    to nothing.
-   **Seeded runs** hand out bands in their kits. A, B and E do not touch them.
    C and D would change those runs, so the build would need to protect scores
    already on the boards.

## 4. Pierce Band

**Throwing does not keep up.** Throws needed to knock out a typical foe:

| Level | Foe HP | Gravelerock (10) | Iron Thorn (15) | Silver Spike (20) | Golden Thorn (35) | Average move, no band |
| ----- | ------ | ---------------- | --------------- | ----------------- | ----------------- | --------------------- |
| 5     | 14     | 2                | 1               | 1                 | 1                 | 7 damage              |
| 10    | 33     | 4                | 3               | 2                 | 1                 | 8 damage              |
| 20    | 59     | 6                | 4               | 3                 | 2                 | 18 damage             |
| 40    | 101    | 11               | 7               | 6                 | 3                 | 68 damage             |
| 70    | 174    | 18               | 12              | 9                 | 5                 | 113 damage            |

Up to about Lv 20 a Silver Spike hits harder than a typical move. By Lv 40 it
does under a third of one.

**The best throwing items do not need the band.** Iron Thorn, Silver Spike and
Golden Thorn already pierce. The band only changes rocks, Sticks, Corsola
Twigs, Cacnea Spikes, seeds and berries.

**It keeps one late use.** A thrown Sleep, Stun or Totter Seed affects every
foe on the line, and those effects do not fade with level. It still needs two
foes lined up, and the band takes the only held-item slot. The Pierce Hurler
IQ skill does the same for free, but needs 850 IQ and the right IQ group.

| Option                                          | Old          | New                                                             |
| ----------------------------------------------- | ------------ | --------------------------------------------------------------- |
| **A. Throws grow for the holder (recommended)** | fixed damage | +4% per level above 20, on top of piercing                      |
| B. Throws grow for everyone, as in Sky          | fixed damage | straight throws use the thrower's Attack; the band is unchanged |

Option A in numbers (damage, then throws to knock out a typical foe):

| Item         | Lv 20        | Lv 40, old → new | Lv 70, old → new |
| ------------ | ------------ | ---------------- | ---------------- |
| Gravelerock  | 10, 6 throws | 10 → 18, 11 → 6  | 10 → 30, 18 → 6  |
| Silver Spike | 20, 3 throws | 20 → 36, 6 → 3   | 20 → 60, 9 → 3   |
| Golden Thorn | 35, 2 throws | 35 → 63, 3 → 2   | 35 → 105, 5 → 2  |

A leaves the early game alone and gives the band a reason to stay on a
dedicated thrower. Even a Golden Thorn stays just under an average move. The
Power Pitcher IQ skill (×1.5) would multiply with it and pass one, which is a
fair payoff for a build around throwing. The price stays 1,500 / 450.

B is closer to Sky, but it makes throwing stronger for every team and leaves
the band as narrow as today.

### What shipped

The owner approved both on 2026-12-23, Pierce Band at +2% per level above 20
instead of 4%, on the condition that no throw passes an average move by more
than about 10%, and that the number goes down if one does.

**One does, so it shipped at +1%** (`BALANCE.pierceBandThrowDamagePerLevel`):
×1.2 at level 40, ×1.5 at 70, ×1.8 at 100. The throw that broke the rule is
the Blast Seed, which this report missed: it does 40 thrown, more than a Golden
Thorn. At +2% with Power Pitcher it does 84 against an average move's 65 at
level 40, 30% over, and 17% over at level 70. A Golden Thorn is 15% over at
level 40. At +1% the Blast Seed is 11% over at level 40, and every other throw
is under the average move from level 40 up.

Damage, throws to knock out a typical foe, and the share of an average move,
with the band:

| Item | Lv 20 | Lv 40 | Lv 70 | Lv 100 |
| --- | --- | --- | --- | --- |
| Average move | 18, 4 hits | 65, 2 hits | 103, 2 hits | 158, 2 hits |
| Gravelerock | 10, 7 throws, 56% | 12, 9 throws, 19% | 15, 12 throws, 15% | 18, 16 throws, 11% |
| Silver Spike | 20, 4 throws, 113% | 24, 5 throws, 37% | 30, 6 throws, 29% | 36, 8 throws, 23% |
| Golden Thorn | 35, 2 throws, 198% | 42, 3 throws, 65% | 53, 4 throws, 52% | 63, 5 throws, 40% |
| Blast Seed | 40, 2 throws, 226% | 48, 3 throws, 74% | 60, 3 throws, 59% | 72, 4 throws, 46% |
| Gravelerock, Power Pitcher | 15, 5 throws, 85% | 18, 6 throws, 28% | 23, 8 throws, 22% | 27, 11 throws, 17% |
| Silver Spike, Power Pitcher | 30, 3 throws, 169% | 36, 3 throws, 56% | 45, 4 throws, 44% | 54, 6 throws, 34% |
| Golden Thorn, Power Pitcher | 53, 2 throws, 299% | 63, 2 throws, 98% | 79, 3 throws, 77% | 95, 3 throws, 60% |
| Blast Seed, Power Pitcher | 60, 2 throws, 339% | 72, 2 throws, 111% | 90, 2 throws, 88% | 108, 3 throws, 69% |

-   **Level 20 is today's damage.** The band adds nothing there, so no value of
    the number changes that column. Throws beat an average move at low levels
    with or without the band, and up to about level 35 the best ones still do.
-   **How it was measured:** section 1's method again, for levels 20
    (Magma Cavern), 40 (Lush Prairie), 70 (Dark Hill) and 100 (Crystal Cave
    Depths). Only level-up evolutions are counted, which puts the average move
    at 65 and 103 where section 1 has 68 and 113, so the shares above are on
    the strict side. Other dungeons near level 40 vary: averaged over levels 38
    to 42 the move does 53, and the same Golden Thorn and Blast Seed are 18%
    and 35% over it.
-   **Who gets it:** the holder's own throws, nobody else's. On a party floor
    the host works the throw out from the thrower's level and held item, so
    every player sees one number. A Klutz holder gets nothing.
-   **Foes** can pick a Pierce Band up and hold it, but no foe ever throws an
    item, so it does nothing for them, as before.

`pierce-band-throws.spec.ts` holds the damage and the limit.

## 5. Friend Bow

| Source                          | How often it really gives one                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Gold rank (800 rank points)** | Always, once. The only source a player can count on                                                             |
| Nifty, Heavy or Dainty Box      | 1 in 5 per box. Picking up every item across the ten Act 1 dungeons once gives a 37% chance of at least one bow |
| Sealed chamber (needs a Key)    | 6% per chamber opened, through the box inside                                                                   |
| Kecleon Imports                 | On the stall about 1 day in 112, for 4,500 Poké. Pelipper's Post opens at Gold rank or after Buried Relic       |
| Board notice reward             | Almost never: 4 bows in ten simulated years of boards, all in the last 19 dungeons                              |

So most players get their first bow from Gold rank or a lucky box.

| Option                                              | Old                               | New                                                               |
| --------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------- |
| **A. A quest replaces the Gold gift (recommended)** | Gold gives 2,000 Poké and the bow | Gold gives 2,000 Poké and opens a one-job quest that pays the bow |
| B. A quest joins the others                         | one guaranteed bow, at Gold       | a second guaranteed bow from a quest at Silver (300 points)       |
| C. A quest replaces every source                    | five sources                      | quest only                                                        |

-   **A** gives the item the moment the player asked for, without making it rarer
    or adding a spare. Quests can already open at a rank and pay an item, so the
    work is mostly story text in three languages. Players already past Gold keep
    their bow; whether they also see the quest is a detail for the build. If they
    do, their second bow is worth 900 Poké.
-   **B** gives the bow earlier, but the second one is wasted: only the leader's
    counts.
-   **C** is not worth it. It takes a good prize out of the boxes, and removing
    the bow from the board or Imports reshuffles both for almost no gain.

## Limits

-   The matchups are averages over the starters. One strong or weak pairing can
    be far from them.
-   The income table assumes one clean clear of each dungeon. Fainting costs
    money, and repeating a dungeon earns it.
-   How often two foes stand in a line was not measured, so the value of
    piercing itself is described, not counted.

## Sources

-   **Ours:** `item-registry.ts`, `rank.config.ts`, `dojo.config.ts`,
    `balance.config.ts`, `treasure-rates.ts`, `board-rewards.ts`, `market.ts` and
    `item-use-handler.ts`. Shop odds over 20,000 seeded days, the board over
    3,650 days from 2026-12-23. The measuring script was temporary and is not
    committed.
-   **Sky's strengths:** the `pret/pmd-sky` disassembly
    (`POWER_BAND_STAT_BOOST`, `SPECIAL_BAND_STAT_BOOST`, `DEF_SCARF_STAT_BOOST`,
    `ZINC_BAND_STAT_BOOST`, `FRIEND_BOW_FAST_FRIEND_BOOST`, `GEO_PEBBLE_DAMAGE`,
    `GRAVELEROCK_DAMAGE`), with the damage formula as described by
    `pmdsky-debug`. The Friend Bow value is 50, read as tenths of a point.
-   **Sky's prices and places:** the Mystery Dungeon Franchise Wiki's Explorers
    of Sky pages for
    [Power Band](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Power_Band),
    [Special Band](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Special_Band),
    [Def. Scarf](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Def._Scarf),
    [Zinc Band](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Zinc_Band),
    [Pierce Band](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Pierce_Band)
    and [Friend Bow](https://mysterydungeonwiki.com/wiki/Explorers_of_Sky:Friend_Bow).

## Open items

Decided by the owner on 2026-12-23:

-   #7681 done: the four +10 bands cost 1,900. Pierce Band's holder throws
    harder at high levels, at +1% per level above 20 (the owner's +2% put a
    Blast Seed 30% over an average move, so the number was lowered).
-   #7682: reaching Gold rank opens a quest that gives the Friend Bow.
