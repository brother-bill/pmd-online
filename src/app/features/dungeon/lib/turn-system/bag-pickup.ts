import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * What the bag's limit for an item (doc 104 §3) makes of a pile on a dungeon
 * floor: how much of it the player takes and how much stays where it lies.
 * One answer for every way an item leaves a floor (a step, a wall, Trawl, a
 * caught throw, Pickup), so none of them can take a copy the others refuse.
 *
 * Only the limit is asked here. Whether the bag has a slot for what it admits
 * is still `addToInventory`'s to say, and a bag with no slot is still the
 * "bag is full" question: swapping something out helps there, and does not
 * help at a limit. With limits off everything is taken, as it always was.
 */
export interface BagPickup {
    /** Copies that go into the bag. 0: the item is at its limit and stays. */
    take: number;
    /** Copies that stay where the pile lies. */
    left: number;
    /** `take` is more than the limit admits, for a job's item. */
    quest: boolean;
}

/** The run's bag, as far as a pickup needs it (`DungeonTurnStore`). */
interface PickupBag {
    /** Optional: spec harnesses hand the turn system partial store stubs. */
    limitRoom?(itemKey: string): number;
    addToInventory(itemKey: string, count?: number, opts?: { quest?: boolean }): boolean;
}

export function bagPickup(
    store: PickupBag,
    itemKey: string,
    count: number,
    /** The pile is a job's own item, or a job still wants one like it. */
    job: { missionId?: string; wanted?: boolean } = {},
): BagPickup {
    const room = store.limitRoom?.(itemKey) ?? Infinity;
    // An item found for a job is always accepted (doc 104 §3): the staged one
    // whole, and one copy of whatever an untagged job is still looking for.
    const accepted = job.missionId !== undefined ? count : job.wanted ? 1 : 0;
    const take = Math.min(count, Math.max(room, accepted));
    return { take, left: count - take, quest: take > room };
}

/** Put what `bagPickup` admits in the bag. False when no slot is free for it, and then nothing moved. */
export function bagAdd(store: PickupBag, itemKey: string, { take, quest }: Pick<BagPickup, 'take' | 'quest'>): boolean {
    return quest ? store.addToInventory(itemKey, take, { quest }) : store.addToInventory(itemKey, take);
}

const itemName = (itemKey: string): string => getItemDef(itemKey)?.name ?? itemKey;

/** What a line about a limit names: the item and how many of it the bag holds at most. */
export function limitParams(itemKey: string): { item: string; max: number } {
    return { item: itemName(itemKey), max: bagLimitFor(itemKey) ?? 0 };
}

/** The item is at its limit, so it stays where it lies. */
export function atLimitLine(itemKey: string): LogLine {
    return logLine('dungeon.log.bag.at-limit', limitParams(itemKey));
}

/** Part of a pile was taken: how many are still there, and why. */
export function leftoverLine(itemKey: string, left: number): LogLine {
    return logLine('dungeon.log.bag.left-rest', { ...limitParams(itemKey), count: left });
}
