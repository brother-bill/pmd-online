import { describe, expect, it } from 'vitest';
import LIVE from '../../../../testing/fixtures/square-v5.json';
import { OCTANTS, STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../testing/station-reach';
import { squareV5Layout } from './square-layout';
import { parseSquareV5Contract } from './square-v5-contract';

/**
 * Square v5 is every player's square (owner 2026-10-23), so its stations get
 * the walk-up bar the shipped square's do (`hub-station-reach.spec.ts`):
 * every keeper can be walked to from the spawn, and the prompt names each
 * one somewhere a player can stand.
 *
 * The fixture is the LIVE contract, byte for byte: what
 * `https://assets.tahatime.com/feature/hub-world/square-v5/square-v5.json`
 * served on 2026-10-23, after Sudowoodo's stall moved (the keeper at
 * (856,454) behind the counter, `approach` (856,480) in front of it, the
 * stall's collider [832,440,48,32], and `stall.png` split into
 * `stall-back.png` (footY 449) and `stall-counter.png` (footY 472)). A new
 * export is a re-copy of that file, and this spec says whether it still
 * walks.
 */

const { contract, problems } = parseSquareV5Contract(LIVE);
const CONTRACT = contract!;
const LAYOUT = squareV5Layout(CONTRACT, path => path);

/** The square's collision as the scene builds it: the contract's colliders (`v4TiledMap`). */
const FIXTURE: ObstacleFixture = {
    source: 'feature/hub-world/square-v5/square-v5.json',
    mapWidth: CONTRACT.size.width,
    mapHeight: CONTRACT.size.height,
    colliders: CONTRACT.colliders.map(rect => ({ kind: 'rect' as const, ...rect })),
};

const REACH = mapReach(FIXTURE, LAYOUT.descriptor.spawnDefault);

const ALL_STATIONS: PromptTarget[] = [
    ...LAYOUT.stations.map(station => ({ key: station.key, x: station.x, y: station.y })),
    { key: 'visitor', ...LAYOUT.visitorPoint },
];

describe('square v5 (the live contract) walks', () => {
    it('reads whole, with every row', () => {
        expect(problems).toEqual([]);
        expect(CONTRACT.objects.length).toBe(LIVE.objects.length);
        expect(CONTRACT.windows.length).toBe(LIVE.windows.length);
        expect(CONTRACT.plants.length).toBe(LIVE.plants.length);
        expect(CONTRACT.lamps.length).toBe(LIVE.lamps.length);
    });

    it("Sudowoodo's stall as it moved: keeper behind the counter, back and counter as two objects", () => {
        expect(CONTRACT.stations['wareshop']).toEqual({ x: 856, y: 454 });
        expect(CONTRACT.colliders).toContainEqual({ x: 832, y: 440, w: 48, h: 32 });
        expect(CONTRACT.colliders).not.toContainEqual({ x: 832, y: 456, w: 48, h: 16 });
        const stall = CONTRACT.objects.filter(object => object.id.startsWith('stall'));
        expect(stall.map(object => [object.id, object.sheet, object.footY])).toEqual([
            ['stall-back', 'objects/stall-back.png', 449],
            ['stall-counter', 'objects/stall-counter.png', 472],
        ]);
        expect(LAYOUT.stations.find(station => station.key === 'wareshop')).toMatchObject({ x: 856, y: 454 });
    });

    it.each(ALL_STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the spawn',
        (_key, station) => {
            const { octants, closest } = REACH.approach(station);
            expect(
                octants.length,
                `station '${station.key}' at (${station.x},${station.y}) is walled off: ` +
                    `the nearest a player can stand is ${closest.toFixed(0)}px, and the prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
            expect(closest, station.key).toBeLessThan(STATION_RADIUS);
        },
    );

    it('the open-plaza stations are approachable from every side', () => {
        // The rest are keepers served across a counter or a desk, or posts
        // with their back to a wall, as on the shipped square.
        for (const key of ['guild', 'party', 'visitor']) {
            const station = ALL_STATIONS.find(row => row.key === key)!;
            expect([...REACH.approach(station).octants].sort(), key).toEqual([...OCTANTS].sort());
        }
    });

    it('offers every station somewhere a player can stand', () => {
        for (const target of ALL_STATIONS) {
            expect(REACH.promptSpot(target.key, ALL_STATIONS), `nowhere reachable does the prompt name '${target.key}'`).not.toBeNull();
        }
    });

    it("the stall's approach is open ground in front of the counter, and the prompt there names Sudowoodo", () => {
        const approach = LIVE.stations.wareshop.approach;
        expect(REACH.standable(approach)).toBe(true);
        expect(REACH.promptAt(approach, ALL_STATIONS)).toBe('wareshop');
    });
});
