/**
 * Deposit boxes (design doc 30 §1.3.4) — the treasure chests the audit listed
 * as "missing — chest is home furniture only".
 *
 * A box is an ITEM you carry out of a dungeon and cannot open yourself. Xatu
 * at the hub opens it (EoS: his appraisal counter), and what is inside is one
 * item from the box's tier. That split is the whole feature: the find is in
 * the dungeon, the payoff is a walk home, and a run that ends in a faint
 * loses the box along with everything else.
 *
 * ## What "a random exclusive item" is here
 *
 * EoS boxes hold *exclusive items* — species-locked held items, a category
 * this game does not have. Rather than invent one, the prize pools are the
 * three sets of things you otherwise cannot find on a floor at all:
 *
 *  - **tier 1** the curated earn-don't-buy list (`VAULT_KEY_ITEM_IDS`) —
 *    Reviver Seeds, the vitamins, the ribbons, the wonder orbs;
 *  - **tier 2** evolution items, one rarity band per box (owner,
 *    2026-12-04, #5498): a Pretty Box holds a common one, a Shiny Box a
 *    special one and a Deluxe Box a special or treasure one
 *    (`BALANCE.evolutionItems.tier2BoxBands`). A sealed chamber's tier-2
 *    box is chosen by depth (`tier2BoxByDepth`): mostly Pretty Boxes on a
 *    shallow floor, more Shiny and Deluxe ones deep down, every box
 *    possible at every depth;
 *  - **tier 3** mega stones.
 *
 * Derived from the registry's own flags rather than hand-listed, so a new
 * mega stone or evolution item joins the top pools by existing. The tier
 * lists below are the only hand-written part, and they are box ART.
 *
 * DATA ONLY, and deliberately import-free: `item-registry.ts` builds an
 * `ItemDef` per row below, so anything here that reached back into the
 * registry would be a cycle. The prize pools and the draw live in
 * `shared/lib/items/deposit-box.ts`, which may import both — the same
 * config/runtime split `kecleon-shop.config.ts` and `lib/dungeon/
 * kecleon-shop.ts` already use.
 */

export type DepositBoxTier = 1 | 2 | 3;

export interface DepositBoxDef {
    /** Item id — `ITEM_REGISTRY` row, bag stack, save key. */
    id: string;
    name: string;
    /** CDN `item/<texture>.png`. Every one of these is a real Box_* sprite. */
    texture: string;
    tier: DepositBoxTier;
    /**
     * Weight inside `FLOOR_LOOT_POOL`, for the tier-1 boxes that are in it
     * at all. 1 each: the pool is a flat bag of ~230 entries, so one weight
     * is the rarest a floor drop can be.
     *
     * Tiers 2 and 3 are NOT floor loot (`item-registry.ts` gates that on the
     * tier) — the eight together would put a box on 3.4% of item tiles, and
     * a Gorgeous Box found lying in a corridor is a Key with nothing to buy.
     * They come out of sealed chambers instead.
     */
    lootWeight: 1;
}

/**
 * The eight, by tier. Names are EoS's own box names; the textures are the
 * eight `item/Box_*.None.png` sprites the CDN actually carries (checked
 * before they were written down — a guessed texture is a red asset audit).
 */
export const DEPOSIT_BOXES: readonly DepositBoxDef[] = [
    { id: 'box_nifty', name: 'Nifty Box', texture: 'Box_Blue.None', tier: 1, lootWeight: 1 },
    { id: 'box_heavy', name: 'Heavy Box', texture: 'Box_Brown.None', tier: 1, lootWeight: 1 },
    { id: 'box_dainty', name: 'Dainty Box', texture: 'Box_White.None', tier: 1, lootWeight: 1 },
    { id: 'box_pretty', name: 'Pretty Box', texture: 'Box_Pink.None', tier: 2, lootWeight: 1 },
    { id: 'box_shiny', name: 'Shiny Box', texture: 'Box_Yellow.None', tier: 2, lootWeight: 1 },
    { id: 'box_deluxe', name: 'Deluxe Box', texture: 'Box_Green.None', tier: 2, lootWeight: 1 },
    { id: 'box_glittery', name: 'Glittery Box', texture: 'Box_Red.None', tier: 3, lootWeight: 1 },
    { id: 'box_gorgeous', name: 'Gorgeous Box', texture: 'Box_Purple.None', tier: 3, lootWeight: 1 },
];

export const DEPOSIT_BOX_IDS: readonly string[] = DEPOSIT_BOXES.map(box => box.id);

export function depositBox(itemId: string): DepositBoxDef | undefined {
    return DEPOSIT_BOXES.find(box => box.id === itemId);
}

export function isDepositBox(itemId: string): boolean {
    return DEPOSIT_BOX_IDS.includes(itemId);
}
