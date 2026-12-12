import { ITEM_REGISTRY } from '../item-registry';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-item-additions';
import { EXCLUSIVE_EFFECT_KINDS_WIRED, EXCLUSIVE_ITEMS_VERIFIED } from './exclusive-items.tracking';

export type ExclusiveItemStatus = 'not-started' | 'built' | 'verified';

export interface ExclusiveItemStatusEntry {
    /** The source item's name (`EXCLUSIVE_ITEMS_TABLE`: EoS's, then this game's additions). */
    name: string;
    status: ExclusiveItemStatus;
    /** The registry row implementing it, when there is one. */
    itemId?: string;
}

/**
 * Every source item's status (`exclusive-items.tracking.ts` says what each
 * one means). A registry row that names the item but differs from the
 * source does NOT make it built: the fidelity spec reports the difference,
 * and the item stays counted as not started until the row matches.
 */
export function exclusiveItemStatuses(): ExclusiveItemStatusEntry[] {
    const rows = new Map(
        Object.values(ITEM_REGISTRY).filter(def => def.exclusive).map(def => [def.exclusive!.eosName, def] as const),
    );
    return EXCLUSIVE_ITEMS_TABLE.map(source => {
        const def = rows.get(source.name);
        if (!def) return { name: source.name, status: 'not-started' };
        const facts = def.exclusive!;
        const same =
            JSON.stringify({ stars: facts.stars, appliesTo: facts.appliesTo, effect: facts.effect }) ===
            JSON.stringify({ stars: source.stars, appliesTo: source.appliesTo, effect: source.effect });
        if (!same || !EXCLUSIVE_EFFECT_KINDS_WIRED.has(source.effect.kind)) {
            return { name: source.name, status: 'not-started', itemId: def.id };
        }
        return {
            name: source.name,
            status: source.name in EXCLUSIVE_ITEMS_VERIFIED ? 'verified' : 'built',
            itemId: def.id,
        };
    });
}
