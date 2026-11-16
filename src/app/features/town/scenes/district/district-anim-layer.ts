import Phaser from 'phaser';
import type { AssetService } from '../../../../core/services/asset.service';
import type { DistrictAnimLayer } from './district-map';
import { animLayerPlacement } from './district-map';
import { DISTRICT_DEPTHS } from './district-plumbing';

/**
 * The strip a painted map animates (doc 32 §2/§4, H3) — the Landing's sea.
 *
 * A PMDO ground map can carry a second sheet drawn at a `TexLoc` offset over
 * a region of the painting; `rsground-to-tiled.py` writes it into the map's
 * `animLayers` property and `district-map.ts` parses it (H1). This is the
 * first consumer: `south.json` declares one 504×1440 sheet, ten 504×144
 * frames, over the bottom band of the beach — which is why the Landing is
 * the only map in town with real water in it.
 *
 * ## Where a frame is drawn
 *
 * `region` is the band of the MAP the strip covers; `texOffset` is what PMDO
 * adds to a map coordinate to get the texture coordinate inside the sheet. So
 * the sheet's own (0,0) lands at map `(-dx, -dy)`, and that — not the region
 * — is where a frame's top-left goes. For the Landing the two coincide
 * (`region (0,432)` + `texOffset (0,-432)` = the sheet origin), which is the
 * identity case and needs no crop; a future layer whose frame is bigger than
 * its region would, and `animLayerPlacement` says so rather than drawing a
 * strip that silently overhangs.
 *
 * ## Why the painting is not already enough
 *
 * `feature/district/south.png` has frame 0 composited into the same band, so
 * the map is complete without this: an unreachable CDN, a reduced-motion
 * player and a scene that shuts down mid-load all end with still water rather
 * than a hole. Nothing here throws for that reason — it is scenery on a path
 * that is already running (the `SheetLoaderService` contract).
 */

/** Texture key for a map's animated strip. */
export function animLayerTextureKey(mapKey: string, layer: DistrictAnimLayer): string {
    return `district:${mapKey}:${layer.name}`;
}

/**
 * One mounted strip, so a scene can take its water down with it.
 *
 * Also the contract `district-painted-water.ts` mounts the square's river
 * through — same depth band, same "resolve null and leave the painting
 * alone" policy, with a cached atlas derived from the painting.
 */
export interface MountedAnimLayer {
    sprite: Phaser.GameObjects.Sprite | Phaser.GameObjects.TileSprite;
    destroy(): void;
}

export interface MountedSpriteAnimLayer extends MountedAnimLayer { sprite: Phaser.GameObjects.Sprite }

/**
 * Load a layer's sheet and put it on screen, below the player.
 *
 * Resolves null when the art is unavailable or the scene went away mid-load;
 * the painting underneath already shows frame 0, so the map is still whole.
 * Under the reduced-motion opt-out (doc 30 A6 §5) the strip holds frame 0 —
 * the SAME frame the painting has composited, so the sea is exactly as still
 * as it is when the sheet never arrives.
 */
export async function mountAnimLayer(
    scene: Phaser.Scene,
    assets: AssetService,
    mapKey: string,
    layer: DistrictAnimLayer,
    opts: { fps: number; reducedMotion?: boolean; depth?: number; isCurrent?: () => boolean; signal?: AbortSignal },
): Promise<MountedSpriteAnimLayer | null> {
    const isCurrent = () => !opts.signal?.aborted && scene.scene.isActive() && (opts.isCurrent?.() ?? true);
    if (!isCurrent()) return null;

    const placement = animLayerPlacement(layer);
    const { frameWidth, frameHeight, frames } = placement;
    const [sheetWidth, sheetHeight] = layer.sheetSize ?? [0, 0];
    // Reject before Phaser slices the sheet: even frame 0 may not exist.
    // One diagnostic per rejected mount, including all placement problems.
    const fits = [frameWidth, frameHeight, frames, sheetWidth, sheetHeight]
        .every(value => Number.isSafeInteger(value) && value > 0)
        && sheetWidth === frameWidth && sheetHeight >= frameHeight * frames;
    if (!fits || placement.warnings.length) {
        console.warn(`[District] ${mapKey}: animLayer '${layer.name}' skipped: ` +
            (!fits ? 'frames do not fit the sheet. ' : '') + placement.warnings.join('; '));
        return null;
    }

    const texture = animLayerTextureKey(mapKey, layer);
    if (!scene.textures.exists(texture)) {
        const loaded = await new Promise<boolean>(resolve => {
            let settled = false;
            const settle = (success: boolean) => {
                if (settled) return;
                settled = true;
                scene.load.off(Phaser.Loader.Events.COMPLETE, onComplete);
                scene.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
                scene.events.off(Phaser.Scenes.Events.SHUTDOWN, onCancel);
                scene.events.off(Phaser.Scenes.Events.DESTROY, onCancel);
                opts.signal?.removeEventListener('abort', onCancel);
                resolve(success);
            };
            const onComplete = () => settle(true);
            const onError = (file?: { key?: string }) => {
                // Keep listening when another file in the shared loader fails.
                if (file?.key === texture) settle(false);
            };
            const onCancel = () => settle(false);
            scene.load.on(Phaser.Loader.Events.COMPLETE, onComplete);
            scene.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
            scene.events.on(Phaser.Scenes.Events.SHUTDOWN, onCancel);
            scene.events.on(Phaser.Scenes.Events.DESTROY, onCancel);
            opts.signal?.addEventListener('abort', onCancel);
            if (!isCurrent()) { settle(false); return; }
            // Only our subscriptions belong to this mount. Cancellation must
            // neither stop the shared loader nor remove its shared texture.
            try {
                scene.load.spritesheet(texture, assets.getAssetUrl(layer.image), {
                    frameWidth: placement.frameWidth,
                    frameHeight: placement.frameHeight,
                });
                scene.load.start();
            } catch {
                settle(false);
            }
        });
        if (!loaded || !scene.textures.exists(texture) || !scene.scene.isActive()) {
            if (!loaded) console.debug(`[District] ${mapKey}: no art for '${layer.name}'`);
            return null;
        }
    }

    if (!isCurrent()) return null;

    // A stale CDN/cache entry can disagree with the declared dimensions.
    // Never ask Phaser to generate or play an animation with missing frames.
    const sheet = scene.textures.get(texture);
    if (!Array.from({ length: frames }, (_, frame) => frame).every(frame => sheet.has(String(frame)))) {
        console.warn(`[District] ${mapKey}: animLayer '${layer.name}' skipped: missing sheet frames`);
        return null;
    }

    const sprite = scene.add
        .sprite(placement.x, placement.y, texture, 0)
        .setOrigin(0, 0)
        .setDepth(opts.depth ?? DISTRICT_DEPTHS.animLayer);

    if (!opts.reducedMotion && placement.frames > 1) {
        const animKey = `${texture}@${opts.fps}`;
        if (!scene.anims.exists(animKey)) {
            scene.anims.create({
                key: animKey,
                frames: scene.anims.generateFrameNumbers(texture, {
                    start: 0,
                    end: placement.frames - 1,
                }),
                frameRate: opts.fps,
                repeat: -1,
            });
        }
        sprite.play(animKey);
    }

    return {
        sprite,
        destroy: () => sprite.destroy(),
    };
}
