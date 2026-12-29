/**
 * The bag hook (doc 88 §3 "One hook", EX-1b): what the bag's exclusive items
 * give each member of the team, worked out by ONE pure function. The turn
 * engine runs it whenever the bag or the team may have changed and applies
 * the answer to each body with a sign (`applyExclusiveGrant`), the way a held
 * item's bonus goes on and comes off. Nothing reads the bag at a damage site.
 *
 * The rules:
 *   - an item counts only when its registry row carries `exclusive` and its
 *     effect kind is wired (`EXCLUSIVE_EFFECT_KINDS_WIRED`): a row that is not
 *     built simply helps nobody;
 *   - different items add up, and a second copy of one item adds nothing
 *     (doc 88 §3, rule 2): the set names each item once, and an item is
 *     counted once per member however many entries name it;
 *   - who an item helps is `exclusiveItemHelpsMember`: `exclusiveItemHelps`,
 *     and for an egg item (group `egg`) `eggItemHelps` with the owner's set
 *     (doc 91 §6). The bag's "Helps:" line (EX-1f) asks the same function.
 *
 * The input is a set of `ExclusiveBagEntry`, the shape the party channel
 * carries. Solo it is the player's own set (`exclusiveBagEntries`); in a
 * party (EX-1e) it is that set with every other player's non-egg items
 * added (`exclusiveSetFor`), so an egg item is still read only from its
 * owner's set.
 *
 * Pure and deterministic: no RNG draw, no Angular, no save. Gastro Acid,
 * Mold Breaker and Klutz do not touch it (decided, doc 88 §8 EX-1b).
 */
import type { ExclusiveEffect } from '../../../../shared/config/exclusive-items/exclusive-effects';
import { EXCLUSIVE_ITEMS_BY_ID } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { EXCLUSIVE_EFFECT_KINDS_WIRED } from '../../../../shared/config/exclusive-items/exclusive-items.tracking';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { ExclusiveBagEntry } from '../../../../shared/lib/items/exclusive-bag-set';
import { exclusiveItemHelpsMember } from '../../../../shared/lib/items/exclusive-team-helps';
import { EXCLUSIVE_MECHANIC_KINDS } from './exclusive-mechanics';

/** A stat the bag can raise: the four combat stats (`statBoost`) and max HP (`maxHpBoost`). */
export type ExclusiveGrantStat = 'atk' | 'spAtk' | 'def' | 'spDef' | 'maxHp';

/** The grant order, so every caller walks the stats alike. */
export const EXCLUSIVE_GRANT_STATS: readonly ExclusiveGrantStat[] = ['atk', 'spAtk', 'def', 'spDef', 'maxHp'];

/**
 * What the bag gives one member: a flat amount per stat, absent where it
 * gives nothing, and the items whose effect the engine reads off the record
 * (`EXCLUSIVE_MECHANIC_KINDS`: EX-6b's status for an attacker, an ability mechanic, EX-1c, EX-1d, EX-6a and
 * EX-3a, PP Saver, EX-1d, one of EX-6a's readers, or a weather's speed,
 * EX-3a), by registry id in id order, absent when none.
 */
export type ExclusiveGrant = Readonly<Partial<Record<ExclusiveGrantStat, number>>> & {
    readonly mechanics?: readonly string[];
};

/** A team member as the hook sees it. */
export interface ExclusiveTeamMember {
    /** The body's id: the key of the answer. */
    readonly id: string;
    /** This game's species name (the body's `speciesName`, its identity: a Mega or a forme is its base). */
    readonly species: string;
    /** Its roster entry's id, or null for a body that is nobody's (an escort client, a story guest). */
    readonly rosterId: string | null;
}

/** What one effect gives a member it helps, or null for a kind this hook does not grant as a stat. */
function statsOf(effect: ExclusiveEffect): Partial<Record<ExclusiveGrantStat, number>> | null {
    switch (effect.kind) {
        case 'statBoost':
            return { atk: effect.atk, spAtk: effect.spAtk, def: effect.def, spDef: effect.spDef };
        case 'maxHpBoost':
            return { maxHp: effect.amount };
        default:
            return null;
    }
}

/** The items of a set that do something, each once and in a fixed order: the same bag gives the same sums. */
function workingItems(set: readonly ExclusiveBagEntry[]): { item: string; effect: ExclusiveEffect }[] {
    return [...new Set(set.map(entry => entry.item))].sort().flatMap(item => {
        const effect = ITEM_REGISTRY[item]?.exclusive?.effect;
        return effect && EXCLUSIVE_ITEMS_BY_ID.has(item) && EXCLUSIVE_EFFECT_KINDS_WIRED.has(effect.kind)
            ? [{ item, effect }]
            : [];
    });
}

/**
 * The items of `set` that help `member`, by registry id in id order: what
 * the Status panel lists. The same items `exclusiveGrants` gives it
 * something from, and the ones that change the floor (`hiddenStairsUp`,
 * `kecleonShopUp`), which are on no grant.
 */
export function exclusiveItemsHelping(
    set: readonly ExclusiveBagEntry[],
    member: Pick<ExclusiveTeamMember, 'species' | 'rosterId'>,
): string[] {
    return workingItems(set)
        .map(({ item }) => item)
        .filter(item => exclusiveItemHelpsMember(item, member, set));
}

/**
 * Each member's grant from the exclusive set `set` (one entry per item, or
 * per binding of an egg item), keyed by body id. Every member of `team` has
 * an entry; one the bag does not help has an empty grant, which is how a
 * removed item comes off.
 */
export function exclusiveGrants(
    set: readonly ExclusiveBagEntry[],
    team: readonly ExclusiveTeamMember[],
): Map<string, ExclusiveGrant> {
    const totals = new Map<string, Partial<Record<ExclusiveGrantStat, number>> & { mechanics?: string[] }>(
        team.map(member => [member.id, {}]),
    );
    for (const { item, effect } of workingItems(set)) {
        const grant = statsOf(effect);
        const mechanic = EXCLUSIVE_MECHANIC_KINDS.has(effect.kind);
        if (!grant && !mechanic) continue;
        for (const member of team) {
            if (!exclusiveItemHelpsMember(item, member, set)) continue;
            const total = totals.get(member.id)!;
            // The ability engine names the item and reads its mechanic
            // (`exclusiveMechanicsOf`); the hook only says which items.
            if (mechanic) (total.mechanics ??= []).push(item);
            if (!grant) continue;
            for (const stat of EXCLUSIVE_GRANT_STATS) {
                const amount = grant[stat];
                if (amount) total[stat] = (total[stat] ?? 0) + amount;
            }
        }
    }
    return totals;
}
