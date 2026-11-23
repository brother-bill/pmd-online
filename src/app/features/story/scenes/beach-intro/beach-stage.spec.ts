import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BEACH_PAINTING_URL, BEACH_STAGE, BEACH_ZONE_SLUG, beachCoverRect } from './beach-stage';
import { planBeachExit } from './beach-plea-cutscene';
import { centredWorldView, offViewPoint } from '../../../../shared/lib/cutscene-stage/off-view';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { GAME_HEIGHT, gameWidthForViewport } from '../../../../core/components/phaser-game/game-aspect';
import { isWaterPixel, type WaterMaskSpec } from '../../../../core/scenes/district-kit/district-water-mask';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';

/**
 * The Explorers beach, judged on the painting the CDN serves: the stage
 * window has to fit inside it, the water window has to find the lit sea and
 * nothing else, and every spot the cast stands on, and every line it walks,
 * has to be sand. The pixel claims read what the zone pixel generator
 * derived from the painting (`src/testing/zone-pixels/beach-stage.derive.ts`):
 * its sand mask, its water window summed, and the deep band's color.
 */
const { width, height, backdrop } = BEACH_STAGE;
interface BeachPixels {
    width: number;
    height: number;
    /** Sand by the generator's floor rule, as runs. */
    floor: number[];
    water: {
        mask: WaterMaskSpec;
        surface: [number, number, number];
        regions: number;
        largestRegionPx: number;
        px: number;
        bounds: MapRect | null;
        /** Lowest and highest blue under the mask. */
        blue: [number, number];
        minHue: number;
        /** The mask's most common color, and how many of its pixels have it. */
        modeColor: [number, number, number];
        modePx: number;
        /** Pixels the shimmer moves between frame 0 and the half loop. */
        shimmerMoving: number;
    };
    deepBand: { x: number; y: number; rgb: [number, number, number] };
}
const PIXELS = loadPixelFixture<BeachPixels>('beach-stage');
const painting = paintingFacts(BEACH_PAINTING_URL);
const floorMask = decodeRuns(PIXELS.floor);
/**
 * Sand, wet or dry, and the pale trail of the west cliffs (the generator's
 * rule: warm and light, green at least 0.7 of red), at painting px (x, y).
 */
const isFloor = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < PIXELS.width && y < PIXELS.height && floorMask[y * PIXELS.width + x] === 1;
/** Sand under stage px (x, y). */
const stageFloor = (x: number, y: number) => isFloor(backdrop.crop.x + Math.round(x), backdrop.crop.y + Math.round(y));

/** The ground under a sprite's feet: a tile wide, a few px deep. */
function standsOnSand(point: StagePoint): string[] {
    const off: string[] = [];
    for (let dy = -2; dy <= 1; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
            if (!stageFloor(point.x + dx, point.y + dy)) off.push(`(${point.x + dx},${point.y + dy})`);
        }
    }
    return off;
}

/** Every stage px a straight walk from `a` to `b` puts feet on, inside the art. */
function walkOffSand(a: StagePoint, b: StagePoint): string[] {
    const off: string[] = [];
    const steps = Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
    for (let i = 0; i <= steps; i++) {
        const x = a.x + ((b.x - a.x) * i) / Math.max(1, steps);
        const y = a.y + ((b.y - a.y) * i) / Math.max(1, steps);
        if (x < 0 || x > width - 1) continue;
        if (!stageFloor(x, y)) off.push(`(${Math.round(x)},${Math.round(y)})`);
    }
    return off;
}

describe('the Explorers beach painting', () => {
    it('is the zone registry row the brief names, committed byte for byte as the manifest has it', () => {
        const row = ZONE_REGISTRY.find(entry => entry.slug === BEACH_ZONE_SLUG);
        expect(row?.image).toBe('feature/zone/eos/d01p11a-png-878/frame0.png');
        expect(backdrop.url).toBe(row?.image);
        // The bytes behind the manifest's sha256 are the zone pixel generator's audit.
        const record = MANIFEST.zones.find(entry => entry.slug === BEACH_ZONE_SLUG);
        expect(record?.image).toBe(backdrop.url);
        expect(record?.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect([painting.width, painting.height]).toEqual([backdrop.width, backdrop.height]);
        expect([PIXELS.width, PIXELS.height]).toEqual([backdrop.width, backdrop.height]);
        expect([record?.width, record?.height]).toEqual([backdrop.width, backdrop.height]);
    });

    it('fills a whole 1920×1080 canvas at the outdoor zoom', () => {
        expect([width * BEACH_STAGE.zoom, height * BEACH_STAGE.zoom]).toEqual([1920, 1080]);
    });

    it('cuts the stage out of the painting at 1:1, whole pixels, inside its edges', () => {
        const { x, y } = backdrop.crop;
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + width).toBeLessThanOrEqual(backdrop.width);
        expect(y + height).toBeLessThanOrEqual(backdrop.height);
    });

    it('the water window finds the lit sea inside the stage, and nothing else', () => {
        // Derived with the stage's own water window and surface, so a retuned window is a regenerated fixture.
        const mask = PIXELS.water;
        expect(mask.mask).toEqual(BEACH_STAGE.water.mask);
        expect(mask.surface).toEqual(BEACH_STAGE.water.surface);
        expect(mask.regions).toBeGreaterThanOrEqual(1);
        expect(mask.bounds).not.toBeNull();
        const bounds = mask.bounds!;
        // Inside the stage's window of the painting, and above the shallows.
        expect(bounds.x).toBeGreaterThanOrEqual(backdrop.crop.x);
        expect(bounds.y).toBeGreaterThanOrEqual(backdrop.crop.y);
        expect(bounds.x + bounds.w).toBeLessThanOrEqual(backdrop.crop.x + width);
        expect(bounds.y + bounds.h).toBeLessThanOrEqual(121);
        // Most of it is one sea, not specks.
        expect(mask.largestRegionPx).toBeGreaterThan(mask.px * 0.9);
        // Blue with no red to speak of, under every masked pixel: never a rock, the sand or a palm.
        expect(mask.blue).toEqual([255, 255]);
        expect(mask.minHue).toBeGreaterThanOrEqual(190);
        // The surface is the sea's own flat colour: nearly all of it.
        expect(mask.modeColor).toEqual(BEACH_STAGE.water.surface);
        expect(mask.modePx).toBeGreaterThan(mask.px * 0.85);
        // The lit sea across the stage moves (rows 46-120 of the painting
        // hold it from cliff to cliff in the middle of the window).
        expect(mask.px).toBeGreaterThan(20_000);
    });

    it('leaves the deep band along the top painted, so no two blues breathe into each other', () => {
        const { x, y, rgb: deep } = PIXELS.deepBand;
        expect([x, y]).toEqual([backdrop.crop.x + width / 2, backdrop.crop.y + 4]);
        expect(deep).toEqual([31, 151, 207]);
        expect(isWaterPixel(...deep, BEACH_STAGE.water.mask)).toBe(false);
        expect(isWaterPixel(...BEACH_STAGE.water.surface, BEACH_STAGE.water.mask)).toBe(true);
    });

    it('has glints and wave lines for the shimmer to breathe', () => {
        // Frame 0 against the half loop, baked over the painting on the stage's surface.
        expect(PIXELS.water.surface).toEqual(BEACH_STAGE.water.surface);
        expect(PIXELS.water.shimmerMoving).toBeGreaterThan(1000);
    });
});

describe('the cast on the beach', () => {
    const points = { hero: BEACH_STAGE.hero, partnerStop: BEACH_STAGE.partnerStop, parentStop: BEACH_STAGE.parentStop };

    it('the sand check bites: the rocks, the sea and the palms are not floor', () => {
        // Painting px, read off the art: the western cliff, the rock in the
        // middle of the sand, the lit sea, a palm frond and the grass.
        for (const [x, y] of [[40, 120], [448, 233], [396, 80], [360, 262], [396, 330]]) {
            expect(isFloor(x, y), `(${x},${y})`).toBe(false);
        }
    });

    for (const [name, point] of Object.entries(points)) {
        it(`${name} stands on sand`, () => {
            expect(standsOnSand(point)).toEqual([]);
        });
    }

    it('stands everyone clear of the story box, in the upper three quarters', () => {
        // The story box covers the bottom quarter of the canvas for most of
        // the scene; a sprite's feet there would be a body under the dialog
        // (the first runtime pass, 2026-10-13, staged both under it).
        const boxTop = height * 0.75;
        for (const point of [...Object.values(points), BEACH_STAGE.partnerEntry, BEACH_STAGE.exit]) {
            expect(point.y).toBeLessThan(boxTop - 24);
        }
        for (const point of Object.values(points)) {
            expect(point.x).toBeGreaterThan(0);
            expect(point.x).toBeLessThan(width);
        }
    });

    it('brings the Partner from the east and Smeargle from town, on the town side of the pair', () => {
        // Where they are along x is the camera's: below.
        expect(BEACH_STAGE.partnerEntry.side).toBe('east');
        expect(BEACH_STAGE.exit.side).toBe('west');
        expect(BEACH_STAGE.parentStop.x).toBeLessThan(BEACH_STAGE.hero.x);
        // A step toward the sea from the hero.
        expect(BEACH_STAGE.partnerStop.y).toBeLessThan(BEACH_STAGE.hero.y);
    });

    it('walks the Partner in over sand: its row from the east edge, and on to its stop', () => {
        // The Partner ambles in along its row, then hurries over to its stop
        // (`playBeachIntro`); any straight walk inside this box is on sand.
        const { partnerEntry: entry, partnerStop: stop } = BEACH_STAGE;
        const off: string[] = [];
        for (let y = Math.min(entry.y, stop.y); y <= Math.max(entry.y, stop.y); y++) {
            off.push(...walkOffSand({ x: stop.x, y }, { x: width - 1, y }));
        }
        expect(off).toEqual([]);
    });

    it('runs Smeargle in from the west edge over sand', () => {
        expect(walkOffSand({ x: 0, y: BEACH_STAGE.exit.y }, BEACH_STAGE.parentStop)).toEqual([]);
    });

    for (const choice of ['go', 'unanswered'] as const) {
        it(`runs everyone out to the west edge over sand (${choice})`, () => {
            const plan = planBeachExit(
                { hero: BEACH_STAGE.hero, partner: BEACH_STAGE.partnerStop, parent: BEACH_STAGE.parentStop },
                { x: -48, y: BEACH_STAGE.exit.y },
                choice,
            );
            for (const run of plan) {
                const legs = [run.from, ...run.path];
                const off = legs.slice(1).flatMap((to, i) => walkOffSand(legs[i], to));
                expect(off, run.role).toEqual([]);
            }
        });
    }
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
