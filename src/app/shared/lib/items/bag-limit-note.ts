import { BALANCE } from '../../config/balance.config';
import { activeBagLimit, isStackable } from './item-stacking';
import { stacksOnlyInStorage } from './storage-pools';

/** What a bag tile and an item's details say about its stacks, before translation. */
export interface BagLimitNote {
    readonly key: string;
    readonly params: { readonly max: number };
}

/**
 * "10 a stack": how many copies one bag slot holds (doc 104 §8). Null for an
 * item that does not stack, and while limits are off. A lookalike says its
 * original's number (`bagLimitFor`).
 */
export function bagLimitNote(itemId: string): BagLimitNote | null {
    const max = activeBagLimit(itemId);
    return max === undefined ? null : { key: 'story.bag.limit.stack', params: { max } };
}

/**
 * Whether an item stacks at all, for a screen that shows storage: "Stacks up
 * to 99", "Stacks only in storage, up to 99" for the vitamins, "Does not
 * stack". The same words on the bag's side and on storage's, so a pile of 20
 * Irons in one space says why taking it out needs 20 slots.
 */
export function stackNote(itemId: string): BagLimitNote {
    const params = { max: BALANCE.itemStackCap };
    if (stacksOnlyInStorage(itemId)) return { key: 'story.storage.stacks-in-storage', params };
    return { key: isStackable(itemId) ? 'story.storage.stacks' : 'story.storage.no-stack', params };
}
