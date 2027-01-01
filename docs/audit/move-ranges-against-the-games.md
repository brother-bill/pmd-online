# Every move's range, checked against the original games

**Measured on 2026-12-30** against `main` at `ad435adac`, for the owner's
question of that day (w524): Hyper Voice should hit all around the user, so
were other moves like it missed, and where did the range table come from?

**Built on 2026-12-31.** The owner said yes to everything under "What I would
change", and those rows are in the game. They are marked **built** in both
tables. "Today" means before that change. Nothing else moved.

## The answer

1.  **The assumption we suspected is right.** Our table names 372 moves, and
    gives the 178 Explorers moves it does not name "the tile in front". Explorers
    of Sky's own data agrees on **all 178**.
2.  **The table came from Bulbapedia**, from its list of moves by range. Its
    Explorers ranges match the game's data except on three moves: Dream Eater,
    Mud-Slap and Copycat. Only Dream Eater was copied wrong into our game.
3.  **Hyper Voice was not a copying mistake.** Explorers and Rescue Team hit the
    tile in front. Gates to Infinity and Super Mystery Dungeon hit all 8 tiles
    around the user, and that is what the owner chose.
4.  **Two more moves are the same case:** Snore and Eruption. Both hit the tile
    in front here and in Explorers, and all around in Super.

828 moves were checked. 623 are in at least one Mystery Dungeon game, and 205 are
in none. Of the 623, **109 differ from at least one game**:

| Group | Moves | What it means |
| --- | --- | --- |
| 1 | 24 | Not what Explorers does. For 17 of them we follow a later game |
| 2 | 59 | The same as Explorers, but a later game changed it. Hyper Voice was one of these |
| 3 | 26 | Explorers never had the move, and a later game does it differently |

### What I would change

| Move | Today | Change to | Why | State |
| --- | --- | --- | --- | --- |
| Snore | Tile in front | All 8 tiles around | Super. A sound attack, like Hyper Voice | Built 2026-12-31 |
| Eruption | Tile in front, cuts corners | All 8 tiles around | Super. Its twin, Water Spout, already does that here | Built 2026-12-31 |
| Geomancy | Teammates in the room, not the user | The user too | Super | Built 2026-12-31 |
| Forest's Curse | Anyone in front | Foe in front | Super | Built 2026-12-31 |
| Topsy-Turvy | Foe in front, cuts corners | Anyone in front | Super | Built 2026-12-31 |
| Mimic | Anyone in front | The same, cutting corners | Super | Built 2026-12-31 |
| Ice Shard | 2 tiles | The same, cutting corners | Every game. It only changes where the computer aims it | Built 2026-12-31 |
| Dream Eater, Thrash and 14 moves of group 3 | Tile in front, cuts corners | No corner cutting | No game cuts corners with them | Built 2026-12-31 |

Three more are close calls I would leave alone, because Explorers comes first in
our table: **Frenzy Plant** (the whole room in both later games), **Solar Beam** (a
line in both) and **Shock Wave** (all around in both).

**How I chose.** Keep today's range when any game backs it. Change it when no game
does, or when it is Hyper Voice's case: the tile in front today, an area in every
later game that has the move, and a near twin here that already plays that area.

## The moves that differ

Sorted by group, and inside each group the bigger differences first.

-   **Front** is the tile in front. **Around 1** is the 8 tiles around the user.
    **Front area** is a block of tiles ahead.
-   **Corners** means the move also passes the corner of a wall.
-   The target is a foe unless the cell says otherwise. **Anyone** includes
    teammates.
-   **—** means the game does not have the move, or the source has no row for it.
-   **†** marks a move no Pokémon can use here yet, so its range changes nothing
    today.
-   The code beside an Explorers range is the byte in the game's data: the range
    in the first digit, the target in the second.

| Group | Move | Today | Rescue Team | Explorers of Sky | Gates | Super | Rescue Team DX | Recommended |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bonemerang | piercing line | line, anyone | line, anyone `0x52` | — | piercing line | — | keep: Super |
| 1 | Feint | 2 tiles | — | front `0x00` | 2 tiles | 2 tiles | — | keep: both later games |
| 1 | Luster Purge | around 1 | front | front `0x00` | — | around 1 | — | keep: Super |
| 1 | Muddy Water | room, anyone | front | front `0x00` | room, anyone | room, anyone | — | keep: both later games |
| 1 | Psycho Boost | line | front | front `0x00` | — | line | — | keep: Super |
| 1 | Sacred Fire | room, foes | front | front `0x00` | room, foes | room, foes | — | keep: both later games |
| 1 | Surf | room, anyone | front | front `0x00` | room, anyone | room, anyone | — | keep: both later games |
| 1 | Vine Whip | 2 tiles, corners | front | front `0x00` | front | 2 tiles, corners | — | keep, but it is the weakest of these: three games of four say front |
| 1 | Water Spout | around 1 | front | front `0x00` | — | around 1 | — | keep: Super |
| 1 | Dream Eater | front, corners | front | front `0x00` | front | front | — | **front** (no corners): no game cuts them. **Built** |
| 1 | Ice Shard | 2 tiles | — | 2 tiles, corners `0x90` | 2 tiles, corners | 2 tiles, corners | — | **2 tiles, corners**: every game. It only changes where the AI aims. **Built** |
| 1 | Lunar Dance † | room, own team | — | room, teammates only `0x36` | — | room, teammates only | — | **room, teammates only** before it is offered |
| 1 | Mimic | front, anyone | front | front `0x00` | — | front, anyone, corners | — | **front, anyone, corners** (Super), or Explorers’ front. **Built** |
| 1 | Pain Split | front, anyone | front | front `0x00` | front, anyone | front, anyone | — | keep: both later games |
| 1 | Pay Day | front, corners | front | front `0x00` | — | front, corners | — | keep: Super |
| 1 | Role Play † | front, anyone | front | front `0x00` | front, anyone | front, anyone | — | keep: both later games |
| 1 | Seismic Toss | front, anyone | front | front `0x00` | — | front, anyone | — | keep: Super |
| 1 | Sketch † | front, anyone | front | front `0x00` | — | front, anyone | — | keep: Super |
| 1 | Skill Swap † | front, anyone, corners | front | front, corners `0x80` | — | front, anyone | — | match one game before it is offered: Super’s is front, anyone |
| 1 | Spit Up | front, corners | front | front `0x00` | front, corners | front, corners | — | keep: both later games |
| 1 | Switcheroo † | front, anyone, corners | — | front, corners `0x80` | — | front, anyone | — | match one game before it is offered: Super’s is front, anyone |
| 1 | Thrash | front, corners | front, anyone | front, anyone `0x02` | front | front | — | **front** (no corners): no game cuts them. In Explorers its strikes go in random directions and hit anyone. **Built** |
| 1 | Trick † | front, anyone | front | front `0x00` | — | front, anyone | — | keep: Super |
| 1 | Twister | front, corners | front | front `0x00` | — | front, corners | — | keep: Super |
| 2 | Aeroblast | line | line, anyone | line, anyone `0x52` | “Others” | piercing line | — | keep: Explorers |
| 2 | Barrage | front, corners | front, corners | front, corners `0x80` | — | front area | — | keep: Explorers |
| 2 | Baton Pass † | room, anyone | room, anyone | room, anyone `0x32` | front, teammates only | floor, teammates only | — | keep: Explorers |
| 2 | Beat Up | floor, own team | floor, own team | floor, own team `0x73` | — | front, own team | — | keep: Explorers |
| 2 | Blast Burn | around 1 | around 1 | around 1 `0x20` | around 1 | room, foes | — | keep: Explorers |
| 2 | Conversion 2 † | user | user | user `0x73` | — | front, anyone | — | keep: Explorers |
| 2 | Doom Desire | user | user | user `0x73` | — | room, foes | — | keep: Explorers |
| 2 | Dragon Rage | front, corners | front, corners | front, corners `0x80` | front, corners | grows with level | — | keep: Explorers |
| 2 | Ember | front, corners | front, corners | front, corners `0x80` | front, corners | 2 tiles, corners | — | keep: Explorers |
| 2 | Eruption | front, corners | front, corners | front, corners `0x80` | — | around 1 | — | **around 1**: its twin, Water Spout, already plays that here. **Built** |
| 2 | Fling | front | — | front `0x00` | “Others” | front area | — | keep: Explorers |
| 2 | Frenzy Plant | front, corners | front, corners | front, corners `0x80` | room, foes | room, foes | — | keep. Close call: both later games hit the room |
| 2 | Future Sight | user | user | user `0x73` | front | front | — | keep: Explorers |
| 2 | Hydro Cannon | line | line, anyone | line, anyone `0x52` | line | piercing line | — | keep: Explorers |
| 2 | Hydro Pump | line | line, anyone | line, anyone `0x52` | line | piercing line | — | keep: Explorers |
| 2 | Light Screen | user | user | user `0x73` | room, own team | room, own team | — | keep: Explorers |
| 2 | Lovely Kiss | around 1 | around 1 | around 1 `0x20` | — | front | — | keep: Explorers |
| 2 | Magic Coat † | user | user | user `0x73` | — | room, own team | — | keep: Explorers |
| 2 | Meteor Mash | line | line, anyone | line, anyone `0x52` | — | front | — | keep: Explorers |
| 2 | Milk Drink | floor, own team | floor, own team | floor, own team `0x61` | — | room, own team | — | keep: Explorers |
| 2 | Mirror Move † | user | user | user `0x73` | front | front | — | keep: Explorers |
| 2 | Mist | user | user | user `0x73` | room, own team | room, own team | — | keep: Explorers |
| 2 | Mist Ball | front, corners | front, corners | front, corners `0x80` | — | line | — | keep: Explorers |
| 2 | Moonlight | floor, own team | floor, own team | floor, own team `0x61` | floor, own team | room, own team | — | keep: Explorers |
| 2 | Morning Sun | floor, own team | floor, own team | floor, own team `0x61` | floor, own team | room, own team | — | keep: Explorers |
| 2 | Powder Snow | room, foes | room, foes | room, foes `0x30` | front, corners | front, corners | — | keep: Explorers |
| 2 | Psywave | line | line, anyone | line, anyone `0x52` | front, corners | front, corners | — | keep: Explorers |
| 2 | Pursuit | user | user | user `0x73` | front | front | — | keep: Explorers |
| 2 | Rage | user | user | user `0x73` | front | front | — | keep: Explorers |
| 2 | Razor Wind | front, corners | charges, then front, corners | charges, then front, corners `0x74` | — | room, foes | — | keep: Explorers |
| 2 | Reflect | user | user | user `0x73` | room, own team | room, own team | — | keep: Explorers |
| 2 | Seed Flare | around 1 | — | around 1 `0x20` | — | room, foes | — | keep: Explorers |
| 2 | Shadow Force | front | — | charges, then front `0x74` | — | piercing line | — | keep: Explorers |
| 2 | Shock Wave | line | line, anyone | line, anyone `0x52` | around 1 | around 1 | — | keep. Close call: around 1 in both later games |
| 2 | Sky Attack | front, corners | charges, then front, corners | charges, then front, corners `0x74` | — | piercing line | — | keep: Explorers |
| 2 | Snore | front | front | front `0x00` | — | around 1 | — | **around 1**: a sound attack, as Hyper Voice. **Built** |
| 2 | Solar Beam | front, corners | charges, then front, corners | charges, then front, corners `0x74` | line | line | — | keep. Close call: a line in both later games |
| 2 | Sonic Boom | line | line, anyone | line, anyone `0x52` | — | front, corners | front, corners | keep: Explorers |
| 2 | Substitute | front, anyone | front, anyone | front, anyone `0x02` | user | user | — | keep: Explorers |
| 2 | Transform † | user | user | user `0x73` | — | 2 tiles, anyone | 2 tiles, anyone | keep: Explorers |
| 2 | U-turn | 2 tiles | — | 2 tiles `0x40` | front | front | — | keep: Explorers |
| 2 | Vital Throw | user | user | user `0x73` | — | front | — | keep: Explorers |
| 2 | Water Gun | front, corners | front, corners | front, corners `0x80` | front, corners | 2 tiles, corners | — | keep: Explorers |
| 2 | Air Cutter | front, corners | front, corners | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Aqua Tail | front, corners | — | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Attract | front, corners | front, corners | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Copycat | front, corners | — | front, corners `0x80` | — | front | — | keep: Explorers |
| 2 | Destiny Bond | front, corners | front, corners | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Drain Punch | front, corners | — | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Flame Wheel | front, corners | front, corners | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Flash Cannon | front, corners | — | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Gastro Acid | front, anyone, corners | — | front, anyone, corners `0x85` | front, corners | front, corners | — | keep: Explorers |
| 2 | Hidden Power | front, corners | front | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Hypnosis | front, corners | front, corners | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Ice Ball | front, corners | front, corners | front, corners `0x80` | — | front | — | keep: Explorers |
| 2 | Megahorn | front, corners | front, corners | front, corners `0x80` | front | front | — | keep: Explorers |
| 2 | Present | front, corners | front, corners | front, corners `0x80` | — | front, anyone, corners | — | keep: Explorers |
| 2 | Uproar | room, own team | room, own team | room, own team `0x31` | room, foes | room, foes | — | keep: Explorers’ keeps the team awake, the later ones hit foes |
| 2 | Wood Hammer | front, corners | — | front, corners `0x80` | — | front | — | keep: Explorers |
| 3 | After You † | front, teammates only | — | — | front, teammates only | floor, own team | — | keep: Gates |
| 3 | Ally Switch † | front, teammates only | — | — | — | floor, own team | — | match Super before it is offered |
| 3 | Parting Shot † | room, foes | — | — | — | front | — | **front** before it is offered |
| 3 | Sticky Web † | room, foes | — | — | — | front | — | **front** before it is offered |
| 3 | Baby-Doll Eyes | front, corners | — | — | — | front | — | **front** (no corners): every game. **Built** |
| 3 | Clear Smog | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Draining Kiss | front, corners | — | — | — | front | — | **front** (no corners): every game. **Built** |
| 3 | Final Gambit | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Forest's Curse | front, anyone | — | — | — | front | — | **front** (foes only). **Built** |
| 3 | Geomancy | room, teammates only | — | — | — | room, own team | — | **room, own team**: the user should get it too. **Built** |
| 3 | Guard Split † | front, anyone | — | — | front, anyone, corners | front, anyone, corners | — | **front, anyone, corners** before it is offered |
| 3 | Heal Pulse | line, teammates only | — | — | line, anyone | line, anyone | — | keep: the games’ also heals a foe it hits |
| 3 | Hex | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Icicle Crash | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Infestation | front, corners | — | — | — | front | — | **front** (no corners): every game. **Built** |
| 3 | Leaf Tornado | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Play Nice | front, corners | — | — | — | front | — | **front** (no corners): every game. **Built** |
| 3 | Power Split † | front, anyone | — | — | front, anyone, corners | front, anyone, corners | — | **front, anyone, corners** before it is offered |
| 3 | Quash | front, corners | — | — | — | front | — | **front** (no corners): every game. **Built** |
| 3 | Reflect Type † | front, corners | — | — | — | front | — | **front** before it is offered |
| 3 | Smack Down | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Spotlight † | front, corners | — | — | — | — | front, anyone | **front, anyone** before it is offered |
| 3 | Stored Power | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |
| 3 | Tearful Look | front, corners | — | — | — | — | front | **front** (no corners): every game. **Built** |
| 3 | Topsy-Turvy | front, corners | — | — | — | front, anyone | — | **front, anyone** (no corners). **Built** |
| 3 | Venoshock | front, corners | — | — | front | front | — | **front** (no corners): every game. **Built** |

## One difference that covers every line move

In Rescue Team and Explorers all 37 line moves (Flamethrower, Ice Beam, Hyper Beam
and the rest) carry the target "anyone" (`0x52`), and a line stops at the first
Pokémon it meets. So a teammate in the way is **hit**. Here the line stops at the
teammate and does nothing to them (doc 07 §3.5).

These are not rows above, because it is one rule and not 37 ranges. I would keep
ours: nobody wants a partner's Flamethrower in the back.

Line length is also one rule. Super's lines are 4 tiles, and ours are 10, as in
Explorers.

## Different on purpose

**The owner's choices** (`pmd-chosen-ranges.ts`), 41 moves when this was measured:

-   **Hyper Voice** (2026-12-30): around 1. Rescue Team and Explorers: front,
    corners (`0x80`). Gates and Super: around 1.
-   **40 moves** (2026-12-24), listed with their reasons in
    [the earlier report](move-ranges-without-md.md). Explorers has none of them.
    17 are in a later game, and each still matches it. That includes Moonblast,
    which Super gives the tile in front.
-   **18 more since 2026-12-31**, from "What I would change": Snore, Eruption,
    Forest's Curse, Topsy-Turvy and the 14 moves of group 3. The other five
    (Dream Eater, Thrash, Ice Shard, Mimic and Geomancy) are rows of our copy of
    the games' table, `pmd-canon-ranges.ts`, and were corrected there.

**Set by hand** (`PMD_MOVE_OVERRIDES`), 4 moves:

-   **Imprison:** front, as in Rescue Team and Explorers (`0x00`). Gates and Super
    reach every foe on the floor.
-   **Jungle Healing, Lunar Blessing and Floral Healing:** no Mystery Dungeon game
    has them.

## Written differently, played the same

24 Explorers moves have a byte that does not look like our range. They are not
counted as different, because the byte is only how that game stores them:

| Moves | In Explorers' data | Here |
| --- | --- | --- |
| Rain Dance, Sunny Day, Sandstorm, Hail, Mud Sport, Water Sport, Gravity, Spikes, Toxic Spikes, Stealth Rock | User (`0x73`), shown to the player as "Floor" | Floor |
| Self-Destruct, Explosion, Beat Up | User (`0x73`), shown as 1 tile, 2 tiles, and the team on the floor | The range it shows |
| Bide, Revenge, Avalanche | User (`0x73`): the user stores up, and a second move strikes the front | Front |
| Charge | Charging move (`0x74`) | User |
| Curse | Front (`0x00`) for a Ghost; the game's code makes it the user for anyone else | The same |
| Metronome, Assist, Nature Power, Me First | "Special": the move they call decides | The same |
| Healing Wish | Teammates only (`0x36`) | Filed with the user, but it never heals the user |
| Rock Smash | User (`0x73`), shown as "Wall": it only breaks walls | Front, and it also hits a foe there |

For 14 more moves a later game's page gives only "Others", "Varies" or a question
mark for part of the range. The rest matches ours, so they are not counted
either. (Gates also lets Freeze Shock hit anyone.)

## Where the numbers come from

| Game | Source | Moves here that it has |
| --- | --- | --- |
| Explorers of Sky | The game's own move table, [`files/BALANCE/waza_p.bin`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/files/BALANCE/waza_p.bin) in pret/pmd-sky at `0952645cc` | 467 |
| Rescue Team | The game's own move table, [`data/move/move_data.json`](https://github.com/pret/pmd-red/blob/b75098a56b72cf6f9cfb5f544269ab2557170501/data/move/move_data.json) in pret/pmd-red at `b75098a56` | 354 |
| Gates to Infinity | Each move's Bulbapedia page, read 2026-12-30 | 422 |
| Super Mystery Dungeon | The same | 611 |
| Rescue Team DX | The same | 21 |

-   **What the bytes mean.** The low half is the target and the high half the range:
    [`include/move_data.h`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/include/move_data.h)
    for Sky,
    [`include/constants/move.h`](https://github.com/pret/pmd-red/blob/b75098a56b72cf6f9cfb5f544269ab2557170501/include/constants/move.h)
    for Red. How a target is picked from them was read in Red's `SetTargetsForMove`
    and `SetNewTarget`
    ([`src/dungeon_move_util.c`](https://github.com/pret/pmd-red/blob/b75098a56b72cf6f9cfb5f544269ab2557170501/src/dungeon_move_util.c)).
-   **Two values per move.** Each game stores one for the move and one for how the
    computer aims it. The first is used here.
-   **Time and Darkness** are the same as Sky for every move (`waza_p2.bin`).
-   **Rescue Team and Explorers disagree on 6 moves:** Ancient Power, Skill Swap,
    Blizzard, Teeter Dance, Hidden Power and Volt Tackle. Ours follow Explorers,
    apart from Skill Swap, which is in the table.
-   **To repeat it for Sky:** the pointer at byte 4 of the file leads to a header,
    whose first pointer is the table. Each move is 26 bytes, in the order of
    `enum move_id` (`include/enums.h`), and the range byte is at offset 4.

**Limits**

-   No public copy of the later games' own data was found, so those columns rest on
    Bulbapedia alone. On Explorers it was wrong about 3 moves.
-   Rescue Team DX has rows for 21 moves only, mostly new ones, so a range that
    game changed could be missing.
-   How each change plays in a dungeon (win rates, damage) was not measured. The
    Colosseum was: see below.

## What it does to the Colosseum's shipped bouts

Measured on 2026-12-31. Each of the 105 shipped bouts was played before and
after the change on the same 24 seeds, and compared turn by turn.

-   **12 of the 105 bouts change.** All 12 have a fighter with Snore or Eruption.
    There a Snore is a plain attack its user makes while awake, so it now hits
    everyone around.
-   **The corner changes move no bout:** the pits have no walls inside.
-   **One bout is clearly off its listed odds:** `8-spectacle-ab882bcd`, whose
    blue side has two Typhlosion with Eruption. Red won 43% before and 26%
    after (120 seeds). The other 11 moved by 0 to 7 points, and at 120 seeds a
    move that small is mostly noise.
-   The opponents were not rebuilt, and `simVersion` is still `ff55c1c2`: its
    probe has none of these moves.

## Open items

-   none (kept by the owner, 2026-12-31): the three close calls, Frenzy Plant,
    Solar Beam and Shock Wave, and that a line does not hit a teammate in its way.
-   none (left with the ticket on the Colosseum's charged moves): how a bout from
    before these ranges is told from one after, and the rebuilt opponent list.
-   none (no ticket filed): the wiki says "no difference" from Explorers for Pain
    Split and Seismic Toss, which here also reach a teammate in front.
-   none (only when one is offered): the ranges of the moves marked †.
