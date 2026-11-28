import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BEACH_MATTE, BEACH_PAINTING_URL, BEACH_STAGE, BEACH_ZONE_SLUG, beachCoverRect, beachFrame } from './beach-stage';
import { planBeachExit } from './beach-plea-cutscene';
import { centredWorldView, offViewClearancePx, offViewPoint } from '../../../../shared/lib/cutscene-stage/off-view';
import { clampToFrame, curtainRects, onArt } from '../../../../shared/lib/cutscene-stage/stage-frame';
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
 * Every way on and off the beach, and every spot the cast stands on, on
 * every screen shape. The game is 1080 tall and as wide as the window
 * allows, so a screen wider than 16:9 shows black past both ends of the art.
 * Two reports shaped this:
 *
 * - 2026-11-06: the Partner stood in plain view, waiting to walk in. The
 *   old spots just past the art's edge (x 680 and -40) stood in that black.
 * - R1: with the spots moved past the CAMERA's edge instead, the Partner
 *   and Smeargle walked across up to 120 px of that black on their way on
 *   and off ("make it so that pokemon can't appear on the black bars").
 *
 * So the marks are past the ART's edge (`offViewPoint` with the art), the
 * stage holds every spot to the art and its wings (`clampToFrame`), and the
 * black past the art is curtained over the cast (`curtainRects`). Each
 * screen below goes through the game's own sizing (`gameWidthForViewport`)
 * and the scene's zoom and centre, the view a Phaser camera shows after
 * `setZoom` and `centerOn`, and every walk is sampled pixel by pixel for
 * any part of a sprite drawn over black the curtain does not cover.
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
        { name: '22:9, the widest game', width: 2640, height: 1080, touch: false },
    ];
    const centre = { x: width / 2, y: height / 2 };
    const viewOf = (screen: (typeof screens)[number]) =>
        centredWorldView(gameWidthForViewport(screen.width, screen.height, screen.touch), GAME_HEIGHT, BEACH_STAGE.zoom, centre);
    const floor = BALANCE.cutsceneOffView.spriteWidthFloorPx;
    const frame = beachFrame(BEACH_STAGE);
    const art = frame.art;
    const curtains = curtainRects(art);
    const marks = { partnerEntry: BEACH_STAGE.partnerEntry, exit: BEACH_STAGE.exit };
    /** Drawn widths the cast can have: none yet (the floor's), a small one, one wider than the floor. */
    const casts: readonly (readonly number[])[] = [[], [32], [floor + 48], [24, floor + 48]];
    /** The whole drawn width either side of a sprite's x, so no origin can put a pixel past it. */
    const reachOf = (drawn: readonly number[]) => Math.max(floor, ...drawn);

    /**
     * World px of a sprite spanning `[left, right]` that the view shows over
     * bare black: inside the view, off the art and under no curtain. The
     * beach's view is exactly the art's height on every screen (asserted
     * below), so only x can show black.
     */
    const blackShown = (view: { x: number; width: number }, left: number, right: number): number => {
        const covered = [art, ...curtains]
            .map(rect => [rect.x, rect.x + rect.width] as const)
            .sort((a, b) => a[0] - b[0]);
        const from = Math.max(left, view.x);
        const to = Math.min(right, view.x + view.width);
        let shown = 0;
        let at = from;
        for (const [a, b] of covered) {
            if (b <= at) continue;
            if (a >= to) break;
            if (a > at) shown += a - at;
            at = Math.max(at, b);
            if (at >= to) break;
        }
        return shown + Math.max(0, to - at);
    };
    /** The most black any sprite this wide shows anywhere along a straight walk, sampled every px. */
    const worstBlackOnWalk = (view: { x: number; width: number }, from: StagePoint, to: StagePoint, reach: number): number => {
        const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)));
        let worst = 0;
        for (let i = 0; i <= steps; i++) {
            const x = from.x + ((to.x - from.x) * i) / steps;
            worst = Math.max(worst, blackShown(view, x - reach, x + reach));
        }
        return worst;
    };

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

    it('frames the cast on the whole painted window, curtained in the camera\'s own black', () => {
        expect(art).toEqual({ x: 0, y: 0, width, height });
        expect(frame.curtain).toBe(BEACH_MATTE);
    });

    for (const screen of screens) {
        describe(screen.name, () => {
            const view = viewOf(screen);
            const left = view.x;
            const right = view.x + view.width;

            it('shows the art\'s whole height and no more, so black only ever shows to the sides', () => {
                expect(view.y).toBe(art.y);
                expect(view.height).toBe(art.height);
            });

            it('curtains every px of black the view shows, and none of the art', () => {
                expect(blackShown(view, left, right)).toBe(0);
                for (const curtain of curtains) {
                    const overlapX = Math.min(curtain.x + curtain.width, art.x + art.width) - Math.max(curtain.x, art.x);
                    const overlapY = Math.min(curtain.y + curtain.height, art.y + art.height) - Math.max(curtain.y, art.y);
                    expect(overlapX <= 0 || overlapY <= 0).toBe(true);
                }
            });

            for (const [name, mark] of Object.entries(marks)) {
                for (const drawn of casts) {
                    it(`${name} waits at the art's edge, wholly behind it, for sprites ${JSON.stringify(drawn)} px wide`, () => {
                        const at = offViewPoint(view, mark, drawn, { art });
                        const reach = reachOf(drawn);
                        const clearance = offViewClearancePx(drawn);
                        // Past the nearer of the art's and the view's edge,
                        // by the clearance and no further: no black to cross.
                        if (mark.side === 'east') {
                            expect(at.x).toBe(Math.min(right, art.x + art.width) + clearance);
                            expect(at.x - reach).toBeGreaterThan(art.x + art.width);
                        } else {
                            expect(at.x).toBe(Math.max(left, art.x) - clearance);
                            expect(at.x + reach).toBeLessThan(art.x);
                        }
                        // Out of sight: off the view, or behind the curtain.
                        expect(blackShown(view, at.x - reach, at.x + reach)).toBe(0);
                        expect(at.y).toBe(mark.y);
                        expect(at.y).toBeGreaterThan(view.y);
                        expect(at.y).toBeLessThan(view.y + view.height);
                        // …and the stage's clamp leaves it where it is.
                        const size = { width: drawn.length ? Math.max(...drawn) : undefined };
                        expect(clampToFrame(at, art, size)).toEqual(at);
                    });
                }
            }

            for (const drawn of casts) {
                const reach = reachOf(drawn);
                it(`walks the Partner on to its stop with no black shown, for sprites ${JSON.stringify(drawn)} px wide`, () => {
                    const entry = offViewPoint(view, BEACH_STAGE.partnerEntry, drawn, { art });
                    // `playBeachIntro`: along the waterline, then over to the hero.
                    const amble = { x: BEACH_STAGE.hero.x + 130, y: BEACH_STAGE.partnerEntry.y };
                    expect(worstBlackOnWalk(view, entry, amble, reach)).toBe(0);
                    expect(worstBlackOnWalk(view, amble, BEACH_STAGE.partnerStop, reach)).toBe(0);
                });

                it(`runs Smeargle on, and everyone off, with no black shown, for sprites ${JSON.stringify(drawn)} px wide`, () => {
                    const exit = offViewPoint(view, BEACH_STAGE.exit, drawn, { art });
                    expect(worstBlackOnWalk(view, exit, BEACH_STAGE.parentStop, reach)).toBe(0);
                    for (const choice of ['go', 'unanswered'] as const) {
                        const plan = planBeachExit(
                            { hero: BEACH_STAGE.hero, partner: BEACH_STAGE.partnerStop, parent: BEACH_STAGE.parentStop },
                            exit,
                            choice,
                        );
                        for (const run of plan) {
                            const legs = [run.from, ...run.path];
                            for (let i = 1; i < legs.length; i++) {
                                expect(worstBlackOnWalk(view, legs[i - 1], legs[i], reach), `${choice}/${run.role}`).toBe(0);
                            }
                            // Every run ends wholly behind the art's west edge.
                            expect(legs.at(-1)!.x + reach, `${choice}/${run.role}`).toBeLessThan(art.x);
                        }
                    }
                });
            }

            it('stands the whole cast on the art, every spot one a sprite the floor\'s width fits on', () => {
                expect(left).toBeLessThanOrEqual(0);
                expect(right).toBeGreaterThanOrEqual(width);
                const stops = [
                    BEACH_STAGE.hero,
                    BEACH_STAGE.partnerStop,
                    BEACH_STAGE.parentStop,
                    { x: BEACH_STAGE.hero.x + 130, y: BEACH_STAGE.partnerEntry.y },
                ];
                for (const point of stops) {
                    expect(onArt({ x: point.x - floor / 2, y: point.y }, art)).toBe(true);
                    expect(onArt({ x: point.x + floor / 2, y: point.y }, art)).toBe(true);
                    expect(clampToFrame(point, art)).toEqual(point);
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

    it('would have caught both reports on a 21:9 screen', () => {
        const wide = viewOf(screens.find(screen => screen.name === '21:9 ultrawide')!);
        // 2026-11-06: the old fixed spots past the art stood inside the view.
        expect(680).toBeLessThan(wide.x + wide.width);
        expect(-40).toBeGreaterThan(wide.x);
        // R1: read off the camera alone, an entry waits a black margin out
        // from the art, and the walk on crosses all of it before the art.
        const fromCamera = offViewPoint(wide, BEACH_STAGE.partnerEntry);
        const fromArt = offViewPoint(wide, BEACH_STAGE.partnerEntry, [], { art });
        expect(fromCamera.x - fromArt.x).toBeGreaterThanOrEqual(100);
        // …and with no curtain, the sprite shows on that black all the way.
        const uncurtained = (x: number) => Math.min(x + floor, wide.x + wide.width) - Math.max(x - floor, width);
        expect(uncurtained(fromArt.x)).toBeGreaterThan(0);
    });
});
