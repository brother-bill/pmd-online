import { BALANCE } from '../../../shared/config/balance.config';
import { CARDINAL_FIRST_OFFSETS } from '../../../shared/lib/dungeon/grid-util';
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
 * The tiles a party floor keeps free of opening enemies: the seeded tile and
 * the ring a FULL party (`BALANCE.partyMaxPlayers`) would stand on, as
 * `"x,y"` keys for `EnemySpawner.spawnEnemies` (doc 51 §3 A).
 *
 * Deliberately not the ranks actually handed out. The ring is a BFS prefix,
 * so whoever ranks — the whole party on the opening floor, the entrants after
 * it, a cold joiner counting itself onto a floor the others built without it —
 * stands inside this set, and every client derives the same set from the same
 * floor. The spawner then skips the same tiles, names the same `enemy-N` and
 * draws the same stream on every screen, instead of each client skipping
 * whatever its own grid happened to hold.
 */
export function reservedSpawnTiles(
    seed: GridPos,
    walkable: (x: number, y: number) => boolean,
): Set<string> {
    const tiles = [seed, ...discoverRing(seed, BALANCE.partyMaxPlayers - 1, walkable)];
    return new Set(tiles.map(t => `${t.x},${t.y}`));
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
 * Fixed neighbor order (CARDINAL_FIRST_OFFSETS) keeps the BFS identical on
 * every client, so the first discovered tiles always belong to the
 * lower-ranked peers.
 */
function discoverRing(
    seed: GridPos,
    count: number,
    walkable: (x: number, y: number) => boolean,
): GridPos[] {
    const seen = new Set<string>([`${seed.x},${seed.y}`]);
    const queue: GridPos[] = [{ ...seed }];
    const discovered: GridPos[] = [];
    while (queue.length > 0 && discovered.length < count) {
        const cur = queue.shift()!;
        for (const n of CARDINAL_FIRST_OFFSETS) {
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
