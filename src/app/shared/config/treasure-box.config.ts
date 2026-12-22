/**
 * The Treasure Box (doc 88 §5, EX-4a): the box a defeated foe leaves, which
 * Xatu opens into a 1★ species exclusive item.
 *
 * It is not one of `DEPOSIT_BOXES` (`deposit-box.config.ts`). That list is
 * what a sealed chamber draws from, what Collector drops, what
 * `TREASURE_RATES` counts and what the wiki's tier tables show, and a
 * Treasure Box is in none of them. It has an id of its own because a bag
 * row cannot remember where a box came from.
 *
 * DATA ONLY, and import-free for the deposit boxes' reason:
 * `item-registry.ts` builds its `ItemDef` from this, so anything here that
 * reached back into the registry would be a cycle. What is inside, and the
 * draw, are `shared/lib/items/treasure-box.ts`.
 */
export const TREASURE_BOX = {
    /** Item id: `ITEM_REGISTRY` row, bag row, save key. */
    id: 'treasure_box',
    name: 'Treasure Box',
    /**
     * CDN `item/<texture>.png`. The CDN has eight `Box_*` sprites and the
     * deposit boxes use them all, so this one is shared with the Shiny Box,
     * which never lies on a floor: a yellow box on a floor is always this.
     */
    texture: 'Box_Yellow.None',
} as const;

export function isTreasureBox(itemId: string): boolean {
    return itemId === TREASURE_BOX.id;
}
