import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import type { LanternWallRow } from '../../../story/lib/lantern-wall';
import { LANTERN_WALL_POINT } from './square-lantern-wall';
import { LanternWallScenery } from './square-lantern-wall-art';
import {
    LANTERN_WALL_CELL,
    LANTERN_WALL_CORD,
    LANTERN_WALL_HOOKS,
    LANTERN_WALL_SHEET,
    hungLanterns,
    lanternSway,
} from './square-lantern-wall-crescent';

/** The lantern wall's crescent moon (owner, 2026-12-22): what hangs where, how it is lit, and how it moves. */

const SHEET = decodePng(
    new Uint8Array(readFileSync('docs/reference/lantern-wall/staging/feature/lantern-wall/crescent.png')),
    buffer => new Uint8Array(inflateSync(buffer)),
);
const solid = (x: number, y: number) => SHEET.data[(y * SHEET.width + x) * 4 + 3] === 255;

const other = (word: string): LanternWallRow => ({ kind: 'other', text: { kind: 'word', word: word as never } });
const own = (word: string): LanternWallRow => ({ kind: 'own', text: { kind: 'word', word: word as never } });

describe('the lantern wall crescent: the sheet', () => {
    /** The moon's solid columns on a row of the frame, as runs. */
    const runs = (y: number) => {
        const found: { x0: number; x1: number }[] = [];
        for (let x = 0; x < LANTERN_WALL_SHEET.frame.w; x++) {
            if (!solid(x, y)) continue;
            const last = found.at(-1);
            if (last && last.x1 === x - 1) last.x1 = x;
            else found.push({ x0: x, x1: x });
        }
        return found;
    };

    it('is a crescent: thick at its lower left, open to the upper right, both horns run out thin (owner, 2026-12-22)', () => {
        const { moon } = LANTERN_WALL_SHEET;
        // Halfway up only the left limb stands: the moon is open on its right.
        const middle = runs(23);
        expect(middle).toHaveLength(1);
        expect(middle[0].x0).toBe(moon.x0);
        expect(middle[0].x1).toBeLessThan(16);
        // The lower horn's point, outline and all, on the far right, and well under the top.
        const lower = runs(31).at(-1)!;
        expect(lower.x0).toBeGreaterThan(38);
        expect(lower.x1 - lower.x0).toBeLessThanOrEqual(4);
        // The upper one's, past the middle of the frame.
        const upper = runs(3).at(-1)!;
        expect(upper.x1).toBeGreaterThan(28);
        // Thinner at either end than at its thickest.
        expect(middle[0].x1 - middle[0].x0).toBeGreaterThan(lower.x1 - lower.x0);
    });

    it('is whole on its canvas: clear columns on both sides and nothing on the first row', () => {
        const { moon, frame } = LANTERN_WALL_SHEET;
        const rows = Array.from({ length: frame.h }, (_, y) => y);
        expect(rows.some(y => solid(moon.x0 - 1, y) || solid(moon.x1 + 1, y))).toBe(false);
        expect(rows.some(y => solid(moon.x0, y))).toBe(true);
        expect(rows.some(y => solid(moon.x1, y))).toBe(true);
        expect(runs(0)).toEqual([]);
    });

    it('hangs three lanterns on cords from its upper horn, none over another and none cut off', () => {
        const { frame, moon } = LANTERN_WALL_SHEET;
        const { w, h, mid } = LANTERN_WALL_CELL;
        const boxes = LANTERN_WALL_HOOKS.map(({ dx, y, cord }) => {
            const x = frame.w / 2 + dx;
            // The cord leaves a pixel of the moon, and hangs under it in the open.
            expect(solid(x, y) || solid(x, y - 1), `hook ${dx}`).toBe(true);
            expect(cord).toBeLessThanOrEqual(LANTERN_WALL_CORD.h);
            return { x: x - mid, y: y + cord };
        });
        expect(boxes).toHaveLength(3);
        for (const box of boxes) {
            expect(box.x).toBeGreaterThan(moon.x0);
            expect(box.x + w - 1).toBeLessThan(moon.x1);
        }
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
            expect(Math.abs(a.x - b.x) >= w || Math.abs(a.y - b.y) >= h).toBe(true);
        }));
        // The lowest hangs clear of the bowl of the moon.
        const lowest = boxes.reduce((low, box) => (box.y > low.y ? box : low));
        for (let x = lowest.x; x < lowest.x + w; x++) expect(solid(x, lowest.y + h), `under ${x}`).toBe(false);
    });

    it("hangs yours first, and keeps the last hook for the list's blank lantern when it would not fit", () => {
        const rows = [own('dusk'), other('a'), other('b'), other('c'), other('blank')];
        expect(hungLanterns(rows, 3)).toEqual([
            { own: true, blank: false },
            { own: false, blank: false },
            { own: false, blank: true },
        ]);
        expect(hungLanterns(rows, 5).map(lantern => lantern.blank)).toEqual([false, false, false, false, true]);
        expect(hungLanterns([own('blank'), other('a'), other('blank')], 2).map(lantern => lantern.blank)).toEqual([true, false]);
        expect(hungLanterns([])).toEqual([]);
    });
});

function mount(reducedMotion: boolean) {
    const images: { frame: string; alpha: number; x: number; destroyed: boolean }[] = [];
    const frames = new Set<string>();
    const image = (x: number, _y: number, _key: string, frame: string) => {
        const made: Record<string, unknown> & { frame: string; alpha: number; x: number; destroyed: boolean } = { frame, alpha: 1, x, destroyed: false };
        for (const method of ['setOrigin', 'setDepth', 'setDisplaySize', 'setTint', 'setBlendMode']) made[method] = () => made;
        made['setAlpha'] = (alpha: number) => Object.assign(made, { alpha });
        made['setX'] = (to: number) => Object.assign(made, { x: to });
        made['destroy'] = () => (made.destroyed = true);
        images.push(made);
        return made;
    };
    const scene = {
        add: { image },
        textures: {
            get: () => ({ has: (name: string) => frames.has(name), add: (name: string) => frames.add(name) }),
        },
        time: { now: 0 },
    };
    let dusk = 0;
    const wall = new LanternWallScenery(scene as unknown as Phaser.Scene, {
        lanterns: hungLanterns([own('dusk'), other('dream'), other('blank')]),
        haloDepth: 10,
        duskMix: () => dusk,
        reducedMotion: () => reducedMotion,
    });
    return { wall, images, lit: () => images.filter(entry => entry.frame?.endsWith('-lit')).map(entry => entry.alpha), dusk: (value: number) => (dusk = value) };
}

describe('the lantern wall crescent: the light', () => {
    afterEach(() => vi.restoreAllMocks());

    it('hangs plain unlit paper by day, one ribbon on yours, the blank one white', () => {
        const { images, lit, wall } = mount(false);
        expect(images.map(entry => entry.frame)).toEqual([
            'frame',
            'cord:2', 'red', 'red-lit', 'ribbon', 'cord:1:swing',
            'cord:9', 'red', 'red-lit', 'cord:9:swing',
            'cord:4', 'blank', 'blank-lit', 'cord:3:swing',
        ]);
        expect(lit()).toEqual([0, 0, 0]);
        expect(wall.lights().every(light => light.level === 0)).toBe(true);
    });

    it('lights every lantern by the end of dusk, each a light in the square with one pool for the ground', () => {
        const { lit, wall, dusk } = mount(true);
        dusk(BALANCE.lanternWall.candles.onDusk.to);
        wall.update(1_000);
        expect(lit()).toEqual([1, 1, 1]);
        const [pool, moon, ...cores] = wall.lights();
        expect(moon).toMatchObject({ id: 'lantern-wall:moon', level: 1 });
        expect(moon.radius).toBeLessThan(pool.radius);
        expect(pool).toMatchObject({ id: 'lantern-wall:pool', x: LANTERN_WALL_POINT.x, level: 1 });
        expect(cores).toHaveLength(3);
        expect(cores.every(light => light.level === 1 && light.radius < pool.radius)).toBe(true);
    });

    it('breathes slightly once lit, and holds still under reduced motion', () => {
        const levels = (reducedMotion: boolean) => {
            const { wall, dusk } = mount(reducedMotion);
            dusk(1);
            wall.update(1_000); // Lit here; sampled long after they have all caught.
            return Array.from({ length: 40 }, (_, i) => {
                wall.update(10_000 + i * 250);
                return wall.lights()[2].level;
            });
        };
        expect(new Set(levels(true))).toEqual(new Set([1]));
        const moving = levels(false);
        expect(new Set(moving).size).toBeGreaterThan(5);
        const amount = BALANCE.lanternWall.candles.flickerAmount;
        for (const level of moving) expect(Math.abs(level - 1)).toBeLessThanOrEqual(amount + 1e-9);
    });

    it('sways each lantern a whole pixel on its cord, its ribbon and the lower half of the cord with it, and neither the moon nor the upper half', () => {
        const { wall, images } = mount(false);
        const rest = images.map(entry => entry.x);
        const seen = new Set<number>();
        for (let time = 0; time < 20_000; time += 100) {
            wall.update(time);
            const [frame, cord, red, lit, ribbon, swing] = images.map((entry, index) => entry.x - rest[index]);
            expect([frame, cord]).toEqual([0, 0]);
            expect([lit, ribbon, swing]).toEqual([red, red, red]);
            seen.add(images[2].x + LANTERN_WALL_CELL.mid - LANTERN_WALL_POINT.x - LANTERN_WALL_HOOKS[0].dx);
        }
        expect([...seen].sort((a, b) => a - b)).toEqual([-1, 0, 1]);
    });

    it('never swings one lantern over its neighbor', () => {
        const { w, h } = LANTERN_WALL_CELL;
        for (let time = 0; time < 120_000; time += 50) {
            const hung = LANTERN_WALL_HOOKS.map(({ dx, y, cord }) => ({ x: dx + lanternSway(time, dx, BALANCE.lanternWall.swayPeriodMs), y: y + cord }));
            hung.forEach((a, i) => hung.slice(i + 1).forEach(b => {
                expect(Math.abs(a.x - b.x) >= w || Math.abs(a.y - b.y) >= h).toBe(true);
            }));
        }
    });

    it('hangs still under reduced motion', () => {
        const { wall, images } = mount(true);
        const rest = images.map(entry => entry.x);
        for (let time = 0; time < 5_000; time += 250) {
            wall.update(time);
            expect(images.map(entry => entry.x)).toEqual(rest);
        }
    });

    it('takes everything it drew down', () => {
        const { wall, images } = mount(false);
        wall.destroy();
        expect(images.every(entry => entry.destroyed)).toBe(true);
    });
});
