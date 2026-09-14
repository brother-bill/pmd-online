import { EventBus, AppEvents } from '../../../events';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { POKE_MONEY_ITEM_ID } from '../../../config/item-registry';
import type { DungeonStateManager } from '../dungeon-state';
import { chance } from '../rng';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, GridPosition, TurnEngineContext } from './entity-types';
import { iqTrapSeer, iqTrapBuster, TRAP_BUSTER_CHANCE } from './iq-skills';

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
    type: 'stairs' | 'hidden-stairs' | 'item' | 'trap' | 'full-bag' | 'none';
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

        // Monster House ambush (doc 02): entering the marked room springs
        // it once. Independent of the tile result below — house rooms also
        // hold items/stairs. The scene listens and (host/solo) pours the
        // wave in; in MP puppets get the spawns via enemyReinforced events.
        if (
            this.dungeonState.monsterHouseArmed() &&
            this.dungeonState.isMonsterHouseAt(pos.x, pos.y)
        ) {
            this.dungeonState.springMonsterHouse();
            context.addMessage('It’s a monster house!');
            EventBus.emit(AppEvents.MONSTER_HOUSE_TRIGGERED, { x: pos.x, y: pos.y });
        }

        // Mission clients trigger from ADJACENCY (their own tile is solid),
        // so this runs even when the player's tile carries no state at all
        this.checkAdjacentMissionClients(pos, context);

        const tileState = this.dungeonState.getTileStateAt(pos.x, pos.y);
        if (!tileState) return { type: 'none' };

        // Priority 1: Stairs
        if (tileState.hasStairs) {
            // The hidden staircase (doc 30 §1.3) is an OFFER, not an exit:
            // the engine prompts and only leaves if the player says yes, so
            // this must not halt the loop or emit FLOOR_ADVANCED itself.
            // Stepping on it also always reveals it — declining leaves a
            // visible staircase you can come back to.
            if (tileState.hasStairs.hidden) {
                this.dungeonState.revealHiddenStairs(pos.x, pos.y);
                return { type: 'hidden-stairs' };
            }
            const floor = this.store.floorNumber() + 1;
            context.addMessage('You found stairs! Moving to the next floor...');
            EventBus.emit(AppEvents.FLOOR_ADVANCED, { floor });
            return { type: 'stairs', haltTurnLoop: true };
        }

        // Priority 2: Item pickup
        if (tileState.hasItem && !tileState.hasItem.pickedUp) {
            const itemKey = tileState.hasItem.itemKey;
            const count = tileState.hasItem.count ?? 1;
            // Poké piles bypass the bag entirely: the whole pile lands in
            // run-locked money (banked on a successful exit, doc 03)
            if (itemKey === POKE_MONEY_ITEM_ID) {
                this.dungeonState.pickUpItem(pos.x, pos.y);
                this.store.earnRunMoney(count);
                context.addMessage(`Picked up ${count} Poké!`);
                EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey, count });
                return { type: 'item', itemKey };
            }
            const itemName = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
            if (!this.store.addToInventory(itemKey, count)) {
                // Full bag → swap/leave prompt handled by the turn engine (doc 06 §3.1)
                return { type: 'full-bag', itemKey };
            }
            this.dungeonState.pickUpItem(pos.x, pos.y);
            context.addMessage(`You picked up a ${itemName}!`);
            EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey, count });
            return { type: 'item', itemKey };
        }


        // Priority 3: Trap
        if (tileState.hasTrap && !tileState.hasTrap.revealed) {
            // Trap Seer IQ: sense the hidden trap and step over it — reveal it
            // (so it stays visible) without setting it off.
            if (iqTrapSeer(entity)) {
                this.dungeonState.revealTrap(pos.x, pos.y);
                context.addMessage(`${entity.speciesName} sensed a hidden trap and avoided it!`);
                return { type: 'none' };
            }
            const trapType = this.dungeonState.revealTrap(pos.x, pos.y);
            if (trapType) {
                // Trap Buster IQ: a chance to smash the trap before it fires. The
                // roll is gated behind the skill so non-holders draw no RNG.
                if (iqTrapBuster(entity) && chance(TRAP_BUSTER_CHANCE)) {
                    context.addMessage(`${entity.speciesName} smashed the ${trapType} Trap!`);
                    return { type: 'none' };
                }
                context.addMessage(`Oh no! It's a ${trapType} Trap!`);
                EventBus.emit(AppEvents.TRAP_TRIGGERED, { x: pos.x, y: pos.y, trapType });
                return { type: 'trap', trapType };
            }
        }

        return { type: 'none' };
    }

    /** Deliver clients already prompted while the player stands next to them. */
    private readonly promptedClients = new Set<string>();

    /**
     * Mission clients (doc 05, reworked 2026-07-15): the client's tile is
     * solid, so reaching any of the 8 surrounding tiles counts as reaching
     * THEM. Rescues thank you and warp away; deliver clients take their
     * item, or ask for it once per approach (edge-triggered via
     * promptedClients so idling next to them doesn't spam the log).
     */
    private checkAdjacentMissionClients(pos: GridPosition, context: TurnEngineContext): void {
        const adjacentNow = new Set<string>();
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const cx = pos.x + dx;
                const cy = pos.y + dy;
                const client = this.dungeonState.getTileStateAt(cx, cy)?.hasMissionClient;
                if (!client) continue;
                adjacentNow.add(client.missionId);

                if (client.kind === 'rescue') {
                    context.addMessage(`${client.species}: "Thanks, homie!"`);
                    context.addMessage(`${client.species} was whisked to safety!`);
                    this.dungeonState.clearMissionClient(cx, cy);
                    EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                        missionId: client.missionId,
                        kind: 'rescue',
                        satisfied: true,
                    });
                    continue;
                }

                const wanted = client.wants ?? '';
                const hasItem = this.store
                    .inventory()
                    .some(i => i.itemKey === wanted && i.count > 0);
                if (hasItem) {
                    this.store.removeFromInventory(wanted, 1);
                    context.addMessage(`${client.species}: "Thanks, homie! Just what I needed!"`);
                    this.dungeonState.clearMissionClient(cx, cy);
                    EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                        missionId: client.missionId,
                        kind: 'deliver',
                        satisfied: true,
                    });
                } else if (!this.promptedClients.has(client.missionId)) {
                    this.promptedClients.add(client.missionId);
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
        // Walking away re-arms the ask-again prompt for the next approach
        for (const id of this.promptedClients) {
            if (!adjacentNow.has(id)) this.promptedClients.delete(id);
        }
    }
}
