import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import { RENDER_SCALE_CHANGED } from '../../../shared/lib/canvas-text/device-pixel-canvas';
import { committedZoneMaps, terrainMapJson, zoneMapJson } from '../../../../testing/home-zone-maps';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { zoneDescriptor } from './zone-descriptor';
import { FRIEND_AREA_SCREENS, screenGame } from '../../../../testing/friend-area-screens';
import {
    DEVICE_PX_DRIFT,
    LETTERBOX,
    centreShortBounds,
    centredClamp,
    coverZoom,
    devicePixelFitZoom,
    devicePixelZoom,
    devicePxPerTexel,
    hasCentredBounds,
    letterboxBands,
    letterboxFitZoom,
    mapCoversView,
    mountLetterboxBackdrop,
    outdoorFitZoom,
} from './district-letterbox';
import { installDistrictViewportFit } from './district-plumbing';

/**
 * Small outdoor maps (owner, 2026-10-21: "a black bar on the right of the
 * screen" on some homes). The camera sizes are the two ends of the range
 * the game has: 1920×1080 on any 16:9 or taller window, and wider as the
 * viewport widens (`gameWidthForViewport`) — a touch device by its long side
 * over its short, so 844×390 and 390×844 both give 2338×1080, and a desktop
 * window that shape the same.
 */
const DESKTOP = { width: 1920, height: 1080 };
const PHONE = { width: 2338, height: 1080 };
const BOOST = BALANCE.outdoorFitMaxZoomBoost;

/** Phaser 4's own `BaseCamera.clampX`, verbatim, for the wide-span parity check. */
function phaserClamp(scroll: number, start: number, size: number, viewPx: number, zoom: number): number {
    const dw = viewPx / zoom;
    const bx = start + (dw - viewPx) / 2;
    const bw = Math.max(bx, bx + size - dw);
    return scroll < bx ? bx : scroll > bw ? bw : scroll;
}

/** Where the bounds' start lands on screen at `scroll` (Phaser's origin-centred zoom). */
function screenOf(point: number, scroll: number, viewPx: number, zoom: number): number {
    return viewPx / 2 + zoom * (point - scroll - viewPx / 2);
}

/** The letterbox a map gets on one axis once the camera is clamped there. */
function margins(size: number, viewPx: number, zoom: number): { before: number; after: number } {
    const scroll = centredClamp(0, 0, size, viewPx, zoom);
    const before = Math.max(0, screenOf(0, scroll, viewPx, zoom));
    const after = Math.max(0, viewPx - screenOf(size, scroll, viewPx, zoom));
    return { before, after };
}

describe('letterboxFitZoom — zoom a whole step, at most 25%', () => {
    it.each([
        { why: 'covers already', map: { width: 480, height: 336 }, view: DESKTOP, zoom: 4 },
        { why: 'a 456-wide home steps to 5', map: { width: 456, height: 312 }, view: DESKTOP, zoom: 5 },
        { why: 'too short: 240 × 4 < 1080', map: { width: 480, height: 240 }, view: DESKTOP, zoom: 5 },
        { why: '360 wide wants 6: capped at 5, the rest is centred', map: { width: 360, height: 312 }, view: DESKTOP, zoom: 5 },
        { why: 'a phone: 480 × 5 covers 2338', map: { width: 480, height: 336 }, view: PHONE, zoom: 5 },
        { why: 'a phone: 456 wants 6, capped at 5', map: { width: 456, height: 336 }, view: PHONE, zoom: 5 },
    ])('zoom-4 home, $why', ({ map, view, zoom }) => {
        expect(letterboxFitZoom(4, view, map, BOOST)).toBe(zoom);
    });

    it('a zoom-3 camp has no whole step within 25% and only ever centres', () => {
        expect(letterboxFitZoom(3, DESKTOP, { width: 408, height: 672 }, BOOST)).toBe(3);
        expect(letterboxFitZoom(3, PHONE, { width: 504, height: 552 }, BOOST)).toBe(3);
    });

    it('never goes below the authored zoom, and survives a degenerate size', () => {
        expect(letterboxFitZoom(4, { width: 100, height: 100 }, { width: 480, height: 336 }, BOOST)).toBe(4);
        expect(letterboxFitZoom(4, DESKTOP, { width: 0, height: 0 }, BOOST)).toBe(4);
        expect(letterboxFitZoom(4, { width: 0, height: 0 }, { width: 456, height: 312 }, BOOST)).toBe(4);
    });
});

describe('centredClamp — a short span is centred, a long one clamps like Phaser', () => {
    it.each([3, 4, 5])('a map wider than the view at zoom %i clamps exactly like Phaser', zoom => {
        for (const scroll of [-500, -1, 0, 37.25, 120, 9999]) {
            expect(centredClamp(scroll, 0, 944, 1920, zoom)).toBe(phaserClamp(scroll, 0, 944, 1920, zoom));
        }
    });

    it('Phaser itself pins a short map to the view start — the bar on the right', () => {
        const scroll = phaserClamp(0, 0, 456, 1920, 4);
        expect(screenOf(0, scroll, 1920, 4)).toBe(0);
        expect(1920 - screenOf(456, scroll, 1920, 4)).toBe(96);
    });

    it('a short map lands in the middle, on a whole screen px, whatever the scroll asked for', () => {
        for (const ask of [-300, 0, 55.5, 4000]) {
            const scroll = centredClamp(ask, 0, 456, 1920, 4);
            expect(screenOf(0, scroll, 1920, 4)).toBe(48);
            expect(screenOf(456, scroll, 1920, 4)).toBe(1920 - 48);
        }
        // An odd shortfall: the spare px goes on the far side, never a half px.
        const odd = margins(457, 1920, 4);
        expect(odd).toEqual({ before: 46, after: 46 });
        const odd3 = margins(408, 1921, 3);
        expect(odd3.before).toBeCloseTo(348, 9);
        expect(odd3.after).toBeCloseTo(349, 9);
    });

    it('respects a bounds start other than 0', () => {
        const scroll = centredClamp(0, 100, 456, 1920, 4);
        expect(screenOf(100, scroll, 1920, 4)).toBe(48);
    });

    it('passes a scroll through untouched at a nonsense zoom', () => {
        expect(centredClamp(12, 0, 100, 1920, 0)).toBe(12);
        expect(centredClamp(12, 0, 100, 1920, Number.NaN)).toBe(12);
    });
});

describe('every base camp and Friend Area map, at both camera sizes: a margin is split evenly', () => {
    const size = (json: { width: number; height: number; tilewidth: number; tileheight: number }) =>
        ({ width: json.width * json.tilewidth, height: json.height * json.tileheight });
    const rows = [
        ...TERRAINS.map(t => ({ id: t.id as string, zoom: t.descriptor.zoom, map: size(terrainMapJson(t.id)) })),
        ...committedZoneMaps().map(slug => ({
            id: slug,
            zoom: zoneDescriptor(ZONE_REGISTRY.find(row => row.slug === slug)!).zoom,
            map: size(zoneMapJson(slug)),
        })),
    ];

    it('reads every map (7 base camps and the Friend Areas)', () => {
        expect(rows.length).toBe(TERRAINS.length + committedZoneMaps().length);
        expect(rows.length).toBeGreaterThan(50);
    });

    for (const [name, view] of [['desktop 1920', DESKTOP], ['phone 2338', PHONE]] as const) {
        it(`${name}: whole zoom within 25%, no one-sided bar`, () => {
            for (const row of rows) {
                const zoom = letterboxFitZoom(row.zoom, view, row.map, BOOST);
                expect(Number.isInteger(zoom), row.id).toBe(true);
                expect(zoom / row.zoom, row.id).toBeLessThanOrEqual(BOOST + 1e-9);
                const x = margins(row.map.width, view.width, zoom);
                const y = margins(row.map.height, view.height, zoom);
                expect(Math.abs(x.before - x.after), row.id).toBeLessThanOrEqual(1);
                expect(Math.abs(y.before - y.after), row.id).toBeLessThanOrEqual(1);
                // Covering maps get no margin at all.
                if (row.map.width * zoom >= view.width) expect(x.before + x.after, row.id).toBeCloseTo(0, 6);
            }
        });
    }

    it('the homes the owner saw a bar on now fill a desktop screen', () => {
        // 456-wide paintings: 96 px of bar at zoom 4 before; zoom 5 covers.
        for (const id of ['sky-blue-plains', 'dragon-cave', 'jungle', 'wild-plains'] as const) {
            const row = rows.find(r => r.id === id)!;
            const zoom = letterboxFitZoom(row.zoom, DESKTOP, row.map, BOOST);
            expect(zoom, id).toBe(5);
            expect(row.map.width * zoom, id).toBeGreaterThanOrEqual(DESKTOP.width);
        }
    });
});

describe('centreShortBounds — the patch on a live camera', () => {
    function camera(width = 1920, zoom = 4) {
        return {
            width, height: 1080, zoomX: zoom, zoomY: zoom,
            _bounds: { x: 0, y: 0, width: 456, height: 240 },
            clampX: vi.fn((x: number) => x),
            clampY: vi.fn((y: number) => y),
        };
    }

    it('centres both short axes and is idempotent', () => {
        const cam = camera();
        centreShortBounds(cam);
        const clampX = cam.clampX;
        centreShortBounds(cam);
        expect(cam.clampX).toBe(clampX);
        expect(hasCentredBounds(cam)).toBe(true);
        expect(screenOf(0, cam.clampX(0), 1920, 4)).toBe(48);
        expect(screenOf(0, cam.clampY(0), 1080, 4)).toBe(60);
    });

    it('reads the camera live, so a resize or a story zoom re-centres', () => {
        const cam = camera();
        centreShortBounds(cam);
        cam.width = 2338;
        expect(screenOf(0, cam.clampX(0), 2338, 4)).toBe(257);
        cam.zoomX = 5;
        expect(screenOf(0, cam.clampX(0), 2338, 5)).toBe(29);
    });
});

describe('installDistrictViewportFit with a letterbox fit', () => {
    it('hands the fit the camera height too, and re-fits on resize', () => {
        const listeners = new Set<() => void>();
        const camera = { width: 1920, height: 1080, zoom: 4, setZoom: vi.fn((z: number) => { camera.zoom = z; }) };
        const scene = { cameras: { main: camera }, scale: {
            on: (_e: string, fn: () => void) => listeners.add(fn),
            off: (_e: string, fn: () => void) => listeners.delete(fn),
        } };
        const map = { width: 480, height: 240 };
        const changed = vi.fn();
        const release = installDistrictViewportFit(scene as never, 4, map.width, changed,
            view => letterboxFitZoom(4, view, map, BOOST));
        // 480 × 4 covers 1920, but 240 × 4 is short of 1080.
        expect(camera.zoom).toBe(5);
        expect(changed).toHaveBeenLastCalledWith(5);
        release();
        expect(listeners.size).toBe(0);
    });
});

describe('letterbox backdrop', () => {
    it('mirrors a band of each edge and each corner just outside the map', () => {
        const bands = letterboxBands({ width: 456, height: 312 });
        expect(bands.map(b => b.side)).toEqual(
            ['left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right']);
        const [left, right, top, bottom, topLeft, topRight, bottomLeft, bottomRight] = bands;
        expect(left.frame).toEqual({ x: 0, y: 0, w: LETTERBOX.bandPx, h: 312 });
        expect(left.at).toEqual({ x: -LETTERBOX.bandPx, y: 0 });
        expect(right.frame.x + right.frame.w).toBe(456);
        expect(right.at).toEqual({ x: 456, y: 0 });
        expect(top.at.y + top.frame.h).toBe(0);
        expect(bottom.at.y).toBe(312);
        // The corners sit diagonally off the map's corners, flipped both ways.
        expect(topLeft.at).toEqual({ x: -LETTERBOX.bandPx, y: -LETTERBOX.bandPx });
        expect(topRight.at).toEqual({ x: 456, y: -LETTERBOX.bandPx });
        expect(bottomLeft.at).toEqual({ x: -LETTERBOX.bandPx, y: 312 });
        expect(bottomRight.at).toEqual({ x: 456, y: 312 });
        for (const corner of [topLeft, topRight, bottomLeft, bottomRight]) {
            expect([corner.flipX, corner.flipY], corner.side).toEqual([true, true]);
        }
        // Never wider than the painting it slices.
        expect(letterboxBands({ width: 100, height: 80 })[0].frame.w).toBe(100);
        expect(letterboxBands({ width: 0, height: 80 })).toEqual([]);
    });

    it('the eight bands tile the ring around the map with no gap and no overlap', () => {
        const map = { width: 456, height: 312 };
        const b = LETTERBOX.bandPx;
        const bands = letterboxBands(map);
        const area = bands.reduce((sum, band) => sum + band.frame.w * band.frame.h, 0);
        expect(area).toBe((map.width + 2 * b) * (map.height + 2 * b) - map.width * map.height);
        for (const band of bands) {
            // Each copy is the slice it mirrors, placed outside the map.
            expect(band.fade).toEqual({ x: band.at.x, y: band.at.y, w: band.frame.w, h: band.frame.h });
            const inside = band.at.x >= 0 && band.at.x + band.frame.w <= map.width
                && band.at.y >= 0 && band.at.y + band.frame.h <= map.height;
            expect(inside, band.side).toBe(false);
        }
    });

    it('a shared edge fades the same on both sides, so a corner never stands as a hard-edged block', () => {
        const bands = new Map(letterboxBands({ width: 456, height: 312 }).map(band => [band.side, band]));
        const a = (side: string) => bands.get(side as never)!.alphas;
        // [top-left, top-right, bottom-left, bottom-right]; 0 against the map, 1 at the outer edge.
        expect(a('left')).toEqual([1, 0, 1, 0]);
        expect(a('top')).toEqual([1, 1, 0, 0]);
        // Top-left corner: its bottom edge is the left band's top edge, its right edge the top band's left edge.
        expect([a('top-left')[2], a('top-left')[3]]).toEqual([a('left')[0], a('left')[1]]);
        expect([a('top-left')[1], a('top-left')[3]]).toEqual([a('top')[0], a('top')[2]]);
        // Top-right corner against the right band and the top band.
        expect([a('top-right')[2], a('top-right')[3]]).toEqual([a('right')[0], a('right')[1]]);
        expect([a('top-right')[0], a('top-right')[2]]).toEqual([a('top')[1], a('top')[3]]);
        // Bottom-left corner against the left band and the bottom band.
        expect([a('bottom-left')[0], a('bottom-left')[1]]).toEqual([a('left')[2], a('left')[3]]);
        expect([a('bottom-left')[1], a('bottom-left')[3]]).toEqual([a('bottom')[0], a('bottom')[2]]);
        // Bottom-right corner against the right band and the bottom band.
        expect([a('bottom-right')[0], a('bottom-right')[1]]).toEqual([a('right')[2], a('right')[3]]);
        expect([a('bottom-right')[0], a('bottom-right')[2]]).toEqual([a('bottom')[1], a('bottom')[3]]);
        // Only the corner touching the map is clear.
        expect(a('top-left')).toEqual([1, 1, 1, 0]);
        expect(a('bottom-right')).toEqual([0, 1, 1, 1]);
    });

    function fakeScene() {
        const made: Record<string, unknown>[] = [];
        const chain = () => {
            const o: Record<string, unknown> = {};
            for (const m of ['setOrigin', 'setFlip', 'setTint', 'setDepth', 'fillGradientStyle', 'fillRect']) {
                o[m] = vi.fn(() => o);
            }
            made.push(o);
            return o;
        };
        const setBackgroundColor = vi.fn();
        return {
            made, setBackgroundColor,
            scene: { cameras: { main: { setBackgroundColor } }, add: { graphics: chain, image: vi.fn(chain) } },
        };
    }

    it('dresses a 1:1 painting: eight mirrors at its own brightness and a fade, under the map, the mirrors handed back for the lighting', () => {
        const { scene, made, setBackgroundColor } = fakeScene();
        const texture = { key: 'plot-x-below', has: vi.fn(() => false), add: vi.fn(), firstFrame: '__BASE' };
        const painting = { texture, scaleX: 1, scaleY: 1, x: 0, y: 0, frame: { realWidth: 456, realHeight: 312 } };
        const backdrop = mountLetterboxBackdrop(scene as never, painting as never, { width: 456, height: 312 });
        expect(setBackgroundColor).toHaveBeenCalledWith(LETTERBOX.matte);
        expect(backdrop.objects).toHaveLength(9);
        expect(backdrop.mirrors).toHaveLength(8);
        expect(backdrop.mirrors).toEqual(made.slice(1));
        expect(texture.add).toHaveBeenCalledTimes(8);
        expect(scene.add.image).toHaveBeenCalledTimes(8);
        for (const image of made.slice(1)) {
            // No fixed dimming: the fade darkens it from nothing at the map's
            // edge, and the lighting gives it the painting's night.
            expect(image['setTint']).not.toHaveBeenCalled();
            expect(image['setDepth']).toHaveBeenCalledWith(LETTERBOX.depth);
        }
        expect(made[0]['fillRect']).toHaveBeenCalledTimes(8);
    });

    it('only sets the matte when the painting is not drawn 1:1 over the map', () => {
        const { scene } = fakeScene();
        const texture = { key: 'square', has: vi.fn(), add: vi.fn() };
        const painting = { texture, scaleX: 0.5, scaleY: 0.5, x: 0, y: 0, frame: { realWidth: 1888, realHeight: 1408 } };
        expect(mountLetterboxBackdrop(scene as never, painting as never, { width: 944, height: 704 })).toEqual({ objects: [], mirrors: [] });
        expect(mountLetterboxBackdrop(scene as never, undefined, { width: 944, height: 704 })).toEqual({ objects: [], mirrors: [] });
        expect(texture.add).not.toHaveBeenCalled();
    });

    it('a black margin (an interior, owner 2026-12-17, #6940) mounts nothing and clears to plain black', () => {
        const { scene, made, setBackgroundColor } = fakeScene();
        const texture = { key: 'post-office', has: vi.fn(() => false), add: vi.fn(), firstFrame: '__BASE' };
        const painting = { texture, scaleX: 1, scaleY: 1, x: 0, y: 0, frame: { realWidth: 368, realHeight: 296 } };
        const map = { width: 368, height: 296 };
        const backdrop = mountLetterboxBackdrop(scene as never, painting as never, map, { x: 0, y: 0, ...map }, 'black');
        expect(backdrop).toEqual({ objects: [], mirrors: [] });
        expect(LETTERBOX.black).toBe(0x000000);
        expect(setBackgroundColor).toHaveBeenCalledTimes(1);
        expect(setBackgroundColor).toHaveBeenCalledWith(0x000000);
        expect(made).toEqual([]);
        expect(scene.add.image).not.toHaveBeenCalled();
        expect(texture.add).not.toHaveBeenCalled();
    });

    it('the margin still mirrors by default and when asked for by name', () => {
        for (const margin of [undefined, 'mirror'] as const) {
            const { scene, setBackgroundColor } = fakeScene();
            const texture = { key: 'post-office', has: vi.fn(() => false), add: vi.fn(), firstFrame: '__BASE' };
            const painting = { texture, scaleX: 1, scaleY: 1, x: 0, y: 0, frame: { realWidth: 368, realHeight: 296 } };
            const map = { width: 368, height: 296 };
            const backdrop = mountLetterboxBackdrop(scene as never, painting as never, map, { x: 0, y: 0, ...map }, margin);
            expect(setBackgroundColor, String(margin)).toHaveBeenCalledWith(LETTERBOX.matte);
            expect(backdrop.mirrors, String(margin)).toHaveLength(8);
            expect(texture.add, String(margin)).toHaveBeenCalledTimes(8);
        }
    });
});

/**
 * Friend Areas. The view never shows past the painting (operator,
 * 2026-11-22: Volcanic Pit at 2560×1440 showed its night as rectangles, the
 * unlit mirror and matte corners round a zoom-3 painting): the zoom is never
 * below the smallest whole one that covers the camera (`coverZoom`). Among
 * the covering zooms from 4 down to `BALANCE.zoneZoomFloor`, the largest
 * whose painting px covers a whole number of DEVICE px (owner, #4613 item 1);
 * else 4, or the covering zoom when that is larger.
 */
describe('devicePixelFitZoom — the view filled, then painting px on whole device px', () => {
    /** The commonest painting: 60×39 tiles of 8 px. */
    const PAINTING = { width: 480, height: 312 };

    /**
     * The acceptance table: the zoom each screen gets, and the device px a
     * painting px covers there (`zoom × renderScale.x`). `whole` says whether
     * that is a whole number; `was` is #1681's zoom, which left a margin
     * wherever it is smaller than `zoom`.
     */
    const TABLE = [
        { screen: '1920×1080 DPR 1', game: 1920, zoom: 4, devicePx: 4, whole: true, was: 4 },
        { screen: '2560×1440 DPR 1', game: 1920, zoom: 4, devicePx: 5.333, whole: false, was: 3 },
        { screen: '1366×768 DPR 1', game: 1920, zoom: 4, devicePx: 2.846, whole: false, was: 4 },
        { screen: '1280×720 DPR 1', game: 1920, zoom: 4, devicePx: 2.667, whole: false, was: 3 },
        { screen: '390×844 DPR 3 portrait', game: 2338, zoom: 5, devicePx: 2.502, whole: false, was: 4 },
        { screen: '844×390 DPR 3 landscape', game: 2338, zoom: 5, devicePx: 5.415, whole: false, was: 5 },
    ];

    it('covers every screen the table names', () => {
        expect(TABLE.map(row => row.screen)).toEqual(FRIEND_AREA_SCREENS.map(screen => screen.name));
    });

    it.each(TABLE)('$screen: zoom $zoom, $devicePx device px a painting px (#1681: zoom $was)', row => {
        const screen = FRIEND_AREA_SCREENS.find(s => s.name === row.screen)!;
        const { view, renderScale } = screenGame(screen);
        expect(view.width).toBe(row.game);
        const zoom = devicePixelFitZoom(BALANCE.zoneZoom, view, PAINTING, renderScale);
        expect(zoom).toBe(row.zoom);
        expect(zoom * renderScale.x).toBeCloseTo(row.devicePx, 2);
        expect(devicePxPerTexel(view.width, renderScale.x, zoom) !== null).toBe(row.whole);
        expect(mapCoversView(view, PAINTING, zoom)).toBe(true);
        // One whole step less would leave a margin (it is the SMALLEST covering zoom here).
        expect(mapCoversView(view, PAINTING, zoom - 1)).toBe(false);
    });

    it('coverZoom: the smallest whole zoom that covers both axes', () => {
        expect(coverZoom(DESKTOP, PAINTING)).toBe(4);
        expect(coverZoom(DESKTOP, { width: 456, height: 312 })).toBe(5);
        expect(coverZoom(DESKTOP, { width: 480, height: 240 })).toBe(5);
        expect(coverZoom(DESKTOP, { width: 360, height: 312 })).toBe(6);
        expect(coverZoom(PHONE, PAINTING)).toBe(5);
        // Exactly 1920 / 480: float error does not push it to 5.
        expect(coverZoom({ width: 1920, height: 1080 }, { width: 480, height: 1080 / 4 })).toBe(4);
        // A map larger than the view covers at 1.
        expect(coverZoom(DESKTOP, { width: 4000, height: 3000 })).toBe(1);
        expect(coverZoom(DESKTOP, { width: 0, height: 312 })).toBeNull();
        expect(coverZoom({ width: Number.NaN, height: 1080 }, PAINTING)).toBeNull();
    });

    it('a map that covers below 4 still steps out to the largest whole device-px zoom, never past cover', () => {
        const big = { width: 720, height: 400 }; // covers 1920×1080 at 3
        expect(coverZoom(DESKTOP, big)).toBe(3);
        // ×4/3 (2560×1440): 3 is exactly 4 device px, 4 would be 5.33.
        expect(devicePixelFitZoom(4, DESKTOP, big, { x: 4 / 3, y: 4 / 3 })).toBe(3);
        // DPR 1: 4 is whole and largest.
        expect(devicePixelFitZoom(4, DESKTOP, big, { x: 1, y: 1 })).toBe(4);
        // ×0.8: nothing in [3, 4] is whole: the authored 4.
        expect(devicePixelFitZoom(4, DESKTOP, big, { x: 0.8, y: 0.8 })).toBe(4);
        // A 480×312 painting covers only at 4: at ×4/3 it stays at 4 rather than show a margin at 3.
        expect(devicePixelFitZoom(4, DESKTOP, PAINTING, { x: 4 / 3, y: 4 / 3 })).toBe(4);
        // Too small for 4: raised to the covering zoom, up to the ceiling.
        expect(BALANCE.zoneZoomCeiling).toBe(5);
        expect(devicePixelFitZoom(4, DESKTOP, { width: 456, height: 312 }, { x: 1, y: 1 })).toBe(5);
        expect(devicePixelFitZoom(4, DESKTOP, { width: 360, height: 312 }, { x: 1, y: 1 })).toBe(5);
        expect(devicePixelFitZoom(4, DESKTOP, { width: 360, height: 312 }, { x: 1, y: 1 }, 6)).toBe(6);
        // A ceiling below the authored zoom never lowers it.
        expect(devicePixelFitZoom(4, DESKTOP, { width: 360, height: 312 }, { x: 1, y: 1 }, 3)).toBe(4);
        // Degenerate input: the authored zoom.
        expect(devicePixelFitZoom(4, { width: 0, height: 0 }, PAINTING, { x: 1, y: 1 })).toBe(4);
    });

    it('devicePixelZoom: the LARGEST whole zoom, never above the max or below the floor', () => {
        const view = { width: 1920, height: 1080 };
        expect(BALANCE.zoneZoomFloor).toBe(3);
        // DPR 1: every zoom is whole, so the authored 4 stands.
        expect(devicePixelZoom(view, { x: 1, y: 1 }, 4, 3)).toBe(4);
        // ×1.5 (a 2880-wide device box): 4 is 6 device px.
        expect(devicePixelZoom(view, { x: 1.5, y: 1.5 }, 4, 3)).toBe(4);
        // ×4/3: only 3 is whole (4.0); 4 would be 5.33.
        expect(devicePixelZoom(view, { x: 4 / 3, y: 4 / 3 }, 4, 3)).toBe(3);
        // ×2/3 (a 1280×720 window): 3 is exactly 2.
        expect(devicePixelZoom(view, { x: 2 / 3, y: 2 / 3 }, 4, 3)).toBe(3);
        // ×0.5: 2 would be whole, but 4 is too and is larger.
        expect(devicePixelZoom(view, { x: 0.5, y: 0.5 }, 4, 3)).toBe(4);
        // ×0.8: whole only at 5 (4.0) and below the floor (none in [3, 4]).
        expect(devicePixelZoom(view, { x: 0.8, y: 0.8 }, 4, 3)).toBeNull();
        // The floor is a floor: ×1/2.5 is whole only at zoom 2.5 × k.
        expect(devicePixelZoom(view, { x: 0.4, y: 0.4 }, 4, 3)).toBeNull();
        // Both axes, on the same whole step.
        expect(devicePixelZoom(view, { x: 1, y: 4 / 3 }, 4, 3)).toBeNull();
    });

    it('allows the one device px a snapped backing store drifts by, and no more', () => {
        // 390 CSS px at DPR 3 over a 2338-wide game: 2.0017 a painting px.
        expect(devicePxPerTexel(2338, 1170 / 2338, 4)).toBe(2);
        // One device px more drift across the view is a pattern, not a seam.
        expect(devicePxPerTexel(2338, 1172 / 2338, 4)).toBeNull();
        expect(DEVICE_PX_DRIFT).toBe(1);
        // A 5.33 is far off.
        expect(devicePxPerTexel(1920, 4 / 3, 4)).toBeNull();
        // Nonsense in, no answer.
        expect(devicePxPerTexel(0, 1, 4)).toBeNull();
        expect(devicePxPerTexel(1920, Number.NaN, 4)).toBeNull();
        expect(devicePxPerTexel(1920, 0.1, 4)).toBeNull();
    });

    it('outdoorFitZoom: only a descriptor that asks for it gets the Friend Area rule', () => {
        const view = { width: 1920, height: 1080 };
        const scale = { x: 4 / 3, y: 4 / 3 };
        expect(outdoorFitZoom({ zoom: 4, wholeDevicePixelZoom: true }, view, PAINTING, scale)).toBe(4);
        expect(outdoorFitZoom({ zoom: 4, wholeDevicePixelZoom: true }, view, { width: 720, height: 400 }, scale)).toBe(3);
        expect(outdoorFitZoom({ zoom: 4, wholeDevicePixelZoom: true }, view, { width: 456, height: 312 }, scale)).toBe(5);
        expect(outdoorFitZoom({ zoom: 4 }, view, PAINTING, scale)).toBe(4);
        expect(outdoorFitZoom({ zoom: 4 }, view, { width: 456, height: 312 }, scale)).toBe(5);
        // A home ground keeps its 25% cap and centres what is left.
        expect(outdoorFitZoom({ zoom: 4 }, view, { width: 360, height: 312 }, scale)).toBe(5);
    });

    /** Every Friend Area painting that ships a map. */
    const ZONES = readdirSync('public/maps').filter(f => /^zone-.*\.json$/.test(f)).map(file => {
        const json = JSON.parse(readFileSync(`public/maps/${file}`, 'utf8')) as { width: number; height: number; tilewidth: number; tileheight: number };
        return { file, map: { width: json.width * json.tilewidth, height: json.height * json.tileheight } };
    });

    /** The screens the operator named (2026-11-22), plus the widest game a desktop window gets (22:9). */
    const SWEEP = [
        ...FRIEND_AREA_SCREENS.map(screen => ({ name: screen.name, ...screenGame(screen) })),
        { name: 'the widest desktop game, 2640×1080 at ×4/3', view: { width: 2640, height: 1080 }, renderScale: { x: 4 / 3, y: 4 / 3 } },
    ];

    /**
     * The zoom/bounds rule on every shipped painting. At or under the ceiling
     * the view never leaves the painting: the clamped camera's world rect is
     * inside the map whatever the walker asks for, and there is no margin.
     * Past it (a painting narrower than the game's width over 5) the height
     * is still filled, and the side margin is centred and inside the mirror's
     * band, so the screen edge is the painting continued, never the matte.
     */
    it.each(SWEEP.map(s => s.name))('%s: no Friend Area shows past its painting, or past its mirror at the ceiling', name => {
        expect(ZONES.length).toBeGreaterThan(50);
        const { view, renderScale } = SWEEP.find(s => s.name === name)!;
        for (const { file, map } of ZONES) {
            const zoom = devicePixelFitZoom(BALANCE.zoneZoom, view, map, renderScale);
            expect(Number.isInteger(zoom), file).toBe(true);
            expect(zoom, file).toBeGreaterThanOrEqual(BALANCE.zoneZoomFloor);
            expect(zoom, file).toBeLessThanOrEqual(BALANCE.zoneZoomCeiling);
            const x = margins(map.width, view.width, zoom);
            const y = margins(map.height, view.height, zoom);
            // The height is filled everywhere: no top or bottom band, no seam across the screen.
            expect(y.before + y.after, `${file} at zoom ${zoom}`).toBeCloseTo(0, 6);
            if (coverZoom(view, map)! <= BALANCE.zoneZoomCeiling) {
                expect(mapCoversView(view, map, zoom), `${file} at zoom ${zoom}`).toBe(true);
                for (const ask of [-10_000, 0, map.width / 2, 10_000]) {
                    const sx = centredClamp(ask, 0, map.width, view.width, zoom);
                    const sy = centredClamp(ask, 0, map.height, view.height, zoom);
                    // Phaser's worldView: the view's start sits half the zoom-out off the scroll.
                    const left = sx + (view.width - view.width / zoom) / 2;
                    const top = sy + (view.height - view.height / zoom) / 2;
                    expect(left, file).toBeGreaterThanOrEqual(-1e-6);
                    expect(top, file).toBeGreaterThanOrEqual(-1e-6);
                    expect(left + view.width / zoom, file).toBeLessThanOrEqual(map.width + 1e-6);
                    expect(top + view.height / zoom, file).toBeLessThanOrEqual(map.height + 1e-6);
                }
                expect(x.before + x.after, file).toBeCloseTo(0, 6);
            } else {
                expect(zoom, file).toBe(BALANCE.zoneZoomCeiling);
                expect(Math.abs(x.before - x.after), file).toBeLessThanOrEqual(1);
                expect(Math.max(x.before, x.after) / zoom, file).toBeLessThanOrEqual(LETTERBOX.bandPx);
            }
        }
    });

    it('on a 16:9 desktop (2560×1440, 1920×1080, 1280×720) only the paintings under 384 px wide keep a side margin', () => {
        for (const name of ['2560×1440 DPR 1', '1920×1080 DPR 1', '1280×720 DPR 1']) {
            const { view, renderScale } = screenGame(FRIEND_AREA_SCREENS.find(s => s.name === name)!);
            for (const { file, map } of ZONES) {
                const zoom = devicePixelFitZoom(BALANCE.zoneZoom, view, map, renderScale);
                expect(mapCoversView(view, map, zoom), `${name} ${file} ${map.width}×${map.height}`).toBe(map.width >= 384);
            }
        }
    });

    it('the plot never asks: every camp and home ground keeps the letterbox fit on every screen', () => {
        for (const terrain of TERRAINS) {
            expect(terrain.descriptor.wholeDevicePixelZoom, terrain.id).toBeUndefined();
            const json = terrainMapJson(terrain.id);
            const map = { width: json.width * json.tilewidth, height: json.height * json.tileheight };
            for (const screen of FRIEND_AREA_SCREENS) {
                const { view, renderScale } = screenGame(screen);
                expect(outdoorFitZoom(terrain.descriptor, view, map, renderScale), `${terrain.id} ${screen.name}`)
                    .toBe(letterboxFitZoom(terrain.descriptor.zoom, view, map, BOOST));
            }
        }
    });

    it('re-picks when the render scale changes, and stops listening when the visit retires', () => {
        const scaleListeners = new Set<() => void>();
        const resizeListeners = new Set<() => void>();
        const camera = { width: 1920, height: 1080, zoom: 4, setZoom: vi.fn((z: number) => { camera.zoom = z; }) };
        const big = { width: 720, height: 400 };
        let renderScale = { x: 1, y: 1 };
        const scene = {
            cameras: { main: camera },
            scale: {
                on: (_e: string, fn: () => void) => resizeListeners.add(fn),
                off: (_e: string, fn: () => void) => resizeListeners.delete(fn),
            },
            game: { events: {
                on: (e: string, fn: () => void) => { expect(e).toBe(RENDER_SCALE_CHANGED); scaleListeners.add(fn); },
                off: (_e: string, fn: () => void) => scaleListeners.delete(fn),
            } },
        };
        const changed = vi.fn();
        const release = installDistrictViewportFit(scene as never, 4, big.width, changed,
            view => devicePixelFitZoom(4, view, big, renderScale));
        expect(camera.zoom).toBe(4);
        expect(changed).not.toHaveBeenCalled();
        // The window moves to a 2560×1440 screen: same game, new device box.
        renderScale = { x: 4 / 3, y: 4 / 3 };
        for (const fn of scaleListeners) fn();
        expect(camera.zoom).toBe(3);
        expect(changed).toHaveBeenLastCalledWith(3);
        release();
        expect(scaleListeners.size).toBe(0);
        expect(resizeListeners.size).toBe(0);
    });
});
