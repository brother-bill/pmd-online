import { pmdGenerations } from './pmd-generations';
import { levelUpLearnset } from './pmd-learnset';

/**
 * Pins every modern level-up learnset (#6785) to one hash, so a @pkmn/dex
 * upgrade that moves a learnset cannot land unnoticed. Starting movesets,
 * level-up learning and wild movesets all read `levelUpLearnset` (or will,
 * as #6785's callers move over), so a moved list moves floors and bouts.
 *
 * Every species the dex holds under `pmdExists` (generation 9, the default),
 * in the dex's order, each as `name|level:move,level:move;`, through FNV-1a.
 * But for Mega Zygarde (doc 114), which came in after the pin and is no wild
 * species: it learns what Zygarde does.
 */
const LEARNSET_PIN = 872715813;

/** FNV-1a, 32-bit, over a string's UTF-16 code units. */
function fnv1a(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

describe('levelUpLearnset pin (#6785)', () => {
    it('hashes every species the dex holds to the pinned value', async () => {
        let text = '';
        let count = 0;
        for (const species of pmdGenerations.get(9).species) {
            const rows = await levelUpLearnset(species.name);
            if (species.name === 'Zygarde-Mega') {
                expect(rows).toEqual(await levelUpLearnset('Zygarde'));
                continue;
            }
            text += `${species.name}|${rows.map(([lv, move]) => `${lv}:${move}`).join(',')};`;
            count++;
        }
        expect(count).toBeGreaterThan(1300);
        expect(
            fnv1a(text),
            'The level-up learnsets moved (a @pkmn/dex upgrade, or a change to levelUpLearnset). ' +
                'That moves wild movesets: bump GENERATOR_VERSION ' +
                '(features/dungeon/lib/dungeon-generator/generator-version.ts) and regenerate the ' +
                'colosseum bank (pnpm sim:colosseum bank), then re-pin LEARNSET_PIN here.',
        ).toBe(LEARNSET_PIN);
    });
});
