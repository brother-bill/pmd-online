import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson, terrainObstacles } from '../../../../../testing/home-zone-maps';
import { reachGrid } from '../../../../../testing/station-reach';
import { campYardSquare, decodeCampHeightfield, type GrayImage } from './camp-heightfield';
import { YARD_LIMIT_BY_CAMP, YARD_PLOT_LARGEST, campYardLimit, yardPlotsUpTo } from '../../../../shared/config/home/yard-plots.config';
import type { CampId } from '../../../../shared/config/camp-id';
import { exteriorSize } from '../../../../shared/lib/home-layout/placement';
import { hitsColliders, yardOrigin } from '../../scenes/base-ground';

/**
 * The camp heightfield (ticket #3303, step 3): the sampler on hand-made
 * fields, then every pilot camp's committed heightmap against its real map
 * — the yard is level, every point a scene stands something on has a
 * height, and nowhere a walker fits is steeper than `CAMP_3D.maxWalkSlope`.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

const config = { texelPx: 8, worldPerPx: 0.5 / 16, heightWorld: 255 / 100 };
/** With `heightWorld` 2.55 a texel value of v stands v/100 units up. */
const field = (w: number, h: number, values: number[]) =>
    decodeCampHeightfield({ w, h, data: Uint8Array.from(values) }, config);

describe('decodeCampHeightfield', () => {
    it('refuses a size its bytes do not fill, or no size at all', () => {
        expect(() => field(2, 2, [1, 2, 3])).toThrow(/needs 4 bytes, got 3/);
        expect(() => field(0, 2, [])).toThrow(/positive integers/);
        expect(() => decodeCampHeightfield({ w: 1.5, h: 2, data: new Uint8Array(3) }, config)).toThrow(/positive integers/);
    });

    it('reads a texel at its centre and holds the edge flat past the outer centres', () => {
        const hf = field(2, 2, [0, 100, 200, 100]);
        expect(hf.widthPx).toBe(16);
        expect(hf.heightPx).toBe(16);
        expect(hf.heightAt(4, 4)).toBeCloseTo(0);
        expect(hf.heightAt(12, 4)).toBeCloseTo(1);
        expect(hf.heightAt(4, 12)).toBeCloseTo(2);
        // Before the first centre and past the last, along both axes.
        expect(hf.heightAt(0, 0)).toBeCloseTo(0);
        expect(hf.heightAt(-50, -50)).toBeCloseTo(0);
        expect(hf.heightAt(16, 4)).toBeCloseTo(1);
        expect(hf.heightAt(1e6, 1e6)).toBeCloseTo(1);
        expect(hf.gradientAt(0, 0)).toEqual({ dx: 0, dz: 0 });
    });

    it('is bilinear between centres', () => {
        const hf = field(2, 2, [0, 100, 200, 100]);
        // Halfway along x on the top row, halfway down on the left column, the middle.
        expect(hf.heightAt(8, 4)).toBeCloseTo(0.5);
        expect(hf.heightAt(4, 8)).toBeCloseTo(1);
        expect(hf.heightAt(8, 8)).toBeCloseTo((0 + 1 + 2 + 1) / 4);
        // (6, 10) is a quarter of the way east and three quarters south of the first centre.
        const tx = 0.25, ty = 0.75;
        expect(hf.heightAt(6, 10)).toBeCloseTo((1 - tx) * (1 - ty) * 0 + tx * (1 - ty) * 1 + (1 - tx) * ty * 2 + tx * ty * 1);
    });

    it('gives a ramp its slope and its normal, per world unit', () => {
        // A ramp east: one unit of rise per texel, a texel 0.25 units wide.
        const hf = field(3, 1, [0, 100, 200]);
        const { dx, dz } = hf.gradientAt(10, 4);
        expect(dx).toBeCloseTo(4);
        expect(dz).toBeCloseTo(0);
        expect(hf.slopeAt(10, 4)).toBeCloseTo(4);
        const n = hf.normalAt(10, 4);
        expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1);
        expect(n.x).toBeLessThan(0); // leans away from the climb
        expect(n.y).toBeGreaterThan(0);
        expect(n.x / n.y).toBeCloseTo(-4);
        expect(n.z).toBeCloseTo(0);
        // A ramp south leans the other axis.
        const south = field(1, 2, [0, 100]).normalAt(4, 8);
        expect(south.z / south.y).toBeCloseTo(-4);
        expect(south.x).toBeCloseTo(0);
    });

    it('lays flat ground level and maps a painting px to a world point on it', () => {
        const hf = field(2, 2, [50, 50, 50, 50]);
        expect(hf.normalAt(5, 5)).toEqual({ x: -0, y: 1, z: -0 });
        expect(hf.slopeAt(5, 5)).toBe(0);
        expect(hf.toWorld(32, 64)).toEqual({ x: 1, y: hf.heightAt(32, 64), z: 2 });
        expect(hf.toWorld(32, 64).y).toBeCloseTo(0.5);
    });

    it('scales a texel of 255 to CAMP_3D.heightWorld by default', () => {
        const hf = decodeCampHeightfield({ w: 1, h: 1, data: Uint8Array.of(255) });
        expect(hf.heightAt(0, 0)).toBeCloseTo(CAMP_3D.heightWorld);
        expect(hf.worldPerPx).toBe(CAMP_3D.worldPerPx);
        expect(hf.texelPx).toBe(CAMP_3D.texelPx);
    });

    it('works on a clamped array as well as a plain one', () => {
        const image: GrayImage = { w: 1, h: 1, data: Uint8ClampedArray.of(100) };
        expect(decodeCampHeightfield(image, config).heightAt(0, 0)).toBeCloseTo(1);
    });
});

describe('campYardSquare', () => {
    it('is the camp\'s own yard limit, centred on the door cell: 19×19 on Forest, Snow, Cliff, Canyon and Cave Stop, 17×17 on the Spring, 15×15 on the Garden (#6142)', () => {
        expect([YARD_PLOT_LARGEST.w, YARD_PLOT_LARGEST.h]).toEqual([19, 19]);
        const sides: Record<CampId, number> = { snow: 19, cliff: 19, canyon: 19, cavestop: 19, forest: 19, spring: 17, garden: 15 };
        expect(Object.keys(sides).sort()).toEqual(Object.keys(YARD_LIMIT_BY_CAMP).sort());
        for (const [camp, cells] of Object.entries(sides) as [CampId, number][]) {
            const side = cells * CELL_PX;
            const square = campYardSquare({ x: 228, y: 204 }, camp);
            expect([square.w, square.h], camp).toEqual([side, side]);
            expect(square.x + side / 2, camp).toBe(228);
            expect(square.y + side / 2, camp).toBe(204);
        }
    });

    it.each(Object.keys(YARD_LIMIT_BY_CAMP) as CampId[])('%s: holds every yard there can be on the camp, each YARD_PLOTS row it sells and each tier\'s own, round the same door', camp => {
        const door = { x: 228, y: 204 };
        const square = campYardSquare(door, camp);
        const radii: readonly number[] = BALANCE.yardRadiusByTier;
        const sizes = [...yardPlotsUpTo(campYardLimit(camp)), ...radii.map((_, tier) => exteriorSize(tier))];
        for (const size of sizes) {
            const origin = yardOrigin(door, 0, size);
            const label = `${size.w}×${size.h}`;
            expect(origin.x, label).toBeGreaterThanOrEqual(square.x);
            expect(origin.y, label).toBeGreaterThanOrEqual(square.y);
            expect(origin.x + size.w * CELL_PX, label).toBeLessThanOrEqual(square.x + square.w);
            expect(origin.y + size.h * CELL_PX, label).toBeLessThanOrEqual(square.y + square.h);
        }
        // The camp's largest row is the square itself.
        expect(yardOrigin(door, 0, campYardLimit(camp))).toEqual({ x: square.x, y: square.y });
    });
});

/**
 * Each pilot camp's painting size and how many reach cells its clearing
 * holds at least: a broken flood cannot pass empty. A camp joins
 * `CAMP_3D_TERRAINS` with a row here, or this table fails to type.
 */
const PILOT_MAPS = {
    forest: { w: 504, h: 552, walkCells: 10_000 },
    cavestop: { w: 456, h: 456, walkCells: 6_000 },
    spring: { w: 600, h: 600, walkCells: 3_000 },
    snow: { w: 600, h: 648, walkCells: 10_000 },
    garden: { w: 408, h: 672, walkCells: 3_000 },
    cliff: { w: 792, h: 528, walkCells: 6_000 },
    canyon: { w: 1152, h: 624, walkCells: 15_000 },
} as const satisfies Partial<Record<(typeof CAMP_3D_TERRAINS)[number], { w: number; h: number; walkCells: number }>>;

it('has a map row for every pilot camp', () => {
    expect(Object.keys(PILOT_MAPS).sort()).toEqual([...CAMP_3D_TERRAINS].sort());
});

describe.each(Object.entries(PILOT_MAPS))('the committed %s heightmap', (terrain, size) => {
    const camp = terrain as keyof typeof PILOT_MAPS;
    const image = readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${camp}.png`));
    const hf = decodeCampHeightfield(image);
    const map = readDistrictMap(terrainMapJson(camp));
    const point = (name: string) => {
        const anchor = map.anchors.get(name);
        if (!anchor) throw new Error(`${camp}.json has no ${name} point`);
        return anchor;
    };

    it('is one texel per 8 painting px', () => {
        expect(map.widthPx).toBe(size.w);
        expect(map.heightPx).toBe(size.h);
        expect(CAMP_3D.texelPx).toBe(8);
        expect(image.w).toBe(Math.ceil(size.w / 8));
        expect(image.h).toBe(Math.ceil(size.h / 8));
        expect(hf.widthPx).toBe(map.widthPx);
        expect(hf.heightPx).toBe(map.heightPx);
    });

    it('is not flat: a clearing and a bank', () => {
        let low = 255, high = 0;
        for (const value of image.data) { low = Math.min(low, value); high = Math.max(high, value); }
        expect(high - low).toBeGreaterThan(100);
    });

    /**
     * The cells of a yard of `size` round the door that the yard does not
     * refuse to the map's own colliders (`hitsColliders`, as
     * `blockedYardCells` asks it; the house's ground is the yard's too), as
     * px corners. The heightmap keeps its byte under a refused cell
     * (`author-camp-heightmap.ts`, #6142: the bank under the edge trees, a
     * river, a drop), so the level checks are over these.
     */
    const freeCells = (size: { w: number; h: number }) => {
        const origin = yardOrigin(point('house'), 0, size);
        return Array.from({ length: size.w * size.h }, (_, i) => ({
            x: origin.x + (i % size.w) * CELL_PX,
            y: origin.y + Math.floor(i / size.w) * CELL_PX,
        })).filter(cell => !hitsColliders({ ...cell, w: CELL_PX, h: CELL_PX }, map.rawColliders));
    };

    it('keeps the camp\'s largest yard square round the house level, at the door height, on every cell the yard takes', () => {
        const door = point('house');
        const square = campYardSquare(door, camp);
        const limit = campYardLimit(camp);
        expect([square.w, square.h]).toEqual([limit.w * CELL_PX, limit.h * CELL_PX]);
        const doorHeight = hf.heightAt(door.x, door.y);
        const cells = freeCells(limit);
        // A broken filter cannot pass empty: the Garden, the narrowest camp, opens just over a quarter of its largest yard.
        expect(cells.length).toBeGreaterThan((limit.w * limit.h) / 4);
        for (const cell of cells) {
            // Level to its edges; flat inside them. On an edge that lies on a
            // texel centre, `slopeAt` is the patch PAST it (the bilinear
            // forward difference), which under a refused neighbour is that
            // neighbour's ground, so the slope is read a px in.
            for (let y = cell.y; y <= cell.y + CELL_PX; y += 2) {
                for (let x = cell.x; x <= cell.x + CELL_PX; x += 2) {
                    expect(hf.heightAt(x, y), `(${x},${y})`).toBeCloseTo(doorHeight, 9);
                }
            }
            for (let y = cell.y + 1; y < cell.y + CELL_PX; y += 2) {
                for (let x = cell.x + 1; x < cell.x + CELL_PX; x += 2) {
                    expect(hf.slopeAt(x, y), `(${x},${y})`).toBeCloseTo(0, 9);
                }
            }
        }
    });

    // Each row this camp sells (`campYardLimit`, #6142), none past it.
    it.each(yardPlotsUpTo(campYardLimit(camp)).map(plot => [plot.id, plot] as const))('stands the %s yard level: every corner of every cell it takes at the door height, no slope inside it to lean on', (_id, plot) => {
        const door = point('house');
        const doorHeight = hf.heightAt(door.x, door.y);
        for (const cell of freeCells(plot)) {
            for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                const x = cell.x + cx * CELL_PX;
                const y = cell.y + cy * CELL_PX;
                expect(hf.heightAt(x, y), `${plot.id} (${x},${y})`).toBeCloseTo(doorHeight, 9);
                // The slope a px in from the corner: on the corner itself it is the patch past it, a refused neighbour's.
                const ix = x + (cx ? -1 : 1);
                const iy = y + (cy ? -1 : 1);
                expect(hf.slopeAt(ix, iy), `${plot.id} (${ix},${iy})`).toBeCloseTo(0, 9);
            }
        }
    });

    it('stands spawn, the door and the road sign on finite ground', () => {
        const points = [
            point('spawn'),
            point('house'),
            point('sign'),
        ];
        expect(points).toHaveLength(3);
        for (const at of points) {
            const world = hf.toWorld(at.x, at.y);
            expect(Number.isFinite(world.y), `(${at.x},${at.y})`).toBe(true);
            expect(world.y).toBeGreaterThan(0);
            expect(world.y).toBeLessThanOrEqual(CAMP_3D.heightWorld);
            const n = hf.normalAt(at.x, at.y);
            expect(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z)).toBe(true);
        }
    });

    it('is no steeper than CAMP_3D.maxWalkSlope anywhere a walker reaches', () => {
        // Reached from the arrival point, not merely clear of colliders: the
        // Spring's map leaves its pool and ledge collider-free behind a wall
        // no walker crosses, and that ground is dug and raised on purpose.
        const grid = reachGrid(terrainObstacles(camp), point('spawn'));
        let checked = 0;
        let steepest = 0;
        for (let gy = 0; gy < grid.rows; gy++) {
            for (let gx = 0; gx < grid.cols; gx++) {
                if (!grid.open[gy * grid.cols + gx]) continue;
                // The flood's cell centre is the walker's body centre, in map px.
                const x = gx * grid.step + grid.step / 2;
                const y = gy * grid.step + grid.step / 2;
                const slope = hf.slopeAt(x, y);
                steepest = Math.max(steepest, slope);
                if (slope > CAMP_3D.maxWalkSlope) expect.fail(`slope ${slope.toFixed(3)} at (${x},${y})`);
                checked++;
            }
        }
        // The clearing is most of the map; a broken flood cannot pass empty.
        expect(checked).toBeGreaterThan(size.walkCells);
        // The Spring's walked ground is all yard since its 17×17 (#6142): the
        // strip under the pool's wall, the meadow and the green's south tongue
        // are the flat square and its one-texel ring, so it is level throughout.
        if (camp === 'spring') expect(steepest).toBe(0);
        else expect(steepest).toBeGreaterThan(0);
        expect(steepest).toBeLessThanOrEqual(CAMP_3D.maxWalkSlope);
    });
});
