import { describe, expect, it } from 'vitest';
import { assignSpawnTiles } from './mp-spawn';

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
