import { getItemDef } from '../../../../shared/config/item-registry';
import type { EntityAction } from './entity-types';
import { heldTakeRefusal, heldTakeRefusalLogLine } from './held-item-take';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * The buffered action (co-op ticket 2026-10-06): a menu pick made while no
 * prompt was open, held in `DungeonActionService.buffered` until the next
 * one. These are the pure halves the HUD and the engine share — what to call
 * it, and whether it can still run when its prompt opens.
 */

/** An item's display name, by registry id (names are English by design, CLAUDE.md). */
function itemName(itemKey: string | undefined): string {
    if (!itemKey) return '';
    return getItemDef(itemKey)?.name ?? itemKey;
}

/**
 * What the action is, as the player picked it: the move's name, "Use
 * Apple", "Wait". A `LogLine`, so the HUD and the combat log resolve it in
 * the active language, and a log line can nest it as a param.
 */
export function bufferedActionLabel(action: EntityAction): LogLine {
    switch (action.type) {
        case 'attack':
            return action.moveName
                ? logLine('dungeon.hud.buffer.kind.move', { move: action.moveName })
                : logLine('dungeon.hud.buffer.kind.attack');
        case 'useItem':
            return logLine('dungeon.hud.buffer.kind.use', { item: itemName(action.itemKey) });
        case 'throwItem':
            return logLine('dungeon.hud.buffer.kind.throw', { item: itemName(action.itemKey) });
        case 'giveItem':
            return logLine('dungeon.hud.buffer.kind.give', { item: itemName(action.itemKey) });
        case 'placeItem':
            return logLine('dungeon.hud.buffer.kind.place', { item: itemName(action.itemKey) });
        case 'takeItem':
            // The engine takes whatever is held when the turn runs; a menu's
            // itemKey only names it here, and without one the chip says Action.
            return action.itemKey
                ? logLine('dungeon.hud.buffer.kind.take', { item: itemName(action.itemKey) })
                : logLine('dungeon.hud.buffer.kind.other');
        case 'sellItem':
            return logLine('dungeon.hud.buffer.kind.sell', { item: itemName(action.itemKey) });
        case 'wait':
            return logLine('dungeon.hud.buffer.kind.wait');
        case 'megaEvolve':
            return logLine('dungeon.hud.buffer.kind.mega');
        case 'fish':
            return logLine('dungeon.hud.buffer.kind.fish');
        default:
            return logLine('dungeon.hud.buffer.kind.other');
    }
}

/** A short, id-free tag for the event log: `attack:Tackle`, `useItem:apple`. */
export function bufferedActionTag(action: EntityAction | null): string {
    if (!action) return '-';
    const what = action.moveName ?? action.itemKey;
    return what ? `${action.type}:${what}` : action.type;
}

/** What `bufferedActionDropLine` needs to know about the floor right now. */
export interface BufferedActionWorld {
    /** Loose (not sticky) copies of `itemKey` in the bag. */
    looseCount(itemKey: string): number;
    /** Is party member `id` ('player' or an ally id) standing? */
    memberStanding(id: string): boolean;
    /** Is the leader already in a mega forme? */
    leaderIsMega(): boolean;
    /** What party member `id` holds right now, or null when there is no such member. */
    heldBy(id: string): { heldItem: string | null; sticky: boolean; name: string } | null;
    /** `DungeonTurnStore.hasRoomFor`: would one more `itemKey` fit in the bag? */
    hasRoomFor(itemKey: string): boolean;
    /** Does the bag already hold as many `itemKey` as its limit allows? */
    atLimit(itemKey: string): boolean;
    /** Bag slots in use and the cap, for the full-bag line. */
    bagSlots(): { used: number; max: number };
}

/**
 * Can a buffered action still run when its prompt opens? Null when it can;
 * otherwise the line the combat log drops it with.
 *
 * Only what made the action IMPOSSIBLE since it was picked is caught here —
 * the item was eaten, thrown or stolen in the meantime, the partner it was
 * for went down. Those used to cost the turn for nothing (`useItem` refused
 * and the engine spent the turn anyway). An attack is never dropped for its
 * target: a move is aimed at a tile, not a Pokémon, and swinging at an empty
 * tile is a turn the player chose.
 */
export function bufferedActionDropLine(action: EntityAction, world: BufferedActionWorld): LogLine | null {
    const label = bufferedActionLabel(action);
    switch (action.type) {
        case 'useItem':
        case 'throwItem':
        case 'giveItem':
        case 'placeItem':
        case 'sellItem':
            if (!action.itemKey || world.looseCount(action.itemKey) <= 0) {
                return logLine('dungeon.log.buffer.dropped-item', {
                    action: label,
                    item: itemName(action.itemKey),
                });
            }
            if (action.targetId && !world.memberStanding(action.targetId)) {
                return logLine('dungeon.log.buffer.dropped-target', { action: label });
            }
            return null;
        case 'takeItem': {
            // Since the pick, the holder went down, the item came off (a Trip
            // Trap), got stuck, or the bag filled. The line is the one the
            // engine would refuse with, from the same rule.
            if (!action.targetId || !world.memberStanding(action.targetId)) {
                return logLine('dungeon.log.buffer.dropped-target', { action: label });
            }
            const holder = world.heldBy(action.targetId);
            if (!holder) return logLine('dungeon.log.buffer.dropped-target', { action: label });
            const refusal = heldTakeRefusal({
                heldItem: holder.heldItem,
                sticky: holder.sticky,
                bagHasRoom: !!holder.heldItem && world.hasRoomFor(holder.heldItem),
                atLimit: !!holder.heldItem && world.atLimit(holder.heldItem),
            });
            return refusal
                ? heldTakeRefusalLogLine(refusal, { name: holder.name, heldItem: holder.heldItem, ...world.bagSlots() })
                : null;
        }
        case 'megaEvolve':
            return world.leaderIsMega() ? logLine('dungeon.log.buffer.dropped-invalid', { action: label }) : null;
        default:
            return null;
    }
}
