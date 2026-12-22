import type { ExclusiveEffectKind } from './exclusive-effects';

/**
 * Adherence tracking for Explorers of Sky's exclusive items (owner,
 * 2026-12-12: "adhere faithfully … and TRACK adherence"; doc 88 §7).
 *
 * An item's status is computed, never written down:
 *   - built: an `ITEM_REGISTRY` row carries `exclusive` with this item's
 *     name, its stars, who it helps and its effect equal to the source row,
 *     and the engine reads that effect's kind from the bag
 *     (`EXCLUSIVE_EFFECT_KINDS_WIRED`);
 *   - verified: built, and named below with the spec that proves it in play;
 *   - not started: anything else.
 * `exclusive-items-fidelity.spec.ts` checks all three, and
 * `docs/audit/exclusive-items.md` (`pnpm run audit:exclusive-items`) lists
 * every item with its status.
 */

/**
 * How many source items are not built yet: EoS's 906 and the Fairy
 * family's four (doc 88 §2.5). A counted allowlist like
 * `eslint-rules/lib-allowlist.mjs`: it only goes DOWN. The spec fails when
 * more items than this are unbuilt (an implementation was removed, or the
 * source table grew) and when fewer are (lower it to the new count).
 */
export const EXCLUSIVE_ITEMS_NOT_BUILT = 1;

/**
 * Effect kinds the dungeon engine applies from the bag. A kind joins when
 * its bag hook lands (doc 88 §8, EX-1 and after); a registry row whose kind
 * is not here is not built, and the spec says so. EX-1a gave EX-1's ten
 * kinds their 629 registry rows (`EXCLUSIVE_ITEM_DEFS`). EX-1b built the bag
 * hook (`features/dungeon/lib/exclusive/`) and wired its two stat kinds:
 * 390 items, 360 `statBoost` (the Fairy family's two among them) and 30
 * `maxHpBoost` (four of them egg items). EX-1c wired the five defensive
 * kinds, ability mechanics the bag hands to the ability engine
 * (`exclusive-mechanics.ts`): 211 items, 176 `typeAbsorb`, 19
 * `statusImmunity`, 11 `critImmunity`, 4 `extraPpCost` and 1
 * `statDropImmunity`. EX-1d wired the last three, closing EX-1 at 281
 * unbuilt: 28 items, 18 `weatherEvasion` (four of them in Clear), 5
 * `weatherDoubleStrike` (one in Clear) and 5 `ppSaver` (Thundershard, an
 * egg item, among them). EX-6a (doc 88 §8 EX-6) wired the first six `adapt`
 * kinds, with their registry rows, at 243 unbuilt: 38 items, 13
 * `pierceScreens`, 10 `physicalCounter`, 8 `damageTakenScale`, 5
 * `weatherDamageImmunity`, 1 `weatherStatusImmunity` and 1
 * `damageDealtScale`. EX-3a (doc 88 §8 EX-3) wired the last three effects of
 * the type families, with their rows, at 186 unbuilt: 57 items, 26
 * `weatherSpeed`, 13 `weatherStatusGuard` and 18 `typeGuard`, so all 72 type
 * items are built. EX-6b (doc 88 §8 EX-6) wired `counterStatus`, with its
 * rows, at 128 unbuilt: 58 items that sometimes give an attacker a status.
 * EX-6c (doc 88 §8 EX-6) wired the chances and reactions on a hit, with
 * their rows, at 93 unbuilt: 35 items, 8 `typeMatchupUp`, 6 `xpOnDamage`, 5
 * `thrownBounce`, 4 `thrownGuard`, 3 `endureChance`, 3 `lowHpWarp`, 2
 * `attackerSlow`, and 1 each of `invisibleWhenHit`, `speedUpWhenHit`,
 * `statusReflect` and `moveReflect`. EX-4c (doc 88 §8 EX-4) wired
 * `boxDropUp`, with its rows, at 88 unbuilt: 5 egg items. EX-6d (doc 88 §8
 * EX-6) wired the recovery and the floor kinds, with their rows, at 68
 * unbuilt: 20 items, 9 `regenScale` (Heal Dew, an egg item, among them), 5
 * `hiddenStairsUp`, 4 `kecleonShopUp` and 2 `pickupUp`. EX-6e (doc 88 §8
 * EX-6) wired the first six `new` kinds, with their rows, at 45 unbuilt: 23
 * items, 11 `ppBoost`, 6 `berryHeal`, 2 `floorFullHeal`, 2 `waterRegen`, 1
 * `floorPpRestore` and 1 `waterCure`. EX-6f (doc 88 §8 EX-6) wired the seven
 * `new` kinds on the combat path, with their rows, at 11 unbuilt: 34 items, 13
 * `explosionGuard`, 9 `ppOnDamage`, 5 `drainFull`, 3 `longToss`, 2
 * `allyPassThrough`, 1 `absorbTeamPoison` and 1 `statMovesShareParty`.
 * EX-6g (doc 88 §8 EX-6) wired the last three kinds, with their rows, at 1
 * unbuilt: 10 items, 6 `xpScale`, 3 `pokeDropUp` and 1 `typeShiftResist`. The
 * one left is Evolve Charm, whose number is open (doc 88 §11.2).
 */
export const EXCLUSIVE_EFFECT_KINDS_WIRED: ReadonlySet<ExclusiveEffectKind> = new Set<ExclusiveEffectKind>([
    'statBoost',
    'maxHpBoost',
    'typeAbsorb',
    'statusImmunity',
    'critImmunity',
    'statDropImmunity',
    'extraPpCost',
    'weatherEvasion',
    'weatherDoubleStrike',
    'ppSaver',
    'weatherDamageImmunity',
    'weatherStatusImmunity',
    'pierceScreens',
    'damageTakenScale',
    'damageDealtScale',
    'physicalCounter',
    'weatherSpeed',
    'weatherStatusGuard',
    'typeGuard',
    'counterStatus',
    'typeMatchupUp',
    'xpOnDamage',
    'thrownBounce',
    'thrownGuard',
    'endureChance',
    'lowHpWarp',
    'attackerSlow',
    'invisibleWhenHit',
    'speedUpWhenHit',
    'statusReflect',
    'moveReflect',
    'boxDropUp',
    'regenScale',
    'pickupUp',
    'hiddenStairsUp',
    'kecleonShopUp',
    'ppBoost',
    'berryHeal',
    'floorFullHeal',
    'waterRegen',
    'floorPpRestore',
    'waterCure',
    'explosionGuard',
    'ppOnDamage',
    'drainFull',
    'longToss',
    'allyPassThrough',
    'absorbTeamPoison',
    'statMovesShareParty',
    'xpScale',
    'pokeDropUp',
    'typeShiftResist',
]);

/**
 * Built items checked in play, by source name, with the spec that checks
 * each one (a path from the app root). The spec fails on a name that is not
 * built or a path that does not exist.
 */
export const EXCLUSIVE_ITEMS_VERIFIED: Readonly<Record<string, string>> = {
    // EX-1b: a representative of each case the bag hook decides, driven
    // through a real turn engine.
    'Grass Silk': 'src/app/features/dungeon/lib/exclusive/exclusive-bag-hook.engine.spec.ts',
    'Grass Dust': 'src/app/features/dungeon/lib/exclusive/exclusive-bag-hook.engine.spec.ts',
    'Scizor Wing': 'src/app/features/dungeon/lib/exclusive/exclusive-bag-hook.engine.spec.ts',
    'Leafy Tie': 'src/app/features/dungeon/lib/exclusive/exclusive-bag-hook.engine.spec.ts',
    'Yellow Jewel': 'src/app/features/dungeon/lib/exclusive/exclusive-bag-hook.engine.spec.ts',
    // EX-1c: one item per defensive kind, given by a real turn engine's bag
    // hook and met by a real strike or status application.
    'Red Armlet': 'src/app/features/dungeon/lib/exclusive/exclusive-defensive-kinds.verified.spec.ts',
    'Wool Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-defensive-kinds.verified.spec.ts',
    'Life Ring': 'src/app/features/dungeon/lib/exclusive/exclusive-defensive-kinds.verified.spec.ts',
    'Impish Band': 'src/app/features/dungeon/lib/exclusive/exclusive-defensive-kinds.verified.spec.ts',
    'Tuft Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-defensive-kinds.verified.spec.ts',
    'Silver Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-defensive-kinds.verified.spec.ts',
    // EX-1d: a rain and a Clear evasion item met by a real hit chance, a
    // hail and a Clear double strike and PP Saver met by the engine's own
    // attack path.
    'Damp Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-weather-pp-kinds.verified.spec.ts',
    'Intuit Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-weather-pp-kinds.verified.spec.ts',
    'Snow Brooch': 'src/app/features/dungeon/lib/exclusive/exclusive-weather-pp-kinds.verified.spec.ts',
    'SkyHigh Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-weather-pp-kinds.verified.spec.ts',
    'Luck Brooch': 'src/app/features/dungeon/lib/exclusive/exclusive-weather-pp-kinds.verified.spec.ts',
    // EG-7 part 2 (doc 91 §6): the egg item with a mechanic, met by the
    // engine's own attack path for its bound Pichu only. Yellow Jewel, the
    // stat case, is EX-1b's above.
    'Thundershard': 'src/app/features/dungeon/lib/exclusive/exclusive-weather-pp-kinds.verified.spec.ts',
    // EX-6a: one item per kind (two for the halving, one each category, and
    // both shares of the counter), given by a real turn engine's bag hook
    // and met by a real strike, a real status or the engine's weather chip.
    'Prism Ruff': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Weather Cape': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Volt Torc': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Rock Sash': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Glowing Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Air Blade': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Counter Ruff': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    'Anger Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-adapt-kinds.verified.spec.ts',
    // EX-3a: a sun and a Clear speed Gem, a rain and a fog status Gem (the
    // Fairy family's), and a Globe, each met by the engine's own speed tick,
    // a real status or a real strike.
    'Grass Gem': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Sky Gem': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Morning Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Aqua Gem': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Guard Gem': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Fairy Gem': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Soothe Globe': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Pixie Globe': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    'Defend Globe': 'src/app/features/dungeon/lib/exclusive/exclusive-type-kinds.verified.spec.ts',
    // EX-6b: a status any hit sets off and one only a physical hit does, the
    // three-way item, the three mapped statuses (Seal, Shadow Hold,
    // Constriction), both gender gates, and the immunity Seal turned on
    // (Shadow Veil, EX-1c's), each met by a real strike.
    'Aqua Collar': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Volt Collar': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Virid Collar': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Victory Belt': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Marsh Torc': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Nether Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Heart Tiara': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Glameow Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    'Shadow Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-counter-status.verified.spec.ts',
    // EX-6c: one item per kind (both matchups, and a bounce for a species
    // item and an egg item), met by a real strike or a real throw.
    'Emit Ring': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Metang Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Pep Sash': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Speed Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Egg Shard': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Strike Ruff': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Freeze Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Edify Robe': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Spina-Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Heart Brooch': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Eon Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Rainbow Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    'Chatot Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-on-hit.verified.spec.ts',
    // EX-4c: the bound Cleffa's knockouts, through a real turn engine's
    // `defeatEntity` and its Treasure Box roll.
    'Fallen Star': 'src/app/features/dungeon/lib/exclusive/exclusive-box-drop.verified.spec.ts',
    // EX-6d: a recovery item and the egg item with the same effect, met by
    // the engine's own recovery clock; both Pickup items' rule, met by a real
    // floor entry; and one item of each floor kind, met by real floors.
    'Heal Pendant': 'src/app/features/dungeon/lib/exclusive/exclusive-floor-kinds.verified.spec.ts',
    'Heal Dew': 'src/app/features/dungeon/lib/exclusive/exclusive-floor-kinds.verified.spec.ts',
    'Merry Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-floor-kinds.verified.spec.ts',
    'Lively Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-floor-kinds.verified.spec.ts',
    'Kecleon Torc': 'src/app/features/dungeon/lib/exclusive/exclusive-floor-kinds.verified.spec.ts',
    // EX-6e: one item per kind (both water healers), met by a real turn
    // engine's floor entry and turn end, its PP slots, or a real meal.
    'Shocker Cape': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    'Cater-Belt': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    'Wish Mantle': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    'Ripple Cape': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    'Tidal Cape': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    'Chrono Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    'Marine Cache': 'src/app/features/dungeon/lib/exclusive/exclusive-entry-kinds.verified.spec.ts',
    // EX-6f: one item per kind (both explosion guards, the holder's own
    // Selfdestruct, and both wordings of the PP items), met by a real strike,
    // throw, trap or turn end.
    'Rocky Torc': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'BubbleBangle': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Ball Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Lucky Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Pulse Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Plant Torc': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Cubone Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Slip Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Purify Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    'Lunar Veil': 'src/app/features/dungeon/lib/exclusive/exclusive-combat-kinds.verified.spec.ts',
    // EX-6g: one item per kind, met by a real knockout's Exp. and drops, and
    // by real moves at a holder whose type each one changes.
    'Growl-Scarf': 'src/app/features/dungeon/lib/exclusive/exclusive-last-kinds.verified.spec.ts',
    'Spring Bow': 'src/app/features/dungeon/lib/exclusive/exclusive-last-kinds.verified.spec.ts',
    'AI Brooch': 'src/app/features/dungeon/lib/exclusive/exclusive-last-kinds.verified.spec.ts',
};
