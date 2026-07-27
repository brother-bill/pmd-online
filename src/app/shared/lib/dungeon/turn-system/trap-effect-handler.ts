import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { StatusEngine } from './status-engine';
import { TrapType } from './tile-interaction-handler';

export interface TrapEffectResult {
    skipTurn?: boolean;
    warp?: boolean;
    /**
     * Item knocked out of the bag by a Trip trap. The CALLER scatters it onto
     * the floor — this handler is Phaser-free and has no tile state. Before
     * 2026-07-27 nothing consumed it and the item was simply destroyed: the
     * log said "tripped and dropped a Apple" and the Apple ceased to exist.
     */
    droppedItemKey?: string;
}

/**
 * Applies trap effects after a trap is triggered. Pure logic, no Phaser.
 */
export class TrapEffectHandler {
    constructor(
        private readonly store: DungeonTurnStore,
        private readonly statusEngine: StatusEngine,
    ) {}

    applyTrapEffect(
        trapType: string,
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): TrapEffectResult {
        switch (trapType) {
            case TrapType.Warp:
                context.addMessage(`${entity.speciesName} was warped to another location!`);
                return { warp: true };

            case TrapType.Spin:
                this.statusEngine.apply(entity, 'confusion', msg => context.addMessage(msg));
                return {};

            case TrapType.Poison:
                this.statusEngine.apply(entity, 'poison', msg => context.addMessage(msg));
                return {};

            case TrapType.Trip: {
                const droppedKey = this.store.dropRandomItem();
                if (droppedKey) {
                    const name = ITEM_CONFIGS[droppedKey]?.name ?? droppedKey;
                    context.addMessage(`${entity.speciesName} tripped and dropped a ${name}!`);
                    return { droppedItemKey: droppedKey };
                }
                context.addMessage(`${entity.speciesName} tripped!`);
                return {};
            }

            case TrapType.Hunger:
                context.addMessage(`${entity.speciesName} suddenly feels very hungry!`);
                this.store.depleteBelly(10);
                return {};

            default:
                return {};
        }
    }
}
