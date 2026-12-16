/**
 * The egg items' one rule (doc 91 §6, doc 88 §2.4): an egg item helps only
 * the Pokémon that hatched with it, never its species. A Pichu recruited in
 * a dungeon is not helped by a hatched Pichu's Thundershard.
 *
 * The binding is the hatched Egg's record (`{ rosterId, itemId }`,
 * `eggBindings`), which only its owner's save holds. So the owner says it:
 * the player's exclusive set, the names doc 88 §3 sends to the party, carries
 * an egg item WITH the roster id it is bound to (`{ item, rosterId }`), and
 * the bag hook (EX-1) asks `eggItemHelps` for a member of group `egg`.
 *
 * Pure over the bag, the bindings and the team: no Angular, no save.
 */
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem } from '../../config/exclusive-items/exclusive-item-source';
import type { ExclusiveBagEntry } from './exclusive-bag-set';

/** A hatched Egg's binding of its item to its Pokémon (doc 91 §8). */
export interface EggItemBinding {
    readonly itemId: string;
    readonly rosterId: string;
}

/**
 * A player's exclusive set, built from their own bag and bindings.
 *
 * - A non-egg exclusive item in the bag is one `{ item }`, however many
 *   copies (doc 88 §3: a second copy does nothing).
 * - An egg item in the bag is one `{ item, rosterId }` per binding of that
 *   item to a Pokémon on `team` (roster ids). One copy serves every one of
 *   the player's Pokémon bound to it, as a copy of any exclusive item serves
 *   every compatible member.
 * - An egg item with no binding to a team member is left out: it helps
 *   nobody, so the party need not hear of it.
 * - Anything that is not a source item (an ordinary item, an `egg`) is left
 *   out.
 *
 * Sorted, so the same bag sends the same set.
 */
export function exclusiveBagEntries(
    bagItemIds: Iterable<string>,
    bindings: readonly EggItemBinding[],
    team: Iterable<string>,
): ExclusiveBagEntry[] {
    const onTeam = new Set(team);
    const seen = new Set<string>();
    const entries: ExclusiveBagEntry[] = [];
    for (const item of new Set(bagItemIds)) {
        const row = EXCLUSIVE_ITEMS_BY_ID.get(item);
        if (!row) continue;
        if (row.group !== 'egg') {
            entries.push({ item });
            continue;
        }
        for (const binding of bindings) {
            if (binding.itemId !== item || !onTeam.has(binding.rosterId)) continue;
            const key = `${item}\u0000${binding.rosterId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            entries.push({ item, rosterId: binding.rosterId });
        }
    }
    return entries.sort(
        (a, b) => compare(a.item, b.item) || compare(a.rosterId ?? '', b.rosterId ?? ''),
    );
}

/** A team member as the egg test sees it. */
export interface EggItemMember {
    readonly rosterId: string | null;
    readonly species: string;
}

/**
 * Whether the egg item `item` helps `member` (doc 91 §6): its owner's set
 * binds that item to the member's roster id, AND the member's species is
 * in the item's `appliesTo` (the baby only, so it stops helping once the
 * Pokémon evolves, as in EoS).
 *
 * `ownerSet` is the set of the player who owns `member`, never the party's
 * union: roster ids are only unique within one save (a guest's hatchling id
 * is derived from its Egg's id, and a shared notice gives two players the
 * same Egg id), so another player's binding must not reach this member.
 * A member with no roster id (an escort client, a wild ally) is never
 * helped. An item that is not an egg item answers false: its test is the
 * bag hook's own.
 */
export function eggItemHelps(
    item: string,
    member: EggItemMember,
    ownerSet: readonly ExclusiveBagEntry[],
): boolean {
    const row = EXCLUSIVE_ITEMS_BY_ID.get(item);
    if (row?.group !== 'egg' || member.rosterId === null) return false;
    if (!appliesToSpecies(row, member.species)) return false;
    return ownerSet.some(entry => entry.item === item && entry.rosterId === member.rosterId);
}

function appliesToSpecies(row: EosExclusiveItem, species: string): boolean {
    return 'species' in row.appliesTo && row.appliesTo.species.includes(species);
}

function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
