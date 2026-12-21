import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-item-additions';
import type { EosExclusiveItem } from './exclusive-item-source';

/**
 * The source items whose snake_case name is already another item's id, and
 * the id each takes instead. Chansey's Lucky Charm (EoS's) shares its name
 * with the garden's Lucky Charm (`LUCKY_CHARM_ITEM_ID`), which had the id
 * first. `item-registry.spec.ts` fails on a new collision, since two rows
 * under one id would leave one of them out of `ITEM_REGISTRY` in silence.
 */
const ID_TAKEN: Readonly<Record<string, string>> = {
    'Lucky Charm': 'chansey_lucky_charm',
};

/**
 * The item id an exclusive item has in the bag: its name in the registry's
 * snake_case (`Thundershard` → `thundershard`, `Fallen Star` →
 * `fallen_star`), or its `ID_TAKEN` id. Each row's registry entry lands
 * under this id.
 */
export function exclusiveItemId(name: string): string {
    return (
        ID_TAKEN[name] ??
        name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
    );
}

/**
 * Every source item (doc 88 §2, the Fairy family included) by its bag id.
 * What a peer may name in the party's exclusive set (doc 88 §3, doc 91 §6),
 * whether or not this build has the item's registry row yet: the set is
 * about what a bag holds, and a row that is not built simply helps nobody.
 */
export const EXCLUSIVE_ITEMS_BY_ID: ReadonlyMap<string, EosExclusiveItem> = new Map(
    EXCLUSIVE_ITEMS_TABLE.map(row => [exclusiveItemId(row.name), row]),
);

/** The source row of an egg item (doc 91 §6, group `egg`) by its bag id, or null. */
export function eggItemSourceRow(itemId: string): EosExclusiveItem | null {
    const row = EXCLUSIVE_ITEMS_BY_ID.get(itemId);
    return row?.group === 'egg' ? row : null;
}
