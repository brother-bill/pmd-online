import { CAFE_DEFAULT_SETTINGS } from '@singularity/pmd-contracts';
import { CAFE_NAME_DEFAULT_KEY } from '../lib/kitchen/cafe-sign';
import { CAFE_COSMETICS, type CafeCosmeticDef } from './restaurant-quests.config';

/**
 * The Zosma café's themes (#4189, doc 75 §2.4.1): a named pair of the café's
 * own cosmetics (`CAFE_COSMETICS`, an awning and a tablecloth) and the name
 * a café in that theme shows when its head chef has none of their own.
 *
 * The contract carries only the id (`CafeThemeIdSchema`, a pattern), so the
 * pairs and the wording live here, client-side. `classic` is the contract's
 * own default (`CAFE_DEFAULT_SETTINGS.theme`): the vacant café, Spinda's,
 * which every head chef may pick. Every other theme is offered only to a head
 * chef who owns both of its pieces (`ownsCafeCosmetic`), so the awnings keep
 * their price. Ids the relay sends that this table lacks read as `classic`.
 *
 * Every key is written out (no template), so `validate:story-keys` and
 * `i18n-keys.spec.ts` see each one.
 */
export interface ZosmaCafeThemeDef {
    id: string;
    /** A `CAFE_COSMETICS` awning row. */
    awning: string;
    /** A `CAFE_COSMETICS` cloth row. */
    cloth: string;
    /** The café's name in this theme when its head chef sends none of their own. */
    nameKey: string;
    /** What the theme looks like, in words: the picker's second line (never colour alone). */
    lookKey: string;
}

export const ZOSMA_CAFE_DEFAULT_THEME = CAFE_DEFAULT_SETTINGS.theme;

export const ZOSMA_CAFE_THEMES: readonly ZosmaCafeThemeDef[] = [
    {
        id: ZOSMA_CAFE_DEFAULT_THEME,
        awning: 'awning_cream_red',
        cloth: 'cloth_none',
        nameKey: CAFE_NAME_DEFAULT_KEY,
        lookKey: 'story.zosma.cafe.theme.classic.look',
    },
    {
        id: 'check',
        awning: 'awning_cream_red',
        cloth: 'cloth_check',
        nameKey: 'story.zosma.cafe.theme.check.name',
        lookKey: 'story.zosma.cafe.theme.check.look',
    },
    {
        id: 'mint',
        awning: 'awning_mint',
        cloth: 'cloth_plain',
        nameKey: 'story.zosma.cafe.theme.mint.name',
        lookKey: 'story.zosma.cafe.theme.mint.look',
    },
    {
        id: 'navy',
        awning: 'awning_navy',
        cloth: 'cloth_berry',
        nameKey: 'story.zosma.cafe.theme.navy.name',
        lookKey: 'story.zosma.cafe.theme.navy.look',
    },
];

/** The theme `id` names, or the default one for an id this build has no row for. */
export function zosmaCafeTheme(id: string | undefined): ZosmaCafeThemeDef {
    return ZOSMA_CAFE_THEMES.find(theme => theme.id === id) ?? ZOSMA_CAFE_THEMES[0];
}

/** The pieces a theme is made of, as `CAFE_COSMETICS` rows: what a head chef must own to pick it. */
export function zosmaThemePieces(theme: ZosmaCafeThemeDef): readonly string[] {
    return [theme.awning, theme.cloth].filter(id => CAFE_COSMETICS.some(def => def.id === id));
}

function piece(id: string): CafeCosmeticDef {
    return CAFE_COSMETICS.find(def => def.id === id) ?? CAFE_COSMETICS[0];
}

/** The awning a theme hangs over the café's counter; an id this build lacks reads as the default theme's. */
export function zosmaThemeAwning(id: string | undefined): CafeCosmeticDef {
    return piece(zosmaCafeTheme(id).awning);
}

/** The cloth a theme lays on the café's tables. */
export function zosmaThemeCloth(id: string | undefined): CafeCosmeticDef {
    return piece(zosmaCafeTheme(id).cloth);
}
