import { describe, expect, it, vi } from 'vitest';
import SOUTH from '../../../../../public/maps/south.json';
import { districtFitZoom, holdCameraAt, installDistrictViewportFit, refollowWalker } from './district-plumbing';
import { SOUTH_DESCRIPTOR } from '../../../features/town/scenes/district/landing-stations';
import { gameWidthForViewport } from '../../components/phaser-game/game-aspect';

/**
 * The Landing's width fit, as numbers (#2257). `landing-round-trip.spec.ts`
 * used to prove this in the browser by resizing the page to four viewports
 * and pixel-counting a screenshot of each — up to 15s of `toPass` a probe,
 * for a rule that is one line of arithmetic. The browser keeps the two fits
 * that need a real canvas (on entry, and standing on the pier); the rule the
 * resizes were proving lives here.
 */

/** The painting's native width: 40 tiles of 24px. */
const SOUTH_WIDTH = SOUTH.width * SOUTH.tilewidth;

/**
 * The four viewports the browser probe resized through, and the camera width
 * each one gives the game on a desktop and on a touch device
 * (`gameWidthForViewport`, game-aspect.ts): the game is 1080 tall and its
 * width follows the viewport's aspect, clamped to 16:9–22:9, `1080 × aspect`
 * rounded to an even number — the window's own aspect on a desktop (a window
 * taller than 16:9 keeps 1920), long side over short on touch (390×844 →
 * 2.164 → 2338 either way up).
 *
 * 'restored' is Playwright's Desktop Chrome viewport, which the probe went
 * back to last.
 */
const VIEWPORTS = [
    { label: '1280x800', desktop: 1920, touch: 1920 },
    { label: '390x844 (portrait phone)', desktop: 1920, touch: 2338 },
    { label: '844x390 (landscape phone)', desktop: 2338, touch: 2338 },
    { label: 'restored 1280x720', desktop: 1920, touch: 1920 },
] as const;

/** A painting too narrow for the game's widths, as the first Landing was: 21 tiles of 24px. */
const NARROW_WIDTH = 504;

/** Every camera width above on that painting, plus the edges of the rule. */
const FIT_TABLE: readonly { viewWidth: number; zoom: number; why: string }[] = [
    { viewWidth: 1920, zoom: 4, why: 'a 16:9 game, or any window taller than 16:9' },
    { viewWidth: 2338, zoom: 5, why: 'a 844x390 window, or touch either phone orientation' },
    { viewWidth: 2118, zoom: 5, why: 'a 2560x1305 browser window' },
    { viewWidth: 2640, zoom: 6, why: 'the 22:9 clamp' },
    { viewWidth: 480, zoom: 3, why: 'narrower than the map: the authored zoom holds' },
    { viewWidth: 1512, zoom: 3, why: 'exactly 3 map widths: no extra step' },
    { viewWidth: 1513, zoom: 4, why: 'one px past 3 map widths: the next whole step' },
    { viewWidth: 2016, zoom: 4, why: 'exactly 4 map widths' },
];

describe('districtFitZoom — a painting covers the camera (#2257)', () => {
    it('leaves the Landing at its authored zoom at every width the game has, the 22:9 clamp too', () => {
        expect(SOUTH_WIDTH).toBe(960);
        expect(SOUTH_DESCRIPTOR.zoom).toBe(3);
        expect(SOUTH_DESCRIPTOR.fitViewportWidth).toBe(true);
        for (const { viewWidth } of FIT_TABLE) expect(districtFitZoom(SOUTH_DESCRIPTOR.zoom, viewWidth, SOUTH_WIDTH)).toBe(3);
    });

    it.each(FIT_TABLE)('$viewWidth px wide → zoom $zoom ($why)', ({ viewWidth, zoom }) => {
        const fitted = districtFitZoom(SOUTH_DESCRIPTOR.zoom, viewWidth, NARROW_WIDTH);
        expect(fitted).toBe(zoom);
        expect(fitted).toBe(Math.max(SOUTH_DESCRIPTOR.zoom, Math.ceil(viewWidth / NARROW_WIDTH)));
        // Whole, so every texel is a whole number of screen px.
        expect(Number.isInteger(fitted)).toBe(true);
        // Covers the view: no void past either edge of the painting…
        expect(NARROW_WIDTH * fitted).toBeGreaterThanOrEqual(viewWidth);
        // …and is the SMALLEST zoom that does, short of the authored floor.
        if (fitted > SOUTH_DESCRIPTOR.zoom) expect(NARROW_WIDTH * (fitted - 1)).toBeLessThan(viewWidth);
    });

    it.each(VIEWPORTS)('the $label viewport: the installed resize listener lands on the rule', ({ label, desktop, touch }) => {
        const [w, h] = label.replace(/^restored /, '').split(/[x ]/).map(Number);
        expect(gameWidthForViewport(w, h, false)).toBe(desktop);
        expect(gameWidthForViewport(w, h, true)).toBe(touch);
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

describe('refollowWalker: a district re-follow keeps the camera\'s offset (owner playtest 2026-11-29)', () => {
    it('passes the offset back into startFollow, which would otherwise reset it to 0 and snap', () => {
        const startFollow = vi.fn();
        const sprite = { x: 40, y: 60 } as never;
        // A camp looking down over its water (`camp-residents.ts`).
        refollowWalker({ startFollow, followOffset: { x: 0, y: -90 } } as never, sprite);
        expect(startFollow).toHaveBeenCalledExactlyOnceWith(sprite, true, 0.1, 0.1, 0, -90);
    });
});

describe('holdCameraAt', () => {
    it('stops the follow and puts the scroll back where the scene left it', () => {
        const camera = { stopFollow: vi.fn(), setScroll: vi.fn() };
        holdCameraAt(camera as never, { x: 300, y: 120 });
        expect(camera.stopFollow).toHaveBeenCalledOnce();
        expect(camera.setScroll).toHaveBeenCalledExactlyOnceWith(300, 120);
        holdCameraAt(camera as never, null);
        expect(camera.setScroll).toHaveBeenCalledOnce();
    });
});
