import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { TrapType } from './tile-interaction-handler';

export interface TrapEffectResult {
    skipTurn?: boolean;
    warp?: boolean;
}

/**
 * Applies trap effects after a trap is triggered. Pure logic, no Phaser.
 */
export class TrapEffectHandler {
    constructor(private readonly store: DungeonTurnStore) {}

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
                context.addMessage(`${entity.speciesName} got confused and lost a turn!`);
                return { skipTurn: true };

            case TrapType.Poison:
                context.addMessage(`${entity.speciesName} was poisoned!`);
                this.store.addStatusEffect({
                    type: 'poison',
                    remainingTurns: 5,
                    damagePerTurn: 1,
                });
                return {};

            case TrapType.Trip: {
                const droppedKey = this.store.dropRandomItem();
                if (droppedKey) {
                    const name = ITEM_CONFIGS[droppedKey]?.name ?? droppedKey;
                    context.addMessage(`${entity.speciesName} tripped and dropped a ${name}!`);
                } else {
                    context.addMessage(`${entity.speciesName} tripped!`);
                }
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
