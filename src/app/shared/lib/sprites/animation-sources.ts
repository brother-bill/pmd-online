import { dollAnimationsOf } from '../../config/substitute-art';
import type { AnimationMetadata, PokemonManifest } from '../../types/sprite-manifest';
import { drawnVariantId, type SpriteVariant } from './sprite-variant';
import { SUBSTITUTE_SPRITE_ID, SUBSTITUTE_VARIANT_ID } from './substitute-doll';

/** Where one animation of a drawn sprite comes from: its manifest entry, and the folder its files are in. */
export interface AnimationSource {
    readonly meta: AnimationMetadata;
    readonly dir: string;
}

/**
 * Every animation sprite `id` can play as `variantId`, the coat `want` drew,
 * each with the folder of the sheet that draws it: its own; else, for a look
 * drawn with only some animations, the coat it would wear without the look;
 * else the Substitute doll's, for the few the doll plays (`dollAnimationsOf`,
 * which almost every sprite has none of, and then nothing more is fetched).
 * `PokemonSpriteManager` borrows the same way in 2D. It lives here and not
 * with the 3D loader that calls it because the 3D chunks' size is capped.
 */
export async function animationSources(
    id: string,
    manifest: PokemonManifest,
    variantId: string,
    want: SpriteVariant,
    fetchJson: (rel: string) => Promise<unknown>,
): Promise<Record<string, AnimationSource>> {
    const sources: Record<string, AnimationSource> = {};
    const names = dollAnimationsOf(id);
    if (names.length > 0) {
        // A doll that does not load leaves the sprite with what it has.
        const doll = (await fetchJson(`sprites/${SUBSTITUTE_SPRITE_ID}/manifest.json`).catch(() => undefined)) as PokemonManifest | undefined;
        const sheets = doll?.variants[SUBSTITUTE_VARIANT_ID]?.animations ?? {};
        for (const name of names) {
            if (sheets[name]) sources[name] = { meta: sheets[name], dir: `sprites/${SUBSTITUTE_SPRITE_ID}/${SUBSTITUTE_VARIANT_ID}/` };
        }
    }
    const usualId = (want.look && drawnVariantId(manifest, { ...want, look: undefined })) || variantId;
    for (const key of [usualId, variantId]) {
        const { animations, metadata } = manifest.variants[key];
        for (const [name, meta] of Object.entries(animations)) sources[name] = { meta, dir: `sprites/${id}/${metadata?.path ?? key}/` };
    }
    return sources;
}
