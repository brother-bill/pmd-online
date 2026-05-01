import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { EventBus, AppEvents } from '../../../events';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, GridPosition, TurnEngineContext } from './entity-types';
import type { PPTracker } from './pp-tracker';

const DIRECTION_OFFSETS: Record<Direction8, GridPosition> = {
    up: { x: 0, y: -1 },
    'up-right': { x: 1, y: -1 },
    right: { x: 1, y: 0 },
    'down-right': { x: 1, y: 1 },
    down: { x: 0, y: 1 },
    'down-left': { x: -1, y: 1 },
    left: { x: -1, y: 0 },
    'up-left': { x: -1, y: -1 },
};

/**
 * Handles using items from inventory. Pure logic, no Phaser.
 */
export class ItemUseHandler {
    constructor(private readonly store: DungeonTurnStore, private ppTracker?: PPTracker) {}

    setPPTracker(tracker: PPTracker): void {
        this.ppTracker = tracker;
    }

    useItem(itemKey: string, entity: DungeonEntity, context: TurnEngineContext): boolean {
        const inv = this.store.inventory();
        const has = inv.some(i => i.itemKey === itemKey && i.count > 0);
        if (!has) {
            context.addMessage("You don't have that item!");
            return false;
        }

        const itemName = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
        let used = false;

        switch (itemKey) {
            case 'oran_berry': {
                const healed = Math.min(100, entity.stats.maxHp - entity.stats.hp);
                entity.stats.hp = Math.min(entity.stats.maxHp, entity.stats.hp + 100);
                context.addMessage(
                    `${entity.speciesName} ate the ${itemName}! Restored ${healed} HP.`,
                );
                used = true;
                break;
            }

            case 'sitrus_berry': {
                const healed = Math.min(200, entity.stats.maxHp - entity.stats.hp);
                entity.stats.hp = Math.min(entity.stats.maxHp, entity.stats.hp + 200);
                context.addMessage(
                    `${entity.speciesName} ate the ${itemName}! Restored ${healed} HP.`,
                );
                used = true;
                break;
            }

            case 'apple_red':
                this.store.restoreBelly(50);
                context.addMessage(
                    `${entity.speciesName} ate the ${itemName}! Belly restored by 50.`,
                );
                used = true;
                break;

            case 'elixir': {
                // Restore 10 PP to the first move that needs it
                if (this.ppTracker) {
                    const slots = this.ppTracker.getMoveSlotsForEntity(entity.id);
                    const slot = slots?.find(s => s.currentPp < s.maxPp);
                    if (slot) {
                        this.ppTracker.restorePP(entity.id, slot.name, 10);
                        context.addMessage(
                            `${entity.speciesName} used the ${itemName}! ${slot.name}'s PP was restored.`,
                        );
                        used = true;
                    } else {
                        context.addMessage('All moves have full PP!');
                        return false;
                    }
                }
                break;
            }

            case 'max_elixir': {
                // Restore all PP for all moves
                if (this.ppTracker) {
                    this.ppTracker.restoreAllPP(entity.id);
                    context.addMessage(
                        `${entity.speciesName} used the ${itemName}! All PP was restored!`,
                    );
                    used = true;
                }
                break;
            }

            case 'blast_seed': {
                // 40 fixed damage to the entity in front
                const offset = DIRECTION_OFFSETS[entity.direction];
                if (offset) {
                    const targetPos = {
                        x: entity.position.x + offset.x,
                        y: entity.position.y + offset.y,
                    };
                    const target = context.getEntityAt(targetPos);
                    if (target && target.id !== entity.id) {
                        const damage = 40;
                        target.stats.hp -= damage;
                        context.addMessage(
                            `${entity.speciesName} used the ${itemName}! ${target.speciesName} took ${damage} damage!`,
                        );
                        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                            entityId: target.id,
                            damage,
                            remainingHp: Math.max(0, target.stats.hp),
                        });
                        if (target.stats.hp <= 0) {
                            target.stats.hp = 0;
                            context.addMessage(`${target.speciesName} fainted!`);
                            EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                                entityId: target.id,
                                defeatedBy: entity.id,
                            });
                        }
                        used = true;
                    } else {
                        context.addMessage(
                            `${entity.speciesName} used the ${itemName}! But nothing happened.`,
                        );
                        used = true;
                    }
                }
                break;
            }

            case 'sleep_seed': {
                // Apply sleep to entity in front (simplified: skip turns)
                const offset = DIRECTION_OFFSETS[entity.direction];
                if (offset) {
                    const targetPos = {
                        x: entity.position.x + offset.x,
                        y: entity.position.y + offset.y,
                    };
                    const target = context.getEntityAt(targetPos);
                    if (target && target.id !== entity.id) {
                        context.addMessage(
                            `${entity.speciesName} used the ${itemName}! ${target.speciesName} fell asleep!`,
                        );
                        used = true;
                    } else {
                        context.addMessage(
                            `${entity.speciesName} used the ${itemName}! But nothing happened.`,
                        );
                        used = true;
                    }
                }
                break;
            }

            case 'reviver_seed':
                // Passive item — auto-revive is handled in KO resolution
                context.addMessage(
                    `Can't use ${itemName} directly. It activates automatically when you faint.`,
                );
                return false;

            case 'petrify_orb':
                // Paralyze all visible enemies (simplified: just a message)
                context.addMessage(
                    `${entity.speciesName} used the ${itemName}! All enemies were petrified!`,
                );
                used = true;
                break;

            case 'escape_orb':
                context.addMessage(
                    `${entity.speciesName} used the ${itemName}! Escaping the dungeon...`,
                );
                this.store.setEndReason('escape');
                used = true;
                break;

            default:
                context.addMessage(`Can't use ${itemName} right now.`);
                return false;
        }

        if (used) {
            this.store.removeFromInventory(itemKey);
        }

        return used;
    }

    /**
     * Throw an item in the facing direction. Hits the first entity within 10 tiles.
     */
    throwItem(itemKey: string, entity: DungeonEntity, context: TurnEngineContext): boolean {
        const inv = this.store.inventory();
        const has = inv.some(i => i.itemKey === itemKey && i.count > 0);
        if (!has) {
            context.addMessage("You don't have that item!");
            return false;
        }

        const itemName = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
        const offset = DIRECTION_OFFSETS[entity.direction];
        if (!offset) return false;

        // Find first entity in facing direction within 10 tiles
        for (let i = 1; i <= 10; i++) {
            const pos = {
                x: entity.position.x + offset.x * i,
                y: entity.position.y + offset.y * i,
            };
            if (!context.isWalkable(pos)) break;
            const target = context.getEntityAt(pos);
            if (target && target.id !== entity.id) {
                context.addMessage(
                    `${entity.speciesName} threw the ${itemName} at ${target.speciesName}!`,
                );
                // Apply a base 10 damage for thrown items
                const damage = 10;
                target.stats.hp -= damage;
                context.addMessage(`${target.speciesName} took ${damage} damage!`);
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: target.id,
                    damage,
                    remainingHp: Math.max(0, target.stats.hp),
                });
                if (target.stats.hp <= 0) {
                    target.stats.hp = 0;
                    context.addMessage(`${target.speciesName} fainted!`);
                    EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                        entityId: target.id,
                        defeatedBy: entity.id,
                    });
                }
                this.store.removeFromInventory(itemKey);
                return true;
            }
        }

        context.addMessage(
            `${entity.speciesName} threw the ${itemName}! But it didn't hit anything.`,
        );
        this.store.removeFromInventory(itemKey);
        return true;
    }
}
