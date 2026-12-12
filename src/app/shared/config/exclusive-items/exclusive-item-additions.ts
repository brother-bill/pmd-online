import { EOS_EXCLUSIVE_ITEMS } from './eos-exclusive-items.generated';
import type { EosExclusiveItem } from './exclusive-item-source';

/**
 * Exclusive items this game adds where Explorers of Sky has nothing to copy
 * (doc 88 §2.5). The owner's rule (2026-12-12): "use mainline Pokémon when
 * EoS lacks them". EoS has 17 types and this game has the 18 of mainline,
 * so Fairy gets a family of its own, built in EoS's pattern:
 *
 *   - a 1★ Silk in a locked chamber, a 1★ Dust as a 5★ job's "???" reward,
 *     a 2★ Gem traded for the two, a 3★ Globe traded for all three;
 *   - Silk: Sp. Atk +10 and Sp. Def +7, as EoS gives the special-leaning
 *     types (Fire, Water, Grass, Electric, Ice, Psychic);
 *   - Dust: Def +7 and Sp. Def +7, as the defensive Dusts (Water, Grass,
 *     Ice, Rock, Steel);
 *   - Gem: no negative status in Fog. Mainline's Misty Terrain is the Fairy
 *     field that stops status, and Fog is EoS's misty weather;
 *   - Globe: Poison moves do no damage. Every EoS Globe guards against a
 *     type its own type is weak to, and Fairy's are Poison and Steel (Rock's
 *     Globe already takes Steel);
 *   - names from mainline where it has one (the Fairy Gem, Gen 6), else
 *     after the Pixie Plate, mainline's Fairy plate.
 *
 * Every row says it is an addition, so the audit and the fidelity spec
 * keep EoS's 906 apart from this game's own.
 */
export const EXCLUSIVE_ITEM_ADDITIONS: readonly EosExclusiveItem[] = [
    {
        romId: null,
        name: 'Pixie Silk',
        stars: 1,
        group: 'type',
        family: 'type:Fairy',
        appliesTo: { type: 'Fairy' },
        effect: { kind: 'statBoost', spAtk: 10, spDef: 7 },
        // B15F: where all four Silks outside Zero Isle sit in EoS. The
        // dungeon is the Q1 rule's for Fairy (`chamberPlacements`).
        sources: [{ kind: 'locked-chamber', dungeon: 'Side Path', floor: '15' }],
        addition: 'Fairy family (mainline type, not in EoS)',
    },
    {
        romId: null,
        name: 'Fairy Dust',
        stars: 1,
        group: 'type',
        family: 'type:Fairy',
        appliesTo: { type: 'Fairy' },
        effect: { kind: 'statBoost', def: 7, spDef: 7 },
        sources: [{ kind: 'job-reward', minDifficulty: 5 }],
        addition: 'Fairy family (mainline type, not in EoS)',
    },
    {
        romId: null,
        name: 'Fairy Gem',
        stars: 2,
        group: 'type',
        family: 'type:Fairy',
        appliesTo: { type: 'Fairy' },
        effect: { kind: 'weatherStatusGuard', weather: 'fog' },
        sources: [{ kind: 'swap', inputs: ['Pixie Silk', 'Fairy Dust'] }],
        addition: 'Fairy family (mainline type, not in EoS)',
    },
    {
        romId: null,
        name: 'Pixie Globe',
        stars: 3,
        group: 'type',
        family: 'type:Fairy',
        appliesTo: { type: 'Fairy' },
        effect: { kind: 'typeGuard', type: 'Poison' },
        sources: [{ kind: 'swap', inputs: ['Pixie Silk', 'Fairy Dust', 'Fairy Gem'] }],
        addition: 'Fairy family (mainline type, not in EoS)',
    },
];

/**
 * Every exclusive item the game is to build: EoS's, then this game's
 * additions. The tracking, the fidelity spec and the audit read this.
 */
export const EXCLUSIVE_ITEMS_TABLE: readonly EosExclusiveItem[] = [...EOS_EXCLUSIVE_ITEMS, ...EXCLUSIVE_ITEM_ADDITIONS];
