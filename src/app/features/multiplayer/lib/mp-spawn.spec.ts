import { describe, expect, it } from 'vitest';
import { assignArenaSlots, assignSpawnTiles, escortSpawnTile, reservedSpawnTiles } from './mp-spawn';

const openFloor = () => true;
/** 3-wide corridor: only y === 1 walkable, x in [0, 9]. */
const corridor = (x: number, y: number) => y === 1 && x >= 0 && x <= 9;

describe('assignSpawnTiles (MP spawn ring)', () => {
    it('gives every peer a distinct walkable tile', () => {
        const ids = ['peer-c', 'peer-a', 'peer-b', 'self'];
        const tiles = assignSpawnTiles(ids, { x: 5, y: 5 }, openFloor);
        const keys = [...tiles.values()].map(p => `${p.x},${p.y}`);
        expect(new Set(keys).size).toBe(ids.length);
    });

    it('is deterministic and order-independent for the same peer set', () => {
        const a = assignSpawnTiles(['b', 'a', 'c'], { x: 4, y: 4 }, openFloor);
        const b = assignSpawnTiles(['c', 'b', 'a'], { x: 4, y: 4 }, openFloor);
        expect([...a.entries()]).toEqual([...b.entries()]);
    });

    it('rank 0 (lowest sorted id) takes the seeded tile', () => {
        const tiles = assignSpawnTiles(['zed', 'alpha'], { x: 2, y: 3 }, openFloor);
        expect(tiles.get('alpha')).toEqual({ x: 2, y: 3 });
        expect(tiles.get('zed')).not.toEqual({ x: 2, y: 3 });
    });

    it('never assigns an unwalkable tile (small arena stays inside walls)', () => {
        const ids = ['a', 'b', 'c', 'd'];
        const tiles = assignSpawnTiles(ids, { x: 5, y: 1 }, corridor);
        for (const pos of tiles.values()) {
            expect(corridor(pos.x, pos.y), JSON.stringify(pos)).toBe(true);
        }
    });

    it('falls back to the seed when the ring cannot fit everyone', () => {
        // Single walkable tile — everyone shares the seed rather than
        // landing in a wall (arbitration handles the rest)
        const single = (x: number, y: number) => x === 0 && y === 0;
        const tiles = assignSpawnTiles(['a', 'b'], { x: 0, y: 0 }, single);
        expect(tiles.get('a')).toEqual({ x: 0, y: 0 });
        expect(tiles.get('b')).toEqual({ x: 0, y: 0 });
    });
});

describe('escortSpawnTile (a party escort walks in beside the party)', () => {
    const anyFree = () => true;
    const seed = { x: 5, y: 5 };
    const partyOf = (ids: string[], at = seed, walkable: (x: number, y: number) => boolean = openFloor) =>
        assignSpawnTiles(ids, at, walkable).values();

    it('stands right beside a party of one, as a solo escort does', () => {
        expect(escortSpawnTile(seed, partyOf(['self']), openFloor, anyFree)).toEqual({ x: 5, y: 4 });
    });

    it('takes the first tile past the ring a bigger party spawns on', () => {
        const ids = ['a', 'b', 'c'];
        const at = escortSpawnTile(seed, partyOf(ids), openFloor, anyFree)!;
        // The ring is up, then right; the escort takes down, beside the leader.
        expect(at).toEqual({ x: 5, y: 6 });
        for (const pos of partyOf(ids)) expect(pos).not.toEqual(at);
        // Inside the ring opening enemies keep clear of.
        expect(reservedSpawnTiles(seed, openFloor).has(`${at.x},${at.y}`)).toBe(true);
    });

    it('skips a tile that is taken and moves on in the same order', () => {
        const at = escortSpawnTile(seed, partyOf(['self']), openFloor, (x, y) => !(x === 5 && y === 4));
        expect(at).toEqual({ x: 6, y: 5 });
    });

    it('walks a corridor outward past the party, never through a wall', () => {
        // Seed (5,1); a party of three stands on (5,1), (6,1) and (4,1).
        const at = escortSpawnTile({ x: 5, y: 1 }, partyOf(['a', 'b', 'c'], { x: 5, y: 1 }, corridor), corridor, anyFree);
        expect(at).toEqual({ x: 7, y: 1 });
    });

    it('is the same answer on every call (no RNG draw)', () => {
        const first = escortSpawnTile(seed, partyOf(['a', 'b']), openFloor, anyFree);
        expect(escortSpawnTile(seed, partyOf(['b', 'a']), openFloor, anyFree)).toEqual(first);
    });

    it('is null when no reachable tile is free', () => {
        const single = (x: number, y: number) => x === 0 && y === 0;
        expect(escortSpawnTile({ x: 0, y: 0 }, partyOf(['self'], { x: 0, y: 0 }, single), single, anyFree)).toBeNull();
    });
});

describe('assignArenaSlots (authored formation, e.g. the boss arena)', () => {
    const slots = [
        { x: 10, y: 12 },
        { x: 9, y: 12 },
        { x: 11, y: 12 },
        { x: 8, y: 12 },
    ];

    it('hands out slots by party order, rank 0 first', () => {
        const tiles = assignArenaSlots(['zed', 'alpha', 'mid'], slots, openFloor);
        expect(tiles.get('alpha')).toEqual(slots[0]);
        expect(tiles.get('mid')).toEqual(slots[1]);
        expect(tiles.get('zed')).toEqual(slots[2]);
    });

    it('is join-order independent — every client computes the same map', () => {
        const a = assignArenaSlots(['c', 'a', 'b'], slots, openFloor);
        const b = assignArenaSlots(['b', 'c', 'a'], slots, openFloor);
        expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
    });

    it('gives a full party distinct tiles (nobody shares, nobody is displaced)', () => {
        const ids = ['a', 'b', 'c', 'd'];
        const tiles = assignArenaSlots(ids, slots, openFloor);
        expect(new Set([...tiles.values()].map(p => `${p.x},${p.y}`)).size).toBe(ids.length);
    });

    it('overflows past the slot list into the ring, still distinct', () => {
        const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
        const tiles = assignArenaSlots(ids, slots, openFloor);
        expect(tiles.size).toBe(ids.length);
        expect(new Set([...tiles.values()].map(p => `${p.x},${p.y}`)).size).toBe(ids.length);
        // The first four keep their authored slots
        expect(tiles.get('a')).toEqual(slots[0]);
        expect(tiles.get('d')).toEqual(slots[3]);
    });

    it('skips a slot that is not walkable here', () => {
        const blocked = (x: number, y: number) => !(x === 9 && y === 12);
        const tiles = assignArenaSlots(['a', 'b', 'c'], slots, blocked);
        for (const pos of tiles.values()) {
            expect(blocked(pos.x, pos.y), JSON.stringify(pos)).toBe(true);
        }
        expect(new Set([...tiles.values()].map(p => `${p.x},${p.y}`)).size).toBe(3);
    });
});

// ── Stage 2: resume-sync helpers ────────────────────────────────────────
import { presenceSweepVerdict } from './floor-state';

describe('presenceSweepVerdict (phantom-floor round guard)', () => {
    it('same-floor dungeon peer is present', () => {
        expect(presenceSweepVerdict({ location: 'dungeon', floor: 5 }, 5)).toBe('present');
    });

    it('missing presence is gone', () => {
        expect(presenceSweepVerdict(undefined, 5)).toBe('gone');
    });

    it('hub peer is swept as in-hub', () => {
        expect(presenceSweepVerdict({ location: 'hub', floor: 0 }, 5)).toBe('in-hub');
    });

    it('a peer stuck on a different dungeon floor is a phantom (the resume soft-lock)', () => {
        expect(presenceSweepVerdict({ location: 'dungeon', floor: 1 }, 5)).toBe('other-floor');
    });

    it('legacy presence without location counts as dungeon', () => {
        expect(presenceSweepVerdict({ floor: 5 }, 5)).toBe('present');
        expect(presenceSweepVerdict({ floor: 2 }, 5)).toBe('other-floor');
    });
});
