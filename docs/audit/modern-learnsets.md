# Modern learnsets: balance impact (2026-12-16)

Part 7 of #6785. The owner's question 4 on enemy balance: what did moving the
dungeon from the Explorers of Sky (EoS) level-up table to each species' modern
list do to the early dungeons, the starters and partners, and the three
guardians that fight with their level moves? This is a report. It changes no
game code. Each tuning it recommends is a proposal under
[Open items](#open-items).

## Before and after

- **Before** is `49f9feb29`, the commit before #6785 part 2 (2def9a956, "the
  dungeon reads modern level-up learnsets", generator 18). The dungeon read
  the EoS table for generations 1-4 and @pkmn's learnsets for generation 5
  on. For a species with no EoS row, @pkmn's walk took the first level-up
  source of each move from ANY generation, so one species' list mixed
  generations.
- **After** is `main` at `ecfe8e5ab`. Every species reads `levelUpLearnset`
  (`shared/lib/pokemon-data/pmd-learnset.ts`): the newest generation that
  teaches it anything by level, and only that generation's rows. Moves that
  share a level keep @pkmn's key order, which is alphabetical by move id.
  (Since 2026-12-16 status moves come first within a level, §2.3; the
  tables of §1 to §5 are from before that change, and §2.3 has its own.)
- Both were measured the same day in two worktrees of this repository over
  the same `node_modules` and the same `libs/pmd-shared` pin. "Damaging"
  means a move whose category is not Status (fixed-damage moves count).
  "Before" kits are what `getDefaultMoveset` returned on the before commit;
  "after" kits are what it returns on `main`.

### How to reproduce

Run from `apps/pmd-online`, on each commit:

```bash
OPENING_SIM_RUNS=3 OPENING_SIM_PARTNER_STEP=5 OPENING_SIM_DUNGEONS=tiny-woods pnpm run sim:opening
# then, one run each, OPENING_SIM_LEVEL=<start level> for:
#   frosty-forest 9, mt-thunder 10, mt-blaze 11, western-cave 12
WILD_MOVE_SIM_DUNGEONS=tiny-woods,frosty-forest,mt-thunder,mt-blaze,western-cave,lush-prairie,deep-limestone-cavern pnpm run sim:wild-moves
pnpm run sim:partner
```

The start levels are doc 01's "The opening's pace and walls" (where the clears
of the dungeon before leave a solo team that played the tutorial). The kit,
guardian, enemy-power and generation tables come from a throwaway probe spec
that called `getDefaultMoveset`, `getWildMoveset`, `getBossMoveset` and
`levelUpLearnset` on each commit; it was not committed.

## Summary

1. **The opening got easier, mostly from the player's side.** Clear rates
   rose in Frosty Forest, Mt. Thunder and Mt. Blaze for every condition not
   already at 100%, by up to 43 points (Mt. Blaze, solo with the tutorial
   skipped: 17% → 60%). Wild Pokémon barely changed (the regular attack's share of enemy turns
   moved 2-5 points). The team did: 18 of the 19 quiz heroes had one
   damaging move at Lv 5 before, and 11 do now.
2. **Western Cave went the other way for some teams.** Mewtwo's level kit
   went from Disable, Confusion and Barrier (one attack) to Disable, Life
   Dew, Swift and Ancient Power (two 60-power attacks and a heal). A party
   that played the tutorial clears 79% (was 90%), and teams with weak
   starters fell hardest: a Chikorita party 98% → 44%.
3. **Articuno's tuning holds; Moltres's and Mewtwo's do not.** Articuno
   keeps Gust and Powder Snow and gains Mist. Moltres lost Wing Attack and
   Fire Spin for Gust and Leer, so it is softer than the owner tuned it.
   Mewtwo is harder.
4. **The alphabet picks which level-1 moves a Lv-5 Pokémon keeps.** Pikachu
   keeps Sweet Kiss and Tail Whip over Quick Attack and Nuzzle because S
   and T come after N and Q. Eevee and Skitty lose an attack the same way.
   **Changed on 2026-12-16** (§2.3): within one level, status moves first,
   then damaging ones.
5. **Enemy move power against the cap moved little**, except where a new
   move sits just over it: Vine Whip (45) under DL 10's cap of 40 leaves
   Tiny Woods' Chespin with no attack it may use.
6. **286 of the 532 generation 5+ species lost moves** that their newest
   games removed (Bide, Feint Attack, Aromatherapy, Pursuit, Bubble, Odor
   Sleuth, Dragon Rage and others). None gained one.

## 1. The sims

### 1.1 `sim:opening`

3 seeded runs per starter and partner pair (every fifth partner) or per
starter pair (party). Clear rate, before → after:

| dungeon (start) | solo, played | solo, skipped | solo, skipped, no items | party, played | party, skipped |
|---|---|---|---|---|---|
| Tiny Woods (new save) | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 |
| Frosty Forest (Lv 9) | 94 → 99 | 49 → 74 | 31 → 62 | 100 → 100 | 56 → 81 |
| Mt. Thunder (Lv 10) | 54 → 81 | 8 → 27 | 1 → 14 | 90 → 98 | 12 → 38 |
| Mt. Blaze (Lv 11) | 70 → 94 | 17 → 60 | 7 → 37 | 95 → 100 | 29 → 68 |
| Western Cave (Lv 12) | 49 → 59 | 14 → 35 | 5 → 21 | 90 → 79 | 11 → 28 |

Almost every failed run in Frosty Forest, Mt. Thunder, Mt. Blaze and Western
Cave ends on the boss floor. A regular floor ended at most 12% of a
condition's runs before (Mt. Blaze, no items) and at most 4% after. Leader
faints per run fell in every row. The sim gives every boss its level kit, so its Zapdos (a guardian kit in the game) reads its
level kit too; that kit gained Light Screen and kept its two attacks.

These "before" figures are already softer than doc 01's "after" table of
2026-12-09 (Frosty Forest 89 / 41 / 100), from changes merged since that
this audit did not separate; only the same-day pairs above are comparable.

Western Cave by starter (solo played / solo skipped / party played), where
the change split:

| starter | before | after |
|---|---|---|
| Chikorita | 47 / 7 / 98 | 20 / 7 / 44 |
| Vulpix | 50 / 17 / 96 | 28 / 17 / 51 |
| Cyndaquil | 39 / 6 / 84 | 33 / 11 / 51 |
| Turtwig | 50 / 17 / 84 | 44 / 28 / 54 |
| Chimchar | 56 / 17 / 96 | 33 / 33 / 70 |
| Squirtle | 22 / 0 / 75 | 89 / 61 / 96 |
| Shinx | 17 / 0 / 33 | 72 / 50 / 93 |
| Eevee | 67 / 33 / 88 | 100 / 94 / 100 |

Chimchar, Cyndaquil and Turtwig fight Western Cave with the same Lv-12 kit
before and after, and their runs end on the boss floor, so their fall is
Mewtwo's new kit, not their own (§3). Chikorita
traded Growl for Tackle and fell anyway. Vulpix lost its only Fire move:
at Lv 12 its kit is Tail Whip, Disable, Quick Attack and Spite, because four
newer moves push its level-1 Ember out (it was Ember, Tail Whip, Roar and
Quick Attack). Squirtle (Bubble became Water Gun and Bite), Shinx (Thunder
Shock and Bite) and Eevee (Quick Attack) gained attacks.

### 1.2 `sim:wild-moves`

The team is the sim's default, Mew with Celebi at the dungeon's level plus 6,
40 runs. Column (a) counts the species and floor pairs; before it split them
by source (EoS table / @pkmn), after it counts the pairs that fall back to
Tackle, which is none anywhere.

| dungeon | pairs with more than one moveset | enemy attack turns | top move's share | regular attack | mean floor / clears |
|---|---|---|---|---|---|
| Tiny Woods | 0 → 0 of 60 | 320 → 332 | 40% → 41% | 43% → 46% | 3.0 / 100% → 3.0 / 100% |
| Frosty Forest | 0 → 0 of 80 | 454 → 575 | 38% → 39% | 48% → 43% | 4.0 / 100% → 4.0 / 100% |
| Mt. Thunder | 10 → 2 of 95 | 827 → 852 | 27% → 25% | 53% → 55% | 5.0 / 100% → 5.0 / 100% |
| Mt. Blaze | 13 → 4 of 90 | 886 → 851 | 27% → 28% | 52% → 49% | 5.0 / 98% → 5.0 / 100% |
| Western Cave | 15 → 4 of 80 | 919 → 840 | 29% → 29% | 53% → 50% | 5.0 / 100% → 5.0 / 100% |
| Lush Prairie | 184 → 184 of 226 | 4,558 → 4,170 | 17% → 16% | 53% → 51% | 16.1 / 15% → 18.9 / 68% |
| Deep Limestone Cavern | 884 → 884 of 884 | 743 → 885 | 22% → 19% | 42% → 42% | 2.3 / 0% → 3.9 / 0% |

How wild Pokémon fight hardly moved. Two things did:

- **The early dungeons have fewer varied movesets** (Mt. Thunder 10 → 2
  pairs). Modern lists teach fewer moves by Lv 5-11 than the EoS table and
  the mixed @pkmn walk did, so fewer species reach the fifth move that
  starts `rollEosMoveset`'s random overwrites.
- **Lush Prairie and Deep Limestone Cavern are the team's change, not the
  floor's.** Mew's and Celebi's own level kits changed (at Lv 13 Mew has
  Pound and Amnesia where it had Pound and Mega Punch), so these two rows
  measure the sim's team, as `wild-move-variance.md` §4 warns.

### 1.3 `sim:partner`

200 seeds per scenario, tactic `together`. Only the rows that moved by more
than noise:

| scenario | cleared | partner faints | leader faints | partner damage per turn |
|---|---|---|---|---|
| corridor-crowd | 195 → 200 | 0 → 0 | 5 → 0 | 0 → 0 (wait row) |
| crowd-pocket | 200 → 199 | 1 → 13 | 0 → 1 | 7.25 → 6.96 |
| buff-kit | 193 → 200 | 0 → 0 | 7 → 0 | 4.71 → 5.63 |
| low-hp-heal | 120 → 179 | 0 → 1 | 80 → 21 | 3.49 → 2.46 |
| brawl-behind | 0 → 0 (escapes) | 42 → 0 | 0 → 0 | 1.22 → 1.93 |

Every other scenario is within one run of before. The scenarios that pin
their partner's moves (`moves:` in `partner-fight-sim.ts`) change only
through the leader's or the foes' kits: `low-hp-heal`'s leader is a Lv-8
Torchic, which has Ember now. `crowd-pocket`'s partner faints more because
its Scyther fights Lv-10 Machop and Spearow whose kits gained an attack.
The partner AI itself is unchanged.

## 2. Starting moves at Lv 5

`BALANCE.starterLevel` is 5, and `PlayerEntityAdapter` gives a hero and a
partner `getDefaultMoveset(species, level)`: the last four distinct moves
learned by that level. ° marks a status move; "dmg" counts the damaging
ones. **≤1** flags a kit with one damaging move or fewer.

### 2.1 The nineteen quiz heroes

Every quiz hero is also a partner candidate.

| species | before (EoS table) | dmg | after (modern list) | dmg | flag |
|---|---|---|---|---|---|
| Bulbasaur | Tackle, Growl° | 1 | Growl°, Tackle, Vine Whip | 2 |  |
| Charmander | Growl°, Scratch | 1 | Growl°, Scratch, Ember | 2 |  |
| Chikorita | Tackle, Growl° | 1 | Growl°, Tackle | 1 | **≤1** |
| Chimchar | Leer°, Scratch | 1 | Leer°, Scratch | 1 | **≤1** |
| Cyndaquil | Tackle, Leer°, Smokescreen° | 1 | Leer°, Tackle | 1 | **≤1** |
| Eevee | Tail Whip°, Tackle, Helping Hand° | 1 | Helping Hand°, Tackle, Tail Whip°, Sand Attack° | 1 | **≤1**; the alphabet cut Covet, Growl |
| Mudkip | Tackle, Growl° | 1 | Growl°, Tackle, Water Gun | 2 |  |
| Phanpy | Tackle, Growl°, Defense Curl° | 1 | Defense Curl°, Growl°, Tackle | 1 | **≤1** |
| Pikachu | Thunder Shock, Growl°, Tail Whip° | 1 | Sweet Kiss°, Tail Whip°, Thunder Shock, Thunder Wave° | 1 | **≤1**; the alphabet cut Charm, Growl, Nasty Plot, Nuzzle, Play Nice, Quick Attack |
| Piplup | Pound, Growl° | 1 | Pound, Growl° | 1 | **≤1** |
| Riolu | Endure°, Quick Attack, Foresight° | 1 | Endure°, Quick Attack, Feint | 2 |  |
| Shinx | Tackle, Leer° | 1 | Leer°, Tackle, Thunder Shock | 2 |  |
| Skitty | Tackle, Growl°, Fake Out, Foresight° | 2 | Growl°, Tackle, Tail Whip°, Foresight° | 1 | **≤1**; the alphabet cut Fake Out |
| Squirtle | Tackle, Tail Whip° | 1 | Tackle, Tail Whip°, Water Gun | 2 |  |
| Torchic | Growl°, Scratch | 1 | Growl°, Scratch, Ember | 2 |  |
| Totodile | Leer°, Scratch | 1 | Leer°, Scratch | 1 | **≤1** |
| Treecko | Leer°, Pound | 1 | Leer°, Pound, Leafage | 2 |  |
| Turtwig | Tackle, Withdraw° | 1 | Tackle, Withdraw° | 1 | **≤1** |
| Vulpix | Ember, Tail Whip° | 1 | Ember, Tail Whip°, Disable° | 1 | **≤1** |

**≤1 damaging move: 18 of 19 before, 11 of 19 after.** Eight of the eleven
(Chikorita, Chimchar, Cyndaquil, Phanpy, Piplup, Totodile, Turtwig, Vulpix)
have one attack because their list teaches one by Lv 5, as EoS's did. A
played tutorial starts a hero at about Lv 6.4; by Lv 7 Chimchar, Chikorita,
Phanpy and Totodile have a second attack, while Cyndaquil and Turtwig still
have one at Lv 8. Vulpix keeps Ember until Lv 11 and loses it at Lv 12,
when four newer moves push it out of the last four (§1.1).

### 2.2 The other eleven partner candidates

`PARTNER_CANDIDATES` held 30 species when this was measured: the nineteen
heroes above and these. Chespin joined on 2026-12-23 and is not in the table.
For the five generation 5+ partners, "before" is the mixed @pkmn walk.

| species | before | dmg | after (modern list) | dmg | flag |
|---|---|---|---|---|---|
| Meowth | Growl°, Scratch | 1 | Fake Out, Growl°, Feint | 2 |  |
| Psyduck | Scratch, Water Sport°, Tail Whip° | 1 | Scratch, Tail Whip°, Water Gun | 2 |  |
| Machop | Low Kick, Leer° | 1 | Leer°, Low Kick, Focus Energy° | 1 | **≤1** |
| Cubone | Growl°, Tail Whip° | 0 | Growl°, Mud-Slap, Tail Whip° | 1 | **≤1** |
| Munchlax | Tackle, Metronome°, Defense Curl° | 1 | Lick, Tackle, Defense Curl° | 2 |  |
| Snivy | Tackle, Leer° | 1 | Tackle, Leer° | 1 | **≤1** |
| Tepig | Tackle, Tail Whip° | 1 | Tackle, Tail Whip° | 1 | **≤1** |
| Oshawott | Tackle, Tail Whip° | 1 | Tackle, Tail Whip° | 1 | **≤1** |
| Axew | Leer°, Scratch, Bite | 2 | Leer°, Scratch, Bite | 2 |  |
| Fennekin | Scratch, Tail Whip°, Ember | 2 | Scratch, Tail Whip°, Ember | 2 |  |
| Froakie | Growl°, Pound, Bubble, Water Gun | 3 | Growl°, Pound, Water Gun | 2 |  |

**All 30 partners: ≤1 damaging move 26 before, 16 after.** Cubone had no
attack at all before. Froakie lost Bubble, a generation 6 row that
Scarlet/Violet dropped (§5).

### 2.3 The level-1 order: changed (2026-12-16)

`levelUpLearnset` sorts by level with a stable sort, so moves taught at one
level keep @pkmn's key order, and @pkmn keys its learnsets alphabetically by
move id. `defaultMovesetFrom` then keeps the LAST four distinct moves. Where a
list puts more than four moves at level 1, the alphabet decides which ones
stay, not the games and not the kit's balance:

| species | level-1 moves (list order) | kept at Lv 5 | dropped |
|---|---|---|---|
| Pikachu | Charm, Growl, Nasty Plot, Nuzzle, Play Nice, Quick Attack, Sweet Kiss, Tail Whip, Thunder Shock (then Thunder Wave at 4) | Sweet Kiss, Tail Whip, Thunder Shock, Thunder Wave | Quick Attack and Nuzzle, both attacks |
| Eevee | Covet, Growl, Helping Hand, Tackle, Tail Whip (then Sand Attack at 5) | Helping Hand, Tackle, Tail Whip, Sand Attack | Covet, an attack |
| Skitty | Fake Out, Growl, Tackle, Tail Whip (then Foresight at 4) | Growl, Tackle, Tail Whip, Foresight | Fake Out, an attack |
| Mewtwo | Confusion, Disable, Life Dew, Swift (then Ancient Power at 8) | Disable, Life Dew, Swift, Ancient Power | Confusion |

Pikachu keeps one attack at Lv 5, 6, 7 and 8: the cut holds until it learns
enough new moves to push the level-1 block out.

The games' own order inside a level is not in @pkmn's data, so "keep the
games' order" is not on offer. The choices:

- **Keep alphabetical.** Deterministic, and the same order the public site's
  move pages and the Colosseum (#6785 parts 3 and 4) show. It leaves
  Pikachu, Eevee and Skitty an attack short.
- **Change (recommended): within one level, status moves first, then
  damaging ones**, each group in the list's order. It is still
  deterministic and one rule for every reader of the list (heroes,
  partners, wild spawns, level kits, the relearner's order), and the last
  four then lean towards attacks. At Lv 5 it gives Pikachu Nuzzle, Quick
  Attack, Thunder Shock and Thunder Wave (three attacks), Eevee Tail Whip,
  Covet, Tackle and Sand Attack (two), and Skitty Tail Whip, Fake Out,
  Tackle and Foresight (two). No hero or partner loses an attack. It also
  gives Mewtwo back Confusion over Disable (three attacks), which matters
  for §3.
- **A floor of two attacks for the player's team only.** It would fix the
  three, but it is a second rule beside the list, and it reaches species
  whose list really does teach one attack (Turtwig, Cyndaquil), which the
  owner has not asked for.

**Done on 2026-12-16** (proposal `learnset-tie-order`): `levelUpLearnset`
sorts by level, then status (category Status) before damaging, each group
in the list's order. It joined generator 18, which had not shipped (the last
deploy, release 2026.12.12+644e99c, was generator 15). Generator 18 never
shipped at all: its changes went out inside generator 19, which deployed on
2026-12-17 and plays the seeded runs from 2026-12-18 (owner 2026-12-17,
pmd-shared #90).

Measured the same day on the commit before (`1cffbf36c`) and after, with
§1's commands. Every hero's and partner's Lv-5 kit is the same or has one
more attack: Pikachu 1 → 3 (Nuzzle, Quick Attack, Thunder Shock, Thunder
Wave), Eevee 1 → 2 (Tail Whip, Covet, Tackle, Sand Attack), Skitty 1 → 2
(Tail Whip, Fake Out, Tackle, Foresight). Fennekin, Meowth, Psyduck,
Squirtle and Vulpix keep their moves in another slot order. The level kits:
Mewtwo (Lv 10 and 12) is Life Dew, Confusion, Swift and Ancient Power (three
attacks; Disable is out), Moltres at Lv 9 is Leer, Gust and Ember, and
Articuno at Lv 7 is Mist, Gust and Powder Snow, the same moves as before.

`sim:opening`, clear rate before → after:

| dungeon (start) | solo, played | solo, skipped | solo, skipped, no items | party, played | party, skipped |
|---|---|---|---|---|---|
| Tiny Woods (new save) | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 |
| Frosty Forest (Lv 9) | 99 → 99 | 74 → 74 | 62 → 61 | 100 → 100 | 81 → 81 |
| Mt. Thunder (Lv 10) | 81 → 79 | 27 → 29 | 14 → 17 | 98 → 96 | 38 → 39 |
| Mt. Blaze (Lv 11) | 94 → 92 | 60 → 61 | 37 → 38 | 100 → 100 | 68 → 69 |
| Western Cave (Lv 12) | 59 → 54 | 35 → 22 | 21 → 18 | 79 → 76 | 28 → 25 |

Western Cave fell in every column, and its runs still end on the boss
floor: that is Mewtwo with Confusion back (§3, `western-cave-mewtwo-retune`).
Elsewhere the rows moved within the noise of 3 seeds a pair, except one
starter. Skitty fell (Mt. Thunder solo played 61% → 33%, Western Cave party
played 75% → 19%) though its Lv 10-12 kit GAINED an attack: Tail Whip,
Foresight, Sing and Attract became Tackle, Foresight, Sing and Attract. That
is the sim's leader, not the kit: a leader with a damaging move in reach
always uses it (`playerChoice` in `opening-run-sim.ts`), and only a leader
with none falls back to `EnemyAI`, which sings the enemy to sleep. A player
picks Sing themselves, so read Skitty's row as the sim's.

`sim:wild-moves` (Mew and Celebi at the dungeon's level plus 6, 40 runs),
before → after:

| dungeon | pairs with more than one moveset | enemy attack turns | top move's share | regular attack | mean floor / clears |
|---|---|---|---|---|---|
| Tiny Woods | 0 → 0 of 60 | 332 → 327 | 41% → 40% | 46% → 46% | 3.0 / 100% → 3.0 / 100% |
| Frosty Forest | 0 → 0 of 80 | 575 → 577 | 39% → 38% | 43% → 44% | 4.0 / 100% → 4.0 / 100% |
| Mt. Thunder | 2 → 2 of 95 | 852 → 851 | 25% → 25% | 55% → 55% | 5.0 / 100% → 5.0 / 100% |
| Mt. Blaze | 4 → 4 of 90 | 851 → 852 | 28% → 28% | 49% → 50% | 5.0 / 100% → 5.0 / 100% |
| Western Cave | 4 → 4 of 80 | 840 → 835 | 29% → 28% | 50% → 50% | 5.0 / 100% → 5.0 / 100% |
| Lush Prairie | 184 → 184 of 226 | 4,170 → 4,173 | 16% → 16% | 51% → 53% | 18.9 / 68% → 19.8 / 80% |
| Deep Limestone Cavern | 884 → 884 of 884 | 885 → 704 | 19% → 22% | 42% → 37% | 3.9 / 0% → 3.3 / 0% |

How wild Pokémon fight in the opening did not move. Lush Prairie and Deep
Limestone Cavern moved more, and this audit did not separate why: both the
wild kits and the sim's own team read the new order there, and Deep
Limestone Cavern samples only the floors a falling team reaches (§1.2).

The Colosseum bank was not regenerated: its rows carry their own moves, so
the shipped `bank.v1d763771.json` plays as it was measured. Only a future
`pnpm sim:colosseum bank` deals fighters from the new order.

## 3. The three level-kit guardians

`levelKit` in `dungeon-registry.ts` holds Frosty Forest's Articuno, Mt.
Blaze's Moltres and Western Cave's Mewtwo to `getDefaultMoveset` at their
level (`bossUsesLevelKit`; owner 2026-12-06 and 2026-12-09,
`docs/audit/early-xp.md` option D). Their levels in the game are
`dungeonBossLevel`, eased by `BALANCE.openingBossLevelEase`.

| guardian (level met) | old list by then (EoS) | new list by then (modern) | before kit | after kit |
|---|---|---|---|---|
| Articuno (Lv 7) | Gust 1, Powder Snow 1 (Mist 8) | Gust 1, Mist 1, Powder Snow 5 (Reflect 10) | Gust 40, Powder Snow 40 | Gust 40, Mist°, Powder Snow 40 |
| Moltres (Lv 9) | Wing Attack 1, Ember 1, Fire Spin 8 (Agility 15) | Gust 1, Leer 1, Ember 5 (Safeguard 10, Wing Attack 15) | Wing Attack 60, Ember 40, Fire Spin 35 | Gust 40, Leer°, Ember 40 |
| Mewtwo (Lv 10) | Disable 1, Confusion 1, Barrier 8 (Swift 15) | Confusion 1, Disable 1, Life Dew 1, Swift 1, Ancient Power 8 | Disable°, Confusion 50, Barrier° | Disable°, Life Dew°, Swift 60, Ancient Power 60 |

Does the owner's tuning still hold?

- **Articuno: yes.** The owner's call (2026-12-06) was against "hail plus a
  room-wide area attack" from the gen-9 guardian kit: no Ancient Power, no
  Ice Shard. Both are still gone, and its attacks are the same two. Mist
  (it blocks stat drops on its side) is new and changes no damage. Frosty
  Forest's clear rates rose only from the team's side (§1.1).
- **Moltres: no, it is softer.** The owner eased it to its EoS kit, which
  had three attacks including Wing Attack (60) and Fire Spin's trap. The
  modern list gives it Gust and Ember (40 each) and Leer. Mt. Blaze's clear
  rates rose by 5 to 43 points; a solo team that skipped the tutorial now
  clears 60% from Lv 11, against 19% in doc 01's measure of the change the
  owner chose. **Recommend keep.** The opening was the grind the players
  complained about (`early-xp.md`), every other opening dungeon eased the
  same way from the team side, and a party still meets a guardian at
  2.25×. No proposal.
- **Mewtwo: no, it is harder.** Its one attack (Confusion 50) became two at
  60 (Swift, Ancient Power, whose stat raise can snowball), plus Life Dew,
  which heals its side. Both 60s fit under the boss cap
  (`BALANCE.bossMoveBpCap` 60). Western Cave's played party fell 90% → 79%,
  and the teams whose kit is one attack at Lv 12 fell to about half
  (§1.1). The order change of §2.3 made it harder again (Confusion
  back beside Swift and Ancient Power, Disable out). **Recommend retune**, measured with
  the sim, to doc 01's targets for Western Cave: proposal
  `western-cave-mewtwo-retune`, since done: Mewtwo fights with its
  Explorers kit again (doc 01, "Western Cave's Mewtwo retuned").

Zapdos is not a level-kit guardian: in the game it fights with
`getBossMoveset`'s guardian kit (Ancient Power, Pluck, Thunder Shock, Peck),
the same before and after. That kit's strongest picks still read @pkmn's
level-up sources of any generation; only the padding it takes from the
level kit changed. Of the first twelve guardians that padding changed
three: Mew (Mega Punch → Amnesia), Raikou (Leer → Spark) and Celebi
(Recover → Heal Bell).

**The spec pins levels the player never meets.**
`boss-level-kit.spec.ts` (#6785 part 2) asserts Moltres at Lv 11 (Gust,
Leer, Ember, Safeguard) and Mewtwo at Lv 12, and its Articuno cases spawn at
Lv 9: each is `bossLevel(dungeonLevel(index))`, without the opening ease.
The game spawns them at Lv 7, 9 and 10 (`DungeonRunService.bossLevel` →
`dungeonBossLevel`). The kits happen to match for Articuno and Mewtwo; for
Moltres the spec's Safeguard is not in the kit the player meets. The
registry's comments still say these guardians use "their EoS level kit".
Proposal `level-kit-spec-levels`, since done: the spec spawns each at
`dungeonBossLevel` (Moltres as Gust, Leer, Ember), and the comments describe
the modern list.

## 4. Enemy move power against the cap

`BALANCE.enemyMoveBpCapByDL` caps the base power a wild Pokémon's AI may
select: 40 up to DL 10, 60 to DL 25, 80 to DL 50, none above. A move over the
cap stays in the moveset and is never chosen. For every regular floor of
every registry dungeon, each pool entry at its spawn level rolled 20 wild
movesets (`getWildMoveset`), weighted by spawn weight:

| DL band (cap) | dungeons | strongest damaging move known (mean) | damaging moves over the cap | spawns with no damaging move under the cap |
|---|---|---|---|---|
| 1-10 (40) | 8 | 43 → 44 | 19% → 21% | 7% → 8% |
| 11-25 (60) | 16 | 55 → 57 | 15% → 16% | 4.5% → 4.4% |
| 26-50 (80) | 26 | 76 → 81 | 17% → 22% | 9% → 10% |
| 51-100 (none) | 54 | 104 → 107 | 0% → 0% | 1.6% → 2.5% |

The dungeons the owner's question is about, and the ones that moved most:

| # | dungeon | DL | cap | strongest damaging move (mean) | damaging moves over the cap | spawns with no damaging move under the cap |
|---|---|---|---|---|---|---|
| 1 | Tiny Woods | 3 | 40 | 39 → 39 | 8% → 9% | 1% → 11% |
| 2 | Frosty Forest | 4 | 40 | 42 → 42 | 18% → 18% | 0% → 0% |
| 3 | Mt. Thunder | 5 | 40 | 37 → 45 | 13% → 16% | 20% → 20% |
| 4 | Mt. Blaze | 6 | 40 | 42 → 46 | 23% → 30% | 3% → 1% |
| 5 | Western Cave | 7 | 40 | 49 → 40 | 31% → 20% | 12% → 6% |
| 6 | Buried Relic | 8 | 40 | 40 → 44 | 25% → 35% | 12% → 23% |
| 7 | Lightning Field | 9 | 40 | 43 → 43 | 19% → 17% | 2% → 1% |
| 8 | Deep Dark Crater | 10 | 40 | 51 → 51 | 18% → 22% | 3% → 2% |
| 9 | Northwind Field | 11 | 60 | 44 → 44 | 2% → 0% | 0% → 0% |
| 10 | Surrounded Sea | 12 | 60 | 52 → 54 | 15% → 17% | 1% → 3% |
| 26 | Temporal Tower | 27 | 80 | 65 → 74 | 2% → 10% | 4% → 1% |
| 40 | Lush Prairie | 40 | 80 | 48 → 62 | 4% → 10% | 18% → 17% |
| 45 | Northern Desert | 45 | 80 | 89 → 104 | 23% → 39% | 5% → 9% |
| 47 | Craggy Coast | 47 | 80 | 90 → 97 | 35% → 52% | 13% → 17% |
| 49 | Darknight Relic | 49 | 80 | 87 → 104 | 33% → 47% | 17% → 22% |
| 50 | Treeshroud Forest | 50 | 80 | 82 → 86 | 55% → 50% | 43% → 32% |

What it says:

- **The cap does more of the work in the 26-50 band.** Modern lists teach
  strong moves earlier (Northern Desert's Earthquake, Craggy Coast's Body
  Slam, Hurricane and Earth Power), so more slots hold a move the AI may
  not pick. Those Pokémon fall back on their other moves or the regular
  attack; nothing hits harder than the cap allows.
- **Tiny Woods' Chespin has no attack it may use.** Its Lv 1 kit was Growl,
  Tackle and Vine Whip, and is Growl and Vine Whip now; Vine Whip is 45,
  over DL 1-10's 40. Bulbasaur's modern Vine Whip is the same move, which
  only the player may use. Buried Relic's 12% → 23% is Confusion (50) the
  same way. Both make the floors easier, not harder.
- **No change to the cap is recommended.** It was set for the tier a move
  belongs to, and the regular-attack share in `sim:wild-moves` moved 2-5
  points (§1.2). The enemy damage retune of #6025 is where the 26-50 band
  is measured.

## 5. Generation 5+ species: no longer mixed

Before, a species with no EoS row (every species from Victini, #494, on) took
each move's first level-up source in @pkmn's data, from whichever generation
listed it. A move a later game removed stayed in its list at its old level.
Now only the newest generation's rows count.

Of the 532 base-forme species from #494 to #1025, **286 changed**: 284 lost
at least one move, 2 (Walking Wake, Iron Leaves) kept their moves at other
levels, and none gained a move. The moves lost most often:

| move | species | move | species |
|---|---|---|---|
| Bide | 29 | Dragon Rage | 14 |
| Feint Attack | 25 | Razor Wind | 13 |
| Aromatherapy | 23 | Water Sport | 12 |
| Pursuit | 21 | Embargo | 12 |
| Double Slap | 20 | Rollout | 12 |
| Bubble | 19 | Heal Block | 12 |
| Odor Sleuth | 17 | Laser Focus | 12 |

In the first five dungeons the change reaches these generation 5+ spawns
(the level kit at that spawn level, before → after):

| dungeon | spawn | before | after |
|---|---|---|---|
| Tiny Woods | Chespin Lv 1 | Growl, Tackle, Vine Whip | Growl, Vine Whip |
| Tiny Woods | Bunnelby Lv 1 | Agility, Leer, Mud-Slap | Leer, Mud-Slap |
| Frosty Forest | Woobat Lv 4 | Attract, Gust, Odor Sleuth | Attract, Gust |
| Mt. Thunder | Binacle Lv 5 | Mud-Slap, Sand Attack, Scratch, Withdraw | Mud-Slap, Scratch, Withdraw |
| Mt. Thunder | Joltik Lv 5 | Fury Cutter, Leech Life, Spider Web, Electroweb | Absorb, Fury Cutter, Electroweb |
| Mt. Thunder | Golett Lv 9 | Mud-Slap, Defense Curl, Pound, Rollout | Astonish, Mud-Slap, Defense Curl, Pound |
| Mt. Blaze | Darumaka Lv 6 | Ember, Tackle, Rollout, Taunt | Ember, Tackle, Taunt |
| Mt. Blaze | Archen Lv 8 | Quick Attack, Rock Throw, Wing Attack, Double Team | Leer, Quick Attack, Rock Throw, Wing Attack |
| Mt. Blaze | Timburr Lv 8 | Pound, Low Kick, Bide, Rock Throw | Leer, Pound, Low Kick, Rock Throw |
| Mt. Blaze | Tepig Lv 9 | Tail Whip, Ember, Endure, Odor Sleuth | Tackle, Tail Whip, Ember, Endure |
| Western Cave | Purrloin Lv 7 | Scratch, Sand Attack, Fake Out, Assist | Growl, Scratch, Sand Attack, Fake Out |
| Western Cave | Scraggy Lv 9 | Low Kick, Payback, Headbutt, Feint Attack | Leer, Low Kick, Payback, Headbutt |

The generation 1-4 species changed more, because the whole table changed
under them (EoS's list for a modern one). Counted per dungeon, 42 of the 93
species in the five pools changed their level kit, generation 5+ included: Tiny Woods 4 of 20,
Frosty Forest 4 of 20, Mt. Thunder 13 of 19, Mt. Blaze 12 of 18, Western Cave
9 of 16. A few that matter for a new team: Hoppip (Synthesis only → Tackle,
Tail Whip), Meditite (Bide, Meditate → Confusion, Work Up), Gible (loses
Dragon Rage), Zubat (Leech Life → Absorb, Supersonic, Astonish).

The full list of the 286 is the appendix.

## Open items

- #6785 done (FLEET_TICKET proposal `learnset-tie-order`, fleet job 10246,
  no id of its own yet): within one level, status moves sort before damaging
  ones in `levelUpLearnset` (§2.3, 2026-12-16). It joined
  `GENERATOR_VERSION` 18, which had not shipped.
- #6785 done (FLEET_TICKET proposal `western-cave-mewtwo-retune`, fleet job
  10246, no id of its own yet): bring Western Cave's Mewtwo back to doc 01's
  measured ease, measured with `sim:opening` (§3). Its registry row names
  its Explorers kit (Disable, Confusion, Barrier) since 2026-12-16; a lower
  HP wall was the other lever measured. Before and after are in doc 01,
  "Western Cave's Mewtwo retuned".
- #6785 done (FLEET_TICKET proposal `level-kit-spec-levels`, fleet job
  10246, done in fleet job 10300): `boss-level-kit.spec.ts` asserts the
  level-kit guardians at the level they spawn at, and the registry's
  comments stop calling the kit "EoS" (§3).

## Appendix: the 286 generation 5+ species whose list changed

The moves each lost (none gained any).

| # | species | moves no longer in its list |
|---|---|---|
| 494 | Victini | Flame Burst |
| 495 | Snivy | Leaf Tornado, Wring Out |
| 496 | Servine | Leaf Tornado, Wring Out |
| 497 | Serperior | Leaf Tornado, Wring Out |
| 498 | Tepig | Odor Sleuth |
| 499 | Pignite | Odor Sleuth |
| 500 | Emboar | Odor Sleuth |
| 501 | Oshawott | Water Sport, Revenge |
| 502 | Dewott | Water Sport, Revenge |
| 503 | Samurott | Water Sport, Revenge |
| 506 | Lillipup | Odor Sleuth |
| 507 | Herdier | Odor Sleuth |
| 508 | Stoutland | Odor Sleuth |
| 509 | Purrloin | Assist, Pursuit, Slash, Captivate |
| 510 | Liepard | Assist, Pursuit, Slash, Taunt |
| 517 | Munna | Psywave, Lucky Chant, Synchronoise, Nightmare |
| 518 | Musharna | Lucky Chant |
| 519 | Pidove | Razor Wind, Facade |
| 520 | Tranquill | Razor Wind, Facade |
| 521 | Unfezant | Razor Wind, Facade |
| 522 | Blitzle | Pursuit |
| 523 | Zebstrika | Ion Deluge, Pursuit |
| 527 | Woobat | Odor Sleuth, Heart Stamp |
| 528 | Swoobat | Odor Sleuth, Heart Stamp |
| 529 | Drilbur | Mud Sport, Slash |
| 530 | Excadrill | Mud Sport, Rototiller, Slash |
| 531 | Audino | Refresh, Double Slap, Attract, Secret Power |
| 532 | Timburr | Bide, Wake-Up Slap, Chip Away |
| 533 | Gurdurr | Bide, Wake-Up Slap, Chip Away |
| 534 | Conkeldurr | Bide, Wake-Up Slap, Chip Away |
| 535 | Tympole | Bubble |
| 536 | Palpitoad | Bubble |
| 537 | Seismitoad | Bubble |
| 538 | Throh | Bide, Mat Block, Body Slam |
| 539 | Sawk | Bide, Karate Chop |
| 541 | Swadloon | Grass Whistle |
| 543 | Venipede | Pursuit, Steamroller, Rock Climb |
| 544 | Whirlipede | Pursuit, Steamroller, Rock Climb |
| 545 | Scolipede | Pursuit, Steamroller, Rock Climb |
| 548 | Petilil | Aromatherapy |
| 549 | Lilligant | Aromatherapy |
| 550 | Basculin | Uproar, Chip Away, Aqua Tail |
| 551 | Sandile | Rage, Assurance, Mud-Slap, Embargo |
| 552 | Krokorok | Rage, Assurance, Mud-Slap, Embargo |
| 553 | Krookodile | Rage, Assurance, Mud-Slap, Embargo |
| 554 | Darumaka | Rollout, Rage, Facade, Overheat |
| 555 | Darmanitan | Rage, Rollout, Swagger, Facade, Overheat |
| 556 | Maractus | Needle Arm |
| 557 | Dwebble | Feint Attack |
| 558 | Crustle | Feint Attack |
| 559 | Scraggy | Feint Attack, Protect, Chip Away, Rock Climb |
| 560 | Scrafty | Feint Attack, Protect, Chip Away, Rock Climb |
| 561 | Sigilyph | Psywave, Synchronoise |
| 562 | Yamask | Ominous Wind |
| 563 | Cofagrigus | Ominous Wind |
| 564 | Tirtouga | Bide, Rollout |
| 565 | Carracosta | Bide, Rollout |
| 566 | Archen | Double Team, Acrobatics |
| 567 | Archeops | Double Team, Acrobatics |
| 568 | Trubbish | Double Slap |
| 569 | Garbodor | Double Slap |
| 570 | Zorua | Pursuit, Feint Attack, Embargo, Punishment |
| 571 | Zoroark | Pursuit, Scary Face, Feint Attack, Embargo, Punishment |
| 572 | Minccino | Growl, Double Slap, Wake-Up Slap, Captivate |
| 574 | Gothita | Double Slap, Embargo, Feint Attack, Heal Block |
| 575 | Gothorita | Double Slap, Embargo, Feint Attack, Heal Block, Psychic |
| 576 | Gothitelle | Double Slap, Embargo, Feint Attack, Heal Block |
| 577 | Solosis | Psywave, Rollout, Hidden Power, Heal Block |
| 578 | Duosion | Psywave, Rollout, Hidden Power, Heal Block |
| 579 | Reuniclus | Dizzy Punch, Psywave, Rollout, Hidden Power, Heal Block |
| 580 | Ducklett | Water Sport |
| 581 | Swanna | Water Sport |
| 582 | Vanillite | Mirror Shot |
| 583 | Vanillish | Mirror Shot |
| 584 | Vanilluxe | Mirror Shot |
| 585 | Deerling | Feint Attack, Jump Kick, Aromatherapy |
| 586 | Sawsbuck | Feint Attack, Jump Kick, Aromatherapy |
| 587 | Emolga | Pursuit, Shock Wave, Electro Ball |
| 588 | Karrablast | Fury Attack, Slash |
| 589 | Escavalier | Twineedle, Fury Attack, Slash |
| 590 | Foongus | Bide, Feint Attack |
| 591 | Amoonguss | Bide, Feint Attack |
| 592 | Frillish | Bubble, Water Sport, Bubble Beam, Ominous Wind, Wring Out |
| 593 | Jellicent | Bubble, Water Sport, Wring Out, Bubble Beam, Ominous Wind |
| 594 | Alomomola | Water Sport, Double Slap, Heal Pulse, Wake-Up Slap |
| 595 | Joltik | Leech Life, Spider Web, Signal Beam |
| 596 | Galvantula | Leech Life, Spider Web, Signal Beam |
| 597 | Ferroseed | Rollout, Mirror Shot, Payback |
| 598 | Ferrothorn | Rock Climb, Rollout, Mirror Shot, Payback |
| 599 | Klink | Mirror Shot |
| 600 | Klang | Mirror Shot |
| 601 | Klinklang | Mirror Shot |
| 604 | Eelektross | Ion Deluge |
| 605 | Elgyem | Heal Block, Hidden Power, Psych Up, Synchronoise |
| 606 | Beheeyem | Heal Block, Synchronoise, Hidden Power, Psych Up |
| 607 | Litwick | Flame Burst |
| 608 | Lampent | Flame Burst |
| 609 | Chandelure | Flame Burst |
| 610 | Axew | Dragon Rage, Dual Chop, Laser Focus |
| 611 | Fraxure | Dragon Rage, Dual Chop, Laser Focus |
| 612 | Haxorus | Dragon Rage, Dual Chop, Laser Focus |
| 613 | Cubchoo | Bide, Hail |
| 614 | Beartic | Bide, Hail |
| 615 | Cryogonal | Sharpen, Laser Focus |
| 616 | Shelmet | Leech Life, Bide |
| 617 | Accelgor | Leech Life, Me First |
| 618 | Stunfisk | Mud Sport, Bide, Mud Bomb, Thunderbolt |
| 619 | Mienfoo | Meditate, Double Slap, Swift, Jump Kick |
| 620 | Mienshao | Meditate, Double Slap, Swift, Jump Kick |
| 621 | Druddigon | Dragon Rage, Chip Away, Revenge, Night Slash, Rock Climb |
| 622 | Golett | Rollout, Magnitude, Focus Punch |
| 623 | Golurk | Rollout, Magnitude |
| 624 | Pawniard | Feint Attack, Embargo, Laser Focus |
| 625 | Bisharp | Feint Attack, Embargo, Laser Focus |
| 626 | Bouffalant | Pursuit, Rage, Thrash |
| 627 | Rufflet | Fury Attack, Sky Drop |
| 628 | Braviary | Fury Attack, Sky Drop, Brave Bird |
| 629 | Vullaby | Fury Attack, Feint Attack, Punishment, Embargo |
| 630 | Mandibuzz | Fury Attack, Feint Attack, Punishment, Embargo |
| 631 | Heatmor | Odor Sleuth, Flame Burst, Flamethrower |
| 633 | Deino | Dragon Rage |
| 634 | Zweilous | Dragon Rage |
| 635 | Hydreigon | Dragon Rage |
| 636 | Larvesta | Absorb, Thrash |
| 637 | Volcarona | Absorb, Thrash, Silver Wind |
| 641 | Tornadus | Revenge, Dark Pulse |
| 642 | Thundurus | Nasty Plot, Revenge, Heal Block, Dark Pulse |
| 643 | Reshiram | Dragon Rage |
| 644 | Zekrom | Dragon Rage |
| 645 | Landorus | Mud Shot, Rock Throw, Punishment, Swords Dance |
| 646 | Kyurem | Dragon Rage, Icy Wind |
| 648 | Meloetta | Wake-Up Slap |
| 649 | Genesect | Magnet Bomb, Slash, Signal Beam, Tri Attack, Hyper Beam |
| 650 | Chespin | Tackle, Bulk Up |
| 651 | Quilladin | Needle Arm, Tackle |
| 652 | Chesnaught | Belly Drum, Needle Arm |
| 653 | Fennekin | Lucky Chant, Magic Room |
| 654 | Braixen | Lucky Chant |
| 655 | Delphox | Lucky Chant |
| 656 | Froakie | Bubble |
| 657 | Frogadier | Bubble |
| 658 | Greninja | Bubble, Mat Block, Feint Attack |
| 659 | Bunnelby | Agility, Double Slap, Odor Sleuth, Facade |
| 660 | Diggersby | Agility, Rototiller, Double Slap, Odor Sleuth, Facade |
| 661 | Fletchling | Tackle, Razor Wind, Natural Gift, Flame Charge, Me First |
| 662 | Fletchinder | Tackle, Razor Wind, Natural Gift, Me First |
| 663 | Talonflame | Tackle, Razor Wind, Natural Gift, Me First |
| 666 | Vivillon | Aromatherapy |
| 669 | Flabébé | Lucky Chant, Aromatherapy |
| 670 | Floette | Lucky Chant, Aromatherapy |
| 671 | Florges | Aromatherapy, Flower Shield, Lucky Chant |
| 672 | Skiddo | Milk Drink |
| 674 | Pancham | Karate Chop, Comet Punch, Sky Uppercut |
| 675 | Pangoro | Karate Chop, Comet Punch, Sky Uppercut |
| 679 | Honedge | Pursuit |
| 680 | Doublade | Pursuit |
| 681 | Aegislash | Pursuit |
| 682 | Spritzee | Odor Sleuth, Disarming Voice |
| 683 | Aromatisse | Odor Sleuth, Reflect |
| 684 | Swirlix | Light Screen, Safeguard |
| 685 | Slurpuff | Light Screen, Safeguard |
| 686 | Inkay | Constrict, Reflect, Psywave, Light Screen |
| 687 | Malamar | Constrict, Reflect, Psywave, Light Screen |
| 688 | Binacle | Sand Attack, Clamp, Night Slash |
| 689 | Barbaracle | Sand Attack, Clamp, Night Slash |
| 690 | Skrelp | Feint Attack, Bubble |
| 691 | Dragalge | Dragon Tail, Feint Attack, Twister, Bubble |
| 692 | Clauncher | Water Sport, Bubble, Bubble Beam |
| 693 | Clawitzer | Water Sport, Bubble, Bubble Beam |
| 694 | Helioptile | Razor Wind |
| 695 | Heliolisk | Razor Wind |
| 696 | Tyrunt | Bide |
| 697 | Tyrantrum | Bide |
| 698 | Amaura | Rock Throw, Take Down, Avalanche |
| 699 | Aurorus | Rock Throw, Take Down, Avalanche |
| 700 | Sylveon | Fairy Wind |
| 701 | Hawlucha | Karate Chop, Fling, Submission, Sky Drop |
| 702 | Dedenne | Thunder Wave, Charge Beam |
| 703 | Carbink | Rock Throw, Sharpen, Reflect, Safeguard |
| 704 | Goomy | Bubble, Bide |
| 705 | Sliggoo | Bubble, Bide |
| 706 | Goodra | Bubble, Outrage, Bide, Dragon Pulse |
| 707 | Klefki | Crafty Shield, Mirror Shot, Heal Block |
| 708 | Phantump | Feint Attack |
| 709 | Trevenant | Feint Attack |
| 712 | Bergmite | Sharpen, Ice Ball |
| 713 | Avalugg | Sharpen, Ice Ball, Skull Bash |
| 714 | Noibat | Leech Life, Agility, Razor Wind |
| 715 | Noivern | Leech Life, Agility, Razor Wind |
| 717 | Yveltal | Razor Wind |
| 718 | Zygarde | Dragon Dance, Extreme Speed |
| 719 | Diancie | Rock Throw, Sharpen, Reflect, Trick Room, Safeguard |
| 721 | Volcanion | Body Slam |
| 722 | Rowlet | Ominous Wind, Foresight, Fury Attack |
| 723 | Dartrix | Ominous Wind, Foresight, Fury Attack |
| 724 | Decidueye | Ominous Wind, Foresight, Fury Attack |
| 725 | Litten | Leer, Outrage |
| 726 | Torracat | Leer, Outrage |
| 727 | Incineroar | Leer, Outrage |
| 728 | Popplio | Double Slap, Captivate |
| 729 | Brionne | Double Slap, Captivate |
| 730 | Primarina | Double Slap, Captivate |
| 734 | Yungoos | Pursuit, Odor Sleuth, Bide, Hyper Fang |
| 735 | Gumshoos | Pursuit, Odor Sleuth, Bide, Hyper Fang |
| 736 | Grubbin | Acrobatics |
| 737 | Charjabug | Acrobatics |
| 738 | Vikavolt | Air Slash, Acrobatics |
| 739 | Crabrawler | Bubble, Pursuit, Power-Up Punch, Dizzy Punch |
| 740 | Crabominable | Bubble, Pursuit, Power-Up Punch, Dizzy Punch |
| 741 | Oricorio | Double Slap, Captivate |
| 742 | Cutiefly | Silver Wind, Aromatherapy |
| 743 | Ribombee | Silver Wind, Aromatherapy |
| 744 | Rockruff | Odor Sleuth, Rock Climb |
| 745 | Lycanroc | Odor Sleuth, Rock Climb |
| 746 | Wishiwashi | Feint Attack, Take Down |
| 747 | Mareanie | Spike Cannon, Venom Drench |
| 748 | Toxapex | Spike Cannon, Venom Drench |
| 749 | Mudbray | Mud Sport, Rototiller, Bide |
| 750 | Mudsdale | Mud Sport, Rototiller, Bide |
| 751 | Dewpider | Bubble, Water Sport, Spider Web |
| 752 | Araquanid | Bubble, Spider Web |
| 754 | Lurantis | Dual Chop |
| 755 | Morelull | Flash |
| 756 | Shiinotic | Flash |
| 757 | Salandit | Dragon Rage, Double Slap, Flame Burst, Venom Drench |
| 758 | Salazzle | Captivate, Dragon Rage, Double Slap, Flame Burst, Venom Drench |
| 759 | Stufful | Bide |
| 760 | Bewear | Bide |
| 761 | Bounsweet | Aromatherapy |
| 762 | Steenee | Double Slap, Captivate, Aromatherapy |
| 763 | Tsareena | Double Slap, Punishment, Captivate, Aromatherapy |
| 764 | Comfey | Flower Shield, Natural Gift, Aromatherapy |
| 765 | Oranguru | Feint Attack |
| 771 | Pyukumuku | Bide, Mud Sport, Water Sport |
| 772 | Type: Null | Rage, Pursuit, Punishment, Razor Wind, Heal Block |
| 773 | Silvally | Heal Block, Rage, Pursuit, Punishment, Razor Wind |
| 774 | Minior | Autotomize |
| 777 | Togedemaru | Rollout |
| 778 | Mimikyu | Feint Attack |
| 779 | Bruxish | Psywave, Synchronoise |
| 780 | Drampa | Dragon Rage, Natural Gift |
| 782 | Jangmo-o | Bide |
| 783 | Hakamo-o | Autotomize, Bide, Sky Uppercut |
| 784 | Kommo-o | Autotomize, Bide, Sky Uppercut |
| 785 | Tapu Koko | Electro Ball |
| 786 | Tapu Lele | Psywave |
| 787 | Tapu Bulu | Superpower, Giga Drain, Rototiller |
| 788 | Tapu Fini | Whirlpool, Refresh |
| 791 | Solgaleo | Wake-Up Slap |
| 792 | Lunala | Hyper Beam |
| 793 | Nihilego | Constrict, Psywave, Safeguard |
| 794 | Buzzwole | Ice Punch, Thunder Punch, Comet Punch, Leech Life |
| 795 | Pheromosa | Swift, Silver Wind, Jump Kick, Me First |
| 796 | Xurkitree | Tail Glow, Signal Beam, Ion Deluge |
| 797 | Celesteela | Air Slash, Iron Head, Seed Bomb |
| 798 | Kartana | X-Scissor, Air Slash, Psycho Cut |
| 799 | Guzzlord | Dragon Rage, Brutal Swing, Steamroller, Iron Tail, Wring Out |
| 800 | Necrozma | Mirror Shot, Wring Out, Autotomize |
| 801 | Magearna | Sonic Boom, Lucky Chant, Gear Up, Mirror Shot, Mind Reader, Crafty Shield, Synchronoise, Heart Swap, Trump Card |
| 802 | Marshadow | Pursuit, Rolling Kick, Jump Kick |
| 805 | Stakataka | Bide |
| 806 | Blacephalon | Stored Power, Flame Burst |
| 844 | Sandaconda | Skull Bash |
| 846 | Arrokuda | Laser Focus |
| 847 | Barraskewda | Laser Focus |
| 849 | Toxtricity | Eerie Impulse, Venoshock |
| 854 | Sinistea | Protect, Aromatherapy |
| 855 | Polteageist | Aromatherapy |
| 856 | Hatenna | Aromatherapy |
| 857 | Hattrem | Aromatherapy |
| 858 | Hatterene | Aromatherapy |
| 861 | Grimmsnarl | Power-Up Punch |
| 868 | Milcery | Aromatherapy |
| 869 | Alcremie | Aromatherapy |
| 873 | Frosmoth | Hail |
| 875 | Eiscue | Hail |
| 876 | Indeedee | Aromatherapy |
| 884 | Duraludon | Laser Focus |
| 887 | Dragapult | Sucker Punch |
| 888 | Zacian | Laser Focus |
| 889 | Zamazenta | Laser Focus |
| 890 | Eternatus | Eternabeam |
| 895 | Regidrago | Laser Focus |
| 898 | Calyrex | Aromatherapy |
| 1009 | Walking Wake | none; levels moved |
| 1010 | Iron Leaves | none; levels moved |
