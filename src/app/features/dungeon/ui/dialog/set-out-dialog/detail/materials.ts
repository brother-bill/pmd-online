import type { ThemeTag } from '../../../../../../shared/config/dungeon-registry';
import { itemNameLang, itemNameText } from '../../../../../../shared/lib/items/item-name';
import { haulPoolByBand, type HaulBand } from '../../../../../../shared/lib/material-haul/material-haul';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';

/**
 * The detail pane's Materials section, resolved (owner 2026-12-23, doc 69 §4
 * [P]): the crafting materials a clear of the place can bring home, by how
 * often. Every word is decided here, so the component only lays it out.
 *
 * The list IS the haul's own pool (`haulPoolByBand`, what `haulFor` rolls
 * from), never a second table. It names what can drop, not the odds of it.
 */

export interface GateMaterial {
    readonly itemId: string;
    readonly name: string;
    /** `'en'` where the page's language shows the English name (WCAG 3.1.2), else null. */
    readonly lang: 'en' | null;
}

export interface GateMaterialBand {
    readonly band: HaulBand;
    readonly label: string;
    readonly materials: readonly GateMaterial[];
}

export interface GateMaterials {
    readonly heading: string;
    /** How many materials there are, each counted once. */
    readonly count: number;
    /** The count in words, for a screen reader ("4 materials"). */
    readonly countLabel: string;
    /** Most common first; a band with nothing in it is left out. */
    readonly bands: readonly GateMaterialBand[];
}

const BAND_KEY: Readonly<Record<HaulBand, string>> = {
    common: 'set_out.materials.band.common',
    uncommon: 'set_out.materials.band.uncommon',
    rare: 'set_out.materials.band.rare',
};

/** The section for a place with these theme tags, or null when a clear of it brings home nothing. */
export function gateMaterials(t: GateTranslate, lang: string, themeTags: readonly ThemeTag[]): GateMaterials | null {
    const bands = haulPoolByBand(themeTags).map(({ band, itemIds }) => ({
        band,
        label: t(BAND_KEY[band]),
        materials: itemIds.map(itemId => ({
            itemId,
            name: itemNameText(itemId, t),
            lang: itemNameLang(itemId, lang),
        })),
    }));
    const count = bands.reduce((sum, { materials }) => sum + materials.length, 0);
    if (count === 0) return null;
    return {
        heading: t('set_out.materials.heading'),
        count,
        countLabel: count === 1 ? t('set_out.materials.count_one') : t('set_out.materials.count_many', { count }),
        bands,
    };
}
