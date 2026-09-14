import { ObjectFrameType } from '../types/dungeon-object-types';
import type { ObjectConfig } from '../types/dungeon-object-types';
import { animatedObject, type AnimatedObject } from './animated-objects.config';
import { BALANCE } from './balance.config';

/**
 * Placeable furniture (design doc 22 §5.1, T2b).
 *
 * A furniture piece is TWO things: an ordinary `ItemDef` (so the bag,
 * storage, Kecleon buy-back and the market handle it with no special case —
 * the ItemDefs are generated from this table in `item-registry.ts`) and the
 * placement data below, which extends the `ObjectConfig` shape dungeons
 * already render objects with.
 *
 * ART (doc 22 §8): sixteen props exist on the CDN under `objects/` today —
 * the original six stills, plus the ten animated flower strips A6 added
 * (doc 30 §3.2), which are drawn from the sheet atlas rather than a plain
 * image and are the only rows whose art MOVES. Every
 * other launch row ships as a **labelled placeholder primitive** — a first-
 * class state, not a bug: the editor, the rules, the persistence and the
 * visiting all ship and get tested against the real catalogue shape, and a
 * row becomes real art by filling in `baseTexture` and dropping
 * `placeholder`. `scripts/audit-item-assets.ts` HEAD-checks every non-empty
 * `baseTexture`, so a typo fails CI instead of rendering a broken image.
 */

/**
 * Placement layers, stacked in this order. One item per layer per cell:
 * a rug sits under a table, a vase sits on it, a painting hangs behind it.
 */
export type FurnitureLayer = 'floor' | 'rug' | 'object' | 'wall' | 'surface';

export const FURNITURE_LAYERS: readonly FurnitureLayer[] = [
    'floor',
    'rug',
    'object',
    'wall',
    'surface',
] as const;

/**
 * Price band (doc 22 §9) — the numbers themselves live in BALANCE.
 *
 * `decor` is the ambient band (doc 30 A6): one-cell ornaments whose point is
 * that you buy a dozen of them and plant a bed. Pricing a flower like a clay
 * pot would make a flowerbed cost more than the cabin it stands beside.
 */
export type FurnitureSize = 'decor' | 'small' | 'medium' | 'large';

/** Where a piece can be obtained. Prize/fishing sources are later tickets. */
export type FurnitureSource = 'wares' | 'loot' | 'prize' | 'fishing';

export interface FurnitureDef extends ObjectConfig {
    /** Registry key; also the ItemDef id (one item, one piece). */
    id: string;
    /**
     * English display label. The keyed name (`nameKey`) is what every player-
     * facing surface renders; this is the ItemDef fallback the bag and the
     * legacy ITEM_CONFIGS view have always used for every other item.
     */
    label: string;
    /** i18n display-name key (`story.home.furniture.<id>`). */
    nameKey: string;
    /** Cells occupied at rot 0. Rotations 1/3 swap w and h. */
    footprint: { w: number; h: number };
    layer: FurnitureLayer;
    /** How many distinct orientations exist: 1, 2 (h/v) or 4. */
    rotations: 1 | 2 | 4;
    /** Rugs and mats: the player walks over them (door-path rule cares). */
    walkable?: boolean;
    /** A surface piece holds this many `layer: 'surface'` items on top. */
    surfaceSlots?: number;
    /** doc 26 minigame id — this object is a game table (T4 wires behaviour). */
    table?: string;
    /** Walk-up verb once interiors are interactive. */
    interact?: 'sit' | 'sleep' | 'read' | 'chest';
    /** May be placed in the exterior yard slots. */
    outdoors?: boolean;
    size: FurnitureSize;
    source: FurnitureSource;
    /** Relative chance in the Wares daily rotation; 0 = never stocked. */
    shopWeight: number;
    /** Low-weight dungeon floor drop (doc 22 §5.2). */
    floorLoot?: boolean;
    /**
     * Weight in FLOOR_LOOT_POOL, independent of `shopWeight`. Furniture is
     * a COMMON shop row and a RARE drop; without the split, a piece stocked
     * often would also rain out of every dungeon.
     */
    lootWeight?: number;
    /** No art yet: render a labelled footprint primitive in this colour. */
    placeholder?: boolean;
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
    /** Placeholder fill (also the palette swatch); ignored once art lands. */
    tint: number;
    /** Bag icon — an existing CDN `item/` sprite until furniture icons land. */
    itemTexture: string;
}

/** English labels, one place, so the two builders below stay one-liners. */
const LABELS: Record<string, string> = {
    chest: 'Chest', sign: 'Yard Sign', pot: 'Clay Pot', tent: 'Tent',
    fence: 'Fence Post', campfire: 'Campfire', bed: 'Bed', table: 'Table',
    chair_wood: 'Wooden Chair', chair_soft: 'Soft Chair', bookshelf: 'Bookshelf',
    rug_round: 'Round Rug', rug_long: 'Long Rug', lamp: 'Lamp',
    plant_leafy: 'Leafy Plant', plant_tall: 'Tall Plant', crate: 'Crate',
    barrel: 'Barrel', cushion: 'Cushion', clock: 'Wall Clock',
    painting_small: 'Small Painting', painting_large: 'Large Painting',
    window: 'Window', banner: 'Banner', stove: 'Stove', bench: 'Bench',
    mailbox: 'Mailbox', well: 'Well', vase: 'Vase', teaset: 'Tea Set',
    candle: 'Candle', floor_tiles: 'Floor Tiles', flowerbed: 'Flower Bed',
    punching_bag: 'Punching Bag', trophy_shelf: 'Trophy Shelf',
    chess_table: 'Chess Table', card_table: 'Card Table', aquarium: 'Aquarium',
    fish_mount: 'Fish Mount', driftwood_table: 'Driftwood Table', bell: 'Bell',
    lantern_paper: 'Paper Lantern', lantern_stone: 'Stone Lantern',
    bidoof_plaque: 'Bidoof Plaque',
    // Animated decorations (doc 30 A6). Named for what the art actually is —
    // the strips were viewed frame by frame, not guessed from their keys.
    flowers_town_1: 'Yellow Blossoms', flowers_town_2: 'Red Blossoms',
    flowers_town_3: 'Flower Patch', flowers_town_4: 'Sprout Tuft',
    flowers_town_5: 'Bud Tuft', flowers_tropical_1: 'Sunset Blooms',
    flowers_tropical_2: 'Tropical Cluster', flowers_tropical_3: 'Seaside Blooms',
    flowers_tropical_4: 'Island Garden', flowers_tropical_5: 'Coral Blooms',
};

type FurnitureRow = Omit<
    FurnitureDef,
    | 'id'
    | 'name'
    | 'label'
    | 'nameKey'
    | 'frameType'
    | 'baseTexture'
    | 'placeholder'
    | 'animated'
>;

/** Real CDN props (`objects/<Name>.<Flip|None>.png`), live-checked doc 22 §8. */
function prop(id: string, baseTexture: string, rest: FurnitureRow): FurnitureDef {
    return {
        id,
        name: id,
        label: LABELS[id] ?? id,
        nameKey: `story.home.furniture.${id}`,
        frameType: ObjectFrameType.Single,
        baseTexture,
        ...rest,
    };
}

/**
 * A prop whose CDN art is an ANIMATED strip (doc 30 §3.2). Identical to
 * `prop()` except for the flag the loaders key off; `baseTexture` is the
 * manifest key, which is what makes one lookup enough.
 */
function animatedProp(id: string, baseTexture: string, rest: FurnitureRow): FurnitureDef {
    return { ...prop(id, baseTexture, rest), animated: true };
}

/** A catalogue row whose art has not been drawn yet (doc 22 §8). */
function placeholder(id: string, rest: FurnitureRow): FurnitureDef {
    return {
        id,
        name: id,
        label: LABELS[id] ?? id,
        nameKey: `story.home.furniture.${id}`,
        frameType: ObjectFrameType.Single,
        // Empty means "no sprite" — the renderer draws a labelled rectangle
        // and the asset audit skips the row instead of HEAD-checking ''.
        baseTexture: '',
        placeholder: true,
        ...rest,
    };
}

const FURNITURE_LIST: readonly FurnitureDef[] = [
    // ─── the six real props (doc 22 §8) ───
    prop('chest', 'Chest.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'chest',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0xb2793a,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('sign', 'Sign.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        interact: 'read',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x9a7b4f,
        itemTexture: 'Stick_White.None',
    }),
    prop('pot', 'Pot.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0xc06a4a,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('tent', 'Tent.Flip', {
        footprint: { w: 3, h: 2 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        interact: 'sleep',
        size: 'large',
        source: 'wares',
        shopWeight: 1,
        tint: 0x6f8f5a,
        itemTexture: 'Scarf_Green.None',
    }),
    prop('fence', 'Fence.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0x8a6b45,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    prop('campfire', 'Campfire.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xe07a34,
        itemTexture: 'Stone_Red.None',
    }),

    // ─── animated decorations (doc 30 §3.2, A6) ───
    // Real art, and the first rows whose art MOVES: ten flower strips that
    // sway. They are the cheap band on purpose (`size: 'decor'`) — the point
    // of a flower is a bed of them, and the plot gives every instance its own
    // starting frame so a bed does not sway in lockstep.
    //
    // Footprints are chosen against the sheet's own frame size (16–40px on a
    // 16px cell), not guessed: `animated-objects.config.spec.ts` fails a row
    // whose cells would stretch its art past ±50%.
    animatedProp('flowers_town_1', 'Flowers_Town_1.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xe8d24a,
        itemTexture: 'Seed_Green.None',
    }),
    animatedProp('flowers_town_2', 'Flowers_Town_2.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd0563a,
        itemTexture: 'Seed_Red.None',
    }),
    animatedProp('flowers_town_3', 'Flowers_Town_3.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xe07fa8,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    animatedProp('flowers_town_4', 'Flowers_Town_4.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0x7fb84f,
        itemTexture: 'Seed_Green.None',
    }),
    animatedProp('flowers_town_5', 'Flowers_Town_5.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0x6fa84a,
        itemTexture: 'Seed_Green.None',
    }),
    animatedProp('flowers_tropical_1', 'Flowers_Tropical_1.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xe0862f,
        itemTexture: 'Seed_Red.None',
    }),
    animatedProp('flowers_tropical_2', 'Flowers_Tropical_2.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0x4fb0c8,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    animatedProp('flowers_tropical_3', 'Flowers_Tropical_3.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xe8d86a,
        itemTexture: 'Seed_Green.None',
    }),
    animatedProp('flowers_tropical_4', 'Flowers_Tropical_4.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd868a8,
        itemTexture: 'Seed_Red.None',
    }),
    animatedProp('flowers_tropical_5', 'Flowers_Tropical_5.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd8813a,
        itemTexture: 'Seed_DarkBlue.None',
    }),

    // ─── core catalogue: art pending (doc 22 §8, ~24 pieces) ───
    placeholder('bed', {
        footprint: { w: 2, h: 3 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0xc45f7a,
        itemTexture: 'Scarf_Pink.None',
    }),
    placeholder('table', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        surfaceSlots: 2,
        size: 'medium',
        source: 'wares',
        shopWeight: 7,
        tint: 0xa9793f,
        itemTexture: 'Rock_Brown.None',
    }),
    placeholder('chair_wood', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0x9d7040,
        itemTexture: 'Stick_White.None',
    }),
    placeholder('chair_soft', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x6f6bb0,
        itemTexture: 'Band_Pink.None',
    }),
    placeholder('bookshelf', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        interact: 'read',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x7c5230,
        itemTexture: 'Disc_Blue.None',
    }),
    placeholder('rug_round', {
        footprint: { w: 2, h: 2 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0xcf5f5f,
        itemTexture: 'Bow_Fuschia.None',
    }),
    placeholder('rug_long', {
        footprint: { w: 3, h: 1 },
        layer: 'rug',
        rotations: 2,
        walkable: true,
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x4f8f8f,
        itemTexture: 'Bow_Silver.None',
    }),
    placeholder('lamp', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0xffd76a,
        itemTexture: 'Orb_Yellow.None',
    }),
    placeholder('plant_leafy', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0x4f9d4f,
        itemTexture: 'Seed_Green.None',
    }),
    placeholder('plant_tall', {
        footprint: { w: 1, h: 2 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x3d7f3d,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    placeholder('crate', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        source: 'loot',
        shopWeight: 8,
        floorLoot: true,
        lootWeight: 1,
        tint: 0xa07a4a,
        itemTexture: 'Rock_Brown.None',
    }),
    placeholder('barrel', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        source: 'loot',
        shopWeight: 7,
        floorLoot: true,
        lootWeight: 1,
        tint: 0x8c6236,
        itemTexture: 'Bottle_Gray.None',
    }),
    placeholder('cushion', {
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        size: 'small',
        source: 'loot',
        shopWeight: 9,
        floorLoot: true,
        lootWeight: 1,
        tint: 0xd08fc0,
        itemTexture: 'Band_Pink.None',
    }),
    placeholder('clock', {
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0xdad2c0,
        itemTexture: 'Orb_White.None',
    }),
    placeholder('painting_small', {
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x9a6ad0,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    placeholder('painting_large', {
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x7a4ab0,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    placeholder('window', {
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x8fc7e0,
        itemTexture: 'Orb_Blue.None',
    }),
    placeholder('banner', {
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xc0553f,
        itemTexture: 'Scarf_Pink.None',
    }),
    placeholder('stove', {
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0x5a5a62,
        itemTexture: 'Stone_Black.None',
    }),
    placeholder('bench', {
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        interact: 'sit',
        outdoors: true,
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x92794f,
        itemTexture: 'Stick_White.None',
    }),
    placeholder('mailbox', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x4f7fb0,
        itemTexture: 'Orb_Blue.None',
    }),
    placeholder('well', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x76767e,
        itemTexture: 'Rock_Purple.None',
    }),
    placeholder('vase', {
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0x5fb0c0,
        itemTexture: 'Bottle_Gray.None',
    }),
    placeholder('teaset', {
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xe0d0b0,
        itemTexture: 'Medicine_Green.None',
    }),
    placeholder('candle', {
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        size: 'small',
        source: 'loot',
        shopWeight: 9,
        floorLoot: true,
        lootWeight: 1,
        tint: 0xffe08a,
        itemTexture: 'Orb_Yellow.None',
    }),
    placeholder('floor_tiles', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xb9b2a4,
        itemTexture: 'Stone_White.None',
    }),
    placeholder('flowerbed', {
        footprint: { w: 2, h: 1 },
        layer: 'floor',
        rotations: 2,
        walkable: true,
        outdoors: true,
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xd06f9f,
        itemTexture: 'Seed_Red.None',
    }),

    // ─── feature prizes: exclusive, untradeable-by-source (doc 22 §5.2) ───
    // Their prize walls (doc 25/26/27) are later tickets; the rows exist so
    // the catalogue shape, the layers and the editor are already right.
    placeholder('punching_bag', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        size: 'medium',
        source: 'prize',
        shopWeight: 0,
        tint: 0xb04a3a,
        itemTexture: 'Band_Tan.None',
    }),
    placeholder('trophy_shelf', {
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        surfaceSlots: 3,
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0xc9a227,
        itemTexture: 'Gummi_Gold.None',
    }),
    placeholder('chess_table', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        table: 'chess',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x504a44,
        itemTexture: 'Stone_Black.None',
    }),
    placeholder('card_table', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        table: 'cards',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x3f6b4f,
        itemTexture: 'Disc_Blue.None',
    }),
    placeholder('aquarium', {
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        size: 'large',
        source: 'fishing',
        shopWeight: 0,
        tint: 0x3f8fc0,
        itemTexture: 'Orb_Blue.None',
    }),
    placeholder('fish_mount', {
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'medium',
        source: 'fishing',
        shopWeight: 0,
        tint: 0x6fa8c8,
        itemTexture: 'Orb_Green.None',
    }),
    placeholder('driftwood_table', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        surfaceSlots: 2,
        size: 'medium',
        source: 'fishing',
        shopWeight: 0,
        tint: 0x8a7a68,
        itemTexture: 'Rock_Brown.None',
    }),
    placeholder('bell', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        source: 'prize',
        shopWeight: 0,
        tint: 0xd8b64a,
        itemTexture: 'Gummi_Gold_2.None',
    }),
    placeholder('lantern_paper', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        source: 'prize',
        shopWeight: 0,
        tint: 0xe8a35a,
        itemTexture: 'Orb_Red.None',
    }),
    placeholder('lantern_stone', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        source: 'prize',
        shopWeight: 0,
        tint: 0x9a9a92,
        itemTexture: 'Rock_Purple.None',
    }),
    placeholder('bidoof_plaque', {
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        size: 'small',
        source: 'prize',
        shopWeight: 0,
        tint: 0xb98a5a,
        itemTexture: 'Stone_Brown.None',
    }),
];

export const FURNITURE_REGISTRY: Record<string, FurnitureDef> = Object.fromEntries(
    FURNITURE_LIST.map(f => [f.id, f]),
);

export function getFurnitureDef(id: string): FurnitureDef | undefined {
    return FURNITURE_REGISTRY[id];
}

/**
 * How this piece's strip plays, or undefined for the still props (doc 30
 * §3.2). The `baseTexture` IS the manifest key, so one lookup answers both
 * "is this animated" and "at what rate" — there is no second table to keep
 * in step, and the frame count still comes from the manifest at load time.
 */
export function furnitureAnimation(def: FurnitureDef): AnimatedObject | undefined {
    return def.animated ? animatedObject(def.baseTexture) : undefined;
}

/** Every piece drawn from an animated strip — what a scene has to preload. */
export function animatedFurniture(): FurnitureDef[] {
    return Object.values(FURNITURE_REGISTRY).filter(def => def.animated);
}

/** Buy/sell price for a piece, from its size band (doc 22 §9). */
export function furniturePrice(def: FurnitureDef): { buy: number; sell: number } {
    return BALANCE.furniturePriceBand[def.size];
}

/**
 * Footprint after rotation. Odd rotations (90°/270°) swap the axes; a piece
 * that declares fewer than 4 rotations only ever sees the rotations it has,
 * which `allowedRotations` enforces.
 */
export function rotatedFootprint(
    def: FurnitureDef,
    rot: number,
): { w: number; h: number } {
    return rot % 2 === 1
        ? { w: def.footprint.h, h: def.footprint.w }
        : { w: def.footprint.w, h: def.footprint.h };
}

/** The rotation values this piece accepts: 1 → [0], 2 → [0,1], 4 → [0..3]. */
export function allowedRotations(def: FurnitureDef): number[] {
    return Array.from({ length: def.rotations }, (_, i) => i);
}

/** Next rotation in the cycle (R / X rotates; a 1-rotation piece never moves). */
export function nextRotation(def: FurnitureDef, rot: number): number {
    return (rot + 1) % def.rotations;
}
