import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PORTRAIT_FALLBACK_EMOTION } from '../../../../shared/config/emotes/emote-registry';
import { pickCoatVariant } from '../../../../shared/lib/portraits/portrait-face';
import type { PortraitCoat } from '../../../../shared/lib/portraits/portrait-face';
import type { PortraitManifest } from '../../../../shared/lib/portraits/portrait-loader.service';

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
 * mid-load — all of them mean "the glyph bubble stands": the emote shows
 * its glyph instead, and only the glyph (`EmoteStage.performPortrait`).
 */

/** The slice of `PortraitLoaderService` this needs. */
export interface PortraitSource {
    getManifest(pokemonId: string): Promise<PortraitManifest | null>;
    buildImageUrl(
        pokemonId: string,
        variant: { path: string; traits: string[] },
        trait: string,
    ): string;
}

/** A SpriteCollab portrait's side, in source px. */
export const EMOTE_PORTRAIT_SOURCE_PX = 40;

/**
 * The portrait's side in world px under a camera that draws one world px
 * as `devicePxPerWorldPx` device px (zoom x render scale).
 *
 * At its old 40 world px a portrait drew one SOURCE pixel per world px, so
 * one source pixel took `devicePxPerWorldPx` device px. This draws it at
 * `BALANCE.emotePortraitScale` of that (owner 2026-11-06: "a bit smaller"),
 * snapped to the nearest whole or half device pixel per source pixel, so
 * the nearest-sampled art keeps a regular pixel grid: never a blur, and a
 * half step at worst alternates 1 and 2 device px the way a 1.5x scale
 * always does. It never goes under one device pixel per source pixel (a
 * camera drawing a world px at under 1.25 device px holds exactly one)
 * rather than shed rows of the face, and a camera drawing a world px
 * under one device px, which samples the
 * art down already, keeps the old 40 world px. A camera that cannot say
 * gets the plain target, rounded to whole world px.
 */
export function emotePortraitWorldPx(devicePxPerWorldPx: number): number {
    const source = EMOTE_PORTRAIT_SOURCE_PX;
    if (!Number.isFinite(devicePxPerWorldPx) || devicePxPerWorldPx <= 0) {
        return Math.round(source * BALANCE.emotePortraitScale);
    }
    if (devicePxPerWorldPx < 1) return source;
    const devicePerSource = Math.max(1, Math.round(devicePxPerWorldPx * BALANCE.emotePortraitScale * 2) / 2);
    return (source * Math.min(devicePerSource, devicePxPerWorldPx)) / devicePxPerWorldPx;
}

/** The bubble icon for a loaded portrait (`SpeechBubbleOptions.icon`). */
export function emotePortraitIcon(key: string): { key: string; sizeWorldPx: (devicePxPerWorldPx: number) => number } {
    return { key, sizeWorldPx: emotePortraitWorldPx };
}

/**
 * Texture key for one portrait — namespaced so nothing else can collide, and
 * keyed on the coat's variant as well, so a shiny's face and the plain
 * one's never share a texture.
 */
export function emotePortraitKey(spriteId: string, emotion: string, variantId = '0000'): string {
    const coat = variantId === '0000' ? '' : `-${variantId.split('/').join('_')}`;
    return `emote-portrait-${spriteId}${coat}-${emotion}`;
}

/**
 * Which face a portrait emote shows for a species that lists `traits`: the
 * row's emotion, else Normal, else whatever this species does have — a
 * portrait of the wrong feeling beats no portrait at all. The bubble over
 * the head and the Wares counter's preview both read it, so the shop shows
 * the very face the emote will.
 */
export function emotePortraitTrait(traits: readonly string[], emotion: string): string | null {
    if (traits.includes(emotion)) return emotion;
    if (traits.includes(PORTRAIT_FALLBACK_EMOTION)) return PORTRAIT_FALLBACK_EMOTION;
    return traits[0] ?? null;
}

/**
 * Load `emotion` for `spriteId` in the speaker's own `coat` into the scene,
 * returning its texture key.
 *
 * The coat is the one the speaker's sprite is drawn in (`portraitCoatOf`):
 * a shiny leader's bubble is its shiny face, the same face the Wares
 * counter's preview showed (owner 2026-12-10: no plain face for a shiny).
 * Only a species with no such recolor falls back to the base coat
 * (`pickCoatVariant`).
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
    coat?: PortraitCoat,
): Promise<string | null> {
    try {
        const manifest = await portraits.getManifest(spriteId);
        const picked = manifest ? pickCoatVariant(manifest, coat) : null;
        if (!picked) return null;
        const { variant, variantId } = picked;
        const trait = emotePortraitTrait(variant.traits ?? [], emotion);
        if (!trait) return null;

        const key = emotePortraitKey(spriteId, trait, variantId);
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
