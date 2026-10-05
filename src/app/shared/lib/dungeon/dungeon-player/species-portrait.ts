import { getPMDSpriteInfo } from '../../pokemon-data';
import type { PortraitLoaderService } from './portrait-loader.service';

/** The slice of `PortraitLoaderService` a static species portrait needs. */
export type SpeciesPortraitSource = Pick<
    PortraitLoaderService,
    'getTraitsForVariant' | 'preloadTraits' | 'buildImageUrl'
>;

/**
 * One static portrait for a species, as an `<img>` URL: the default variant's
 * `Normal` face (else its first), decoded before the URL is handed back so
 * the picture never pops in half-drawn. Best-effort — a species with no
 * manifest, an empty variant or a failed fetch is `null`, and the caller keeps
 * its placeholder. The loader caches and dedupes, so asking twice is cheap.
 */
export async function loadSpeciesPortraitUrl(
    portraits: SpeciesPortraitSource,
    species: string,
): Promise<string | null> {
    try {
        const id = getPMDSpriteInfo(species).spriteId;
        const { variant } = await portraits.getTraitsForVariant(id);
        if (!variant || variant.traits.length === 0) return null;
        const trait = variant.traits.find(t => t.toLowerCase() === 'normal') ?? variant.traits[0];
        await portraits.preloadTraits(id, variant, [trait]);
        return portraits.buildImageUrl(id, variant, trait);
    } catch {
        return null;
    }
}
