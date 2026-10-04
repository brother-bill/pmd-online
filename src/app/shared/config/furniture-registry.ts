import { ObjectFrameType } from '../types/dungeon-object-types';
import type { ObjectConfig } from '../types/dungeon-object-types';
import { animatedObject, type AnimatedObject } from './animated-objects.config';
import { BALANCE } from './balance.config';
import type { RoomEffects } from './room-effects.config';

/**
 * Placeable furniture (design doc 22 §5.1, T2b).
 *
 * A furniture piece is TWO things: an ordinary `ItemDef` (so the bag,
 * storage, Kecleon buy-back and the market handle it with no special case —
 * the ItemDefs are generated from this table in `item-registry.ts`) and the
 * placement data below, which extends the `ObjectConfig` shape dungeons
 * already render objects with.
 *
 * ART (doc 22 §8, doc 31 §4 D1): fifty props exist on the CDN under
 * `objects/` today — the original six stills, the ten animated flower strips
 * A6 added (doc 30 §3.2, the only rows whose art MOVES, drawn from the sheet
 * atlas rather than a plain image), and the thirty-four D1 unlocked: the
 * dump's unused stills, which had been sitting on the CDN drawn by nobody,
 * plus the three statues that until 2026-09-14 only existed packed. Every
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
 * Shelf a piece sits on at the Kecleon Wares counter (doc 31 §4 D1).
 *
 * A SHOP taxonomy, not the layer stack: the flowers are `layer: 'floor'` and
 * belong under Plants, a cushion is `layer: 'rug'` and belongs under Rugs.
 * Doc 31 §2.3 sketches twelve tabs; D1 ships the ten it named, so two of that
 * list fold until there is enough in them to fill a shelf of their own — beds
 * ride with `seating` (things you rest on) and lighting with `tables` (a lamp
 * and a candle are what stands on one). The folded rows say so in a comment,
 * so a later tab split knows exactly what to pull back out.
 *
 * `statues` is the sculpture shelf in the broad sense doc 31 §2.3 meant —
 * statues and the standing ornaments that read like them (a stone lantern, a
 * bell, an aquarium), not "things carved out of rock".
 *
 * `wallpaper` is deliberately absent: it is the SWATCH registry's shelf and
 * no furniture row may claim it. `shop.config.ts` adds it to the tab strip.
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
    | 'floor';

/**
 * What walking up to this piece and pressing the interact key DOES (doc 31
 * §2.3). The verbs' names, their visitor rules and the dispatcher live in
 * `shared/lib/home/home-interact.ts`; the union is here because the row is
 * where a verb is declared.
 */
export type InteractVerb = 'sit' | 'sleep' | 'read' | 'chest' | 'water' | 'play';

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
    /**
     * How big the picture DRAWS, in world pixels — independent of the
     * footprint (doc 31 §2.3, D2). Absent means `footprint × CELL_PX`, which
     * is what every row drew before feet-anchoring, so leaving it off is not
     * a gap. Declare it when the art is TALLER than its base (a statue, a
     * bookshelf, a bed): the sprite then stands on the footprint's bottom row
     * and overhangs upward instead of being squashed into the cells.
     *
     * NOT the sheet's frame size. The dump's frames carry padding —
     * `Fence.Flip` is a 48² frame around a one-cell post — so a frame size is
     * a fact about a PNG and this is a decision about the game. Art may
     * overhang upward, never sideways (doc 31 §3), which is the one thing
     * `furniture-registry.spec.ts` holds it to.
     */
    art?: { w: number; h: number };
    layer: FurnitureLayer;
    /** How many distinct orientations exist: 1, 2 (h/v) or 4. */
    rotations: 1 | 2 | 4;
    /** Rugs and mats: the player walks over them (door-path rule cares). */
    walkable?: boolean;
    /** A surface piece holds this many `layer: 'surface'` items on top. */
    surfaceSlots?: number;
    /**
     * doc 26 minigame id — this object is a game table. It IS the row's verb:
     * a `table` implies `play` (`interactVerbOf`), which opens the Play
     * Yard's own lobby for this game, so the row declares no `interact`.
     */
    table?: string;
    /** Walk-up verb (doc 31 §2.3, D2 — `home-interact.ts` dispatches it). */
    interact?: InteractVerb;
    /** May be placed in the exterior yard slots. */
    outdoors?: boolean;
    /**
     * And ONLY there. `outdoors` widens where a piece may go; this narrows
     * it, which the yard's own rule cannot express — a whole house is not a
     * thing you stand in the living room (doc 31 §4 D1). Implies `outdoors`;
     * `furniture-registry.spec.ts` fails a row that sets one without the
     * other, because "yard only" with no yard permission places nowhere.
     */
    yardOnly?: true;
    size: FurnitureSize;
    /** Which Wares shelf stocks it (doc 31 §4 D1) — a shop tab, not a layer. */
    category: FurnitureCategory;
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
    /**
     * Room-scoped effects this piece carries (doc 31 §2.2, D3).
     *
     * Only a `'rug'`-layer row may declare them — a carpet is a SURFACE, in
     * the same sense a wallpaper and a floor are, and that is the whole set
     * `room-effects.ts` resolves from. A sofa that changed the music would
     * make every placement an effect decision; `furniture-registry.spec.ts`
     * holds the layer rule.
     *
     * Cosmetic-plus, never a combat or economy stat — see the header of
     * `room-effects.config.ts` for why that line is not negotiable.
     */
    effects?: RoomEffects;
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
    chess_table: 'Chess Table', card_table: 'Card Table', gummi_table: 'Gummi Drop Table',
    aquarium: 'Aquarium',
    fish_mount: 'Fish Mount', driftwood_table: 'Driftwood Table', bell: 'Bell',
    lantern_paper: 'Paper Lantern', lantern_stone: 'Stone Lantern',
    bidoof_plaque: 'Bidoof Plaque',
    // The dump's unused stills, unlocked by doc 31 §4 D1. Named for what the
    // sheet actually draws (each was viewed at game scale, not guessed from
    // its key): `Stump_Chair` is a sawn stump you perch on, not a chair, and
    // the `_Indoors` twin is the same stump with its bark sanded off.
    flowerpot_pink: 'Pink Flowerpot', flowerpot_white: 'White Flowerpot',
    hedge: 'Hedge', stump_chair: 'Stump Stool',
    stump_chair_indoors: 'Sanded Stump Stool', stump_table: 'Stump Table',
    stump_table_indoors: 'Sanded Stump Table', logs_small: 'Small Log Pile',
    logs_large: 'Large Log Pile', logs_stacked: 'Stacked Logs',
    trunk_small: 'Small Trunk', trunk_large: 'Large Trunk',
    tree_town: 'Town Tree', berry_basket_blue: 'Blue Berry Basket',
    berry_basket_red: 'Red Berry Basket', block_blank: 'Stone Block',
    block_guild: 'Guild Block', block_vault: 'Vault Block',
    chest_open: 'Open Chest', storage_box: 'Storage Box',
    mission_board: 'Mission Board', sign_crossroads: 'Crossroads Sign',
    tent_plain: 'Plain Tent', house_normal: 'Little House',
    fairy_ring: 'Fairy Ring', tile_compass: 'Compass Tile',
    tile_rescue: 'Rescue Tile', tile_reset: 'Reset Tile',
    tile_shop: 'Shop Tile', tile_switch: 'Switch Tile',
    tile_wonder: 'Wonder Tile',
    // The three statues, unwrapped from the packed dump on 2026-09-14.
    statue_guild: 'Guild Statue', statue_dungeon: 'Dungeon Statue',
    statue_friend: 'Friendship Statue',
    // Animated decorations (doc 30 A6). Named for what the art actually is —
    // the strips were viewed frame by frame, not guessed from their keys.
    // Carpets (doc 31 §2.2, D3) — named for the art that backs them, which
    // for two of the three is also a wallpaper/floor swatch.
    carpet_blossom: 'Blossom Mat', carpet_gust: 'Gust Mat',
    carpet_tidepool: 'Tidepool Mat',
    flowers_town_1: 'Yellow Blossoms', flowers_town_2: 'Red Blossoms',
    flowers_town_3: 'Flower Patch', flowers_town_4: 'Sprout Tuft',
    flowers_town_5: 'Bud Tuft', flowers_tropical_1: 'Sunset Blooms',
    flowers_tropical_2: 'Tropical Cluster', flowers_tropical_3: 'Seaside Blooms',
    flowers_tropical_4: 'Island Garden', flowers_tropical_5: 'Coral Blooms',
    // The garden (doc 31 §2.1, D4): what a thirsty flower becomes, and the
    // five Wild variants a completed species set puts on the Wares shelf.
    weeds: 'Weeds',
    flowers_daisy_wild: 'Wild Daisy', flowers_tulip_wild: 'Wild Tulip',
    flowers_pansy_wild: 'Wild Pansy', flowers_hibiscus_wild: 'Wild Hibiscus',
    flowers_lily_wild: 'Wild Lily',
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
        category: 'storage',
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
        category: 'outdoor',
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
        category: 'plants',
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
        category: 'outdoor',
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
        category: 'outdoor',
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
        category: 'outdoor',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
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
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd8813a,
        itemTexture: 'Seed_DarkBlue.None',
    }),

    // ─── the garden's two new kinds of row (doc 31 §2.1, D4) ───
    //
    // WEEDS is what a flower that died of thirst leaves behind ("one more day
    // dies to a `Weeds` prop"). It is a real placement, not a deletion: the
    // slot stays yours and the yard keeps its shape, so what you come home to
    // is a patch that needs clearing rather than a gap where a flower used to
    // be. `shopWeight: 0` — nobody sells weeds — and it is the one `plants`
    // row with no `water` verb, because watering weeds is not a mechanic.
    //
    // Art: the dump has no weed sheet, so this is a labelled placeholder
    // (doc 22 §8) until D6 draws one. A brown-green box captioned "Weeds" is
    // an honest picture of a dead flowerbed, which is more than most
    // placeholders manage.
    prop('weeds', 'Weeds_Patch.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0x6b7a42,
        itemTexture: 'Stick_White.None',
    }),

    // The five WILD variants: doc 31 §2.1's "a full species set unlocks the
    // species' *Wild* variant as a Wares item". They are ordinary flower rows
    // in every respect — same art as the species' first bed, same verb, same
    // band — and differ in exactly two facts: they are never in the daily
    // roll (`shopWeight: 0`; `gardenShelf()` stocks them, gated on the
    // ledger), and `FLOWER_ROW_SEED_GENES` sells them already carrying `222`,
    // the hybrid genotype. That is the reward: not a trophy in a case, but
    // the plant itself, so the hybrid you bred once can be planted again.
    animatedProp('flowers_daisy_wild', 'Flowers_Town_1.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0xffd76b,
        itemTexture: 'Seed_Yellow.None',
    }),
    animatedProp('flowers_tulip_wild', 'Flowers_Town_3.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0x9a5fc4,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    animatedProp('flowers_pansy_wild', 'Flowers_Town_4.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0x5a86e0,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    animatedProp('flowers_hibiscus_wild', 'Flowers_Tropical_1.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0xe8873a,
        itemTexture: 'Seed_Red.None',
    }),
    animatedProp('flowers_lily_wild', 'Flowers_Tropical_2.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0x4a4459,
        itemTexture: 'Seed_Green.None',
    }),

    // ─── carpets: rugs that move (doc 31 §2.2, D3) ───
    //
    // "Carpets are `'rug'`-layer `animatedProp()` rows, footprint 2×2 / 3×2 /
    // round 3×3; walkable. No new machinery." — and that is literally all
    // they are: the same builder the flower beds use, on the layer a rug
    // already lives on, drawn by the same `drawPlacedItem` path.
    //
    // TWO of these share a sheet with a WALLPAPER/FLOOR swatch, which is doc
    // §2.2's "Same art, different name, different effect": `Sea_Cradle` is
    // the Stormy Sea Tidepool floor AND this tidepool mat, `Updraft` is the
    // Sky Tower wall AND this gust mat. The row is what differs — a swatch
    // fills every cell of the room, a carpet covers the cells you put it on,
    // and each declares its own effects.
    //
    // The art is the dump's, not a carpet drawn as a carpet: doc 31 §4 D6 B3
    // is where twelve real seamless carpets come from. These three are here
    // now because the machinery and the effects model are testable against
    // art that EXISTS, and a row swaps to its real sheet with one string.
    animatedProp('carpet_blossom', 'Flowers_Town_2.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'wares',
        shopWeight: 4,
        effects: { ambience: 'petals', mood: 'cosy' },
        tint: 0xd0563a,
        itemTexture: 'Bow_Fuschia.None',
    }),
    animatedProp('carpet_gust', 'Updraft.None', {
        footprint: { w: 3, h: 2 },
        layer: 'rug',
        rotations: 2,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'wares',
        shopWeight: 3,
        effects: { mood: 'lively', light: 'dawn' },
        tint: 0x9fc8e8,
        itemTexture: 'Bow_Silver.None',
    }),
    animatedProp('carpet_tidepool', 'Sea_Cradle.None', {
        // "round 3×3": the art is a ring, so the footprint is the square it
        // is inscribed in — the editor has no round footprints and does not
        // need one, because a rug is walkable and blocks nothing.
        footprint: { w: 3, h: 3 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        effects: { mood: 'restful', light: 'moonlit' },
        tint: 0x4f8f8f,
        itemTexture: 'Bow_Pink.None',
    }),

    // ─── the dump's unused stills, unlocked (doc 31 §4 D1) ───
    //
    // Art that was already on the CDN and drawn by nobody: 31 sheets under
    // `objects/` plus the three statues that only existed packed until
    // 2026-09-14. Nothing about the editor, the store, the save schema, the
    // contracts or the scenes changes for a still prop — doc 31 §1's whole
    // point — so a row, three i18n lines and a market regen IS the ticket.
    //
    // FOOTPRINTS ARE NOT GUESSED. Each one is the sheet's own frame size
    // divided by the 16px cell `interior-set.ts` draws a footprint at, ties
    // rounded DOWN (a 24px prop is one cell, not two — the same call the
    // A6 flower rows made), and clamped to the 4×3 ceiling doc 31 §3 states
    // for a new sheet. The clamp only ever bites the six biggest squares
    // (64–112px), and it has to: the yard is 8×4 and the smallest room 8×6,
    // so a house at its native seven cells would place nowhere at all.
    // The footprint is the GRID box. Since D2 the draw box is `art` (doc 31
    // §2.3), which defaults to the footprint — so a clamped row still draws
    // at its clamped size until somebody looks at it at game scale and says
    // otherwise, and a row that overhangs upward says so in one line.
    //
    // `interact` is declared where the verb is obvious even though D2 writes
    // the handlers: the row is where the verb BELONGS, and a chair that
    // says nothing about sitting is a row somebody has to revisit.
    prop('flowerpot_pink', 'Flowerpot_Pink.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        category: 'plants',
        source: 'wares',
        shopWeight: 8,
        tint: 0xe07fa8,
        itemTexture: 'Seed_Red.None',
    }),
    prop('flowerpot_white', 'Flowerpot_White.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        category: 'plants',
        source: 'wares',
        shopWeight: 8,
        tint: 0xe8e2d4,
        itemTexture: 'Seed_White.None',
    }),
    prop('hedge', 'Hedge.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        category: 'plants',
        source: 'wares',
        shopWeight: 9,
        tint: 0x4f8f4a,
        itemTexture: 'Seed_Green.None',
    }),
    prop('stump_chair', 'Stump_Chair.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        outdoors: true,
        size: 'small',
        category: 'seating',
        source: 'wares',
        shopWeight: 9,
        tint: 0x9d7040,
        itemTexture: 'Stick_White.None',
    }),
    prop('stump_chair_indoors', 'Stump_Chair_Indoors.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        size: 'small',
        category: 'seating',
        source: 'wares',
        shopWeight: 8,
        tint: 0xb08a55,
        itemTexture: 'Stick_White.None',
    }),
    prop('stump_table', 'Stump_Table.None', {
        footprint: { w: 3, h: 3 },
        layer: 'object',
        rotations: 1,
        surfaceSlots: 2,
        outdoors: true,
        size: 'large',
        category: 'tables',
        source: 'wares',
        shopWeight: 3,
        tint: 0x8a6236,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('stump_table_indoors', 'Stump_Table_Indoors.None', {
        footprint: { w: 3, h: 3 },
        layer: 'object',
        rotations: 1,
        surfaceSlots: 2,
        size: 'large',
        category: 'tables',
        source: 'wares',
        shopWeight: 3,
        tint: 0xa9793f,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('logs_small', 'Logs_Small.Flip', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'small',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 9,
        tint: 0x8a6b45,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    prop('logs_large', 'Logs_Large.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'medium',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 6,
        tint: 0x7c5c3a,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    prop('logs_stacked', 'Logs_Stacked.Flip', {
        footprint: { w: 3, h: 3 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'large',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 3,
        tint: 0x6f5233,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    prop('trunk_small', 'Trunk_Small.None', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 6,
        tint: 0x8f6f4a,
        itemTexture: 'Stick_White.None',
    }),
    prop('trunk_large', 'Trunk_Large.None', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 5,
        tint: 0x7f6142,
        itemTexture: 'Stick_White.None',
    }),
    prop('tree_town', 'Tree_Town.Flip', {
        footprint: { w: 4, h: 3 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        size: 'large',
        category: 'plants',
        source: 'wares',
        shopWeight: 2,
        tint: 0x3f8f3f,
        itemTexture: 'Seed_Green.None',
    }),
    prop('berry_basket_blue', 'Berry_Basket_Blue.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        category: 'storage',
        source: 'wares',
        shopWeight: 8,
        tint: 0x4f8fc8,
        itemTexture: 'Berry_Oran.None',
    }),
    prop('berry_basket_red', 'Berry_Basket_Red.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        category: 'storage',
        source: 'wares',
        shopWeight: 8,
        tint: 0xc85a4a,
        itemTexture: 'Berry_Sitrus.None',
    }),
    prop('block_blank', 'Block_Blank.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        category: 'storage',
        source: 'wares',
        shopWeight: 7,
        tint: 0xb9b2a4,
        itemTexture: 'Stone_White.None',
    }),
    prop('block_guild', 'Block_Guild.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        category: 'storage',
        source: 'wares',
        shopWeight: 6,
        tint: 0xa98a5a,
        itemTexture: 'Stone_Brown.None',
    }),
    prop('block_vault', 'Block_Vault.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'small',
        category: 'storage',
        source: 'wares',
        shopWeight: 6,
        tint: 0x6f6f78,
        itemTexture: 'Stone_Black.None',
    }),
    prop('chest_open', 'Chest_Open.None', {
        footprint: { w: 4, h: 3 },
        layer: 'object',
        rotations: 1,
        interact: 'chest',
        outdoors: true,
        size: 'large',
        category: 'storage',
        source: 'wares',
        shopWeight: 2,
        tint: 0xd8a24a,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('storage_box', 'Storage.Flip', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        interact: 'chest',
        size: 'medium',
        category: 'storage',
        source: 'wares',
        shopWeight: 6,
        tint: 0xb2793a,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('mission_board', 'Mission_Board.None', {
        footprint: { w: 4, h: 3 },
        layer: 'object',
        rotations: 1,
        interact: 'read',
        outdoors: true,
        size: 'large',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 2,
        tint: 0x9a7b4f,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('sign_crossroads', 'Sign_Crossroads.Flip', {
        footprint: { w: 4, h: 3 },
        layer: 'object',
        rotations: 2,
        interact: 'read',
        outdoors: true,
        size: 'large',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 3,
        tint: 0x8f7147,
        itemTexture: 'Stick_White.None',
    }),
    prop('tent_plain', 'Tent_Plain.Flip', {
        footprint: { w: 4, h: 3 },
        layer: 'object',
        rotations: 2,
        interact: 'sleep',
        outdoors: true,
        size: 'large',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 2,
        tint: 0xc9b98a,
        itemTexture: 'Scarf_Green.None',
    }),
    // The one row that needed a new placement rule. A whole house is not a
    // thing you stand in the living room, and `outdoors` alone cannot say
    // that — it widens, it does not narrow (see `yardOnly`).
    prop('house_normal', 'House_Normal.None', {
        footprint: { w: 4, h: 3 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        yardOnly: true,
        size: 'large',
        category: 'outdoor',
        source: 'wares',
        shopWeight: 1,
        tint: 0xc08a5a,
        itemTexture: 'Stone_Brown.None',
    }),
    prop('fairy_ring', 'Fairy_Ring.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'plants',
        source: 'wares',
        shopWeight: 6,
        tint: 0xc88fd0,
        itemTexture: 'Seed_Green.None',
    }),
    // The six `Tile_*` squares as 1×1 floor decor (doc 31 §4 D1). They are
    // the dungeon's own tile art and they DO nothing here — a Wonder Tile in
    // your cabin is a rug with a story, not a trap — so they are walkable
    // floor rows in the ambient `decor` band, priced to pave a path with.
    prop('tile_compass', 'Tile_Compass.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'wares',
        shopWeight: 6,
        tint: 0x5f9fd0,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('tile_rescue', 'Tile_Rescue.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd05f5f,
        itemTexture: 'Orb_Red.None',
    }),
    prop('tile_reset', 'Tile_Reset.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'wares',
        shopWeight: 6,
        tint: 0xdad2c0,
        itemTexture: 'Orb_White.None',
    }),
    prop('tile_shop', 'Tile_Shop.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe8c84a,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('tile_switch', 'Tile_Switch.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'wares',
        shopWeight: 6,
        tint: 0x5fb87f,
        itemTexture: 'Orb_Green.None',
    }),
    prop('tile_wonder', 'Tile_Wonder.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'wares',
        shopWeight: 6,
        tint: 0xa87fd0,
        itemTexture: 'Orb_Purple.None',
    }),
    // ─── the three statues (doc 31 §1, unwrapped 2026-09-14) ───
    // 32² art on a 1×1 base — the squash doc 31 §2.3 filed against
    // `interior-set.ts`, and the first rows to carry D2's fix. One cell is
    // the right GRID box for a statue either way (you walk past it, you do
    // not walk around a 2×2 plinth), so the footprint was never the thing to
    // bend: `art` is, and these three declare the full 32² the sheet draws,
    // planted on their cell's bottom edge and overhanging one cell upward.
    prop('statue_guild', 'Statue_Guild.None', {
        footprint: { w: 1, h: 1 },
        art: { w: 32, h: 32 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        category: 'statues',
        source: 'wares',
        shopWeight: 3,
        tint: 0x9a8a7a,
        itemTexture: 'Rock_Purple.None',
    }),
    prop('statue_dungeon', 'Statue_Dungeon.None', {
        footprint: { w: 1, h: 1 },
        art: { w: 32, h: 32 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        category: 'statues',
        source: 'wares',
        shopWeight: 3,
        tint: 0x76767e,
        itemTexture: 'Stone_Black.None',
    }),
    prop('statue_friend', 'Statue_Friend.None', {
        footprint: { w: 1, h: 1 },
        art: { w: 32, h: 32 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        size: 'medium',
        category: 'statues',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd0b08a,
        itemTexture: 'Stone_White.None',
    }),

    // ─── core catalogue: art pending (doc 22 §8, ~24 pieces) ───
    // doc 31 §2.3's Beds tab folds into `seating` until there is more than
    // one bed: a tab with a single row in it is a tab nobody presses twice.
    prop('bed', 'Bed_Wood.None', {
        art: { w: 32, h: 36 },
        footprint: { w: 2, h: 3 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0xc45f7a,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('table', 'Table_Wood.None', {
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        surfaceSlots: 2,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 7,
        tint: 0xa9793f,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('chair_wood', 'Chair_Wood.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0x9d7040,
        itemTexture: 'Stick_White.None',
    }),
    prop('chair_soft', 'Chair_Soft.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x6f6bb0,
        itemTexture: 'Band_Pink.None',
    }),
    prop('bookshelf', 'Bookshelf_Small.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        interact: 'read',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x7c5230,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('rug_round', 'Rug_Round.None', {
        art: { w: 32, h: 24 },
        footprint: { w: 2, h: 2 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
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
        category: 'rugs',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x4f8f8f,
        itemTexture: 'Bow_Silver.None',
    }),
    // Likewise §2.3's Lighting tab, folded into `tables` — a lamp and a
    // candle are what stands on one, and `candle` is already a surface row.
    prop('lamp', 'Lamp_Table.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0xffd76a,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('plant_leafy', 'Plant_Leafy.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 9,
        tint: 0x4f9d4f,
        itemTexture: 'Seed_Green.None',
    }),
    prop('plant_tall', 'Plant_Tall.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 2 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'plants',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x3d7f3d,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    prop('crate', 'Crate_Wood.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'loot',
        shopWeight: 8,
        floorLoot: true,
        lootWeight: 1,
        tint: 0xa07a4a,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('barrel', 'Barrel_Wood.None', {
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'loot',
        shopWeight: 7,
        floorLoot: true,
        lootWeight: 1,
        tint: 0x8c6236,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('cushion', 'Cushion_Floor.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'loot',
        shopWeight: 9,
        floorLoot: true,
        lootWeight: 1,
        tint: 0xd08fc0,
        itemTexture: 'Band_Pink.None',
    }),
    prop('clock', 'Clock_Wall.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0xdad2c0,
        itemTexture: 'Orb_White.None',
    }),
    prop('painting_small', 'Painting_Small.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x9a6ad0,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('painting_large', 'Painting_Large.None', {
        art: { w: 32, h: 22 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x7a4ab0,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('window', 'Window_Wide.None', {
        art: { w: 32, h: 24 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x8fc7e0,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('banner', 'Banner_Red.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xc0553f,
        itemTexture: 'Scarf_Pink.None',
    }),
    // Doc 42 §6's animated stove: a 48² strip whose firebox flickers, drawn
    // at 2/3 on its two-cell base with the chimney a cell above it (k = 2).
    animatedProp('stove', 'Stove_Iron.4', {
        footprint: { w: 2, h: 1 },
        art: { w: 32, h: 32 },
        layer: 'object',
        rotations: 2,
        category: 'tables',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0x5a5a62,
        itemTexture: 'Stone_Black.None',
    }),
    prop('bench', 'Bench_Wood.None', {
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        interact: 'sit',
        outdoors: true,
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x92794f,
        itemTexture: 'Stick_White.None',
    }),
    prop('mailbox', 'Mailbox_Wood.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x4f7fb0,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('well', 'Well_Stone.None', {
        art: { w: 32, h: 32 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x76767e,
        itemTexture: 'Rock_Purple.None',
    }),
    prop('vase', 'Vase_Flowers.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0x5fb0c0,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('teaset', 'Tea_Set.None', {
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xe0d0b0,
        itemTexture: 'Medicine_Green.None',
    }),
    prop('candle', 'Candle_Brass.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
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
        category: 'floor',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xb9b2a4,
        itemTexture: 'Stone_White.None',
    }),
    prop('flowerbed', 'Flowerbed.None', {
        art: { w: 32, h: 22 },
        footprint: { w: 2, h: 1 },
        layer: 'floor',
        rotations: 2,
        walkable: true,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xd06f9f,
        itemTexture: 'Seed_Red.None',
    }),

    // ─── feature prizes: exclusive, untradeable-by-source (doc 22 §5.2) ───
    // Their prize walls (doc 25/26/27) are later tickets; the rows exist so
    // the catalogue shape, the layers and the editor are already right.
    prop('punching_bag', 'Punching_Bag.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'prize',
        shopWeight: 0,
        tint: 0xb04a3a,
        itemTexture: 'Band_Tan.None',
    }),
    prop('trophy_shelf', 'Shelf_Trophy.None', {
        art: { w: 32, h: 20 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        surfaceSlots: 3,
        category: 'storage',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0xc9a227,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('chess_table', 'Table_Chess.None', {
        art: { w: 32, h: 28 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        table: 'chess',
        category: 'tables',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x504a44,
        itemTexture: 'Stone_Black.None',
    }),
    prop('card_table', 'Table_Cards.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        // Concentration is the yard's card game; `cards` named no game at all.
        table: 'concentration',
        category: 'tables',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x3f6b4f,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('gummi_table', 'Table_Gummi.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 1,
        table: 'gummi-drop',
        category: 'tables',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x8a5fb8,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('aquarium', 'Aquarium.None', {
        art: { w: 32, h: 28 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'large',
        source: 'fishing',
        shopWeight: 0,
        tint: 0x3f8fc0,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('fish_mount', 'Fish_Mount.None', {
        art: { w: 16, h: 12 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'fishing',
        shopWeight: 0,
        tint: 0x6fa8c8,
        itemTexture: 'Orb_Green.None',
    }),
    prop('driftwood_table', 'Table_Driftwood.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        surfaceSlots: 2,
        category: 'tables',
        size: 'medium',
        source: 'fishing',
        shopWeight: 0,
        tint: 0x8a7a68,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('bell', 'Bell_Wood.None', {
        art: { w: 16, h: 32 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'prize',
        shopWeight: 0,
        tint: 0xd8b64a,
        itemTexture: 'Gummi_Gold_2.None',
    }),
    prop('lantern_paper', 'Lantern_Paper.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'prize',
        shopWeight: 0,
        tint: 0xe8a35a,
        itemTexture: 'Orb_Red.None',
    }),
    prop('lantern_stone', 'Lantern_Stone.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'prize',
        shopWeight: 0,
        tint: 0x9a9a92,
        itemTexture: 'Rock_Purple.None',
    }),
    prop('bidoof_plaque', 'Bidoof_Plaque.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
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
 * True for a row that still draws as a labelled primitive (doc 31 §7, W4).
 *
 * Takes an ID rather than a def because every caller has one: the Wares
 * counter holds a shop entry's `itemKey`, the editor palette a bag row. A key
 * that is not furniture at all — a swatch, the Watering Can — is not a
 * placeholder, which is the answer those surfaces want for it.
 */
export function isPlaceholderFurniture(id: string): boolean {
    return FURNITURE_REGISTRY[id]?.placeholder === true;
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
