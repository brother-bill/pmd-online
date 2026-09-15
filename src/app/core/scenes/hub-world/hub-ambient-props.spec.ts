import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { ANIMATED_OBJECTS } from '../../../shared/config/animated-objects.config';
import { AMBIENT_DEPTH, HUB_AMBIENT_PROPS } from './hub-ambient-props';

/**
 * Where the square's scenery stands (design doc 30 §3.2, ticket A6).
 *
 * The ambient props have no behaviour, so nothing about them can be wrong at
 * runtime in a way that throws — a flower placed inside the Kecleon roof, or
 * a shimmer ring on the grass beside the pond, just looks wrong to whoever
 * walks past. That is a class of bug a playtest catches and a test suite
 * normally does not, so the two things that CAN be checked offline are:
 *
 *  1. the geometry, against the shipped `obstacles` layer — the same fixture
 *     `hub-station-reach.spec.ts` flood-fills, frozen by
 *     `pnpm run emit:map-obstacles hub`. A `ground` prop must be clear of every
 *     collider; a `water` prop must be inside one (the river IS a collider),
 *     which is what keeps the pond's cradle off the bank.
 *  2. the art, against the frozen `objects/manifest.json` — a prop naming a
 *     key that is a still square would mount a sprite that never moves.
 *
 * Station coordinates are read out of `hub-world.scene.ts` itself, per
 * `hub-station-reach.spec.ts`: the station table is a private field on a
 * scene whose constructor is full of DI, and importing it would drag the
 * whole scene graph into a jsdom worker.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(
    nodeProcess?.cwd() ?? '',
    'src/app/core/scenes/hub-world/hub-world.scene.ts',
);

/**
 * How close a prop may stand to a station point. A station is an NPC sprite
 * (32px), its name label above it, and a 56px walk-up radius; scenery inside
 * ~24px would be drawn over the one and under the other.
 */
const MIN_STATION_DISTANCE = 24;

type Collider =
    | { kind: 'rect'; x: number; y: number; w: number; h: number }
    | { kind: 'circle'; cx: number; cy: number; r: number };

const COLLIDERS = OBSTACLES.colliders as Collider[];
const { mapWidth: MAP_W, mapHeight: MAP_H } = OBSTACLES;
const SHEETS = new Map(MANIFEST.sheets.map(sheet => [sheet.key, sheet]));

/** Is this point inside a collider (a building, the rail, the river)? */
function insideCollider(x: number, y: number): boolean {
    return COLLIDERS.some(c =>
        c.kind === 'rect'
            ? x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h
            : (x - c.cx) ** 2 + (y - c.cy) ** 2 < c.r * c.r,
    );
}

/** Station points, read off the scene source (see the header). */
function stationPoints(): { key: string; x: number; y: number }[] {
    const source = readFileSync(SCENE_SRC, 'utf8');
    const table = source.slice(
        source.indexOf('private readonly stations: HubStation[] = ['),
        source.indexOf('private interactPrompt?'),
    );
    const points: { key: string; x: number; y: number }[] = [];
    const row = /\{\s*key:\s*'([\w-]+)'[^}]*?\bx:\s*(\d+),\s*y:\s*(\d+)/g;
    for (const match of table.matchAll(row)) {
        points.push({ key: match[1], x: Number(match[2]), y: Number(match[3]) });
    }
    return points;
}

describe('hub ambient props (doc 30 §3.2, A6)', () => {
    it('decorates the square without emptying it', () => {
        expect(HUB_AMBIENT_PROPS.length).toBeGreaterThanOrEqual(10);
        expect(AMBIENT_DEPTH).toBeLessThan(40); // under the station NPCs
    });

    it('mounts only animated sheets, each with a declared rate', () => {
        for (const prop of HUB_AMBIENT_PROPS) {
            const sheet = SHEETS.get(prop.sheet);
            expect(sheet, `${prop.sheet} is not a manifest key`).toBeDefined();
            expect(sheet!.frames_per_row, `${prop.sheet} is a still square`).toBeGreaterThan(1);
            expect(ANIMATED_OBJECTS[prop.sheet], prop.sheet).toBeDefined();
        }
    });

    it('stands every prop on the map', () => {
        for (const prop of HUB_AMBIENT_PROPS) {
            expect(prop.x, prop.sheet).toBeGreaterThan(0);
            expect(prop.y, prop.sheet).toBeGreaterThan(0);
            expect(prop.x, prop.sheet).toBeLessThan(MAP_W);
            expect(prop.y, prop.sheet).toBeLessThan(MAP_H);
        }
    });

    it('keeps ground props out of the buildings and water props in the water', () => {
        for (const prop of HUB_AMBIENT_PROPS) {
            const inside = insideCollider(prop.x, prop.y);
            expect(inside, `${prop.sheet} at ${prop.x},${prop.y} is ${prop.over}`).toBe(
                prop.over === 'water',
            );
        }
    });

    it('never stands close enough to a station to cover it', () => {
        const stations = stationPoints();
        // The scan itself has to have worked, or this asserts nothing. The
        // floor is 11 rather than 15 since doc 32 §3 moved eight stations
        // onto the Guild Grounds (H2) and three onto the Landing (H3); H4
        // re-homes the beds that were placed beside them.
        expect(stations.length).toBeGreaterThanOrEqual(11);
        expect(stations.map(s => s.key)).toContain('gate');
        // An exemption that names a station which no longer exists is an
        // exemption that silently stopped applying to anything.
        const keys = new Set(stations.map(s => s.key));
        for (const prop of HUB_AMBIENT_PROPS) {
            if (prop.marks) expect(keys, `${prop.sheet} marks ${prop.marks}`).toContain(prop.marks);
        }

        for (const prop of HUB_AMBIENT_PROPS) {
            for (const station of stations) {
                // The declared exemption: a prop that IS a station's marker.
                if (prop.marks === station.key) continue;
                const distance = Math.hypot(prop.x - station.x, prop.y - station.y);
                expect(
                    distance,
                    `${prop.sheet} at ${prop.x},${prop.y} is ${Math.round(distance)}px from ${station.key}`,
                ).toBeGreaterThanOrEqual(MIN_STATION_DISTANCE);
            }
        }
    });

    it('keeps the beds apart, so no two props overlap each other', () => {
        for (let i = 0; i < HUB_AMBIENT_PROPS.length; i++) {
            for (let j = i + 1; j < HUB_AMBIENT_PROPS.length; j++) {
                const a = HUB_AMBIENT_PROPS[i];
                const b = HUB_AMBIENT_PROPS[j];
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(distance, `${a.sheet} and ${b.sheet} overlap`).toBeGreaterThanOrEqual(32);
            }
        }
    });
});
