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
    LANTERN_WALL_HOOKS,
    LANTERN_WALL_SHEET,
    hungLanterns,
    lanternSway,
} from './square-lantern-wall-ring';

/** The lantern wall's moon ring (the owner's pick, 2026-12-22): what hangs where, how it is lit, and how it moves. */

const SHEET = decodePng(
    new Uint8Array(readFileSync('docs/reference/lantern-wall/staging/feature/lantern-wall/moon.png')),
    buffer => new Uint8Array(inflateSync(buffer)),
);
const solid = (x: number, y: number) => SHEET.data[(y * SHEET.width + x) * 4 + 3] === 255;

const other = (word: string): LanternWallRow => ({ kind: 'other', text: { kind: 'word', word: word as never } });
const own = (word: string): LanternWallRow => ({ kind: 'own', text: { kind: 'word', word: word as never } });

describe('the lantern wall ring: the sheet', () => {
    it('is a full circle, as round at its sides as at its foot, with nothing cut off by the frame (owner, 2026-12-22)', () => {
        const { ring, frame } = LANTERN_WALL_SHEET;
        const width = ring.x1 - ring.x0 + 1;
        const rows = Array.from({ length: frame.h }, (_, y) => y);
        const columns = Array.from({ length: frame.w }, (_, x) => x);
        // Clear of the canvas on both sides, so no edge is a cut.
        expect(rows.some(y => solid(ring.x0 - 1, y) || solid(ring.x1 + 1, y))).toBe(false);
        const left = rows.filter(y => solid(ring.x0, y));
        const right = rows.filter(y => solid(ring.x1, y));
        expect(left).toEqual(right);
        expect(left.length).toBeLessThanOrEqual(8);
        // As tall as it is wide, about the row its sides are widest on.
        const middle = (left[0] + left[left.length - 1] + 1) / 2;
        const foot = middle + width / 2 - 1;
        expect(columns.filter(x => x > 16 && x < 34 && solid(x, foot))).toHaveLength(left.length);
        expect(columns.filter(x => x > 16 && x < 34 && solid(x, foot + 1))).toEqual([]);
    });

    it('hangs five lanterns inside its frame, none over another', () => {
        const { frame } = LANTERN_WALL_SHEET;
        const { w, h } = LANTERN_WALL_CELL;
        const boxes = LANTERN_WALL_HOOKS.map(({ dx, y }) => ({ x: frame.w / 2 + dx - w / 2, y }));
        expect(boxes).toHaveLength(5);
        for (const box of boxes) {
            expect(box.x).toBeGreaterThan(LANTERN_WALL_SHEET.ring.x0);
            expect(box.x + w - 1).toBeLessThan(LANTERN_WALL_SHEET.ring.x1);
        }
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
            expect(Math.abs(a.x - b.x) >= w || Math.abs(a.y - b.y) >= h).toBe(true);
        }));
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

describe('the lantern wall ring: the light', () => {
    afterEach(() => vi.restoreAllMocks());

    it('hangs plain unlit paper by day, one ribbon on yours, the blank one white', () => {
        const { images, lit, wall } = mount(false);
        expect(images.map(entry => entry.frame)).toEqual([
            'frame', 'red:cap', 'red', 'red-lit', 'ribbon', 'red:cap', 'red', 'red-lit', 'blank:cap', 'blank', 'blank-lit',
        ]);
        expect(lit()).toEqual([0, 0, 0]);
        expect(wall.lights().every(light => light.level === 0)).toBe(true);
    });

    it('lights every lantern by the end of dusk, each a light in the square with one pool for the ground', () => {
        const { lit, wall, dusk } = mount(true);
        dusk(BALANCE.lanternWall.candles.onDusk.to);
        wall.update(1_000);
        expect(lit()).toEqual([1, 1, 1]);
        const [pool, ...cores] = wall.lights();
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
                return wall.lights()[1].level;
            });
        };
        expect(new Set(levels(true))).toEqual(new Set([1]));
        const moving = levels(false);
        expect(new Set(moving).size).toBeGreaterThan(5);
        const amount = BALANCE.lanternWall.candles.flickerAmount;
        for (const level of moving) expect(Math.abs(level - 1)).toBeLessThanOrEqual(amount + 1e-9);
    });

    it('sways each lantern a whole pixel on its hook, its ribbon with it, and neither the frame nor its cap', () => {
        const { wall, images } = mount(false);
        const rest = images.map(entry => entry.x);
        const seen = new Set<number>();
        for (let time = 0; time < 20_000; time += 100) {
            wall.update(time);
            const [frame, cap, red, lit, ribbon] = images.map((entry, index) => entry.x - rest[index]);
            expect([frame, cap]).toEqual([0, 0]);
            expect([lit, ribbon]).toEqual([red, red]);
            seen.add(images[2].x + LANTERN_WALL_CELL.w / 2 - LANTERN_WALL_POINT.x - LANTERN_WALL_HOOKS[0].dx);
        }
        expect([...seen].sort((a, b) => a - b)).toEqual([-1, 0, 1]);
    });

    it('never swings one lantern over its neighbor', () => {
        const rows = [LANTERN_WALL_HOOKS.slice(0, 2), LANTERN_WALL_HOOKS.slice(2)];
        for (let time = 0; time < 120_000; time += 50) {
            for (const row of rows) {
                const xs = row.map(({ dx }) => dx + lanternSway(time, dx, BALANCE.lanternWall.swayPeriodMs));
                for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(LANTERN_WALL_CELL.w);
            }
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
