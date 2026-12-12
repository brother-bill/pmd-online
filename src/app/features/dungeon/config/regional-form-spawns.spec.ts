import { describe, expect, it } from 'vitest';

import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSetEntry, SpriteSets } from '../../../../testing/sprite-sets';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { isLegendarySpecies } from '../../../shared/lib/pokemon-data/legendary';
import { drawnVariantId, speciesFormVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariantManifest } from '../../../shared/lib/sprites/sprite-variant';
import { liveSpawnIndex } from '../../wiki/spawn-finder/spawn-finder-data';
import { type WildTier, wildlifeTiers } from '../lib/wildlife/wildlife-tiers';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

/**
 * Wave 1 of the regional forms in the wild: the 18 Alolan forms, hand-added
 * to 14 dungeons from Mt. Faraway on (#6340, owner-approved 2026-12-10;
 * Discord #8874 asked for the "Ice Fox" without Minecraft). Nothing goes in
 * Hometown Wilds (dungeons 1-8).
 *
 * Each row is floor-formula levelled (no `level`), on a band of the dungeon's
 * regular floors, weighted so the Dungeon Gate's `wildlifeTiers` sorts it
 * into the tier below. Base-form rows were left as they were.
 */

type Band = 'all' | 'back half' | 'last third';

interface WaveRow {
    readonly form: string;
    readonly base: string;
    readonly dungeon: string;
    readonly index: number;
    readonly band: Band;
    readonly tier: WildTier;
}

const WAVE_1: readonly WaveRow[] = [
    { form: 'Vulpix-Alola', base: 'Vulpix', dungeon: 'mt-faraway', index: 11, band: 'back half', tier: 'uncommon' },
    { form: 'Sandshrew-Alola', base: 'Sandshrew', dungeon: 'aegis-cave-ice', index: 14, band: 'all', tier: 'uncommon' },
    { form: 'Diglett-Alola', base: 'Diglett', dungeon: 'aegis-cave-steel', index: 15, band: 'all', tier: 'uncommon' },
    { form: 'Rattata-Alola', base: 'Rattata', dungeon: 'foggy-forest', index: 23, band: 'all', tier: 'uncommon' },
    { form: 'Raticate-Alola', base: 'Raticate', dungeon: 'foggy-forest', index: 23, band: 'back half', tier: 'rare' },
    { form: 'Meowth-Alola', base: 'Meowth', dungeon: 'the-nightmare', index: 31, band: 'all', tier: 'uncommon' },
    { form: 'Persian-Alola', base: 'Persian', dungeon: 'the-nightmare', index: 31, band: 'back half', tier: 'rare' },
    { form: 'Marowak-Alola', base: 'Marowak', dungeon: 'dark-crater', index: 34, band: 'back half', tier: 'rare' },
    { form: 'Dugtrio-Alola', base: 'Dugtrio', dungeon: 'mt-steel-depths', index: 38, band: 'back half', tier: 'rare' },
    { form: 'Geodude-Alola', base: 'Geodude', dungeon: 'amp-plains', index: 42, band: 'all', tier: 'uncommon' },
    { form: 'Graveler-Alola', base: 'Graveler', dungeon: 'amp-plains', index: 42, band: 'back half', tier: 'rare' },
    { form: 'Golem-Alola', base: 'Golem', dungeon: 'far-amp-plains', index: 44, band: 'back half', tier: 'rare' },
    { form: 'Sandslash-Alola', base: 'Sandslash', dungeon: 'vast-ice-mountain', index: 46, band: 'all', tier: 'uncommon' },
    { form: 'Ninetales-Alola', base: 'Ninetales', dungeon: 'vast-ice-mountain', index: 46, band: 'last third', tier: 'rare' },
    { form: 'Raichu-Alola', base: 'Raichu', dungeon: 'electric-maze', index: 56, band: 'back half', tier: 'rare' },
    { form: 'Exeggutor-Alola', base: 'Exeggutor', dungeon: 'joyous-tower', index: 57, band: 'back half', tier: 'rare' },
    { form: 'Grimer-Alola', base: 'Grimer', dungeon: 'poison-maze', index: 64, band: 'all', tier: 'uncommon' },
    { form: 'Muk-Alola', base: 'Muk', dungeon: 'murky-cave', index: 70, band: 'back half', tier: 'rare' },
];

/**
 * The floors a band covers out of `floors` regular floors: the back half
 * starts after the first `floor(n / 2)` floors, the last third after the
 * first `floor(2n / 3)`. Absent = every floor (no `floors` field).
 */
function bandFloors(band: Band, floors: number): readonly [number, number] | undefined {
    if (band === 'all') return undefined;
    const before = band === 'back half' ? Math.floor(floors / 2) : Math.floor((floors * 2) / 3);
    return [before + 1, floors];
}

/** A fixture row as the manifest the variant rules read (as `sprite-sets.spec.ts` does). */
function asManifest(entry: SpriteSetEntry): SpriteVariantManifest {
    const variants: SpriteVariantManifest['variants'] = {};
    for (const [key, name] of Object.entries(entry.variants)) {
        variants[key] = { animations: {}, metadata: { id: key, name, path: key } };
    }
    return { default_variant: entry.default, variants };
}

const sets = SETS as SpriteSets;

describe('wave 1: the Alolan forms in the wild (#6340)', () => {
    it('pins 18 forms in 14 dungeons, none in Hometown Wilds', () => {
        expect(WAVE_1).toHaveLength(18);
        expect(new Set(WAVE_1.map(row => row.dungeon)).size).toBe(14);
        for (const row of WAVE_1) {
            expect(getDungeonById(row.dungeon)?.index, row.dungeon).toBe(row.index);
            expect(row.index, row.form).toBeGreaterThan(8);
        }
        // No other table names a wave-1 form.
        const forms = new Set(WAVE_1.map(row => row.form));
        for (const [dungeon, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            for (const entry of table.filter(e => forms.has(e.species))) {
                expect(WAVE_1.some(row => row.form === entry.species && row.dungeon === dungeon), `${dungeon}: ${entry.species}`).toBe(true);
            }
        }
    });

    describe.each(WAVE_1)('$form in $dungeon', row => {
        const def = getDungeonById(row.dungeon)!;
        const table = DUNGEON_SPAWN_TABLES[row.dungeon];

        it(`has one row on its ${row.band} band, levelled by the floor formula`, () => {
            const rows = table.filter(e => e.species === row.form);
            expect(rows).toHaveLength(1);
            const [entry] = rows;
            expect(entry.weight).toBeGreaterThanOrEqual(1);
            expect(entry.level).toBeUndefined();
            expect(entry.floors).toEqual(bandFloors(row.band, def.floors));
        });

        it(`is ${row.tier} at the Dungeon Gate`, () => {
            const tier = wildlifeTiers(row.dungeon, DUNGEON_SPAWN_TABLES).find(e => e.species === row.form)?.tier;
            expect(tier).toBe(row.tier);
        });

        it('leaves its base species spawning somewhere', () => {
            const anywhere = Object.values(DUNGEON_SPAWN_TABLES).some(t => t.some(e => e.species === row.base && e.weight > 0));
            expect(anywhere).toBe(true);
        });

        it('is not a legendary', () => {
            expect(isLegendarySpecies(row.form)).toBe(false);
        });

        it('draws its own Alolan sprite, plain and shiny, never a stand-in', () => {
            const info = getPMDSpriteInfo(row.form);
            expect(info.hasSprite).toBe(true);
            expect(info.isSubstitute).toBeFalsy();
            const form = speciesFormVariant(row.form);
            expect(form).not.toBeNull();
            const entry = sets.sprites[info.spriteId];
            expect(entry, `sprites/${info.spriteId}`).toBeDefined();
            const manifest = asManifest(entry);
            expect(drawnVariantId(manifest, { form: form! })).toBe(form);
            expect(entry.variants[form!]).toBe('Alola');
            const shiny = drawnVariantId(manifest, { form: form!, shiny: true })!;
            expect(shiny).toBe(`${form}/0001`);
            expect(entry.variants[shiny]).toBe('Alola_Shiny');
            expect(entry.gaps?.[form!] ?? []).toEqual([]);
            expect(entry.gaps?.[shiny] ?? []).toEqual([]);
        });
    });

    it('lists Mt. Faraway for Vulpix-Alola in the spawn index, and keeps its Minecraft travel as "Also travels"', () => {
        const vulpix = liveSpawnIndex(DUNGEON_SPAWN_TABLES).speciesByName.get('Vulpix-Alola')!;
        expect(vulpix.foundIn.map(place => place.dungeonId)).toEqual(['mt-faraway']);
        expect(vulpix.other).toContainEqual({ kind: 'travel', only: false });
        expect(vulpix.otherShort).toContain('Also travels here from Minecraft');
        expect(vulpix.otherLines.some(line => line.startsWith('Also travels here from the Minecraft server'))).toBe(true);
    });
});
