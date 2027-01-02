import {
    assignSpawnTiles,
    nearestStandableTile,
    reservedSpawnTiles,
} from '../../multiplayer/lib/mp-spawn';
import { cutOffFromStairs, isGroundAt, spawnRingWalkable, standableNear, type FloorTileReader } from './party-tiles';

/**
 * A floor drawn as rows: `#` wall, `X` the map border (an impassable wall),
 * `~` the dungeon's secondary terrain (water, lava or a chasm), `.` ground
 * and `S` a staircase on ground. `getTileAt(x, y)` reads row y, column x,
 * as `DungeonDataManager` does.
 */
function floorOf(rows: readonly string[]): {
    floor: FloorTileReader;
    width: number;
    stairs: { x: number; y: number }[];
} {
    const stairs: { x: number; y: number }[] = [];
    rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
            if (ch === 'S') stairs.push({ x, y });
        }),
    );
    return {
        floor: {
            getTileAt(x, y) {
                const ch = rows[y]?.[x];
                if (ch === undefined) return undefined;
                if (ch === '#' || ch === 'X') return { type: 0, impassable: ch === 'X' };
                if (ch === '~') return { type: 1, impassable: false };
                return { type: 2, impassable: false };
            },
        },
        width: Math.max(...rows.map(r => r.length)),
        stairs,
    };
}

const key = (at: { x: number; y: number }) => `${at.x},${at.y}`;

/**
 * A room with a lake down its east side and, inside the lake, one tile of
 * ground (8,2): a pocket nobody can walk to from the stairs at (1,1).
 */
const LAKE = [
    'XXXXXXXXXXX',
    'XS.....~~~X',
    'X......~.~X',
    'X......~~~X',
    'XXXXXXXXXXX',
];
const WATER = ['7,1', '8,1', '9,1', '7,2', '9,2', '7,3', '8,3', '9,3'];
const POCKET = { x: 8, y: 2 };

/** The rule both helpers had before #6099: any tile that is not a wall. */
const anyNonWall = (floor: FloorTileReader) => (x: number, y: number) => {
    const tile = floor.getTileAt(x, y);
    return !!tile && tile.type !== 0;
};

describe('isGroundAt', () => {
    const { floor } = floorOf(LAKE);

    it('accepts ground and stairs', () => {
        expect(isGroundAt(floor, 2, 2)).toBe(true);
        expect(isGroundAt(floor, 1, 1)).toBe(true);
        expect(isGroundAt(floor, POCKET.x, POCKET.y)).toBe(true);
    });

    it('refuses the secondary terrain, walls and tiles off the floor', () => {
        for (const at of WATER) {
            const [x, y] = at.split(',').map(Number);
            expect(isGroundAt(floor, x, y)).toBe(false);
        }
        expect(isGroundAt(floor, 0, 0)).toBe(false);
        expect(isGroundAt(floor, -1, 2)).toBe(false);
        expect(isGroundAt(floor, 40, 40)).toBe(false);
    });
});

describe('spawnRingWalkable', () => {
    const { floor } = floorOf(LAKE);
    const seed = { x: 6, y: 2 }; // on the lake's shore

    it('is a fixture the old rule got wrong: a non-wall ring beside the lake takes water', () => {
        const old = reservedSpawnTiles(seed, anyNonWall(floor));
        expect([...old].some(at => WATER.includes(at))).toBe(true);
    });

    it('never puts a party member on water beside a lake', () => {
        const ring = assignSpawnTiles(['a', 'b', 'c', 'd'], seed, spawnRingWalkable(floor));
        expect(ring.size).toBe(4);
        for (const at of ring.values()) {
            expect(WATER).not.toContain(key(at));
            expect(isGroundAt(floor, at.x, at.y)).toBe(true);
        }
        // four distinct tiles, so nobody stacks for want of ground
        expect(new Set([...ring.values()].map(key)).size).toBe(4);
    });

    it('keeps the reserved set (the opening enemies skip it) off the water too', () => {
        for (const at of reservedSpawnTiles(seed, spawnRingWalkable(floor))) {
            expect(WATER).not.toContain(at);
        }
    });

    it('never hands out ground across the water, however large the party', () => {
        // more ranks than the room has ground: the ring runs out of shore
        // before it would ever reach the pocket
        const ids = Array.from({ length: 40 }, (_, i) => `p${String(i).padStart(2, '0')}`);
        const ring = assignSpawnTiles(ids, seed, spawnRingWalkable(floor));
        for (const at of ring.values()) {
            expect(key(at)).not.toBe(key(POCKET));
            expect(WATER).not.toContain(key(at));
        }
    });
});

describe('cutOffFromStairs', () => {
    it('counts a step the game allows as a way out: a diagonal between water, never past a wall', () => {
        const wet = floorOf(['XXXXX', 'XS~~X', 'X~.~X', 'XXXXX']);
        const walled = floorOf(['XXXXX', 'XS#~X', 'X#.~X', 'XXXXX']);
        const cutOff = ({ floor, width, stairs }: ReturnType<typeof floorOf>) =>
            cutOffFromStairs({ floor, width, stairs, canWalk: (x, y) => isGroundAt(floor, x, y) })(2, 2);
        expect(cutOff(wet)).toBe(false);
        expect(cutOff(walled)).toBe(true);
    });
});

describe('standableNear', () => {
    const lake = floorOf(LAKE);
    const grounded = (x: number, y: number) => isGroundAt(lake.floor, x, y);
    const swimmer = (x: number, y: number) => lake.floor.getTileAt(x, y)?.type !== 0;
    const nobody = () => true;
    const base = { floor: lake.floor, width: lake.width, stairs: lake.stairs, free: nobody };

    it('leaves a walker on ground it can stand on', () => {
        expect(standableNear({ x: 3, y: 2 }, { ...base, canEnter: grounded })).toEqual({ x: 3, y: 2 });
    });

    it('takes a walker off ground it can stand on and never leave: the pocket in the lake (player report 2026-12-31)', () => {
        // A rejoin or a correction that names the pocket: ground, so the
        // walker could stand there, and no way to the stairs from it.
        expect(grounded(POCKET.x, POCKET.y)).toBe(true);
        const at = standableNear(POCKET, { ...base, canEnter: grounded });
        expect(at).toEqual({ x: 6, y: 1 });
    });

    it('leaves a swimmer in the pocket, and anybody on a floor with no stairs', () => {
        expect(standableNear(POCKET, { ...base, canEnter: swimmer })).toEqual(POCKET);
        expect(standableNear(POCKET, { ...base, stairs: [], canEnter: grounded })).toEqual(POCKET);
    });

    it('leaves a Ghost in a room only its walls lead out of', () => {
        const sealed = floorOf(['XXXXXXX', 'XS..#.X', 'XXXXXXX']);
        const open = (x: number, y: number) => isGroundAt(sealed.floor, x, y);
        const phases = (x: number, y: number) => {
            const tile = sealed.floor.getTileAt(x, y);
            return !!tile && !tile.impassable;
        };
        const here = { floor: sealed.floor, width: sealed.width, stairs: sealed.stairs, free: nobody, canEnter: open };
        expect(standableNear({ x: 5, y: 1 }, { ...here, canWalk: phases })).toEqual({ x: 5, y: 1 });
        expect(standableNear({ x: 5, y: 1 }, here)).toEqual({ x: 3, y: 1 });
    });

    it('leaves a swimmer on the water it was told to stand on', () => {
        expect(standableNear({ x: 7, y: 2 }, { ...base, canEnter: swimmer })).toEqual({ x: 7, y: 2 });
    });

    it('moves a non-swimmer off the water onto ground', () => {
        const at = standableNear({ x: 7, y: 2 }, { ...base, canEnter: grounded });
        expect(at).not.toBeNull();
        expect(isGroundAt(lake.floor, at!.x, at!.y)).toBe(true);
        expect(at!.x).toBeLessThanOrEqual(6);
    });

    it('refuses the ground across the water, even when it is the nearest', () => {
        // From (8,1) the pocket is one step away and the shore two: the
        // nearest ground, reachability aside, is the pocket.
        const from = { x: 8, y: 1 };
        expect(nearestStandableTile(from, grounded)).toEqual(POCKET);

        const at = standableNear(from, { ...base, canEnter: grounded });
        expect(at).toEqual({ x: 6, y: 1 });
    });

    it('skips a tile another body stands on', () => {
        const at = standableNear(
            { x: 8, y: 1 },
            { ...base, canEnter: grounded, free: (x, y) => !(x === 6 && y === 1) },
        );
        expect(at).toEqual({ x: 6, y: 2 });
    });

    it('takes the nearest ground on a floor with no stairs to flood from', () => {
        const at = standableNear({ x: 8, y: 1 }, { ...base, stairs: [], canEnter: grounded });
        expect(at).toEqual(POCKET);
    });

    it('returns null when no reachable ground is in range', () => {
        expect(
            standableNear({ x: 8, y: 1 }, { ...base, canEnter: grounded, maxRadius: 1 }),
        ).toBeNull();
    });
});

