import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';

/**
 * Can a player actually WALK to each hub station? (doc 08)
 *
 * Whiscash Pond shipped at (60,430) — inside the square's fenced-off
 * south-west scenery, with no route in from anywhere. The dialog worked, the
 * e2e hook opened it, `openHubStation('pond')` was green, and the station was
 * still impossible to use: an owner playtest (2026-09-12) is what caught it.
 * A station you cannot reach is a station that did not ship, so this spec
 * flood-fills the square's real collision geometry and fails any station the
 * flood cannot get within `STATION_RADIUS` of.
 *
 * Nothing here is modelled:
 * - The colliders are the shipped map's own `obstacles` object layer, frozen
 *   by `pnpm run emit:hub-obstacles` (the map lives on the asset CDN, so a
 *   committed fixture is the only offline copy — same arrangement as
 *   `sprite-load-meter.spec.ts` and its real-byte fixture). Re-run it when
 *   the map is re-cut.
 * - The player's collision box is Arcade's: `HubWorldPlayer` sets a 16×16
 *   body at offset (8,16) on a 32×32 frame, so the body's centre is the
 *   walking sprite's (x, y + 8). Measured against the live scene, not
 *   inferred: walking west into the world bound parks the sprite at x=8
 *   (body left 0) and walking south into the y=336 rail parks it at y=320
 *   (body bottom 336).
 * - The station coordinates are read out of `hub-world.scene.ts` itself, so
 *   a station moved without re-checking its approach is what goes red.
 *
 * Source-scan technique per `protocol-surface.spec.ts`: the station table is
 * a private field on a Phaser scene with a constructor full of DI, and
 * importing it would drag the whole scene graph into a jsdom worker.
 *
 * The flood is clamped to the map. Arcade's world bounds are the 1920×1080
 * GAME size, so a player can technically wander off the east/south edge of
 * the 944×704 map into the void — a route no station may depend on. That
 * makes this reachable set a strict subset of the real one: it can call a
 * walkable station unwalkable, never the reverse.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(
    nodeProcess?.cwd() ?? '',
    'src/app/core/scenes/hub-world/hub-world.scene.ts',
);

/** Walk-up interaction radius — HubWorldScene's own STATION_RADIUS. */
const STATION_RADIUS = 56;
/** Arcade body: 16×16, so ±8 from its centre. */
const HALF_BODY = 8;
/** Walking sprite (x,y) → body centre. */
const BODY_DY = 8;
/** Hub spawn (HubWorldScene.create, non-plot arrival) as a body centre. */
const SPAWN = { x: 300, y: 300 + BODY_DY };
/** Flood-fill resolution in px. Fine enough to find any gap a 16px body fits. */
const STEP = 2;

type Collider =
    | { kind: 'rect'; x: number; y: number; w: number; h: number }
    | { kind: 'circle'; cx: number; cy: number; r: number };

const COLLIDERS = OBSTACLES.colliders as Collider[];
const { mapWidth: MAP_W, mapHeight: MAP_H } = OBSTACLES;

/** Compass octant labels, `atan2`-ordered (screen y grows downward). */
const OCTANTS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'] as const;

/** Does the 16×16 body centred here overlap a collider or leave the map? */
function blocked(cx: number, cy: number): boolean {
    const left = cx - HALF_BODY;
    const right = cx + HALF_BODY;
    const top = cy - HALF_BODY;
    const bottom = cy + HALF_BODY;
    if (left < 0 || top < 0 || right > MAP_W || bottom > MAP_H) return true;
    for (const c of COLLIDERS) {
        if (c.kind === 'rect') {
            if (right > c.x && left < c.x + c.w && bottom > c.y && top < c.y + c.h) return true;
        } else {
            // Arcade separates a circle body by its circle, not its box:
            // nearest point on the body's AABB vs the centre.
            const nx = Math.min(Math.max(c.cx, left), right);
            const ny = Math.min(Math.max(c.cy, top), bottom);
            const dx = c.cx - nx;
            const dy = c.cy - ny;
            if (dx * dx + dy * dy < c.r * c.r) return true;
        }
    }
    return false;
}

/** Every body-centre cell the player can walk to from the hub spawn. */
function floodFromSpawn(): { cols: number; rows: number; open: Uint8Array } {
    const cols = Math.floor(MAP_W / STEP);
    const rows = Math.floor(MAP_H / STEP);
    const walkable = new Uint8Array(cols * rows);
    for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
            const cx = gx * STEP + STEP / 2;
            const cy = gy * STEP + STEP / 2;
            walkable[gy * cols + gx] = blocked(cx, cy) ? 0 : 1;
        }
    }

    const open = new Uint8Array(cols * rows);
    const start = Math.floor(SPAWN.y / STEP) * cols + Math.floor(SPAWN.x / STEP);
    if (!walkable[start]) throw new Error('hub spawn point is inside a collider');
    open[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        const gx = cell % cols;
        const gy = (cell - gx) / cols;
        // 4-way: a diagonal that only fits cornerwise is not a route Arcade
        // would actually slide the body through.
        const around = [
            gx > 0 ? cell - 1 : -1,
            gx < cols - 1 ? cell + 1 : -1,
            gy > 0 ? cell - cols : -1,
            gy < rows - 1 ? cell + cols : -1,
        ];
        for (const next of around) {
            if (next >= 0 && walkable[next] && !open[next]) {
                open[next] = 1;
                queue.push(next);
            }
        }
    }
    return { cols, rows, open };
}

const REACH = floodFromSpawn();

/**
 * How the walk-up prompt sees a station: the octants a player can stand in
 * within STATION_RADIUS, and how close they can get at all.
 *
 * `updateStationPrompt` measures sprite→station, so every candidate cell is
 * converted back from a body centre to a sprite position first.
 */
function approach(station: { x: number; y: number }): {
    octants: string[];
    closest: number;
} {
    const octants = new Set<string>();
    let closest = Infinity;
    // Whole-grid scan, not a window around the station: when a station IS
    // walled off, how far away the nearest standable tile is is the number
    // that tells you whether it drifted or landed in a sealed pocket.
    for (let gy = 0; gy < REACH.rows; gy++) {
        for (let gx = 0; gx < REACH.cols; gx++) {
            if (!REACH.open[gy * REACH.cols + gx]) continue;
            const spriteX = gx * STEP + STEP / 2;
            const spriteY = gy * STEP + STEP / 2 - BODY_DY;
            const dist = Math.hypot(spriteX - station.x, spriteY - station.y);
            if (dist < closest) closest = dist;
            if (dist < STATION_RADIUS) {
                const deg =
                    (((Math.atan2(spriteY - station.y, spriteX - station.x) * 180) / Math.PI) %
                        360 +
                        360) %
                    360;
                octants.add(OCTANTS[Math.floor(deg / 45)]);
            }
        }
    }
    return { octants: [...octants], closest };
}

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
    it('every StationKey has a coordinate the scan actually found', () => {
        const union = sliceBetween('type StationKey =', ';\n');
        const members = [...union.matchAll(/'([a-z-]+)'/g)].map(m => m[1]).sort();
        // Also the guard against a merge silently dropping a union member —
        // which is how 'visitor' went missing once before.
        expect(members).toEqual(
            [
                'bank', 'board', 'coin', 'dojo', 'gate', 'guild', 'megashop', 'party',
                'plot', 'pond', 'post', 'quiz', 'rps', 'shop', 'spring', 'storage',
                'team', 'tmshop', 'visitor', 'wareshop', 'yard', 'yard-chess',
                'yard-gummi', 'yard-memory',
            ].sort(),
        );
        expect(ALL_STATIONS.map(s => s.key).sort()).toEqual(members);
    });

    it.each(
        // Static list so a station that vanishes from the table is a missing
        // case, not a silently skipped one.
        [
            'gate', 'shop', 'tmshop', 'megashop', 'wareshop', 'storage', 'team', 'bank',
            'board', 'quiz', 'coin', 'party', 'spring', 'guild', 'post', 'dojo', 'yard',
            'yard-chess', 'yard-gummi', 'yard-memory', 'rps', 'pond', 'plot', 'visitor',
        ],
    )('%s can be walked up to from the hub spawn', key => {
        const station = ALL_STATIONS.find(s => s.key === key);
        expect(station, `no coordinate for station '${key}'`).toBeDefined();
        const { octants, closest } = approach(station!);
        expect(
            octants.length,
            `station '${key}' at (${station!.x},${station!.y}) is walled off — ` +
                `the nearest the player can stand is ${closest.toFixed(0)}px, ` +
                `and the walk-up prompt needs ${STATION_RADIUS}px`,
        ).toBeGreaterThan(0);
    });

    it('Whiscash Pond can be walked up to from every side', () => {
        // The reported bug (playtest 2026-09-12) and its acceptance bar: the
        // pond is not just reachable, it is approachable the way a player
        // wandering the square would come at it, from any direction.
        const pond = ALL_STATIONS.find(s => s.key === 'pond');
        expect(pond).toBeDefined();
        const { octants, closest } = approach(pond!);
        expect(closest).toBeLessThan(STATION_RADIUS);
        expect([...octants].sort()).toEqual([...OCTANTS].sort());
    });
});
