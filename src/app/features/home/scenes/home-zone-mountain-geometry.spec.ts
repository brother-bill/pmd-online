import { describe, expect, it } from 'vitest';
import RIDGE_MAP from '../../../../../public/maps/zone-darkness-ridge.json';
import CLEFT_MAP from '../../../../../public/maps/zone-mt-cleft.json';
import DISCIPLINE_MAP from '../../../../../public/maps/zone-mt-discipline.json';
import RIDGE from '../../../../testing/fixtures/zone-darkness-ridge-obstacles.json';
import CLEFT from '../../../../testing/fixtures/zone-mt-cleft-obstacles.json';
import DISCIPLINE from '../../../../testing/fixtures/zone-mt-discipline-obstacles.json';
import { mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { BALANCE } from '../../../shared/config/balance.config';
import { getHouse } from '../../../shared/config/home/house-registry';
import { exteriorSize } from '../../../shared/lib/home-layout/placement';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { blockedYardCells, houseSolidBox, yardOrigin } from './base-ground';

// Direct imports deliberately prove authored content before TerrainId registration.
// Native-pixel masks were reviewed against the CDN paintings: ridge trees/rocks,
// Cleft's chasm and rock pillars, Discipline's trees, training posts and stumps.
const ZONES = [
    { slug: 'darkness-ridge', map: RIDGE_MAP, fixture: RIDGE, width: 456, height: 312 },
    { slug: 'mt-cleft', map: CLEFT_MAP, fixture: CLEFT, width: 480, height: 336 },
    { slug: 'mt-discipline', map: DISCIPLINE_MAP, fixture: DISCIPLINE, width: 476, height: 334 },
];

describe.each(ZONES)('$slug home geometry', ({ slug, map, fixture, width, height }) => {
    const ground = fixture as ObstacleFixture;
    const data = readDistrictMap(map as TiledMapJson);
    const marker = (name: string) => {
        const point = ground.stations?.find(station => station.name === name);
        if (!point) throw new Error(`${slug}: missing ${name}`);
        return point;
    };
    const spawn = marker('spawn');
    const door = marker('house');
    const reach = mapReach(ground, spawn);

    it('preserves native painting dimensions and agrees with the emitted fixture', () => {
        expect([data.widthPx, data.heightPx]).toEqual([width, height]);
        expect(data.belowImage).toBe(`feature/zone/${slug}.png`);
        expect(ground.source).toBe(`public/maps/zone-${slug}.json`);
        expect([ground.mapWidth, ground.mapHeight, fixture.tileWidth]).toEqual([
            width, height, data.tileWidth,
        ]);
        expect(ground.colliders).toEqual(data.colliders);
        expect(ground.stations).toEqual(data.stations.map(({ name, x, y }) => ({ name, x, y })));
        expect(ground.exits).toEqual([...data.exits].map(([name, rect]) => ({ name, ...rect })));
        expect(data.stations.map(point => point.name)).toEqual(['spawn', 'house', 'sign']);
        expect(data.exits.size).toBe(1);
    });

    it('offers each station individually and allows a south-side door approach', () => {
        expect(reach.standable(spawn)).toBe(true);
        const targets = ['house', 'sign'].map(name => ({ key: name, ...marker(name) }));
        for (const target of targets) {
            expect(reach.approach(target).octants.length, target.key).toBeGreaterThan(0);
            expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        }
        expect(reach.approach(door).octants).toContain('S');
    });

    it('enters west into the clearing and walks east into the hub exit', () => {
        const exit = ground.exits!.find(rect => rect.name === 'hub')!;
        expect(exit).toBeDefined();
        expect(spawn.x + 8).toBeLessThan(exit.x);
        expect(spawn.y + 16).toBeGreaterThan(exit.y);
        expect(spawn.y).toBeLessThan(exit.y + exit.h);
        for (let x = spawn.x - 32; x <= spawn.x; x += 2) {
            expect(reach.standable({ x, y: spawn.y }), `entry x=${x}`).toBe(true);
        }
        expect(reach.walkInto(spawn, exit, 'E').arrived).toBe(true);
    });

    it('keeps tent and house ground footprints clear of scenery', () => {
        for (const id of ['tent', 'house'] as const) {
            const solid = houseSolidBox(door, getHouse(id)!);
            expect(solid.x).toBeGreaterThanOrEqual(0);
            expect(solid.y).toBeGreaterThanOrEqual(0);
            expect(solid.x + solid.w).toBeLessThanOrEqual(width);
            expect(solid.y + solid.h).toBeLessThanOrEqual(height);
            for (const collider of ground.colliders) {
                if (collider.kind !== 'rect') throw new Error('Expected authored mask rectangles');
                const overlaps = solid.x < collider.x + collider.w &&
                    solid.x + solid.w > collider.x && solid.y < collider.y + collider.h &&
                    solid.y + solid.h > collider.y;
                expect(overlaps, `${id} footprint at ${collider.x},${collider.y}`).toBe(false);
            }
        }
    });

    it('provides enough usable tier-1 yard cells for the tier allowance', () => {
        const size = exteriorSize(1);
        const blocked = blockedYardCells({
            size, origin: yardOrigin(door, 1), door, house: getHouse('house')!,
            colliders: ground.colliders, mapWidthPx: width, mapHeightPx: height,
        });
        expect(size.w * size.h - blocked.size).toBeGreaterThanOrEqual(
            BALANCE.homeExteriorSlotsByTier[1],
        );
    });
});
