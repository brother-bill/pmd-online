import { EventBus, AppEvents } from '../../../events';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import type { DungeonStateManager } from '../dungeon-state';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, GridPosition, TurnEngineContext } from './entity-types';

export enum TrapType {
    Warp = 'Warp',
    Spin = 'Spin',
    Poison = 'Poison',
    Trip = 'Trip',
    Hunger = 'Hunger',
}

export const TRAP_POOL: TrapType[] = [
    TrapType.Warp,
    TrapType.Spin,
    TrapType.Poison,
    TrapType.Trip,
    TrapType.Hunger,
];

export interface TileInteractionResult {
    type: 'stairs' | 'item' | 'trap' | 'none';
    haltTurnLoop?: boolean;
    trapType?: string;
    itemKey?: string;
}

/**
 * Checks what's on a tile when an entity steps on it.
 * Priority: stairs → item → trap. Pure logic, no Phaser.
 */
export class TileInteractionHandler {
    constructor(
        private readonly dungeonState: DungeonStateManager,
        private readonly store: DungeonTurnStore,
    ) {}

    checkTile(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult {
        // Only player triggers tile interactions
        if (!entity.isPlayer) return { type: 'none' };

        const tileState = this.dungeonState.getTileStateAt(pos.x, pos.y);
        if (!tileState) return { type: 'none' };

        // Priority 1: Stairs
        if (tileState.hasStairs) {
            const floor = this.store.floorNumber() + 1;
            context.addMessage('You found stairs! Moving to the next floor...');
            EventBus.emit(AppEvents.FLOOR_ADVANCED, { floor });
            return { type: 'stairs', haltTurnLoop: true };
        }

        // Priority 2: Item pickup
        if (tileState.hasItem && !tileState.hasItem.pickedUp) {
            const itemKey = tileState.hasItem.itemKey;
            this.dungeonState.pickUpItem(pos.x, pos.y);
            this.store.addToInventory(itemKey);

            const itemName = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
            context.addMessage(`You picked up a ${itemName}!`);
            EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey });
            return { type: 'item', itemKey };
        }

        // Priority 3: Trap
        if (tileState.hasTrap && !tileState.hasTrap.revealed) {
            const trapType = this.dungeonState.revealTrap(pos.x, pos.y);
            if (trapType) {
                context.addMessage(`Oh no! It's a ${trapType} Trap!`);
                EventBus.emit(AppEvents.TRAP_TRIGGERED, { x: pos.x, y: pos.y, trapType });
                return { type: 'trap', trapType };
            }
        }

        return { type: 'none' };
    }
}
