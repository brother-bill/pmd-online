import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import type { RenderScale } from '../../../shared/lib/canvas-text/device-pixel-canvas';
import { addPaintingFrame } from './district-painting-frame';
import { fillGradientRect } from '../../../shared/lib/rendering/gradient-fill';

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
 *   3. **Dress the margin** — `mountLetterboxBackdrop`: a mirror of
 *      the painting's own edges and corners, lit by the same night as the
 *      painting and fading into a matte, rather than raw black. A Friend
 *      Area zooms until its painting fills the view (`devicePixelFitZoom`)
 *      and needs it only past `BALANCE.zoneZoomCeiling`.
 *
 * Input needs nothing: Phaser's pointer → world goes through the same
 * camera matrix the render does, so a tap lands where it is drawn.
 */

export interface Size {
    readonly width: number;
    readonly height: number;
}

/**
 * Painting px at a painting's edges that are not part of the picture: a
 * generator's border. Halfturn's PixelLab painting (the Riven Hours) came
 * with a near-white column band 4 px wide on its left and 3 px on its
 * right, which the owner saw as "two white bars going vertically on both
 * sides of the map" (playtest 2026-11-29).
 */
export interface PaintingInset {
    readonly left?: number;
    readonly right?: number;
    readonly top?: number;
    readonly bottom?: number;
}

/** A world-px rectangle. */
export interface ViewRect extends Size {
    readonly x: number;
    readonly y: number;
}

/**
 * The part of a `map`-sized painting the camera may show: the whole map,
 * less its `inset`. The fit zoom covers the view with THIS, the camera is
 * bounded to it, and the letterbox mirrors its edges, so a border is never
 * on screen. Collision, exits and the cast's ground keep the whole map.
 */
export function paintingViewRect(map: Size, inset: PaintingInset = {}): ViewRect {
    const px = (n: number | undefined) => (Number.isFinite(n) && (n as number) > 0 ? Math.floor(n as number) : 0);
    const left = px(inset.left);
    const top = px(inset.top);
    const width = Math.max(0, map.width - left - px(inset.right));
    const height = Math.max(0, map.height - top - px(inset.bottom));
    // An inset that eats the whole painting is a typo, not a map: keep the map.
    if (width <= 0 || height <= 0) return { x: 0, y: 0, width: map.width, height: map.height };
    return { x: left, y: top, width, height };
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
 * Friend Areas: painting px on whole DEVICE px (owner, #4613 item 1: "zooming
 * out the camera a little more in these areas because the image quality is
 * poor"), and never a view past the painting (operator, 2026-11-22).
 *
 * A whole camera zoom puts a painting px on a whole number of GAME px, but
 * the canvas's backing store is the screen's device px
 * (`device-pixel-canvas.ts`), so what the eye sees is `zoom × renderScale`
 * device px per painting px. A 2560×1440 screen shows the 1920×1080 game at
 * ×1.333: zoom 4 is 5.33 device px, some columns 5 wide and some 6.
 *
 * #1681 let a Friend Area step DOWN to `BALANCE.zoneZoomFloor` for that, and
 * at 2560×1440 zoom 3 left a 480×312 painting short of the view on both axes.
 * The margin showed the dimmed mirror, unlit by the night, and flat matte
 * corners: at night the screen read as rectangles with seams (operator
 * screenshot, Volcanic Pit, 2026-11-22). So the rule is now, in order:
 *
 *   1. **Fill the view.** The zoom is never below `coverZoom`, the smallest
 *      whole zoom at which the painting covers the camera on both axes, up
 *      to `BALANCE.zoneZoomCeiling` (5). At 2560×1440 the 480×312 Volcanic
 *      Pit is drawn at 4 and fills the screen. A painting too narrow to fill
 *      the width at 5 (a 456-wide one on a phone) keeps a centred side
 *      margin, which the mirror continues, lit by the same night.
 *   2. **Then whole device px.** Among the covering zooms from the authored
 *      one down, the largest whose device px per painting px is whole on both
 *      axes (`devicePixelZoom`); a map large enough to cover at 3 still
 *      steps out to 3 on a 2560×1440 screen.
 *   3. **Else** the authored zoom, or the covering zoom when that is larger.
 */
export function coverZoom(view: Size, map: Size): number | null {
    // `!(x > 0)` also refuses NaN / undefined (a camera double with no height).
    if (!(map.width > 0 && map.height > 0 && view.width > 0 && view.height > 0)) return null;
    // A hair of slack so 1920 / 480 = 4 is not lost to float error.
    return Math.max(1, Math.ceil(view.width / map.width - 1e-9), Math.ceil(view.height / map.height - 1e-9));
}

/** Does a `map`-sized painting at `zoom` cover a `view`-sized camera on both axes? */
export function mapCoversView(view: Size, map: Size, zoom: number): boolean {
    return map.width * zoom >= view.width - 1e-6 && map.height * zoom >= view.height - 1e-6;
}

/**
 * How far a "whole" device-px step may drift across the camera, device px.
 * The renderer's backing store is snapped to whole device px, so a phone's
 * scale is rarely exact (390 CSS px at DPR 3 over a 2338-wide game is
 * 1170 / 2338): its zoom 4 is 2.0017 device px a painting px, and the whole
 * view drifts by one device px from an even 2. That is one column across
 * the screen drawn a device px wider, not a pattern; a 5.33 is one in three.
 */
export const DEVICE_PX_DRIFT = 1;

/**
 * The whole number of device px a painting px covers at `zoom` on one axis
 * of a `viewPx` game-px camera drawn at `scale` device px per game px, or
 * null when it is not whole (to within `DEVICE_PX_DRIFT` across the view).
 */
export function devicePxPerTexel(viewPx: number, scale: number, zoom: number): number | null {
    if (!(viewPx > 0 && scale > 0 && zoom > 0)) return null;
    const perTexel = zoom * scale;
    const whole = Math.round(perTexel);
    if (whole < 1) return null;
    // The view spans `viewPx / zoom` painting px; each is off by this much.
    const drift = (viewPx / zoom) * Math.abs(perTexel - whole);
    return drift <= DEVICE_PX_DRIFT + 1e-9 ? whole : null;
}

/**
 * The largest whole zoom in [`floor`, `max`] at which a painting px covers
 * the same whole number of device px on both axes, or null if none does.
 */
export function devicePixelZoom(view: Size, renderScale: RenderScale, max: number, floor: number): number | null {
    for (let zoom = Math.floor(max + 1e-9); zoom >= Math.max(1, Math.ceil(floor - 1e-9)); zoom--) {
        const x = devicePxPerTexel(view.width, renderScale.x, zoom);
        if (x !== null && x === devicePxPerTexel(view.height, renderScale.y, zoom)) return zoom;
    }
    return null;
}

/**
 * A Friend Area's base zoom (the rule above `coverZoom`): never short of the
 * view below `ceiling`, then the largest covering zoom from the authored one
 * down to `BALANCE.zoneZoomFloor` that is whole in device px, else the
 * authored zoom or the covering one, whichever is larger.
 */
export function devicePixelFitZoom(
    authoredZoom: number,
    view: Size,
    map: Size,
    renderScale: RenderScale,
    ceiling: number = BALANCE.zoneZoomCeiling,
): number {
    const cover = coverZoom(view, map);
    if (cover === null) return authoredZoom;
    if (cover > authoredZoom) return Math.min(cover, Math.max(authoredZoom, Math.floor(ceiling + 1e-9)));
    const floor = Math.max(cover, Math.min(authoredZoom, BALANCE.zoneZoomFloor));
    return devicePixelZoom(view, renderScale, authoredZoom, floor) ?? authoredZoom;
}

/**
 * The base zoom a letterboxing outdoor map takes (`DistrictScene`'s viewport
 * fit): `devicePixelFitZoom` when its descriptor asks for whole device px,
 * `letterboxFitZoom` for every other map, the plot's grounds included.
 */
export function outdoorFitZoom(
    // `DistrictDescriptor`'s two fields, structurally: that file imports this one's importers.
    descriptor: { readonly zoom: number; readonly wholeDevicePixelZoom?: boolean },
    view: Size,
    map: Size,
    renderScale: RenderScale,
): number {
    return descriptor.wholeDevicePixelZoom
        ? devicePixelFitZoom(descriptor.zoom, view, map, renderScale)
        : letterboxFitZoom(descriptor.zoom, view, map, BALANCE.outdoorFitMaxZoomBoost);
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
 * forest's margin is trees and a beach's is sand, fading into the matte — it
 * reads as the place continuing into the dark rather than a frame around it.
 *
 * The mirror is drawn at the painting's own brightness and lit by the same
 * time of day (the caller registers it, `LetterboxBackdrop.mirrors`): the
 * fade alone darkens it, from nothing at the map's edge. It used to be
 * multiplied by a fixed 0x444450, which put a step from full brightness to a
 * quarter of it on the map's edge and, at night, left the margin at its day
 * tint: the bands and seams of the operator's 2026-11-22 screenshot.
 */
export const LETTERBOX = {
    /** World px of the painting's edge mirrored into each margin. */
    bandPx: 160,
    /** The far-out colour the mirror fades into (and the camera's clear colour). */
    matte: 0x0a0c14,
    /**
     * A `'black'` margin's clear color: plain black, not the matte (owner
     * 2026-12-17, #6940: "plain black" round the Pelipper Post).
     */
    black: 0x000000,
    /** Under the painting (`DISTRICT_DEPTHS.below` is 0). */
    depth: -10,
} as const;

/** Which side of the painting a band stands on; a corner is mirrored on both axes. */
export type LetterboxSide = 'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** One mirrored band: which slice of the painting, and where its copy stands. */
export interface LetterboxBand {
    readonly side: LetterboxSide;
    /** The slice of the painting, in its own px. */
    readonly frame: { x: number; y: number; w: number; h: number };
    /** The copy's top-left corner in world px (it is drawn flipped about the map edge). */
    readonly at: { x: number; y: number };
    /** The fade overlay over the copy: world rect, in its own px. */
    readonly fade: { x: number; y: number; w: number; h: number };
    /** The fade's matte alpha at its corners (top-left, top-right, bottom-left, bottom-right): 0 against the map, 1 outside. */
    readonly alphas: readonly [number, number, number, number];
    /** Flipped left-right (a left, right or corner band) and top-bottom (a top, bottom or corner band). */
    readonly flipX: boolean;
    readonly flipY: boolean;
}

/**
 * The eight mirrored bands around a `map`-sized painting (pure, for specs):
 * each edge, and each corner mirrored on both axes so the corner continues
 * the two edge bands beside it instead of standing as a flat matte block
 * with a hard edge against them (operator, 2026-11-22). Every shared edge
 * fades the same way on both sides of it, so no seam shows at the join.
 */
export function letterboxBands(map: Size | ViewRect, bandPx: number = LETTERBOX.bandPx): LetterboxBand[] {
    const bw = Math.min(bandPx, Math.floor(map.width));
    const bh = Math.min(bandPx, Math.floor(map.height));
    if (bw <= 0 || bh <= 0) return [];
    const { width: w, height: h } = map;
    // A view rect inset from the painting's corner (`paintingViewRect`)
    // mirrors ITS edges, around it; a bare size is the painting from 0, 0.
    const ox = 'x' in map ? map.x : 0;
    const oy = 'y' in map ? map.y : 0;
    const band = (
        side: LetterboxSide, frameAt: LetterboxBand['frame'], copyAt: LetterboxBand['at'],
        alphas: LetterboxBand['alphas'], flipX: boolean, flipY: boolean,
    ): LetterboxBand => {
        const frame = { ...frameAt, x: frameAt.x + ox, y: frameAt.y + oy };
        const at = { x: copyAt.x + ox, y: copyAt.y + oy };
        return { side, frame, at, fade: { x: at.x, y: at.y, w: frame.w, h: frame.h }, alphas, flipX, flipY };
    };
    return [
        band('left', { x: 0, y: 0, w: bw, h }, { x: -bw, y: 0 }, [1, 0, 1, 0], true, false),
        band('right', { x: w - bw, y: 0, w: bw, h }, { x: w, y: 0 }, [0, 1, 0, 1], true, false),
        band('top', { x: 0, y: 0, w, h: bh }, { x: 0, y: -bh }, [1, 1, 0, 0], false, true),
        band('bottom', { x: 0, y: h - bh, w, h: bh }, { x: 0, y: h }, [0, 0, 1, 1], false, true),
        band('top-left', { x: 0, y: 0, w: bw, h: bh }, { x: -bw, y: -bh }, [1, 1, 1, 0], true, true),
        band('top-right', { x: w - bw, y: 0, w: bw, h: bh }, { x: w, y: -bh }, [1, 1, 0, 1], true, true),
        band('bottom-left', { x: 0, y: h - bh, w: bw, h: bh }, { x: -bw, y: h }, [1, 0, 1, 1], true, true),
        band('bottom-right', { x: w - bw, y: h - bh, w: bw, h: bh }, { x: w, y: h }, [0, 1, 1, 1], true, true),
    ];
}

/**
 * What fills the margin round a map smaller than the view
 * (`DistrictDescriptor.letterboxMargin`): the painting's edges mirrored and
 * faded (`'mirror'`, every outdoor map), or nothing over a plain black clear
 * color (`'black'`, an interior whose mirrored walls read as the room
 * repeating, owner 2026-12-17, #6940).
 */
export type LetterboxMargin = 'mirror' | 'black';

/** What `mountLetterboxBackdrop` put up: everything, and the mirrored copies on their own. */
export interface LetterboxBackdrop {
    readonly objects: readonly Phaser.GameObjects.GameObject[];
    /**
     * The mirrored copies of the painting. The caller registers them with the
     * time-of-day lighting as surfaces of the painting, so the margin darkens
     * with the same night as the map it continues (operator, 2026-11-22: a
     * mirror left at its day tint read as a lighter or darker strip).
     */
    readonly mirrors: readonly Phaser.GameObjects.Image[];
}

/**
 * Dress the area outside a painted map: each edge and corner band mirrored
 * outward and faded to `LETTERBOX.matte`, which also becomes the
 * camera's clear colour for anything beyond the bands. A `'black'` margin
 * mounts nothing and clears to `LETTERBOX.black`.
 *
 * Mounted under the painting and entirely OUTSIDE the view rect (the map,
 * less any `PaintingInset`, whose border the caller crops off the painting
 * with `cropToView`), so on a map that covers the camera it is never on
 * screen (and the camera culls it).
 * Returns the objects so the caller can destroy them with the visit.
 */
export function mountLetterboxBackdrop(
    scene: Phaser.Scene,
    painting: Phaser.GameObjects.Image | undefined,
    map: Size,
    /** The part of the painting the camera shows (`paintingViewRect`); the whole map by default. */
    view: ViewRect = { x: 0, y: 0, width: map.width, height: map.height },
    margin: LetterboxMargin = 'mirror',
): LetterboxBackdrop {
    const none: LetterboxBackdrop = { objects: [], mirrors: [] };
    if (margin === 'black') {
        scene.cameras.main.setBackgroundColor(LETTERBOX.black);
        return none;
    }
    scene.cameras.main.setBackgroundColor(LETTERBOX.matte);
    const texture = painting?.texture;
    if (!painting || !texture || texture.key === '__MISSING') return none;
    // The mirror slices the painting in its own px, so it needs the painting
    // drawn 1:1 over the map (every native map is; a scaled preview is not).
    if (painting.scaleX !== 1 || painting.scaleY !== 1 || painting.x !== 0 || painting.y !== 0 ||
        painting.frame.realWidth !== map.width || painting.frame.realHeight !== map.height) return none;
    const objects: Phaser.GameObjects.GameObject[] = [];
    const mirrors: Phaser.GameObjects.Image[] = [];
    const fades = scene.add.graphics().setDepth(LETTERBOX.depth + 1);
    objects.push(fades);
    const m = LETTERBOX.matte;
    for (const band of letterboxBands(view)) {
        const name = `letterbox:${band.side}:${band.frame.x},${band.frame.y},${band.frame.w},${band.frame.h}`;
        addPaintingFrame(texture, name, band.frame);
        const copy = scene.add.image(band.at.x, band.at.y, texture.key, name)
            .setOrigin(0, 0)
            .setFlip(band.flipX, band.flipY)
            .setDepth(LETTERBOX.depth);
        objects.push(copy);
        mirrors.push(copy);
        const [tl, tr, bl, br] = band.alphas;
        // Flat bands on Canvas, where Phaser's gradient fill misreads its commands.
        fillGradientRect(fades, scene, band.fade, [m, m, m, m], [tl, tr, bl, br]);
    }
    return { objects, mirrors };
}

/**
 * Crop a painting drawn 1:1 from the map's corner to the view rect, so a
 * border `paintingViewRect` left out is not drawn even where the camera
 * would show past the rect (a letterboxed screen, where the mirror stands
 * in that strip instead). A no-op for a rect that is the whole painting.
 */
export function cropToView(painting: Phaser.GameObjects.Image | undefined, map: Size, view: ViewRect): void {
    // A painting that never loaded is the stand-in's to draw (`mountMissingPainting`).
    if (!painting?.texture || painting.texture.key === '__MISSING') return;
    if (view.x === 0 && view.y === 0 && view.width === map.width && view.height === map.height) return;
    painting.setCrop(view.x, view.y, view.width, view.height);
}
