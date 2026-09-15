import type Phaser from 'phaser';
import { PORTRAIT_FALLBACK_EMOTION } from '../../config/emote-registry';

/**
 * Getting a SpriteCollab portrait into a Phaser texture (doc 23 §11.1).
 *
 * `PortraitLoaderService` is built for Angular surfaces — it hands back blob
 * URLs for `<img>` — so a canvas bubble needs this one extra step: resolve
 * the species' variant, pick an emotion the variant actually lists, and
 * queue the file through the SCENE's loader so the texture lands in the
 * scene's own registry and is evicted with it.
 *
 * Every failure path returns null rather than throwing. A species with no
 * portrait manifest, an emotion the variant lacks, a 404, a scene torn down
 * mid-load — all of them mean "the glyph bubble stands", which is already
 * on screen by the time this resolves (`EmoteStage.performPortrait`).
 */

/** The slice of `PortraitLoaderService` this needs. */
export interface PortraitSource {
    getTraitsForVariant(
        pokemonId: string,
        variantId?: string,
    ): Promise<{ variantId: string; variant: { path: string; traits: string[] } | null }>;
    buildImageUrl(
        pokemonId: string,
        variant: { path: string; traits: string[] },
        trait: string,
    ): string;
}

/** Texture key for one portrait — namespaced so nothing else can collide. */
export function emotePortraitKey(spriteId: string, emotion: string): string {
    return `emote-portrait-${spriteId}-${emotion}`;
}

/**
 * Load `emotion` for `spriteId` into the scene, returning its texture key.
 *
 * Degrades to `Normal` when the variant does not list the emotion — the
 * sixteen standard ones are 53-55/55 in the sample, but "near-universal" is
 * not "universal", and a species missing `Teary-Eyed` should still react.
 */
export async function loadEmotePortrait(
    scene: Phaser.Scene,
    portraits: PortraitSource,
    spriteId: string,
    emotion: string,
): Promise<string | null> {
    try {
        const { variant } = await portraits.getTraitsForVariant(spriteId);
        if (!variant) return null;
        const traits = variant.traits ?? [];
        // The row's emotion, else Normal, else whatever this species does
        // have — a portrait of the wrong feeling beats no portrait at all.
        const trait =
            (traits.includes(emotion) && emotion) ||
            (traits.includes(PORTRAIT_FALLBACK_EMOTION) && PORTRAIT_FALLBACK_EMOTION) ||
            traits[0];
        if (!trait) return null;

        const key = emotePortraitKey(spriteId, trait);
        if (scene.textures?.exists(key)) return key;
        const url = portraits.buildImageUrl(spriteId, variant, trait);
        if (!url) return null;

        return await new Promise<string | null>(resolve => {
            // A scene torn down between the await above and here has no
            // loader left to queue on; bail rather than throw into it.
            if (!scene.load || !scene.sys?.isActive?.()) {
                resolve(null);
                return;
            }
            let settled = false;
            const finish = (value: string | null) => {
                if (settled) return;
                settled = true;
                resolve(value);
            };
            scene.load.image(key, url);
            scene.load.once(`filecomplete-image-${key}`, () => finish(key));
            // `loaderror` is per-loader, not per-file, so it is checked
            // against the key: another file's 404 must not cancel ours.
            scene.load.once('loaderror', (file: { key?: string }) => {
                if (file?.key === key) finish(null);
            });
            // Belt and braces — a loader that never fires either event (a
            // scene stopped mid-queue) would otherwise leave this pending.
            scene.load.once('complete', () => finish(scene.textures?.exists(key) ? key : null));
            scene.load.start();
        });
    } catch {
        return null;
    }
}
