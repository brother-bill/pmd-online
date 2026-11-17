import { describe, expect, it } from 'vitest';
import BEAU_MAP from '../../../../../public/maps/zone-beau-plains.json';
import SCORCHED_MAP from '../../../../../public/maps/zone-scorched-plains.json';
import DRAGON_MAP from '../../../../../public/maps/zone-dragon-cave.json';
import BEAU from '../../../../testing/fixtures/zone-beau-plains-obstacles.json';
import SCORCHED from '../../../../testing/fixtures/zone-scorched-plains-obstacles.json';
import DRAGON from '../../../../testing/fixtures/zone-dragon-cave-obstacles.json';
import { mapReach, STATION_RADIUS } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { BALANCE } from '../../../shared/config/balance.config';
import { getHouse } from '../../../shared/config/home/house-registry';
import { exteriorSize } from '../../../shared/lib/home-layout/placement';
import { edgeFacing, readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseArtBox, yardOrigin } from './base-ground';

/** Native paintings, reviewed masks and emitted fixtures; no TerrainId wiring.
 * Beau's blue strip is distant scenery, not a home pond. The other two have
 * no water. Collision follows the flower banks, lava pillars and cave walls.
 * Actual House_Normal.None / Tent.Flip composites were reviewed at these doors.
 */
const ZONES = [
    { slug: 'beau-plains', map: BEAU_MAP, fixture: BEAU, width: 480, height: 311,
        scenery: [{ x: 240, y: 80 }, { x: 32, y: 112 }] },
    { slug: 'scorched-plains', map: SCORCHED_MAP, fixture: SCORCHED, width: 456, height: 336,
        scenery: [{ x: 224, y: 80 }, { x: 160, y: 280 }, { x: 288, y: 280 }] },
    { slug: 'dragon-cave', map: DRAGON_MAP, fixture: DRAGON, width: 456, height: 312,
        scenery: [{ x: 224, y: 88 }, { x: 432, y: 224 }] },
];

describe.each(ZONES)('$slug home geometry', ({ slug, map, fixture, width, height, scenery }) => {
    const ground = fixture as ObstacleFixture;
    const data = readDistrictMap(map as TiledMapJson);
    const marker = (name: string) => {
        const station = ground.stations?.find(point => point.name === name);
        if (!station) throw new Error(`${slug} is missing ${name}`);
        return { x: station.x, y: station.y };
    };
    const spawn = marker('spawn');
    const door = marker('house');
    const reach = mapReach(ground, spawn);

    it('keeps native pixels, dimensions and CDN image paths', () => {
        expect([data.widthPx, data.heightPx]).toEqual([width, height]);
        expect(data.belowImage).toBe(`feature/zone/${slug}.png`);
        // Beau's partial southern cell must not pad or crop the painting.
        expect([map.tilewidth, map.tileheight]).toEqual(height % 8 ? [1, 1] : [8, 8]);
        expect(map.layers.filter(layer => layer.type === 'imagelayer')).toHaveLength(1);
    });

    it('agrees exactly with its emitted collision, stations, exits and entrances', () => {
        expect(ground.source).toBe(`public/maps/zone-${slug}.json`);
        expect([ground.mapWidth, ground.mapHeight, fixture.tileWidth]).toEqual([
            data.widthPx, data.heightPx, data.tileWidth,
        ]);
        expect(ground.colliders).toEqual(data.colliders);
        expect(ground.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(ground.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(ground.entrances).toEqual(data.stations.filter(point => point.name === 'spawn')
            .map(({ name, x, y }) => ({ name, x, y, into: edgeFacing({ x, y }, width, height) }))
            .filter(point => point.into));
        expect(ground.colliders.length).toBeGreaterThan(0);
        for (const collider of ground.colliders) {
            expect(collider.kind).toBe('rect');
            if (collider.kind !== 'rect') continue;
            expect(collider.x).toBeGreaterThanOrEqual(0);
            expect(collider.y).toBeGreaterThanOrEqual(0);
            expect(collider.x + collider.w).toBeLessThanOrEqual(width);
            expect(collider.y + collider.h).toBeLessThanOrEqual(height);
        }
    });

    it('offers only home stations, with no wares or invented pond', () => {
        expect(data.stations.map(point => point.name).sort()).toEqual(['house', 'sign', 'spawn']);
        expect(data.npcs).toEqual([]);
    });

    it('has a standable arrival and a clear walk west into the clearing', () => {
        expect(reach.standable(spawn)).toBe(true);
        expect(reach.standable({ x: spawn.x - 16, y: spawn.y })).toBe(true);
        expect(reach.walk(spawn, { x: door.x, y: spawn.y }).arrived).toBe(true);
    });

    it('blocks the reviewed background, flower bank, lava pillars and cave wall', () => {
        for (const point of scenery) expect(reach.standable(point)).toBe(false);
    });

    it('reaches the door from the south and offers each distinct prompt', () => {
        const targets = ['house', 'sign'].map(key => ({ key, ...marker(key) }));
        expect(reach.approach(door).octants).toContain('S');
        expect(Math.hypot(targets[0].x - targets[1].x, targets[0].y - targets[1].y))
            .toBeGreaterThanOrEqual(STATION_RADIUS);
        for (const target of targets) {
            expect(reach.approach(target).octants.length, target.key).toBeGreaterThan(0);
            expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        }
    });

    it('walks right into the eastern hub trigger before hitting scenery', () => {
        const exit = data.exits.get('hub')!;
        expect(exit).toBeDefined();
        expect([...data.exits.keys()]).toEqual(['hub']);
        expect(spawn.x + 8).toBeLessThan(exit.x);
        expect(exit.x).toBeGreaterThan(width / 2);
        expect(spawn.y + 16).toBeGreaterThan(exit.y);
        expect(spawn.y).toBeLessThan(exit.y + exit.h);
        for (let x = spawn.x; x < exit.x - 8; x += 2) {
            expect(reach.standable({ x, y: spawn.y }), `road at ${x}`).toBe(true);
        }
        expect(reach.walkInto(spawn, exit, 'E').arrived).toBe(true);
        expect(reach.standable({ x: exit.x + exit.w, y: spawn.y })).toBe(false);
    });

    it('has enough real tier-1 yard ground for all granted pieces', () => {
        const size = exteriorSize(1);
        const blocked = blockedYardCells({
            size, origin: yardOrigin(door, 1), door, house: getHouse('house')!,
            colliders: ground.colliders, mapWidthPx: width, mapHeightPx: height,
        });
        expect(size.w * size.h - blocked.size).toBeGreaterThanOrEqual(BALANCE.homeExteriorSlotsByTier[1]);
    });

    it('clears scenery with the full shipped tent and house art boxes', () => {
        for (const id of ['tent', 'house']) {
            const box = houseArtBox(door, getHouse(id)!);
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.w).toBeLessThanOrEqual(width);
            expect(box.y + box.h).toBeLessThanOrEqual(height);
            for (const collider of ground.colliders) {
                if (collider.kind !== 'rect') continue;
                const overlap = box.x < collider.x + collider.w && box.x + box.w > collider.x &&
                    box.y < collider.y + collider.h && box.y + box.h > collider.y;
                expect(overlap, `${id} against ${JSON.stringify(collider)}`).toBe(false);
            }
        }
    });
});
