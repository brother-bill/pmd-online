import type { DungeonEntity, GridPosition } from './entity-types';
import { chebyshev } from '../grid-util';
import { isEnemy } from './entity-queries';

function posKey(pos: GridPosition): string {
    return `${pos.x},${pos.y}`;
}

/**
 * One entity per tile — the invariant every occupancy check in the game
 * leans on (`canMoveTo`, the AI's pathing, the leader/ally swap).
 *
 * The spatial index used to be written blind: `add`/`moveEntity` did a bare
 * `grid.set(key, entity)`, so placing an entity on an occupied tile silently
 * EVICTED the previous occupant from the index while leaving it in
 * `entities` with its position unchanged. That entity became a ghost —
 * invisible to `getAt`, so every occupancy check waved others onto its tile,
 * and `remove()` on the newcomer then deleted the ghost's key too. The
 * player standing inside their own partner is what that looks like on
 * screen. The mutators below refuse to clobber, so a placement bug now
 * surfaces as a loud console error instead of a corrupted board.
 */
export class EntityGrid {
    private grid = new Map<string, DungeonEntity>();
    private entities = new Map<string, DungeonEntity>();

    getAt(pos: GridPosition): DungeonEntity | undefined {
        return this.grid.get(posKey(pos));
    }

    getById(id: string): DungeonEntity | undefined {
        return this.entities.get(id);
    }

    /**
     * Place an entity. Returns false (and places nothing) when another
     * entity already holds the tile — the caller must pick a free one.
     */
    add(entity: DungeonEntity): boolean {
        const key = posKey(entity.position);
        const occupant = this.grid.get(key);
        if (occupant && occupant.id !== entity.id) {
            console.error(
                `[EntityGrid] refusing to stack ${entity.id} onto ${occupant.id} at ${key}`,
            );
            return false;
        }
        // A re-add at a new position must not leave the old tile flagged
        // occupied forever (a phantom wall nothing can ever step on).
        this.dropStaleKeyFor(entity);
        this.entities.set(entity.id, entity);
        this.grid.set(key, entity);
        return true;
    }

    remove(entity: DungeonEntity): void {
        this.entities.delete(entity.id);
        // Only clear the tile if it's still OURS: deleting blind would evict
        // whoever legitimately holds it now.
        const key = posKey(entity.position);
        if (this.grid.get(key)?.id === entity.id) this.grid.delete(key);
        this.dropStaleKeyFor(entity);
    }

    /**
     * Commit a step. Returns false (and moves nothing) when the destination
     * is taken — every caller decides with `canMoveTo` first, so a false
     * here means a decision and its commit disagreed.
     */
    moveEntity(entity: DungeonEntity, from: GridPosition, to: GridPosition): boolean {
        const toKey = posKey(to);
        const occupant = this.grid.get(toKey);
        if (occupant && occupant.id !== entity.id) {
            console.error(
                `[EntityGrid] ${entity.id} cannot step onto ${occupant.id} at ${toKey}`,
            );
            return false;
        }
        const fromKey = posKey(from);
        if (this.grid.get(fromKey)?.id === entity.id) this.grid.delete(fromKey);
        this.dropStaleKeyFor(entity);
        entity.position = { x: to.x, y: to.y };
        this.entities.set(entity.id, entity);
        this.grid.set(toKey, entity);
        return true;
    }

    /** Forget any index slot still pointing at this entity from elsewhere. */
    private dropStaleKeyFor(entity: DungeonEntity): void {
        for (const [key, indexed] of this.grid) {
            if (indexed.id === entity.id && key !== posKey(entity.position)) {
                this.grid.delete(key);
            }
        }
    }

    /**
     * Trade two entities' tiles (PMD leader/ally swap). A moveEntity pair
     * can't express this: each key gets overwritten by one entity and then
     * deleted for the other, corrupting the grid.
     */
    swapEntities(a: DungeonEntity, b: DungeonEntity): void {
        const posA = { x: a.position.x, y: a.position.y };
        const posB = { x: b.position.x, y: b.position.y };
        a.position = posB;
        b.position = posA;
        this.grid.set(posKey(posB), a);
        this.grid.set(posKey(posA), b);
    }

    /**
     * The living combatants on each side.
     *
     * Decoys are excluded from BOTH (doc 30 §1.1, G4b). A decoy stands on
     * the grid and can be hit, so `getAt` / `getEntitiesInRange` — the
     * targeting queries — still find it, which is the entire point. But it
     * is not a party member and not an enemy: these two accessors are what
     * the engine means by "who takes a turn", "who heals on the walk clock",
     * "who is left to beat for the annihilation victory" and "who shows in
     * the HUD", and a decoy belongs in none of them. One exclusion here
     * beats a decoy branch in every one of those ~20 loops.
     */
    getAllEnemies(): DungeonEntity[] {
        const enemies: DungeonEntity[] = [];
        for (const entity of this.entities.values()) {
            if (isEnemy(entity) && !entity.isDecoy) {
                enemies.push(entity);
            }
        }
        return enemies;
    }

    getAllAllies(): DungeonEntity[] {
        const allies: DungeonEntity[] = [];
        for (const entity of this.entities.values()) {
            if (entity.isAlly && !entity.isPlayer && !entity.isDecoy) {
                allies.push(entity);
            }
        }
        return allies;
    }

    /** Every decoy currently standing (floor teardown, and the one-at-a-time rule). */
    getAllDecoys(): DungeonEntity[] {
        return [...this.entities.values()].filter(e => e.isDecoy);
    }

    getEntitiesInRange(center: GridPosition, range: number): DungeonEntity[] {
        const result: DungeonEntity[] = [];
        for (const entity of this.entities.values()) {
            if (chebyshev(entity.position, center) <= range) {
                result.push(entity);
            }
        }
        return result;
    }

    getPlayer(): DungeonEntity | undefined {
        for (const entity of this.entities.values()) {
            if (entity.isPlayer) return entity;
        }
        return undefined;
    }

    clear(): void {
        this.grid.clear();
        this.entities.clear();
    }
}
