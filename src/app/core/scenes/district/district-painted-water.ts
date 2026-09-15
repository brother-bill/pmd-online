import Phaser from 'phaser';
import type { AssetService } from '../../services/asset.service';
import type { MapRect } from './district-map';
import type { MountedAnimLayer } from './district-anim-layer';
import type { PixelBuffer, WaterMaskSpec } from './district-water-mask';
import { extractWaterMask } from './district-water-mask';
import { DISTRICT_DEPTHS } from './district-plumbing';

/**
 * Making a PAINTED map's water move (doc 32 §2, W6) — the square's river.
 *
 * `district-anim-layer.ts` animates a map that SHIPS a strip: `south.json`
 * declares ten 504×144 frames of sea and the Landing plays them. The square
 * ships nothing of the sort — its river is hand-painted into
 * `feature/hub-world/5327.png` and there is no second sheet anywhere on the
 * CDN that matches it. This is the other half of the same seam: same
 * `MountedAnimLayer` contract, same `DISTRICT_DEPTHS.animLayer`, same rule
 * that a failure resolves `null` and leaves the painting alone, for a map
 * whose animation has to be derived rather than fetched.
 *
 * ## Why the water is cut from the painting
 *
 * Both CDN water sheets were composited into the square's river and looked
 * at before this was written. `feature/district/beach-waves.png` is a deep
 * royal blue (rgb 24,115,206) with horizontal foam, drawn for a shoreline
 * seen edge-on; the square's river is a saturated cyan (rgb 0,192,248) seen
 * from above, and the strip reads as a different body of water dropped into
 * the map — the far-bank shade band stops relating to it entirely.
 * `tilesets/BeachCave`'s animated secondary tiles are a muddy teal
 * (rgb 90,122,123) on a 24px grid against the square's 16px art. Neither is
 * a near miss.
 *
 * The one texture that cannot clash with the painting is the painting, so
 * `spec.tile` is a crop of the river's own surface and the animation is that
 * crop scrolling downstream. The palette matches by construction, the
 * shoreline is untouched, and the square gains no new asset to 404.
 *
 * ## What actually moves, and what must not
 *
 * The mask (`district-water-mask.ts`) is the river's LIT CORE — eroded, so
 * the painted bank, the dark water line along it and the shade band on the
 * far side all stay exactly as painted. The bridge is wood and its cast
 * shadow is desaturated, so neither is in the mask to begin with; `above`
 * re-lays that slice of the painting at `DISTRICT_DEPTHS.patch` anyway, so
 * the bridge sits over the water by DEPTH and not merely by a colour
 * threshold happening to spare it. It is the pier deck's idiom (see
 * `LandingScene.createPierDeck`), for the same reason.
 *
 * ## Two things that will silently do the wrong thing if changed
 *
 * - **`spec.tile` must be power-of-two on both axes.** A `TileSprite` on
 *   WebGL redraws its frame into a POT fill canvas (`updateTileTexture`), so
 *   a 19×191 crop would be stretched to 32×256 and every sparkle in it
 *   smeared. `SQUARE_RIVER` is 16×128 and the spec locks that.
 * - **A bitmap mask is WebGL only.** Phaser's canvas renderer no-ops
 *   `preRenderCanvas`, which would draw the whole bounding box of the river
 *   — grass included — as water. So the canvas renderer gets the still
 *   painting instead, which is the same thing reduced motion gets.
 */

/** What a painted map's moving water IS. */
export interface PaintedWaterSpec {
    /** Texture key the map is drawn from — the mask and the tile both cut from it. */
    textureKey: string;
    /** CDN-relative path of that same painting (see `readPaintingPixels`). */
    imageUrl: string;
    /** The colour window the water's lit surface sits in. */
    mask: WaterMaskSpec;
    /**
     * A seamless crop of the painting's own water, POWER-OF-TWO on both axes
     * (see the file header). Seamless means its border row and column are
     * flat water, so neither wrap cuts a sparkle in half.
     */
    tile: MapRect;
    /** Downstream, in painting px per step. */
    scroll: { dx: number; dy: number };
    /** Slices of the painting re-laid ABOVE the water — a bridge and its shadow. */
    above: readonly MapRect[];
}

export interface PaintedWaterOptions {
    /** Steps per second; each step moves the surface by `spec.scroll`. */
    fps: number;
    reducedMotion?: boolean;
    depth?: number;
    /** Depth for the `above` slices; the patch band by default. */
    aboveDepth?: number;
}

/** Texture key for a map's derived water mask. */
export function waterMaskTextureKey(mapKey: string): string {
    return `district:${mapKey}:water-mask`;
}

/** Frame name for the crop a map's water scrolls. */
export function waterTileFrameName(mapKey: string): string {
    return `district:${mapKey}:water-tile`;
}

/**
 * The painting's pixels, CORS-clean.
 *
 * Deliberately NOT `scene.textures.get(key).getSourceImage()`: Phaser loads
 * images with no `crossOrigin` attribute, so the `<img>` the map is drawn
 * from taints any canvas it is composited into and `getImageData` throws a
 * `SecurityError`. Setting `loader.crossOrigin` game-wide would fix that and
 * break the `?assets=` override (doc 30 §3.4) against any local asset server
 * that does not send CORS headers — a dev with a blank town, to save one
 * fetch. So this re-reads the art through `fetch`, which the real CDN
 * answers with `access-control-allow-origin: *`, once per page load: the
 * derived mask is cached as a texture and this is skipped on every later
 * visit to the map.
 *
 * Resolves null for anything at all going wrong. The caller's map is still
 * whole — the painting already shows still water.
 */
async function readPaintingPixels(url: string): Promise<PixelBuffer | null> {
    try {
        const response = await fetch(url, { mode: 'cors' });
        if (!response.ok) return null;
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) {
            bitmap.close();
            return null;
        }
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        return context.getImageData(0, 0, canvas.width, canvas.height);
    } catch {
        return null;
    }
}

/** The mask texture's own record of where on the map it belongs. */
interface MaskBounds {
    waterBounds: MapRect;
}

/**
 * Build (or reuse) the mask texture: white over the water, transparent
 * everywhere else, sized to the water's bounding box rather than the whole
 * painting — the square's river is 226×702 of a 944×704 map.
 *
 * The bounds ride on the texture's `customData` so a second visit can reuse
 * the cached texture without re-deriving anything, and so the cache is
 * scoped to the game's own texture manager rather than to this module.
 */
async function ensureMaskTexture(
    scene: Phaser.Scene,
    mapKey: string,
    spec: PaintedWaterSpec,
    url: string,
): Promise<{ key: string; bounds: MapRect } | null> {
    const key = waterMaskTextureKey(mapKey);
    const cached = scene.textures.exists(key) ? scene.textures.get(key) : null;
    if (cached) {
        const bounds = (cached.customData as Partial<MaskBounds>).waterBounds;
        return bounds ? { key, bounds } : null;
    }

    const pixels = await readPaintingPixels(url);
    if (!pixels || !scene.scene.isActive()) return null;
    const mask = extractWaterMask(pixels, spec.mask);
    if (!mask.bounds) {
        console.debug(`[District] ${mapKey}: no water found in the painting`);
        return null;
    }
    // Another visit may have won the race while this one was fetching.
    if (scene.textures.exists(key)) {
        const bounds = (scene.textures.get(key).customData as Partial<MaskBounds>).waterBounds;
        return bounds ? { key, bounds } : null;
    }

    const { x, y, w, h } = mask.bounds;
    const texture = scene.textures.createCanvas(key, w, h);
    if (!texture) return null;
    const context = texture.getContext();
    const image = context.createImageData(w, h);
    for (let row = 0; row < h; row++) {
        for (let column = 0; column < w; column++) {
            if (!mask.data[(y + row) * mask.width + (x + column)]) continue;
            const i = (row * w + column) * 4;
            image.data[i] = 255;
            image.data[i + 1] = 255;
            image.data[i + 2] = 255;
            image.data[i + 3] = 255;
        }
    }
    context.putImageData(image, 0, 0);
    texture.refresh();
    (texture.customData as Partial<MaskBounds>).waterBounds = mask.bounds;
    return { key, bounds: mask.bounds };
}

/**
 * Put a painted map's water on screen and start it moving.
 *
 * Resolves null — leaving the river exactly as painted — when the art is
 * unreadable, when the renderer cannot mask, when the player opted out of
 * motion, or when the scene went away mid-fetch. That is the whole error
 * policy: this is scenery over a painting that is already complete, and the
 * still river is the honest frame 0, the same way the Landing's beach has
 * its sea's frame 0 composited into it.
 */
export async function mountPaintedWater(
    scene: Phaser.Scene,
    assets: AssetService,
    mapKey: string,
    spec: PaintedWaterSpec,
    opts: PaintedWaterOptions,
): Promise<MountedAnimLayer | null> {
    // The painting IS frame 0 here — there is no separate still to hold, so
    // the opt-out is "do not build the layer" rather than "build it stopped",
    // which is also the only reading under which the reduced-motion square
    // and the untouched painting are the same pixels.
    if (opts.reducedMotion) return null;
    if (scene.game.renderer.type !== Phaser.WEBGL) {
        console.debug(`[District] ${mapKey}: no bitmap masks on the canvas renderer`);
        return null;
    }
    const painting = scene.textures.exists(spec.textureKey)
        ? scene.textures.get(spec.textureKey)
        : null;
    if (!painting || painting.key === '__MISSING') return null;

    const mask = await ensureMaskTexture(
        scene,
        mapKey,
        spec,
        assets.getAssetUrl(spec.imageUrl),
    );
    if (!mask || !scene.scene.isActive()) return null;

    const frame = waterTileFrameName(mapKey);
    if (!painting.has(frame)) {
        const { x, y, w, h } = spec.tile;
        painting.add(frame, 0, x, y, w, h);
    }

    const water = scene.add
        .tileSprite(
            mask.bounds.x,
            mask.bounds.y,
            mask.bounds.w,
            mask.bounds.h,
            spec.textureKey,
            frame,
        )
        .setOrigin(0, 0)
        .setDepth(opts.depth ?? DISTRICT_DEPTHS.animLayer);
    // `sceneSprites` matches on the name as well as the texture, and a
    // TileSprite's own `texture` is an internal fill canvas — this is the
    // handle an e2e probe asks for the river by.
    water.setName(`${mapKey}:water`);

    const maskImage = scene.make
        .image({ x: mask.bounds.x, y: mask.bounds.y, key: mask.key, add: false })
        .setOrigin(0, 0);
    const bitmapMask = maskImage.createBitmapMask();
    water.setMask(bitmapMask);

    const above = spec.above.map((rect, index) => {
        const name = `${frame}-above-${index}`;
        if (!painting.has(name)) painting.add(name, 0, rect.x, rect.y, rect.w, rect.h);
        return scene.add
            .image(rect.x, rect.y, spec.textureKey, name)
            .setOrigin(0, 0)
            .setDepth(opts.aboveDepth ?? DISTRICT_DEPTHS.patch)
            .setName(`${mapKey}:water-above-${index}`);
    });

    // Whole pixels, on the map's own clock. A per-frame drift would be
    // sub-pixel at 60Hz and the camera's fixed ×4 zoom would shimmer it;
    // stepping one painting pixel at a time is what the art is drawn in.
    const timer = scene.time.addEvent({
        delay: Math.max(1, Math.round(1000 / opts.fps)),
        loop: true,
        callback: () => {
            water.tilePositionX = wrap(water.tilePositionX + spec.scroll.dx, spec.tile.w);
            water.tilePositionY = wrap(water.tilePositionY + spec.scroll.dy, spec.tile.h);
        },
    });

    return {
        sprite: water,
        destroy: () => {
            timer.remove();
            water.clearMask();
            bitmapMask.destroy();
            maskImage.destroy();
            water.destroy();
            for (const image of above) image.destroy();
        },
    };
}

/** Positive modulo — a river flowing north scrolls by a negative step. */
function wrap(value: number, period: number): number {
    return ((value % period) + period) % period;
}
