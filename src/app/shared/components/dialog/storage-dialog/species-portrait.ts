import type { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { getPMDSpriteInfo } from '../../../lib/pokemon-data';

/** The portrait every Pokémon without art falls back to (Substitute). */
const FALLBACK_PORTRAIT_ID = '0000';

/**
 * One species' portrait URL for the storage dialog's Pokémon panes,
 * best-effort, in the team dialog's pattern. A species the dex does not know
 * already resolves to the Substitute sprite id; a species whose portrait set
 * is missing falls back to the Substitute's own (`0000`). Null is "no art at
 * all", which the panes show as a "?" placeholder. Never throws.
 */
export async function speciesPortraitUrl(
    portraits: PortraitLoaderService,
    species: string,
): Promise<string | null> {
    const id = getPMDSpriteInfo(species).spriteId;
    return (
        (await portraitUrl(portraits, id)) ??
        (id === FALLBACK_PORTRAIT_ID ? null : await portraitUrl(portraits, FALLBACK_PORTRAIT_ID))
    );
}

async function portraitUrl(portraits: PortraitLoaderService, id: string): Promise<string | null> {
    try {
        const { variant } = await portraits.getTraitsForVariant(id);
        if (!variant || variant.traits.length === 0) return null;
        const trait = variant.traits.find(t => t.toLowerCase() === 'normal') ?? variant.traits[0];
        await portraits.preloadTraits(id, variant, [trait]);
        return portraits.buildImageUrl(id, variant, trait);
    } catch {
        return null;
    }
}
