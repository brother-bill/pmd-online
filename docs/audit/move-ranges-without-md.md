# Move ranges and abilities that no Mystery Dungeon game settles

**Built on 2026-12-24.** The owner chose "All four groups", so all 40 ranges
proposed in §1 are in the game (`CHOSEN_MOVE_RANGES` in
`src/app/shared/lib/pokemon-data/pmd-chosen-ranges.ts`). "Now" and "today"
below mean before that change.

**Since 2026-12-30** Hyper Voice hits the 8 tiles around the user (the owner's
choice), so "Ours match Explorers and stay as they are" below no longer covers
it. Every move's range against the games' own data is in
[move-ranges-against-the-games.md](move-ranges-against-the-games.md).

This was written as a report, with no code changed. It answers the
owner's question of 2026-12-24, asked after the Discord thread "Range moves"
(post 1583974832888877126): did that conversation miss any moves or abilities
with no Mystery Dungeon version?

Measured on 2026-12-24 against `main` at `2678929e1`.

## The answer

**Yes, and there is a second problem next to it.**

1.  **184 moves here have no version in any Mystery Dungeon game.** A few
    simple rules give them their range (§2), and two of those rules misfire. Nine
    shots hit only the tile in front (group A in §1). Twelve moves fly 10 tiles
    though their nearest Mystery Dungeon move does not (group C).
2.  **17 more moves do have a Mystery Dungeon range, and we don't use it.**
    Moonblast, Psyshock and Hurricane fly 10 tiles here and hit the tile in
    front in Super Mystery Dungeon (group B). Our range table was copied from a
    list that leaves out the ordinary "tile in front" moves. That gap was filled
    for Explorers of Sky, but not for the later games.

The three moves named in the thread:

| Move | Now | Verdict |
| --- | --- | --- |
| Pyro Ball | Tile in front | Should be ranged |
| Spirit Shackle | Tile in front | Should be ranged |
| Snipe Shot | **Already a line, 10 tiles** | Leave it |

The players were right about the other three. Psychic and Dragon Pulse hit the
tile in front in every Mystery Dungeon game that has them. Hyper Voice hits the
tile in front in Rescue Team and Explorers, and the 8 tiles around the user from
Gates to Infinity on, but never further. Ours match Explorers and stay as they are.

**Recommended:** build A and D. They are clear and touch few Pokémon. Build B
too, since it is the owner's own rule (match Mystery Dungeon), but knowingly: it
takes the range off moves many Pokémon learn. C follows the same thinking as B, so
take B and C together or neither.

## §1 The table to decide on

-   **A:** no Mystery Dungeon version, and too short here.
-   **B:** has a Mystery Dungeon range, and ours differs.
-   **C:** no Mystery Dungeon version, and too long here.
-   **D:** no Mystery Dungeon version, and aimed at the wrong side.

"Learned by" counts Pokémon that learn it by level, one per Pokédex number, then
by TM. "Wild Pokémon" counts those met outside boss fights that can know the move,
and the lowest level at which one can. Wild Pokémon draw a random moveset, so
"can know" is not "always has". These counts are higher than the "Enemies" column
of `docs/design/83-move-balance-audit.md`, which reads one fixed moveset per level.

| Group | Move | Now | Proposed | Learned by | Wild Pokémon | Why |
| --- | --- | --- | --- | --- | --- | --- |
| A | Pyro Ball | Tile in front, cuts corners | **Line, 10 tiles** | 1 | 1, from Lv 93 | Gunk Shot and Rock Wrecker, the thrown 120 and 150 power moves, are lines. Every ball move of 100 power or more that hits one target is |
| A | Spirit Shackle | Tile in front, cuts corners | **Line, 10 tiles** | 1 | 1, from Lv 51 | An arrow. Pin Missile is the nearest physical shot, a line in every game. Its 30% chance to hold the target would work from range too |
| A | Flower Trick | Tile in front, cuts corners | **Line, 10 tiles** | 1 | 1, from Lv 57 | A thrown bouquet. Razor Leaf is also Grass, physical and good at critical hits, and is a line in every game |
| A | Dragon Darts | Tile in front, cuts corners | **Line, 10 tiles** | 1 | 1, from Lv 53 | Launches two Dreepy. Twineedle, which also hits twice, is a line in every game that has it |
| A | Barb Barrage | Tile in front, cuts corners | **Line, 10 tiles** | 2 | 1, from Lv 66 | A volley of barbs, as Pin Missile. A close call: Poison Sting is the tile in front |
| A | Scale Shot | Tile in front, cuts corners | **Line, 10 tiles** | 1 + 81 by TM | No | 2 to 5 shots of 25 power, as Pin Missile and Bullet Seed. A close call: Icicle Spear and Rock Blast are the tile in front |
| A | Twin Beam | Tile in front, cuts corners | **Line, 10 tiles** | 2 | 2, from Lv 41 | Psybeam is a line in every game |
| A | Terrain Pulse | Tile in front, cuts corners | **Line, 10 tiles** | 3 | 3, from Lv 42 | Weather Ball has the same rule (50 power, doubled, type changes) and is a line |
| A | Tar Shot | Tile in front, cuts corners | **Line, 10 tiles** | 1 | No | String Shot is a line in every game, and Rescue Team DX gives the similar Toxic Thread 4 tiles |
| B | Moonblast | Line, 10 tiles | **Tile in front** | 41 | 27, from Lv 28; 8 bosses | Super Mystery Dungeon: tile in front |
| B | Psyshock | Line, 10 tiles | **Tile in front** | 26 + 134 by TM | 22, from Lv 23; 3 bosses | Gates to Infinity and Super Mystery Dungeon: tile in front |
| B | Hurricane | Line, 10 tiles | **Tile in front** | 26 + 78 by TM | 19, from Lv 34; 4 bosses | Gates to Infinity and Super Mystery Dungeon: tile in front |
| B | Inferno | Line, 10 tiles | **Tile in front** | 20 | 18, from Lv 40; 1 boss | Gates to Infinity and Super Mystery Dungeon: tile in front |
| B | Freeze-Dry | Line, 10 tiles | **Tile in front** | 16 | 11, from Lv 29; 2 bosses | Super Mystery Dungeon: tile in front |
| B | Volt Switch | Line, 10 tiles | **Tile in front** | 12 + 78 by TM | 9, from Lv 40; 1 boss | Gates to Infinity and Super Mystery Dungeon: tile in front |
| B | Mystical Fire | Line, 10 tiles | **Tile in front** | 7 | 4, from Lv 29; 2 bosses | Super Mystery Dungeon: tile in front |
| B | Fiery Dance | Line, 10 tiles | **Tile in front** | 2 | 1, from Lv 50 | Gates to Infinity and Super Mystery Dungeon: tile in front |
| B | Psystrike | Line, 10 tiles | **Tile in front** | 1 | No | Super Mystery Dungeon: tile in front |
| B | Secret Sword | Line, 10 tiles | **Tile in front** | 1 | No | Super Mystery Dungeon: tile in front |
| B | Fire Pledge | Line, 10 tiles | **Tile in front** | 0 + 30 by TM | No | Super Mystery Dungeon and Rescue Team DX: tile in front |
| B | Grass Pledge | Line, 10 tiles | **Tile in front** | 0 + 31 by TM | No | Super Mystery Dungeon and Rescue Team DX: tile in front |
| B | Water Pledge | Line, 10 tiles | **Tile in front** | 0 + 30 by TM | No | Super Mystery Dungeon and Rescue Team DX: tile in front |
| B | Round | All 8 tiles around | **Tile in front** | 23 + 876 by TM | 22, from Lv 10; 2 bosses | Gates to Infinity and Super Mystery Dungeon: tile in front |
| B | Noble Roar | Whole room | **Tile in front** | 17 | 9, from Lv 16 | Super Mystery Dungeon: tile in front |
| B | Confide | Whole room | **Tile in front** | 4 + 786 by TM | 4, from Lv 10 | Super Mystery Dungeon: tile in front |
| B | Toxic Thread | Tile in front, cuts corners | **Line, 10 tiles** | 2 | 2, from Lv 70 | Rescue Team DX: 4 tiles away. A line here is always 10 |
| C | Electro Drift | Line, 10 tiles | **2 tiles** | 1 | No | The user charges into the target, and it is the only contact move without a Mystery Dungeon range that goes 10 tiles. Volt Tackle is 2 tiles from Explorers on |
| C | Expanding Force | Line, 10 tiles | **Tile in front** | 4 + 89 by TM | 4, from Lv 29; 2 bosses | Psychic is the tile in front in every game. It would still fill the room on Psychic Terrain |
| C | Mystical Power | Line, 10 tiles | **Tile in front** | 3 | 3, from Lv 98; 1 boss | Psychic and Extrasensory |
| C | Esper Wing | Line, 10 tiles | **Tile in front** | 1 | No | A wing slash, as Air Slash |
| C | Revelation Dance | Line, 10 tiles | **Tile in front** | 1 | 1, from Lv 51 | Fiery Dance |
| C | Thunder Cage | Line, 10 tiles | **Tile in front** | 1 | No | Magma Storm, the other strong special that traps |
| C | Rising Voltage | Line, 10 tiles | **Tile in front** | 1 | No | Thunder |
| C | Bitter Malice | Line, 10 tiles | **Tile in front** | 2 | No | Hex |
| C | Strange Steam | Line, 10 tiles | **Tile in front** | 1 | No | Smog and Clear Smog |
| C | Scorching Sands | Line, 10 tiles | **Tile in front, cuts corners** | 0 + 81 by TM | No | Mud Shot, Mud Bomb and Sand Attack |
| C | Apple Acid | Line, 10 tiles | **Tile in front, cuts corners** | 1 | 1, from Lv 50 | Acid and Acid Spray |
| C | Lumina Crash | Line, 10 tiles | **All 8 tiles around** | 1 | No | Luster Purge, also a Psychic light that lowers Special Defense, as this game plays it |
| D | Decorate | Foe in front | **Teammate in front** | 1 | 1, from Lv 52 | It raises the Attack and Special Attack of whoever it hits, and today that is a foe. Coaching here, and Helping Hand and Aromatic Mist in Mystery Dungeon, go to teammates |
| D | Purify | Foe in front | **Teammate in front** | 1 | 1, from Lv 58 | It cures whoever it hits, and today that is a foe. Floral Healing already goes to the teammate in front |

### What each group would change in play

-   **Group A, against players.** Seven of the nine can be used by wild Pokémon,
    all from level 41 up, so early dungeons don't change. No boss uses any of
    them. A wild Pokémon's ranged hits do 15% less damage than its close ones
    (`enemyRangedPenalty`), so each would hit softer but from further away.
-   **Group A, for players.** Scale Shot is the one with reach: 81 Pokémon can
    learn it by TM. The three starter moves (Pyro Ball, Spirit Shackle, Flower
    Trick) each belong to one Pokémon. Flower Trick is the strongest change, as
    it never misses and always lands a critical hit.
-   **Group A also looks better.** A physical move that hits the tile in front
    plays as a lunge, so Cinderace runs into the foe to use Pyro Ball. As a line
    it plays as a shot.
-   **Group B, against players.** Fewer wild Pokémon and bosses would shoot from
    across a room, but those that get close would lose the 15% cut. Moonblast is
    the big one, with 27 wild Pokémon and several bosses. Strong moves are held
    back in early dungeons whatever their range (`enemyMoveBpCapByDL`).
-   **Group B, for players.** Moonblast, Psyshock, Hurricane and Volt Switch
    are learned by many Pokémon, by level or TM, so it needs a patch note.

### Corner cutting only

These 15 moves hit the tile in front here and in Mystery Dungeon, but ours also cut
corners and theirs do not: Baby-Doll Eyes, Clear Smog, Draining Kiss, Final Gambit, Hex, Icicle Crash, Infestation, Leaf Tornado, Play Nice, Quash, Smack Down, Stored Power, Tearful Look, Topsy-Turvy and Venoshock.
It is a small difference. Fix it with group B or leave it.

Four withheld moves (Parting Shot, Sticky Web, Ally Switch and After You) also
differ in range. No Pokémon has them, so it matters only if they are released.

## §2 Where today's ranges come from

A move's range is the first of these that has an answer:

1.  a hand-made choice (`pmd-move-overrides.ts`);
2.  a Mystery Dungeon game's range (`pmd-canon-ranges.ts`), Explorers of Sky first;
3.  a rule (`move-rules/range.ts`, then `classifyMove` in `pmd-move-adapter.ts`).

The 184 moves with no Mystery Dungeon version, by what decided them:

| Rule | Moves | Range it gives |
| --- | --- | --- |
| Contact | 62 | Physical and touches the target: tile in front |
| No contact | 22 | Physical and does not touch: tile in front, cuts corners |
| Strong special | 35 | Special, 70 power or more: line, 10 tiles |
| Weak special | 8 | Special, under 70 power or with no fixed power: tile in front, cuts corners |
| Spread | 22 | Hits several foes in the main series: all 8 tiles around |
| Sound | 4 | A sound attack on one target: all 8 tiles around |
| Priority | 5 | Strikes first in the main series: 2 tiles |
| Status | 19 | On the user, or on one Pokémon: user, or tile in front |
| Field | 4 | Weather, terrain or a whole team: floor or room |
| Hand | 3 | Jungle Healing, Lunar Blessing and Floral Healing, chosen one by one |

**Two rules cause the trouble.** Both can be tested on the moves Mystery Dungeon
does have:

-   **"Physical, does not touch" says tile in front.** That is right for thrown
    rocks, but Mystery Dungeon makes 9 of its 44 such moves lines: Gunk
    Shot, Rock Wrecker, Pin Missile, Bullet Seed, Razor Leaf and the like. Pyro
    Ball and Spirit Shackle fall here. Snipe Shot is special, so it got its line.
-   **"Special, 70 power or more" says a line.** Of the 66 Mystery Dungeon moves
    that fit this rule, only 18 are lines. 34 hit the tile in front.

## §3 What stands out, and what does not

### Shots that hit only the tile in front

Group A. These also looked like candidates, and are best left:

| Move | Nearest Mystery Dungeon move, and its range |
| --- | --- |
| Leafage | Magical Leaf, Ember and Water Gun: tile in front in Explorers. 19 wild Pokémon can know it, from level 1, so a line would put shooters in the first dungeons |
| Syrup Bomb, Grav Apple | Mud Bomb, Seed Bomb and Egg Bomb: tile in front |
| Mountain Gale | Icicle Crash, Rock Slide and Rock Throw: tile in front |
| Aqua Cutter, Tachyon Cutter | Psycho Cut and Air Cutter: tile in front |
| Shadow Bone | Bone Club: tile in front |
| Chilling Water, Infernal Parade | Water Gun and Will-O-Wisp: tile in front in Explorers |
| Triple Arrows | None fits. It opens with a kick, so the user is already next to the target. If Spirit Shackle becomes a line, players may ask for this one |

The rest of the "does not touch" moves are swings, pecks or blows at close range
(Gigaton Hammer, Ivy Cudgel, Beak Blast, Aura Wheel and so on).

### Contact moves that reach far

Only Electro Drift, in group C. Breaking Swipe and Mortal Spin hit the 8 tiles
around the user, which suits a sweep and a spin: Brutal Swing reaches 2 tiles
around in Rescue Team DX.

### Sound and whole-field moves that are not room-wide

**None should change.** Mystery Dungeon does not treat them as room-wide either.

-   **Sound attacks.** Seven have no Mystery Dungeon version: Clanging Scales,
    Overdrive, Sparkling Aria, Torch Song, Eerie Spell, Alluring Voice and Psychic
    Noise. All hit the 8 tiles around the user. Super Mystery Dungeon gives that
    range to 7 of its 10 sound attacks, and the room only to Boomburst.
-   **Attacks on several foes.** Ours hit the 8 tiles around. Of the 28 such moves
    in Mystery Dungeon, 12 hit the tile in front, 6 the tiles around, 5 a line and
    5 the room. The closest calls are the four storms (Bleakwind, Sandsear,
    Springtide and Wildbolt), which resemble Heat Wave and Blizzard, both
    room-wide. Room-wide 100 power attacks would mostly help bosses, so leave them.
-   **Dragon Energy** is Eruption and Water Spout again, and has the range Super
    Mystery Dungeon gives both.
-   **Weather, terrain and team moves** already reach the floor or the room.

### Long moves that should stay long

The other 23 strong special moves are beams, blasts, jets or shots (Steel Beam,
Armor Cannon, Meteor Beam, Pollen Puff, Snipe Shot), or have no near match in
Mystery Dungeon (Photon Geyser, Malignant Chain). Their lines are fine.

## §4 Abilities

264 abilities are held by Pokémon here. **95 have no Mystery Dungeon version**: 5
from generation 5, 3 from generation 6, 33 from generation 7, 20 from generation 8
and 34 from generation 9. The eight older ones were hidden abilities in those
generations. 94 of the 95 work here, and one does nothing on purpose.

| What it does here | Abilities |
| --- | --- |
| Raises a stat, or moves faster, when hit | Rattled (Speed, by Bug, Dark or Ghost), Stamina (Defense), Thermal Exchange (Attack, by Fire; no burns), Water Compaction (Defense, by Water), Steam Engine (Speed, by Fire or Water), Berserk (Special Attack, at half HP), Anger Shell (both attacks and Speed up, both defenses down, at half HP) |
| Answers a hit | Cotton Down (everyone within 2 tiles moves slower), Gooey (the attacker moves slower), Sand Spit (sandstorm), Innards Out (damage back when it faints), Wind Power and Electromorphosis (next Electric move doubled), Gulp Missile (spits its catch), Pickpocket (takes the attacker's item), Toxic Debris (a Poison Trap), Seed Sower (Grassy Terrain) |
| Swaps or passes on an ability | Lingering Aroma, Wandering Spirit, Receiver |
| Blocks a kind of move | Bulletproof (ball and bomb moves), Earth Eater (Ground, heals), Well-Baked Body (Fire, raises Defense), Wind Rider (wind moves, raises Attack), Good as Gold (status moves aimed at it) |
| Blocks quick moves for itself and teammates within 2 tiles | Armor Tail, Dazzling, Queenly Majesty |
| Takes less damage | Fluffy (contact halved, Fire doubled), Purifying Salt (Ghost halved; no major status), Prism Armor (super effective ×0.75), Shadow Shield (halved at full HP), Disguise and Ice Face (block one hit a floor) |
| Deals more damage | Water Bubble (Water doubled; Fire on it halved; no burns), Sharpness, Steelworker and Dragon's Maw (×1.5), Transistor and Punk Rock (×1.3; sound moves on Punk Rock halved), Stakeout (doubled on a Pokémon in the turn it arrives), Supreme Overlord (+10% for each fainted teammate), Merciless (always a critical hit on a poisoned target), Slush Rush (a second strike in hail, player's team only) |
| Helps teammates within 2 tiles | Battery (special moves ×1.3), Power Spot (×1.3), Friend Guard (damage taken ×0.75), Aroma Veil (no Taunt, Encore, Disable and the like), Hospitality (a quarter HP when a floor starts), Commander (boosts a Dondozo) |
| Weakens everyone within 4 tiles | Sword, Tablets, Vessel and Beads of Ruin (one stat ×0.75 each) |
| Raises a stat after a knockout | Beast Boost, Chilling Neigh, Grim Neigh, Soul-Heart (any faint on the floor) |
| Acts when a floor starts | Intrepid Sword (Attack), Dauntless Shield (Defense), Supersweet Syrup (foes within 2 tiles lose evasion), Screen Cleaner (ends Reflect and Light Screen), Orichalcum Pulse (sun; Attack up a third in sun), Electric, Grassy, Misty and Psychic Surge (their terrain), Hadron Engine (Electric Terrain; Special Attack up a third on it) |
| Raises its best stat in sun or on Electric Terrain | Protosynthesis, Quark Drive |
| Reaches the whole floor | Neutralizing Gas (switches off every other Pokémon's abilities) |
| Changes form | Hunger Switch, Schooling, Shields Down, Zero to Hero, Tera Shift. Only on a player's team |
| Status | Corrosion (poisons Poison and Steel types), Toxic Chain (12% chance of bad poison), Poison Puppeteer (its poison also confuses), Comatose (no status lands) |
| Protects its stats or its place | Full Metal Body (stats can't be lowered), Guard Dog (can't be moved; ignores Intimidate) |
| Leaves at half HP | Emergency Exit, Wimp Out (warps away, once a floor, never the leader) |
| Berries and items | Ripen (berries doubled), Cud Chew (eats a berry twice), Ball Fetch (fetches one missed throw a floor) |
| Turn order and copying | Mycelium Might (status moves land last and ignore abilities), Triage (healing moves are quick), Dancer (copies a dance within 2 tiles), Opportunist (copies a foe's raise within 2 tiles) |
| Weight | Heavy Metal, Light Metal |
| Gets through shields | Unseen Fist |
| Does nothing, on purpose | RKS System (there are no Memory items) |

**What stands out:**

-   **Nine do less, or nothing, on a party floor.** Dancer, Opportunist, Seed
    Sower, Toxic Debris, Hadron Engine and the four Surges work only in a solo run
    (Hadron Engine keeps its boost). This is a limit of party play, and
    each ability's text says so.
-   **Reach is consistent.** An ability that touches others nearby reaches 2 tiles,
    and the four Ruin abilities 4. Only Neutralizing Gas, Soul-Heart, Screen Cleaner,
    and weather and terrain reach the whole floor.
-   **No ability needs a change** because Mystery Dungeon plays it differently: for
    these 95 there is nothing to compare with.

## §5 Why the earlier audit missed this

The page `/wiki/open-moves/` and its audit (`docs/design/83-move-balance-audit.md`)
list where the game differs from Mystery Dungeon or from our own rules. Neither
kind of problem here could show up:

-   **Moves with no Mystery Dungeon version (A, C, D).** The audit has nothing to
    compare them with, so it checks that they follow our rules. They do. The rules
    are what is wrong.
-   **Moves from the later games (B).** The audit compares ranges only for moves in
    Explorers of Sky. Moonblast has no range in our table, so a rule answered for it,
    and the audit marked it "same".
-   **Some moves are never checked.** A move no enemy or starter uses, with no other
    risk flag, gets no verdict. Snipe Shot and Electro Drift are two.

The page has also changed since the ticket was written. Today it lists **0**
differing moves, **49** withheld moves and **8** reduced abilities, not 1, 53 and 8.

A lasting fix is to store the Gates to Infinity, Super Mystery Dungeon and Rescue
Team DX ranges in the table, as was done for Explorers of Sky, and have the audit
compare against them.

## §6 Sources and limits

-   **Moves:** the "Pokémon Mystery Dungeon series" section of all 808 Bulbapedia
    move pages (759 moves in play and 49 withheld), read on 2026-12-24, with
    [the list of moves by range](https://bulbapedia.bulbagarden.net/wiki/List_of_moves_by_range_in_the_Pok%C3%A9mon_Mystery_Dungeon_series).
    A move counts as having no version when its page has no such section.
-   **Abilities:** the same section of all 264 ability pages, the same day.
-   **Games covered:** Red and Blue Rescue Team, Explorers of Time, Darkness and Sky,
    the Japanese WiiWare games, Gates to Infinity, Super Mystery Dungeon and Rescue
    Team DX.
-   **One source.** Bulbapedia is the only one. Its Rescue Team DX rows cover mostly
    moves new to that game, so a range that game changed could be missing here.
-   **Line length.** Super Mystery Dungeon's lines are 4 tiles. Ours are 10, as in
    Explorers, whichever game a move comes from.
-   **Where the games disagree,** a few of our moves follow a later game and not
    Explorers (Surf, Muddy Water, Sacred Fire, Water Spout, Luster Purge, Psycho
    Boost, Vine Whip, Feint and Bonemerang). They match a Mystery Dungeon
    game, so they are not in §1. Fling was listed with them until 2026-12-26: its
    row was the later games' fan, while the move played was Explorers' throw of
    the foe in front, which is its row now.
-   **Not measured:** win rates or damage after a change. The "nearest move" in
    groups A, C and D is a judgment, and the close calls say so.

## Open items

-   none (built 2026-12-24): groups A, B, C and D in §1, all 40 moves.
-   none (not chosen, the owner's to ask for): the corner cutting under §1, and
    the range check for later games in §5.

## Appendix: every move with no Mystery Dungeon version

184 moves in play. Each name links to the page that shows it has no Mystery
Dungeon section. "Rule" is the row in §2 that gave the range. Eternabeam is known
only by a boss.

| Move | Kind | Range here | Rule | Learned by | Wild Pokémon |
| --- | --- | --- | --- | --- | --- |
| [Accelerock](<https://bulbapedia.bulbagarden.net/wiki/Accelerock_(move)>) | Physical 40 | 2 tiles | Priority | 1 | 1, from Lv 50 |
| [Alluring Voice](<https://bulbapedia.bulbagarden.net/wiki/Alluring_Voice_(move)>) | Special 80 | All 8 tiles around | Sound | 0 + 61 by TM | No |
| [Anchor Shot](<https://bulbapedia.bulbagarden.net/wiki/Anchor_Shot_(move)>) | Physical 80 | Tile in front | Contact | 1 | 1, from Lv 79 |
| [Apple Acid](<https://bulbapedia.bulbagarden.net/wiki/Apple_Acid_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | 1, from Lv 50 |
| [Aqua Cutter](<https://bulbapedia.bulbagarden.net/wiki/Aqua_Cutter_(move)>) | Physical 70 | Tile in front, cuts corners | No contact | 5 | 5, from Lv 30 |
| [Aqua Step](<https://bulbapedia.bulbagarden.net/wiki/Aqua_Step_(move)>) | Physical 80 | Tile in front | Contact | 1 | 1, from Lv 84 |
| [Armor Cannon](<https://bulbapedia.bulbagarden.net/wiki/Armor_Cannon_(move)>) | Special 120 | Line, 10 tiles | Strong special | 1 | 1, from Lv 70 |
| [Astral Barrage](<https://bulbapedia.bulbagarden.net/wiki/Astral_Barrage_(move)>) | Special 120 | All 8 tiles around | Spread | 1 | No |
| [Aura Wheel](<https://bulbapedia.bulbagarden.net/wiki/Aura_Wheel_(move)>) | Physical 110 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 83 |
| [Axe Kick](<https://bulbapedia.bulbagarden.net/wiki/Axe_Kick_(move)>) | Physical 120 | Tile in front | Contact | 4 | 3, from Lv 73 |
| [Baneful Bunker](<https://bulbapedia.bulbagarden.net/wiki/Baneful_Bunker_(move)>) | Status | User | Status | 1 | 1, from Lv 84 |
| [Barb Barrage](<https://bulbapedia.bulbagarden.net/wiki/Barb_Barrage_(move)>) | Physical 60 | Tile in front, cuts corners | No contact | 2 | 1, from Lv 66 |
| [Beak Blast](<https://bulbapedia.bulbagarden.net/wiki/Beak_Blast_(move)>) | Physical 100 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 59 |
| [Bitter Blade](<https://bulbapedia.bulbagarden.net/wiki/Bitter_Blade_(move)>) | Physical 90 | Tile in front | Contact | 1 | 1, from Lv 75 |
| [Bitter Malice](<https://bulbapedia.bulbagarden.net/wiki/Bitter_Malice_(move)>) | Special 75 | Line, 10 tiles | Strong special | 2 | No |
| [Bleakwind Storm](<https://bulbapedia.bulbagarden.net/wiki/Bleakwind_Storm_(move)>) | Special 100 | All 8 tiles around | Spread | 1 | No |
| [Blood Moon](<https://bulbapedia.bulbagarden.net/wiki/Blood_Moon_(move)>) | Special 140 | Line, 10 tiles | Strong special | 1 | No |
| [Body Press](<https://bulbapedia.bulbagarden.net/wiki/Body_Press_(move)>) | Physical 80 | Tile in front | Contact | 2 + 157 by TM | No; 1 boss |
| [Bolt Beak](<https://bulbapedia.bulbagarden.net/wiki/Bolt_Beak_(move)>) | Physical 85 | Tile in front | Contact | 2 | 2, from Lv 63 |
| [Branch Poke](<https://bulbapedia.bulbagarden.net/wiki/Branch_Poke_(move)>) | Physical 40 | Tile in front | Contact | 5 | 5, from Lv 6 |
| [Breaking Swipe](<https://bulbapedia.bulbagarden.net/wiki/Breaking_Swipe_(move)>) | Physical 60 | All 8 tiles around | Spread | 10 + 78 by TM | 7, from Lv 35 |
| [Burning Bulwark](<https://bulbapedia.bulbagarden.net/wiki/Burning_Bulwark_(move)>) | Status | User | Status | 1 | No |
| [Burning Jealousy](<https://bulbapedia.bulbagarden.net/wiki/Burning_Jealousy_(move)>) | Special 70 | All 8 tiles around | Spread | 0 + 54 by TM | No |
| [Ceaseless Edge](<https://bulbapedia.bulbagarden.net/wiki/Ceaseless_Edge_(move)>) | Physical 65 | Tile in front | Contact | 1 | No |
| [Chilling Water](<https://bulbapedia.bulbagarden.net/wiki/Chilling_Water_(move)>) | Special 50 | Tile in front, cuts corners | Weak special | 0 + 198 by TM | No |
| [Chloroblast](<https://bulbapedia.bulbagarden.net/wiki/Chloroblast_(move)>) | Special 150 | Line, 10 tiles | Strong special | 1 | No |
| [Clanging Scales](<https://bulbapedia.bulbagarden.net/wiki/Clanging_Scales_(move)>) | Special 110 | All 8 tiles around | Spread | 1 | 1, from Lv 95 |
| [Clangorous Soul](<https://bulbapedia.bulbagarden.net/wiki/Clangorous_Soul_(move)>) | Status | User | Status | 1 | 1, from Lv 95 |
| [Coaching](<https://bulbapedia.bulbagarden.net/wiki/Coaching_(move)>) | Status | Tile in front (teammate) | Status | 0 + 69 by TM | No |
| [Collision Course](<https://bulbapedia.bulbagarden.net/wiki/Collision_Course_(move)>) | Physical 100 | Tile in front | Contact | 1 | No |
| [Comeuppance](<https://bulbapedia.bulbagarden.net/wiki/Comeuppance_(move)>) | Physical | Tile in front | Contact | 4 | 3, from Lv 45 |
| [Core Enforcer](<https://bulbapedia.bulbagarden.net/wiki/Core_Enforcer_(move)>) | Special 100 | All 8 tiles around | Spread | 1 | No; 1 boss |
| [Darkest Lariat](<https://bulbapedia.bulbagarden.net/wiki/Darkest_Lariat_(move)>) | Physical 85 | Tile in front | Contact | 1 | 1, from Lv 51 |
| [Decorate](<https://bulbapedia.bulbagarden.net/wiki/Decorate_(move)>) | Status | Tile in front, cuts corners | Status | 1 | 1, from Lv 52 |
| [Dire Claw](<https://bulbapedia.bulbagarden.net/wiki/Dire_Claw_(move)>) | Physical 80 | Tile in front | Contact | 1 | 1, from Lv 53 |
| [Double Iron Bash](<https://bulbapedia.bulbagarden.net/wiki/Double_Iron_Bash_(move)>) | Physical 60 | Tile in front | Contact | 1 | No |
| [Double Shock](<https://bulbapedia.bulbagarden.net/wiki/Double_Shock_(move)>) | Physical 120 | Tile in front | Contact | 1 | 1, from Lv 76 |
| [Dragon Darts](<https://bulbapedia.bulbagarden.net/wiki/Dragon_Darts_(move)>) | Physical 50 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 53 |
| [Dragon Energy](<https://bulbapedia.bulbagarden.net/wiki/Dragon_Energy_(move)>) | Special 150 | All 8 tiles around | Spread | 1 | No; 1 boss |
| [Dragon Hammer](<https://bulbapedia.bulbagarden.net/wiki/Dragon_Hammer_(move)>) | Physical 90 | Tile in front | Contact | 2 | 1, from Lv 58 |
| [Drum Beating](<https://bulbapedia.bulbagarden.net/wiki/Drum_Beating_(move)>) | Physical 80 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 51 |
| [Dual Wingbeat](<https://bulbapedia.bulbagarden.net/wiki/Dual_Wingbeat_(move)>) | Physical 40 | Tile in front | Contact | 5 + 111 by TM | 4, from Lv 27 |
| [Dynamax Cannon](<https://bulbapedia.bulbagarden.net/wiki/Dynamax_Cannon_(move)>) | Special 100 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Eerie Spell](<https://bulbapedia.bulbagarden.net/wiki/Eerie_Spell_(move)>) | Special 80 | All 8 tiles around | Sound | 1 | No |
| [Electro Drift](<https://bulbapedia.bulbagarden.net/wiki/Electro_Drift_(move)>) | Special 100 | Line, 10 tiles | Strong special | 1 | No |
| [Electro Shot](<https://bulbapedia.bulbagarden.net/wiki/Electro_Shot_(move)>) | Special 130 | Line, 10 tiles | Strong special | 1 | 1, from Lv 95 |
| [Esper Wing](<https://bulbapedia.bulbagarden.net/wiki/Esper_Wing_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | No |
| [Eternabeam](<https://bulbapedia.bulbagarden.net/wiki/Eternabeam_(move)>) | Special 160 | Line, 10 tiles | Strong special | 0 | No; 1 boss |
| [Expanding Force](<https://bulbapedia.bulbagarden.net/wiki/Expanding_Force_(move)>) | Special 80 | Line, 10 tiles | Strong special | 4 + 89 by TM | 4, from Lv 29; 2 bosses |
| [False Surrender](<https://bulbapedia.bulbagarden.net/wiki/False_Surrender_(move)>) | Physical 80 | Tile in front | Contact | 2 | 2, from Lv 20 |
| [Fickle Beam](<https://bulbapedia.bulbagarden.net/wiki/Fickle_Beam_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | 1, from Lv 57 |
| [Fiery Wrath](<https://bulbapedia.bulbagarden.net/wiki/Fiery_Wrath_(move)>) | Special 90 | All 8 tiles around | Spread | 1 | No |
| [Fillet Away](<https://bulbapedia.bulbagarden.net/wiki/Fillet_Away_(move)>) | Status | User | Status | 1 | 1, from Lv 85 |
| [Fire Lash](<https://bulbapedia.bulbagarden.net/wiki/Fire_Lash_(move)>) | Physical 80 | Tile in front | Contact | 4 | 4, from Lv 53 |
| [First Impression](<https://bulbapedia.bulbagarden.net/wiki/First_Impression_(move)>) | Physical 90 | 2 tiles | Priority | 6 | 5, from Lv 63 |
| [Fishious Rend](<https://bulbapedia.bulbagarden.net/wiki/Fishious_Rend_(move)>) | Physical 85 | Tile in front | Contact | 2 | 2, from Lv 87 |
| [Fleur Cannon](<https://bulbapedia.bulbagarden.net/wiki/Fleur_Cannon_(move)>) | Special 130 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Flip Turn](<https://bulbapedia.bulbagarden.net/wiki/Flip_Turn_(move)>) | Physical 60 | Tile in front | Contact | 2 + 67 by TM | 1, from Lv 58 |
| [Floral Healing](<https://bulbapedia.bulbagarden.net/wiki/Floral_Healing_(move)>) | Status | Tile in front (teammate) | Hand | 1 | 1, from Lv 52 |
| [Flower Trick](<https://bulbapedia.bulbagarden.net/wiki/Flower_Trick_(move)>) | Physical 70 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 57 |
| [Freezing Glare](<https://bulbapedia.bulbagarden.net/wiki/Freezing_Glare_(move)>) | Special 90 | Line, 10 tiles | Strong special | 1 | No |
| [Gear Up](<https://bulbapedia.bulbagarden.net/wiki/Gear_Up_(move)>) | Status | Whole room (own team) | Field | 1 | 1, from Lv 61 |
| [Gigaton Hammer](<https://bulbapedia.bulbagarden.net/wiki/Gigaton_Hammer_(move)>) | Physical 160 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 53 |
| [Glacial Lance](<https://bulbapedia.bulbagarden.net/wiki/Glacial_Lance_(move)>) | Physical 120 | All 8 tiles around | Spread | 1 | No |
| [Glaive Rush](<https://bulbapedia.bulbagarden.net/wiki/Glaive_Rush_(move)>) | Physical 120 | Tile in front | Contact | 1 | 1, from Lv 87 |
| [Grassy Glide](<https://bulbapedia.bulbagarden.net/wiki/Grassy_Glide_(move)>) | Physical 55 | Tile in front | Contact | 0 + 102 by TM | No |
| [Grav Apple](<https://bulbapedia.bulbagarden.net/wiki/Grav_Apple_(move)>) | Physical 80 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 88 |
| [Hard Press](<https://bulbapedia.bulbagarden.net/wiki/Hard_Press_(move)>) | Physical 100 | Tile in front | Contact | 0 + 44 by TM | No |
| [Headlong Rush](<https://bulbapedia.bulbagarden.net/wiki/Headlong_Rush_(move)>) | Physical 120 | Tile in front | Contact | 4 | 3, from Lv 63 |
| [Hydro Steam](<https://bulbapedia.bulbagarden.net/wiki/Hydro_Steam_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | No |
| [Hyper Drill](<https://bulbapedia.bulbagarden.net/wiki/Hyper_Drill_(move)>) | Physical 100 | Tile in front | Contact | 2 | 2, from Lv 48 |
| [Ice Hammer](<https://bulbapedia.bulbagarden.net/wiki/Ice_Hammer_(move)>) | Physical 100 | Tile in front | Contact | 1 | 1, from Lv 65 |
| [Ice Spinner](<https://bulbapedia.bulbagarden.net/wiki/Ice_Spinner_(move)>) | Physical 80 | Tile in front | Contact | 2 + 68 by TM | 2, from Lv 44 |
| [Infernal Parade](<https://bulbapedia.bulbagarden.net/wiki/Infernal_Parade_(move)>) | Special 60 | Tile in front, cuts corners | Weak special | 1 | No |
| [Ivy Cudgel](<https://bulbapedia.bulbagarden.net/wiki/Ivy_Cudgel_(move)>) | Physical 100 | Tile in front, cuts corners | No contact | 1 | No; 1 boss |
| [Jaw Lock](<https://bulbapedia.bulbagarden.net/wiki/Jaw_Lock_(move)>) | Physical 80 | Tile in front | Contact | 5 | 2, from Lv 35 |
| [Jet Punch](<https://bulbapedia.bulbagarden.net/wiki/Jet_Punch_(move)>) | Physical 60 | 2 tiles | Priority | 1 | 1, from Lv 58 |
| [Jungle Healing](<https://bulbapedia.bulbagarden.net/wiki/Jungle_Healing_(move)>) | Status | Whole room (own team) | Hand | 1 | No |
| [Kowtow Cleave](<https://bulbapedia.bulbagarden.net/wiki/Kowtow_Cleave_(move)>) | Physical 85 | Tile in front | Contact | 1 | 1, from Lv 80 |
| [Lash Out](<https://bulbapedia.bulbagarden.net/wiki/Lash_Out_(move)>) | Physical 75 | Tile in front | Contact | 0 + 133 by TM | No |
| [Last Respects](<https://bulbapedia.bulbagarden.net/wiki/Last_Respects_(move)>) | Physical 50 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 53 |
| [Leafage](<https://bulbapedia.bulbagarden.net/wiki/Leafage_(move)>) | Physical 40 | Tile in front, cuts corners | No contact | 20 | 19, from Lv 1 |
| [Life Dew](<https://bulbapedia.bulbagarden.net/wiki/Life_Dew_(move)>) | Status | Whole room (own team) | Field | 27 | 22, from Lv 8; 1 boss |
| [Light of Ruin](<https://bulbapedia.bulbagarden.net/wiki/Light_of_Ruin_(move)>) | Special 140 | Line, 10 tiles | Strong special | 1 | No |
| [Lumina Crash](<https://bulbapedia.bulbagarden.net/wiki/Lumina_Crash_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | No |
| [Lunar Blessing](<https://bulbapedia.bulbagarden.net/wiki/Lunar_Blessing_(move)>) | Status | Whole room (own team) | Hand | 1 | No |
| [Lunge](<https://bulbapedia.bulbagarden.net/wiki/Lunge_(move)>) | Physical 80 | Tile in front | Contact | 12 + 79 by TM | 7, from Lv 47 |
| [Magic Powder](<https://bulbapedia.bulbagarden.net/wiki/Magic_Powder_(move)>) | Status | Tile in front, cuts corners | Status | 1 | 1, from Lv 64 |
| [Make It Rain](<https://bulbapedia.bulbagarden.net/wiki/Make_It_Rain_(move)>) | Special 120 | All 8 tiles around | Spread | 1 | 1, from Lv 80 |
| [Malignant Chain](<https://bulbapedia.bulbagarden.net/wiki/Malignant_Chain_(move)>) | Special 100 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Matcha Gotcha](<https://bulbapedia.bulbagarden.net/wiki/Matcha_Gotcha_(move)>) | Special 80 | All 8 tiles around | Spread | 1 | 1, from Lv 53 |
| [Meteor Assault](<https://bulbapedia.bulbagarden.net/wiki/Meteor_Assault_(move)>) | Physical 150 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 77 |
| [Meteor Beam](<https://bulbapedia.bulbagarden.net/wiki/Meteor_Beam_(move)>) | Special 120 | Line, 10 tiles | Strong special | 0 + 88 by TM | No |
| [Mighty Cleave](<https://bulbapedia.bulbagarden.net/wiki/Mighty_Cleave_(move)>) | Physical 95 | Tile in front | Contact | 1 | No |
| [Mind Blown](<https://bulbapedia.bulbagarden.net/wiki/Mind_Blown_(move)>) | Special 150 | All 8 tiles around (teammates too) | Spread | 1 | No; 1 boss |
| [Misty Explosion](<https://bulbapedia.bulbagarden.net/wiki/Misty_Explosion_(move)>) | Special 100 | All 8 tiles around (teammates too) | Spread | 0 + 25 by TM | No |
| [Moongeist Beam](<https://bulbapedia.bulbagarden.net/wiki/Moongeist_Beam_(move)>) | Special 100 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Mortal Spin](<https://bulbapedia.bulbagarden.net/wiki/Mortal_Spin_(move)>) | Physical 30 | All 8 tiles around | Spread | 1 | 1, from Lv 84 |
| [Mountain Gale](<https://bulbapedia.bulbagarden.net/wiki/Mountain_Gale_(move)>) | Physical 100 | Tile in front, cuts corners | No contact | 1 | No |
| [Multi-Attack](<https://bulbapedia.bulbagarden.net/wiki/Multi-Attack_(move)>) | Physical 120 | Tile in front | Contact | 1 | No |
| [Mystical Power](<https://bulbapedia.bulbagarden.net/wiki/Mystical_Power_(move)>) | Special 70 | Line, 10 tiles | Strong special | 3 | 3, from Lv 98; 1 boss |
| [Nature's Madness](<https://bulbapedia.bulbagarden.net/wiki/Nature's_Madness_(move)>) | Special | Tile in front, cuts corners | Weak special | 4 | No |
| [No Retreat](<https://bulbapedia.bulbagarden.net/wiki/No_Retreat_(move)>) | Status | User | Status | 1 | 1, from Lv 76 |
| [Obstruct](<https://bulbapedia.bulbagarden.net/wiki/Obstruct_(move)>) | Status | User | Status | 1 | 1, from Lv 49 |
| [Order Up](<https://bulbapedia.bulbagarden.net/wiki/Order_Up_(move)>) | Physical 80 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 50 |
| [Overdrive](<https://bulbapedia.bulbagarden.net/wiki/Overdrive_(move)>) | Special 80 | All 8 tiles around | Spread | 1 | 1, from Lv 55 |
| [Photon Geyser](<https://bulbapedia.bulbagarden.net/wiki/Photon_Geyser_(move)>) | Special 100 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Plasma Fists](<https://bulbapedia.bulbagarden.net/wiki/Plasma_Fists_(move)>) | Physical 100 | Tile in front | Contact | 1 | No; 1 boss |
| [Pollen Puff](<https://bulbapedia.bulbagarden.net/wiki/Pollen_Puff_(move)>) | Special 90 | Line, 10 tiles | Strong special | 1 + 36 by TM | 1, from Lv 68 |
| [Population Bomb](<https://bulbapedia.bulbagarden.net/wiki/Population_Bomb_(move)>) | Physical 20 | Tile in front | Contact | 2 | 2, from Lv 68 |
| [Pounce](<https://bulbapedia.bulbagarden.net/wiki/Pounce_(move)>) | Physical 50 | Tile in front | Contact | 0 + 84 by TM | No |
| [Power Trip](<https://bulbapedia.bulbagarden.net/wiki/Power_Trip_(move)>) | Physical 20 | Tile in front | Contact | 10 | 10, from Lv 9; 1 boss |
| [Prismatic Laser](<https://bulbapedia.bulbagarden.net/wiki/Prismatic_Laser_(move)>) | Special 160 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Psyblade](<https://bulbapedia.bulbagarden.net/wiki/Psyblade_(move)>) | Physical 80 | Tile in front | Contact | 1 | No |
| [Psychic Fangs](<https://bulbapedia.bulbagarden.net/wiki/Psychic_Fangs_(move)>) | Physical 85 | Tile in front | Contact | 2 + 71 by TM | 1, from Lv 49 |
| [Psychic Noise](<https://bulbapedia.bulbagarden.net/wiki/Psychic_Noise_(move)>) | Special 75 | All 8 tiles around | Sound | 0 + 68 by TM | No |
| [Psychic Terrain](<https://bulbapedia.bulbagarden.net/wiki/Psychic_Terrain_(move)>) | Status | Whole floor | Field | 6 + 71 by TM | 4, from Lv 49 |
| [Psyshield Bash](<https://bulbapedia.bulbagarden.net/wiki/Psyshield_Bash_(move)>) | Physical 70 | Tile in front | Contact | 1 | 1, from Lv 48 |
| [Purify](<https://bulbapedia.bulbagarden.net/wiki/Purify_(move)>) | Status | Tile in front, cuts corners | Status | 1 | 1, from Lv 58 |
| [Pyro Ball](<https://bulbapedia.bulbagarden.net/wiki/Pyro_Ball_(move)>) | Physical 120 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 93 |
| [Rage Fist](<https://bulbapedia.bulbagarden.net/wiki/Rage_Fist_(move)>) | Physical 50 | Tile in front | Contact | 2 | 2, from Lv 38 |
| [Raging Bull](<https://bulbapedia.bulbagarden.net/wiki/Raging_Bull_(move)>) | Physical 90 | Tile in front | Contact | 1 | 1, from Lv 43 |
| [Raging Fury](<https://bulbapedia.bulbagarden.net/wiki/Raging_Fury_(move)>) | Physical 38 | Tile in front, cuts corners | No contact | 3 | 1, from Lv 77 |
| [Revelation Dance](<https://bulbapedia.bulbagarden.net/wiki/Revelation_Dance_(move)>) | Special 90 | Line, 10 tiles | Strong special | 1 | 1, from Lv 51 |
| [Rising Voltage](<https://bulbapedia.bulbagarden.net/wiki/Rising_Voltage_(move)>) | Special 70 | Line, 10 tiles | Strong special | 1 | No |
| [Ruination](<https://bulbapedia.bulbagarden.net/wiki/Ruination_(move)>) | Special | Tile in front, cuts corners | Weak special | 4 | No |
| [Salt Cure](<https://bulbapedia.bulbagarden.net/wiki/Salt_Cure_(move)>) | Physical 40 | Tile in front, cuts corners | No contact | 2 | 2, from Lv 16 |
| [Sandsear Storm](<https://bulbapedia.bulbagarden.net/wiki/Sandsear_Storm_(move)>) | Special 100 | All 8 tiles around | Spread | 1 | No |
| [Scale Shot](<https://bulbapedia.bulbagarden.net/wiki/Scale_Shot_(move)>) | Physical 25 | Tile in front, cuts corners | No contact | 1 + 81 by TM | No |
| [Scorching Sands](<https://bulbapedia.bulbagarden.net/wiki/Scorching_Sands_(move)>) | Special 70 | Line, 10 tiles | Strong special | 0 + 81 by TM | No |
| [Shadow Bone](<https://bulbapedia.bulbagarden.net/wiki/Shadow_Bone_(move)>) | Physical 85 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 36 |
| [Shed Tail](<https://bulbapedia.bulbagarden.net/wiki/Shed_Tail_(move)>) | Status | User | Status | 3 | 3, from Lv 52 |
| [Shell Side Arm](<https://bulbapedia.bulbagarden.net/wiki/Shell_Side_Arm_(move)>) | Special 90 | Line, 10 tiles | Strong special | 1 | No |
| [Shell Trap](<https://bulbapedia.bulbagarden.net/wiki/Shell_Trap_(move)>) | Special 150 | All 8 tiles around | Spread | 1 | 1, from Lv 60 |
| [Shelter](<https://bulbapedia.bulbagarden.net/wiki/Shelter_(move)>) | Status | User | Status | 2 | No |
| [Shore Up](<https://bulbapedia.bulbagarden.net/wiki/Shore_Up_(move)>) | Status | User | Status | 2 | 2, from Lv 60 |
| [Silk Trap](<https://bulbapedia.bulbagarden.net/wiki/Silk_Trap_(move)>) | Status | User | Status | 1 | 1, from Lv 56 |
| [Skitter Smack](<https://bulbapedia.bulbagarden.net/wiki/Skitter_Smack_(move)>) | Physical 70 | Tile in front | Contact | 5 + 126 by TM | 5, from Lv 52 |
| [Snap Trap](<https://bulbapedia.bulbagarden.net/wiki/Snap_Trap_(move)>) | Physical 35 | Tile in front | Contact | 1 | No |
| [Snipe Shot](<https://bulbapedia.bulbagarden.net/wiki/Snipe_Shot_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | 1, from Lv 58 |
| [Snowscape](<https://bulbapedia.bulbagarden.net/wiki/Snowscape_(move)>) | Status | Whole floor | Field | 16 + 90 by TM | 13, from Lv 43 |
| [Solar Blade](<https://bulbapedia.bulbagarden.net/wiki/Solar_Blade_(move)>) | Physical 125 | Tile in front | Contact | 4 + 46 by TM | 2, from Lv 75 |
| [Sparkling Aria](<https://bulbapedia.bulbagarden.net/wiki/Sparkling_Aria_(move)>) | Special 90 | All 8 tiles around (teammates too) | Spread | 1 | 1, from Lv 47 |
| [Spectral Thief](<https://bulbapedia.bulbagarden.net/wiki/Spectral_Thief_(move)>) | Physical 90 | Tile in front | Contact | 1 | No; 1 boss |
| [Spicy Extract](<https://bulbapedia.bulbagarden.net/wiki/Spicy_Extract_(move)>) | Status | Tile in front, cuts corners | Status | 1 | 1, from Lv 79 |
| [Spin Out](<https://bulbapedia.bulbagarden.net/wiki/Spin_Out_(move)>) | Physical 100 | Tile in front | Contact | 2 | 2, from Lv 51 |
| [Spirit Break](<https://bulbapedia.bulbagarden.net/wiki/Spirit_Break_(move)>) | Physical 75 | Tile in front | Contact | 2 | 1, from Lv 51 |
| [Spirit Shackle](<https://bulbapedia.bulbagarden.net/wiki/Spirit_Shackle_(move)>) | Physical 80 | Tile in front, cuts corners | No contact | 1 | 1, from Lv 51 |
| [Springtide Storm](<https://bulbapedia.bulbagarden.net/wiki/Springtide_Storm_(move)>) | Special 100 | All 8 tiles around | Spread | 1 | No; 1 boss |
| [Steam Eruption](<https://bulbapedia.bulbagarden.net/wiki/Steam_Eruption_(move)>) | Special 110 | Line, 10 tiles | Strong special | 1 | No |
| [Steel Beam](<https://bulbapedia.bulbagarden.net/wiki/Steel_Beam_(move)>) | Special 140 | Line, 10 tiles | Strong special | 0 + 79 by TM | No |
| [Steel Roller](<https://bulbapedia.bulbagarden.net/wiki/Steel_Roller_(move)>) | Physical 130 | Tile in front | Contact | 1 | No |
| [Stone Axe](<https://bulbapedia.bulbagarden.net/wiki/Stone_Axe_(move)>) | Physical 65 | Tile in front | Contact | 1 | 1, from Lv 62 |
| [Strange Steam](<https://bulbapedia.bulbagarden.net/wiki/Strange_Steam_(move)>) | Special 90 | Line, 10 tiles | Strong special | 1 | No |
| [Strength Sap](<https://bulbapedia.bulbagarden.net/wiki/Strength_Sap_(move)>) | Status | Tile in front, cuts corners | Status | 7 | 5, from Lv 53 |
| [Sunsteel Strike](<https://bulbapedia.bulbagarden.net/wiki/Sunsteel_Strike_(move)>) | Physical 100 | Tile in front | Contact | 1 | No; 1 boss |
| [Supercell Slam](<https://bulbapedia.bulbagarden.net/wiki/Supercell_Slam_(move)>) | Physical 100 | Tile in front | Contact | 0 + 43 by TM | No |
| [Surging Strikes](<https://bulbapedia.bulbagarden.net/wiki/Surging_Strikes_(move)>) | Physical 25 | Tile in front | Contact | 1 | No |
| [Syrup Bomb](<https://bulbapedia.bulbagarden.net/wiki/Syrup_Bomb_(move)>) | Special 60 | Tile in front, cuts corners | Weak special | 2 | 2, from Lv 28 |
| [Tachyon Cutter](<https://bulbapedia.bulbagarden.net/wiki/Tachyon_Cutter_(move)>) | Special 50 | Tile in front, cuts corners | Weak special | 1 | No |
| [Take Heart](<https://bulbapedia.bulbagarden.net/wiki/Take_Heart_(move)>) | Status | User | Status | 2 | No |
| [Tar Shot](<https://bulbapedia.bulbagarden.net/wiki/Tar_Shot_(move)>) | Status | Tile in front, cuts corners | Status | 1 | No |
| [Temper Flare](<https://bulbapedia.bulbagarden.net/wiki/Temper_Flare_(move)>) | Physical 75 | Tile in front | Contact | 0 + 71 by TM | No |
| [Tera Blast](<https://bulbapedia.bulbagarden.net/wiki/Tera_Blast_(move)>) | Special 80 | Line, 10 tiles | Strong special | 0 + 727 by TM | No |
| [Tera Starstorm](<https://bulbapedia.bulbagarden.net/wiki/Tera_Starstorm_(move)>) | Special 120 | Line, 10 tiles | Strong special | 1 | No; 1 boss |
| [Terrain Pulse](<https://bulbapedia.bulbagarden.net/wiki/Terrain_Pulse_(move)>) | Special 50 | Tile in front, cuts corners | Weak special | 3 | 3, from Lv 42 |
| [Thousand Arrows](<https://bulbapedia.bulbagarden.net/wiki/Thousand_Arrows_(move)>) | Physical 90 | All 8 tiles around | Spread | 1 | No |
| [Thousand Waves](<https://bulbapedia.bulbagarden.net/wiki/Thousand_Waves_(move)>) | Physical 90 | All 8 tiles around | Spread | 1 | No |
| [Thunder Cage](<https://bulbapedia.bulbagarden.net/wiki/Thunder_Cage_(move)>) | Special 80 | Line, 10 tiles | Strong special | 1 | No |
| [Thunderclap](<https://bulbapedia.bulbagarden.net/wiki/Thunderclap_(move)>) | Special 70 | 2 tiles | Priority | 1 | No |
| [Thunderous Kick](<https://bulbapedia.bulbagarden.net/wiki/Thunderous_Kick_(move)>) | Physical 90 | Tile in front | Contact | 1 | No |
| [Torch Song](<https://bulbapedia.bulbagarden.net/wiki/Torch_Song_(move)>) | Special 80 | All 8 tiles around | Sound | 1 | 1, from Lv 62 |
| [Trailblaze](<https://bulbapedia.bulbagarden.net/wiki/Trailblaze_(move)>) | Physical 50 | Tile in front | Contact | 0 + 290 by TM | No |
| [Triple Arrows](<https://bulbapedia.bulbagarden.net/wiki/Triple_Arrows_(move)>) | Physical 90 | Tile in front, cuts corners | No contact | 1 | No |
| [Triple Axel](<https://bulbapedia.bulbagarden.net/wiki/Triple_Axel_(move)>) | Physical 20 | Tile in front | Contact | 0 + 44 by TM | No |
| [Triple Dive](<https://bulbapedia.bulbagarden.net/wiki/Triple_Dive_(move)>) | Physical 30 | Tile in front | Contact | 1 | 1, from Lv 47 |
| [Trop Kick](<https://bulbapedia.bulbagarden.net/wiki/Trop_Kick_(move)>) | Physical 70 | Tile in front | Contact | 1 | 1, from Lv 67 |
| [Twin Beam](<https://bulbapedia.bulbagarden.net/wiki/Twin_Beam_(move)>) | Special 40 | Tile in front, cuts corners | Weak special | 2 | 2, from Lv 41 |
| [Upper Hand](<https://bulbapedia.bulbagarden.net/wiki/Upper_Hand_(move)>) | Physical 65 | 2 tiles | Priority | 0 + 59 by TM | No |
| [Victory Dance](<https://bulbapedia.bulbagarden.net/wiki/Victory_Dance_(move)>) | Status | User | Status | 1 | No |
| [Wave Crash](<https://bulbapedia.bulbagarden.net/wiki/Wave_Crash_(move)>) | Physical 120 | Tile in front | Contact | 14 | 13, from Lv 36 |
| [Wicked Blow](<https://bulbapedia.bulbagarden.net/wiki/Wicked_Blow_(move)>) | Physical 75 | Tile in front | Contact | 1 | No |
| [Wildbolt Storm](<https://bulbapedia.bulbagarden.net/wiki/Wildbolt_Storm_(move)>) | Special 100 | All 8 tiles around | Spread | 1 | No; 1 boss |
| [Zing Zap](<https://bulbapedia.bulbagarden.net/wiki/Zing_Zap_(move)>) | Physical 80 | Tile in front | Contact | 2 | 2, from Lv 40 |

13 more have no Mystery Dungeon version and are withheld, so no Pokémon has them:
Celebrate, Chilly Reception, Court Change, Doodle, Dragon Cheer, Happy Hour, Instruct, Octolock, Revival Blessing, Speed Swap, Stuff Cheeks, Teatime and Tidy Up.
