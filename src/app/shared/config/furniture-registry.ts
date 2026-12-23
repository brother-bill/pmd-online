import { ObjectFrameType } from '../types/dungeon-object-types';
import type { ObjectConfig } from '../types/dungeon-object-types';
import { animatedObject, type AnimatedObject } from './animated-objects.config';
import { BALANCE } from './balance.config';
import type { RoomEffects } from './room-effects.config';
import type { CraftStationId } from './craft-recipes.config';
import type { IndefiniteArticle } from '../lib/items/indefinite-item';
import type { Compass } from '../lib/home-layout/facing';
import { artPreviewBox } from '../lib/graphics/art-preview';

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
 *
 * `workshop` is the crafting stations and the Tool Rack (doc 53 §2.3, §4).
 * The Crafting Table is the one piece of it Kecleon sells; the rest are
 * crafted, and the shelf's other rows are tools, materials and scrolls.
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

export interface FurnitureDef extends ObjectConfig {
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
     * derived from its first letter. Set from `ARTICLES` below, and becomes
     * the ItemDef's `article`.
     */
    article?: IndefiniteArticle;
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
    /**
     * Display px of EMPTY space below the contact line in the PNG (doc 56
     * §1.2, ticket #1583). The sprite drops by this much, so the drawn feet
     * land on the footprint's bottom edge instead of floating above it on
     * the frame's padding. The shadow stays on the contact line. Not for a
     * wall piece: it hangs, and has no feet. The number comes from the
     * projection audit's `fix-anchor` verdict, never from a guess.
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
     * `object`; only a placement says where one stands. Set from `PERCH_ROWS`
     * below, never by hand on a row.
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
    size: FurnitureSize;
    /** Which Wares shelf stocks it (doc 31 §4 D1) — a shop tab, not a layer. */
    category: FurnitureCategory;
    source: FurnitureSource;
    /** Sold and found nowhere any more; a placed or owned one still works (`ItemDef.retired`). */
    retired?: true;
    /** Relative chance in the Wares daily rotation; 0 = never stocked. */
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
     * No art yet: render a labelled footprint primitive in this colour.
     * No registry row sets it since `floor_tiles` got its art (2026-11-18);
     * the readers keep honouring it, and the placeholder-art ledger
     * (`audit:placeholders`, the F3 gallery) still counts any row that does.
     */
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
    /**
     * Stand-in fill for when the art is not on screen: the 2D footprint box
     * and the 3D card while the sheet is missing or has not loaded, and the
     * editor palette's swatch when its image 404s. Never laid over the art.
     */
    tint: number;
    /** Bag icon — an existing CDN `item/` sprite until furniture icons land. */
    itemTexture: string;
}

/**
 * The labels below that are plural, which no first letter can tell. Every
 * other label takes the article its spelling gives (`derivedArticle`), and
 * `indefinite-item.spec.ts` fails on a plural-looking label missing here.
 */
const ARTICLES: Partial<Record<string, IndefiniteArticle>> = {
    floor_tiles: 'some', logs_stacked: 'some', flowers_town_1: 'some', flowers_town_2: 'some',
    flowers_tropical_1: 'some', flowers_tropical_3: 'some', flowers_tropical_5: 'some',
    weeds: 'some', weeds_clover: 'some', craft_barrel_of_wood: 'a', extra_crates: 'some',
    extra_fireplace_tools: 'some', toys_blocks: 'some', burrow_curtains: 'some',
    ember_drapes: 'some', ember_photo_frames: 'some',
    // "Cosmos" is singular as well as plural: a cosmos.
    flowers_cosmos_1: 'a', flowers_cosmos_2: 'a', flowers_cosmos_wild: 'a',
};

/**
 * The rows that may stand on a host's top as well as on the floor (#4859,
 * `FurnitureDef.perch`). The owner's rule (Q5): by default, 1×1 decor or
 * small object rows with a model that are not seating, garden pieces or
 * stations. Read that way, and also leaving out a row with a walk-up verb
 * and a row that is itself a host: dolls, trophies, globes, plush and toys,
 * table lamps, vases and small pots, and the little things a top is for (a
 * cocoa, a present, a basket). `furniture-registry.spec.ts` holds every row
 * here to that rule.
 */
const PERCH_ROWS: ReadonlySet<string> = new Set([
    // Dolls and plush.
    'doll_bulbasaur', 'doll_charmander', 'doll_squirtle', 'doll_eevee', 'doll_jigglypuff', 'doll_togepi',
    'doll_psyduck', 'doll_mudkip', 'toys_plush',
    // Trophies.
    'trophy_bronze', 'trophy_silver', 'trophy_gold', 'trophy_diamond', 'trophy_master',
    // Globes, toys and ornaments.
    'explorer_globe', 'extra_globe_blue', 'toys_blocks', 'toys_train', 'festival_daruma', 'bath_rubber_duck',
    // Table lamps and candlesticks.
    'lamp', 'glass_lamp', 'beach_shell_lamp', 'cottage_acorn_lamp', 'pokeball_lamp', 'tech_lava_lamp',
    'spooky_ghost_lamp', 'spooky_candelabra',
    // Vases and small pots.
    'clay_vase', 'extra_succulent', 'cafe_herb_pot',
    // The little things a top is for.
    'winter_cocoa', 'winter_present', 'woven_basket', 'cottage_honey_pot', 'berry_basket_blue',
    'berry_basket_red', 'spooky_pumpkin',
]);

/** The ids `PERCH_ROWS` names, for the spec that holds each to the owner's rule. */
export const PERCH_ROW_IDS: readonly string[] = [...PERCH_ROWS];

/** The label and, when it has one, the declared article of a row. */
function naming(id: string): Pick<FurnitureDef, 'label' | 'article'> {
    const article = ARTICLES[id];
    return { label: LABELS[id] ?? id, ...(article && { article }) };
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
    // The 2026-10-04 collection (docs/art/new-furniture-2026-10-04.json):
    // fifteen themed sets, a shelf of extras and twenty-one large pieces.
    // The JSON's `tent` id was taken by the original six, so its tent is
    // `tent_camping`.
    arcade_cabinet: 'Arcade Cabinet', bathtub: 'Clawfoot Tub', bed_double: 'Double Bed',
    bookcase_wide: 'Wide Bookcase', bunk_bed: 'Bunk Bed', campfire_set: 'Stone Campfire',
    desk_study: 'Study Desk', dining_table: 'Dining Table', dresser: 'Dresser',
    fireplace: 'Fireplace', fountain_stone: 'Stone Fountain', hammock: 'Hammock',
    hot_spring: 'Hot Spring', kitchen_counter: 'Kitchen Counter', kotatsu: 'Kotatsu',
    market_stall: 'Market Stall', piano_upright: 'Upright Piano',
    picnic_blanket: 'Picnic Blanket', sofa_cozy: 'Cozy Sofa', tent_camping: 'Camping Tent',
    wardrobe_closet: 'Wardrobe',
    beach_ball: 'Beach Ball', beach_lifebuoy: 'Lifebuoy', beach_sandcastle: 'Sandcastle',
    beach_shell_lamp: 'Seashell Lamp', beach_surfboard: 'Surfboard',
    beach_tiki_torch: 'Tiki Torch',
    cafe_bread_basket: 'Bread Basket', cafe_cake_stand: 'Cake Stand',
    cafe_coffee_machine: 'Coffee Machine', cafe_cup_stack: 'Cup Stack',
    cafe_herb_pot: 'Herb Pot', cafe_menu_board: 'Menu Board',
    cottage_acorn_lamp: 'Acorn Lamp', cottage_birdhouse: 'Birdhouse',
    cottage_fern: 'Basket Fern', cottage_honey_pot: 'Honey Pot',
    cottage_log_stool: 'Log Stool', cottage_mushroom_stool: 'Mushroom Stool',
    craft_barrel_of_wood: 'Barrel of Sticks',
    crystal_cluster: 'Crystal Cluster', crystal_geode: 'Geode',
    crystal_glow_shroom: 'Glow Mushroom', crystal_lamp: 'Crystal Lamp',
    crystal_stool: 'Gem Stool', crystal_vase: 'Amethyst Vase',
    explorer_bag: 'Explorer Bag', explorer_compass: 'Brass Compass',
    explorer_globe: 'Globe', explorer_map: 'Treasure Map', explorer_poster: 'Wanted Poster',
    explorer_scrolls: 'Scroll Basket',
    extra_armchair_leather: 'Upholstered Armchair', extra_bookcase_tall: 'Tall Bookcase',
    extra_crates: 'Stacked Crates', extra_desk_writing: 'Writing Desk',
    extra_dresser_small: 'Small Dresser', extra_fireplace_small: 'Small Fireplace',
    extra_fireplace_tools: 'Fireplace Tools', extra_globe_blue: 'Blue Globe',
    extra_grandfather_clock: 'Grandfather Clock',
    extra_grandfather_clock_2: 'Dark Grandfather Clock', extra_mirror_gold: 'Gold Mirror',
    extra_rug_rolled: 'Rolled Rug', extra_side_table_lamp: 'Side Table Lamp',
    extra_succulent: 'Succulent', extra_teapot: 'Silver Teapot',
    extra_wardrobe_small: 'Small Wardrobe',
    festival_daruma: 'Daruma Doll', festival_drum: 'Taiko Drum', festival_fan: 'Paper Fan',
    festival_koi_flag: 'Koi Streamer', festival_lantern_stand: 'Lantern Stand',
    festival_wind_chime: 'Wind Chime',
    garden_beehive: 'Beehive', garden_bird_bath: 'Bird Bath',
    garden_lantern_post: 'Lamp Post', garden_scarecrow: 'Scarecrow',
    garden_sunflower: 'Potted Sunflower', garden_wheelbarrow: 'Wheelbarrow',
    music_drum: 'Snare Drum', music_gramophone: 'Gramophone',
    music_guitar: 'Acoustic Guitar', music_harp: 'Golden Harp', music_stand: 'Music Stand',
    music_violin: 'Violin',
    pokeball_bin: 'Poké Ball Bin', pokeball_clock: 'Poké Ball Clock',
    pokeball_cushion: 'Poké Ball Cushion', pokeball_lamp: 'Poké Ball Lamp',
    pokeball_shelf: 'Poké Ball Shelf', pokeball_stool: 'Poké Ball Stool',
    spooky_candelabra: 'Candelabra', spooky_cauldron: 'Bubbling Cauldron',
    spooky_crystal_ball: 'Crystal Ball', spooky_ghost_lamp: 'Ghost Lamp',
    spooky_gravestone: 'Gravestone', spooky_pumpkin: "Jack-o'-Lantern",
    tech_console: 'Game Console', tech_lava_lamp: 'Lava Lamp', tech_pc: 'PC Terminal',
    tech_radio: 'Old Radio', tech_speaker: 'Tall Speaker', tech_tv: 'Retro TV',
    toys_ball_pit: 'Ball Tub', toys_blocks: 'Toy Blocks', toys_kite: 'Diamond Kite',
    toys_plush: 'Mouse Plush', toys_rocking_horse: 'Rocking Horse', toys_train: 'Toy Train',
    wall_calendar: 'Wall Calendar', wall_guild_tapestry: 'Guild Tapestry',
    wall_mirror: 'Oval Mirror', wall_plant_shelf: 'Plant Shelf',
    wall_star_chart: 'Star Chart', wall_wreath: 'Leafy Wreath',
    winter_candy_cane: 'Giant Candy Cane', winter_cocoa: 'Hot Cocoa',
    winter_pine: 'Snowy Pine', winter_present: 'Wrapped Present', winter_snowman: 'Snowman',
    winter_stocking: 'Holiday Stocking',
    // The 2026-10-04 second batch (docs/art/new-furniture-2026-10-04-b.json).
    doll_bulbasaur: 'Bulbasaur Doll', doll_charmander: 'Charmander Doll',
    doll_squirtle: 'Squirtle Doll', doll_eevee: 'Eevee Doll', doll_jigglypuff: 'Jigglypuff Doll',
    doll_togepi: 'Togepi Doll', doll_psyduck: 'Psyduck Doll', doll_mudkip: 'Mudkip Doll',
    bath_sink: 'Bathroom Sink', bath_towel_rack: 'Towel Rack', bath_rubber_duck: 'Rubber Duck',
    bath_toilet: 'Toilet', kitchen_stove_small: 'Small Stove', kitchen_microwave: 'Microwave',
    kitchen_fridge: 'Fridge', snorlax_beanbag: 'Snorlax Beanbag', pool_table: 'Pool Table',
    bed_canopy: 'Canopy Bed',
    // The crafting stations and the Tool Rack (doc 53 §4.2, §10), on the
    // `ownedBy` art in docs/art/new-furniture-2026-10-04.json.
    crafting_table: 'Crafting Table', anvil: 'Anvil', spinning_wheel: 'Spinning Wheel',
    loom: 'Loom', sewing_machine: 'Sewing Machine', potters_wheel: "Potter's Wheel",
    tool_rack: 'Tool Rack',
    // What the stations make (doc 53 §10): craft-only pieces, on the
    // `craftedForDoc53` art in docs/art/new-furniture-2026-10-04-b.json.
    rustic_stool: 'Rustic Stool', plank_shelf: 'Plank Shelf', plank_table: 'Plank Table',
    woven_basket: 'Woven Basket', twig_wreath: 'Twig Wreath', fiber_mat: 'Fiber Mat',
    iron_lantern: 'Iron Lantern', glass_lamp: 'Glass Lamp', clay_vase: 'Clay Vase',
    clay_planter: 'Clay Planter', yarn_cushion: 'Yarn Cushion',
    patchwork_quilt_bed: 'Patchwork Bed', cloth_banner: 'Cloth Banner',
    // Crafting v2 (doc 53 §15): the art order's pieces, the starter tents,
    // the juice press and the signal tile.
    statue_wigglytuff: 'Wigglytuff Statue', statue_chatot: 'Chatot Statue',
    statue_pikachu: 'Pikachu Statue', statue_piplup: 'Piplup Statue', statue_riolu: 'Riolu Statue',
    statue_chikorita: 'Chikorita Statue', statue_cyndaquil: 'Cyndaquil Statue',
    statue_totodile: 'Totodile Statue', statue_eevee: 'Eevee Statue', statue_lugia: 'Lugia Statue',
    statue_jirachi: 'Jirachi Statue', statue_manaphy: 'Manaphy Statue',
    statue_groudon: 'Groudon Statue', kangaskhan_rock: 'Kangaskhan Rock',
    wonder_tile_plinth: 'Wonder Tile Plinth', trophy_bronze: 'Bronze Trophy',
    trophy_silver: 'Silver Trophy', trophy_gold: 'Gold Trophy', trophy_diamond: 'Diamond Trophy',
    trophy_master: 'Master Trophy', guild_lantern: 'Guild Lantern',
    treasure_chest_deluxe: 'Deluxe Treasure Chest', kecleon_wares_crate: 'Kecleon Crate',
    chimecho_bell_stand: 'Chimecho Bell Stand', expedition_map_wall: 'Expedition Map',
    outlaw_board: 'Outlaw Board', apple_display: 'Apple Crate', gummi_jar_shelf: 'Gummi Jar Shelf',
    spinda_juice_bar: 'Juice Bar', dojo_dummy: 'Training Dummy',
    pelipper_post_box: 'Pelipper Post Box', guild_banner_wigglytuff: 'Guild Banner',
    explorer_campfire_set: 'Explorer Campfire', tent_bulbasaur: 'Bulbasaur Tent',
    tent_charmander: 'Charmander Tent', tent_chikorita: 'Chikorita Tent',
    tent_chimchar: 'Chimchar Tent', tent_cyndaquil: 'Cyndaquil Tent', tent_mudkip: 'Mudkip Tent',
    tent_phanpy: 'Phanpy Tent', tent_pikachu: 'Pikachu Tent', tent_piplup: 'Piplup Tent',
    tent_riolu: 'Riolu Tent', tent_shinx: 'Shinx Tent', tent_squirtle: 'Squirtle Tent',
    tent_torchic: 'Torchic Tent', tent_totodile: 'Totodile Tent', tent_treecko: 'Treecko Tent',
    tent_turtwig: 'Turtwig Tent', cafe_juice_press: 'Juice Press', tile_signal: 'Signal Tile',
    // The diaries (doc 30 A6).
    diary_green: 'Green Diary', diary_purple: 'Purple Diary',
    // Flower craft pieces (2026-11-18, docs/art/orders/2026-11-18-flower-craft-art.md):
    // two looks of each, made from picked blooms.
    bouquet_vase: 'Vase Bouquet', bouquet_wrapped: 'Wrapped Bouquet',
    wreath_flower: 'Flower Wreath', wreath_ribbon: 'Ribbon Wreath',
    // Hearthside Kitchen (docs/art/furniture-sets-2026-11/art-order/hearth.json).
    hearth_chimney_hood: 'Chimney Hood', hearth_sink: 'Kitchen Sink',
    hearth_counter_drawers: 'Drawer Module', hearth_counter_corner: 'Corner Module',
    hearth_work_table: 'Work Table', hearth_cupboard: 'Kitchen Cupboard',
    hearth_wall_cabinet: 'Wall Cabinet', hearth_spice_shelf: 'Spice Shelf',
    hearth_pot_rack: 'Pot Rack', hearth_chair: 'Kitchen Chair',
    hearth_hanging_lamp: 'Hanging Lamp', hearth_rag_rug: 'Rag Rug',
    hearth_cutting_board: 'Cutting Board', hearth_crock_set: 'Crock Set',
    // Brookstone Washroom (docs/art/furniture-sets-2026-11/art-order/brook.json).
    brook_tub_screen: 'Tub Screen', brook_water_heater: 'Water Heater',
    brook_stone_stool: 'Stone Stool', brook_linen_cupboard: 'Linen Cupboard',
    brook_bench: 'Bath Bench', brook_wall_shelf: 'Wall Shelf',
    brook_frosted_window: 'Frosted Window', brook_sconce: 'Globe Sconce',
    brook_bath_mat: 'Bath Mat', brook_soap_dish: 'Soap Dish',
    // Chartroom Study (docs/art/furniture-sets-2026-11/art-order/chart.json).
    chart_captain_chair: "Captain's Chair", chart_map_table: 'Map Table',
    chart_map_chest: 'Map Chest', chart_bookcase_corner: 'Corner Bookcase',
    chart_ship_lantern: "Ship's Lantern", chart_compass_rug: 'Compass Rug',
    chart_spyglass: 'Spyglass', chart_inkstand: 'Inkstand',
    // Snug Burrow (docs/art/furniture-sets-2026-11/art-order/burrow.json).
    burrow_nightstand: 'Nightstand', burrow_bed_bench: 'Foot Bench',
    burrow_headboard_shelf: 'Headboard Shelf', burrow_peg_rail: 'Peg Rail',
    burrow_chair: 'Bedroom Chair', burrow_floor_cushion: 'Quilted Cushion',
    burrow_wall_sconce: 'Wall Sconce', burrow_curtains: 'Curtains',
    burrow_bedside_clock: 'Bedside Clock', burrow_book_stack: 'Book Stack',
    // Emberglow Parlor (docs/art/furniture-sets-2026-11/art-order/ember.json).
    ember_chimney_breast: 'Chimney Breast', ember_log_hoop: 'Log Hoop',
    ember_side_table: 'Side Table', ember_floor_cushion: 'Tufted Cushion',
    ember_piano_bench: 'Piano Bench', ember_floor_lamp: 'Floor Lamp',
    ember_sconce: 'Candle Sconce', ember_drapes: 'Drapes',
    ember_photo_frames: 'Photo Frames',
};

/** A starter tent's stand-in fill: its species' color. */
const STARTER_TENT_TINT: Readonly<Record<string, number>> = {
    bulbasaur: 0x6ab08a,
    charmander: 0xe8884a,
    chikorita: 0x9ad06a,
    chimchar: 0xe0904a,
    cyndaquil: 0x4a5a7a,
    mudkip: 0x5a9ad8,
    phanpy: 0x8ab0d0,
    pikachu: 0xf0d040,
    piplup: 0x4a7ac8,
    riolu: 0x4a7ab0,
    shinx: 0x4a8ad0,
    squirtle: 0x6ab0d8,
    torchic: 0xf0904a,
    totodile: 0x4a9ad0,
    treecko: 0x5aa05a,
    turtwig: 0x7a9a4a,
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
    | 'perch'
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
        ...(PERCH_ROWS.has(id) ? { perch: true as const } : {}),
        ...previewArt(id),
    };
}

/** The art reset's preview box (`art-preview.ts`; dev or debugHooks only): new art box, no turnaround. */
function previewArt(id: string): Partial<FurnitureDef> {
    const art = artPreviewBox(id);
    return art ? { art: { w: art.w, h: art.h }, turnaround: undefined } : {};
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
    prop('chest', 'Chest.None', {
        footprint: { w: 1, h: 1 },
        feet: 3,
        boxTop: 8,
        layer: 'object',
        rotations: 4,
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
        feet: 8.5,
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
        // Round: its two views read the same either way, so `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn2_stump_table', art: { w: 85.5, h: 85.5 }, frames: ['S', 'W'] },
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
        // Round: its two views read the same either way, so `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn2_stump_table_indoors', art: { w: 75.5, h: 75.5 }, frames: ['S', 'W'] },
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
    prop('logs_small', 'Logs_Small_Front.None', {
        art: { w: 16, h: 16 },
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
        feet: 7,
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
        feet: 1.5,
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
        art: { w: 64, h: 64 },
        footprint: { w: 4, h: 3 },
        feet: 21.5,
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
        art: { w: 64, h: 64 },
        footprint: { w: 4, h: 3 },
        feet: 16,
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
        art: { w: 64, h: 64 },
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
    // Doc 58 §2.6: footprints may grow now that saved layouts reconcile on
    // load. These statues occupy the two cells their unchanged 32² art covers;
    // rejected saved placements return to home storage in save order.
    prop('statue_guild', 'Statue_Guild.None', {
        footprint: { w: 2, h: 1 },
        art: { w: 32, h: 32 },
        feet: 3,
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
        footprint: { w: 2, h: 1 },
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
        footprint: { w: 2, h: 1 },
        art: { w: 32, h: 32 },
        feet: 3,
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
    prop('chair_soft', 'Chair_Soft.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        turnaround: { sheet: 'Turn4_chair_soft_oct8', art: { w: 23.5, h: 23.5 }, frames: ['S', 'E', 'N', 'W'] },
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
        boxTop: 13.5,
        layer: 'object',
        rotations: 4,
        category: 'tables',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0x5a5a62,
        itemTexture: 'Stone_Black.None',
    }),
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
    prop('floor_tiles', 'Floor_Tiles.None', {
        art: { w: 32, h: 32 },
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
    // Perspective redraw 2026-10-19: candidate 04 hand-edited (top widened between the trophies, cabinet
    // widened at each door) so it is a box at the stage camera. docs/art/perspective-redraw-2026-10.md.
    prop('trophy_shelf', 'Shelf_Trophy_Front.None', {
        boxTop: 12,
        art: { w: 32, h: 20 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 3,
        category: 'storage',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0xc9a227,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('chess_table', 'Table_Chess_Front.None', {
        art: { w: 32, h: 28 },
        footprint: { w: 2, h: 1 },
        boxTop: 14,
        layer: 'object',
        rotations: 4,
        table: 'chess',
        category: 'tables',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x504a44,
        itemTexture: 'Stone_Black.None',
    }),
    prop('card_table', 'Table_Cards_Front.None', {
        art: { w: 32, h: 25 },
        footprint: { w: 2, h: 1 },
        boxTop: 20.5,
        layer: 'object',
        rotations: 4,
        // Concentration is the yard's card game; `cards` named no game at all.
        table: 'concentration',
        category: 'tables',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x3f6b4f,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('gummi_table', 'Table_Gummi_Front.None', {
        art: { w: 32, h: 29 },
        footprint: { w: 2, h: 1 },
        boxTop: 16,
        layer: 'object',
        rotations: 4,
        table: 'gummi-drop',
        category: 'tables',
        size: 'large',
        source: 'prize',
        shopWeight: 0,
        tint: 0x8a5fb8,
        itemTexture: 'Gummi_Gold.None',
    }),
    // Perspective redraw 2026-10-19: candidate 01 hand-edited (widened by single columns through the water
    // and at each door and stile) so it is a box at the stage camera. docs/art/perspective-redraw-2026-10.md.
    prop('aquarium', 'Aquarium_Front.None', {
        boxTop: 16.5,
        art: { w: 32, h: 28 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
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
    prop('driftwood_table', 'Table_Driftwood_Deep.None', {
        // Selected S opaque box: x=10..57, y=28..67 on a 68px canvas.
        // Fit its 48px visible width to 32 display px, rounded to half px.
        // Front and back alike, ends alike: `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn4_driftwood_table_V2', art: { w: 45.5, h: 45.5 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 32, h: 34 },
        footprint: { w: 2, h: 2 },
        boxTop: 24.5,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        // A beach piece: it stands in the yard as well as a room (owner playtest 2026-11-20).
        outdoors: true,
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

    // ─── the 2026-10-04 collection (docs/art/new-furniture-2026-10-04.json) ───
    //
    // 122 pieces of PixelLab art styled from our own objects, the owner's
    // "things to collect" batch: fifteen themed sets, a shelf of extras and
    // the large pieces the catalogue had no row for. Every sheet is authored
    // on the 24px grid and drawn at 2/3 (`art` is the JSON's, exact), so the
    // footprint WIDTH is the sheet's (24px = one cell, 48px = two) and the
    // depth is a decision: one row for anything seen from the front (a
    // bookcase, a piano, a stall), the art's own height in cells for
    // anything that lies on the ground (a bed, a blanket, a hot spring).
    // Pieces wider than they are deep take one rotation, because a declared
    // `art` does not turn with the footprint; a square piece takes two (a
    // mirror). Small tabletop things are `surface` rows and the desks,
    // counters and dressers they stand on carry `surfaceSlots`.
    //
    // A row listed in docs/art/front-redraw-2026-10-06.json draws its
    // front-on redraw instead (doc 56 §1): `<Asset>_Front.None`, or a
    // deeper square picture for the two 2×2 pieces that turn. Its `art` is
    // that sheet's 2/3 to the nearest px, and a footprint there may have
    // shrunk to the cells the new art covers, never grown.
    // large pieces
    prop('arcade_cabinet', 'Arcade_Cabinet_Front.None', {
        art: { w: 16, h: 34 },
        footprint: { w: 1, h: 1 },
        boxTop: 1.5,
        layer: 'object',
        rotations: 4,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0x4a5ac8,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('bathtub', 'Bathtub_Front.None', {
        // S opaque box: x=6..61, y=32..67 on a 68px canvas.
        // Fit its 56px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_bathtub', art: { w: 39, h: 39 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 32, h: 18 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0xe8eef2,
        itemTexture: 'Orb_White.None',
    }),
    prop('bed_double', 'Bed_Double_Front.None', {
        // S opaque box: x=12..54, y=5..67 on a 68px canvas.
        // Fit its 43px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_bed_double', art: { w: 50.5, h: 50.5 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 32, h: 45 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x4f7fc8,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('bookcase_wide', 'Bookcase_Wide.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        boxTop: 4.5,
        layer: 'object',
        rotations: 4,
        interact: 'read',
        category: 'storage',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0x7c5230,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('bunk_bed', 'Bunk_Bed_Front.None', {
        // S opaque box: x=13..53, y=19..67 on a 68px canvas.
        // Fit its 41px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_bunk_bed', art: { w: 53, h: 53 }, frames: ['S', 'E', 'N', 'W'] },
        art: { w: 32, h: 33 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0xa9793f,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('campfire_set', 'Campfire_Set.None', {
        art: { w: 32, h: 22 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xff9a3c, radius: 34, lift: 0.6, flicker: true },
        category: 'outdoor',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xe07a34,
        itemTexture: 'Stone_Red.None',
    }),
    // Perspective redraw 2026-10-19: candidate 07 hand-edited (desktop and base widened at plain columns;
    // book, lamp and pedestal intact) so it is a box at the stage camera. docs/art/perspective-redraw-2026-10.md.
    prop('desk_study', 'Desk_Study_Front.None', {
        boxTop: 7.5,
        art: { w: 32, h: 24 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x9d7040,
        itemTexture: 'Disc_Blue.None',
    }),
    // Perspective redraw 2026-10-16: candidate 00 hand-edited (runner ends on the top, apron repainted,
    // widened to fill 44/48 px) so it is a box at the stage camera. docs/art/perspective-redraw-2026-10.md.
    prop('dining_table', 'Dining_Table_V2.None', {
        boxTop: 10,
        art: { w: 32, h: 19 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xa9793f,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('dresser', 'Dresser_Front.None', {
        art: { w: 32, h: 25 },
        footprint: { w: 2, h: 1 },
        boxTop: 6,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        interact: 'chest',
        category: 'storage',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0x9a6a3f,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('fireplace', 'Fireplace.None', {
        art: { w: 32, h: 16 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xff9a3c, radius: 30, lift: 0.35, flicker: true },
        category: 'tables',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x8a8a92,
        itemTexture: 'Stone_Red.None',
    }),
    prop('fountain_stone', 'Fountain_Stone.None', {
        art: { w: 32, h: 24 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x9ab0c0,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('hammock', 'Hammock.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        // Its two ends are alike: `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn2_hammock_oct8', art: { w: 42.5, h: 42.5 }, frames: ['S', 'W'] },
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        outdoors: true,
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd8c08a,
        itemTexture: 'Scarf_Green.None',
    }),
    prop('hot_spring', 'Hot_Spring.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        outdoors: true,
        category: 'outdoor',
        size: 'large',
        source: 'wares',
        shopWeight: 1,
        tint: 0x7fc0d0,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('kitchen_counter', 'Kitchen_Counter_Front.None', {
        art: { w: 32, h: 21 },
        footprint: { w: 2, h: 1 },
        boxTop: 10.5,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xc0b8a8,
        itemTexture: 'Stone_White.None',
    }),
    prop('kotatsu', 'Kotatsu.None', {
        // Grounded S/E repair; N/W use the existing mirrored turnaround handling.
        // Keep the accepted 42.5px draw geometry and saved 2x1 footprint.
        // Its sides are alike: `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn2_kotatsu_grounded_oct8', art: { w: 42.5, h: 42.5 }, frames: ['S', 'W'] },
        art: { w: 32, h: 20 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        interact: 'sit',
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xc85a4a,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('market_stall', 'Market_Stall.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        surfaceSlots: 2,
        outdoors: true,
        category: 'outdoor',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0xd85a5a,
        itemTexture: 'Berry_Oran.None',
    }),
    prop('piano_upright', 'Piano_Upright_Front.None', {
        art: { w: 32, h: 28 },
        footprint: { w: 2, h: 1 },
        boxTop: 4,
        layer: 'object',
        rotations: 4,
        category: 'statues',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x6a4a30,
        itemTexture: 'Stone_Black.None',
    }),
    prop('picnic_blanket', 'Picnic_Blanket.None', {
        art: { w: 32, h: 22 },
        footprint: { w: 2, h: 2 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        outdoors: true,
        category: 'rugs',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xd04a4a,
        itemTexture: 'Bow_Fuschia.None',
    }),
    prop('sofa_cozy', 'Sofa_Cozy_Front.None', {
        // S opaque box: x=6..60, y=33..67 on a 68px canvas.
        // Fit its 55px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_sofa_cozy', art: { w: 39.5, h: 39.5 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 32, h: 16 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0xc04a4a,
        itemTexture: 'Band_Pink.None',
    }),
    prop('tent_camping', 'Tent_Camping_Tall.None', {
        art: { w: 32, h: 35 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 2,
        interact: 'sleep',
        outdoors: true,
        category: 'outdoor',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0xe0863a,
        itemTexture: 'Scarf_Green.None',
    }),
    prop('wardrobe_closet', 'Wardrobe_Closet_Front.None', {
        art: { w: 32, h: 40 },
        footprint: { w: 2, h: 1 },
        boxTop: 2.5,
        layer: 'object',
        rotations: 4,
        interact: 'chest',
        category: 'storage',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x8a5a34,
        itemTexture: 'Rock_Brown.None',
    }),
    // Beach
    prop('beach_ball', 'Beach_Ball.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xe85a5a,
        itemTexture: 'Orb_Red.None',
    }),
    prop('beach_lifebuoy', 'Beach_Lifebuoy.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe8d8d0,
        itemTexture: 'Orb_Red.None',
    }),
    prop('beach_sandcastle', 'Beach_Sandcastle.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe0c890,
        itemTexture: 'Stone_Brown.None',
    }),
    prop('beach_shell_lamp', 'Beach_Shell_Lamp.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xffe4c0, radius: 18, lift: 0.65 },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xf0d0c0,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('beach_surfboard', 'Beach_Surfboard.None', {
        art: { w: 16, h: 28 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'outdoor',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x5aa0e0,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    prop('beach_tiki_torch', 'Beach_Tiki_Torch.None', {
        art: { w: 16, h: 28 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xffa040, radius: 24, lift: 0.85, flicker: true },
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xc8a050,
        itemTexture: 'Stone_Red.None',
    }),
    // Café
    prop('cafe_bread_basket', 'Cafe_Bread_Basket.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xd0a060,
        itemTexture: 'Berry_Sitrus.None',
    }),
    prop('cafe_cake_stand', 'Cafe_Cake_Stand.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xf0c0d0,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('cafe_coffee_machine', 'Cafe_Coffee_Machine_Front.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x8a8a92,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('cafe_cup_stack', 'Cafe_Cup_Stack.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xf0ece0,
        itemTexture: 'Medicine_Green.None',
    }),
    prop('cafe_herb_pot', 'Cafe_Herb_Pot.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0x5fa84f,
        itemTexture: 'Seed_Green.None',
    }),
    prop('cafe_menu_board', 'Cafe_Menu_Board_Front.None', {
        art: { w: 16, h: 27 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'read',
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x404a44,
        itemTexture: 'Stick_White.None',
    }),
    // Cottage
    prop('cottage_acorn_lamp', 'Cottage_Acorn_Lamp.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xffd07a, radius: 18, lift: 0.3 },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xb07a40,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('cottage_birdhouse', 'Cottage_Birdhouse_Front.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xa07a4a,
        itemTexture: 'Stick_White.None',
    }),
    prop('cottage_fern', 'Cottage_Fern_Front.None', {
        art: { w: 19, h: 28 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0x4f9d4f,
        itemTexture: 'Seed_Green.None',
    }),
    prop('cottage_honey_pot', 'Cottage_Honey_Pot.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xe0a83a,
        itemTexture: 'Berry_Sitrus.None',
    }),
    prop('cottage_log_stool', 'Cottage_Log_Stool_Front.None', {
        art: { w: 19, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        outdoors: true,
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0x9d7040,
        itemTexture: 'Stick_White.None',
    }),
    prop('cottage_mushroom_stool', 'Cottage_Mushroom_Stool.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        outdoors: true,
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04a3a,
        itemTexture: 'Seed_Red.None',
    }),
    // Craft
    // The set's other six pieces are crafting STATIONS (doc 53) and land with
    // the crafting ticket; this barrel is the one that is only decor.
    prop('craft_barrel_of_wood', 'Craft_Barrel_Of_Wood.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x8c6236,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    // Crystal
    prop('crystal_cluster', 'Crystal_Cluster.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xe07fb8,
        itemTexture: 'Rock_Purple.None',
    }),
    prop('crystal_geode', 'Crystal_Geode.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x8a5fc4,
        itemTexture: 'Rock_Purple.None',
    }),
    prop('crystal_glow_shroom', 'Crystal_Glow_Shroom.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0x6fe8f0, radius: 14, lift: 0.5 },
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x4fd0d8,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('crystal_lamp', 'Crystal_Lamp.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        emissive: { color: 0x7ec8ff, radius: 12, lift: 0.45 },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x6fa8e8,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('crystal_stool', 'Crystal_Stool.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x9a6ad0,
        itemTexture: 'Orb_Purple.None',
    }),
    prop('crystal_vase', 'Crystal_Vase.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x9a5fc4,
        itemTexture: 'Orb_Purple.None',
    }),
    // Explorer
    prop('explorer_bag', 'Explorer_Bag.None', {
        art: { w: 16, h: 26 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x9a6a3f,
        itemTexture: 'Band_Tan.None',
    }),
    prop('explorer_compass', 'Explorer_Compass.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xc9a24a,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('explorer_globe', 'Explorer_Globe.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x5f9f6f,
        itemTexture: 'Orb_Green.None',
    }),
    prop('explorer_map', 'Explorer_Map.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd8c08a,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('explorer_poster', 'Explorer_Poster.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe0d0a8,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('explorer_scrolls', 'Explorer_Scrolls.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'read',
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd8c8a0,
        itemTexture: 'Disc_Blue.None',
    }),
    // extras
    prop('extra_armchair_leather', 'Extra_Armchair_Leather.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        turnaround: { sheet: 'Turn4_extra_armchair_leather_oct8', art: { w: 27, h: 27 }, frames: ['S', 'E', 'N', 'W'] },
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x7a4a2a,
        itemTexture: 'Band_Tan.None',
    }),
    prop('extra_bookcase_tall', 'Extra_Bookcase_Tall.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        // Its top holds small decor (#4859); the shelves inside are art, not slots.
        surfaceSlots: 1,
        interact: 'read',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x6f4a2a,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('extra_crates', 'Extra_Crates_Front.None', {
        boxTop: 10,
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xa07a4a,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('extra_desk_writing', 'Extra_Desk_Writing.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        boxTop: 10,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x8a5a34,
        itemTexture: 'Stick_White.None',
    }),
    prop('extra_dresser_small', 'Extra_Dresser_Small_Front.None', {
        boxTop: 6,
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x9a6a3f,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('extra_fireplace_small', 'Extra_Fireplace_Small_Front.None', {
        boxTop: 8,
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0x8a8a92,
        itemTexture: 'Stone_Red.None',
    }),
    prop('extra_fireplace_tools', 'Extra_Fireplace_Tools.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x5a5a62,
        itemTexture: 'Stone_Black.None',
    }),
    prop('extra_globe_blue', 'Extra_Globe_Blue.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x4f7fc8,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('extra_grandfather_clock', 'Extra_Grandfather_Clock.None', {
        art: { w: 16, h: 26 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x8a5a34,
        itemTexture: 'Orb_White.None',
    }),
    prop('extra_grandfather_clock_2', 'Extra_Grandfather_Clock_2.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x4a3424,
        itemTexture: 'Stone_Black.None',
    }),
    prop('extra_mirror_gold', 'Extra_Mirror_Gold.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd8b64a,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('extra_rug_rolled', 'Extra_Rug_Rolled_Front.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'rugs',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xc0553f,
        itemTexture: 'Bow_Fuschia.None',
    }),
    prop('extra_side_table_lamp', 'Extra_Side_Table_Lamp.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xffe0a0, radius: 20, lift: 0.8 },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xffd76a,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('extra_succulent', 'Extra_Succulent.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 8,
        tint: 0x7fb88f,
        itemTexture: 'Seed_Green.None',
    }),
    prop('extra_teapot', 'Extra_Teapot.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xc8c8d0,
        itemTexture: 'Medicine_Green.None',
    }),
    prop('extra_wardrobe_small', 'Extra_Wardrobe_Small.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x8a5a34,
        itemTexture: 'Rock_Brown.None',
    }),
    // Festival
    prop('festival_daruma', 'Festival_Daruma.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04a3a,
        itemTexture: 'Orb_Red.None',
    }),
    prop('festival_drum', 'Festival_Drum.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xa0603a,
        itemTexture: 'Band_Tan.None',
    }),
    prop('festival_fan', 'Festival_Fan.None', {
        art: { w: 16, h: 12 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe8a0a0,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('festival_koi_flag', 'Festival_Koi_Flag.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x5a86e0,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('festival_lantern_stand', 'Festival_Lantern_Stand.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xffc46a, radius: 22, lift: 0.5, flicker: true },
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xe8c87a,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('festival_wind_chime', 'Festival_Wind_Chime.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x9fd0e8,
        itemTexture: 'Bow_Silver.None',
    }),
    // Garden
    prop('garden_beehive', 'Garden_Beehive_Front.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd8a24a,
        itemTexture: 'Berry_Sitrus.None',
    }),
    prop('garden_bird_bath', 'Garden_Bird_Bath.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa8a8a0,
        itemTexture: 'Rock_Purple.None',
    }),
    prop('garden_lantern_post', 'Garden_Lantern_Post.None', {
        art: { w: 16, h: 26 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xffd890, radius: 26, lift: 0.68 },
        category: 'outdoor',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x404448,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('garden_scarecrow', 'Garden_Scarecrow.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xc8a050,
        itemTexture: 'Stick_White.None',
    }),
    prop('garden_sunflower', 'Garden_Sunflower.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 7,
        tint: 0xf0c83a,
        itemTexture: 'Seed_Yellow.None',
    }),
    prop('garden_wheelbarrow', 'Garden_Wheelbarrow_Front.None', {
        // Side-on, its wheel to the left, as its model's.
        facing: 'W',
        art: { w: 20, h: 19 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x9a7b4f,
        itemTexture: 'Stick_DarkBlue.None',
    }),
    // Music
    prop('music_drum', 'Music_Drum.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd05a4a,
        itemTexture: 'Band_Tan.None',
    }),
    prop('music_gramophone', 'Music_Gramophone.None', {
        // Its horn opens to the left, as its model's.
        facing: 'W',
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xc9a227,
        itemTexture: 'Gummi_Gold_2.None',
    }),
    prop('music_guitar', 'Music_Guitar.None', {
        art: { w: 16, h: 26 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xb07a40,
        itemTexture: 'Band_Tan.None',
    }),
    prop('music_harp', 'Music_Harp.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xd8b64a,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('music_stand', 'Music_Stand.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x404448,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('music_violin', 'Music_Violin.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0x9a5a2a,
        itemTexture: 'Band_Tan.None',
    }),
    // Poké Ball
    prop('pokeball_bin', 'Pokeball_Bin.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04040,
        itemTexture: 'Orb_Red.None',
    }),
    prop('pokeball_clock', 'Pokeball_Clock.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd04040,
        itemTexture: 'Orb_Red.None',
    }),
    prop('pokeball_cushion', 'Pokeball_Cushion.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04040,
        itemTexture: 'Orb_Red.None',
    }),
    prop('pokeball_lamp', 'Pokeball_Lamp.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xfff0d8, radius: 18, lift: 0.8 },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xd04040,
        itemTexture: 'Orb_Red.None',
    }),
    prop('pokeball_shelf', 'Pokeball_Shelf_Front.None', {
        art: { w: 19, h: 23 },
        footprint: { w: 1, h: 1 },
        boxTop: 4,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xd04040,
        itemTexture: 'Orb_Red.None',
    }),
    prop('pokeball_stool', 'Pokeball_Stool.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04040,
        itemTexture: 'Orb_Red.None',
    }),
    // Spooky
    // Seasonal by calendar since #4598: api-time's Wares stock keeps every
    // piece named in pmd-contracts' `WARES_SEASONS` out of the everyday roll
    // and puts the whole set on the shelf inside its window (the Spooky set
    // in October, the Winter set in December).
    prop('spooky_candelabra', 'Spooky_Candelabra.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x404448,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('spooky_cauldron', 'Spooky_Cauldron.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xff8a3c, radius: 12, lift: 0.12, flicker: true },
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x3a3a42,
        itemTexture: 'Medicine_Green.None',
    }),
    prop('spooky_crystal_ball', 'Spooky_Crystal_Ball.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xa87fd0,
        itemTexture: 'Orb_Purple.None',
    }),
    prop('spooky_ghost_lamp', 'Spooky_Ghost_Lamp.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xb07cff, radius: 16, lift: 0.55, flicker: true },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x8a5fc4,
        itemTexture: 'Orb_Purple.None',
    }),
    prop('spooky_gravestone', 'Spooky_Gravestone.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 4,
        tint: 0x9a9a92,
        itemTexture: 'Stone_White.None',
    }),
    prop('spooky_pumpkin', 'Spooky_Pumpkin.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe0862f,
        itemTexture: 'Orb_Yellow.None',
    }),
    // Tech
    prop('tech_console', 'Tech_Console.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x6f6f78,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('tech_lava_lamp', 'Tech_Lava_Lamp.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xff7a3c, radius: 16, lift: 0.6 },
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xe0862f,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('tech_pc', 'Tech_PC.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0x5f9fd0,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('tech_radio', 'Tech_Radio_Front.None', {
        art: { w: 19, h: 17 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x9a6a3f,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('tech_speaker', 'Tech_Speaker_Front.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x3a3a42,
        itemTexture: 'Stone_Black.None',
    }),
    prop('tech_tv', 'Tech_TV_Front.None', {
        art: { w: 17, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x8a7a68,
        itemTexture: 'Disc_Blue.None',
    }),
    // Toys
    prop('toys_ball_pit', 'Toys_Ball_Pit_Front.None', {
        art: { w: 20, h: 19 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x5ab0e0,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('toys_blocks', 'Toys_Blocks.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xe8c84a,
        itemTexture: 'Orb_Green.None',
    }),
    prop('toys_kite', 'Toys_Kite.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xe85a5a,
        itemTexture: 'Scarf_Pink.None',
    }),
    prop('toys_plush', 'Toys_Plush.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xf0d040,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('toys_rocking_horse', 'Toys_Rocking_Horse.None', {
        // Side-on, head to the left, as its model's.
        facing: 'W',
        // Published batch-2 strip; S opaque width matches the original display width.
        // Frame 0 is head-on; the rot-0 picture is side-on, head left (`facing: 'W'`).
        turnaround: { sheet: 'Turn4_toys_rocking_horse_oct8', art: { w: 31, h: 31 }, frames: ['S', 'E', 'N', 'W'] },
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xb07a40,
        itemTexture: 'Band_Tan.None',
    }),
    prop('toys_train', 'Toys_Train_Front.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04a3a,
        itemTexture: 'Orb_Red.None',
    }),
    // Wall
    prop('wall_calendar', 'Wall_Calendar.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xf0ece0,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('wall_guild_tapestry', 'Wall_Guild_Tapestry.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x4a6ab0,
        itemTexture: 'Scarf_Green.None',
    }),
    prop('wall_mirror', 'Wall_Mirror.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 5,
        tint: 0x9fc8e8,
        itemTexture: 'Bow_Silver.None',
    }),
    prop('wall_plant_shelf', 'Wall_Plant_Shelf.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x5fa84f,
        itemTexture: 'Seed_Green.None',
    }),
    prop('wall_star_chart', 'Wall_Star_Chart.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x2a3a6a,
        itemTexture: 'Specs_DarkBlue.None',
    }),
    prop('wall_wreath', 'Wall_Wreath.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0x3f8f3f,
        itemTexture: 'Bow_Fuschia.None',
    }),
    // Winter
    // Always stocked for now; see the Spooky note above.
    prop('winter_candy_cane', 'Winter_Candy_Cane.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xe85a5a,
        itemTexture: 'Stick_White.None',
    }),
    prop('winter_cocoa', 'Winter_Cocoa.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x8a5a34,
        itemTexture: 'Medicine_Green.None',
    }),
    prop('winter_pine', 'Winter_Pine.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 2,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x3d7f5d,
        itemTexture: 'Seed_DarkBlue.None',
    }),
    // Perspective redraw 2026-10-16: the front-on candidate 00 as a card (the corner-on original read
    // wrong at every pitch; a box cut flattened the bow, so it stays a card).
    prop('winter_present', 'Winter_Present_Front.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xd04a5a,
        itemTexture: 'Bow_Pink.None',
    }),
    prop('winter_snowman', 'Winter_Snowman.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xf0f4f8,
        itemTexture: 'Stone_White.None',
    }),
    prop('winter_stocking', 'Winter_Stocking.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xd04a4a,
        itemTexture: 'Scarf_Pink.None',
    }),

    // ─── the 2026-10-04 second batch (docs/art/new-furniture-2026-10-04-b.json) ───
    //
    // Eighteen more, by the same rules as the collection above: the art is
    // the JSON's, exact, and the footprint width is the sheet's. The dolls
    // are PMD's classic collectible, one cell each on the statues shelf. The
    // towel rack is a rail with no legs, so it hangs on the wall; the fridge
    // opens the storage chest the way the dressers and wardrobes do. The
    // doc 53 crafted pieces listed beside them belong to the crafting ticket.
    // Doll
    prop('doll_bulbasaur', 'Doll_Bulbasaur.None', {
        // Side-on, head to the left: its model is turned to match (`FURNITURE_3D_FIT_ROWS`).
        facing: 'W',
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x6ab08a,
        itemTexture: 'Seed_Green.None',
    }),
    prop('doll_charmander', 'Doll_Charmander.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xe8884a,
        itemTexture: 'Orb_Red.None',
    }),
    prop('doll_squirtle', 'Doll_Squirtle.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x6ab0d8,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('doll_eevee', 'Doll_Eevee.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xb88a5a,
        itemTexture: 'Band_Tan.None',
    }),
    prop('doll_jigglypuff', 'Doll_Jigglypuff.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xf0a8c0,
        itemTexture: 'Bow_Pink.None',
    }),
    prop('doll_togepi', 'Doll_Togepi.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xf0ece0,
        itemTexture: 'Orb_White.None',
    }),
    prop('doll_psyduck', 'Doll_Psyduck.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xf0d060,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('doll_mudkip', 'Doll_Mudkip.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x5a9ad8,
        itemTexture: 'Disc_Blue.None',
    }),
    // Bath
    prop('bath_sink', 'Bath_Sink_Front.None', {
        boxTop: 10.5,
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xe8eef2,
        itemTexture: 'Orb_White.None',
    }),
    prop('bath_towel_rack', 'Bath_Towel_Rack.None', {
        art: { w: 16, h: 12 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xe8e0d0,
        itemTexture: 'Stick_White.None',
    }),
    prop('bath_rubber_duck', 'Bath_Rubber_Duck.None', {
        // Side-on, beak to the left, as its model's.
        facing: 'W',
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'wares',
        shopWeight: 6,
        tint: 0xf0d040,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('bath_toilet', 'Bath_Toilet.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        turnaround: { sheet: 'Turn4_bath_toilet_oct8', art: { w: 36, h: 36 }, frames: ['S', 'E', 'N', 'W'] },
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xf0f4f8,
        itemTexture: 'Stone_White.None',
    }),
    // Kitchen
    prop('kitchen_stove_small', 'Kitchen_Stove_Small.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x5a5a62,
        itemTexture: 'Stone_Black.None',
    }),
    prop('kitchen_microwave', 'Kitchen_Microwave_Front.None', {
        boxTop: 12,
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xc8c8d0,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('kitchen_fridge', 'Kitchen_Fridge_Front.None', {
        art: { w: 16, h: 37 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 3,
        tint: 0xe8eef2,
        itemTexture: 'Orb_White.None',
    }),
    // large pieces
    prop('snorlax_beanbag', 'Snorlax_Beanbag.None', {
        // S opaque box: x=10..56, y=20..67 on a 68px canvas.
        // Fit its 47px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_snorlax_beanbag', art: { w: 46.5, h: 46.5 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 32, h: 30 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x3f6a7a,
        itemTexture: 'Orb_Blue.None',
    }),
    prop('pool_table', 'Pool_Table.None', {
        art: { w: 32, h: 20 },
        footprint: { w: 2, h: 1 },
        boxTop: 17.5,
        layer: 'object',
        rotations: 4,
        category: 'tables',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0x3f8a4f,
        itemTexture: 'Orb_Green.None',
    }),
    prop('bed_canopy', 'Bed_Canopy_Front.None', {
        // S opaque box: x=17..50, y=0..67 on a 68px canvas.
        // Fit its 34px visible width to 32 display px; zero empty feet.
        turnaround: { sheet: 'Turn4_bed_canopy', art: { w: 64, h: 64 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 32, h: 55 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        category: 'seating',
        size: 'large',
        source: 'wares',
        shopWeight: 2,
        tint: 0xf0a8c0,
        itemTexture: 'Scarf_Pink.None',
    }),

    // ─── crafting stations (doc 53 §4) ───
    // Real art from the start: the sheets went live on the CDN on 2026-10-04
    // (the `ownedBy` rows of new-furniture-2026-10-04.json), so none of them
    // was ever a labelled placeholder. A `station` row declares no `interact`;
    // the station IS the verb. `shopWeight: 0` on every row keeps them out of
    // the Wares daily roll: every station is a fixed row on the workshop shelf
    // (doc 53 §2.3, `WORKSHOP_STATIONS`), the five a recipe also makes
    // included, so a learned recipe is never stuck for want of its station.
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
    prop('anvil', 'Craft_Anvil.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        // Frame 1 points the horn away (facing W); facing E is that view mirrored, a stand-in (no horn-first view).
        turnaround: { sheet: 'Turn2_anvil_oct8', art: { w: 21.5, h: 21.5 }, frames: ['S', 'W'] },
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        outdoors: true,
        station: 'anvil',
        category: 'workshop',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0x5a5a62,
        itemTexture: 'Tool_Tongs.None',
    }),
    prop('spinning_wheel', 'Craft_Spinning_Wheel.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        turnaround: { sheet: 'Turn4_spinning_wheel_oct8', art: { w: 19.5, h: 19.5 }, frames: ['S', 'E', 'N', 'W'] },
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        station: 'spinning',
        category: 'workshop',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xb08a5a,
        itemTexture: 'Mat_Wool.None',
    }),
    prop('loom', 'Loom_Front.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        turnaround: { sheet: 'Turn4_loom_oct8', art: { w: 54.5, h: 54.5 }, frames: ['S', 'E', 'N', 'W'] },
        art: { w: 32, h: 33 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        station: 'loom',
        category: 'workshop',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa07848,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('sewing_machine', 'Craft_Sewing_Machine_Front.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        // Its two end views are drawn alike: `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn4_sewing_machine_oct8', art: { w: 19.5, h: 19.5 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        station: 'sewing',
        category: 'workshop',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0x3a3a42,
        itemTexture: 'Tool_Needle.None',
    }),
    prop('potters_wheel', 'Craft_Potters_Wheel.None', {
        // Published batch-2 strip; S opaque width matches the original display width.
        // The model reads the same all round: `frames` keeps the order it always drew.
        turnaround: { sheet: 'Turn4_potters_wheel_oct8', art: { w: 26.5, h: 26.5 }, frames: ['S', 'W', 'N', 'E'] },
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        outdoors: true,
        station: 'potter',
        category: 'workshop',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xb86a4a,
        itemTexture: 'Mat_Clay.None',
    }),
    // Decor, and only decor (doc 53 §4.2): it crafts nothing, so no
    // `station` and no verb.
    prop('tool_rack', 'Craft_Tool_Rack.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'workshop',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8c6236,
        itemTexture: 'Tool_Toolbox.None',
    }),
    // ─── crafted pieces (doc 53 §10) ───
    // What the stations make, and nothing sells: `source: 'craft'` and
    // `shopWeight: 0`, so neither the Wares roll nor the market ever offers
    // one (the owner's ruling, doc 53 §13 Q1). Real art from the start, the
    // `craftedForDoc53` sheets of new-furniture-2026-10-04-b.json, drawn at
    // 2/3 of their 24px-grid source. Each one's recipe is in
    // `craft-recipes.config.ts`.
    prop('rustic_stool', 'Crafted_Rustic_Stool.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        outdoors: true,
        category: 'seating',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9a6a3a,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('plank_shelf', 'Crafted_Plank_Shelf_Front.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        boxTop: 7.5,
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa9793f,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('plank_table', 'Crafted_Plank_Table_Front.None', {
        boxTop: 15.5,
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        outdoors: true,
        category: 'tables',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa9793f,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('woven_basket', 'Crafted_Woven_Basket.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0xc8a060,
        itemTexture: 'Mat_Fiber.None',
    }),
    prop('twig_wreath', 'Crafted_Twig_Wreath.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8c6236,
        itemTexture: 'Mat_Twigs.None',
    }),
    prop('fiber_mat', 'Crafted_Fiber_Mat.None', {
        art: { w: 16, h: 10 },
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        outdoors: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xc8b070,
        itemTexture: 'Mat_Fiber.None',
    }),
    prop('iron_lantern', 'Crafted_Iron_Lantern.None', {
        art: { w: 16, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xffc46a, radius: 22, lift: 0.35, flicker: true },
        category: 'outdoor',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x404448,
        itemTexture: 'Mat_Iron_Ingot.None',
    }),
    prop('glass_lamp', 'Crafted_Glass_Lamp.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        emissive: { color: 0xffe8a0, radius: 18, lift: 0.6 },
        category: 'tables',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xffe8a0,
        itemTexture: 'Mat_Glass.None',
    }),
    prop('clay_vase', 'Crafted_Clay_Vase.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'plants',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xb86a4a,
        itemTexture: 'Mat_Clay.None',
    }),
    prop('clay_planter', 'Crafted_Clay_Planter.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'outdoor',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xb86a4a,
        itemTexture: 'Mat_Clay.None',
    }),
    prop('yarn_cushion', 'Crafted_Yarn_Cushion.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd08fc0,
        itemTexture: 'Mat_Wool.None',
    }),
    prop('patchwork_quilt_bed', 'Crafted_Patchwork_Bed.None', {
        // S opaque box: x=13..53, y=13..67 on a 68px canvas.
        // Fit its 41px visible width to 32 display px; zero empty feet.
        // The strip starts on the foot end (facing W, the side-on picture being its front) and turns clockwise.
        turnaround: { sheet: 'Turn4_patchwork_quilt_bed', art: { w: 53, h: 53 }, frames: ['W', 'N', 'E', 'S'] },
        art: { w: 32, h: 22 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sleep',
        category: 'seating',
        size: 'large',
        source: 'craft',
        shopWeight: 0,
        tint: 0x6a9ad0,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('cloth_banner', 'Crafted_Cloth_Banner.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x6a9ad0,
        itemTexture: 'Mat_Cloth.None',
    }),

    // ─── crafting v2 (doc 53 §15, docs/art/orders/2026-11-18-crafting-art-order.md) ───
    // The art order's 32 pieces plus the extra Eevee statue, all PixelLab,
    // cropped to their content. Each is drawn near 2/3 of its source and
    // scaled into the footprint its width fits: up to 34px wide is one cell
    // at no more than 20px, wider is two, the Outlaw Board three. The base
    // row is the whole footprint, so a piece collides where it stands and
    // overhangs upward. Craft-only, like the doc 53 §10 pieces: each one's
    // recipe is in `craft-recipes.config.ts`.
    prop('statue_wigglytuff', 'Statue_Wigglytuff.None', {
        art: { w: 17, h: 27 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xf0b0c8,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_chatot', 'Statue_Chatot.None', {
        art: { w: 15, h: 25 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9a9a92,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_pikachu', 'Statue_Pikachu.None', {
        art: { w: 19, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa8a49a,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_piplup', 'Statue_Piplup.None', {
        art: { w: 15, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9aa4b0,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_riolu', 'Statue_Riolu.None', {
        art: { w: 16, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9a9aa8,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_chikorita', 'Statue_Chikorita.None', {
        art: { w: 15, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9aa89a,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_cyndaquil', 'Statue_Cyndaquil.None', {
        // Side-on, snout to the left: its model is turned to match (`FURNITURE_3D_FIT_ROWS`).
        facing: 'W',
        art: { w: 18, h: 21 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa89a8a,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_totodile', 'Statue_Totodile.None', {
        // Side-on, snout to the left: its model is turned to match (`FURNITURE_3D_FIT_ROWS`).
        facing: 'W',
        art: { w: 15, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9aa4b0,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_eevee', 'Statue_Eevee.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa8a092,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('statue_lugia', 'Statue_Lugia.None', {
        art: { w: 28, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe8eef2,
        itemTexture: 'Mat_Crystal.None',
    }),
    prop('statue_jirachi', 'Statue_Jirachi.None', {
        art: { w: 20, h: 21 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xfff0a0, radius: 16 },
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe8d878,
        itemTexture: 'Mat_Crystal.None',
    }),
    prop('statue_manaphy', 'Statue_Manaphy.None', {
        art: { w: 19, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8ab0c8,
        itemTexture: 'Mat_Shell.None',
    }),
    prop('statue_groudon', 'Statue_Groudon.None', {
        art: { w: 20, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa84a3a,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('kangaskhan_rock', 'Kangaskhan_Rock.None', {
        art: { w: 20, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        interact: 'storage',
        category: 'statues',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8a7a6a,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('wonder_tile_plinth', 'Wonder_Tile_Plinth.None', {
        art: { w: 19, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xb8a0ff, radius: 16 },
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa87fd0,
        itemTexture: 'Mat_Crystal.None',
    }),
    prop('trophy_bronze', 'Trophy_Bronze.None', {
        art: { w: 19, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xb8784a,
        itemTexture: 'Rank_Badge_Bronze.None',
    }),
    prop('trophy_silver', 'Trophy_Silver.None', {
        art: { w: 19, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xc8ccd4,
        itemTexture: 'Rank_Badge_Silver.None',
    }),
    prop('trophy_gold', 'Trophy_Gold.None', {
        art: { w: 20, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe8c050,
        itemTexture: 'Rank_Badge_Gold.None',
    }),
    prop('trophy_diamond', 'Trophy_Diamond.None', {
        art: { w: 19, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xb8e0f0,
        itemTexture: 'Rank_Badge_Diamond.None',
    }),
    prop('trophy_master', 'Trophy_Master.None', {
        art: { w: 20, h: 26 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd8a840,
        itemTexture: 'Rank_Badge_Master.None',
    }),
    prop('guild_lantern', 'Guild_Lantern.None', {
        art: { w: 13, h: 25 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xffc46a, radius: 22, lift: 0.75, flicker: true },
        category: 'outdoor',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xf0a8c0,
        itemTexture: 'Mat_Glass.None',
    }),
    prop('treasure_chest_deluxe', 'Treasure_Chest_Deluxe.None', {
        art: { w: 20, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xc84a3a,
        itemTexture: 'Mat_Gold_Nugget.None',
    }),
    prop('kecleon_wares_crate', 'Kecleon_Wares_Crate.None', {
        art: { w: 20, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x6ab04a,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('chimecho_bell_stand', 'Chimecho_Bell_Stand.None', {
        art: { w: 15, h: 24 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        interact: 'ring',
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8ab0d8,
        itemTexture: 'Mat_Copper_Ore.None',
    }),
    prop('expedition_map_wall', 'Expedition_Map_Wall.None', {
        art: { w: 28, h: 21 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        interact: 'read',
        readLines: [
            'story.home.interact.read-lines.expedition-map.0',
            'story.home.interact.read-lines.expedition-map.1',
            'story.home.interact.read-lines.expedition-map.2',
        ],
        category: 'wall-art',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe0d0a0,
        itemTexture: 'Mat_Paper.None',
    }),
    prop('outlaw_board', 'Outlaw_Board.None', {
        art: { w: 44, h: 41 },
        footprint: { w: 3, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'read',
        outdoors: true,
        category: 'outdoor',
        size: 'large',
        source: 'craft',
        shopWeight: 0,
        tint: 0x6a4a3a,
        itemTexture: 'Mat_Paper.None',
    }),
    prop('apple_display', 'Apple_Display.None', {
        art: { w: 20, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd84a3a,
        itemTexture: 'Apple_Red.None',
    }),
    prop('gummi_jar_shelf', 'Gummi_Jar_Shelf.None', {
        art: { w: 28, h: 24 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        // A shelf counts its top only (#4859): one slot a cell.
        surfaceSlots: 2,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x9ad0e0,
        itemTexture: 'Mat_Glass.None',
    }),
    prop('spinda_juice_bar', 'Spinda_Juice_Bar.None', {
        art: { w: 28, h: 29 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'tables',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd89a6a,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('dojo_dummy', 'Dojo_Dummy.None', {
        art: { w: 20, h: 23 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xc8a860,
        itemTexture: 'Mat_Fiber.None',
    }),
    prop('pelipper_post_box', 'Pelipper_Post_Box.None', {
        // Side-on, beak to the left: its model is turned to match (`FURNITURE_3D_FIT_ROWS`).
        facing: 'W',
        art: { w: 20, h: 21 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        interact: 'read',
        readLines: [
            'story.home.interact.read-lines.post-box.0',
            'story.home.interact.read-lines.post-box.1',
            'story.home.interact.read-lines.post-box.2',
        ],
        category: 'outdoor',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x4a7ac8,
        itemTexture: 'Mat_Dye.None',
    }),
    prop('guild_banner_wigglytuff', 'Guild_Banner_Wigglytuff.None', {
        art: { w: 20, h: 21 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xf0a8c0,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('explorer_campfire_set', 'Explorer_Campfire_Set.None', {
        art: { w: 28, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 1,
        outdoors: true,
        emissive: { color: 0xff9a3c, radius: 34, lift: 0.25, flicker: true },
        category: 'outdoor',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe07a34,
        itemTexture: 'Mat_Log.None',
    }),
    // The sixteen starter tents (live since the 2026-10-04 collection, no row
    // until crafting v2): one per starter, sewn at the machine. A 120px
    // canvas each, drawn at 64 like the Little House, so each is a yard
    // piece you can sleep in, the way the Wares tents are.
    ...(['bulbasaur', 'charmander', 'chikorita', 'chimchar', 'cyndaquil', 'mudkip', 'phanpy', 'pikachu', 'piplup', 'riolu', 'shinx', 'squirtle', 'torchic', 'totodile', 'treecko', 'turtwig'] as const).map(species =>
        prop(`tent_${species}`, `Tent_${species[0].toUpperCase()}${species.slice(1)}.None`, {
            art: { w: 64, h: 64 },
            footprint: { w: 4, h: 3 },
            layer: 'object',
            rotations: 1,
            interact: 'sleep',
            outdoors: true,
            yardOnly: true,
            category: 'outdoor',
            size: 'large',
            source: 'craft',
            shopWeight: 0,
            tint: STARTER_TENT_TINT[species],
            itemTexture: 'Mat_Cloth.None',
        }),
    ),
    // Spinda's juice press, a live sheet that pairs with the juice bar above.
    prop('cafe_juice_press', 'Cafe_Juice_Press.None', {
        art: { w: 16, h: 32 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe8a040,
        itemTexture: 'Mat_Glass.None',
    }),
    // The pulsing signal tile, beside the Wonder and Switch tiles (the floor
    // swatch and the Trigger trap draw the same strip).
    animatedProp('tile_signal', 'Tile_Signal.None', {
        footprint: { w: 1, h: 1 },
        layer: 'floor',
        rotations: 1,
        walkable: true,
        outdoors: true,
        size: 'decor',
        category: 'floor',
        source: 'craft',
        shopWeight: 0,
        tint: 0xe8d040,
        itemTexture: 'Orb_Yellow.None',
    }),
    // The diaries (doc 30 A6): a journal on a desk that opens the Team Log.
    // Each draws its OPENING strip, played by use (`AnimatedObject.onUse`):
    // shut at rest, opening as the log does and shutting as it closes, in
    // the 2D room and the 3D one alike. No `readLines`, so `read` opens the
    // Team Log, as the bookshelf does. A `surface` row, read at a desk: it
    // stands on a host's top only (a walk-up verb keeps a row off the perch
    // list, `PERCH_ROWS`), and the walker reaches it from beside the table.
    animatedProp('diary_green', 'Diary_Green_Opening.Flip', {
        footprint: { w: 1, h: 1 },
        feet: 2,
        layer: 'surface',
        liesFlat: true,
        rotations: 1,
        interact: 'read',
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 4,
        tint: 0x5a9a4a,
        itemTexture: 'Scarf_Green.None',
    }),
    animatedProp('diary_purple', 'Diary_Purple_Opening.Flip', {
        footprint: { w: 1, h: 1 },
        feet: 2,
        layer: 'surface',
        liesFlat: true,
        rotations: 1,
        interact: 'read',
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 4,
        tint: 0x8a5ab0,
        itemTexture: 'Orb_Purple.None',
    }),

    // ─── flower craft pieces (2026-11-18) ───
    // docs/art/orders/2026-11-18-flower-craft-art.md: a bouquet and a wreath in
    // two looks each, made from picked blooms (`bloom_<colour>`). There are
    // no variants in this table, so each look is its own row and recipe. All
    // four are PixelLab 32×32 frames drawn at half size on one cell. The
    // bouquets stand on a table, the wreaths hang on a wall. Craft-only.
    prop('bouquet_vase', 'Bouquet_Vase.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd8503c,
        itemTexture: 'Bouquet.None',
    }),
    prop('bouquet_wrapped', 'Bouquet_Wrapped.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xf0d24a,
        itemTexture: 'Bouquet.None',
    }),
    prop('wreath_flower', 'Wreath_Flower.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x5f8a3a,
        itemTexture: 'Flower_Wreath.None',
    }),
    prop('wreath_ribbon', 'Wreath_Ribbon.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xf09ac0,
        itemTexture: 'Flower_Wreath.None',
    }),

    // ─── Hearthside Kitchen (2026-11-24) ───
    // The approved set's fourteen NEW rows (docs/art/furniture-sets-2026-11,
    // art-order/hearth.json; the set is `hearth` in `FURNITURE_SETS`). Every
    // base module of the counter run (`kitchen_counter`, the sink, the
    // drawers, the corner and the work table) is 21 px to its River Stone
    // top, so any order of them reads as one counter; the wall cabinet and
    // the pot rack hang on one line above it. PixelLab sheets, Tripo models.
    prop('hearth_chimney_hood', 'Hearth_Chimney_Hood.None', {
        art: { w: 32, h: 34 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x857d77,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('hearth_sink', 'Hearth_Sink.None', {
        art: { w: 32, h: 24 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xa56240,
        itemTexture: 'Stone_White.None',
    }),
    prop('hearth_counter_drawers', 'Hearth_Counter_Drawers.None', {
        art: { w: 16, h: 21 },
        boxTop: 8,
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        interact: 'chest',
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('hearth_counter_corner', 'Hearth_Counter_Corner.None', {
        art: { w: 16, h: 21 },
        boxTop: 8,
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('hearth_work_table', 'Hearth_Work_Table.None', {
        art: { w: 32, h: 21 },
        boxTop: 10.5,
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        category: 'tables',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd49d66,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('hearth_cupboard', 'Hearth_Cupboard.None', {
        art: { w: 16, h: 34 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xa56240,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('hearth_wall_cabinet', 'Hearth_Wall_Cabinet.None', {
        art: { w: 32, h: 16 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('hearth_spice_shelf', 'Hearth_Spice_Shelf.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd49d66,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('hearth_pot_rack', 'Hearth_Pot_Rack.None', {
        art: { w: 32, h: 14 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x2c2829,
        itemTexture: 'Mat_Iron_Ingot.None',
    }),
    prop('hearth_chair', 'Hearth_Chair.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Scarf_Green.None',
    }),
    prop('hearth_hanging_lamp', 'Hearth_Hanging_Lamp.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        emissive: { color: 0xffcf7a, radius: 16, lift: 0.6, flicker: true },
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xebb061,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('hearth_rag_rug', 'Hearth_Rag_Rug.None', {
        art: { w: 48, h: 14 },
        footprint: { w: 3, h: 1 },
        layer: 'rug',
        rotations: 2,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x3f6548,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('hearth_cutting_board', 'Hearth_Cutting_Board.None', {
        art: { w: 16, h: 8 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd49d66,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('hearth_crock_set', 'Hearth_Crock_Set.None', {
        art: { w: 16, h: 12 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0x857d77,
        itemTexture: 'Mat_Clay.None',
    }),
    // ─── Brookstone Washroom (2026-11-24) ───
    // The approved set's ten NEW rows (docs/art/furniture-sets-2026-11,
    // art-order/brook.json; the set is `brook` in `FURNITURE_SETS`). Honey
    // Pine slats over River Stone feet, brass fittings: the tub screen is the
    // tub's length and stands flush behind it, the linen cupboard stands at
    // the sink cabinet's depth beside it, and the wall shelf hangs on the
    // mirror's top line. PixelLab sheets, Tripo models.
    prop('brook_tub_screen', 'Brook_Tub_Screen.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        category: 'statues',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd49d66,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('brook_water_heater', 'Brook_Water_Heater.None', {
        art: { w: 16, h: 30 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        emissive: { color: 0xff9a3c, radius: 14, lift: 0.2, flicker: true },
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xebb061,
        itemTexture: 'Mat_Iron_Ingot.None',
    }),
    prop('brook_stone_stool', 'Brook_Stone_Stool.None', {
        art: { w: 16, h: 12 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x857d77,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('brook_linen_cupboard', 'Brook_Linen_Cupboard.None', {
        art: { w: 16, h: 30 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd49d66,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('brook_bench', 'Brook_Bench.None', {
        art: { w: 32, h: 14 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xd49d66,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('brook_wall_shelf', 'Brook_Wall_Shelf.None', {
        art: { w: 32, h: 12 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xd49d66,
        itemTexture: 'Bottle_Gray.None',
    }),
    prop('brook_frosted_window', 'Brook_Frosted_Window.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xf0eeec,
        itemTexture: 'Orb_White.None',
    }),
    prop('brook_sconce', 'Brook_Sconce.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        emissive: { color: 0xfff0d8, radius: 16, lift: 0.6 },
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xebb061,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('brook_bath_mat', 'Brook_Bath_Mat.None', {
        art: { w: 32, h: 16 },
        feet: 1.5,
        footprint: { w: 2, h: 1 },
        layer: 'rug',
        rotations: 2,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x3f6548,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('brook_soap_dish', 'Brook_Soap_Dish.None', {
        art: { w: 16, h: 8 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0x857d77,
        itemTexture: 'Stone_White.None',
    }),

    // ─── Chartroom Study (2026-11-24) ───
    // The approved set's eight NEW rows (docs/art/furniture-sets-2026-11,
    // art-order/chart.json; the set is `chart` in `FURNITURE_SETS`). Hearth
    // Walnut with brass corner caps on every case and table, a compass-rose
    // inlay (the rug, the map table, the map chest) and Berry Red seats; the
    // corner bookcase stands at `bookcase_wide`'s 26 px top line, so the two
    // close a wall corner. PixelLab sheets, Tripo models.
    prop('chart_captain_chair', 'Chart_Captain_Chair.None', {
        art: { w: 16, h: 20 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x513126,
        itemTexture: 'Stone_Red.None',
    }),
    prop('chart_map_table', 'Chart_Map_Table.None', {
        art: { w: 32, h: 22 },
        // Its picture is 22 px on a two-row footprint, so the 2D room repeats the map's last
        // plain parchment row (source row 13, frame to frame) to carry the top over the
        // second row; the compass rose above it stays as drawn.
        floorTop: { x: 2, y: 13, w: 44, h: 1 },
        footprint: { w: 2, h: 2 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        category: 'tables',
        size: 'large',
        source: 'wares',
        shopWeight: 3,
        tint: 0x513126,
        itemTexture: 'Mat_Paper.None',
    }),
    prop('chart_map_chest', 'Chart_Map_Chest.None', {
        art: { w: 32, h: 18 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 2,
        interact: 'chest',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x513126,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('chart_bookcase_corner', 'Chart_Bookcase_Corner.None', {
        art: { w: 16, h: 26 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        // Its top holds small decor (#4859); the shelves inside are art, not slots.
        surfaceSlots: 1,
        interact: 'read',
        category: 'storage',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x513126,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('chart_ship_lantern', 'Chart_Ship_Lantern.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        emissive: { color: 0xffcf7a, radius: 16, lift: 0.6, flicker: true },
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xebb061,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('chart_compass_rug', 'Chart_Compass_Rug.None', {
        art: { w: 48, h: 32 },
        footprint: { w: 3, h: 2 },
        layer: 'rug',
        rotations: 2,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x972627,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('chart_spyglass', 'Chart_Spyglass.None', {
        art: { w: 16, h: 10 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xebb061,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('chart_inkstand', 'Chart_Inkstand.None', {
        art: { w: 16, h: 10 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0x513126,
        itemTexture: 'Mat_Paper.None',
    }),

    // ─── Snug Burrow (2026-11-24) ───
    // The approved set's ten NEW rows (docs/art/furniture-sets-2026-11,
    // art-order/burrow.json; the set is `burrow` in `FURNITURE_SETS`). The
    // nightstand and the foot bench meet `bed_double`'s 14 px rail, so the bed
    // wall reads as one piece; the headboard shelf hangs at the headboard's
    // top line and the curtains frame `window`'s two cells. Rounded arch tops,
    // Lake Blue quilting and one brass knob. PixelLab sheets, Tripo models
    // (the curtains are a thin wall panel, no model).
    prop('burrow_nightstand', 'Burrow_Nightstand.None', {
        art: { w: 16, h: 18 },
        boxTop: 9.5,
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        surfaceSlots: 1,
        interact: 'chest',
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('burrow_bed_bench', 'Burrow_Bed_Bench.None', {
        art: { w: 32, h: 14 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'medium',
        source: 'craft',
        shopWeight: 0,
        tint: 0x457bbc,
        itemTexture: 'Mat_Wool.None',
    }),
    prop('burrow_headboard_shelf', 'Burrow_Headboard_Shelf.None', {
        art: { w: 32, h: 12 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('burrow_peg_rail', 'Burrow_Peg_Rail.None', {
        art: { w: 32, h: 12 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'storage',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xa56240,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('burrow_chair', 'Burrow_Chair.None', {
        art: { w: 16, h: 22 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xa56240,
        itemTexture: 'Disc_Blue.None',
    }),
    prop('burrow_floor_cushion', 'Burrow_Floor_Cushion.None', {
        art: { w: 16, h: 8 },
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x457bbc,
        itemTexture: 'Mat_Wool.None',
    }),
    prop('burrow_wall_sconce', 'Burrow_Wall_Sconce.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        emissive: { color: 0xffe0a0, radius: 16, lift: 0.6 },
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xebb061,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('burrow_curtains', 'Burrow_Curtains.None', {
        art: { w: 32, h: 26 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xf4e3d0,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('burrow_bedside_clock', 'Burrow_Bedside_Clock.None', {
        art: { w: 16, h: 10 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xebb061,
        itemTexture: 'Gummi_Gold.None',
    }),
    prop('burrow_book_stack', 'Burrow_Book_Stack.None', {
        art: { w: 16, h: 10 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0x457bbc,
        itemTexture: 'Mat_Paper.None',
    }),

    // ─── Emberglow Parlor (2026-11-24) ───
    // The approved set's nine NEW rows (docs/art/furniture-sets-2026-11,
    // art-order/ember.json; the set is `ember` in `FURNITURE_SETS`). Berry
    // Red tufted upholstery with brass studs on Hearth Walnut legs and frames,
    // and a River Stone hearth: the chimney breast is `fireplace`'s width and
    // rises flush above its mantel, the side table stands at the sofa arm's
    // height and the piano bench at the keyboard's. PixelLab sheets, Tripo
    // models (the drapes are a thin wall panel, their picture as their 3D art).
    prop('ember_chimney_breast', 'Ember_Chimney_Breast.None', {
        art: { w: 32, h: 40 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0x857d77,
        itemTexture: 'Mat_Stone.None',
    }),
    prop('ember_log_hoop', 'Ember_Log_Hoop.None', {
        art: { w: 16, h: 18 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        category: 'statues',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0xebb061,
        itemTexture: 'Rock_Brown.None',
    }),
    prop('ember_side_table', 'Ember_Side_Table.None', {
        art: { w: 16, h: 14 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        surfaceSlots: 1,
        category: 'tables',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x513126,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('ember_floor_cushion', 'Ember_Floor_Cushion.None', {
        art: { w: 16, h: 8 },
        footprint: { w: 1, h: 1 },
        layer: 'rug',
        rotations: 1,
        walkable: true,
        category: 'rugs',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x972627,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('ember_piano_bench', 'Ember_Piano_Bench.None', {
        art: { w: 32, h: 12 },
        footprint: { w: 2, h: 1 },
        layer: 'object',
        rotations: 4,
        interact: 'sit',
        category: 'seating',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0x513126,
        itemTexture: 'Mat_Plank.None',
    }),
    prop('ember_floor_lamp', 'Ember_Floor_Lamp.None', {
        art: { w: 16, h: 30 },
        footprint: { w: 1, h: 1 },
        layer: 'object',
        rotations: 1,
        // Its pleated linen shade, at the top of a tall brass stem: steady, as `lamp`'s.
        emissive: { color: 0xffe0a0, radius: 20, lift: 0.85 },
        category: 'tables',
        size: 'medium',
        source: 'wares',
        shopWeight: 4,
        tint: 0xebb061,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('ember_sconce', 'Ember_Sconce.None', {
        art: { w: 16, h: 16 },
        footprint: { w: 1, h: 1 },
        layer: 'wall',
        rotations: 1,
        // Two candles on a brass plate: they flicker at dusk (art-order/ember.json).
        emissive: { color: 0xffcf7a, radius: 16, lift: 0.7, flicker: true },
        category: 'wall-art',
        size: 'small',
        source: 'wares',
        shopWeight: 5,
        tint: 0xebb061,
        itemTexture: 'Orb_Yellow.None',
    }),
    prop('ember_drapes', 'Ember_Drapes.None', {
        art: { w: 32, h: 30 },
        footprint: { w: 2, h: 1 },
        layer: 'wall',
        rotations: 1,
        category: 'wall-art',
        size: 'small',
        source: 'craft',
        shopWeight: 0,
        tint: 0x972627,
        itemTexture: 'Mat_Cloth.None',
    }),
    prop('ember_photo_frames', 'Ember_Photo_Frames.None', {
        art: { w: 16, h: 10 },
        footprint: { w: 1, h: 1 },
        layer: 'surface',
        rotations: 1,
        category: 'tables',
        size: 'decor',
        source: 'craft',
        shopWeight: 0,
        tint: 0xebb061,
        itemTexture: 'Gummi_Gold.None',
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
