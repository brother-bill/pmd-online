import { getPMDSpriteInfo, portraitVariantsFor } from '../pokemon-data';
import type { ArrivedFormName } from '../pokemon-data';
import { loadPmdDex } from '../pokemon-data/pmd-generations';
import type { PortraitLoaderService } from './portrait-loader.service';
import { pickStaticPortrait } from './portrait-pick';

/** The slice of `PortraitLoaderService` a static species portrait needs. */
export type SpeciesPortraitSource = Pick<
    PortraitLoaderService,
    'getManifest' | 'preloadTraits' | 'buildImageUrl'
>;

/** What the portrait shows beyond the species: the coat, and the form it arrived as. */
export interface SpeciesPortraitOptions {
    shiny?: boolean;
    /**
     * The form it arrived as from another game (`arrivedAs` on a roster
     * entry or a traveller): its SpriteCollab form when there is one
     * (`arrivedFormVariant`), else the species' own portrait.
     */
    arrivedAs?: ArrivedFormName | null;
}

/**
 * What art a species has, as the player is told it (owner, 2026-10-20):
 *
 *  - `full`: a portrait and overworld sprites;
 *  - `portrait-only`: a portrait, but no sprites yet, so dungeons and town
 *    draw it as the Substitute (`getPMDSpriteInfo`, sprite-coverage.ts);
 *  - `none`: neither.
 *
 * Sprites with no portrait is no state at all: every sprited species has a
 * portrait set on the CDN, so the likelier cause is a manifest fetch that
 * failed, and that is no reason to tell the player the art is missing.
 */
export type SpeciesArtStatus = 'full' | 'portrait-only' | 'none';

/** One species' portrait URL (null: the caller's "?") and its art status. */
export interface SpeciesArt {
    url: string | null;
    status: SpeciesArtStatus | null;
}

/** The status from the two facts it is made of (see `SpeciesArtStatus`). */
export function speciesArtStatus(hasSprites: boolean, hasPortrait: boolean): SpeciesArtStatus | null {
    if (hasPortrait) return hasSprites ? 'full' : 'portrait-only';
    return hasSprites ? null : 'none';
}

/** The `speciesArt.*` line for a status. */
export function speciesArtKey(status: SpeciesArtStatus): string {
    switch (status) {
        case 'full':
            return 'speciesArt.full';
        case 'portrait-only':
            return 'speciesArt.portraitOnly';
        default:
            return 'speciesArt.none';
    }
}

/**
 * One static portrait for a species, as an `<img>` URL: its forme's variant
 * (`portraitVariantsFor`: Squawkabilly-Blue is portraits/0931/0001/, an
 * Unown that arrived as Unown-B is portraits/0201/0001/, and a shiny
 * prefers 0001/0001), its `Normal` face (else its first), decoded
 * before the URL is handed back so the picture never pops in half-drawn.
 *
 * Found by DEX NUMBER, whatever the sprites: a species with no overworld
 * sprites still has its own portrait (931 was shown as SpriteCollab's
 * placeholder Bulbasaur, 2026-10-20). Best-effort: an unknown species, no
 * manifest, neither the forme's nor the base variant, or a failed fetch is
 * `null`, and the caller keeps its "?" placeholder. Never the Substitute's
 * own portrait (0000), which is a Bulbasaur labelled NORMAL. The loader
 * caches and dedupes, so asking twice is cheap.
 */
export async function loadSpeciesPortraitUrl(
    portraits: SpeciesPortraitSource,
    species: string,
    options: SpeciesPortraitOptions = {},
): Promise<string | null> {
    return (await loadSpeciesArt(portraits, species, options)).url;
}

/** `loadSpeciesPortraitUrl` and the art status the same lookup answers. */
export async function loadSpeciesArt(
    portraits: SpeciesPortraitSource,
    species: string,
    options: SpeciesPortraitOptions = {},
): Promise<SpeciesArt> {
    // The species lookups read the Pokémon dex, a chunk of its own (PMD-04).
    // This helper also runs in front of the front door (the title screen's
    // sign-in dialog shows the account's avatar), so it waits for the dex
    // instead of reading it early; a failed fetch is a "?" like any other.
    try {
        await loadPmdDex();
    } catch {
        return { url: null, status: null };
    }
    const url = await portraitUrl(portraits, species, options);
    return { url, status: speciesArtStatus(getPMDSpriteInfo(species).hasSprite, url !== null) };
}

async function portraitUrl(
    portraits: SpeciesPortraitSource,
    species: string,
    options: SpeciesPortraitOptions,
): Promise<string | null> {
    const wanted = portraitVariantsFor(species, options);
    if (!wanted) return null;
    try {
        const manifest = await portraits.getManifest(wanted.dexId);
        if (!manifest) return null;
        const pick = pickStaticPortrait(manifest, wanted.variants);
        if (!pick) return null;
        const { variant, trait } = pick;
        await portraits.preloadTraits(wanted.dexId, variant, [trait]);
        return portraits.buildImageUrl(wanted.dexId, variant, trait);
    } catch {
        return null;
    }
}
