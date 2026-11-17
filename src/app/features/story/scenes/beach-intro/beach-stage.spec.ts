import { describe, expect, it } from 'vitest';
import { BEACH_STAGE, PLACEHOLDER_BANDS, beachCoverRect, paintPlaceholderBeach } from './beach-stage';
import { centredWorldView, offViewPoint } from '../../../../shared/lib/cutscene-stage/off-view';
import { GAME_HEIGHT, gameWidthForViewport } from '../../../../core/components/phaser-game/game-aspect';
import { extractWaterMask, isWaterPixel } from '../../../../core/scenes/district-kit/district-water-mask';
import { waterShimmerFrame } from '../../../../core/scenes/district-kit/district-water-shimmer';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The placeholder beach, judged on the pixels the scene puts on screen: the
 * water window has to find the sea, all of the sea that moves, and nothing
 * else — the sky shares its hue family, which is the mistake to catch.
 */
const { width, height } = BEACH_STAGE;
const painted = paintPlaceholderBeach(width, height);

describe('the placeholder beach', () => {
    it('fills the stage, opaque, and paints the same beach every visit', () => {
        expect(painted.data.length).toBe(width * height * 4);
        const again = paintPlaceholderBeach(width, height).data;
        // Plain loops: `toEqual` over 900k bytes costs seconds on a busy box.
        let transparent = 0;
        let different = 0;
        for (let at = 0; at < painted.data.length; at++) {
            if (at % 4 === 3 && painted.data[at] !== 255) transparent++;
            if (again[at] !== painted.data[at]) different++;
        }
        expect(transparent).toBe(0);
        expect(different).toBe(0);
    });

    it('fills a whole 1920×1080 canvas at the outdoor zoom', () => {
        expect([width * BEACH_STAGE.zoom, height * BEACH_STAGE.zoom]).toEqual([1920, 1080]);
    });

    it('the water window finds the sea and only the sea', () => {
        const mask = extractWaterMask(painted, BEACH_STAGE.water.mask);
        const { horizon, foam } = PLACEHOLDER_BANDS;
        expect(mask.regions).toHaveLength(1);
        expect(mask.bounds).not.toBeNull();
        expect(mask.bounds!.y).toBeGreaterThanOrEqual(horizon);
        expect(mask.bounds!.y + mask.bounds!.h).toBeLessThanOrEqual(foam + 6);
        // Most of the open sea moves — the shoreline keeps its erosion.
        expect(mask.px).toBeGreaterThan(width * (foam - horizon) * 0.8);
        for (let y = 0; y < horizon; y++) {
            for (let x = 0; x < width; x++) {
                const at = (y * width + x) * 4;
                const d = painted.data;
                if (isWaterPixel(d[at], d[at + 1], d[at + 2], BEACH_STAGE.water.mask)) {
                    throw new Error(`sky pixel (${x},${y}) reads as water`);
                }
            }
        }
    });

    it('paints the sea one flat colour under its glints, so the shimmer has no grid', () => {
        // Anything in the water window that is not the surface colour fades
        // in 16px cells; only glints (brighter than the surface) may differ.
        const mask = extractWaterMask(painted, BEACH_STAGE.water.mask);
        const surface = BEACH_STAGE.water.surface;
        let darker = 0;
        for (let i = 0; i < mask.data.length; i++) {
            if (!mask.data[i]) continue;
            const at = i * 4;
            if (painted.data[at] < surface[0] || painted.data[at + 2] < surface[2]) darker++;
        }
        expect(darker).toBe(0);
    });

    it('has glints for the shimmer to breathe, densest under the sun', () => {
        const mask = extractWaterMask(painted, BEACH_STAGE.water.mask);
        const surface = BEACH_STAGE.water.surface;
        const frames = [0, BALANCE.districtWaterShimmerFrames / 2].map(frame =>
            waterShimmerFrame(painted, mask, surface, frame),
        );
        let moving = 0;
        for (let at = 0; at < frames[0].length; at++) if (frames[0][at] !== frames[1][at]) moving++;
        expect(moving).toBeGreaterThan(1000);

        const glintsIn = (x0: number, x1: number): number => {
            let count = 0;
            for (let y = PLACEHOLDER_BANDS.horizon; y < PLACEHOLDER_BANDS.foam; y++) {
                for (let x = x0; x < x1; x++) {
                    const at = (y * width + x) * 4;
                    if (painted.data[at] > surface[0] + 40) count++;
                }
            }
            return count;
        };
        const sun = PLACEHOLDER_BANDS.sun.x;
        expect(glintsIn(sun - 30, sun + 30)).toBeGreaterThan(glintsIn(40, 100) * 4);
    });

    it('lays the hero and the Partner on dry sand, and their ways in and out on rows of their own', () => {
        for (const point of [BEACH_STAGE.hero, BEACH_STAGE.partnerStop, BEACH_STAGE.parentStop]) {
            expect(point.x).toBeGreaterThan(0);
            expect(point.x).toBeLessThan(width);
            expect(point.y).toBeGreaterThan(PLACEHOLDER_BANDS.dry);
            expect(point.y).toBeLessThan(height);
        }
        // The Partner comes from the east, Smeargle and the way into town
        // are west (where they are along x is the camera's: below).
        expect(BEACH_STAGE.partnerEntry.side).toBe('east');
        expect(BEACH_STAGE.exit.side).toBe('west');
        // The story box covers the bottom quarter of the canvas for most of
        // the scene; a sprite's feet there would be a body under the dialog
        // (the first runtime pass, 2026-10-13, staged both under it).
        const boxTop = height * 0.75;
        for (const point of [BEACH_STAGE.hero, BEACH_STAGE.partnerStop, BEACH_STAGE.partnerEntry, BEACH_STAGE.parentStop]) {
            expect(point.y).toBeLessThan(boxTop - 24);
        }
        // Smeargle comes from town and stops on the town side of the pair.
        expect(BEACH_STAGE.parentStop.x).toBeLessThan(BEACH_STAGE.hero.x);
        // The Partner walks in along the wet sand, never through the sea.
        expect(BEACH_STAGE.partnerEntry.y).toBeGreaterThan(PLACEHOLDER_BANDS.foam + 6);
        expect(BEACH_STAGE.partnerEntry.y).toBeLessThan(PLACEHOLDER_BANDS.dry - 4);
    });
});

/**
 * Every way on and off the beach is out of the CAMERA's sight, on every
 * screen shape (owner report 2026-11-06: the Partner stood in plain view,
 * waiting to walk in). The game is 1080 tall and as wide as the window
 * allows, so a screen wider than 16:9 shows black past both ends of the
 * art, and the old spots just past the art's edge (x 680 and -40) stood in
 * that black. Each screen below goes through the game's own sizing
 * (`gameWidthForViewport`) and the scene's zoom and centre, the view a
 * Phaser camera shows after `setZoom` and `centerOn`; the marks are then
 * read the way the scene reads them (`offViewPoint`).
 */
describe('the beach on every screen shape', () => {
    const screens: readonly { name: string; width: number; height: number; touch: boolean }[] = [
        { name: '16:9 desktop', width: 1920, height: 1080, touch: false },
        { name: '4:3 desktop', width: 1024, height: 768, touch: false },
        { name: '4:3 tablet', width: 1024, height: 768, touch: true },
        { name: 'phone, portrait', width: 390, height: 844, touch: true },
        { name: 'phone, landscape', width: 844, height: 390, touch: true },
        { name: 'maximised browser (2:1)', width: 1920, height: 960, touch: false },
        { name: '21:9 ultrawide', width: 3440, height: 1440, touch: false },
    ];
    const centre = { x: width / 2, y: height / 2 };
    const viewOf = (screen: (typeof screens)[number]) =>
        centredWorldView(gameWidthForViewport(screen.width, screen.height, screen.touch), GAME_HEIGHT, BEACH_STAGE.zoom, centre);
    const floor = BALANCE.cutsceneOffView.spriteWidthFloorPx;
    const marks = { partnerEntry: BEACH_STAGE.partnerEntry, exit: BEACH_STAGE.exit };

    it('covers the shapes that are wider than the art, not only the one it was painted for', () => {
        const widths = screens.map(screen => viewOf(screen).width);
        expect(Math.min(...widths)).toBe(width);
        expect(Math.max(...widths)).toBeGreaterThan(width + 200);
        // Both phone holds are the same wide game (long side over short).
        const [portrait, landscape] = ['phone, portrait', 'phone, landscape'].map(name =>
            viewOf(screens.find(screen => screen.name === name)!),
        );
        expect(portrait).toEqual(landscape);
        expect(portrait.width).toBeGreaterThan(width);
    });

    for (const screen of screens) {
        describe(screen.name, () => {
            const view = viewOf(screen);
            const left = view.x;
            const right = view.x + view.width;

            for (const [name, mark] of Object.entries(marks)) {
                for (const drawn of [[], [32], [floor + 48], [24, floor + 48]]) {
                    it(`${name} stands out of sight for sprites ${JSON.stringify(drawn)} px wide`, () => {
                        const at = offViewPoint(view, mark, drawn);
                        // The sprite's whole drawn width either side of its x,
                        // so no origin can put a pixel of it in view.
                        const reach = Math.max(floor, ...drawn);
                        if (mark.side === 'east') expect(at.x - reach).toBeGreaterThan(right);
                        else expect(at.x + reach).toBeLessThan(left);
                        expect(at.y).toBe(mark.y);
                        // …and still on its own row, inside the frame vertically.
                        expect(at.y).toBeGreaterThan(view.y);
                        expect(at.y).toBeLessThan(view.y + view.height);
                    });
                }
            }

            it('shows the whole of the art, and every spot the cast stands on', () => {
                expect(left).toBeLessThanOrEqual(0);
                expect(right).toBeGreaterThanOrEqual(width);
                for (const point of [BEACH_STAGE.hero, BEACH_STAGE.partnerStop, BEACH_STAGE.parentStop]) {
                    expect(point.x).toBeGreaterThan(left);
                    expect(point.x).toBeLessThan(right);
                }
            });

            it('opens on a cover that blacks out the whole view, the black past the art included', () => {
                const cover = beachCoverRect(BEACH_STAGE);
                expect(cover.x).toBeLessThan(left);
                expect(cover.x + cover.width).toBeGreaterThan(right);
                expect(cover.y).toBeLessThanOrEqual(view.y);
                expect(cover.y + cover.height).toBeGreaterThanOrEqual(view.y + view.height);
            });
        });
    }

    it('would have caught the report: the old spots past the art stood inside a wide view', () => {
        const wide = viewOf(screens.find(screen => screen.name === '21:9 ultrawide')!);
        const oldEntry = 680;
        const oldExit = -40;
        expect(oldEntry).toBeLessThan(wide.x + wide.width);
        expect(oldExit).toBeGreaterThan(wide.x);
    });
});
