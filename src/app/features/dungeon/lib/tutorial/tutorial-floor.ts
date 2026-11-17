import { FloorLayout, HiddenStairsType, TerrainType } from '../../../../shared/lib/floor-generator';
import type { FloorProperties, Tile } from '../../../../shared/lib/floor-generator';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import type { GridPoint } from '../dungeon-generator/floor-reachability';
import { hash32, mixSeed } from '../../../../shared/lib/util/rng';
import { DungeonPathfinder } from '../turn-system/dungeon-pathfinder';
import { ALLY_SPAWN_OFFSETS, CARDINAL_FIRST_OFFSETS, chebyshev } from '../../../../shared/lib/grid/grid-util';

const CARDINAL_STEPS = CARDINAL_FIRST_OFFSETS.slice(0, 4);
/** Party slots 1-2 (doc 03 §4): the allies who spawn around the leader. */
const PARTY_ALLY_SLOTS = 2;

export interface TutorialFloorRecipe {
    items: readonly string[];
    enemies: readonly { species: string; level: number }[];
}

export interface TutorialFloorPlan {
    items: { pos: GridPoint; itemId: string }[];
    enemies: { pos: GridPoint; species: string; level: number }[];
}

/** A generated small floor whose loot and encounters belong entirely to the recipe. */
export function tutorialFloorProperties(): Partial<FloorProperties> {
    return {
        layout: FloorLayout.LAYOUT_SMALL,
        room_density: 4,
        item_density: 0,
        buried_item_density: 0,
        enemy_density: 0,
        trap_density: 0,
        kecleon_shop_chance: 0,
        monster_house_chance: 0,
        secondary_structures_budget: 0,
        secondary_terrain_density: 0,
        room_flags: { f_room_imperfections: false, f_secondary_terrain_generation: false },
        hidden_stairs_type: HiddenStairsType.HIDDEN_STAIRS_NONE,
        hidden_stairs_spawn_chance: 0,
    };
}

/**
 * The tiles the party's allies will spawn on: the first open tiles around
 * the leader in `ALLY_SPAWN_OFFSETS` order, as the scene places them.
 */
export function allySpawnTiles(tiles: Tile[][], spawn: GridPoint): GridPoint[] {
    return ALLY_SPAWN_OFFSETS
        .map(delta => ({ x: spawn.x + delta.x, y: spawn.y + delta.y }))
        .filter(pos => {
            const tile = tiles[pos.x]?.[pos.y];
            return !!tile && tile.terrain_flags.terrain_type !== TerrainType.TERRAIN_WALL;
        })
        .slice(0, PARTY_ALLY_SLOTS);
}

/**
 * Author encounters onto the final (possibly carved) floor without mutating it
 * or drawing from gameplayRng. Recipe order is Apple, Oran Berry, Reviver Seed.
 * Short routes use nearby ground when there is no room for all three on-path.
 * Nothing lands on the spawn, the stairs or an ally's spawn tile: an item
 * there sat under the partner, and an encounter there never spawned.
 */
export function planTutorialFloor(
    tiles: Tile[][],
    spawn: GridPoint,
    stairs: GridPoint,
    seed: number,
    recipe: TutorialFloorRecipe,
): TutorialFloorPlan {
    const ground = (pos: GridPoint) =>
        tiles[pos.x]?.[pos.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
    const sameEndpoint = spawn.x === stairs.x && spawn.y === stairs.y;
    if (!isReachableOnFoot(tiles, spawn, stairs)) {
        throw new Error('Tutorial floor needs a walkable spawn-to-stairs path');
    }
    const key = (pos: GridPoint) => `${pos.x},${pos.y}`;
    // Every placement starts from the same spawn. Visit its ground component
    // once instead of repeating a whole-floor BFS for each candidate cell.
    const cameFrom = new Map<string, GridPoint | null>([[key(spawn), null]]);
    const queue: GridPoint[] = [spawn];
    for (let head = 0; head < queue.length; head++) {
        const pos = queue[head];
        for (const delta of CARDINAL_STEPS) {
            const next = { x: pos.x + delta.x, y: pos.y + delta.y };
            const nextKey = key(next);
            if (cameFrom.has(nextKey) || !ground(next)) continue;
            cameFrom.set(nextKey, pos);
            queue.push(next);
        }
    }
    const reachable = new Set(cameFrom.keys());
    const searched = DungeonPathfinder.findPath(spawn, stairs, ground, pos => !ground(pos));
    // The search gives up after a fixed node budget, so a long route on a
    // connected floor came back empty and the floor never went live. The
    // flood's shortest cardinal route stands in for it.
    const path = sameEndpoint || searched.length > 0 ? [spawn, ...searched] : floodRoute(cameFrom, stairs, key);
    const occupied = new Set([key(spawn), key(stairs), ...allySpawnTiles(tiles, spawn).map(key)]);
    const pathKeys = new Set(path.map(key));
    const candidates: GridPoint[] = [];
    // Keep x-major candidate order: seeded tie-breaking must not depend on
    // the flood-fill traversal order.
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const pos = { x, y };
            const posKey = key(pos);
            if (!occupied.has(posKey) && reachable.has(posKey)) {
                candidates.push(pos);
            }
        }
    }
    const choose = (
        pool: GridPoint[],
        score: (pos: GridPoint) => number,
        salt: number,
    ): GridPoint => {
        const tie = (pos: GridPoint) => hash32(mixSeed(mixSeed(seed, salt), pos.x * 0x10000 + pos.y));
        const free = pool.filter(p => !occupied.has(key(p)));
        const pos = (free.length > 0 ? free : candidates.filter(p => !occupied.has(key(p)))).sort((a, b) =>
            score(a) - score(b) || tie(a) - tie(b) || a.x - b.x || a.y - b.y,
        )[0];
        if (!pos) throw new Error('Tutorial floor has too few eligible placement tiles');
        occupied.add(key(pos));
        return { ...pos };
    };
    const targetAt = (fraction: number) => path[Math.round((path.length - 1) * fraction)];
    let previousIndex = 0;
    const items = recipe.items.map((itemId, index) => {
        const target = targetAt([0.25, 0.6, 0.8][index] ?? 0.8);
        const later = recipe.items.length - index - 1;
        // Reserve later free path cells so even a short route retains item order.
        const free = path.slice(previousIndex + 1).filter(p => !occupied.has(key(p)));
        const onPath = free.slice(0, Math.max(0, free.length - later));
        const pos = choose(onPath.length > 0 ? onPath : candidates,
            p => chebyshev(p, target), index);
        previousIndex = Math.max(previousIndex, path.findIndex(p => key(p) === key(pos)));
        return { pos, itemId };
    });
    const stairsRoom = tiles[stairs.x][stairs.y].room_index;
    const enemies = recipe.enemies.map((enemy, index) => {
        const target = index === 0 ? targetAt(0.45) : stairs;
        const pool = index === 0
            ? candidates.filter(p => !pathKeys.has(key(p)) && path.some(step => chebyshev(p, step) <= 2))
            : candidates;
        const pos = choose(pool, p => {
            const outsideStairsRoom = index > 0 && stairsRoom < 0xfe &&
                tiles[p.x][p.y].room_index !== stairsRoom;
            return (outsideStairsRoom ? tiles.length + tiles[p.x].length : 0) + chebyshev(p, target);
        }, recipe.items.length + index);
        return { pos, ...enemy };
    });
    return { items, enemies };
}

/** Spawn to `goal` along the flood's parent links (both ends included). */
function floodRoute(
    cameFrom: Map<string, GridPoint | null>,
    goal: GridPoint,
    key: (pos: GridPoint) => string,
): GridPoint[] {
    const route: GridPoint[] = [];
    for (let at: GridPoint | null | undefined = goal; at; at = cameFrom.get(key(at))) route.push(at);
    return route.reverse();
}
