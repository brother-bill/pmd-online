import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import { OCTANTS, STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';

/**
 * Pokémon Square's stations are reachable on foot (doc 08).
 *
 * The flood fill, the Arcade body model and the approach oracle all moved to
 * `src/testing/station-reach.ts` in doc 32 §6 H1, so any outdoor map can ask
 * the same question (`district-station-reach.spec.ts` asks it of the Guild
 * Grounds). What is left here is the square's own two inputs — its spawn and
 * its station table — and the assertions that caught the unreachable pond.
 *
 * The station table is still read out of `hub-world.scene.ts` by source scan,
 * and deliberately so: the shipped square map has NO "Stations" object layer
 * (verified against the CDN map — `hub-obstacles.json` records zero), so the
 * scene's own table is the only place those coordinates exist. The painted
 * districts ship theirs on the map and read them from the fixture instead.
 * Technique per `protocol-surface.spec.ts`: the table is a private field on a
 * Phaser scene with a constructor full of DI, and importing it would drag the
 * whole scene graph into a jsdom worker.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(
    nodeProcess?.cwd() ?? '',
    'src/app/core/scenes/hub-world/hub-world.scene.ts',
);

/** Hub spawn (HubWorldScene.create, non-plot arrival) as a sprite position. */
const SPAWN = { x: 300, y: 300 };

const REACH = mapReach(OBSTACLES as ObstacleFixture, SPAWN);

// ─── the station table, read out of the scene ───

const SCENE = readFileSync(SCENE_SRC, 'utf8');

function sliceBetween(from: string, to: string): string {
    const start = SCENE.indexOf(from);
    expect(start, `hub-world.scene.ts no longer contains ${from}`).toBeGreaterThan(-1);
    const end = SCENE.indexOf(to, start);
    expect(end, `hub-world.scene.ts no longer contains ${to} after ${from}`).toBeGreaterThan(-1);
    return SCENE.slice(start, end);
}

const STATION_TABLE = sliceBetween('private readonly stations: HubStation[] = [', '\n    ];');
const STATIONS = [
    ...STATION_TABLE.matchAll(
        /key:\s*'([a-z-]+)'(?:\s+as const)?[^}]*?\bx:\s*(-?\d+),\s*y:\s*(-?\d+)/g,
    ),
].map(m => ({ key: m[1], x: Number(m[2]), y: Number(m[3]) }));

// The day's visitor is pushed in at runtime from its own constant (doc 20 §8).
const VISITOR = /const VISITOR_POINT = \{ x: (\d+), y: (\d+) \}/.exec(SCENE);
expect(VISITOR, 'VISITOR_POINT no longer parses').not.toBeNull();
const ALL_STATIONS = [
    ...STATIONS,
    { key: 'visitor', x: Number(VISITOR![1]), y: Number(VISITOR![2]) },
];

describe('hub stations are reachable on foot (doc 08)', () => {
    it('the square ships no Stations layer, so the scene table IS the source', () => {
        // The premise of the source scan above, asserted rather than assumed:
        // the moment the square's map gains a "Stations" layer, this spec
        // should read the fixture like the districts do — and this is what
        // will say so. (H2 moved eight stations OFF the square without the
        // map changing at all: the district ships their anchors.)
        expect((OBSTACLES as ObstacleFixture).stations ?? []).toEqual([]);
    });

    it('every StationKey has a coordinate the scan actually found', () => {
        const union = sliceBetween('type StationKey =', ';\n');
        const members = [...union.matchAll(/'([a-z-]+)'/g)].map(m => m[1]).sort();
        // Also the guard against a merge silently dropping a union member —
        // which is how 'visitor' went missing once before.
        // Eight stations went north with doc 32 §3 (H2): dojo, yard and its
        // three tables, rps, team, quiz, megashop. Three went south with H3:
        // pond, post, spring. What is left is the daily loop plus the charter
        // guild, the daily hooks and the west road's signpost.
        expect(members).toEqual(
            [
                'bank', 'board', 'coin', 'gate', 'guild', 'party',
                'plot', 'shop', 'storage', 'tmshop', 'visitor', 'wareshop',
            ].sort(),
        );
        expect(ALL_STATIONS.map(s => s.key).sort()).toEqual(members);
    });

    it.each(
        // Static list so a station that vanishes from the table is a missing
        // case, not a silently skipped one.
        [
            'gate', 'shop', 'tmshop', 'wareshop', 'storage', 'bank',
            'board', 'coin', 'party', 'guild', 'plot', 'visitor',
        ],
    )('%s can be walked up to from the hub spawn', key => {
        const station = ALL_STATIONS.find(s => s.key === key);
        expect(station, `no coordinate for station '${key}'`).toBeDefined();
        const { octants, closest } = REACH.approach(station!);
        expect(
            octants.length,
            `station '${key}' at (${station!.x},${station!.y}) is walled off — ` +
                `the nearest the player can stand is ${closest.toFixed(0)}px, ` +
                `and the walk-up prompt needs ${STATION_RADIUS}px`,
        ).toBeGreaterThan(0);
    });

    it('the daily loop is approachable from every side', () => {
        // The bar the unreachable pond set (playtest 2026-09-12): a station a
        // player walks to every run is not just reachable, it is approachable
        // the way somebody crossing the square would come at it, from any
        // direction. The pond itself is the Landing's now (doc 32 §6 H3) and
        // `district-station-reach.spec.ts` holds it to the same rule there.
        for (const key of ['board', 'storage', 'party']) {
            const station = ALL_STATIONS.find(s => s.key === key);
            expect(station, key).toBeDefined();
            const { octants, closest } = REACH.approach(station!);
            expect(closest, key).toBeLessThan(STATION_RADIUS);
            expect([...octants].sort(), key).toEqual([...OCTANTS].sort());
        }
    });
});
