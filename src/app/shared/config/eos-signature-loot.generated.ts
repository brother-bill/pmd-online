// EoS signature floor items (docs/audit/loot-pool-sources.md §8, "Signature items").
// Source: ticket #6021, the operator's summary of Explorers of Sky's floor item lists,
// extracted from the owner's own ROM on the operator's machine. Facts only (dungeon ids,
// item ids, floor ranges, ratios); no EoS list is copied whole, and there is no ROM in this
// repository, so there is NO generator: this table is filled in BY HAND from that summary
// (step 2 of the §8 plan), and refilled by hand from a newer one.
//
// The rule for a row (§8): per namesake and EoS floor range, an item's share of that range's
// floor-item weight over its mean share across all 1,696 EoS floors (`ratio`); the top five
// with a ratio of at least 2; only non-treasure `floorLoot` rows of ITEM_REGISTRY; never a
// Golden Seed, and no Joy Seed below DL 15. Floors are ALREADY on our floor count (EoS's
// range laid onto the dungeon's `floors` with `rescaleFloorBand`), inclusive.
//
// It lives in shared/ rather than features/dungeon/config (as §8 first wrote it) because
// `shared/lib/items/floor-loot-pool.ts` reads it, and shared/ may not import a feature.

/** One signature item on one namesake dungeon's floor range. */
export interface EosSignatureLootRow {
    /** A `DUNGEON_REGISTRY` id. */
    readonly dungeonId: string;
    /** An `ITEM_REGISTRY` id: a non-treasure `floorLoot` row. */
    readonly itemId: string;
    /** First floor of the range, on our floor count (1-based, inclusive). */
    readonly fromFloor: number;
    /** Last floor of the range, on our floor count (inclusive). */
    readonly toFloor: number;
    /** The item's EoS share on that range over its mean EoS share (at least 2). */
    readonly ratio: number;
}

/** Empty until step 2 of the §8 plan copies #6021's rows in. */
export const EOS_SIGNATURE_LOOT: readonly EosSignatureLootRow[] = [];
