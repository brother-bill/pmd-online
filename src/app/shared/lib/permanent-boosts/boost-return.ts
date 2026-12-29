import { ITEM_REGISTRY, type PermanentStat } from '../../config/item-registry';
import { PERMANENT_STATS, boostLimit, ownStat, type PermanentBoosts } from './boost-limits';

/**
 * Permanent boosts above the limit, given back (owner, 2026-12-29): the boost
 * comes down, and the items it came from go to storage. Pure; the writes are
 * `SaveService.returnExtraBoosts` and `applyEvolution`.
 */

/** The item that raises `stat` for good, and by how much; null for Speed. */
export function boostItemFor(stat: PermanentStat): { itemId: string; each: number } | null {
    for (const { id, effect } of Object.values(ITEM_REGISTRY)) {
        if (effect.kind === 'permanent-stat' && effect.stat === stat) return { itemId: id, each: effect.amount };
    }
    return null;
}

/** The most of each stat's boost the game can have given. */
const GIVEN_MOST: Readonly<Record<PermanentStat, number>> = {
    atk: 255,
    def: 255,
    spAtk: 255,
    spDef: 255,
    speed: 0,
    maxHp: 999,
};

/** Can the game have given this boost? `was` is the species it was given to. */
function gameCanGive(was: string, stat: PermanentStat, amount: number, each: number): boolean {
    return amount % each === 0 && amount <= Math.max(GIVEN_MOST[stat], boostLimit(was, stat));
}

/** One stat brought down. */
export interface BoostReturn {
    stat: PermanentStat;
    from: number;
    to: number;
    /** What it comes back as; null when nothing does. */
    item: { itemId: string; qty: number } | null;
}

/**
 * Every boost of a `species` that is above its limit, with what comes back.
 * Whole items only: a Life Seed part of which still counts stays eaten, so a
 * boost can stay a little above its limit, and the extra never counts
 * (`countedBoost`). Nothing for a species the dex lacks. A second call on the
 * lowered boosts answers nothing.
 *
 * `was`: the species it was until now, for one that is evolving.
 */
export function boostReturns(species: string, boosts: PermanentBoosts | undefined, was = species): BoostReturn[] {
    if (!boosts || ownStat(species, 'maxHp', 1) === null) return [];
    const returns: BoostReturn[] = [];
    for (const stat of PERMANENT_STATS) {
        const from = boosts[stat];
        const limit = boostLimit(species, stat);
        if (typeof from !== 'number' || !(from > limit)) continue;
        const item = boostItemFor(stat);
        if (!item || !gameCanGive(was, stat, from, item.each)) {
            returns.push({ stat, from, to: limit, item: null });
            continue;
        }
        const qty = Math.floor((from - limit) / item.each);
        if (qty > 0) returns.push({ stat, from, to: from - qty * item.each, item: { itemId: item.itemId, qty } });
    }
    return returns;
}

/** `boosts` with each return's stat brought down, where it still stands at what the return was worked out from. */
export function withReturnsTaken(boosts: PermanentBoosts | undefined, returns: readonly BoostReturn[]): PermanentBoosts {
    const next = { ...boosts };
    for (const { stat, from, to } of returns) {
        if (next[stat] === from) next[stat] = to;
    }
    return next;
}
