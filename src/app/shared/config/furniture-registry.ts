import { ObjectFrameType } from '../types/dungeon-object-types';
import type { ObjectConfig } from '../types/dungeon-object-types';
import { animatedObject, type AnimatedObject } from './animated-objects.config';
import { BALANCE } from './balance.config';
import { OLD_FURNITURE_ROWS } from './furniture-old-rows.config';
import type { CraftStationId } from './craft-recipes.config';
import type { FurniturePiece } from './furniture-piece';
import type { Compass } from '../lib/home-layout/facing';

export type { FurnitureCategory, FurniturePiece, FurnitureSize, FurnitureSource } from './furniture-piece';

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
 * plus the three statues that until 2026-09-14 only existed packed. The
 * rest of the launch rows shipped as **labelled placeholder primitives** and
 * got their art in batches after that; the last of them, `floor_tiles`, got
 * `Floor_Tiles.None` on 2026-11-18, so every row names a CDN sheet now and
 * the `placeholder()` builder is gone. `scripts/audit-item-assets.ts`
 * HEAD-checks every `baseTexture`, so a typo fails CI instead of rendering a
 * broken image.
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
 * What walking up to this piece and pressing the interact key DOES (doc 31
 * §2.3). The verbs' names, their visitor rules and the dispatcher live in
 * `features/home/lib/home-interact.ts`; the union is here because the row is
 * where a verb is declared.
 *
 * `pickup` is the one verb no row declares: it is a camp's ground pickup
 * (ticket #3303, step 6), a walk-up anchor the plot scene registers from
 * `CampPickupsService.available()`. It is in the union so its name and its
 * visitor rule live in `HOME_INTERACT` beside the others.
 */
export type InteractVerb =
    | 'sit' | 'sleep' | 'read' | 'chest' | 'storage' | 'water' | 'play' | 'ring' | 'craft' | 'pickup' | 'pull';

/**
 * A piece that gives off light at dusk and night (the crafting v2
 * follow-ups, 2026-11-18). It is the outdoor lighting's own bloom
 * (`LightingTarget.bloom`, `town-lighting.ts`), the one Ampharos and the lit
 * anchors use: a warm pool on the ground round the piece, at zero by day and
 * up with the hour's `emissiveStrength`. So it follows the town's clock, and
 * the yard only: a room has no outdoor lighting.
 *
 * Every row whose art IS a light declares one (2026-11-18), indoor lamps
 * included: the 3D views light whatever declares it, while in 2D an indoor
 * piece stands unlit (the room suspends the outdoor lighting). Flames
 * flicker (candles, lanterns, torches, fires, the ghost lamp's wisp); lamps
 * and crystals are steady. `lift` is read off the sheet, where the flame or
 * bulb sits; a `surface` row (a candle on a table) keeps a small radius.
 */
export interface FurnitureEmissive {
    /** The light's RGB. */
    color: number;
    /** The pool's half width, world px; it is drawn a little flatter than round. */
    radius: number;
    /**
     * How far up the drawn piece the light sits, 0 (its feet) to 1 (its
     * top): a lantern's is up on its post, a campfire's low. Absent:
     * `BALANCE.furnitureGlow.liftOfArt`.
     */
    lift?: number;
    /**
     * A flame: the pool breathes with the shared pulse and flicker, which
     * the player's Reduce Motion holds still. Absent: a steady glow.
     */
    flicker?: true;
}

export interface FurnitureDef extends ObjectConfig, FurniturePiece {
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
    /**
     * Display px of EMPTY space below the contact line in the PNG (doc 56
     * §1.2, ticket #1583). The sprite drops by this much, so the drawn feet
     * land on the footprint's bottom edge instead of floating above it on
     * the frame's padding. The shadow stays on the contact line. Not for a
     * wall piece: it hangs, and has no feet. The number was
     * measured off the PNG, never guessed.
     */
    feet?: number;
    /**
     * The rot-1 and rot-3 view of a rotatable NON-square piece (doc 56 §1.1).
     * A turned bench stands on 1×2 cells, so one picture for every rotation
     * either sticks out sideways or is squashed. `artRot` is that view's
     * display box (and its own `feet`, because a rot-1 PNG is a different
     * PNG). Absent means the rot-0 rule, `art` or the rotated footprint.
     * This is what a piece gets instead of a lower `rotations`, which would
     * strand every saved rot-1 placement (`validatePlacement`).
     */
    artRot?: { w: number; h: number; feet?: number };
    /** `objects/` key of the rot-1/rot-3 drawing (a still); it needs `artRot`. */
    rotatedTexture?: string;
    /**
     * How the home's 3D view draws this piece, forced (doc 58 §2.4). Absent
     * means the rule decides (`furniture3dKind`), which is what almost every
     * row wants. It is the escape hatch: `'box'` needs a `boxTop` and
     * `'turnaround'` needs a `turnaround`, and `furniture-3d-kind.spec.ts`
     * fails a row that names a kind it gives no art for. Only an `object`
     * row reads it; a decal or a surface item stays what its layer makes it.
     */
    view3d?: 'card' | 'box' | 'turnaround';
    /**
     * A `surface` row whose art is a thing LYING on its host's top (a book,
     * doc 30 A6's diaries): the 3D views lay its picture flat on that top,
     * a decal on its own cell, never a card standing up (`furniture3dKind`
     * makes it a floor decal). A standing card of a book seen from above
     * floated over the table's back corner (operator, 2026-12-21).
     */
    liesFlat?: true;
    /**
     * Display px of the TOP face at the top of the picture (doc 58 §2.3): the
     * 3D box samples `[0, boxTop)` for its top and the rest, down to `feet`,
     * for its front. Half px steps, like `feet`. Declared, never derived — the
     * art foreshortens its tops, so `art.h - footprint.h × 16` is a bound, not
     * the cut. The number comes from the audit's measured proposal, confirmed
     * on the contact sheet. Setting it makes the piece a box in 3D.
     */
    boxTop?: number;
    /**
     * Optional leading native SOURCE rows excluded only from the 3D box top.
     * Declared from accepted source measurements, never inferred at runtime.
     * Applied only after loaded pixels prove every skipped alpha byte is zero;
     * no source crop, 2D draw, cut, footprint or standing-height change.
     */
    boxTopSourceInset?: number;
    /**
     * Opaque blanket crop in SOURCE pixels, inserted before this source row
     * to extend the rot-0 top face onto its saved floor. Original pixels
     * retain their scale/aspect; headboard and footboard are never stretched.
     * Other rotations use their own turnaround views.
     */
    floorTop?: { x: number; y: number; w: number; h: number };
    /**
     * The cardinal-view sheet the 3D view turns this piece with (doc 58 §2.5):
     * `sheet` is its `objects/` key, `art` the display box a view draws at
     * (so it stands on its footprint at the 2D piece's size) and `feet` that
     * sheet's own drop. The 2D room keeps the front-on art at rot 0,
     * and draws this sheet's turned views at rot 1–3.
     *
     * `frames` is the way the piece faces in each of the strip's frames, in
     * strip order (`facing.ts`; null for a diagonal no rotation draws), read
     * off the sheet by eye: the generated strips do not share one order, and
     * the manifest's "south,east,north,west" note is wrong for half of them
     * (2026-11-29). `turnaroundFrame` draws the frame facing where the 3D
     * model faces at each rotation, and `furniture-facing.spec.ts` holds the
     * two views to one way.
     */
    turnaround?: { sheet: string; art: { w: number; h: number }; feet?: number; frames: readonly (Compass | null)[] };
    /**
     * The way the rot-0 picture faces (`facing.ts`), when it is not front-on:
     * a side-on rocking horse whose head points left is `'W'`. Absent: `'S'`,
     * toward the camera. Each quarter-turn turns it clockwise, as the 3D
     * model turns, and a turnaround draws the frame facing that way.
     * Read off the picture by eye (2026-11-29 audit), never derived.
     */
    facing?: Exclude<Compass, 'S'>;
    layer: FurnitureLayer;
    /** How many distinct orientations exist: 1, 2 (h/v) or 4. */
    rotations: 1 | 2 | 4;
    /** Rugs and mats: the player walks over them (door-path rule cares). */
    walkable?: boolean;
    /**
     * A surface piece holds this many `layer: 'surface'` items on top: a
     * surface row, or a `perch` row set on the top. A shelf counts its top
     * only, never the shelves inside its art.
     */
    surfaceSlots?: number;
    /**
     * Small decor that may also stand on a host's top (#4859): an `object`
     * row that is placed either on the floor, as itself, or on a table, a
     * counter or a shelf with a free slot (`layer: 'surface'` on the
     * placement, under the surface rules). The row's own `layer` stays
     * `object`; only a placement says where one stands. For small decor (a
     * table lamp) that is no seat, no garden piece and no host itself
     * (`furniture-registry.spec.ts`).
     */
    perch?: true;
    /**
     * doc 26 minigame id — this object is a game table. It IS the row's verb:
     * a `table` implies `play` (`interactVerbOf`), which opens the Play
     * Yard's own lobby for this game, so the row declares no `interact`.
     */
    table?: string;
    /**
     * This piece is a crafting station (doc 53 §4.1). Like `table`, it IS
     * the row's verb: a `station` implies `craft` (`interactVerbOf`), which
     * opens the crafting dialog on this station's tab.
     */
    station?: CraftStationId;
    /** Walk-up verb (doc 31 §2.3, D2 — `home-interact.ts` dispatches it). */
    interact?: InteractVerb;
    /**
     * What a `read` says, as story line keys, in order. Absent: `read` opens
     * the Team Log, as the bookshelf does. A piece with something written on
     * it (a map, a post box) says its own lines instead.
     */
    readLines?: readonly string[];
    /** Light at dusk and night (`FurnitureEmissive`). */
    emissive?: FurnitureEmissive;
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
    /** Sold and found nowhere any more; a placed or owned one still works (`ItemDef.retired`). */
    retired?: true;
    /**
     * No art yet: render a labelled footprint primitive in this colour.
     * No registry row sets it since `floor_tiles` got its art (2026-11-18);
     * the readers keep honouring it, and the placeholder-art ledger
     * (`audit:placeholders`, the F3 gallery) still counts any row that does.
     */
    placeholder?: boolean;
    /**
     * Stand-in fill for when the art is not on screen: the 2D footprint box
     * and the 3D card while the sheet is missing or has not loaded, and the
     * editor palette's swatch when its image 404s. Never laid over the art.
     */
    tint: number;
}

/**
 * The labels below that are plural, which no first letter can tell. Every
 * other label takes the article its spelling gives (`derivedArticle`), and
 * `indefinite-item.spec.ts` fails on a plural-looking label missing here.
 */
const ARTICLES: Partial<Record<string, FurniturePiece['article']>> = {
    flowers_town_1: 'some', flowers_town_2: 'some',
    flowers_tropical_1: 'some', flowers_tropical_3: 'some', flowers_tropical_5: 'some',
    weeds: 'some', weeds_clover: 'some',
    // "Cosmos" is singular as well as plural: a cosmos.
    flowers_cosmos_1: 'a', flowers_cosmos_2: 'a', flowers_cosmos_wild: 'a',
};

/** The label and, when it has one, the declared article of a row. */
function naming(id: string): Pick<FurnitureDef, 'label' | 'article'> {
    const article = ARTICLES[id];
    return { label: LABELS[id] ?? id, ...(article && { article }) };
}

/** English labels, one place, so the two builders below stay one-liners. */
const LABELS: Record<string, string> = {
    // What the camps, the neighbors' homes and the dungeon floors still stand.
    sign: 'Yard Sign', pot: 'Clay Pot', tent: 'Tent', fence: 'Fence Post', campfire: 'Campfire',
    bed: 'Bed', table: 'Table', chair_wood: 'Wooden Chair', bookshelf: 'Bookshelf', rug_long: 'Long Rug',
    lamp: 'Lamp', plant_leafy: 'Leafy Plant', crate: 'Crate', barrel: 'Barrel', clock: 'Wall Clock',
    painting_small: 'Small Painting', window: 'Window', bench: 'Bench', mailbox: 'Mailbox', vase: 'Vase',
    teaset: 'Tea Set', candle: 'Candle', lantern_paper: 'Paper Lantern', lantern_stone: 'Stone Lantern',
    bidoof_plaque: 'Bidoof Plaque', crafting_table: 'Crafting Table',
    flowerbed: 'Flower Bed', flowerpot_pink: 'Pink Flowerpot', flowerpot_white: 'White Flowerpot',
    tile_compass: 'Compass Tile', tile_rescue: 'Rescue Tile', tile_reset: 'Reset Tile',
    tile_shop: 'Shop Tile', tile_switch: 'Switch Tile', tile_wonder: 'Wonder Tile',
    // Animated decorations (doc 30 A6), named for what the art is.
    flowers_town_1: 'Yellow Blossoms', flowers_town_2: 'Red Blossoms',
    flowers_town_3: 'Flower Patch', flowers_town_4: 'Sprout Tuft',
    flowers_town_5: 'Bud Tuft', flowers_tropical_1: 'Sunset Blooms',
    flowers_tropical_2: 'Tropical Cluster', flowers_tropical_3: 'Seaside Blooms',
    flowers_tropical_4: 'Island Garden', flowers_tropical_5: 'Coral Blooms',
    // The garden (doc 31 §2.1, D4): what a thirsty flower becomes, and the
    // five Wild variants a completed species set puts on the Wares shelf.
    weeds: 'Weeds', weeds_clover: 'Clover Weeds',
    flowers_daisy_wild: 'Wild Daisy', flowers_tulip_wild: 'Wild Tulip',
    flowers_pansy_wild: 'Wild Pansy', flowers_hibiscus_wild: 'Wild Hibiscus',
    flowers_lily_wild: 'Wild Lily',
    // The art order's twelve new breeds (2026-11-18): two stock beds and a
    // Wild row each, named for the colour the stock blooms. Rose, orchid and
    // gracidea bloom pink from both, so the `021` bed is the Cutting.
    flowers_rose_1: 'Rose Cutting', flowers_rose_2: 'Pink Rose', flowers_rose_wild: 'Wild Rose',
    flowers_sunflower_1: 'Yellow Sunflower', flowers_sunflower_2: 'Orange Sunflower', flowers_sunflower_wild: 'Wild Sunflower',
    flowers_cosmos_1: 'Pink Cosmos', flowers_cosmos_2: 'Red Cosmos', flowers_cosmos_wild: 'Wild Cosmos',
    flowers_hyacinth_1: 'Blue Hyacinth', flowers_hyacinth_2: 'Pink Hyacinth', flowers_hyacinth_wild: 'Wild Hyacinth',
    flowers_mum_1: 'Yellow Mum', flowers_mum_2: 'Red Mum', flowers_mum_wild: 'Wild Mum',
    flowers_windflower_1: 'Blue Windflower', flowers_windflower_2: 'Red Windflower', flowers_windflower_wild: 'Wild Windflower',
    flowers_lavender_1: 'Purple Lavender', flowers_lavender_2: 'Pink Lavender', flowers_lavender_wild: 'Wild Lavender',
    flowers_bellflower_1: 'Blue Bellflower', flowers_bellflower_2: 'Purple Bellflower', flowers_bellflower_wild: 'Wild Bellflower',
    flowers_orchid_1: 'Orchid Cutting', flowers_orchid_2: 'Pink Orchid', flowers_orchid_wild: 'Wild Orchid',
    flowers_poppy_1: 'Orange Poppy', flowers_poppy_2: 'Red Poppy', flowers_poppy_wild: 'Wild Poppy',
    flowers_lotus_1: 'Yellow Lotus', flowers_lotus_2: 'Pink Lotus', flowers_lotus_wild: 'Wild Lotus',
    flowers_gracidea_1: 'Gracidea Cutting', flowers_gracidea_2: 'Pink Gracidea', flowers_gracidea_wild: 'Wild Gracidea',
    // Crop beds (doc 58 §4.2): a garden bed that grows an item.
    crop_bed_reviver: 'Reviver Seed Bed',
};

/** The Crafting Table (doc 53 §3.2): the one station no recipe makes. */
export const CRAFTING_TABLE_ID = 'crafting_table';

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
        ...naming(id),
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

/**
 * The rest of a bed of one of the art order's twelve new breeds (2026-11-18),
 * a still `prop()` on
 * the species' base strip (`Flower_<Species>_Base.None`), five 32×32 stage
 * frames the garden draws one at a time (`FLOWER_STRIP_FRAMES`), never a
 * sway. A 32 px frame is two cells, as on the 32 px sway strips
 * (`flowers_town_1`), and every frame stands on pixel row 28, three empty
 * rows above the frame's bottom edge (measured on the delivered PNGs), so
 * `feet` is 3. A `shopWeight` above 0 is a `shop` species' bed on the
 * Wares roll; every other bed is reached through its species' `firstSeed`,
 * most of them on the garden shelf's rotation.
 * The row stays a `prop('<id>', '<sheet>', …)` call with its `itemTexture`
 * spelled out, which is the shape `scripts/audit-item-assets.ts` reads.
 */
function stageStripBed(stock: Pick<FurnitureRow, 'shopWeight' | 'tint' | 'itemTexture' | 'retired'>): FurnitureRow {
    return {
        footprint: { w: 2, h: 2 },
        feet: 3,
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        ...stock,
    };
}

const FURNITURE_LIST: readonly FurnitureDef[] = [
    // ─── the six real props (doc 22 §8) ───
    prop('sign', 'Sign.None', {
        footprint: { w: 1, h: 1 },
        feet: 3.5,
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
        emissive: { color: 0xff9a3c, radius: 30, lift: 0.4, flicker: true },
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
        feet: 5.5,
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
        feet: 8,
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
        feet: 1.5,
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
        feet: 8,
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
    // be. `shopWeight: 0` — nobody sells weeds. Its verb is `pull` (v2), not
    // `water`, because watering weeds is not a mechanic: pulling clears the
    // cell and pays Plant Fiber (`GardenService.pullWeeds`).
    //
    // Art: the dump has no weed sheet; `Weeds_Patch.None` is the PixelLab
    // patch of 2026-10-04.
    prop('weeds', 'Weeds_Patch.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'pull',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0x6b7a42,
        itemTexture: 'Stick_White.None',
    }),

    // WEEDS_CLOVER is the same patch with a four-leaf clover in it (v2,
    // 2026-11-18): neglect sprouts one instead of plain weeds with
    // `BALANCE.gardenV2.weeds.luckyCloverChance`, and pulling it pays a Lucky
    // Clover. Its own art, so a player can see which patch is worth pulling.
    // The same `pull` verb as the plain patch.
    // Art: `Weeds_Clover.None`, PixelLab, a 32×32 frame drawn at half size on
    // one cell like the weeds beside it; it stands three px above the frame's
    // bottom edge.
    prop('weeds_clover', 'Weeds_Clover.None', {
        art: { w: 16, h: 16 },
        feet: 1.5,
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'pull',
        outdoors: true,
        category: 'plants',
        size: 'decor',
        source: 'wares',
        shopWeight: 0,
        tint: 0x5f8a3a,
        itemTexture: 'Stick_White.None',
    }),

    // The first five species' WILD variants: doc 31 §2.1's "a full species set unlocks the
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
        feet: 5.5,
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
        feet: 8,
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

    // ─── the twelve new breeds (art order §1, 2026-11-18) ───
    // `flower-species.config.ts` names each row's species and seed stock; the
    // stand-in fill is the colour that stock blooms (the Wild row's, its
    // hybrid). Only the rose and the lavender are on the Wares roll.
    prop('flowers_rose_1', 'Flower_Rose_Base.None', stageStripBed({ shopWeight: 3, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_rose_2', 'Flower_Rose_Base.None', stageStripBed({ shopWeight: 3, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_rose_wild', 'Flower_Rose_Base.None', stageStripBed({ shopWeight: 0, tint: 0x5a86e0, itemTexture: 'Seed_Blue.None' })),
    prop('flowers_sunflower_1', 'Flower_Sunflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf0d24a, itemTexture: 'Seed_Yellow.None' })),
    prop('flowers_sunflower_2', 'Flower_Sunflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0xe8873a, itemTexture: 'Seed_Red.None' })),
    prop('flowers_sunflower_wild', 'Flower_Sunflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0xd8503c, itemTexture: 'Seed_Red.None' })),
    prop('flowers_cosmos_1', 'Flower_Cosmos_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_cosmos_2', 'Flower_Cosmos_Base.None', stageStripBed({ shopWeight: 0, tint: 0xd8503c, itemTexture: 'Seed_Red.None' })),
    prop('flowers_cosmos_wild', 'Flower_Cosmos_Base.None', stageStripBed({ shopWeight: 0, tint: 0x4a4459, itemTexture: 'Seed_DarkBlue.None' })),
    prop('flowers_hyacinth_1', 'Flower_Hyacinth_Base.None', stageStripBed({ shopWeight: 0, tint: 0x5a86e0, itemTexture: 'Seed_Blue.None' })),
    prop('flowers_hyacinth_2', 'Flower_Hyacinth_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_hyacinth_wild', 'Flower_Hyacinth_Base.None', stageStripBed({ shopWeight: 0, tint: 0x9a5fc4, itemTexture: 'Seed_DarkBlue.None' })),
    prop('flowers_mum_1', 'Flower_Mum_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf0d24a, itemTexture: 'Seed_Yellow.None' })),
    prop('flowers_mum_2', 'Flower_Mum_Base.None', stageStripBed({ shopWeight: 0, tint: 0xd8503c, itemTexture: 'Seed_Red.None' })),
    prop('flowers_mum_wild', 'Flower_Mum_Base.None', stageStripBed({ shopWeight: 0, tint: 0x6fbf5a, itemTexture: 'Seed_Green.None' })),
    prop('flowers_windflower_1', 'Flower_Windflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0x5a86e0, itemTexture: 'Seed_Blue.None' })),
    prop('flowers_windflower_2', 'Flower_Windflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0xd8503c, itemTexture: 'Seed_Red.None' })),
    prop('flowers_windflower_wild', 'Flower_Windflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0x9a5fc4, itemTexture: 'Seed_DarkBlue.None' })),
    prop('flowers_lavender_1', 'Flower_Lavender_Base.None', stageStripBed({ shopWeight: 3, tint: 0x9a5fc4, itemTexture: 'Seed_DarkBlue.None' })),
    prop('flowers_lavender_2', 'Flower_Lavender_Base.None', stageStripBed({ shopWeight: 3, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_lavender_wild', 'Flower_Lavender_Base.None', stageStripBed({ shopWeight: 0, tint: 0x5a86e0, itemTexture: 'Seed_Blue.None' })),
    prop('flowers_bellflower_1', 'Flower_Bellflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0x5a86e0, itemTexture: 'Seed_Blue.None' })),
    prop('flowers_bellflower_2', 'Flower_Bellflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0x9a5fc4, itemTexture: 'Seed_DarkBlue.None' })),
    prop('flowers_bellflower_wild', 'Flower_Bellflower_Base.None', stageStripBed({ shopWeight: 0, tint: 0xffd76b, itemTexture: 'Seed_Yellow.None' })),
    prop('flowers_orchid_1', 'Flower_Orchid_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_orchid_2', 'Flower_Orchid_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_orchid_wild', 'Flower_Orchid_Base.None', stageStripBed({ shopWeight: 0, tint: 0x4a4459, itemTexture: 'Seed_DarkBlue.None' })),
    prop('flowers_poppy_1', 'Flower_Poppy_Base.None', stageStripBed({ shopWeight: 0, tint: 0xe8873a, itemTexture: 'Seed_Red.None' })),
    prop('flowers_poppy_2', 'Flower_Poppy_Base.None', stageStripBed({ shopWeight: 0, tint: 0xd8503c, itemTexture: 'Seed_Red.None' })),
    prop('flowers_poppy_wild', 'Flower_Poppy_Base.None', stageStripBed({ shopWeight: 0, tint: 0x5a86e0, itemTexture: 'Seed_Blue.None' })),
    prop('flowers_lotus_1', 'Flower_Lotus_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf0d24a, itemTexture: 'Seed_Yellow.None' })),
    prop('flowers_lotus_2', 'Flower_Lotus_Base.None', stageStripBed({ shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_lotus_wild', 'Flower_Lotus_Base.None', stageStripBed({ shopWeight: 0, tint: 0xffd76b, itemTexture: 'Seed_Yellow.None' })),
    prop('flowers_gracidea_1', 'Flower_Gracidea_Base.None', stageStripBed({ retired: true, shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_gracidea_2', 'Flower_Gracidea_Base.None', stageStripBed({ retired: true, shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),
    prop('flowers_gracidea_wild', 'Flower_Gracidea_Base.None', stageStripBed({ retired: true, shopWeight: 0, tint: 0xf09ac0, itemTexture: 'Seed_Red.None' })),

    // ─── crop beds (doc 58 §4.2, item 4) ───
    //
    // A garden bed that grows an ITEM: `CROPS` (crops.config.ts) names the
    // crop from the row, and `garden.ts` grows it on the flower's own state
    // and day roll. Yard-only — a Reviver Seed is grown outdoors — and never
    // stocked or dropped: a recipe at the Crafting Table is the one way in
    // (H58-G3), because this is the row that pays a combat item.
    prop('crop_bed_reviver', 'Crop_Reviver.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        interact: 'water',
        outdoors: true,
        yardOnly: true,
        category: 'plants',
        // The 210-Poké medium resale band covers 182 Poké of inputs; geometry stays 1×1.
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8a6a3a,
        art: { w: 16, h: 16 },
        // Measured feet offset is zero: the 24×24 PNG has no empty rows below the silhouette.
        itemTexture: 'Seed_Yellow.None',
    }),

    // ─── the dump's stills (doc 31 §4 D1) ───
    //
    // A footprint is the sheet's own frame size divided by the 16px cell
    // `interior-set.ts` draws a footprint at, ties rounded DOWN.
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
    // ─── core catalogue (doc 22 §8) ───
    prop('bed', 'Bed_Wood.None', {
        // Blanket only: no pillow/headboard or upright footboard in the floor face.
        floorTop: { x: 6, y: 24, w: 36, h: 12 },
        // S opaque box: x=12..55, y=14..67 on a 68px canvas.
        // Fit its 44px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_bed', art: { w: 49.5, h: 49.5 }, frames: ['S', 'W', 'N', 'E'] },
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
        boxTop: 20.5,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 7,
        tint: 0xa9793f,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('chair_wood', 'Chair_Wood.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        turnaround: { sheet: 'Turn4_chair_wood_oct8', art: { w: 36, h: 36 }, frames: ['S', 'E', 'N', 'W'] },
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
    prop('bookshelf', 'Bookshelf_Small_Front.None', {
        art: { w: 17, h: 33 },
        footprint: { w: 1, h: 1 },
        boxTop: 1.5,
        layer: 'object',
        rotations: 4,
        interact: 'read',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x7c5230,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('rug_long', 'Rug_Long_Flat.None', {
        art: { w: 48, h: 14 },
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
        perch: true,
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xffe0a0, radius: 20, lift: 0.65 },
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
    prop('crate', 'Crate_Wood_Front.None', {
        boxTop: 5.5,
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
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
    // Doc 42 §6's animated stove: a 48² strip whose firebox flickers, drawn
    // at 2/3 on its two-cell base with the chimney a cell above it (k = 2).
    prop('bench', 'Bench_Wood.None', {
        // S opaque box: x=9..58, y=31..67 on a 68px canvas.
        // Fit its 50px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_bench', art: { w: 43.5, h: 43.5 }, frames: ['S', 'W', 'N', 'E'] },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        outdoors: true,
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 6,
        tint: 0x92794f,
        itemTexture: 'Stick_White.None',
    }),
    prop('mailbox', 'Mailbox_Wood_Front.None', {
        // Side-on, its door to the left, as its model's.
        facing: 'W',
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
        // On a yard table too (owner playtest 2026-11-20: the driftwood table and its candle, out in the yard).
        outdoors: true,
        emissive: { color: 0xffcf7a, radius: 10, lift: 0.85, flicker: true },
        category: 'tables',
        size: 'small',
        source: 'loot',
        shopWeight: 9,
        floorLoot: true,
        lootWeight: 1,
        tint: 0xffe08a,
        itemTexture: 'Orb_Yellow.None',
    }),
    // PixelLab art (2026-11-18), widened to the 2×2 footprint it covers.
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

    // ─── feature prizes (doc 22 §5.2) ───
    prop('lantern_paper', 'Lantern_Paper.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xff9050, radius: 20, lift: 0.5, flicker: true },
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
        emissive: { color: 0xffc46a, radius: 18, lift: 0.55, flicker: true },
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

    // ─── the Crafting Table (doc 53 §4) ───
    // A `station` row declares no `interact`; the station IS the verb.
    prop(CRAFTING_TABLE_ID, 'Crafting_Table_Front.None', {
        art: { w: 32, h: 18 },
        footprint: { w: 2, h: 1 },
        boxTop: 8,
        layer: 'object',
        rotations: 4,
        outdoors: true,
        station: 'table',
        category: 'workshop',
        size: 'medium',
        source: 'wares',
        shopWeight: 0,
        tint: 0x9a6a3a,
        itemTexture: 'Tool_Hammer.None',
    }),
];

/** Every piece that can stand somewhere: the garden's, and what the game itself stands. */
export const FURNITURE_REGISTRY: Record<string, FurnitureDef> = Object.fromEntries(
    FURNITURE_LIST.map(f => [f.id, f]),
);

/** A piece that can stand somewhere; none of the old furniture that is only a name by now (`getFurniturePiece`). */
export function getFurnitureDef(id: string): FurnitureDef | undefined {
    return FURNITURE_REGISTRY[id];
}

/** Any piece a save can hold, the old furniture (`furniture-old-rows.config.ts`) with it. */
export function getFurniturePiece(id: string): FurniturePiece | undefined {
    return FURNITURE_REGISTRY[id] ?? OLD_FURNITURE_ROWS[id];
}

/**
 * All of them. In the order dungeon floors draw their loot by
 * (`floorLootPool`), so the Cushion is before the Candle as it always was:
 * moved, every seeded floor would change (`GENERATOR_VERSION`).
 */
export const FURNITURE_PIECES: readonly FurniturePiece[] = (() => {
    const { cushion, ...old } = OLD_FURNITURE_ROWS;
    return [...FURNITURE_LIST.flatMap(piece => (piece.id === 'candle' ? [cushion, piece] : [piece])), ...Object.values(old)];
})();

/**
 * How this piece's strip plays, or undefined for the still props (doc 30
 * §3.2). The `baseTexture` IS the manifest key, so one lookup answers both
 * "is this animated" and "at what rate" — there is no second table to keep
 * in step, and the frame count still comes from the manifest at load time.
 */
export function furnitureAnimation(def: FurnitureDef): AnimatedObject | undefined {
    return def.animated ? animatedObject(def.baseTexture) : undefined;
}

/** Buy/sell price for a piece, from its size band (doc 22 §9). */
export function furniturePrice(def: Pick<FurnitureDef, 'size'>): { buy: number; sell: number } {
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
