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

    // Fixed neighbor order keeps the BFS identical on every client;
    // the first discovered tiles belong to lower-ranked peers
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
    while (queue.length > 0 && discovered.length < ids.length - 1) {
        const cur = queue.shift()!;
        for (const n of NEIGHBORS) {
            const next = { x: cur.x + n.x, y: cur.y + n.y };
            const key = `${next.x},${next.y}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (!walkable(next.x, next.y)) continue;
            queue.push(next);
            discovered.push(next);
            if (discovered.length >= ids.length - 1) break;
        }
    }
    const assignments = new Map<string, GridPos>();
    ids.forEach((id, rank) => {
        assignments.set(id, rank === 0 ? { ...seed } : discovered[rank - 1] ?? { ...seed });
    });
    return assignments;
}
