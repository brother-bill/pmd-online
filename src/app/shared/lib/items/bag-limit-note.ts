import { activeBagLimit } from './item-stacking';

/** What a bag tile and an item's details say about its limit, before translation. */
export interface BagLimitNote {
    readonly key: string;
    readonly params: { readonly max: number };
    /** The pile is past its limit. The words say so too: the color is only the second cue. */
    readonly over: boolean;
}

/**
 * "10 at most", or "Over the limit of 10" for a bag that `held`s more (doc 104
 * §8). `held` counts every copy in the bag, loose and stuck, and none that a
 * Pokémon holds. Null for an item with no limit, and while limits are off. A
 * lookalike reads its original's number (`bagLimitFor`).
 */
export function bagLimitNote(itemId: string, held: number): BagLimitNote | null {
    const max = activeBagLimit(itemId);
    if (max === undefined) return null;
    const over = held > max;
    return { key: over ? 'story.bag.limit.over' : 'story.bag.limit.max', params: { max }, over };
}
