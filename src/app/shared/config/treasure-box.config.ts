/**
 * The Treasure Box (doc 88 §5, EX-4a): the box a defeated foe leaves, which
 * Xatu opens into a 1★ species exclusive item, or now and then an ordinary
 * one.
 *
 * It is not one of `DEPOSIT_BOXES` (`deposit-box.config.ts`). That list is
 * what a sealed chamber draws from, what Collector drops, what
 * `TREASURE_RATES` counts and what the wiki's tier tables show, and a
 * Treasure Box is in none of them. It has an id of its own because a bag
 * row cannot remember where a box came from, beyond what its id says.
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

/**
 * A box that remembers the foe that left it (doc 88 §8 EX-4d) has the foe in
 * its own id: `treasure_box_<species>`, the species' dex id (`mrmime`). A
 * bag row, a storage row, a run's bag and a floor tile each hold an item id
 * and little else, so the id is the one place the foe survives all of them
 * with no save schema change.
 *
 * Only this device and its save ever see such an id. A party message carries
 * the plain `treasure_box` with the species beside it (`boxFoe`,
 * `floor-item-wire.ts`), because an older build refuses an item id it does
 * not know, and one refused item loses it the whole floor snapshot.
 *
 * It is the same item everywhere else: `getItemDef` gives it the Treasure
 * Box's row. The plain id is a box from before the foe was kept.
 */
const FOE_BOX_ID = /^treasure_box_([a-z0-9]{1,32})$/;

/** The dex id of the species that left this box, or null for a plain box and for anything else. */
export function treasureBoxFoe(itemId: string): string | null {
    return FOE_BOX_ID.exec(itemId)?.[1] ?? null;
}

/** The id of a box left by this species (its dex id), or the plain box's for something that is not one. */
export function treasureBoxIdFrom(foe: string): string {
    const id = `${TREASURE_BOX.id}_${foe}`;
    return FOE_BOX_ID.test(id) ? id : TREASURE_BOX.id;
}

/**
 * The id a table keyed by item id has a row for: the plain Treasure Box for
 * a box that remembers its foe, and every other id as it is.
 */
export function registryItemId(itemId: string): string {
    return treasureBoxFoe(itemId) === null ? itemId : TREASURE_BOX.id;
}

export function isTreasureBox(itemId: string): boolean {
    return registryItemId(itemId) === TREASURE_BOX.id;
}
