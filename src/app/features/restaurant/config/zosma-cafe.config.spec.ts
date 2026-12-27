import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CAFE_DEFAULT_SETTINGS, CafeThemeIdSchema } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { CAFE_COSMETICS } from './restaurant-quests.config';
import { ZOSMA_CAFE_DEFAULT_THEME, ZOSMA_CAFE_THEMES, zosmaCafeTheme, zosmaThemeAwning, zosmaThemeCloth, zosmaThemePieces } from './zosma-cafe.config';

/**
 * The Zosma café's themes (doc 75 §2.4.1): each a real awning and cloth from
 * the café's own cosmetics, an id the contract carries, and a default name
 * that fits the sign in every language (it is what a head chef with no name
 * of their own sends, and the relay refuses a longer one).
 */

const PACKS = ['en', 'es', 'ja'].map(lang => ({
    lang,
    pack: JSON.parse(readFileSync(join(process.cwd(), 'public/i18n', `${lang}.json`), 'utf8')) as Record<string, unknown>,
}));

function lookup(pack: Record<string, unknown>, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('ZOSMA_CAFE_THEMES (doc 75 §2.4.1)', () => {
    it("starts with the contract's own default, the vacant café", () => {
        expect(ZOSMA_CAFE_DEFAULT_THEME).toBe(CAFE_DEFAULT_SETTINGS.theme);
        expect(ZOSMA_CAFE_THEMES[0].id).toBe(CAFE_DEFAULT_SETTINGS.theme);
    });

    it('pairs a real awning with a real cloth, once each, under an id the contract carries', () => {
        expect(new Set(ZOSMA_CAFE_THEMES.map(theme => theme.id)).size).toBe(ZOSMA_CAFE_THEMES.length);
        for (const theme of ZOSMA_CAFE_THEMES) {
            expect(CafeThemeIdSchema.safeParse(theme.id).success, theme.id).toBe(true);
            expect(CAFE_COSMETICS.find(def => def.id === theme.awning)?.slot, theme.id).toBe('awning');
            expect(CAFE_COSMETICS.find(def => def.id === theme.cloth)?.slot, theme.id).toBe('cloth');
            expect(zosmaThemePieces(theme)).toEqual([theme.awning, theme.cloth]);
        }
    });

    it('reads an id it has no row for as the default', () => {
        expect(zosmaCafeTheme('mint').id).toBe('mint');
        expect(zosmaCafeTheme('seaside').id).toBe(ZOSMA_CAFE_DEFAULT_THEME);
        expect(zosmaCafeTheme(undefined).id).toBe(ZOSMA_CAFE_DEFAULT_THEME);
        // What the room draws from it: the counter's awning and the tables' cloth.
        expect([zosmaThemeAwning('navy').id, zosmaThemeCloth('navy').id]).toEqual(['awning_navy', 'cloth_berry']);
        expect([zosmaThemeAwning('seaside').id, zosmaThemeCloth(undefined).id]).toEqual(['awning_cream_red', 'cloth_none']);
    });

    it('names each theme in every language, short enough for the sign', () => {
        for (const { lang, pack } of PACKS) {
            for (const theme of ZOSMA_CAFE_THEMES) {
                const name = lookup(pack, theme.nameKey);
                expect(typeof name, `${lang} ${theme.nameKey}`).toBe('string');
                expect(Array.from(name as string).length, `${lang} ${theme.nameKey}`).toBeLessThanOrEqual(
                    BALANCE.restaurant.run.signMaxChars,
                );
                expect(typeof lookup(pack, theme.lookKey), `${lang} ${theme.lookKey}`).toBe('string');
            }
        }
    });
});
