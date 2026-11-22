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
    devicePixelFitZoom,
    devicePixelZoom,
    devicePxPerTexel,
    hasCentredBounds,
    letterboxBands,
    letterboxFitZoom,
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
    it('mirrors a band of each edge just outside the map', () => {
        const bands = letterboxBands({ width: 456, height: 312 });
        expect(bands.map(b => b.side)).toEqual(['left', 'right', 'top', 'bottom']);
        const [left, right, top, bottom] = bands;
        expect(left.frame).toEqual({ x: 0, y: 0, w: LETTERBOX.bandPx, h: 312 });
        expect(left.at).toEqual({ x: -LETTERBOX.bandPx, y: 0 });
        expect(right.frame.x + right.frame.w).toBe(456);
        expect(right.at).toEqual({ x: 456, y: 0 });
        expect(top.at.y + top.frame.h).toBe(0);
        expect(bottom.at.y).toBe(312);
        // Never wider than the painting it slices.
        expect(letterboxBands({ width: 100, height: 80 })[0].frame.w).toBe(100);
        expect(letterboxBands({ width: 0, height: 80 })).toEqual([]);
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

    it('dresses a 1:1 painting: four dimmed mirrors and a fade, under the map', () => {
        const { scene, made, setBackgroundColor } = fakeScene();
        const texture = { key: 'plot-x-below', has: vi.fn(() => false), add: vi.fn(), firstFrame: '__BASE' };
        const painting = { texture, scaleX: 1, scaleY: 1, x: 0, y: 0, frame: { realWidth: 456, realHeight: 312 } };
        const objects = mountLetterboxBackdrop(scene as never, painting as never, { width: 456, height: 312 });
        expect(setBackgroundColor).toHaveBeenCalledWith(LETTERBOX.matte);
        expect(objects).toHaveLength(5);
        expect(texture.add).toHaveBeenCalledTimes(4);
        expect(scene.add.image).toHaveBeenCalledTimes(4);
        for (const image of made.slice(1)) {
            expect(image['setTint']).toHaveBeenCalledWith(LETTERBOX.tint);
            expect(image['setDepth']).toHaveBeenCalledWith(LETTERBOX.depth);
        }
    });

    it('only sets the matte when the painting is not drawn 1:1 over the map', () => {
        const { scene } = fakeScene();
        const texture = { key: 'square', has: vi.fn(), add: vi.fn() };
        const painting = { texture, scaleX: 0.5, scaleY: 0.5, x: 0, y: 0, frame: { realWidth: 1888, realHeight: 1408 } };
        expect(mountLetterboxBackdrop(scene as never, painting as never, { width: 944, height: 704 })).toEqual([]);
        expect(mountLetterboxBackdrop(scene as never, undefined, { width: 944, height: 704 })).toEqual([]);
        expect(texture.add).not.toHaveBeenCalled();
    });
});

/**
 * Friend Areas (owner, #4613 item 1: "zooming out the camera a little more
 * in these areas because the image quality is poor"). The zoom is the
 * largest whole one from 4 down to `BALANCE.zoneZoomFloor` at which a
 * painting px covers a whole number of DEVICE px; where none does, today's
 * letterbox fit.
 */
describe('devicePixelFitZoom — painting px on whole device px', () => {
    /** The commonest painting: 60×39 tiles of 8 px. */
    const PAINTING = { width: 480, height: 312 };

    /**
     * The acceptance table: the zoom each screen gets, and the device px a
     * painting px covers there (`zoom × renderScale.x`). `whole` is false
     * where no zoom in [3, 4] is whole and the letterbox fit stands.
     */
    const TABLE = [
        { screen: '1920×1080 DPR 1', game: 1920, zoom: 4, devicePx: 4, whole: true, before: 4 },
        { screen: '2560×1440 DPR 1', game: 1920, zoom: 3, devicePx: 4, whole: true, before: 4 },
        { screen: '1366×768 DPR 1', game: 1920, zoom: 4, devicePx: 2.844, whole: false, before: 4 },
        { screen: '390×844 DPR 3 portrait', game: 2338, zoom: 4, devicePx: 2.002, whole: true, before: 5 },
        { screen: '844×390 DPR 3 landscape', game: 2338, zoom: 5, devicePx: 5.415, whole: false, before: 5 },
    ];

    it('covers every screen the table names', () => {
        expect(TABLE.map(row => row.screen)).toEqual(FRIEND_AREA_SCREENS.map(screen => screen.name));
    });

    it.each(TABLE)('$screen: zoom $zoom, $devicePx device px a painting px (was zoom $before)', row => {
        const screen = FRIEND_AREA_SCREENS.find(s => s.name === row.screen)!;
        const { view, renderScale } = screenGame(screen);
        expect(view.width).toBe(row.game);
        const zoom = devicePixelFitZoom(BALANCE.zoneZoom, view, PAINTING, BOOST, renderScale);
        expect(zoom).toBe(row.zoom);
        expect(zoom * renderScale.x).toBeCloseTo(row.devicePx, 3);
        expect(devicePixelZoom(view, renderScale, BALANCE.zoneZoom, BALANCE.zoneZoomFloor) !== null).toBe(row.whole);
        if (row.whole) {
            // Whole on both axes, to within one device px across the camera.
            expect(devicePxPerTexel(view.width, renderScale.x, zoom)).toBe(Math.round(row.devicePx));
            expect(devicePxPerTexel(view.height, renderScale.y, zoom)).toBe(Math.round(row.devicePx));
        } else {
            // The fallback is exactly today's rule.
            expect(zoom).toBe(letterboxFitZoom(BALANCE.zoneZoom, view, PAINTING, BOOST));
        }
        expect(letterboxFitZoom(BALANCE.zoneZoom, view, PAINTING, BOOST)).toBe(row.before);
        // Never past today's zoom on any screen: the camera only ever widens.
        expect(zoom).toBeLessThanOrEqual(row.before);
    });

    it('takes the LARGEST whole zoom, never above the authored one or below the floor', () => {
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

    it('outdoorFitZoom: only a descriptor that asks for whole device px gets it', () => {
        const view = { width: 1920, height: 1080 };
        const scale = { x: 4 / 3, y: 4 / 3 };
        expect(outdoorFitZoom({ zoom: 4, wholeDevicePixelZoom: true }, view, PAINTING, scale)).toBe(3);
        expect(outdoorFitZoom({ zoom: 4 }, view, PAINTING, scale)).toBe(4);
        expect(outdoorFitZoom({ zoom: 4 }, view, { width: 456, height: 312 }, scale)).toBe(5);
    });

    /** Every Friend Area painting that ships a map. */
    const ZONES = readdirSync('public/maps').filter(f => /^zone-.*\.json$/.test(f)).map(file => {
        const json = JSON.parse(readFileSync(`public/maps/${file}`, 'utf8')) as { width: number; height: number; tilewidth: number; tileheight: number };
        return { file, map: { width: json.width * json.tilewidth, height: json.height * json.tileheight } };
    });

    it.each(FRIEND_AREA_SCREENS.map(s => s.name))('%s: every Friend Area is centred, its margin inside the mirrored band', name => {
        expect(ZONES.length).toBeGreaterThan(50);
        const { view, renderScale } = screenGame(FRIEND_AREA_SCREENS.find(s => s.name === name)!);
        for (const { file, map } of ZONES) {
            const zoom = devicePixelFitZoom(BALANCE.zoneZoom, view, map, BOOST, renderScale);
            expect(Number.isInteger(zoom), file).toBe(true);
            expect(zoom, file).toBeGreaterThanOrEqual(BALANCE.zoneZoomFloor);
            const x = margins(map.width, view.width, zoom);
            const y = margins(map.height, view.height, zoom);
            expect(Math.abs(x.before - x.after), file).toBeLessThanOrEqual(1);
            expect(Math.abs(y.before - y.after), file).toBeLessThanOrEqual(1);
            // The dimmed mirror reaches the screen's edge on every side.
            expect(Math.max(x.before, x.after, y.before, y.after) / zoom, file).toBeLessThanOrEqual(LETTERBOX.bandPx);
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
        const release = installDistrictViewportFit(scene as never, 4, PAINTING.width, changed,
            view => devicePixelFitZoom(4, view, PAINTING, BOOST, renderScale));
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
