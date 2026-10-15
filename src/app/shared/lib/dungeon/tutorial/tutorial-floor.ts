import { FloorLayout, HiddenStairsType, TerrainType } from '../../dungeon-mystery';
import type { FloorProperties, Tile } from '../../dungeon-mystery';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import type { GridPoint } from '../dungeon-generator/floor-reachability';
import { hash32, mixSeed } from '../rng';
import { DungeonPathfinder } from '../turn-system/dungeon-pathfinder';
import { CARDINAL_FIRST_OFFSETS, chebyshev } from '../grid-util';

const CARDINAL_STEPS = CARDINAL_FIRST_OFFSETS.slice(0, 4);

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
 * Author encounters onto the final (possibly carved) floor without mutating it
 * or drawing from gameplayRng. Recipe order is Apple, Oran Berry, Reviver Seed.
 * Short routes use nearby ground when there is no room for all three on-path.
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
    const path = [spawn, ...DungeonPathfinder.findPath(spawn, stairs, ground, pos => !ground(pos))];
    const sameEndpoint = spawn.x === stairs.x && spawn.y === stairs.y;
    if ((!sameEndpoint && path.length < 2) || !isReachableOnFoot(tiles, spawn, stairs)) {
        throw new Error('Tutorial floor needs a walkable spawn-to-stairs path');
    }
    const key = (pos: GridPoint) => `${pos.x},${pos.y}`;
    const occupied = new Set([key(spawn), key(stairs)]);
    const pathKeys = new Set(path.map(key));
    // Every placement starts from the same spawn. Visit its ground component
    // once instead of repeating a whole-floor BFS for each candidate cell.
    const reachable = new Set([key(spawn)]);
    const queue: GridPoint[] = [spawn];
    for (let head = 0; head < queue.length; head++) {
        const pos = queue[head];
        for (const delta of CARDINAL_STEPS) {
            const next = { x: pos.x + delta.x, y: pos.y + delta.y };
            const nextKey = key(next);
            if (reachable.has(nextKey) || !ground(next)) continue;
            reachable.add(nextKey);
            queue.push(next);
        }
    }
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
        const pos = pool.filter(p => !occupied.has(key(p))).sort((a, b) =>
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
        const remaining = recipe.items.length - index;
        // Reserve later path cells so even a short route retains item order.
        const onPath = path.slice(previousIndex + 1, path.length - remaining);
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
