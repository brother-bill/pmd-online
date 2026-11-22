import type Phaser from 'phaser';
import type { LightingFrame, LightingSprite, LightingSurfaceDraw } from '../../shared/lib/lighting/lighting.types';

/** A world-px rectangle. */
export interface TimeOfDayRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** One draw of the time-of-day layer: a lit surface's day draw, or the night twin over it. */
export interface TimeOfDayDraw {
    /** `day` is the surface as registered; `night` the dusk bake or authored night drawn over it. */
    readonly kind: 'day' | 'night';
    /** True for the map's own painting (and its twin); false for a backdrop mirror or a prop. */
    readonly painting: boolean;
    readonly texture: string;
    readonly frame: string;
    /** Where it draws, world px (origin, scale and flip applied; rotation is not, and no map art rotates). */
    readonly rect: TimeOfDayRect;
    readonly visible: boolean;
    readonly alpha: number;
    readonly depth: number;
}

export interface TimeOfDayObservation {
    readonly scene: string;
    /** The camera's zoom, story multiplier included. */
    readonly zoom: number;
    /** What the main camera showed on its last frame, world px (`worldView`). */
    readonly view: TimeOfDayRect;
    /** The camera's bounds (the map), or null when it has none. */
    readonly bounds: TimeOfDayRect | null;
    /** The hour on screen, or null where the scene has no outdoor lighting. */
    readonly lighting: Pick<LightingFrame, 'tint' | 'duskMix' | 'nightStrength'> | null;
    readonly draws: readonly TimeOfDayDraw[];
    /**
     * The rect every visible draw of the PAINTING covers (their intersection),
     * or null when no painting is lit. The day draw and its night twin are
     * one layer, so this is the painting's own rect when they agree.
     */
    readonly paintingRect: TimeOfDayRect | null;
    /** The view lies inside the camera's bounds (no frame shows past the map). */
    readonly viewInsideBounds: boolean;
    /**
     * The view is covered by lit draws alone: the painting and, where a
     * margin shows (a painting too narrow for `BALANCE.zoneZoomCeiling`), the
     * mirror continuing it. Each surface counts only where its day draw and
     * night twin overlap, so a twin at other bounds than its day draw leaves
     * a hole. True means the time of day covers the whole view as one even
     * layer, with no band, seam or corner left out of it.
     */
    readonly coversView: boolean;
}

type DistrictLike = Phaser.Scene & {
    worldArt?: { below?: Phaser.GameObjects.Image };
    timeOfDayDraws?(): LightingSurfaceDraw[];
    outdoorLightingFrame?(): LightingFrame;
};

/** Half a screen px at zoom 1: a rect edge this close to the view's counts as meeting it. */
const EPSILON = 0.5;

function rectOf(sprite: LightingSprite | Phaser.GameObjects.Image): TimeOfDayRect {
    const width = Math.abs(sprite.displayWidth);
    const height = Math.abs(sprite.displayHeight);
    return { x: sprite.x - sprite.originX * width, y: sprite.y - sprite.originY * height, width, height };
}

function drawOf(sprite: LightingSprite | Phaser.GameObjects.Image, kind: 'day' | 'night', painting: boolean): TimeOfDayDraw {
    return {
        kind, painting, texture: sprite.texture.key, frame: String(sprite.frame.name), rect: rectOf(sprite),
        visible: sprite.visible, alpha: sprite.alpha, depth: sprite.depth,
    };
}

/** Does `outer` contain `inner`, to within `EPSILON`? */
export function rectContains(outer: TimeOfDayRect, inner: TimeOfDayRect): boolean {
    return inner.x >= outer.x - EPSILON && inner.y >= outer.y - EPSILON
        && inner.x + inner.width <= outer.x + outer.width + EPSILON
        && inner.y + inner.height <= outer.y + outer.height + EPSILON;
}

function intersect(rects: readonly TimeOfDayRect[]): TimeOfDayRect | null {
    if (!rects.length) return null;
    const left = Math.max(...rects.map(r => r.x));
    const top = Math.max(...rects.map(r => r.y));
    const right = Math.min(...rects.map(r => r.x + r.width));
    const bottom = Math.min(...rects.map(r => r.y + r.height));
    return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** Is `view` covered by the union of `rects`? Exact for axis-aligned rects (coordinate compression). */
export function rectsCover(rects: readonly TimeOfDayRect[], view: TimeOfDayRect): boolean {
    if (!(view.width > 0 && view.height > 0)) return true;
    const right = view.x + view.width;
    const bottom = view.y + view.height;
    const cuts = (lo: number, hi: number, edges: number[]): number[] =>
        [...new Set([lo, hi, ...edges.filter(e => e > lo && e < hi)])].sort((a, b) => a - b);
    const xs = cuts(view.x, right, rects.flatMap(r => [r.x, r.x + r.width]));
    const ys = cuts(view.y, bottom, rects.flatMap(r => [r.y, r.y + r.height]));
    for (let i = 0; i + 1 < xs.length; i++) {
        // A sliver under half a px is float, not a hole.
        if (xs[i + 1] - xs[i] < EPSILON) continue;
        const cx = (xs[i] + xs[i + 1]) / 2;
        for (let j = 0; j + 1 < ys.length; j++) {
            if (ys[j + 1] - ys[j] < EPSILON) continue;
            const cy = (ys[j] + ys[j + 1]) / 2;
            if (!rects.some(r => cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height)) return false;
        }
    }
    return true;
}

/**
 * The time-of-day layer of the live outdoor scene, copied out
 * (`__pmdTestApi.timeOfDayLayer`): the camera's view and bounds, and every lit
 * surface's day draw and night twin with the world rect each draws in. A
 * spec asserts `coversView` (operator, 2026-11-22: Volcanic Pit at 2560×1440
 * drew its night as rectangles, a lit band over the map and unlit strips and
 * matte corners past it). Reads only; null on a scene with no lit surface
 * reader.
 */
export function observeTimeOfDay(scene: Phaser.Scene | undefined): TimeOfDayObservation | null {
    const district = scene as DistrictLike | undefined;
    if (!district?.timeOfDayDraws || !district.scene.isActive()) return null;
    const camera = district.cameras.main;
    const view = camera.worldView;
    const below = district.worldArt?.below;
    const draws: TimeOfDayDraw[] = [];
    const lit: TimeOfDayRect[] = [];
    for (const { day, night } of district.timeOfDayDraws()) {
        const painting = day === below;
        const pair = [drawOf(day, 'day', painting), ...(night ? [drawOf(night, 'night', painting)] : [])];
        draws.push(...pair);
        if (!day.visible) continue;
        const shared = intersect(pair.filter(draw => draw.visible).map(draw => draw.rect));
        if (shared) lit.push(shared);
    }
    const bounds = camera.useBounds ? camera.getBounds() : null;
    const viewRect = { x: view.x, y: view.y, width: view.width, height: view.height };
    const paintingRect = intersect(draws.filter(draw => draw.painting && draw.visible).map(draw => draw.rect));
    const frame = district.outdoorLightingFrame?.();
    return {
        scene: district.scene.key,
        zoom: camera.zoom,
        view: viewRect,
        bounds: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null,
        lighting: frame ? { tint: frame.tint, duskMix: frame.duskMix, nightStrength: frame.nightStrength } : null,
        draws,
        paintingRect,
        viewInsideBounds: bounds ? rectContains(bounds, viewRect) : true,
        coversView: paintingRect !== null && rectsCover(lit, viewRect),
    };
}
