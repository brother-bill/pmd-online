import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import { terrainMapJson } from '../../../../testing/home-zone-maps';
import {
    LETTERBOX,
    centreShortBounds,
    centredClamp,
    hasCentredBounds,
    letterboxBands,
    letterboxFitZoom,
    mountLetterboxBackdrop,
} from './district-letterbox';
import { installDistrictViewportFit } from './district-plumbing';

/**
 * Small outdoor maps (owner, 2026-10-21: "a black bar on the right of the
 * screen" on some homes). The camera sizes are the two the game has:
 * desktop is `Scale.FIT` over a fixed 1920×1080 game whatever the window
 * (1920×1080, 1366×768, 1280×720 and 2560×1080 all measured 1920 in the
 * browser), and a touch device matches the game to its aspect —
 * 844×390 and 390×844 both give 2338×1080 (`deviceGameWidth`).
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

describe('every home terrain, at both camera sizes: a margin is split evenly', () => {
    const rows = TERRAINS.map(t => {
        const json = terrainMapJson(t.id);
        return { id: t.id, zoom: t.descriptor.zoom, map: { width: json.width * json.tilewidth, height: json.height * json.tileheight } };
    });

    it('reads every terrain (7 camps and the home zones)', () => {
        expect(rows.length).toBe(TERRAINS.length);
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
