import type { PortraitManifest, PortraitVariant } from './portrait-manifest';

/** The face a static species portrait shows: a manifest variant and one of its traits. */
export interface StaticPortraitPick {
    variant: PortraitVariant;
    trait: string;
}

/**
 * The game's rule for a static species portrait, given its manifest and the
 * variant keys `portraitVariantsFor` asked for (best first): the first key
 * the manifest has with at least one trait, and that variant's `Normal`
 * face, else its first. Null when no asked-for variant has a face.
 *
 * Pure, so `loadSpeciesArt` in the game and the site build's portrait
 * snapshot (`scripts/generate-site-portraits.ts`) pick the same file.
 */
export function pickStaticPortrait(
    manifest: PortraitManifest,
    variants: readonly string[],
): StaticPortraitPick | null {
    const variant = variants
        // The CDN keys variants '0001/0001'; the loader also accepts '0001_0001'.
        .map(key => manifest.variants[key] ?? manifest.variants[key.split('/').join('_')])
        .find((found): found is PortraitVariant => (found?.traits?.length ?? 0) > 0);
    if (!variant) return null;
    const trait = variant.traits.find(t => t.toLowerCase() === 'normal') ?? variant.traits[0];
    return { variant, trait };
}

/**
 * A portrait file's path in the asset tree, relative to its base:
 * `portraits/<dex4>/<variant.path>/<Trait>.png`. The loader's cache key and
 * request path, and the path the site snapshot records.
 */
export function portraitAssetPath(pokemonId: string, variant: Pick<PortraitVariant, 'path'>, trait: string): string {
    return `portraits/${pokemonId.padStart(4, '0')}/${variant.path}/${encodeURIComponent(trait)}.png`;
}
