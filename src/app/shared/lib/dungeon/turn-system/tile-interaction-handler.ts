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
    type: 'stairs' | 'item' | 'trap' | 'full-bag' | 'none';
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
            const count = tileState.hasItem.count ?? 1;
            const itemName = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
            if (!this.store.addToInventory(itemKey, count)) {
                // Full bag → swap/leave prompt handled by the turn engine (doc 06 §3.1)
                return { type: 'full-bag', itemKey };
            }
            this.dungeonState.pickUpItem(pos.x, pos.y);
            context.addMessage(`You picked up a ${itemName}!`);
            EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey });
            return { type: 'item', itemKey };
        }

        // Priority 2.5: Mission client (rescue/deliver — doc 05)
        if (tileState.hasMissionClient) {
            const client = tileState.hasMissionClient;
            if (client.kind === 'rescue') {
                context.addMessage(`You found ${client.species}! They were whisked to safety!`);
                this.dungeonState.clearMissionClient(pos.x, pos.y);
                EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                    missionId: client.missionId,
                    kind: 'rescue',
                    satisfied: true,
                });
            } else {
                const wanted = client.wants ?? '';
                const hasItem = this.store.inventory().some(i => i.itemKey === wanted && i.count > 0);
                if (hasItem) {
                    this.store.removeFromInventory(wanted, 1);
                    context.addMessage(
                        `${client.species}: "That's exactly what I needed! Thank you!"`,
                    );
                    this.dungeonState.clearMissionClient(pos.x, pos.y);
                    EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                        missionId: client.missionId,
                        kind: 'deliver',
                        satisfied: true,
                    });
                } else {
                    context.addMessage(
                        `${client.species}: "Do you have my ${wanted}? I'll wait right here."`,
                    );
                    EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                        missionId: client.missionId,
                        kind: 'deliver',
                        satisfied: false,
                    });
                }
            }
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
