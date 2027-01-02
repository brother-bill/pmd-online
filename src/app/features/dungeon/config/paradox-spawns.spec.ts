import { describe, expect, it } from 'vitest';

import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSets } from '../../../../testing/sprite-sets';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { MISSING_SPRITE_DEX_NOS } from '../../../shared/config/sprite-coverage';
import { SPRITELESS_WILD } from '../../../shared/config/substitute-art';
import { canLiveWild, getPMDSpecies, getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { isLegendarySpecies } from '../../../shared/lib/pokemon-data/legendary';
import { PARADOX_IQ } from '../../../shared/lib/pokemon-data/pmd-iq-paradox';
import { SUBSTITUTE_SPRITE_ID } from '../../../shared/lib/sprites/substitute-doll';
import { liveSpawnIndex } from '../../wiki/spawn-finder/spawn-finder-data';
import { wildlifeTiers } from '../lib/wildlife/wildlife-tiers';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

/**
 * The 16 Paradox Pokémon in the wild (doc 115 §3, owner 2027-01-01), written
 * out from the plan rather than read from the override file, so a row dropped
 * or changed there fails here. One to a dungeon, from level 80 on, on the back
 * half of its floors, at the dungeon's own levels.
 */
interface ParadoxRow {
    readonly index: number;
    readonly dungeon: string;
    readonly species: string;
    readonly floors: readonly [number, number];
    readonly weight: number;
    /** The share of the dungeon's wild Pokémon the owner approved, in %. */
    readonly share: number;
}

const ROWS: readonly ParadoxRow[] = [
    { index: 82, dungeon: 'howling-forest-depths', species: 'Brute Bonnet', floors: [26, 50], weight: 4, share: 2.0 },
    { index: 83, dungeon: 'barren-valley', species: 'Sandy Shocks', floors: [27, 52], weight: 13, share: 2.1 },
    { index: 84, dungeon: 'mt-travail', species: 'Great Tusk', floors: [21, 40], weight: 4, share: 1.7 },
    { index: 86, dungeon: 'mystery-jungle-depths', species: 'Slither Wing', floors: [27, 52], weight: 4, share: 2.0 },
    { index: 87, dungeon: 'sealed-ruin', species: 'Iron Hands', floors: [28, 54], weight: 9, share: 2.0 },
    { index: 88, dungeon: 'southern-cavern-pit', species: 'Roaring Moon', floors: [29, 56], weight: 4, share: 2.1 },
    { index: 90, dungeon: 'dusk-forest', species: 'Iron Jugulis', floors: [29, 56], weight: 8, share: 1.9 },
    { index: 92, dungeon: 'tiny-meadow', species: 'Scream Tail', floors: [28, 55], weight: 7, share: 1.9 },
    { index: 93, dungeon: 'deep-dusk-forest', species: 'Flutter Mane', floors: [31, 60], weight: 7, share: 2.1 },
    { index: 94, dungeon: 'ice-maze', species: 'Iron Bundle', floors: [31, 60], weight: 4, share: 2.0 },
    { index: 95, dungeon: 'desert-region', species: 'Iron Treads', floors: [32, 62], weight: 4, share: 2.1 },
    { index: 96, dungeon: 'golden-chamber', species: 'Iron Moth', floors: [33, 64], weight: 4, share: 1.9 },
    { index: 97, dungeon: 'deep-limestone-cavern', species: 'Walking Wake', floors: [35, 68], weight: 4, share: 2.1 },
    { index: 98, dungeon: 'future-temporal-tower', species: 'Iron Leaves', floors: [37, 72], weight: 4, share: 2.0 },
    { index: 99, dungeon: 'rock-path', species: 'Iron Thorns', floors: [38, 74], weight: 8, share: 2.0 },
    { index: 103, dungeon: 'crystal-cave-depths', species: 'Iron Valiant', floors: [46, 90], weight: 4, share: 2.1 },
];

/** No place in the game yet (the owner's call, doc 115 §8 Q2). */
const LEFT_OUT = ['Gouging Fire', 'Raging Bolt', 'Iron Boulder', 'Iron Crown'];

const DOLLS = ['Brute Bonnet', 'Iron Jugulis'];

const sets = SETS as SpriteSets;

describe('the 16 Paradox Pokémon in the wild (doc 115)', () => {
    it('live one to a dungeon, and in no other', () => {
        expect(ROWS).toHaveLength(16);
        expect(new Set(ROWS.map(row => row.dungeon)).size).toBe(16);
        const wild = Object.entries(DUNGEON_SPAWN_TABLES).flatMap(([dungeon, table]) =>
            table.filter(entry => ROWS.some(row => row.species === entry.species)).map(entry => `${dungeon}: ${entry.species}`));
        expect(wild.sort()).toEqual(ROWS.map(row => `${row.dungeon}: ${row.species}`).sort());
    });

    it('are the ones with an IQ group of their own', () => {
        expect(ROWS.map(row => getPMDSpecies(row.species)!.num).sort((a, b) => a - b))
            .toEqual(Object.keys(PARADOX_IQ).map(Number));
    });

    it('leaves the other four out of every dungeon', () => {
        for (const [dungeon, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            expect(table.filter(entry => LEFT_OUT.includes(entry.species)), dungeon).toEqual([]);
        }
    });

    describe.each(ROWS)('$species in $dungeon', row => {
        const def = getDungeonById(row.dungeon)!;
        const tier = wildlifeTiers(row.dungeon, DUNGEON_SPAWN_TABLES).find(entry => entry.species === row.species);

        it('has its one row, on the back half, leveled by the floor formula', () => {
            expect(def.index).toBe(row.index);
            expect(row.floors).toEqual([Math.floor(def.floors / 2) + 1, def.floors]);
            expect(DUNGEON_SPAWN_TABLES[row.dungeon].filter(entry => entry.species === row.species))
                .toEqual([{ species: row.species, weight: row.weight, floors: row.floors }]);
        });

        it(`is rare at the Dungeon Gate, ${row.share}% of the dungeon's wild Pokémon`, () => {
            expect(tier?.tier).toBe('rare');
            expect(Math.round((tier?.share ?? 0) * 1000) / 10).toBe(row.share);
        });

        it('is not a legendary, and the spawn finder names its dungeon', () => {
            expect(isLegendarySpecies(row.species)).toBe(false);
            const found = liveSpawnIndex(DUNGEON_SPAWN_TABLES).speciesByName.get(row.species)!.foundIn;
            expect(found.map(place => place.dungeonId)).toEqual([row.dungeon]);
        });

        it.runIf(!DOLLS.includes(row.species))('draws its own sprite', () => {
            const info = getPMDSpriteInfo(row.species);
            expect(info).toMatchObject({ hasSprite: true, isSubstitute: false });
            expect(sets.sprites[info.spriteId], `sprites/${info.spriteId}`).toBeDefined();
        });
    });
});

describe('the two that stand as the Substitute doll (doc 115 §4)', () => {
    it('are Brute Bonnet and Iron Jugulis, under their own names', () => {
        expect([...SPRITELESS_WILD]).toEqual(DOLLS);
        for (const species of DOLLS) {
            expect(getPMDSpriteInfo(species)).toEqual({
                spriteId: SUBSTITUTE_SPRITE_ID, name: species, isSubstitute: true, hasSprite: false,
            });
            expect(canLiveWild(species), species).toBe(true);
        }
    });

    it('bring no other species without a sprite onto a floor', () => {
        const bosses = DUNGEON_REGISTRY.filter(def => MISSING_SPRITE_DEX_NOS.has(def.boss.dexNo)).map(def => def.boss.species);
        expect(bosses.length).toBeGreaterThan(0);
        for (const species of [...bosses, 'Amoonguss', 'Trumbeak', 'Iron Boulder', 'Iron Crown']) {
            expect(getPMDSpriteInfo(species).hasSprite, species).toBe(false);
            expect(canLiveWild(species), species).toBe(false);
        }
    });
});
