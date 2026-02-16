import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { PMDMoveRange, PMDMoveTarget } from '../../pokemon-data';
import { getPMDMove } from '../../pokemon-data';
import type { DungeonEntity, GridPosition, TurnEngineContext } from './entity-types';

const DIRECTION_OFFSETS: Record<Direction8, GridPosition> = {
    'up': { x: 0, y: -1 },
    'up-right': { x: 1, y: -1 },
    'right': { x: 1, y: 0 },
    'down-right': { x: 1, y: 1 },
    'down': { x: 0, y: 1 },
    'down-left': { x: -1, y: 1 },
    'left': { x: -1, y: 0 },
    'up-left': { x: -1, y: -1 },
};

const ALL_OFFSETS: readonly GridPosition[] = [
    { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 }, { x: 1, y: 1 },
    { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 }, { x: -1, y: -1 },
];

const ROOM_FLOOD_CAP = 100;

/**
 * Resolves PMDMoveRange to target tiles and finds entities in range.
 * Static utility class — no Phaser dependency.
 */
export class RangeResolver {
    /**
     * Get all tiles targeted by a move range from a given origin and direction.
     */
    static getTargetTiles(
        origin: GridPosition,
        direction: Direction8,
        range: PMDMoveRange,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        switch (range) {
            case 'front-1':
                return this.getFrontTiles(origin, direction, 1, false, isWalkable);
            case 'front-2':
                return this.getFrontTiles(origin, direction, 2, false, isWalkable);
            case 'front-10-piercing':
                return this.getFrontTiles(origin, direction, 10, true, isWalkable);
            case 'around-1':
                return this.getAroundTiles(origin, 1, isWalkable);
            case 'around-2':
                return this.getAroundTiles(origin, 2, isWalkable);
            case 'room':
                return this.getRoomTiles(origin, isWalkable);
            case 'floor':
                // Floor hits everything — return empty (caller handles as "all entities")
                return [];
            case 'self':
                return [{ x: origin.x, y: origin.y }];
        }
    }

    /**
     * Find all entities that a move can target from the attacker's position.
     */
    static findTargetsInRange(
        attacker: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): DungeonEntity[] {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            // Fallback: front-1 enemy targeting
            move = { range: 'front-1' as PMDMoveRange, target: 'enemy' as PMDMoveTarget };
        }

        const tiles = this.getTargetTiles(
            attacker.position,
            attacker.direction,
            move.range,
            pos => context.isWalkable(pos),
        );

        console.debug(
            `[Range] ${attacker.speciesName} using ${moveName}: range=${move.range} dir=${attacker.direction} → ${tiles.length} tiles checked`,
        );

        // For 'floor' range, we can't enumerate all tiles — handled by caller
        // For other ranges, check each tile for entities
        const targets: DungeonEntity[] = [];
        for (const tile of tiles) {
            const entity = context.getEntityAt(tile);
            if (entity && entity.id !== attacker.id && this.matchesTarget(attacker, entity, move.target)) {
                targets.push(entity);
            }
        }

        if (targets.length > 0) {
            console.debug(
                `[Range]   → targets: [${targets.map(t => `${t.speciesName}@(${t.position.x},${t.position.y})`).join(', ')}]`,
            );
        }

        return targets;
    }

    private static getFrontTiles(
        origin: GridPosition,
        direction: Direction8,
        maxDist: number,
        piercing: boolean,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        const offset = DIRECTION_OFFSETS[direction];
        if (!offset) return [];

        const tiles: GridPosition[] = [];
        for (let i = 1; i <= maxDist; i++) {
            const pos = { x: origin.x + offset.x * i, y: origin.y + offset.y * i };
            if (!isWalkable(pos)) {
                if (!piercing) break;
                // Piercing stops at walls
                break;
            }
            tiles.push(pos);
        }
        return tiles;
    }

    private static getAroundTiles(
        origin: GridPosition,
        radius: number,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        const tiles: GridPosition[] = [];
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                if (dx === 0 && dy === 0) continue;
                const pos = { x: origin.x + dx, y: origin.y + dy };
                if (isWalkable(pos)) {
                    tiles.push(pos);
                }
            }
        }
        return tiles;
    }

    private static getRoomTiles(
        origin: GridPosition,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        const tiles: GridPosition[] = [];
        const visited = new Set<string>();
        const queue: GridPosition[] = [origin];
        visited.add(`${origin.x},${origin.y}`);

        while (queue.length > 0 && tiles.length < ROOM_FLOOD_CAP) {
            const current = queue.shift()!;

            // Include all walkable tiles except origin
            if (current.x !== origin.x || current.y !== origin.y) {
                tiles.push(current);
            }

            for (const offset of ALL_OFFSETS) {
                const next = { x: current.x + offset.x, y: current.y + offset.y };
                const key = `${next.x},${next.y}`;
                if (visited.has(key)) continue;
                visited.add(key);
                if (isWalkable(next)) {
                    queue.push(next);
                }
            }
        }

        return tiles;
    }

    /**
     * Check if an entity matches the move's target type relative to the attacker.
     */
    private static matchesTarget(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveTarget: PMDMoveTarget,
    ): boolean {
        if (moveTarget === 'self') return false; // self-target doesn't hit others
        if (moveTarget === 'all') return true;

        const attackerIsHostile = !attacker.isPlayer && !attacker.isAlly;
        const targetIsHostile = !target.isPlayer && !target.isAlly;

        if (moveTarget === 'enemy') {
            // "enemy" means the target is on the opposing side
            return attackerIsHostile !== targetIsHostile;
        }

        if (moveTarget === 'ally') {
            // "ally" means same side
            return attackerIsHostile === targetIsHostile;
        }

        return false;
    }
}
