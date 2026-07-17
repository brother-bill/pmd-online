import type { DungeonEntity, GridPosition } from './entity-types';

function posKey(pos: GridPosition): string {
    return `${pos.x},${pos.y}`;
}

export class EntityGrid {
    private grid = new Map<string, DungeonEntity>();
    private entities = new Map<string, DungeonEntity>();

    getAt(pos: GridPosition): DungeonEntity | undefined {
        return this.grid.get(posKey(pos));
    }

    getById(id: string): DungeonEntity | undefined {
        return this.entities.get(id);
    }

    add(entity: DungeonEntity): void {
        this.entities.set(entity.id, entity);
        this.grid.set(posKey(entity.position), entity);
    }

    remove(entity: DungeonEntity): void {
        this.entities.delete(entity.id);
        this.grid.delete(posKey(entity.position));
    }

    moveEntity(entity: DungeonEntity, from: GridPosition, to: GridPosition): void {
        this.grid.delete(posKey(from));
        entity.position = { x: to.x, y: to.y };
        this.grid.set(posKey(to), entity);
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

    getAllEnemies(): DungeonEntity[] {
        const enemies: DungeonEntity[] = [];
        for (const entity of this.entities.values()) {
            if (!entity.isPlayer && !entity.isAlly) {
                enemies.push(entity);
            }
        }
        return enemies;
    }

    getAllAllies(): DungeonEntity[] {
        const allies: DungeonEntity[] = [];
        for (const entity of this.entities.values()) {
            if (entity.isAlly && !entity.isPlayer) {
                allies.push(entity);
            }
        }
        return allies;
    }

    getEntitiesInRange(center: GridPosition, range: number): DungeonEntity[] {
        const result: DungeonEntity[] = [];
        for (const entity of this.entities.values()) {
            const dx = Math.abs(entity.position.x - center.x);
            const dy = Math.abs(entity.position.y - center.y);
            if (dx <= range && dy <= range) {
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
