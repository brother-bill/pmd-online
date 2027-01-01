/**
 * A piece of furniture as an item: its name, its icon and its price, for the
 * pieces that can stand somewhere (`furniture-registry.ts`) and for the old
 * ones that are only this by now (`furniture-old-rows.config.ts`). Types
 * alone, so both tables can import them.
 */

/**
 * What kind of piece it is (doc 31 §4 D1). These were the shelves of the
 * Wares counter; the market's table and the art ledger still go by them.
 *
 * Not the layer stack: the flowers are `layer: 'floor'` and belong under
 * `plants`. Beds ride with `seating` (things you rest on) and lighting with
 * `tables` (a lamp and a candle are what stands on one). `statues` are the
 * standing ornaments too (a stone lantern, a bell, an aquarium), and
 * `workshop` is what the crafting was done at (doc 53 §4).
 */
export type FurnitureCategory =
    | 'seating'
    | 'tables'
    | 'storage'
    | 'wall-art'
    | 'statues'
    | 'plants'
    | 'outdoor'
    | 'rugs'
    | 'floor'
    | 'workshop';

/**
 * Price band (doc 22 §9) — the numbers themselves live in BALANCE.
 *
 * `decor` is the ambient band (doc 30 A6): one-cell ornaments whose point is
 * that you buy a dozen of them and plant a bed. Pricing a flower like a clay
 * pot would make a flowerbed cost more than the cabin it stands beside.
 */
export type FurnitureSize = 'decor' | 'small' | 'medium' | 'large';

/**
 * Where a piece can be obtained. `craft` is a piece only a recipe makes
 * (doc 53 §4.1): never a Wares roll, and never on the market (the owner's
 * ruling on crafted-only pieces, doc 53 §13 Q1). The stations are `craft`
 * too and are also sold on the workshop shelf (`WORKSHOP_STATIONS`).
 *
 * Not what decides the Wares roll for a recipe's piece: since 2026-10-05
 * a piece a recipe makes is never rolled whatever its `source` says
 * (`isCraftGated`, doc 53 §13 Q2), so a `wares` row with a recipe is one
 * Kecleon USED to sell. The value stays because the market table is
 * generated from it, and moving it would reshuffle the Import stall.
 */
export type FurnitureSource = 'wares' | 'loot' | 'prize' | 'fishing' | 'craft';

export interface FurniturePiece {
    /** Registry key; also the ItemDef id (one item, one piece). */
    id: string;
    /**
     * English display label. The keyed name (`nameKey`) is what every player-
     * facing surface renders; this is the ItemDef fallback the bag and the
     * legacy ITEM_CONFIGS view have always used for every other item.
     */
    label: string;
    /**
     * The article the log puts before `label` ("some Floor Tiles"); absent =
     * derived from its first letter. Becomes the ItemDef's `article`.
     */
    article?: 'a' | 'an' | 'some';
    /** i18n display-name key (`story.home.furniture.<id>`). */
    nameKey: string;
    size: FurnitureSize;
    /** What kind of piece it is, not a layer. */
    category: FurnitureCategory;
    source: FurnitureSource;
    /** Relative chance in the Wares' daily roll, as the market's table has it; 0 = never stocked. */
    shopWeight: number;
    /** Low-weight dungeon floor drop (doc 22 §5.2). */
    floorLoot?: boolean;
    /**
     * Base weight in the floor-loot pools, independent of `shopWeight`. Furniture is
     * a COMMON shop row and a RARE drop; without the split, a piece stocked
     * often would also rain out of every dungeon.
     */
    lootWeight?: number;
    /**
     * This piece's art is an animated STRIP in `objects/manifest.json`, not a
     * still PNG (doc 30 §3.2, A6) — so it is drawn from the sheet atlas
     * through `SheetLoaderService`, never queued as a plain `load.image`
     * (which would paint all ten frames side by side into one cell).
     *
     * Only the flag is here. The rate lives in `ANIMATED_OBJECTS` and the
     * frame count in the manifest, so nothing about the art is typed twice
     * and a re-cut sheet cannot disagree with this table.
     * `furnitureAnimation()` is the one lookup.
     */
    animated?: true;
    /** The sheet under `objects/` its picture is on. */
    baseTexture: string;
    /** Bag icon — an existing CDN `item/` sprite until furniture icons land. */
    itemTexture: string;
}
