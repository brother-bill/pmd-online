import { activeBagLimit } from './item-stacking';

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
