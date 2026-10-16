import { describe, expect, it, vi } from 'vitest';
import SOUTH from '../../../../../public/maps/south.json';
import { districtFitZoom, installDistrictViewportFit } from './district-plumbing';
import { SOUTH_DESCRIPTOR } from './landing-stations';

/**
 * The Landing's width fit, as numbers (#2257). `landing-round-trip.spec.ts`
 * used to prove this in the browser by resizing the page to four viewports
 * and pixel-counting a screenshot of each — up to 15s of `toPass` a probe,
 * for a rule that is one line of arithmetic. The browser keeps the two fits
 * that need a real canvas (on entry, and standing on the pier); the rule the
 * resizes were proving lives here.
 */

/** The painting's native width: 21 tiles of 24px. */
const SOUTH_WIDTH = SOUTH.width * SOUTH.tilewidth;

/**
 * The four viewports the browser probe resized through, and the camera width
 * each one gives the game in the two scale paths `PhaserGameComponent` has:
 *
 * - desktop: `Scale.FIT` over a fixed 1920×1080 game, so the camera is 1920
 *   whatever the window — which is what the browser probe actually measured;
 * - touch: `deviceGameWidth()` matches the game to the viewport's aspect,
 *   long side over short, clamped to 16:9–22:9, `1080 × aspect` rounded to
 *   an even number (390×844 → 2.164 → 2338).
 *
 * 'restored' is Playwright's Desktop Chrome viewport, which the probe went
 * back to last.
 */
const VIEWPORTS = [
    { label: '1280x800', desktop: 1920, touch: 1920 },
    { label: '390x844 (portrait phone)', desktop: 1920, touch: 2338 },
    { label: '844x390 (landscape phone)', desktop: 1920, touch: 2338 },
    { label: 'restored 1280x720', desktop: 1920, touch: 1920 },
] as const;

/** Every camera width above, plus the edges of the rule. */
const FIT_TABLE: readonly { viewWidth: number; zoom: number; why: string }[] = [
    { viewWidth: 1920, zoom: 4, why: 'desktop FIT, every viewport' },
    { viewWidth: 2338, zoom: 5, why: 'touch, either phone orientation' },
    { viewWidth: 2640, zoom: 6, why: 'touch at the 22:9 clamp' },
    { viewWidth: 480, zoom: 3, why: 'narrower than the map: the authored zoom holds' },
    { viewWidth: 1512, zoom: 3, why: 'exactly 3 map widths: no extra step' },
    { viewWidth: 1513, zoom: 4, why: 'one px past 3 map widths: the next whole step' },
    { viewWidth: 2016, zoom: 4, why: 'exactly 4 map widths' },
];

describe('districtFitZoom — the South painting covers the camera (#2257)', () => {
    it('reads the shipped map and descriptor this table is about', () => {
        expect(SOUTH_WIDTH).toBe(504);
        expect(SOUTH_DESCRIPTOR.zoom).toBe(3);
        expect(SOUTH_DESCRIPTOR.fitViewportWidth).toBe(true);
    });

    it.each(FIT_TABLE)('$viewWidth px wide → zoom $zoom ($why)', ({ viewWidth, zoom }) => {
        const fitted = districtFitZoom(SOUTH_DESCRIPTOR.zoom, viewWidth, SOUTH_WIDTH);
        expect(fitted).toBe(zoom);
        expect(fitted).toBe(Math.max(SOUTH_DESCRIPTOR.zoom, Math.ceil(viewWidth / SOUTH_WIDTH)));
        // Whole, so every texel is a whole number of screen px.
        expect(Number.isInteger(fitted)).toBe(true);
        // Covers the view: no void past either edge of the painting…
        expect(SOUTH_WIDTH * fitted).toBeGreaterThanOrEqual(viewWidth);
        // …and is the SMALLEST zoom that does, short of the authored floor.
        if (fitted > SOUTH_DESCRIPTOR.zoom) expect(SOUTH_WIDTH * (fitted - 1)).toBeLessThan(viewWidth);
    });

    it.each(VIEWPORTS)('the $label viewport: the installed resize listener lands on the rule', ({ desktop, touch }) => {
        const listeners = new Set<() => void>();
        const camera = { width: 1920, zoom: SOUTH_DESCRIPTOR.zoom, setZoom: vi.fn((z: number) => { camera.zoom = z; }) };
        const scene = { cameras: { main: camera }, scale: {
            on: (_event: string, fn: () => void) => listeners.add(fn),
            off: (_event: string, fn: () => void) => listeners.delete(fn),
        } };
        const release = installDistrictViewportFit(scene as never, SOUTH_DESCRIPTOR.zoom, SOUTH_WIDTH, () => {});
        for (const width of [desktop, touch]) {
            camera.width = width;
            for (const fn of listeners) fn();
            expect(camera.zoom).toBe(districtFitZoom(SOUTH_DESCRIPTOR.zoom, width, SOUTH_WIDTH));
            expect(SOUTH_WIDTH * camera.zoom).toBeGreaterThanOrEqual(width);
        }
        release();
        expect(listeners.size).toBe(0);
    });
});
