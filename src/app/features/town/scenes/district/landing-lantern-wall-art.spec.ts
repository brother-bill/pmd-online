import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import type { LanternWallRow } from '../../../story/lib/lantern-wall';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import { LANTERN_WALL_POINT } from './landing-lantern-wall';
import { LanternWallScenery, lanternWallLightBox, relitAt } from './landing-lantern-wall-art';
import {
    CRESCENT_LOOK,
    CRESCENT_PATH,
    DRAWN_SHEET,
    DRAWN_WALL_SLOTS,
    LANTERN_WALL_CELLS,
    drawnWallLook,
    hungLanterns,
    lanternSway,
    paintDrawnWall,
    type LanternWallLook,
} from './landing-lantern-wall-looks';

/** The lantern wall's crescent moon (owner, 2026-12-22) and the wall drawn in code: what hangs where, how it is lit, and how it moves. */

const SHEET = decodePng(
    new Uint8Array(readFileSync(`docs/reference/lantern-wall/staging/${CRESCENT_PATH}`)),
    buffer => new Uint8Array(inflateSync(buffer)),
);
const solid = (x: number, y: number) => SHEET.data[(y * SHEET.width + x) * 4 + 3] === 255;

const other = (word: string): LanternWallRow => ({ kind: 'other', text: { kind: 'word', word: word as never } });
const own = (word: string): LanternWallRow => ({ kind: 'own', text: { kind: 'word', word: word as never } });

describe('the lantern wall crescent: the sheet', () => {
    /** The moon's solid columns on a row of the frame, as runs. */
    const runs = (y: number) => {
        const found: { x0: number; x1: number }[] = [];
        for (let x = 0; x < CRESCENT_LOOK.frame.w; x++) {
            if (!solid(x, y)) continue;
            const last = found.at(-1);
            if (last && last.x1 === x - 1) last.x1 = x;
            else found.push({ x0: x, x1: x });
        }
        return found;
    };

    it('is a crescent: thick at its lower left, open to the upper right, both horns run out thin (owner, 2026-12-22)', () => {
        const { solid: moon } = CRESCENT_LOOK;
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
        const { solid: moon, frame } = CRESCENT_LOOK;
        const rows = Array.from({ length: frame.h }, (_, y) => y);
        expect(rows.some(y => solid(moon.x0 - 1, y) || solid(moon.x1 + 1, y))).toBe(false);
        expect(rows.some(y => solid(moon.x0, y))).toBe(true);
        expect(rows.some(y => solid(moon.x1, y))).toBe(true);
        expect(runs(0)).toEqual([]);
    });

    it("is bedded in the ground: worn grass wider than the foot, its shadow right under the foot's last row, nothing on the sheet black", () => {
        const { feet, frame, ground } = CRESCENT_LOOK;
        const worn = (y: number) => Array.from({ length: frame.w }, (_, x) => x).filter(x => solid(x, ground.y + y));
        // The row the feet line is on.
        const under = worn(ground.rise);
        for (let x = feet.x0; x <= feet.x1; x++) expect(under, `under column ${x}`).toContain(x);
        const all = Array.from({ length: ground.h }, (_, y) => worn(y)).flat();
        expect(Math.min(...all)).toBeLessThan(feet.x0);
        expect(Math.max(...all)).toBeGreaterThan(feet.x1);
        expect(LANTERN_WALL_POINT.y - ground.rise + ground.h).toBeLessThanOrEqual(432);
        // The Landing's painting has no black lines, so neither has this.
        for (let i = 0; i < SHEET.data.length; i += 4) {
            if (SHEET.data[i + 3]) expect(Math.max(SHEET.data[i], SHEET.data[i + 1], SHEET.data[i + 2])).toBeGreaterThan(80);
        }
    });

    it('hangs three lanterns on cords from its upper horn, none over another and none cut off', () => {
        const { cord: cords, frame, hooks, solid: moon } = CRESCENT_LOOK;
        const { w, h, mid } = CRESCENT_LOOK.cell;
        const boxes = hooks.map(({ dx, y, cord }) => {
            const x = frame.w / 2 + dx;
            // The cord leaves a pixel of the moon, and hangs under it in the open.
            expect(solid(x, y) || solid(x, y - 1), `hook ${dx}`).toBe(true);
            expect(cord).toBeLessThanOrEqual(cords.h);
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
        expect(hungLanterns([], 3)).toEqual([]);
    });
});

describe('the drawn wall: its sheet, while the crescent is not here', () => {
    const fills: { colour: string; x: number; y: number; w: number; h: number }[] = [];
    const ctx = {
        fillStyle: '',
        fillRect(x: number, y: number, w: number, h: number) {
            fills.push({ colour: this.fillStyle, x, y, w, h });
        },
    };
    paintDrawnWall(ctx);
    const look = drawnWallLook(DRAWN_WALL_SLOTS);

    it('is painted inside its sheet, every piece in its own cell', () => {
        for (const { x, y, w, h } of fills) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(x + w).toBeLessThanOrEqual(DRAWN_SHEET.w);
            expect(y + h).toBeLessThanOrEqual(DRAWN_SHEET.h);
        }
        LANTERN_WALL_CELLS.forEach((_, index) => {
            const { cell } = look;
            expect(fills.some(fill => fill.x >= cell.x && fill.x < cell.x + cell.w && fill.y >= index * cell.step && fill.y < (index + 1) * cell.step)).toBe(true);
        });
        expect(LANTERN_WALL_CELLS.length * look.cell.step - look.cell.step + look.ribbon.h).toBeLessThanOrEqual(DRAWN_SHEET.h);
    });

    it('hangs up to ten: five to a string, a lone one in the middle, all between the posts and over the ground', () => {
        expect(look.hooks).toHaveLength(10);
        expect(drawnWallLook(40).hooks).toHaveLength(10);
        expect(drawnWallLook(1).hooks[0].dx).toBe(0);
        const three = drawnWallLook(3).hooks.map(hook => hook.dx);
        expect(three).toEqual([-three[2], 0, three[2]]);
        const { cell, frame } = look;
        for (const { dx, y, cord } of look.hooks) {
            expect(frame.w / 2 + dx - cell.mid).toBeGreaterThanOrEqual(4);
            expect(frame.w / 2 + dx - cell.mid + cell.w).toBeLessThanOrEqual(frame.w - 4);
            expect(y + cord + cell.h).toBeLessThan(frame.h - frame.shadow);
        }
    });
});

interface FakeImage {
    readonly key: string;
    readonly frame?: string;
    alpha: number;
    x: number;
    depth: number;
    destroyed: boolean;
}

function mount(reducedMotion: boolean, look: LanternWallLook = CRESCENT_LOOK, relight = false) {
    const images: FakeImage[] = [];
    const frames = new Set<string>();
    const image = (x: number, _y: number, key: string, frame?: string) => {
        const made: Record<string, unknown> & FakeImage = { key, frame, alpha: 1, x, depth: 0, destroyed: false };
        for (const method of ['setOrigin', 'setDisplaySize', 'setTint', 'setBlendMode']) made[method] = () => made;
        for (const field of ['alpha', 'x', 'depth'] as const) {
            made[`set${field[0].toUpperCase()}${field.slice(1)}`] = (value: number) => Object.assign(made, { [field]: value });
        }
        made['destroy'] = () => (made.destroyed = true);
        images.push(made);
        return made;
    };
    const scene = {
        add: { image },
        textures: {
            get: () => ({ has: (name: string) => frames.has(name), add: (name: string) => frames.add(name) }),
            exists: () => true,
            addCanvas: () => ({}),
        },
        time: { now: 0 },
    };
    let dusk = 0;
    let staged = false;
    const wall = new LanternWallScenery(scene as unknown as Phaser.Scene, {
        look,
        lanterns: hungLanterns([own('dusk'), other('dream'), other('blank')], look.hooks.length),
        duskMix: () => dusk,
        reducedMotion: () => reducedMotion,
        stagedNight: () => staged,
        ...(relight ? { relight: { painting: 'painting', ambient: () => ({ r: 0.5, g: 0.4, b: 0.7 }) } } : {}),
    });
    const named = (...names: string[]) => images.filter(entry => entry.frame !== undefined && names.includes(entry.frame));
    return {
        wall,
        images,
        frames,
        named,
        glows: () => images.filter(entry => entry.frame === undefined),
        lit: () => named('red-lit', 'blank-lit').map(entry => entry.alpha),
        dusk: (value: number) => (dusk = value),
        stage: (value: boolean) => (staged = value),
    };
}

describe('the lantern wall: the light', () => {
    afterEach(() => vi.restoreAllMocks());

    it('hangs plain unlit paper by day, one ribbon on yours, the blank one white, and gives no light at all', () => {
        const { glows, lit, named, wall } = mount(false);
        expect(named('frame')).toHaveLength(1);
        expect(named('red', 'blank').map(entry => entry.frame)).toEqual(['red', 'red', 'blank']);
        expect(named('ribbon').map(entry => entry.alpha)).toEqual([1, 0]);
        expect(lit()).toEqual([0, 0, 0]);
        expect(glows()).toHaveLength(6);
        expect(glows().every(entry => entry.alpha === 0)).toBe(true);
        expect(wall.lights().every(light => light.level === 0)).toBe(true);
    });

    it('hands the night everything that is only lit up, and none of what gives light', () => {
        const { images, wall } = mount(false);
        const graded = wall.graded() as unknown as FakeImage[];
        expect(graded.map(entry => entry.frame).sort()).toEqual(
            ['frame', 'ground', 'cord:1', 'cord:2', 'cord:9', 'cord:9', 'cord:3', 'cord:4', 'red', 'red', 'blank', 'ribbon'].sort(),
        );
        const givers = images.filter(entry => !graded.includes(entry));
        expect(givers.map(entry => entry.frame ?? 'glow').sort()).toEqual(
            ['red-lit', 'red-lit', 'blank-lit', 'ribbon', ...Array.from({ length: 6 }, () => 'glow')].sort(),
        );
        // The papers and halos stand over the light they throw; the glimmer lies on the water, under everything.
        for (const entry of givers.filter(one => one.frame)) expect(entry.depth).toBeGreaterThan(DISTRICT_LIGHTING_DEPTHS.lightMap);
        for (const entry of graded) expect(entry.depth).toBeLessThan(DISTRICT_LIGHTING_DEPTHS.lightMap);
    });

    it("cuts every piece of its sheet before the first is graded (the night's copy is baked once, with the pieces there are)", () => {
        const { frames } = mount(false);
        for (const name of ['frame', 'ground', ...LANTERN_WALL_CELLS]) expect(frames.has(name), name).toBe(true);
    });

    it('lights every lantern by the end of dusk, each a light of its own with one pool for the ground', () => {
        const { lit, wall, dusk, glows } = mount(true);
        dusk(BALANCE.lanternWall.candles.onDusk.to);
        wall.update(1_000);
        expect(lit()).toEqual([1, 1, 1]);
        expect(glows().every(entry => entry.alpha > 0)).toBe(true);
        const [spill, pool, moon, ...cores] = wall.lights();
        // The spill is wider and fainter than the pool, so the light runs out without an edge.
        expect(spill.radius).toBeGreaterThan(pool.radius * 1.4);
        expect(spill.strength).toBeLessThan(pool.strength);
        expect(moon).toMatchObject({ id: 'lantern-wall:moon', level: 1 });
        expect(moon.radius).toBeLessThan(pool.radius);
        expect(pool).toMatchObject({ id: 'lantern-wall:pool', x: LANTERN_WALL_POINT.x, level: 1 });
        expect(cores).toHaveLength(3);
        expect(cores.every(light => light.level === 1 && light.radius < pool.radius)).toBe(true);
        // Everything it lights is inside the box its layer covers.
        const box = lanternWallLightBox();
        for (const light of wall.lights()) {
            expect(light.x - light.radius).toBeGreaterThanOrEqual(box.x);
            expect(light.x + light.radius).toBeLessThanOrEqual(box.x + box.w);
            expect(light.y - light.radius).toBeGreaterThanOrEqual(box.y);
            expect(light.y + light.radius).toBeLessThanOrEqual(box.y + box.h);
        }
    });

    it("brings the day's own art back under the light, as strongly as it falls, and none of it by day", () => {
        const { dusk, images, wall } = mount(true, CRESCENT_LOOK, true);
        // The painting round the wall, the ground under it, and a second frame over the graded one.
        const day = () => images.filter(entry => entry.key.startsWith('lantern-wall:day:') || (['frame', 'ground'].includes(entry.frame ?? '') && !(wall.graded() as unknown as FakeImage[]).includes(entry)));
        expect(day()).toHaveLength(3);
        expect(day().every(entry => entry.alpha === 0)).toBe(true);
        dusk(1);
        wall.update(1_000);
        expect(day().every(entry => entry.alpha === 1)).toBe(true);
        wall.destroy();
        expect(images.every(entry => entry.destroyed)).toBe(true);
        // Strongest at the wall, nothing at the edge of its light, and no step on the way out.
        const { x, y } = LANTERN_WALL_POINT;
        const out = Array.from({ length: 125 }, (_, px) => relitAt(x + px, y - 11));
        expect(out[0]).toBeGreaterThan(0.85);
        expect(out[120]).toBe(0);
        out.slice(1).forEach((value, i) => expect(Math.abs(value - out[i])).toBeLessThan(0.05));
    });

    it("draws what gives light over a festival's own night, and sets it back after", () => {
        const { named, stage, wall } = mount(true);
        const rest = named('red-lit')[0].depth;
        stage(true);
        wall.update(1_000);
        expect(named('red-lit', 'blank-lit').every(entry => entry.depth > STORY_LIGHT_DEPTH)).toBe(true);
        stage(false);
        wall.update(2_000);
        expect(named('red-lit')[0].depth).toBe(rest);
    });

    it('breathes slightly once lit, and holds still under reduced motion', () => {
        const levels = (reducedMotion: boolean) => {
            const { glows, wall, dusk } = mount(reducedMotion);
            dusk(1);
            wall.update(1_000); // Lit here; sampled long after they have all caught.
            return Array.from({ length: 40 }, (_, i) => {
                wall.update(10_000 + i * 250);
                return { level: wall.lights()[3].level, glows: glows().map(entry => entry.alpha).join() };
            });
        };
        const still = levels(true);
        expect(new Set(still.map(entry => entry.level))).toEqual(new Set([1]));
        expect(new Set(still.map(entry => entry.glows)).size).toBe(1);
        const moving = levels(false);
        expect(new Set(moving.map(entry => entry.level)).size).toBeGreaterThan(5);
        const amount = BALANCE.lanternWall.candles.flickerAmount;
        for (const { level } of moving) expect(Math.abs(level - 1)).toBeLessThanOrEqual(amount + 1e-9);
    });

    it('sways each lantern a whole pixel on its cord, its ribbon, its light and the lower half of the cord with it, and neither the moon nor the upper half', () => {
        const { wall, images } = mount(false);
        const rest = images.map(entry => entry.x);
        const seen = new Set<number>();
        for (let time = 0; time < 20_000; time += 100) {
            wall.update(time);
            // The frame and its ground, then your lantern's pieces, in the order they are made.
            const [frame, ground, upper, ...yours] = images.slice(0, 10).map((entry, index) => entry.x - rest[index]);
            expect([frame, ground, upper]).toEqual([0, 0, 0]);
            expect(new Set(yours).size).toBe(1);
            seen.add(yours[0]);
        }
        expect([...seen].sort((a, b) => a - b)).toEqual([-1, 0, 1]);
    });

    it('never swings one lantern over its neighbor', () => {
        const { cell, hooks } = CRESCENT_LOOK;
        for (let time = 0; time < 120_000; time += 50) {
            const hung = hooks.map(({ dx, y, cord }) => ({ x: dx + lanternSway(time, dx, BALANCE.lanternWall.swayPeriodMs), y: y + cord }));
            hung.forEach((a, i) => hung.slice(i + 1).forEach(b => {
                expect(Math.abs(a.x - b.x) >= cell.w || Math.abs(a.y - b.y) >= cell.h).toBe(true);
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
