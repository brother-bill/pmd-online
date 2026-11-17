import type Phaser from 'phaser';
import { addPaintingFrame } from './district-painting-frame';

/**
 * Outdoor maps smaller than the camera (owner, 2026-10-21).
 *
 * "For some home maps there is a black bar on the right of the screen" — and
 * the fishing area south of the square had it before #2257 fitted its zoom.
 * Fifty of the homes are native friend-area paintings 360–552 px wide drawn
 * at zoom 4, so a 1920 px camera wants 480 world px and a phone's 2338 px
 * wants 585: most of them come up short on one axis on some screen.
 *
 * Phaser's own bounds clamp (`BaseCamera.clampX`) answers a span shorter
 * than the view by pinning the map's LEFT (and top) edge to the view's, so
 * every px of the shortfall lands on the right (and bottom). This file is
 * the three things that replace that:
 *
 *   1. **Zoom a little, and only a little** — `letterboxFitZoom`: the
 *      smallest WHOLE zoom that covers the view, capped at
 *      `BALANCE.outdoorFitMaxZoomBoost` times the authored one. Whole,
 *      because a fractional zoom draws some texels 4 screen px wide and some
 *      5, and that pattern crawls across the art as the camera moves.
 *   2. **Otherwise centre** — `centreShortBounds`: on an axis the map does
 *      not fill, the clamp holds it in the middle of the view, on a whole
 *      screen px, so the margin is split evenly and nothing scrolls.
 *   3. **Dress the margin** — `mountLetterboxBackdrop`: a dimmed mirror of
 *      the painting's own edge, fading into a matte, rather than raw black.
 *
 * Input needs nothing: Phaser's pointer → world goes through the same
 * camera matrix the render does, so a tap lands where it is drawn.
 */

export interface Size {
    readonly width: number;
    readonly height: number;
}

/**
 * The base zoom for a map of `map` world px in a `view` px camera.
 *
 * The smallest whole zoom, never below the authored one, at which the map
 * covers the view on BOTH axes — but never past `maxBoost` times the
 * authored zoom. When the cap stops short of covering, the zoom still takes
 * the largest whole step under it (a narrower margin is a better margin)
 * and `centreShortBounds` centres what is left; a zoom-3 camp has no whole
 * step under 3.75, so it only ever centres.
 */
export function letterboxFitZoom(authoredZoom: number, view: Size, map: Size, maxBoost: number): number {
    // `!(x > 0)` also refuses NaN / undefined (a camera double with no height).
    if (!(map.width > 0 && map.height > 0 && view.width > 0 && view.height > 0)) return authoredZoom;
    const cover = Math.max(
        authoredZoom,
        Math.ceil(view.width / map.width),
        Math.ceil(view.height / map.height),
    );
    // A hair of slack so 4 × 1.25 = 5 is not lost to float error.
    const ceiling = Math.max(authoredZoom, Math.floor(authoredZoom * maxBoost + 1e-9));
    return Math.min(cover, ceiling);
}

/**
 * Phaser's camera clamp on one axis, except that a bounds span shorter than
 * the view is CENTRED in it instead of pinned to its start.
 *
 * `viewPx` is the camera's size on that axis in screen px. Phaser's scroll
 * is offset by the zoom's origin: a world point `p` draws at screen
 * `viewPx / 2 + zoom × (p − scroll − viewPx / 2)`. The centred scroll puts
 * the bounds' start at a WHOLE screen px (`margin`), so an odd shortfall
 * leaves the extra px on the far side rather than drawing the map on a
 * half pixel.
 */
export function centredClamp(
    scroll: number,
    boundsStart: number,
    boundsSize: number,
    viewPx: number,
    zoom: number,
): number {
    if (!(zoom > 0) || !Number.isFinite(zoom)) return scroll;
    const display = viewPx / zoom;
    // Phaser's own range: the scroll at which the view's start meets the bounds' start…
    const min = boundsStart + (display - viewPx) / 2;
    if (boundsSize >= display) {
        // …through the scroll at which the view's end meets the bounds' end.
        return Math.min(Math.max(scroll, min), min + boundsSize - display);
    }
    const margin = Math.floor((viewPx - boundsSize * zoom) / 2);
    return boundsStart + (viewPx / 2 - margin) / zoom - viewPx / 2;
}

/** The slice of a Phaser camera `centreShortBounds` reads and patches. */
export interface ClampingCamera {
    width: number;
    height: number;
    zoomX: number;
    zoomY: number;
    clampX(x: number): number;
    clampY(y: number): number;
}

/** Kept ON the camera: a module flag would speak for every game in the worker. */
const CENTRED = Symbol('pmd.centredBounds');

interface PatchedCamera extends ClampingCamera {
    [CENTRED]?: true;
    /** Phaser's bounds rectangle — read in place: `getBounds()` allocates a copy. */
    _bounds?: { x: number; y: number; width: number; height: number };
}

/**
 * Replace this camera's bounds clamp with `centredClamp` on both axes.
 * Idempotent. Every scroll Phaser clamps — the follow's lerp each frame,
 * `centerOn`, `setScroll` — goes through `clampX` / `clampY`, so a story
 * camera panning about a small map stays centred on the short axis too.
 */
export function centreShortBounds(camera: ClampingCamera): void {
    const patched = camera as PatchedCamera;
    if (patched[CENTRED]) return;
    patched[CENTRED] = true;
    patched.clampX = (x: number) => {
        const b = patched._bounds;
        return b ? centredClamp(x, b.x, b.width, patched.width, patched.zoomX) : x;
    };
    patched.clampY = (y: number) => {
        const b = patched._bounds;
        return b ? centredClamp(y, b.y, b.height, patched.height, patched.zoomY) : y;
    };
}

/** Has `centreShortBounds` been installed on this camera? */
export function hasCentredBounds(camera: ClampingCamera): boolean {
    return !!(camera as PatchedCamera)[CENTRED];
}

/**
 * The letterbox backdrop's look. The mirror is the painting's own edge, so a
 * forest's margin is dim trees and a beach's is dim sand — it reads as the
 * place continuing into the dark rather than a frame around it.
 */
export const LETTERBOX = {
    /** World px of the painting's edge mirrored into each margin. */
    bandPx: 160,
    /** Multiplied into the mirror: about a quarter of the painting's brightness. */
    tint: 0x444450,
    /** The far-out colour the mirror fades into (and the camera's clear colour). */
    matte: 0x0a0c14,
    /** Under the painting (`DISTRICT_DEPTHS.below` is 0). */
    depth: -10,
} as const;

/** One mirrored band: which slice of the painting, and where its copy stands. */
export interface LetterboxBand {
    readonly side: 'left' | 'right' | 'top' | 'bottom';
    /** The slice of the painting, in its own px. */
    readonly frame: { x: number; y: number; w: number; h: number };
    /** The copy's top-left corner in world px (it is drawn flipped about the map edge). */
    readonly at: { x: number; y: number };
    /** The fade overlay over the copy: world rect plus which edge is fully matte. */
    readonly fade: { x: number; y: number; w: number; h: number };
}

/** The four mirrored bands around a `map`-sized painting (pure, for specs). */
export function letterboxBands(map: Size, bandPx: number = LETTERBOX.bandPx): LetterboxBand[] {
    const bw = Math.min(bandPx, Math.floor(map.width));
    const bh = Math.min(bandPx, Math.floor(map.height));
    if (bw <= 0 || bh <= 0) return [];
    const { width: w, height: h } = map;
    return [
        { side: 'left', frame: { x: 0, y: 0, w: bw, h }, at: { x: -bw, y: 0 }, fade: { x: -bw, y: 0, w: bw, h } },
        { side: 'right', frame: { x: w - bw, y: 0, w: bw, h }, at: { x: w, y: 0 }, fade: { x: w, y: 0, w: bw, h } },
        { side: 'top', frame: { x: 0, y: 0, w, h: bh }, at: { x: 0, y: -bh }, fade: { x: 0, y: -bh, w, h: bh } },
        { side: 'bottom', frame: { x: 0, y: h - bh, w, h: bh }, at: { x: 0, y: h }, fade: { x: 0, y: h, w, h: bh } },
    ];
}

/**
 * Dress the area outside a painted map: each edge band mirrored outward,
 * dimmed, and faded to `LETTERBOX.matte`, which also becomes the camera's
 * clear colour for the corners and anything beyond the bands.
 *
 * Mounted under the painting and entirely OUTSIDE the map rect, so on a map
 * that covers the camera it is never on screen (and the camera culls it).
 * Returns the objects so the caller can destroy them with the visit.
 */
export function mountLetterboxBackdrop(
    scene: Phaser.Scene,
    painting: Phaser.GameObjects.Image | undefined,
    map: Size,
): Phaser.GameObjects.GameObject[] {
    scene.cameras.main.setBackgroundColor(LETTERBOX.matte);
    const texture = painting?.texture;
    if (!painting || !texture || texture.key === '__MISSING') return [];
    // The mirror slices the painting in its own px, so it needs the painting
    // drawn 1:1 over the map (every native map is; a scaled preview is not).
    if (painting.scaleX !== 1 || painting.scaleY !== 1 || painting.x !== 0 || painting.y !== 0 ||
        painting.frame.realWidth !== map.width || painting.frame.realHeight !== map.height) return [];
    const made: Phaser.GameObjects.GameObject[] = [];
    const fades = scene.add.graphics().setDepth(LETTERBOX.depth + 1);
    made.push(fades);
    const m = LETTERBOX.matte;
    for (const band of letterboxBands(map)) {
        const name = `letterbox:${band.side}:${band.frame.x},${band.frame.y},${band.frame.w},${band.frame.h}`;
        addPaintingFrame(texture, name, band.frame);
        const horizontal = band.side === 'left' || band.side === 'right';
        const copy = scene.add.image(band.at.x, band.at.y, texture.key, name)
            .setOrigin(0, 0)
            .setFlip(horizontal, !horizontal)
            .setTint(LETTERBOX.tint)
            .setDepth(LETTERBOX.depth);
        made.push(copy);
        // Alpha 0 against the map, 1 at the band's outer edge.
        const [tl, tr, bl, br] =
            band.side === 'left' ? [1, 0, 1, 0]
                : band.side === 'right' ? [0, 1, 0, 1]
                    : band.side === 'top' ? [1, 1, 0, 0]
                        : [0, 0, 1, 1];
        fades.fillGradientStyle(m, m, m, m, tl, tr, bl, br);
        fades.fillRect(band.fade.x, band.fade.y, band.fade.w, band.fade.h);
    }
    return made;
}
