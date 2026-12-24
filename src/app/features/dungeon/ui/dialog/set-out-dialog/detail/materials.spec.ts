import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { BALANCE } from '../../../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../../../../shared/config/dungeon-registry';
import { getItemDef } from '../../../../../../shared/config/item-registry';
import { haulPool } from '../../../../../../shared/lib/material-haul/material-haul';
import { gateMaterials } from './materials';

/** The gate's Materials section (owner 2026-12-23): the haul's own pool, in the wiki's bands. */
describe('gateMaterials', () => {
    const { weight } = BALANCE.crafting.haul;

    it('lists exactly what haulPool gives, in its band, for every dungeon in the registry', () => {
        for (const def of DUNGEON_REGISTRY) {
            const section = gateMaterials(enInstant, 'en', def.themeTags)!;
            const listed = section.bands.flatMap(({ band, materials }) =>
                materials.map(({ itemId }) => ({ itemId, weight: weight[band] })),
            );
            expect(
                [...listed].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
                def.id,
            ).toEqual(haulPool(def.themeTags));
            expect(section.count, def.id).toBe(listed.length);
            // Most common first, and never an empty band.
            const weights = section.bands.map(({ band }) => weight[band]);
            expect(weights, def.id).toEqual([...weights].sort((a, b) => b - a));
            expect(section.bands.every(({ materials }) => materials.length > 0), def.id).toBe(true);
        }
    });

    it('says the bands, the names and the count in words', () => {
        const section = gateMaterials(enInstant, 'en', ['ice'])!;
        expect(section.heading).toBe('Materials');
        expect(section.countLabel).toBe('3 materials');
        expect(section.bands.map(({ label, materials }) => [label, materials.map(({ name }) => name)])).toEqual([
            ['Common', ['Twigs']],
            ['Less common', ['Wool Tuft']],
            ['Rare', ['Crystal Shard']],
        ]);
    });

    it('marks a name shown in English on a Japanese page', () => {
        const langs = (lang: string) =>
            gateMaterials(enInstant, lang, ['forest'])!.bands.flatMap(({ materials }) => materials.map(m => m.lang));
        expect(new Set(langs('ja'))).toEqual(new Set(['en']));
        expect(new Set(langs('es'))).toEqual(new Set([null]));
    });

    it('every material has an icon to draw', () => {
        for (const def of DUNGEON_REGISTRY) {
            for (const { itemId } of haulPool(def.themeTags)) expect(getItemDef(itemId)?.texture, itemId).toBeTruthy();
        }
    });

    it('is null where a clear brings home nothing', () => {
        expect(gateMaterials(enInstant, 'en', [])).toBeNull();
    });
});
