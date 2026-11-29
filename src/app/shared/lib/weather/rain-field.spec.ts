import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import {
    RainField,
    canvasToWorld,
    rainViewOf,
    worldToCanvas,
    wrapInto,
    type RainProfile,
    type RainView,
} from './rain-field';
import { WEATHER_OVERLAYS } from '../../../features/dungeon/config/weather-overlays.config';
import { SQUARE_WEATHER_LOOK } from '../../../features/town/config/square-weather.config';
import { STORY_RAIN } from '../../../features/story/scenes/story-staging';

/**
 * The rain belongs to the world, not the camera (owner playtest 2026-11-29:
 * "when the camera follows my pokemon the rain droplets all move with the
 * camera instead of falling where they were aimed at"). The drop math, on
 * its own: a drop's point on the ground is unchanged by the camera's scroll
 * and zoom, a drop the camera leaves behind wraps round so the count never
 * changes, a ring stays where its drop landed, and the field is already
 * falling when it is first seen.
 */

const DUNGEON = WEATHER_OVERLAYS.rain.source === 'procedural' ? WEATHER_OVERLAYS.rain.rain : undefined;
const PROFILES: [string, RainProfile][] = [
    ['dungeon', DUNGEON!],
    ['square', SQUARE_WEATHER_LOOK.rain.profile],
    ['story', STORY_RAIN.profile],
];

const VIEW: RainView = { width: 1280, height: 720, zoom: 3, scrollX: 400, scrollY: 250 };

/** A field over `VIEW`, with its replayable stream; `flat` puts every drop at parallax 1. */
function field(profile: RainProfile = DUNGEON!, opts: { flat?: boolean; reducedMotion?: boolean } = {}): RainField {
    const rain = new RainField({
        profile: opts.flat ? { ...profile, nearLayer: { share: 0, parallax: 1 } } : profile,
        velocity: { x: 70, y: 520 },
        pixelScale: 2,
        random: mulberry32(11),
        reducedMotion: opts.reducedMotion,
    });
    rain.follow(VIEW);
    return rain;
}

describe('the camera and the world', () => {
    it('worldToCanvas and canvasToWorld are inverses, at any parallax', () => {
        for (const parallax of [1, 1.1]) {
            const world = { x: 512.5, y: -40 };
            const back = canvasToWorld(VIEW, worldToCanvas(VIEW, world, parallax), parallax);
            expect(back.x).toBeCloseTo(world.x, 9);
            expect(back.y).toBeCloseTo(world.y, 9);
        }
        // Zoom is about the canvas's middle: the middle shows the scrolled middle.
        expect(worldToCanvas(VIEW, { x: 640 + 400, y: 360 + 250 })).toEqual({ x: 640, y: 360 });
    });

    it('reads a camera without a scroll (a spec double) as unscrolled', () => {
        expect(rainViewOf({ width: 800, height: 450, zoom: 5 })).toEqual({ width: 800, height: 450, zoom: 5, scrollX: 0, scrollY: 0 });
        expect(rainViewOf({ width: 800, height: 450, zoom: 0 }).zoom).toBe(1);
    });
});

describe('a drop keeps its own path over the ground', () => {
    it("a drop's world position is unchanged by the camera's scroll", () => {
        const rain = field(DUNGEON, { flat: true });
        const before = rain.drops.map(drop => canvasToWorld(VIEW, drop));
        const scrolled = { ...VIEW, scrollX: VIEW.scrollX + 9, scrollY: VIEW.scrollY - 4 };
        rain.follow(scrolled);
        const { w, h } = rain.bounds();
        let exact = 0;
        rain.drops.forEach((drop, i) => {
            const now = canvasToWorld(scrolled, drop);
            // Unchanged, or wrapped round the field by exactly one period (canvas px / zoom).
            const dx = (now.x - before[i].x) * scrolled.zoom;
            const dy = (now.y - before[i].y) * scrolled.zoom;
            expect(Math.abs(dx) < 1e-6 || Math.abs(Math.abs(dx) - w) < 1e-6).toBe(true);
            expect(Math.abs(dy) < 1e-6 || Math.abs(Math.abs(dy) - h) < 1e-6).toBe(true);
            if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) exact++;
        });
        // A small scroll wraps only the few at the trailing edges.
        expect(exact).toBeGreaterThan(rain.drops.length * 0.9);
    });

    it('…and by the zoom: a drop stays over the same point while the wheel turns', () => {
        const rain = field(DUNGEON, { flat: true });
        const middle = rain.drops.filter(d => Math.abs(d.x - 640) < 200 && Math.abs(d.y - 360) < 100);
        expect(middle.length).toBeGreaterThan(0);
        const before = middle.map(drop => canvasToWorld(VIEW, drop));
        const zoomed = { ...VIEW, zoom: 4 };
        rain.follow(zoomed);
        middle.forEach((drop, i) => {
            const now = canvasToWorld(zoomed, drop);
            expect(now.x).toBeCloseTo(before[i].x, 9);
            expect(now.y).toBeCloseTo(before[i].y, 9);
        });
    });

    it('a camera that follows the leader slides the rain the other way on screen, by the scroll times the zoom', () => {
        const rain = field(DUNGEON, { flat: true });
        const before = rain.drops.map(d => ({ x: d.x, y: d.y }));
        rain.follow({ ...VIEW, scrollX: VIEW.scrollX + 5 });
        const { x, w } = rain.bounds();
        rain.drops.forEach((drop, i) => {
            expect(drop.x).toBeCloseTo(wrapInto(before[i].x - 5 * VIEW.zoom, x, w), 9);
            expect(drop.y).toBeCloseTo(before[i].y, 9);
        });
    });

    it('still falls along its own velocity between camera moves', () => {
        const rain = field(DUNGEON, { flat: true });
        const drop = rain.drops.find(d => d.age + 0.016 < d.life && d.y < 500 && d.x > 100 && d.x < 1100)!;
        const world = canvasToWorld(VIEW, drop);
        const moved = { ...VIEW, scrollX: VIEW.scrollX + 3 };
        rain.follow(moved);
        rain.step(16);
        const now = canvasToWorld(moved, drop);
        expect((now.x - world.x) * VIEW.zoom).toBeCloseTo(drop.vx * 0.016, 6);
        expect((now.y - world.y) * VIEW.zoom).toBeCloseTo(drop.vy * 0.016, 6);
    });

    it('a ring stays where its drop landed, and goes when the camera leaves it behind', () => {
        const rain = field(DUNGEON, { flat: true });
        rain.prewarm(1000);
        expect(rain.splashes.length).toBeGreaterThan(0);
        const before = rain.splashes.map(s => ({ splash: s, world: canvasToWorld(VIEW, s) }));
        const scrolled = { ...VIEW, scrollX: VIEW.scrollX - 7, scrollY: VIEW.scrollY + 3 };
        rain.follow(scrolled);
        for (const { splash, world } of before) {
            if (!rain.splashes.includes(splash)) continue;
            const now = canvasToWorld(scrolled, splash);
            expect(now.x).toBeCloseTo(world.x, 9);
            expect(now.y).toBeCloseTo(world.y, 9);
        }
        rain.follow({ ...scrolled, scrollX: scrolled.scrollX + 10_000 });
        expect(rain.splashes).toHaveLength(0);
    });
});

describe('the field covers the view and no more, at a constant count', () => {
    it('a drop is only ever wrapped out of sight: none pops into the view mid-fall', () => {
        const rain = field(DUNGEON, { flat: true });
        const seen = (p: { x: number; y: number }) => p.x >= 0 && p.x <= VIEW.width && p.y >= 0 && p.y <= VIEW.height;
        let wraps = 0;
        for (let t = 0; t < 240; t++) {
            // The camera creeps along a diagonal: every frame a follow, every frame a fall.
            const before = rain.drops.map(d => ({ head: { x: d.x, y: d.y }, tail: rain.tail(d) }));
            rain.follow({ ...VIEW, scrollX: VIEW.scrollX + t * 2, scrollY: VIEW.scrollY - t });
            rain.drops.forEach((drop, i) => {
                const jumped = Math.abs(drop.x - before[i].head.x) > 100 || Math.abs(drop.y - before[i].head.y) > 100;
                if (!jumped) return;
                wraps++;
                expect(seen(before[i].head) || seen(before[i].tail)).toBe(false);
                expect(seen(drop) || seen(rain.tail(drop))).toBe(false);
            });
            rain.step(16);
        }
        expect(wraps).toBeGreaterThan(0);
    });

    it('wrap keeps the count constant through any pan, and every drop inside the field', () => {
        const rain = field();
        const count = rain.drops.length;
        expect(count).toBeGreaterThan(20);
        let view = VIEW;
        for (const [dx, dy] of [[3, 0], [-40, 12], [1500, -900], [0.5, 0.25], [-12_000, 30_000]]) {
            view = { ...view, scrollX: view.scrollX + dx, scrollY: view.scrollY + dy };
            rain.follow(view);
            rain.step(16);
            expect(rain.drops).toHaveLength(count);
            const { x, y, w, h } = rain.bounds();
            for (const drop of rain.drops) {
                expect(drop.x).toBeGreaterThanOrEqual(x - Math.abs(drop.vx) * 0.1);
                expect(drop.x).toBeLessThan(x + w + Math.abs(drop.vx) * 0.1);
                expect(drop.y).toBeGreaterThanOrEqual(y);
                expect(drop.y).toBeLessThan(y + h + drop.vy * 0.1);
            }
        }
    });

    it('a far trip leaves the rain as spread over the view as it was', () => {
        const rain = field();
        rain.follow({ ...VIEW, scrollX: VIEW.scrollX + 54_321, scrollY: VIEW.scrollY - 9_876 });
        const left = rain.drops.filter(d => d.x < 640).length;
        expect(left / rain.drops.length).toBeGreaterThan(0.3);
        expect(left / rain.drops.length).toBeLessThan(0.7);
    });

    it('the cost does not grow with the map: the count is the view\'s, wherever the camera is', () => {
        const here = field();
        const far = field();
        far.follow({ ...VIEW, scrollX: 90_000, scrollY: 40_000 });
        expect(far.drops.length).toBe(here.drops.length);
        expect(here.drops.length).toBe(RainField.dropCount(DUNGEON!, VIEW.width, VIEW.height));
    });
});

describe('parallax: the ground at 1, a nearer layer a little faster, never 0', () => {
    it.each(PROFILES)('%s: most drops ride at 1, the near share a little over it', (_name, profile) => {
        expect(profile.nearLayer.parallax).toBeGreaterThanOrEqual(1);
        expect(profile.nearLayer.parallax).toBeLessThanOrEqual(1.25);
        expect(profile.nearLayer.share).toBeLessThan(0.5);
        const rain = field(profile);
        const near = rain.drops.filter(d => d.parallax !== 1);
        expect(near.length).toBeLessThan(rain.drops.length / 2);
        for (const drop of near) expect(drop.parallax).toBe(profile.nearLayer.parallax);
        // The near ones are the longest (the deepest drops are the nearest).
        if (near.length > 0) {
            const shortestNear = Math.min(...near.map(d => d.length));
            const ground = rain.drops.filter(d => d.parallax === 1).map(d => d.length);
            expect(shortestNear).toBeGreaterThanOrEqual(Math.max(...ground) - 1e-9);
        }
    });

    it('a near drop moves the same way as the ground under a scroll, a little further', () => {
        const rain = field();
        const near = rain.drops.find(d => d.parallax > 1 && d.x > 200 && d.x < 1000)!;
        const ground = rain.drops.find(d => d.parallax === 1 && d.x > 200 && d.x < 1000)!;
        const [nx, gx] = [near.x, ground.x];
        rain.follow({ ...VIEW, scrollX: VIEW.scrollX + 10 });
        expect(ground.x - gx).toBeCloseTo(-10 * VIEW.zoom, 9);
        expect(near.x - nx).toBeCloseTo(-10 * VIEW.zoom * near.parallax, 9);
    });
});

describe('ready when first seen', () => {
    it('prewarm leaves drops at every stage of their fall and rings already spreading', () => {
        const rain = field();
        rain.prewarm(1000);
        const share = rain.drops.map(d => d.age / d.life);
        expect(Math.min(...share)).toBeLessThan(0.2);
        expect(Math.max(...share)).toBeGreaterThan(0.8);
        expect(rain.splashes.length).toBeGreaterThan(0);
        expect(rain.splashes.some(s => s.ageMs > 0)).toBe(true);
    });

    it('prewarm is deterministic for a stream, and runs no longer than asked', () => {
        const a = field();
        const b = field();
        a.prewarm(500);
        for (let t = 0; t < 30; t++) b.step(1000 / 60);
        expect(a.drops).toHaveLength(b.drops.length);
        a.drops.forEach((drop, i) => {
            expect(drop.x).toBeCloseTo(b.drops[i].x, 6);
            expect(drop.y).toBeCloseTo(b.drops[i].y, 6);
        });
    });

    it('the first follow only records the view', () => {
        const rain = new RainField({ profile: DUNGEON!, velocity: { x: 0, y: 500 }, pixelScale: 2, random: mulberry32(3) });
        rain.resize(VIEW.width, VIEW.height);
        const before = rain.drops.map(d => [d.x, d.y]);
        rain.follow(VIEW);
        expect(rain.drops.map(d => [d.x, d.y])).toEqual(before);
    });
});
