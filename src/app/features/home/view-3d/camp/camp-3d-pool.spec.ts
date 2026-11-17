import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { campBiome } from '../../config/camp-biome.config';
import { campPickupsFor } from '../../../../shared/config/camp/camp-pickups.config';
import { campSceneryFor, SCENERY_FOOTPRINT } from '../../config/camp-scenery.config';
import { FRIEND_PLOT_SIGNS } from '../../config/friend-plots';
import type { TerrainId } from '../../../../shared/config/terrain-registry';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson, terrainObstacles } from '../../../../../testing/home-zone-maps';
import { campSolidBoxes, reachGrid } from '../../../../../testing/station-reach';
import { campSceneryPlacements } from './camp-3d-scenery';
import { CampPond } from './camp-3d-water';
import { campYardSquare, decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * Water inside a camp (doc 67 §14: the Spring's pool), on each pilot camp's
 * real ground. The pool is a picture of the 2D map's own water, which no
 * walker can enter: so its surface must lie where the 2D map's walls keep
 * every walker out, with a margin, and its edges must meet the authored
 * ground on every side, never stop at the box the plane is drawn on.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** How far, in painting px, the nearest water lies from any cell a walker reaches. */
const WATER_CLEAR_PX = 8;

const WITH_POOLS = CAMP_3D_TERRAINS.filter(terrain => campBiome(terrain).world.pools.length > 0);

it('has a pilot camp with a pool (the Spring), so the checks below run', () => {
    expect(WITH_POOLS).toContain('spring');
});

describe.each(WITH_POOLS)('the %s camp\'s pools', terrain => {
    const biome = campBiome(terrain);
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${terrain}.png`)));
    const map = readDistrictMap(terrainMapJson(terrain));
    const door = map.anchors.get('house')!;
    const yardSquare = campYardSquare(door);
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: yardSquare.w / 16, h: yardSquare.h / 16, placed: [] },
        yardOrigin: { x: yardSquare.x, y: yardSquare.y },
    }, biome.world);
    const pools = world.waters.filter(water => water.inCamp);
    const px = (world: number) => world / field.worldPerPx;
    // The drawn ground: the heightfield, cut by a river where the biome has one (the Canyon's).
    const groundPx = (x: number, y: number) => world.heightAt(x * field.worldPerPx, y * field.worldPerPx);
    /** A point on another pool's box at the same level: a river's tiles meet there, its water running on. */
    const seam = (pool: (typeof pools)[number], x: number, y: number) => pools.some(other => other !== pool && other.waterY === pool.waterY
        && x >= px(other.rect.x) && x <= px(other.rect.x + other.rect.w) && y >= px(other.rect.z) && y <= px(other.rect.z + other.rect.h));
    /** A point under a bridge's deck (a walk-over piece with a `deck`): the walker crosses the water there. */
    const bridges = campSceneryPlacements(campSceneryFor(terrain as TerrainId), world).filter(p => SCENERY_FOOTPRINT[p.kind].walkOver?.deck !== undefined);
    const onBridge = (x: number, y: number) => bridges.some(b => {
        const dx = x * field.worldPerPx - b.x;
        const dz = y * field.worldPerPx - b.z;
        const along = dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw);
        const across = dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw);
        return Math.abs(along) <= b.hx && Math.abs(across) <= b.hz;
    });

    it.each(pools.map(pool => [pool.id, pool] as const))('%s holds water, deep in the middle', (_id, pool) => {
        const { rect } = pool;
        let wet = 0;
        let deepest = 0;
        for (let y = px(rect.z); y <= px(rect.z + rect.h); y += 4) {
            for (let x = px(rect.x); x <= px(rect.x + rect.w); x += 4) {
                const depth = pool.waterY - groundPx(x, y);
                if (depth > 0) wet++;
                deepest = Math.max(deepest, depth);
            }
        }
        expect(wet).toBeGreaterThan(500);
        expect(deepest).toBeGreaterThan(0.3);
    });

    it.each(pools.map(pool => [pool.id, pool] as const))('%s meets dry ground on every side of its box, or its next tile: no straight water edge', (_id, pool) => {
        const { rect } = pool;
        const x0 = px(rect.x);
        const x1 = px(rect.x + rect.w);
        const y0 = px(rect.z);
        const y1 = px(rect.z + rect.h);
        const wetEdge: string[] = [];
        const check = (x: number, y: number) => {
            if (groundPx(x, y) <= pool.waterY && !seam(pool, x, y)) wetEdge.push(`(${x.toFixed(0)},${y.toFixed(0)})`);
        };
        for (let x = x0; x <= x1; x += 2) { check(x, y0); check(x, y1); }
        for (let y = y0; y <= y1; y += 2) { check(x0, y); check(x1, y); }
        expect(wetEdge).toEqual([]);
    });

    it('keeps every pool off the ground a walker reaches, the house boxes in: the 2D map\'s own water', () => {
        const grid = reachGrid(terrainObstacles(terrain), map.anchors.get('spawn')!, undefined, campSolidBoxes(terrain, door));
        const near: string[] = [];
        let open = 0;
        for (let gy = 0; gy < grid.rows; gy++) {
            for (let gx = 0; gx < grid.cols; gx++) {
                if (!grid.open[gy * grid.cols + gx]) continue;
                open++;
                const cx = (gx + 0.5) * grid.step;
                const cy = (gy + 0.5) * grid.step;
                // A bridge's deck holds the walker over its river (`camp-3d-scenery.spec.ts` keeps him between its rails).
                if (onBridge(cx, cy)) continue;
                for (let dy = -WATER_CLEAR_PX; dy <= WATER_CLEAR_PX; dy += 2) {
                    for (let dx = -WATER_CLEAR_PX; dx <= WATER_CLEAR_PX; dx += 2) {
                        const x = cx + dx;
                        const y = cy + dy;
                        if (Math.hypot(dx, dy) > WATER_CLEAR_PX) continue;
                        if (world.pondField(x * field.worldPerPx, y * field.worldPerPx) < 1) near.push(`(${cx},${cy})`);
                    }
                }
            }
        }
        expect(open).toBeGreaterThan(1000);
        expect([...new Set(near)]).toEqual([]);
    });

    it('keeps the arrival point, the door, the signs and the pickups on dry grass, off the shore', () => {
        const points = [
            map.anchors.get('spawn')!, door, map.anchors.get('sign')!,
            ...FRIEND_PLOT_SIGNS[terrain as keyof typeof FRIEND_PLOT_SIGNS],
            ...campPickupsFor(terrain as TerrainId),
        ];
        for (const at of points) expect(world.pondField(at.x * field.worldPerPx, at.y * field.worldPerPx), `(${at.x},${at.y})`).toBeGreaterThan(1.12);
    });

    it('draws each pool as its own water, at its level, always shown', () => {
        for (const pool of pools) {
            const water = new CampPond(world, pool, biome.water);
            expect(water.mesh.visible).toBe(true);
            expect(water.mesh.position.y).toBe(pool.waterY);
            expect(water.mesh.name).toBe(`camp-3d-pool:${pool.id}`);
            water.dispose();
        }
    });

    it('stands its light column, if any, in the water', () => {
        const column = biome.lightColumn;
        if (!column) return;
        const pool = pools.find(p => {
            const x = column.x * field.worldPerPx;
            const z = column.y * field.worldPerPx;
            return x >= p.rect.x && x <= p.rect.x + p.rect.w && z >= p.rect.z && z <= p.rect.z + p.rect.h;
        });
        expect(pool).toBeDefined();
        expect(groundPx(column.x, column.y)).toBeLessThan(pool!.waterY - 0.2);
    });
});
