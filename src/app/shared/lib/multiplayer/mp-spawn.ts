import type { GridPos } from './protocol';

/**
 * Deterministic spawn tile for EVERY party member: rank the party by
 * sorted peer id; rank 0 takes the seeded tile, rank k takes the k-th
 * tile of a fixed-order BFS ring around it. Identical on all clients
 * (same ids + same walkability ⇒ same assignment), so it both places the
 * local player and seeds the round roster with expected peer positions.
 *
 * Every floor-build path must re-run this around THAT floor's spawn —
 * reusing a stale ring was the "we all stack on one tile and someone
 * teleports each floor" bug.
 */
export function assignSpawnTiles(
    peerIds: readonly string[],
    seed: GridPos,
    walkable: (x: number, y: number) => boolean,
): Map<string, GridPos> {
    const ids = [...peerIds].sort();
    const discovered = discoverRing(seed, ids.length - 1, walkable);
    const assignments = new Map<string, GridPos>();
    ids.forEach((id, rank) => {
        assignments.set(id, rank === 0 ? { ...seed } : discovered[rank - 1] ?? { ...seed });
    });
    return assignments;
}

/**
 * Spawn tiles from an AUTHORED list instead of a ring: rank k of the party
 * (same sorted-id order as `assignSpawnTiles`) takes `slots[k]`. Boss arenas
 * are hand-shaped rooms whose formation is part of the staging, so the tiles
 * come from the arena rather than from a BFS around one of them.
 *
 * A party larger than the slot list — or a list with a tile that isn't
 * walkable here — falls back to the ring around the last usable slot, so the
 * result is still one distinct tile per member.
 */
export function assignArenaSlots(
    peerIds: readonly string[],
    slots: readonly GridPos[],
    walkable: (x: number, y: number) => boolean,
): Map<string, GridPos> {
    const ids = [...peerIds].sort();
    const assignments = new Map<string, GridPos>();
    const taken = new Set<string>();
    const overflow: string[] = [];
    ids.forEach((id, rank) => {
        const slot = slots[rank];
        const key = slot ? `${slot.x},${slot.y}` : '';
        if (!slot || taken.has(key) || !walkable(slot.x, slot.y)) {
            overflow.push(id);
            return;
        }
        taken.add(key);
        assignments.set(id, { ...slot });
    });
    if (overflow.length > 0) {
        const anchor = slots[slots.length - 1] ?? { x: 0, y: 0 };
        const spare = discoverRing(
            anchor,
            overflow.length,
            (x, y) => walkable(x, y) && !taken.has(`${x},${y}`),
        );
        overflow.forEach((id, i) => {
            const pos = spare[i] ?? { ...anchor };
            taken.add(`${pos.x},${pos.y}`);
            assignments.set(id, pos);
        });
    }
    return assignments;
}

/**
 * The first `count` walkable tiles around `seed`, excluding the seed itself.
 * Fixed neighbor order keeps the BFS identical on every client, so the
 * first discovered tiles always belong to the lower-ranked peers.
 */
function discoverRing(
    seed: GridPos,
    count: number,
    walkable: (x: number, y: number) => boolean,
): GridPos[] {
    const NEIGHBORS = [
        { x: 0, y: -1 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: -1, y: 0 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
        { x: -1, y: -1 },
    ];
    const seen = new Set<string>([`${seed.x},${seed.y}`]);
    const queue: GridPos[] = [{ ...seed }];
    const discovered: GridPos[] = [];
    while (queue.length > 0 && discovered.length < count) {
        const cur = queue.shift()!;
        for (const n of NEIGHBORS) {
            const next = { x: cur.x + n.x, y: cur.y + n.y };
            const key = `${next.x},${next.y}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (!walkable(next.x, next.y)) continue;
            queue.push(next);
            discovered.push(next);
            if (discovered.length >= count) break;
        }
    }
    return discovered;
}
