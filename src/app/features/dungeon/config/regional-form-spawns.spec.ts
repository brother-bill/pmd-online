import { describe, expect, it } from 'vitest';

import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSetEntry, SpriteSets } from '../../../../testing/sprite-sets';
import { SPRITELESS_FORMS } from '../../../shared/config/substitute-art';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { isLegendarySpecies } from '../../../shared/lib/pokemon-data/legendary';
import { drawnVariantId, speciesFormVariant } from '../../../shared/lib/sprites/sprite-variant';
import { SUBSTITUTE_SPRITE_ID } from '../../../shared/lib/sprites/substitute-doll';
import type { SpriteVariantManifest } from '../../../shared/lib/sprites/sprite-variant';
import { liveSpawnIndex } from '../../wiki/spawn-finder/spawn-finder-data';
import { type WildTier, wildlifeTiers } from '../lib/wildlife/wildlife-tiers';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

/**
 * The regional forms in the wild, hand-added from Mt. Faraway on. Wave 1 is
 * the 18 Alolan forms in 14 dungeons (#6340, owner-approved 2026-12-10;
 * Discord #8874 asked for the "Ice Fox" without Minecraft). Wave 2 is the 26
 * Galarian, Hisuian and Paldean ones, one a dungeon (doc 109 §2, owner
 * 2026-12-29). Nothing goes in Hometown Wilds (dungeons 1-8).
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
    /** The share of the dungeon's wild Pokémon the owner approved, in % (doc 109 §2). */
    readonly share?: number;
    /** The art SpriteCollab lacks: the shiny coat (it walks in the plain one), or the whole sprite (the Substitute doll). */
    readonly lacks?: 'shiny' | 'sprite';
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

const WAVE_2: readonly WaveRow[] = [
    { form: 'Darumaka-Galar', base: 'Darumaka', dungeon: 'mt-faraway', index: 11, band: 'all', tier: 'uncommon', share: 3.8, lacks: 'shiny' },
    { form: 'Zigzagoon-Galar', base: 'Zigzagoon', dungeon: 'purity-forest', index: 12, band: 'all', tier: 'uncommon', share: 3.8 },
    { form: 'Wooper-Paldea', base: 'Wooper', dungeon: 'aegis-cave-rock', index: 13, band: 'all', tier: 'uncommon', share: 4.0 },
    { form: 'Meowth-Galar', base: 'Meowth', dungeon: 'aegis-cave-steel', index: 15, band: 'all', tier: 'uncommon', share: 3.9, lacks: 'shiny' },
    { form: 'Farfetch’d-Galar', base: 'Farfetch’d', dungeon: 'northern-range', index: 17, band: 'all', tier: 'uncommon', share: 4.0 },
    { form: 'Slowpoke-Galar', base: 'Slowpoke', dungeon: 'stormy-sea', index: 18, band: 'all', tier: 'uncommon', share: 3.9 },
    { form: 'Growlithe-Hisui', base: 'Growlithe', dungeon: 'magma-cavern', index: 19, band: 'all', tier: 'uncommon', share: 4.1 },
    { form: 'Yamask-Galar', base: 'Yamask', dungeon: 'quicksand-cave', index: 24, band: 'all', tier: 'uncommon', share: 5.7 },
    { form: 'Ponyta-Galar', base: 'Ponyta', dungeon: 'crystal-crossing', index: 25, band: 'all', tier: 'uncommon', share: 4.6 },
    { form: 'Zorua-Hisui', base: 'Zorua', dungeon: 'concealed-ruins', index: 29, band: 'all', tier: 'uncommon', share: 3.6 },
    { form: 'Sneasel-Hisui', base: 'Sneasel', dungeon: 'sky-peak-summit', index: 35, band: 'all', tier: 'uncommon', share: 4.2 },
    { form: 'Linoone-Galar', base: 'Linoone', dungeon: 'final-maze', index: 37, band: 'back half', tier: 'rare', share: 2.1 },
    { form: 'Voltorb-Hisui', base: 'Voltorb', dungeon: 'lush-prairie', index: 40, band: 'all', tier: 'uncommon', share: 4.3 },
    { form: 'Qwilfish-Hisui', base: 'Qwilfish', dungeon: 'craggy-coast', index: 47, band: 'all', tier: 'uncommon', share: 3.9 },
    { form: 'Corsola-Galar', base: 'Corsola', dungeon: 'dark-wasteland', index: 51, band: 'all', tier: 'uncommon', share: 4.4 },
    { form: 'Zoroark-Hisui', base: 'Zoroark', dungeon: 'deep-sealed-ruin', index: 54, band: 'back half', tier: 'rare', share: 1.6 },
    { form: 'Tauros-Paldea-Blaze', base: 'Tauros', dungeon: 'steam-cave', index: 55, band: 'back half', tier: 'rare', share: 1.9 },
    { form: 'Electrode-Hisui', base: 'Electrode', dungeon: 'grass-maze', index: 58, band: 'back half', tier: 'rare', share: 2.0 },
    { form: 'Tauros-Paldea-Aqua', base: 'Tauros', dungeon: 'water-maze', index: 59, band: 'back half', tier: 'rare', share: 1.9 },
    { form: 'Tauros-Paldea-Combat', base: 'Tauros', dungeon: 'sky-peak-7th-pass', index: 60, band: 'back half', tier: 'rare', share: 2.0 },
    { form: 'Slowking-Galar', base: 'Slowking', dungeon: 'moonlit-courtyard', index: 63, band: 'back half', tier: 'rare', share: 1.6 },
    { form: 'Rapidash-Galar', base: 'Rapidash', dungeon: 'hidden-highland', index: 68, band: 'back half', tier: 'rare', share: 2.0 },
    { form: 'Slowbro-Galar', base: 'Slowbro', dungeon: 'chasm-cave', index: 74, band: 'back half', tier: 'rare', share: 2.2 },
    { form: 'Stunfisk-Galar', base: 'Stunfisk', dungeon: 'deep-boulder-quarry', index: 80, band: 'back half', tier: 'rare', share: 2.1, lacks: 'sprite' },
    { form: 'Darmanitan-Galar', base: 'Darmanitan', dungeon: 'snow-path', index: 89, band: 'back half', tier: 'rare', share: 2.0 },
    // 2.0 until Iron Moth joined it (doc 115).
    { form: 'Arcanine-Hisui', base: 'Arcanine', dungeon: 'golden-chamber', index: 96, band: 'back half', tier: 'rare', share: 1.9 },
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

/** SpriteCollab's name for a form that is not its region's alone. */
const SPRITE_NAMES: Readonly<Record<string, string>> = {
    'Tauros-Paldea-Blaze': 'Paldea_Blaze',
    'Tauros-Paldea-Aqua': 'Paldea_Aqua',
};

const WAVES: readonly WaveRow[] = [...WAVE_1, ...WAVE_2];

describe('the regional forms in the wild (#6340, doc 109)', () => {
    it('pins 18 forms in 14 dungeons and 26 in 26, none in Hometown Wilds', () => {
        expect(WAVE_1).toHaveLength(18);
        expect(new Set(WAVE_1.map(row => row.dungeon)).size).toBe(14);
        expect(WAVE_2).toHaveLength(26);
        expect(new Set(WAVE_2.map(row => row.dungeon)).size).toBe(26);
        for (const row of WAVES) {
            expect(getDungeonById(row.dungeon)?.index, row.dungeon).toBe(row.index);
            expect(row.index, row.form).toBeGreaterThan(8);
        }
        // No other table names one of them.
        const forms = new Set(WAVES.map(row => row.form));
        for (const [dungeon, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            for (const entry of table.filter(e => forms.has(e.species))) {
                expect(WAVES.some(row => row.form === entry.species && row.dungeon === dungeon), `${dungeon}: ${entry.species}`).toBe(true);
            }
        }
    });

    describe.each(WAVES)('$form in $dungeon', row => {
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

        it.runIf(row.share !== undefined)(`is ${row.share}% of the dungeon's wild Pokémon`, () => {
            const share = wildlifeTiers(row.dungeon, DUNGEON_SPAWN_TABLES).find(e => e.species === row.form)?.share ?? 0;
            expect(Math.round(share * 1000) / 10).toBe(row.share);
        });

        it('leaves its base species spawning somewhere', () => {
            const anywhere = Object.values(DUNGEON_SPAWN_TABLES).some(t => t.some(e => e.species === row.base && e.weight > 0));
            expect(anywhere).toBe(true);
        });

        it('is not a legendary', () => {
            expect(isLegendarySpecies(row.form)).toBe(false);
        });

        it.runIf(row.lacks === 'sprite')('has no sprite to draw, so it stands as the Substitute doll', () => {
            const info = getPMDSpriteInfo(row.form);
            expect(info).toMatchObject({ spriteId: SUBSTITUTE_SPRITE_ID, isSubstitute: true });
            // Its base species does have one, and the CDN has none of the form: when it lands, the row goes.
            const { sprite, form } = SPRITELESS_FORMS[row.form];
            expect(sprite).toBe(getPMDSpriteInfo(row.base).spriteId);
            expect(form).toBe(speciesFormVariant(row.form));
            expect(sets.sprites[sprite].variants[form]).toBeUndefined();
        });

        it.runIf(row.lacks !== 'sprite')('draws its own sprite, plain and shiny, never a stand-in', () => {
            const info = getPMDSpriteInfo(row.form);
            expect(info.hasSprite).toBe(true);
            expect(info.isSubstitute).toBeFalsy();
            const form = speciesFormVariant(row.form);
            expect(form).not.toBeNull();
            const entry = sets.sprites[info.spriteId];
            expect(entry, `sprites/${info.spriteId}`).toBeDefined();
            const manifest = asManifest(entry);
            expect(drawnVariantId(manifest, { form: form! })).toBe(form);
            const name = SPRITE_NAMES[row.form] ?? row.form.split('-')[1];
            expect(entry.variants[form!]).toBe(name);
            expect(entry.gaps?.[form!] ?? []).toEqual([]);
            const shiny = drawnVariantId(manifest, { form: form!, shiny: true })!;
            // No shiny sheet: a shiny walks in the plain colors, never as the usual form's shiny.
            expect(shiny).toBe(row.lacks === 'shiny' ? form : `${form}/0001`);
            if (row.lacks === 'shiny') return;
            expect(entry.variants[shiny]).toBe(`${name}_Shiny`);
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
