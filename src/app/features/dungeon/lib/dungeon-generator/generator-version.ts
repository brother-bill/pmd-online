/**
 * The version of the FLOOR GENERATOR as a whole (doc 16 tier 3).
 *
 * A rescue code (`features/dungeon/lib/rescue-code`) is a promise: "run dungeon D,
 * floor F, seed S and you will stand on the floor I stood on." That promise
 * is only keepable while both clients generate the same floor from the same
 * triple, so every code carries the generator version that minted it and a
 * client refuses — cleanly, by name — a code from a generation it can no
 * longer reproduce. Without it the code would still decode and the rescuer
 * would walk a floor that merely LOOKS like the right one, with the fallen
 * team's marker somewhere that no longer exists.
 *
 * Since 2026-12-06 a rescuer, and the rescued team on its resume, walk the
 * same layout and meet the same wild Pokémon, with the floor's items and
 * shiny coats rolled again on a per-visit salt
 * (`features/dungeon/lib/floor-contents.ts`), so a fainted team's shiny or
 * box is not there again. The salt touches nothing the list below pins:
 * those are the unsalted floor every other run plays, so this version
 * moves exactly as it did before. Since 2026-12-12 the salted reroll keeps
 * the POOL each item tile drew from on the unsalted floor (a Poké pile, a
 * treasure row or the floor's pool) and rolls only the item inside it.
 * That pool is read off the unsalted gameplay stream, so it is part of the
 * floor a code promises, and it did not need a bump: no unsalted floor
 * moved, so every v16 code still lays the same pools on the same tiles.
 *
 * A run's `FloorBoosts` (doc 88 §8, EX-6d) are not part of the promise
 * either: they raise the shop's and the hidden staircase's chance for a team
 * that carries the item, a code does not name them, and a rescuer takes
 * none. The list below pins the floor with no boost, which did not move.
 *
 * ## When to bump
 *
 * Bump this whenever a floor built from a fixed `(dungeon, floor, seed)`
 * stops coming out byte-identical. That is a wider surface than "the
 * generator": everything the floor fingerprint in
 * `src/testing/floor-fingerprint.ts` covers is part of the promise —
 *
 * - `dungeon-mystery` (PIGO) itself, including its LCG,
 * - `floorGenerationProfile` (`floor-generation-profile.ts`: the defaults,
 *   `floorGenerationProps`, the BALANCE densities it reads
 *   (item/secondary-terrain/river), the shop chance
 *   `kecleonShopFloorChance` and `EOS_MONSTER_HOUSE_CHANCES`),
 * - the reachability retry sequence in `generateReachableFloor`, and its
 *   way-out pass (`clearWayOut`, and which traps `trapBlocksWayOut` names),
 * - `floorSeedFrom` / the gameplay RNG stream and its draw ORDER,
 * - what those draws are spent on: `moneyPileChance`, the treasure draw
 *   (`BALANCE.floorLoot.treasureShare`, `TREASURE_SUBPOOL`), the theme ×
 *   band pools (`floorLootPool`, `BALANCE.floorLoot`, `SIGNATURE_LOOT`),
 *   the lookalike step (`LOOKALIKE_LOOT`, `BALANCE.floorLoot.lookalikes`),
 *   the trap pool and `trapIdentityAt`,
 * - the Kecleon stall's wares (`dungeonShopStock`: its candidates, weights
 *   and `BALANCE.stallMinDungeonLevel`), which the floor fingerprint does
 *   not build but a seeded floor shows,
 * - the buried items: `buryItems`, its stream salt, `BURIED_LOOT_TABLE`
 *   and the buried-item density (`BALANCE.buriedItemDensity`, a dungeon's
 *   own `buriedItemDensity`),
 * - the bonus Wonder Tile (`layBonusWonderTile`, `wonderTileFloorChance`),
 * - `EnemySpawner.selectSpawnTiles` and `maxEnemiesPerFloor`,
 * - the wild movesets: `rollEosMoveset` and its streams (`wild-moveset.ts`),
 * - the guises of the Weekly Trial's Hallucination omen (doc 95 §3):
 *   `wildIllusionGuise`'s `anySpecies` draw and its salt (`illusion.ts`),
 *   which the floor fingerprint does not build but a seeded floor shows.
 *   `hallucination.spec.ts` pins them. The stream was added (2026-12-22)
 *   without a bump: no week before the omen's first had it,
 * - who is asleep on arrival (`wild-sleep.ts`: its stream,
 *   `BALANCE.wildSleepByDL`, and the bodies `layWildSleep` turns down).
 *   On since `WILD_SLEEP_GENERATOR`, 22. It moves no tile,
 *   item, trap, species, level, moveset or gameplay draw, so the floor
 *   fingerprint does not see it; `wild-sleep.spec.ts` pins its draws.
 *
 * You do not have to remember that list. `floor-purity.spec.ts` pins the
 * fingerprint of three fixed floors to literals; change any of the above
 * and it goes red pointing here. Re-pin the literals and bump this in the
 * same commit — the spec asserts nothing about WHY the floor moved, only
 * that a moved floor and a moved version travel together.
 *
 * One thing sits BEFORE the floor and that spec cannot see: how an
 * expedition's public seed becomes its layout seed (v17, the server's
 * layout salt, pmd-contracts' `layout-seed.ts` and `LayoutSeedService`).
 * `generator-version.layout-salt.spec.ts` pins that derivation's identity
 * (its `v1` message formats, the `expedition` tag, the digest's first four
 * bytes) and goes red pointing here when it moves, which is a bump too.
 *
 * A bump also writes its number in `public/generator.json`, because the
 * Daily Descent and the Weekly Trial name the generator they are played on.
 * api-time reads that file from the live site once the deploy is proved, and
 * starts the running day and week again on the new floors (doc 87 §12).
 * There is no date to choose and no pmd-contracts change, and any day will
 * do. `generator-pin.spec.ts` fails while the file is not this version.
 *
 * Bumping invalidates every outstanding code, which is the point: a player
 * who types a stale one is told it is from an older version of the game
 * rather than being dropped onto the wrong floor.
 *
 * Dependency-free on purpose — the codec imports it, and the codec is meant
 * to stay testable without pulling in the generator.
 *
 * ## History
 *
 * 1 — first versioned generation (2026-09-21), the one shipping with the
 *     rescue-code format.
 * 2 — the Secret Bazaar / sealed-chamber lane (#220, 2026-09-21) added the
 *     Key and eight deposit boxes to the registry with `floorLoot: true`.
 *     `FLOOR_LOOT_POOL` is `Object.values(ITEM_REGISTRY)` expanded by
 *     `lootWeight`, so the pool grew and every floor item draw —
 *     `FLOOR_LOOT_POOL[floor(rng * length)]` — remapped. Draws sitting near
 *     a run boundary now land on a neighbouring item; two of the three
 *     floors pinned in `floor-purity.spec.ts` moved, Tiny Woods' draws
 *     happened to stay inside their runs. Nothing about the LAYOUT changed:
 *     terrain, stairs, spawn tiles and the rng stream are untouched, and so
 *     is every other generation input (`item-registry.ts` was the only one
 *     that moved between the merge base and main).
 *
 *     That is still a version bump, and deliberately so. A code is a
 *     promise about a FLOOR, and the fallen team's floor had different
 *     items on it — a rescuer reading a v1 code would walk past loot the
 *     screenshot showed and find loot it did not. The item-registry comment
 *     above `FLOOR_LOOT_POOL` names this exact hazard ("adding a row shifts
 *     every subsequent draw on every existing seed"); this constant is what
 *     makes it survivable rather than silent.
 *
 * 3 — the Grudge Trap (#210, 2026-09-21) joined the trap table. Trap
 *     placement draws a TYPE per trap tile from that table, so every trap on
 *     every seed remapped; all three pinned floors moved, and
 *     `fingerprintDigest` showed only the trap names changing — tiles,
 *     items, stairs, spawn tiles and the rng stream were identical. A v2
 *     code's floor promised different traps on the same squares, which is
 *     the promise this constant exists to keep honest.
 *
 * 4 — the exotic statuses (doc 30 §1.1, G4d) brought three new items with
 *     `floorLoot: true`: the Blinker Seed and its answer the Eyedrop Seed,
 *     and the Invisify Orb. Same mechanism as v2 — `FLOOR_LOOT_POOL` grew,
 *     so every `FLOOR_LOOT_POOL[floor(rng * length)]` draw remapped — and
 *     this time all three pinned floors moved rather than two.
 *     `fingerprintDigest` again showed only the item names changing: tiles,
 *     stairs, spawn tiles, traps and the rng stream were untouched. A v3
 *     code's floor promised a different bag of loot on the same squares.
 *
 * 5 — the Link Box (owner, 2026-09-22) joined the registry with
 *     `floorLoot: true` and a weight of 2, so `FLOOR_LOOT_POOL` grew by two
 *     entries and every `FLOOR_LOOT_POOL[floor(rng * length)]` draw remapped.
 *     The v2/v4 mechanism exactly, one row further along; the LAYOUT is
 *     untouched (terrain, stairs, traps, spawn tiles and the rng stream are
 *     all identical), and what moved is which item is lying on which square.
 *     Only Sky Tower's hash moved of the three floors pinned in
 *     `floor-purity.spec.ts` — the other two dungeons' draws happened to stay
 *     inside their runs, which is what a loot-pool shift looks like (a layout
 *     change moves all three). A v4 code still promised the old bag of loot on
 *     those squares, so it is refused by name.
 *
 * 6 — the Reviver Seed half as common on the floor (owner, 2026-11-04):
 *     its loot weight went 3 → 1.5, spelled as 3 entries in a pool where
 *     every other row now takes two entries per unit of weight
 *     (`BALANCE.reviverSeedSupply`, `floorLootEntries`). The pool went from
 *     240 entries to 477 and every `FLOOR_LOOT_POOL[floor(rng * length)]`
 *     draw remapped; each other item's share is unchanged. The v2/v4/v5
 *     mechanism again: comparing the fixed floors' fingerprints field by
 *     field, only `items` moved (Tiny Woods and Sky Tower); terrain, stairs,
 *     traps, spawn tiles, the shop, the monster house and the rng stream are
 *     identical, and Surrounded Sea's draws stayed inside their runs.
 *
 * 7 — a trap that carries the walker away may no longer stand on the only
 *     way to the stairs (player report 2026-12-03: a Warp Trap on the one
 *     tile into a dead-end nook held the stairs, so every step toward them
 *     warped the player off). `generateReachableFloor` now moves a Warp,
 *     Gust or Random Trap on such a tile to another room tile, picked from
 *     the layout seed. The pass is rare: on a sweep of DL 1/8/20 x seeds
 *     1-300 one floor in 900 had such a trap. None of the three pinned
 *     floors does, so their hashes did not move. The floors that did move
 *     carry the same trap on a different square, which is still a
 *     different floor from the one a v6 code promised.
 *
 * 8 — traps and Monster Houses scale with dungeon level (owner,
 *     2026-12-04, after player feedback that the first dungeons should lay
 *     no traps). `floorGenerationProps` now carries `trap_density` and
 *     `monster_house_chance` from `BALANCE.floorHazardsByDL`: none of
 *     either through DL 5, then 0/5%, 1/10%, 3/15%, and from DL 15 the old
 *     flat 5 and 20%. Fewer traps lays fewer trap tiles, and a chance of 0
 *     skips the Monster House roll's draw, so every floor below DL 15
 *     moved (Tiny Woods and Surrounded Sea of the pinned three). Sky Tower
 *     (DL 21) is unchanged. The profile also gained the per-dungeon
 *     override layer (`BALANCE.floorPropertyOverrides`), whose one row (the
 *     Pit's) is empty, so it moved nothing.
 *
 * 9 — a seeded share of floors lays one extra Wonder Tile (owner,
 *     2026-12-04: more Wonder Tiles, never one on every floor).
 *     `layBonusWonderTile` (floor-dressing.ts) rolls
 *     `BALANCE.wonderTileFloorChance` off the floor seed's own hash and
 *     puts the tile on a plain room tile picked the same way, after
 *     `processGenerationResult`, and the fingerprint lays it in the same
 *     place. It draws nothing from the gameplay stream, so items, traps
 *     and the enemy roster are untouched. None of the three pinned floors
 *     rolls one, so their hashes did not move; the one floor in seven or so
 *     that does carries a Wonder Tile a v8 code's floor did not have.
 *
 * 10 — buried items exist (2026-12-04), on top of v9. Until now the
 *     generator flagged 8-12 wall tiles with `f_item` on every floor and the
 *     state pass skipped walls, so nothing was ever buried. Now `buryItems`
 *     rolls each flagged wall from `BURIED_LOOT_TABLE` on its own stream
 *     (`mulberry32(mixSeed(floorSeed, BURIED_ITEM_STREAM_SALT))`), and the
 *     density is `BALANCE.buriedItemDensity` (3, so one to four), or a
 *     dungeon's own (the two Buried Relics). PIGO spends the same draws
 *     whatever the density, so comparing the three pinned floors field by
 *     field against v9, only the new `buried` field moved: terrain, stairs,
 *     spawn tiles, floor items, traps and the gameplay stream are identical.
 *     A rescue code promises the floor's loot, buried loot included.
 *
 * 11 — Poké rewards scale with dungeon level (owner, 2026-12-04, player
 *     feedback against farming Tiny Woods). A pile is now
 *     `moneyPilePerDL · DL · (1 + moneyPileDepthBonus · (floor − 1))`
 *     (`moneyPileCenter`), not 15 + 6·DL, so every pile's AMOUNT moved
 *     (lower in the early dungeons, a little higher deep in the long ones).
 *     It draws exactly as before: comparing the pinned floors field by
 *     field, only the `poke_money` counts in `items` moved (Tiny Woods and
 *     Sky Tower); tiles, item identities, traps, spawn tiles and the rng
 *     stream are identical. Buried piles roll on the same curve on their
 *     own stream. A v10 code's floor promised other sums of money on the
 *     same squares.
 *
 * 12 — the Tunnel Wand (2026-12-05) is dug out of walls: it joined
 *     `BURIED_LOOT_TABLE` as a rare row (weight 2, the total 200 → 202) and
 *     comes from nowhere else (no shop weight, no `floorLoot`, so
 *     FLOOR_LOOT_POOL and the shop rolls are untouched). Every buried roll's
 *     row boundaries moved, so comparing the pinned floors field by field,
 *     only `buried` moved (one Gummi at Tiny Woods; a Sitrus Berry turned TM
 *     Dig and a Gummi at Sky Tower). Tiles, floor items, traps, spawn tiles
 *     and both rng streams are identical. A v11 code's floor promised other
 *     buried items in the same walls.
 *
 * 13 — evolution items and vitamins are easier to find (Discord pass
 *     2026-12-06, #5821: "far rarer than Golden Seeds"). The four vitamins
 *     joined FLOOR_LOOT_POOL at `BALANCE.vitaminSupply.floorLootWeight`
 *     (1 each, a Golden Seed's weight) and the Pretty Box, which holds a
 *     common evolution item, lies on floors (`onFloors`), so the pool grew
 *     477 → 487 entries and the floor item draws remapped. Comparing the
 *     pinned floors field by field, only `items` moved (a Stun Seed turned
 *     Warp Seed at Surrounded Sea; a Cheri Berry turned Chesto Berry and a
 *     Reviver Seed turned Blast Seed at Sky Tower). Tiny Woods' draws stayed
 *     inside their runs. A v12 code's floor promised other items on the same
 *     tiles.
 * 14 — bigger stomachs (owner, 2026-12-06): the Huge Apple and the Stamina
 *     Band joined the registry with `floorLoot: true` at weight 1, so
 *     `FLOOR_LOOT_POOL` grew by four entries (487 → 491, on v13's pool) and every
 *     `FLOOR_LOOT_POOL[floor(rng * length)]` draw remapped; the Golden Apple
 *     joined `BURIED_LOOT_TABLE` as its rarest row (weight 1, total 202 →
 *     203), so buried rolls remapped too. None of the three pinned floors
 *     moved: their floor and buried draws stayed inside their runs. The
 *     version moved for the floors that did, which carry other items on
 *     the same squares than a v13 code promised.
 * 15 — wild Pokémon roll Explorers of Sky's random moveset (owner
 *     2026-12-09, docs/audit/wild-move-variance.md): `rollEosMoveset` keeps
 *     each body's latest level-up move and lets every newer move overwrite a
 *     random slot, where every body of a species and level used to know the
 *     same last four. The draws come from a stream per body, off the floor
 *     seed and the body's id (`wild-moveset.ts`), so the layout, the items,
 *     the roster and the gameplay stream are identical; comparing the pinned
 *     floors field by field, only the new `wildMovesets` field moved. A v14
 *     code's floor promised the same Pokémon with other moves.
 * 16 — floor loot by dungeon theme and level band (owner 2026-12-09,
 *     docs/audit/loot-pool-sources.md §7 and §8, steps 3 and 4).
 *     `rollFloorItem` draws in three steps: a Poké pile at
 *     `moneyPileChance` as before, then a treasure row (the Key or a floor
 *     box) from `TREASURE_SUBPOOL` at `BALANCE.floorLoot.treasureShare`,
 *     else one draw of `floorLootPool(key)`, the run's dungeon's theme ×
 *     band pool with its EoS signature rows (`EOS_SIGNATURE_LOOT`, #6021).
 *     An item tile spends one more gameplay draw than before, so every draw
 *     after the first item tile moved, and the pools are new arrays
 *     (`poolResolution` 4, Golden Seeds only from DL 41, Joy Seeds from
 *     DL 15). #6022 (food supply) shares nothing here: the owner left the
 *     floor pool's food rows as they were (2026-12-09), so it needed no
 *     bump of its own. Comparing the pinned floors field by field, `items`
 *     and the gameplay `stream` moved on all three, and nothing else: the
 *     layout, traps, buried items, spawn tiles and wild movesets are v15's.
 *     A v15 code's floor promised other items on the same tiles.
 * 17 — a public seed is no longer the layout seed (owner 2026-12-12, doc
 *     87 §9.2). An expedition's floors are built from a layout seed api-time
 *     derives from the public seed under a salt it holds for each generator
 *     version (`GET /pmd/seeds/layout`, `LayoutSeedService`): HMAC-SHA256 of
 *     `"pmd-layout:v1:expedition:<P>"` under that salt, its first four bytes.
 *     A run that gets no answer plays its public seed unsalted and is marked
 *     offline for its whole life, and its codes carry the offline bit (the
 *     rescue code's reserved bit 0). Nothing about a floor built from a
 *     layout seed moved, so `floor-purity.spec.ts` stayed green: what moved
 *     is which floors a public seed names. A v16 expedition code would have
 *     decoded here and walked other floors under its own name, so it is
 *     refused by name like every older one, and the `seeds` channel's posts
 *     with it. The pit, a raid, a dojo bout, a story run, the tutorial and
 *     the seeded runs still build from their seed as given.
 * 18 — NEVER SHIPPED and never played: no build carrying it was deployed,
 *     and its seeded-run pin (pmd-shared #87) was removed before any was
 *     (owner 2026-12-17, pmd-shared #90). Everything below ships as part of
 *     19, and a v18 code exists only from a local build. Kept as written so
 *     the numbers in the specs that cite it still read.
 *     Monster Houses are built (Discord 2026-12-11, "Where are the Monster
 *     Houses"). The floor profile carried `fixed_room_id: 1` from the first
 *     commit, and dungeon-mystery's `GetFloorType` reads 1 to 0x6E as a
 *     fixed floor, on which `GenerateMonsterHouse` returns at once: no
 *     generated floor had ever held a Monster House, whatever v8's curve
 *     set. The profile now carries 0, an ordinary floor. Two things move:
 *     the house itself (its roll was already drawn, so a floor that does
 *     not get one keeps its draws), and the generator's own
 *     `StairsAlwaysReachable` check, which the fixed-floor branch skipped,
 *     so a layout it refuses is rebuilt inside the generator before
 *     `generateReachableFloor` ever sees it. Of the pinned floors, Tiny
 *     Woods (no houses at DL 3) did not move; Surrounded Sea was rebuilt by
 *     that check and Sky Tower B5F rolled a house, so both moved in every
 *     field. On 400 seeds a band the rate came out at the setting times
 *     the 80% of floors with no Kecleon shop (4% at DL 7, 16.5% at DL 20),
 *     with no one-room bailout floor and no outer reachability retry left.
 *     A v17 code's floor may be another floor here.
 *     The same version also carries #6785 (owner 2026-12-14): wild
 *     movesets read the modern level-up lists. `getWildMoveset` rolls
 *     `rollEosMoveset` over each species' newest-generation list
 *     (`levelUpLearnset`, implemented moves only) instead of the Explorers
 *     of Sky table, for every species, so the generation 5+ species no
 *     longer mix every generation's rows either. That half moved no draw,
 *     stream or body, and no `floor-purity.spec.ts` hash (its probe
 *     learnset is a fixed list): a v17 code's floor also promised the same
 *     Pokémon with other moves, as a v14 code's did under v15. It joined
 *     version 18 before any v18 build had shipped, so both changes share
 *     the number (and, with 18 never shipped, ship as part of 19).
 *     It also carries the tie order of those lists (2026-12-16,
 *     docs/audit/modern-learnsets.md §2.3): within one level,
 *     `levelUpLearnset` puts status moves before damaging ones where it
 *     kept @pkmn's alphabetical key order, so a wild Pokémon whose list
 *     crowds a level fills and overwrites its slots in another order
 *     (a Lv-5 Pikachu keeps Nuzzle and Quick Attack over Sweet Kiss and
 *     Tail Whip). Again no draw, stream or body moved, nor any
 *     `floor-purity.spec.ts` hash. The last pmd-online deploy was
 *     2026-12-12 (release 2026.12.12+644e99c, generator 15), so no v18
 *     build had shipped and it joined 18 too.
 * 19 — the first version after 17 to ship (deployed 2026-12-17, played by
 *     the seeded runs from game day 2026-12-17: pmd-shared #90's pin, the
 *     only one after 17's, moved a day earlier by #96 since production had
 *     played no seeded run). It carries all of 18 above (Monster Houses, the
 *     modern wild movesets and their tie order) and, of its own, the
 *     lookalikes (#6643, the last block of doc 06 §3.12;
 *     docs/audit/loot-pool-sources.md §9). On a floor a `LOOKALIKE_LOOT`
 *     row covers (their Explorers of Sky dungeons' namesakes, from
 *     Surrounded Sea at DL 12 down), `rollFloorItem` takes one more step
 *     after the treasure draw: `rng() < lookalikeShare(key)` → a lookalike,
 *     picked by its EoS tile odds (`BALANCE.floorLoot.lookalikes`), else the
 *     floor's pool as before. So an item tile there spends one more gameplay
 *     draw, and every draw after the first one moved; a floor no row covers
 *     draws exactly what it did, and no theme × band pool, food top-up or
 *     `TREASURE_SUBPOOL` changed. The same version puts the Y-Ray Specs on
 *     dungeon Kecleon stalls from DL 70 (`stallWeight` 0.25,
 *     `BALANCE.stallMinDungeonLevel`), so every stall at DL 70 or deeper
 *     draws over one more candidate: the fingerprint builds no stall, but a
 *     seeded floor shows one. Of the pinned floors only Surrounded Sea B1F
 *     moved (ten lookalikes on its rows; `items` and the gameplay `stream`).
 *     Tiny Woods and Sky Tower have no rows and did not move. A code from
 *     the last shipped version, 17, is refused by name: its floors may be
 *     other floors (18's Monster Houses and stairs check), its Pokémon
 *     other moves, its items other items and its deep stalls other wares.
 * 20 — two changes, one version (neither had played when the second
 *     joined). Shipped in build 2026.12.19+579d11c, but no seeded run ever
 *     played it: its `SEEDED_GENERATOR_PINS` row said 2026-12-23, so every
 *     live client refused the days still pinned to 19 (#7345), and the row
 *     was dropped before its day, as 18 has none; 21 took the day.
 *     Buried items lie only in walls something can open (player report
 *     2026-12-10, owner 2026-12-16: X-Ray Specs showed loot in the floor's
 *     border, which nothing can break). The generator flags `f_item` on any
 *     wall, the outer border and other impassable rock included (221 of
 *     1,916 flagged walls over 400 floors of four dungeons, on 156 of
 *     them). `buryItems` now buries only in a wall `canBreakWall` passes,
 *     the one rule Rock Smash, a Tunnel Wand, an Absolute Mover and a
 *     Ghost's phasing read. A flagged wall it passes over still spends its
 *     draws on the buried stream, so every item in a wall that can be
 *     opened is the one 19 put there, and a floor holds fewer buried items
 *     only by the ones nobody could reach. Tiles, floor items, traps, spawn
 *     tiles, wild movesets and both streams are 19's for that half.
 *     Fewer Monster Houses on the later dungeons (owner, Discord
 *     2026-12-19: "swung a little too far on the later dungeons", after a
 *     player met four in eight floors). `BALANCE.floorHazardsByDL`'s
 *     Monster House chances from DL 9 went 10/15/20 → 8/10/12 (DL 6-8 stays
 *     at 5). `GenerateMonsterHouse` draws its roll whatever the chance, so a
 *     floor whose roll fell below the new chance, or at or above the old
 *     one, kept every draw; only a floor whose roll fell between the two
 *     lost its house, and with it every field after. Trap density did not
 *     change.
 *     Of the pinned floors, Surrounded Sea B1F moved in `buried` alone (its
 *     Sitrus Berry in the right-hand border at 55,12 is gone, the buried
 *     half), and Sky Tower B5F in every field (the house it rolled under
 *     20%, the Monster House half). Tiny Woods did not move. A v19 code's
 *     floor may promise a buried item or a Monster House a v20 floor does
 *     not have, so it is refused by name.
 * 21 — fewer traps in a Monster House, one trap a floor on DL 9-11, and
 *     Ghost types over chasms (the seeded runs play 21 from 2026-12-22,
 *     the game day after its deploy, operator 2026-12-20,
 *     pmd-contracts' `SEEDED_GENERATOR_PINS`; it was first pinned from
 *     2026-12-24, the day after 20's, before 20's row was dropped). 20
 *     shipped on 2026-12-19, so these take a version of their own.
 *     A Monster House lays at most `BALANCE.floorHazardsByDL`'s
 *     `houseTrapMax` traps (player report 2026-12-19: six traps in one small
 *     room on floor 8 of an 18-floor dungeon). The house picks 6-7 of its
 *     tiles (at least 6, so a small room gets as many as a big one) and
 *     makes each a trap on a coin flip, Explorers of Sky's rule, which laid
 *     about 3.5 traps a house on top of the floor's own. Now 2 from DL 15,
 *     1 at DL 12-14 and none below (`monster_house_trap_max` in the floor
 *     profile). Every pick still spends its coin flip, so the generator's
 *     stream stays aligned, and a trap pick past the cap lays nothing (no
 *     item either: the house's loot is what it was). A floor whose house
 *     flipped more traps than its cap lost the extra traps, and the
 *     player's start, which avoids trap tiles, may stand elsewhere.
 *     DL 9-11's trap density went 1 → 2 (owner on #5508, 2026-12-06,
 *     written for 20 as #3108 and folded in here once 20 had shipped).
 *     `RandRange(0, 1)` laid no trap; `RandRange(1, 2)` lays one, which
 *     spends the trap step's shuffle and draws, so every DL 9-11 floor
 *     (Lightning Field to Northwind Field) moves from that step on.
 *     None of the three pinned floors moved (Tiny Woods lays no traps,
 *     Surrounded Sea B1F and Sky Tower B5F build no house), so
 *     `floor-purity.spec.ts` gained two that do: Sky Tower B3F seed 26 (its
 *     house laid four traps and lays two) and Lightning Field B2F (no trap,
 *     now one).
 *     Ghost types cross chasms (owner 2026-12-20, #7048 (c), as Explorers of
 *     Sky's intangible mobility does; `terrain-traversal.ts` cites the ROM;
 *     written for 20 as #3163 and folded in here). `traversalFor` sets
 *     `chasm` for a Ghost, so `livesOnSecondary` (`enemy-spawner.ts`) admits
 *     Ghosts to a chasm tile's pool on every dungeon that draws a chasm:
 *     Sky Tower, Spacial Rift, The Nightmare, Chasm Cave, Chasm Cave Depths
 *     and Mystery Jungle Depths, by the tileset rule below.
 *     A chasm tile whose pool held a Ghost now draws one
 *     (or draws over a longer list), and a pool that was empty, which
 *     spawned nothing and drew nothing, now draws, so those floors' wild
 *     Pokémon and every gameplay draw after the first such tile can differ.
 *     Tiles, floor items, traps, buried items and spawn tiles are untouched
 *     by that half, so no floor-purity fingerprint moved for it: none of
 *     them picks a species.
 *     Secondary terrain is what the tileset draws (2026-12-19, a Discord
 *     report; `secondaryTerrainFor`), no longer what the dungeon's theme
 *     tags say, and 19 dungeons changed kind. Chasm → water: Pitfall Valley,
 *     Northern Range, Meteor Cave, Temporal Tower, Sky Peak Summit, Hidden
 *     Land, Sky Peak Pass, Wyvern Hill, Sky Peak 7th Pass, Spacial Cliffs,
 *     Solar Cave, Moonlit Courtyard, Hidden Highland and Future Temporal
 *     Tower. Lava → water: Steam Cave and Golden Chamber. Water → chasm:
 *     Chasm Cave, Chasm Cave Depths and Mystery Jungle Depths. The kind
 *     decides which species `livesOnSecondary` admits to a secondary tile,
 *     so those floors' wild Pokémon, and every gameplay draw after the
 *     first such tile, can differ. The generator lays the same tiles, items
 *     and traps either way, so no floor-purity fingerprint moved.
 *     Shinies are rarer (owner 2026-12-19): the stream's coat draw compares
 *     against 1/1024 for a wild Pokémon (1/256) and for a legendary (1/512).
 *     It is still one draw a spawn, so every species, level and later draw
 *     stays the seed's. Only a run with no contents salt (the Weekly Trial)
 *     wears the stream's coat; every other run rolls its own.
 *     A v20 code's floor may hold traps, wild Pokémon or a shiny a v21 floor
 *     lacks, so it is refused by name.
 * 22 — Kecleon Shops and Monster Houses at new chances, deeper loot bands and
 *     sleeping wild Pokémon (owner 2026-12-22 to 24; the seeded runs play 22
 *     from 2026-12-27, the game day after its deploy, pmd-contracts'
 *     `SEEDED_GENERATOR_PINS`).
 *     A floor builds a Kecleon Shop 10% of the time (`kecleonShopFloorChance`),
 *     20 before. A dungeon Explorers of Sky has too plays that game's own
 *     Monster House chance on each floor (`EOS_MONSTER_HOUSE_CHANCES`, 46
 *     dungeons, 0 to 40%), read by relative depth on the dungeon's REGISTRY
 *     length, so a story descent and a rescue of it build the same floor.
 *     Every other floor (our own dungeons, the Pit, a raid, a seeded run) is
 *     at 5% from DL 6 and none before, where the bands were 5/8/10/12.
 *     The shop rolls first, and its draw is spent whatever the chance. The
 *     house's is spent at any chance but 0, where `GenerateMonsterHouse`
 *     returns before it. So a floor kept every draw only if its rolls fall
 *     on the same side of the old and the new chances and its house chance
 *     did not become 0; every other floor moves from that step on (each
 *     floor of the 18 dungeons past DL 5 that have no house now, and the
 *     early floors of ten more). A floor that lost its shop may build a
 *     house, since a shop rules one out. House trap caps and trap density
 *     are 21's.
 *     Of the pinned floors, Tiny Woods B3F lost its shop (its roll was under
 *     20, not under 10), Surrounded Sea B1F stands at 0% and skips the house
 *     draw, and Sky Tower B3F seed 26 lost its house. Sky Tower B5F and
 *     Lightning Field B2F did not move. `floor-purity.spec.ts` gained Sky
 *     Tower B3F seed 32 (a house under the 5% rule) and Spacial Rift B23F
 *     seed 10 (a house on the original's 40% floor).
 *     Floor loot (owner 2026-12-23): the Heal Seed's weight went 5 → 3, the
 *     late and deep bands raise the better items and lower the basics
 *     (`BALANCE.floorLoot.bandMultipliers`), and 30 late dungeons no Explorers
 *     of Sky list covers have three signature items each
 *     (`LATE_SIGNATURE_LOOT`). An item tile spends the draws it always did;
 *     only which item it picks moved. Solar Cave B5F and Howling Forest B10F
 *     joined the pinned floors for it.
 *     Some of a floor's opening wild Pokémon are asleep on arrival
 *     (`WILD_SLEEP_GENERATOR`, doc 02 §5.2): 12% to DL 5, 10% to DL 14, 8%
 *     from DL 15, on a stream of their own, so no other draw moved and the
 *     fingerprint does not see it.
 *     A v21 code's floor may hold a shop, a house or an item a v22 floor
 *     lacks, so it is refused by name.
 * 23 — the Galarian, Hisuian and Paldean Pokémon in the wild (doc 109, owner
 *     2026-12-29; the seeded runs start again on it once the game carrying
 *     it is live, doc 87 §12).
 *     26 dungeons' spawn tables gained one row each
 *     (`dungeon-spawn-overrides.ts`, wave 2). The species draw is one
 *     weighted pick over the floor's rows, so on a floor where the new row
 *     is live the same draw can name another Pokémon, its own or a
 *     neighbor's; what a body draws after its species (its level is the
 *     floor's, its coat one draw) keeps its place in the stream, but a wild
 *     Pokémon that fights otherwise takes other gameplay draws. A chasm,
 *     water or lava tile draws over the rows that live on it, so it moves
 *     only where the new one does. No tile, item, trap or spawn tile moved,
 *     so no floor-purity fingerprint did: none of them picks a species.
 *     The seeded runs also turn on ally pickup with it
 *     (`ALLY_PICKUP_GENERATOR`), which draws nothing.
 *     The special evolution stalls may sell a Mirror Ribbon (doc 111), so a
 *     stall's wares can differ; no tile, item or spawn tile moved for it.
 *     A v22 code's floor may hold another Pokémon than a v23 floor, so it is
 *     refused by name.
 * 24 — 16 Paradox Pokémon in the wild (doc 115, owner 2027-01-01).
 *     16 of the last 23 dungeons gained one row each on their back half
 *     (`dungeon-spawn-overrides.ts`). It moves what 23's rows moved and no
 *     more: which wild Pokémon a body is on a floor where the new row is
 *     live. No tile, item, trap or spawn tile moved, so no floor-purity
 *     fingerprint did.
 *     A v23 code's floor may hold another Pokémon than a v24 floor, so it is
 *     refused by name.
 */
export const GENERATOR_VERSION = 24;
