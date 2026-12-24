# Spawn variety and late-game loot: what repeats, and what to swap

**Built since, on 2026-12-23: see "What was built" near the end.** The rest of
this document is the report as written, and "today" in it means before that.

A report only: no spawn table, item row, balance number or player-facing text
changed. A player told the owner in Discord direct messages (2026-12-23) that
late dungeons feel the same, both in the Pokémon faced and the items found,
and named Vibrava as the mid-game repeat. The owner approved this
investigation the same day.

Measured on 2026-12-23 against `origin/main` at `5843515f3`, from
`dungeon-spawn-tables.generated.ts` and the floor-loot code itself.

## The answer

**The player is right on both counts.** The recommended choice is to build
all six proposals. Proposal 4 is the only one that gives up much of the
original game's data, and the others stand without it.

| #   | Proposal                                                                                 | Old                                                             | New              | Cost to Explorers of Sky faithfulness                         |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------- | ------------------------------------------------------------- |
| 1   | Keep hand edits in a file of their own (§4). Build it first                              | A regeneration deletes hand edits                               | It keeps them    | None                                                          |
| 2   | Mid-game: 36 swaps in 15 dungeons, #15 to #44 (§2.1)                                     | Vibrava in 9 dungeons                                           | Vibrava in 3     | None: our own tables                                          |
| 3   | Late game: 40 swaps in 21 dungeons, #54 to #104 (§2.2)                                   | Honchkrow, Drapion and Shuckle in 8, 7 and 7 of #53–#104        | 5, 3 and 3       | None: our own tables                                          |
| 4   | World Abyss (#30) stops being Concealed Ruins (#29) again: 7 species (§2.3)              | 85% alike                                                       | 50% alike        | **45% of World Abyss's spawns stop being Explorers of Sky's** |
| 5   | Five thin dungeons: raise their rare Pokémon (§2.4)                                      | Side Path is three species 90% of the time                      | 51%              | Small: nothing is removed, but the original species get rarer |
| 6   | Late-game loot: a real deep band, and three signature items for each of 30 dungeons (§3) | Level 40 and level 100 floors of one theme have pools 99% alike | 89% to 90% alike | None: Explorers of Sky's signature rows stay                  |

What 2 to 5 do together:

| Measure                                                                  | Old   | New   |
| ------------------------------------------------------------------------ | ----- | ----- |
| Species met properly (4% or more of spawns) in four or more dungeons     | 40    | 10    |
| The most dungeons any species is met properly in                         | 7     | 5     |
| Dungeon pairs that share 25% or more of their spawns                     | 19    | 8     |
| #15–#44: spawns the player already met properly in the last ten dungeons | 24.7% | 16.9% |
| #53–#104: the same                                                       | 17.5% | 12.3% |
| Species that are never above 2% of any dungeon's spawns                  | 319   | 255   |
| Species that lose their last dungeon                                     |       | none  |

**The last-but-one row is the bigger find.** Players want to meet the
Pokémon they like, and 319 of the 872 species the generator can use are never
above 2% of the spawns anywhere. Lucario, Milotic, Snorlax, Togekiss, Sylveon,
Greninja, Chandelure, Haxorus, Mimikyu and Dragapult are all on that list,
while Drapion is in 11 dungeons. So the newcomers below come from it first.

## How it was measured

-   **Share** is what the Dungeon Gate uses (`wildlife-tiers.ts`): a species'
    weight over the total on each floor, averaged over the dungeon's floors.
-   **Alike** adds up, for every species, the smaller of its two shares. 100%
    is the same dungeon twice.
-   **Met properly** means 4% or more of a dungeon's spawns. At 1% it is a
    rare sight.
-   `#` is the dungeon's place in the unlock order. A † marks a dungeon with
    Explorers of Sky's own table: 39 of the 104. The other 65 are ours.

### The brief's numbers, checked again

| Claim                                                             | Result                                                                  |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Vibrava is in 9 dungeons, #15 to #45                              | Correct                                                                 |
| Sky Tower and Great Canyon about 11%, Aegis Cave: Steel about 10% | Correct (10.9%, 10.9%, 10.2%). Quicksand Cave (#24) is higher, at 13.4% |
| Concealed Ruins and World Abyss share 86%                         | 85%. It is 87% if our four added species a table are left out           |
| Mystifying Forest and Mystery Jungle share 60%                    | Correct                                                                 |
| Craggy Coast and Side Path share 59%                              | 55%. It is 59% only if our added species are left out                   |
| In #53–#104 Honchkrow is in 8, Drapion and Shuckle in 7           | Correct. Drapion is in 11 over the whole game, the most of any species  |

## §1 What repeats

### Species, in play order

The 16 species met properly in five or more dungeons. "New" is after
proposals 2, 3 and 4.

| Species    | Dungeons, any share | Met properly in, old             | Met properly in, new   |
| ---------- | ------------------- | -------------------------------- | ---------------------- |
| Honchkrow  | 9                   | 7: #27† #54 #62 #70 #78 #82 #83† | 4: #27† #70 #82 #83†   |
| Aerodactyl | 8                   | 7: #46† #63 #69 #76 #85† #96 #98 | 2: #46† #85†           |
| Drapion    | 11                  | 7: #49 #51† #52 #64 #67 #95 #104 | 3: #49 #51† #52        |
| Qwilfish   | 7                   | 6: #10† #19 #28 #32† #33 #59     | 3: #10† #32† #59       |
| Vibrava    | 9                   | 6: #15 #16 #20 #24† #35 #39      | 2: #24† #39            |
| Haunter    | 6                   | 6: #19 #21 #37 #61† #71† #90†    | 4: #19 #61† #71† #90†  |
| Rhydon     | 8                   | 6: #19 #22 #37 #38 #41 #93†      | 3: #38 #41 #93†        |
| Solrock    | 9                   | 6: #26† #49 #51† #76 #80 #97     | 3: #26† #49 #51†       |
| Gastly     | 7                   | 5: #5 #6 #14 #51† #71†           | 5: #5 #6 #14 #51† #71† |
| Zweilous   | 8                   | 5: #16 #20 #21 #28 #37           | 1: #16                 |
| Pidgeotto  | 5                   | 5: #20 #29† #30† #41 #43         | 3: #20 #29† #41        |
| Skiploom   | 6                   | 5: #20 #23† #39 #40† #92†        | 4: #20 #23† #40† #92†  |
| Absol      | 5                   | 5: #25† #46† #49 #67 #77         | 3: #25† #46† #49       |
| Corsola    | 8                   | 5: #33 #35 #59 #88 #98           | 3: #33 #35 #59         |
| Aggron     | 6                   | 5: #49 #72 #76 #93† #96          | 3: #49 #76 #93†        |
| Scolipede  | 5                   | 5: #58 #69 #75 #88 #102          | 3: #58 #88 #102        |

Vibrava's nine are #15, #16, #19, #20, #21, #24†, #35, #39 and #45†. The six in
#15 to #21 and #35 are the ones to change. It belongs in Quicksand Cave (Explorers of Sky put it
there), Great Canyon and Northern Desert, which are deserts.

### Dungeon pairs, in play order

Every pair at 25% or more, with what proposals 2 to 5 do to it.

| Pair                                            | Old     | New     | Note                                              |
| ----------------------------------------------- | ------- | ------- | ------------------------------------------------- |
| #3 Mt. Thunder, #8 Deep Dark Crater             | 25%     | 25%     | Leave: early, ours, borderline                    |
| #10 Surrounded Sea†, #32 Miracle Sea†           | 42%     | 42%     | Leave: both Explorers of Sky, 22 apart            |
| #20 Sky Tower, #39 Great Canyon                 | 33%     | 16%     |                                                   |
| #20 Sky Tower, #43 Wyvern Hill                  | 33%     | 22%     |                                                   |
| #21 Wish Cave, #37 Final Maze                   | 28%     | 1%      |                                                   |
| #28 Magma Cavern Pit, #35 Sky Peak Summit       | 33%     | 23%     |                                                   |
| #28 Magma Cavern Pit, #37 Final Maze            | 27%     | 11%     |                                                   |
| **#29 Concealed Ruins†, #30 World Abyss†**      | **85%** | **50%** | Back to back: the worst pair in the game          |
| #35 Sky Peak Summit, #39 Great Canyon           | 27%     | 5%      |                                                   |
| #37 Final Maze, #38 Mt. Steel Depths            | 32%     | 0%      | Back to back                                      |
| #38 Mt. Steel Depths, #41 Sky Peak Pass         | 27%     | 27%     | Leave: borderline                                 |
| #46 Vast Ice Mountain†, #71 Dark Hill†          | 27%     | 27%     | Leave: both Explorers of Sky                      |
| #47 Craggy Coast†, #100 Side Path†              | 55%     | 42%     | Same three species in both                        |
| #48 Mystifying Forest†, #66 Mystery Jungle†     | 60%     | 60%     | Leave: 38 and 49 species, none above 8%, 18 apart |
| #60 Sky Peak 7th Pass, #103 Crystal Cave Depths | 27%     | 27%     | Leave: 43 apart                                   |
| #75 Chasm Cave Depths, #88 Southern Cavern Pit  | 27%     | 22%     |                                                   |
| #76 Rock Maze, #80 Deep Boulder Quarry          | 27%     | 0%      |                                                   |
| #76 Rock Maze, #97 Deep Limestone Cavern        | 43%     | 23%     |                                                   |
| #89 Snow Path, #94 Ice Maze                     | 50%     | 21%     |                                                   |

### Thin dungeons

Four Explorers of Sky tables are so short that a long dungeon shows almost
nothing else. All four sit at levels 89 to 100 here. Rock Path and Side Path
were early-story dungeons in the original, so their main Pokémon are mostly
first-stage ones.

| Dungeon               | Floors | What you meet                            |
| --------------------- | ------ | ---------------------------------------- |
| #92 Tiny Meadow†      | 55     | Staravia, Skiploom and Breloom, 90%      |
| #93 Deep Dusk Forest† | 60     | Rhydon, Steelix, Leafeon and Aggron, 91% |
| #99 Rock Path†        | 74     | Natu, Shroomish and Bonsly, 92%          |
| #100 Side Path†       | 76     | Gastrodon, Wingull and Spheal, 90%       |

### Why it happens

1. **The generator does not count.** It shuffles the species that fit a
   dungeon and takes the first twelve. Nothing stops the same name coming up
   again two dungeons later.
2. **The middle of the game has a small cast.** The stage rule lets only
   middle evolutions and weak single-stage Pokémon into levels 20 to 44, so
   #19 to #44 choose from about 40 species each. From #45 on it is about 145.
3. **Favorites were added last.** Species the shuffle missed were put in
   afterward at weight 1, about 1% of one dungeon.

A wider fix for cause 2 is to let the final stage of two-stage families
(Sandslash, Arbok, Fearow) in from level 30 at a stat total of 480 or less.
That adds about 33 candidates a dungeon, but it changes the stage and
difficulty rule, so it is not recommended as part of this work.

## §2 The swaps

Rules every swap follows:

-   The newcomer has a type the dungeon's theme allows, and takes the old
    species' row: same weight, same floors.
-   Same evolution stage. A Pokémon that does not evolve has no stage, so it
    trades with whatever stage fits the dungeon's level.
-   The stat totals of a pair are at most 75 points apart. The average total of
    any dungeon in §2.1 to §2.3 moves by 15 or less.
-   Nothing legendary, and nobody loses their last dungeon.
-   Our own rows have no level of their own. The floor sets it, so "level" is
    the range the dungeon already spawns at.

Which newcomer to pick among those that fit was a judgment, leaning toward
well-known Pokémon. Any row can be changed or struck without touching the
others.

### 2.1 Mid-game, #15 to #44 (recommended)

All of these are our own rows. Nothing from Explorers of Sky changes.

| Dungeon               | Out (types, stat total)        | In (types, stat total)           | Weight, old → new | Level            | Where the newcomer lives today                 |
| --------------------- | ------------------------------ | -------------------------------- | ----------------- | ---------------- | ---------------------------------------------- |
| #15 Aegis Cave: Steel | Vibrava (Ground/Dragon, 340)   | Tinkatuff (Fairy/Steel, 380)     | 10 → 10           | 16–20, unchanged | #31 (0.9%), #53 (0.9%)                         |
| #16 Pitfall Valley    | Vibrava (Ground/Dragon, 340)   | Corvisquire (Flying, 365)        | 5 → 5             | 17–21, unchanged | #35 (1.1%), #40 (1.1%), #41 (10.9%)            |
| #19 Magma Cavern      | Qwilfish (Water/Poison, 440)   | Quilava (Fire, 405)              | 10 → 10           | 20–24, unchanged | #34 (2.4%)                                     |
| #19 Magma Cavern      | Rhydon (Ground/Rock, 485)      | Magmar (Fire, 495)               | 10 → 10           | 20–24, unchanged | #55 (3.9%)                                     |
| #19 Magma Cavern      | Vibrava (Ground/Dragon, 340)   | Krokorok (Ground/Dark, 351)      | 1 → 1             | 20–24, unchanged | #21 (5.4%), #38 (1.1%)                         |
| #20 Sky Tower         | Vibrava (Ground/Dragon, 340)   | Togetic (Fairy/Flying, 405)      | 10 → 10           | 21–25, unchanged | #38 (10.7%)                                    |
| #20 Sky Tower         | Zweilous (Dark/Dragon, 420)    | Drakloak (Dragon/Ghost, 410)     | 10 → 10           | 21–25, unchanged | #16 (10.3%), #27 (0.7%), #31 (0.9%)            |
| #21 Wish Cave         | Haunter (Ghost/Poison, 405)    | Whirlipede (Bug/Poison, 360)     | 10 → 10           | 22–26, unchanged | #19 (1.1%)                                     |
| #21 Wish Cave         | Zweilous (Dark/Dragon, 420)    | Morgrem (Dark/Fairy, 370)        | 10 → 10           | 22–26, unchanged | #19 (1.1%), #25 (1.0%), #29 (0.7%), #45 (0.9%) |
| #21 Wish Cave         | Roselia (Grass/Poison, 400)    | Nidorino (Poison, 365)           | 10 → 10           | 22–26, unchanged | #24 (0.7%), #28 (10.8%)                        |
| #21 Wish Cave         | Vibrava (Ground/Dragon, 340)   | Nidorina (Poison, 365)           | 1 → 1             | 22–26, unchanged | #19 (10.8%), #30 (0.7%)                        |
| #22 Meteor Cave       | Rhydon (Ground/Rock, 485)      | Arctibax (Dragon/Ice, 423)       | 10 → 10           | 23–27, unchanged | #20 (1.1%)                                     |
| #22 Meteor Cave       | Sableye (Dark/Ghost, 380)      | Tinkatuff (Fairy/Steel, 380)     | 10 → 10           | 23–27, unchanged | #31 (0.9%), #53 (0.9%)                         |
| #22 Meteor Cave       | Pupitar (Rock/Ground, 410)     | Gothorita (Psychic, 390)         | 5 → 5             | 23–27, unchanged | #27 (0.7%)                                     |
| #22 Meteor Cave       | Naclstack (Rock, 355)          | Dottler (Bug/Psychic, 335)       | 5 → 5             | 23–27, unchanged | #37 (1.1%)                                     |
| #28 Magma Cavern Pit  | Zweilous (Dark/Dragon, 420)    | Raboot (Fire, 420)               | 10 → 10           | 29–33, unchanged | #34 (0.7%)                                     |
| #28 Magma Cavern Pit  | Roselia (Grass/Poison, 400)    | Pignite (Fire/Fighting, 418)     | 10 → 10           | 29–33, unchanged | #43 (5.4%)                                     |
| #28 Magma Cavern Pit  | Qwilfish (Water/Poison, 440)   | Morpeko (Electric/Dark, 436)     | 5 → 5             | 29–33, unchanged | #21 (10.9%)                                    |
| #33 Waterfall Pond    | Qwilfish (Water/Poison, 440)   | Brionne (Water, 420)             | 10 → 10           | 33–37, unchanged | #32 (0.7%)                                     |
| #35 Sky Peak Summit   | Fletchinder (Fire/Flying, 382) | Drakloak (Dragon/Ghost, 410)     | 10 → 10           | 35–39, unchanged | #16 (10.3%), #27 (0.7%), #31 (0.9%)            |
| #35 Sky Peak Summit   | Golbat (Poison/Flying, 455)    | Arctibax (Dragon/Ice, 423)       | 10 → 10           | 35–39, unchanged | #20 (1.1%)                                     |
| #35 Sky Peak Summit   | Gurdurr (Fighting, 405)        | Pawmo (Electric/Fighting, 350)   | 10 → 10           | 35–39, unchanged | #43 (1.1%), #44 (10.3%)                        |
| #35 Sky Peak Summit   | Vibrava (Ground/Dragon, 340)   | Krokorok (Ground/Dark, 351)      | 5 → 5             | 35–39, unchanged | #21 (5.4%), #38 (1.1%)                         |
| #37 Final Maze        | Rhydon (Ground/Rock, 485)      | Doublade (Steel/Ghost, 448)      | 10 → 10           | 37–41, unchanged | #36 (0.8%)                                     |
| #37 Final Maze        | Zweilous (Dark/Dragon, 420)    | Gothorita (Psychic, 390)         | 10 → 10           | 37–41, unchanged | #27 (0.7%)                                     |
| #37 Final Maze        | Roselia (Grass/Poison, 400)    | Duosion (Psychic, 370)           | 10 → 10           | 37–41, unchanged | #36 (0.8%)                                     |
| #37 Final Maze        | Haunter (Ghost/Poison, 405)    | Hattrem (Psychic, 370)           | 5 → 5             | 37–41, unchanged | #22 (1.1%)                                     |
| #37 Final Maze        | Marshtomp (Water/Ground, 405)  | Lampent (Ghost/Fire, 370)        | 5 → 5             | 37–41, unchanged | #23 (0.8%), #28 (10.8%), #34 (0.7%)            |
| #38 Mt. Steel Depths  | Lairon (Steel/Rock, 430)       | Tinkatuff (Fairy/Steel, 380)     | 10 → 10           | 38–42, unchanged | #31 (0.9%), #53 (0.9%)                         |
| #38 Mt. Steel Depths  | Magneton (Electric/Steel, 465) | Togedemaru (Electric/Steel, 435) | 10 → 10           | 38–42, unchanged | #22 (1.1%), #44 (10.3%), #56 (1.0%)            |
| #39 Great Canyon      | Combusken (Fire/Fighting, 405) | Krokorok (Ground/Dark, 351)      | 10 → 10           | 39–43, unchanged | #21 (5.4%), #38 (1.1%)                         |
| #39 Great Canyon      | Skiploom (Grass/Flying, 340)   | Morgrem (Dark/Fairy, 370)        | 5 → 5             | 39–43, unchanged | #19 (1.1%), #25 (1.0%), #29 (0.7%), #45 (0.9%) |
| #41 Sky Peak Pass     | Gabite (Dragon/Ground, 410)    | Arctibax (Dragon/Ice, 423)       | 10 → 10           | 41–45, unchanged | #20 (1.1%)                                     |
| #43 Wyvern Hill       | Pidgeotto (Normal/Flying, 349) | Corvisquire (Flying, 365)        | 10 → 10           | 43–47, unchanged | #35 (1.1%), #40 (1.1%), #41 (10.9%)            |
| #44 Far Amp Plains    | Fletchinder (Fire/Flying, 382) | Luxio (Electric, 363)            | 10 → 10           | 44–48, unchanged | #42 (0.6%)                                     |
| #44 Far Amp Plains    | Magneton (Electric/Steel, 465) | Electabuzz (Electric, 490)       | 5 → 5             | 44–48, unchanged | #42 (1.3%), #56 (1.0%)                         |

### 2.2 Late game, #54 to #104 (recommended)

Also all our own rows.

| Dungeon                   | Out (types, stat total)         | In (types, stat total)         | Weight, old → new | Level            | Where the newcomer lives today                 |
| ------------------------- | ------------------------------- | ------------------------------ | ----------------- | ---------------- | ---------------------------------------------- |
| #54 Deep Sealed Ruin      | Honchkrow (Dark/Flying, 505)    | Chandelure (Ghost/Fire, 520)   | 10 → 10           | 53–57, unchanged | #63 (1.1%)                                     |
| #62 Solar Cave            | Honchkrow (Dark/Flying, 505)    | Lucario (Fighting/Steel, 525)  | 5 → 5             | 61–65, unchanged | #61 (0.9%)                                     |
| #63 Moonlit Courtyard     | Aerodactyl (Rock/Flying, 515)   | Hatterene (Psychic/Fairy, 510) | 10 → 10           | 62–66, unchanged | #54 (1.1%)                                     |
| #64 Poison Maze           | Shuckle (Bug/Rock, 505)         | Accelgor (Bug, 495)            | 10 → 10           | 63–67, unchanged | #99 (0.9%)                                     |
| #64 Poison Maze           | Drapion (Poison/Dark, 500)      | Grafaiai (Poison/Normal, 485)  | 5 → 5             | 63–67, unchanged | #75 (1.1%)                                     |
| #67 Thunderwave Cave      | Drapion (Poison/Dark, 500)      | Raichu (Electric, 485)         | 10 → 10           | 66–70, unchanged | #56 (1.0%)                                     |
| #67 Thunderwave Cave      | Absol (Dark, 465)               | Bellibolt (Electric, 495)      | 10 → 10           | 66–70, unchanged | #78 (1.1%)                                     |
| #67 Thunderwave Cave      | Gliscor (Ground/Flying, 510)    | Incineroar (Fire/Dark, 530)    | 5 → 5             | 66–70, unchanged | #52 (1.1%)                                     |
| #69 Treeshroud Thicket    | Aerodactyl (Rock/Flying, 515)   | Snorlax (Normal, 540)          | 10 → 10           | 68–72, unchanged | #66 (1.8%)                                     |
| #69 Treeshroud Thicket    | Scolipede (Bug/Poison, 485)     | Leavanny (Bug/Grass, 500)      | 10 → 10           | 68–72, unchanged | #65 (0.9%)                                     |
| #72 Buried Relic Vault    | Aggron (Steel/Rock, 530)        | Aegislash (Steel/Ghost, 500)   | 5 → 5             | 70–74, unchanged | #54 (1.1%)                                     |
| #75 Chasm Cave Depths     | Shuckle (Bug/Rock, 505)         | Golisopod (Bug/Water, 530)     | 10 → 10           | 73–77, unchanged | #64 (1.0%)                                     |
| #75 Chasm Cave Depths     | Scolipede (Bug/Poison, 485)     | Garbodor (Poison, 474)         | 5 → 5             | 73–77, unchanged | #99 (0.9%)                                     |
| #76 Rock Maze             | Aerodactyl (Rock/Flying, 515)   | Carbink (Rock/Fairy, 500)      | 5 → 5             | 74–78, unchanged | #100 (0.9%)                                    |
| #76 Rock Maze             | Solrock (Rock/Psychic, 460)     | Whiscash (Water/Ground, 468)   | 10 → 10           | 74–78, unchanged | #97 (1.1%)                                     |
| #77 Dark Hill Summit      | Absol (Dark, 465)               | Mimikyu (Ghost/Fairy, 476)     | 10 → 10           | 75–79, unchanged | #49 (1.1%), #53 (0.9%), #71 (0.9%), #92 (0.9%) |
| #78 Northern Range Peak   | Honchkrow (Dark/Flying, 505)    | Braviary (Normal/Flying, 510)  | 5 → 5             | 76–80, unchanged | #57 (1.0%)                                     |
| #80 Deep Boulder Quarry   | Solrock (Rock/Psychic, 460)     | Klefki (Steel/Fairy, 470)      | 10 → 10           | 78–82, unchanged | #72 (1.1%)                                     |
| #80 Deep Boulder Quarry   | Aurorus (Rock/Ice, 521)         | Lucario (Fighting/Steel, 525)  | 10 → 10           | 78–82, unchanged | #61 (0.9%)                                     |
| #80 Deep Boulder Quarry   | Flygon (Ground/Dragon, 520)     | Mudsdale (Ground, 500)         | 5 → 5             | 78–82, unchanged | #70 (1.1%)                                     |
| #81 Howling Forest        | Exeggutor (Grass/Psychic, 530)  | Serperior (Grass, 528)         | 10 → 10           | 79–83, unchanged | #92 (0.9%)                                     |
| #81 Howling Forest        | Forretress (Bug/Steel, 465)     | Lilligant (Grass, 480)         | 10 → 10           | 79–83, unchanged | #92 (0.9%)                                     |
| #88 Southern Cavern Pit   | Corsola (Water/Rock, 410)       | Crawdaunt (Water/Dark, 468)    | 10 → 10           | 86–90, unchanged | here, weight 1                                 |
| #94 Ice Maze              | Mamoswine (Ice/Ground, 530)     | Walrein (Ice/Water, 530)       | 10 → 10           | 91–95, unchanged | #89 (1.1%)                                     |
| #94 Ice Maze              | Abomasnow (Grass/Ice, 494)      | Dewgong (Water/Ice, 475)       | 10 → 10           | 91–95, unchanged | #89 (1.1%)                                     |
| #94 Ice Maze              | Vanilluxe (Ice, 535)            | Cryogonal (Ice, 515)           | 10 → 10           | 91–95, unchanged | #89 (1.1%)                                     |
| #95 Desert Region         | Drapion (Poison/Dark, 500)      | Mudsdale (Ground, 500)         | 10 → 10           | 92–96, unchanged | #70 (1.1%)                                     |
| #95 Desert Region         | Shuckle (Bug/Rock, 505)         | Scrafty (Dark/Fighting, 488)   | 10 → 10           | 92–96, unchanged | #85 (1.0%)                                     |
| #96 Golden Chamber        | Aerodactyl (Rock/Flying, 515)   | Typhlosion (Fire, 534)         | 10 → 10           | 93–97, unchanged | #34 (0.3%)                                     |
| #96 Golden Chamber        | Aggron (Steel/Rock, 530)        | Armarouge (Fire/Psychic, 525)  | 10 → 10           | 93–97, unchanged | #72 (1.1%)                                     |
| #96 Golden Chamber        | Gallade (Psychic/Fighting, 518) | Skeledirge (Fire/Ghost, 530)   | 5 → 5             | 93–97, unchanged | #63 (1.1%)                                     |
| #97 Deep Limestone Cavern | Solrock (Rock/Psychic, 460)     | Musharna (Psychic, 487)        | 10 → 10           | 94–98, unchanged | #49 (1.1%)                                     |
| #97 Deep Limestone Cavern | Aurorus (Rock/Ice, 521)         | Florges (Fairy, 552)           | 10 → 10           | 94–98, unchanged | #92 (0.9%)                                     |
| #97 Deep Limestone Cavern | Exeggutor (Grass/Psychic, 530)  | Hatterene (Psychic/Fairy, 510) | 5 → 5             | 94–98, unchanged | #54 (1.1%)                                     |
| #98 Future Temporal Tower | Aerodactyl (Rock/Flying, 515)   | Haxorus (Dragon, 540)          | 10 → 10           | 95–99, unchanged | #61 (0.9%)                                     |
| #98 Future Temporal Tower | Corsola (Water/Rock, 410)       | Beheeyem (Psychic, 485)        | 10 → 10           | 95–99, unchanged | #54 (1.1%)                                     |
| #98 Future Temporal Tower | Gallade (Psychic/Fighting, 518) | Gholdengo (Steel/Ghost, 550)   | 5 → 5             | 95–99, unchanged | #82 (1.1%)                                     |
| #103 Crystal Cave Depths  | Cacturne (Grass/Dark, 475)      | Alcremie (Fairy, 495)          | 10 → 10           | 100, unchanged   | #68 (1.1%)                                     |
| #104 Silent Chasm         | Drapion (Poison/Dark, 500)      | Aegislash (Steel/Ghost, 500)   | 5 → 5             | 100, unchanged   | #54 (1.1%)                                     |
| #104 Silent Chasm         | Shuckle (Bug/Rock, 505)         | Dusknoir (Ghost, 525)          | 5 → 5             | 100, unchanged   | #27 (0.2%), #36 (1.2%)                         |

### 2.3 World Abyss (recommended, with a real cost)

**These rows are Explorers of Sky's own.** The original gives the two
dungeons nearly the same list, so being faithful is what makes them alike.
We put them back to back.

World Abyss is the one to change because its theme (ghosts and caves,
Giratina's home) suits its birds and Loudred least. Concealed Ruins stays as it is.
Nidoqueen, Weezing, Umbreon, Mightyena, Voltorb and Murkrow stay in both.

The cost: 45% of World Abyss's spawns would no longer be the original's. All
seven species that leave stay in Concealed Ruins.

| Dungeon         | Out (types, stat total)        | In (types, stat total)       | Weight, old → new | Level            | Where the newcomer lives today                 |
| --------------- | ------------------------------ | ---------------------------- | ----------------- | ---------------- | ---------------------------------------------- |
| #30 World Abyss | Pidgeotto (Normal/Flying, 349) | Morgrem (Dark/Fairy, 370)    | 4–13 → 4–13       | 33–35, unchanged | #19 (1.1%), #25 (1.0%), #29 (0.7%), #45 (0.9%) |
| #30 World Abyss | Pidgeot (Normal/Flying, 479)   | Cofagrigus (Ghost, 483)      | 13–14 → 13–14     | 33–35, unchanged | #72 (10.6%)                                    |
| #30 World Abyss | Loudred (Normal, 360)          | Whirlipede (Bug/Poison, 360) | 11–15 → 11–15     | 33–35, unchanged | #19 (1.1%)                                     |
| #30 World Abyss | Exploud (Normal, 490)          | Dusknoir (Ghost, 525)        | 13 → 13           | 33–35, unchanged | #27 (0.2%), #36 (1.2%)                         |
| #30 World Abyss | Swellow (Normal/Flying, 455)   | Dugtrio (Ground, 425)        | 11–14 → 11–14     | 33–35, unchanged | #52 (10.8%)                                    |
| #30 World Abyss | Delcatty (Normal, 400)         | Marowak (Ground, 425)        | 11–13 → 11–13     | 33–35, unchanged | #84 (5.2%)                                     |
| #30 World Abyss | Electrode (Electric, 490)      | Houndoom (Dark/Fire, 500)    | 11–15 → 11–15     | 33–35, unchanged | #45 (0.9%), #50 (13.3%), #97 (10.8%)           |

The weight ranges are because the original changes its weights by floor. Each
row keeps its own weight, floors and level hint (42 to 49 in the original,
which our level rule brings down to 33 to 35 here).

A half measure is to swap only Electrode, Swellow and Loudred. That costs 27%
of the spawns instead of 45%.

### 2.4 Five thin dungeons (recommended)

Every Explorers of Sky row stays exactly as it is, and the species we had
already added go up from weight 1. The original's species keep their balance
with each other but take a smaller share.

| Dungeon              | Raised, weight old → new                                            | Original species' share, old → new | Level  | Average stat total, old → new |
| -------------------- | ------------------------------------------------------------------- | ---------------------------------- | ------ | ----------------------------- |
| #47 Craggy Coast     | Feraligatr, Milotic, Basculin, Clawitzer: 1 → 10                    | 92% → 70%                          | 47–51  | 364 → 399                     |
| #92 Tiny Meadow      | Serperior, Ambipom, Pelipper, Dachsbun, Mimikyu, Florges: 1 → 12    | 90% → 57%                          | 89–93  | 384 → 424                     |
| #93 Deep Dusk Forest | Toucannon, Mantine, Beedrill: 1 → 12. Dusknoir, Noivern: new at 12  | 96% → 62%                          | 90–94  | 509 → 501                     |
| #99 Rock Path        | Lycanroc, Swampert, Volcarona, Vikavolt, Garbodor, Accelgor: 1 → 15 | 92% → 52%                          | 96–100 | 315 → 399                     |
| #100 Side Path       | Togekiss, Sylveon, Primarina, Tauros, Swanna, Kecleon: 1 → 15       | 90% → 51%                          | 97–100 | 369 → 426                     |

**This makes four of the five harder**, most of all Rock Path. Rock
Path and Side Path would still be weaker than their neighbors: #97 averages
499 and #102 averages 495.
Forest Path (#101) also averages low, at 359, but it has six even species and
is left alone.

### 2.5 Six Pokémon with no dungeon

Yungoos, Rolycoly, Cufant, Bramblin, Barraskewda and Bombirdier have art and fit
the rules, but no dungeon has them. They most likely got their art after the
tables were last generated. Add each at weight 1
where today's generator would: Tiny Woods (#1), Mt. Blaze (#4), Aegis Cave:
Steel (#15), Frosty Forest (#2), Water Maze (#59) and Chasm Cave (#74).
Yungoos, Rolycoly and Bramblin should wait: their evolutions have no art yet.
This is a small extra, and can ride with proposal 2.

## §3 Late-game loot

**No, the floors of #53 to #104 do not really differ, and their level hardly
matters at all.** The December 2026 change (generator 16) did split one pool
into themed ones, and the themes are real but mild. The level bands are not:
they only touch the Golden Seed and the Joy Seed.

These figures leave out Poké piles, treasure and lookalikes, which are
handled apart from the pools.

| Late-game measure, #53–#104                                            | Today                      |
| ---------------------------------------------------------------------- | -------------------------- |
| Two dungeons picked at random are this much alike (median)             | 84%                        |
| One dungeon and the next (average)                                     | 85%                        |
| Least alike pair                                                       | 61%                        |
| Different pools across the 52 dungeons                                 | 31                         |
| Same theme at levels 15–40 and at 70–100                               | 99% alike                  |
| Best items (vitamins, Life Seed, Max Elixir), #14–#40 against #71–#104 | 2.6% against 2.5% of items |
| Basics (Apple, Oran Berry, Gravelerock, Geo Pebble), the same          | 15.3% against 17.2%        |

So, if anything, a level 100 floor is slightly _worse_ than a level 30 one. The variety
there is comes from two places: the theme, and the signature items of the 22
late dungeons that have an Explorers of Sky list. The other 30 have
only their theme, and many are exact copies of each other: Rock Maze,
Northern Range Peak, Mt. Steel and Desert Region share one pool.

The rest of the December work does not change this answer. The lookalike items
are under 1% each and on a few dungeons, buried items use one table
everywhere, and a Treasure Box is 2% of knocked-out foes in every dungeon
(half of the exclusive items inside fit the foe, so better spawn variety helps
there too).

### 3.1 Make the deep band mean something (recommended)

Multipliers in `BALANCE.floorLoot.bandMultipliers`. Items not listed stay at 1.

| Item                                | Late band (level 41–69), old → new | Deep band (level 70+), old → new |
| ----------------------------------- | ---------------------------------- | -------------------------------- |
| Max Elixir                          | 1 → 2                              | 1 → 3                            |
| Sitrus Berry                        | 1 → 1.5                            | 1 → 2                            |
| Protein, Iron, Calcium, Zinc        | 1 → 1                              | 1 → 1.5                          |
| The 18 type Gummis                  | 1 → 1                              | 1 → 1.5                          |
| Elixir                              | 1 → 0.75                           | 1 → 0.5                          |
| Oran Berry, Gravelerock, Geo Pebble | 1 → 0.75                           | 1 → 0.5                          |
| Golden Seed, Joy Seed               | unchanged (1, 1)                   | unchanged (2, 1.5)               |
| Reviver Seed, Life Seed             | unchanged                          | unchanged                        |

### 3.2 Three signature items for the 30 plain dungeons (recommended)

Explorers of Sky's rows already make an item three times as common in its
dungeon. This gives the other 30 the same treatment, from a table of our own
beside `eos-signature-loot.generated.ts`, so the original's facts stay
unmixed. No Golden, Joy, Life or Reviver Seed and no vitamin is on it.

| Dungeon                   | Three times as common                    |
| ------------------------- | ---------------------------------------- |
| #54 Deep Sealed Ruin      | Warp Orb, Heal Seed, Psychic Gummi       |
| #56 Electric Maze         | Electric Gummi, Stun Seed, Quick Seed    |
| #57 Joyous Tower          | Fairy Gummi, Lum Berry, Heal Seed        |
| #58 Grass Maze            | Grass Gummi, Sleep Seed, Sitrus Berry    |
| #59 Water Maze            | Water Gummi, Cleanse Orb, Leppa Berry    |
| #62 Solar Cave            | Luminous Orb, Fire Gummi, Eyedrop Seed   |
| #63 Moonlit Courtyard     | Slumber Orb, Fairy Gummi, Chesto Berry   |
| #64 Poison Maze           | Pecha Berry, Poison Gummi, Vile Seed     |
| #67 Thunderwave Cave      | Cheri Berry, Electric Gummi, Totter Seed |
| #68 Hidden Highland       | Flying Gummi, Leppa Berry, Silver Spike  |
| #69 Treeshroud Thicket    | Bug Gummi, Blinker Seed, Lum Berry       |
| #70 Murky Cave            | Dark Gummi, Blinker Seed, Luminous Orb   |
| #72 Buried Relic Vault    | Steel Gummi, Golden Thorn, Petrify Orb   |
| #75 Chasm Cave Depths     | Ground Gummi, Warp Seed, Violent Seed    |
| #76 Rock Maze             | Rock Gummi, Golden Thorn, Blast Seed     |
| #77 Dark Hill Summit      | Ghost Gummi, Totter Orb, Sleep Seed      |
| #78 Northern Range Peak   | Flying Gummi, Electric Gummi, Quick Seed |
| #79 Mt. Steel             | Steel Gummi, Silver Spike, Violent Seed  |
| #81 Howling Forest        | Fighting Gummi, Cheri Berry, Totter Seed |
| #82 Howling Forest Depths | Dark Gummi, Sleep Seed, Foe-Hold Orb     |
| #86 Mystery Jungle Depths | Poison Gummi, Grass Gummi, Stun Seed     |
| #88 Southern Cavern Pit   | Dragon Gummi, Ground Gummi, Blast Seed   |
| #89 Snow Path             | Ice Gummi, Aspear Berry, Slumber Orb     |
| #94 Ice Maze              | Ice Gummi, Petrify Orb, Warp Orb         |
| #95 Desert Region         | Ground Gummi, Leppa Berry, Eyedrop Seed  |
| #96 Golden Chamber        | Golden Thorn, Fire Gummi, Rawst Berry    |
| #98 Future Temporal Tower | Quick Seed, All-Mach Orb, Steel Gummi    |
| #102 Uproar Forest        | Normal Gummi, Violent Seed, Big Apple    |
| #103 Crystal Cave Depths  | Rock Gummi, Fairy Gummi, Wonder Orb      |
| #104 Silent Chasm         | Ghost Gummi, Invisify Orb, Dark Gummi    |

### What the two do

| Measure                                           | Today | 3.1 only | 3.2 only | Both   |
| ------------------------------------------------- | ----- | -------- | -------- | ------ |
| Two late dungeons are this much alike (median)    | 84%   | 83%      | 80%      | 80%    |
| Pairs of late dungeons with exactly the same pool | 36    | 36       | 2        | 2      |
| Different pools across the 52                     | 31    | 31       | 50       | 50     |
| Same theme, levels 15–40 against 70–100           | 99%   | 89–90%   | 99%      | 89–90% |
| Best items in #71–#104                            | 2.5%  | 4.5%     | 2.4%     | 4.3%   |

What one Howling Forest run (#81, 48 floors, every floor item picked up)
would give on average:

| Item                       | Today | Both |
| -------------------------- | ----- | ---- |
| Max Elixir                 | 1.5   | 3.7  |
| Vitamins                   | 3.0   | 3.7  |
| Sitrus Berry               | 5.6   | 9.4  |
| Gummis                     | 27.4  | 38.1 |
| Oran Berry                 | 11.1  | 4.7  |
| Gravelerock and Geo Pebble | 5.9   | 2.5  |
| Golden Seed                | 1.5   | 1.2  |

Two late dungeons would still be 80% alike, because the same 78 items
are in every pool. Going further means taking items out of some themes altogether,
which is a bigger change to what players can count on finding. Try these two
first. No plain pool falls below the food floor of 4.5 belly an item
(the lowest would be 4.8 in the late band and 5.4 in the deep one).

## §4 Generator or hand edits?

**Recommended: neither alone. Put the hand edits in a small file of their
own, applied on top of the generator's output.** Today both choices lose
work:

-   **Hand edits in the generated file are lost.** The file's header says so.
    The 18 Alolan forms added on 2026-12-12 are such edits, and a regeneration
    would delete them.
-   **Re-running the generator is not safe today.** Replayed on current data,
    it reproduces only 72 of the 104 tables, even ignoring the Alolan forms. The
    other 32 would change, most likely because each species that has gained art
    since then reshuffles the draw. It would also write an import path that no longer
    exists, so the file would not compile. And it needs an Explorers of Sky
    guide the repository does not carry. (The replay took the Explorers of Sky
    rows from the committed tables, so those rows were not tested.)

The design:

1. `dungeon-spawn-tables.base.generated.ts` holds what the generator writes:
   today's tables without the Alolan forms.
2. `dungeon-spawn-overrides.ts` is written by hand: one row per change, with
   the dungeon, the species out, the species in, any new weight or floors,
   and the reason. The Alolan forms move here with the swaps.
3. A small script applies the second to the first and writes today's file, so
   nothing that reads it changes. It needs no guide. Its `--check` runs in
   `validate:content`, and it fails when a row names a species its dungeon no
   longer has.
4. The generator gets the right import path, and a limit: skip a species
   already met properly in three dungeons while others fit. That only matters
   for a future regeneration.

### What the build has to move with it

-   **Spawn swaps:** the acquisition catalog in `pmd-contracts` (the server
    checks where a recruit was met, and accepts the previous catalog too, so
    the order of deploys is covered), the site's species portraits, the wiki's
    spawn specs and doc 83a. The Alolan forms did not bump the generator
    version, and these would not either. The Daily Descent and Weekly Trial read
    the same tables, so runs before and after the deploy meet different Pokémon.
-   **Loot:** `GENERATOR_VERSION` 21 → 22, which refuses every outstanding
    rescue code by name, and a new `SEEDED_GENERATOR_PINS` row for the Daily
    Descent and Weekly Trial.

## Noticed on the way

-   **Legendary Pokémon are in some wild tables**, which doc 02 §5 rule 5 says
    should not happen. Most come with Explorers of Sky's rows: Deoxys and Dialga
    are 7% of Temporal Tower's spawns (#26), Groudon and Uxie 6% of Steam
    Cave's (#55), and Mesprit and Azelf 2% of Quicksand Cave's (#24). Two are our own:
    Gouging Fire and Raging Bolt, about 1% each in Future Temporal Tower (#98),
    where the species data lacks the tag the generator filters on.

## What was built

On 2026-12-23 (#7679): proposals 1, 2, 3 and 5, section 2.5 and the two
legendary Pokémon above, all as rows in `dungeon-spawn-overrides.ts`
([doc 02 §5.1](../design/02-dungeon-progression.md)). World Abyss was left as
it is, so these figures fall a little short of the ones under "The answer".
"Before" is measured again here, and its one difference (317, not 319) is the
two legendary Pokémon, which the generator no longer counts.

| Measure                                                                  | Before | After |
| ------------------------------------------------------------------------ | ------ | ----- |
| Species met properly (4% or more of spawns) in four or more dungeons     | 40     | 11    |
| The most dungeons any species is met properly in                         | 7      | 5     |
| Dungeon pairs that share 25% or more of their spawns                     | 19     | 8     |
| #15–#44: spawns the player already met properly in the last ten dungeons | 24.7%  | 17.5% |
| #53–#104: the same                                                       | 17.5%  | 12.3% |
| Species that are never above 2% of any dungeon's spawns                  | 317    | 253   |

Crawdaunt was already in Southern Cavern Pit at weight 1. It took Corsola's
row at weight 10, and the old row went.

## Open items

Decided by the owner on 2026-12-23:

-   #7679 done: proposals 1, 2, 3 and 5, and section 2.5 without Yungoos,
    Rolycoly and Bramblin. The measured result is under "What was built".
-   none (waiting for art): Yungoos, Rolycoly and Bramblin get a dungeon when
    their evolutions have sprites (§2.5).
-   #7680 done: proposal 6. The band multipliers of §3.1 are in
    `BALANCE.floorLoot.bandMultipliers`, and the 30 dungeons' signature items
    of §3.2 in `shared/config/late-signature-loot.config.ts`. Measured with
    the rarer Heal Seed of `status-cures.md` part A in the same build: two
    late dungeons are 80% alike (median, 84% before), 2 pairs lay exactly the
    same pool (36 before), and in #71 to #104 the best items are 4.3% of pool
    items (2.5% before) and the basics 10.7% (17.3% before).
-   none (declined): proposal 4. World Abyss keeps the Explorers of Sky list.
-   #7679 done: Gouging Fire and Raging Bolt are out of Future Temporal Tower.
    The legendary Pokémon that come with Explorers of Sky's rows stay (owner).
-   none (left alone on purpose): the pairs marked "Leave" in §1, and letting
    the final stage of two-stage families into the middle dungeons.
