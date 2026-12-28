/**
 * The crafting recipe table (doc 53 §3.1, §4.2): what a station turns
 * materials into. Data only — what a player can make right now, and which
 * copies a craft spends, is `shared/lib/craft-resolver/craft-resolver.ts`.
 *
 * Not the café's `RECIPES` (`recipes.config.ts`): that is the dish catalogue,
 * and a dish is never an item. These rows are named `CRAFT_RECIPES` so the
 * two can never be imported for each other.
 *
 * The rows are the refining steps, the sixteen tools, the Tool Rack, the
 * craft-only furniture and
 * wardrobe pieces (doc 53 §10), the Wares pieces crafting took over, v2's
 * power-ups, statues, decorations and Wardrobe pieces (doc 53 §15), the
 * garden's two better watering cans and Compost (doc 31 v2), and the flower
 * crafts: two Bouquets, two Wreaths, the Bloom Crown and the Lucky Charm.
 * What tab a recipe sits under in the dialog is derived from its output
 * (`craftCategory` in `shared/lib/craft-resolver/craft-catalog.ts`), so no
 * row names one.
 *
 * A recipe GATES its piece (the owner, 2026-10-05, reversing doc 53 §13 Q2):
 * a furniture or wardrobe piece any row here makes is crafted, not bought,
 * so the Wares roll skips it (`isCraftGated` in `shop.config.ts`, the one
 * rule) while the counter still buys an owned one back. A Wares piece given a recipe
 * keeps its `shopWeight` row untouched — the gate is this table, not the
 * weight. Prize and pond pieces get no recipe: a prize wall's piece is
 * earned, the way the café's wardrobe pieces are, and a recipe would be a
 * way around it.
 *
 * Quantities keep doc 53 §7's first invariant: what a recipe spends sells
 * for less than what it makes, so crafting a find always beats selling it
 * raw. A power-up is the one exception, and the rule turns round for it: its
 * inputs sell for at least what the shop asks for the output, so a crafted
 * Escape Orb never beats the counter's and never sells at a profit (doc 53
 * §15). `craft-recipes.config.spec.ts` holds every row to its rule.
 */

import { isConvertedFurniture } from './furniture-old.config';
import { furnitureConverts } from './furniture-switch';
import { BALANCE } from './balance.config';
import type { ThemeTag } from './dungeon-registry';
import type { Gate } from '../lib/progression-gate/gate';

/**
 * A trade of the Crafting Table: the tab a recipe sits under (doc 53 §4.2).
 * Each was a station of its own until the table took them all over (the
 * owner, 2026-12-22): one table, and its level says which trades are open.
 * The ids are the old stations', so saves and scrolls keep their meaning.
 */
export type CraftStationId = 'table' | 'anvil' | 'sewing' | 'loom' | 'spinning' | 'potter';

/** Every trade, in the order the dialog's tabs show them. */
export const CRAFT_STATIONS: readonly CraftStationId[] = ['table', 'anvil', 'spinning', 'loom', 'sewing', 'potter'];

/** How far the player has upgraded their Crafting Table. One level for every table they own. */
export type CraftTableLevel = 1 | 2 | 3;

const CRAFT_TABLE_MAX_LEVEL = 3;

/** The level that opens each trade. A recipe may ask for more (`CraftRecipeDef.level`). */
export const CRAFT_STATION_LEVEL: Readonly<Record<CraftStationId, CraftTableLevel>> = {
    table: 1, anvil: 2, spinning: 2, loom: 2, potter: 2, sewing: 3,
};

/**
 * The level each retired station is worth to a player who owns one, so
 * nobody loses a recipe they could make. The Potter's Wheel made orbs, which
 * now ask for level 3.
 */
export const RETIRED_STATION_LEVEL: Readonly<Record<string, CraftTableLevel>> = {
    anvil: 2, spinning_wheel: 2, loom: 2, sewing_machine: 3, potters_wheel: 3,
};

export interface CraftIngredient {
    /** An `ITEM_REGISTRY` id of any category except `tool`. */
    itemId: string;
    qty: number;
}

export interface CraftOutput {
    /**
     * `item` and `furniture` name an `ITEM_REGISTRY` row, `accessory` an
     * `ACCESSORIES` one. `ware` is a piece of the art packs (`wareId`), which
     * goes home. `level` is a Crafting Table upgrade. Neither is in
     * `CRAFT_RECIPES`.
     */
    kind: 'item' | 'furniture' | 'accessory' | 'ware' | 'level';
    id: string;
    /** What a `ware` is called in English; in the player's language, `craftOutputName`. */
    name?: string;
    qty: number;
}

/** What teaches a `story` or `rank` recipe: a beat that has played, or a rank reached. */
export type CraftTeachingGate = Extract<Gate, { kind: 'beat' } | { kind: 'rank' }>;

export interface CraftRecipeDef {
    /** Snake_case like item ids; the output's own id unless two recipes make it. */
    id: string;
    station: CraftStationId;
    /** The table level this recipe needs, when it is more than its trade's own. */
    level?: CraftTableLevel;
    /** Spent. Listed once per item id. */
    inputs: readonly CraftIngredient[];
    /** `tool` ids that must be owned. Never spent (doc 53 §1.1). */
    tools?: readonly string[];
    output: CraftOutput;
    /**
     * `starter`: known from the first Crafting Table (doc 53 §3.2), whatever
     * level its trade opens at. Every material and tool another recipe needs
     * is one, so no scroll waits on a second scroll. `scroll`: learned from a recipe scroll
     * (§3.3). `story` and `rank`: taught by `taughtBy` alone (§15), so the
     * haul never drops one and the Workshop never sells one.
     */
    learn: 'starter' | 'scroll' | 'story' | 'rank';
    /** Biomes that can teach this scroll on a clear; only a `scroll` row has them. */
    themeTags?: readonly ThemeTag[];
    /**
     * The beat or rank that teaches it; only a `story` or `rank` row has one.
     * Read by `recipesTaughtBy` (`shared/lib/craft-resolver/craft-teaching.ts`).
     */
    taughtBy?: CraftTeachingGate;
}

/** Theme a scroll by the raw materials its inputs are made from. */
function recipeThemes(inputs: readonly CraftIngredient[]): ThemeTag[] {
    const raw: Readonly<Record<string, string>> = {
        plank: 'wood', nails: 'iron_ore', iron_ingot: 'iron_ore',
        cloth: 'plant_fiber', string: 'wool_tuft', glass: 'sand', paper: 'plant_fiber',
        // A berry grows where the haul's fiber does (v2's dye and snack).
        oran_berry: 'plant_fiber', pecha_berry: 'plant_fiber', cheri_berry: 'plant_fiber',
    };
    // So does a flower: a bloom recipe's scroll turns up where fiber is hauled.
    const rawOf = (itemId: string): string => raw[itemId] ?? (itemId.startsWith('bloom_') ? 'plant_fiber' : itemId);
    const materials = new Set(inputs.map(input => rawOf(input.itemId)));
    return (Object.keys(BALANCE.crafting.haul.table) as ThemeTag[]).filter(tag =>
        Object.values(BALANCE.crafting.haul.table[tag]).some(ids =>
            ids.some(id => materials.has(id)),
        ),
    );
}

/** How a row is learned, as its helper takes it: a teaching gate implies `story` or `rank`. */
type LearnSource = 'starter' | 'scroll' | CraftTeachingGate;

function learnedFrom(
    source: LearnSource,
    inputs: readonly CraftIngredient[],
): Pick<CraftRecipeDef, 'learn' | 'themeTags' | 'taughtBy'> {
    if (source === 'starter') return { learn: source };
    if (source === 'scroll') return { learn: source, themeTags: recipeThemes(inputs) };
    return { learn: source.kind === 'beat' ? 'story' : 'rank', taughtBy: source };
}

function item(id: string, qty = 1): CraftOutput {
    return { kind: 'item', id, qty };
}

/**
 * A tool, made at the table. Tools are a chain of their own: the Hammer is
 * the one made bare-handed, and every other tool needs it or a tool it made.
 */
function tool(
    id: string,
    inputs: readonly CraftIngredient[],
    tools: readonly string[],
    learn: LearnSource = 'scroll',
): CraftRecipeDef {
    return {
        id, station: 'table', inputs, ...(tools.length ? { tools } : {}), output: item(id),
        ...learnedFrom(learn, inputs),
    };
}

export const CRAFT_RECIPES: readonly CraftRecipeDef[] = [
    // ─── refining (doc 53 §4.2) ───
    {
        id: 'plank',
        station: 'table',
        inputs: [{ itemId: 'wood', qty: 2 }],
        tools: ['saw'],
        output: item('plank'),
        learn: 'starter',
    },
    {
        id: 'iron_ingot',
        station: 'anvil',
        inputs: [{ itemId: 'iron_ore', qty: 3 }],
        tools: ['tongs'],
        output: item('iron_ingot'),
        learn: 'starter',
    },
    {
        id: 'cloth',
        station: 'loom',
        inputs: [{ itemId: 'plant_fiber', qty: 4 }],
        output: item('cloth'),
        learn: 'starter',
    },
    {
        id: 'string',
        station: 'spinning',
        inputs: [{ itemId: 'wool_tuft', qty: 1 }],
        output: item('string', 2),
        learn: 'starter',
    },
    {
        id: 'glass',
        station: 'potter',
        inputs: [{ itemId: 'sand', qty: 3 }],
        output: item('glass'),
        learn: 'starter',
    },
    {
        id: 'nails',
        station: 'table',
        inputs: [{ itemId: 'iron_ingot', qty: 1 }],
        tools: ['hammer'],
        output: item('nails', 5),
        learn: 'starter',
    },

    // ─── tools (doc 53 §1.1) ───
    tool('hammer', [{ itemId: 'wood', qty: 2 }, { itemId: 'iron_ore', qty: 1 }], [], 'starter'),
    tool('saw', [{ itemId: 'wood', qty: 2 }, { itemId: 'iron_ore', qty: 1 }], ['hammer'], 'starter'),
    tool('tongs', [{ itemId: 'iron_ore', qty: 2 }, { itemId: 'wood', qty: 1 }], ['hammer'], 'starter'),
    tool('axe', [{ itemId: 'wood', qty: 2 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer'], 'starter'),
    tool('pickaxe', [{ itemId: 'wood', qty: 2 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer'], 'starter'),
    tool('shovel', [{ itemId: 'plank', qty: 1 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer'], 'starter'),
    tool('chisel', [{ itemId: 'wood', qty: 1 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer'], 'starter'),
    tool('needle', [{ itemId: 'iron_ingot', qty: 1 }], ['tongs'], 'starter'),
    tool('scissors', [{ itemId: 'iron_ingot', qty: 1 }], ['hammer'], 'starter'),
    tool('paintbrush', [{ itemId: 'twigs', qty: 2 }, { itemId: 'feather', qty: 2 }], [], 'starter'),
    tool('ruler', [{ itemId: 'plank', qty: 2 }, { itemId: 'copper_ore', qty: 1 }], ['saw'], 'starter'),
    tool('glue', [{ itemId: 'leather', qty: 1 }, { itemId: 'shell', qty: 2 }], []),
    tool('net', [{ itemId: 'string', qty: 3 }, { itemId: 'twigs', qty: 2 }], ['scissors']),
    tool('recipe_scroll', [{ itemId: 'plant_fiber', qty: 4 }, { itemId: 'feather', qty: 1 }], []),
    tool('blueprint', [{ itemId: 'plant_fiber', qty: 4 }, { itemId: 'feather', qty: 1 }], ['ruler']),
    tool('toolbox', [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 4 }], ['hammer', 'saw']),

    // ─── the garden (doc 31 v2, 2026-11-18) ───
    // The better cans are made from the can below them, which the recipe
    // needs but never spends (tools are never spent, doc 53 §1.1), so the
    // old can stays in the bag. Compost is made three at a time, the berry
    // being any junk berry the pond turns up; the Oran is the common one.
    tool('watering_can_copper', [{ itemId: 'copper_ore', qty: 3 }], ['watering_can', 'hammer']),
    tool('watering_can_gold', [{ itemId: 'gold_nugget', qty: 2 }], ['watering_can_copper', 'hammer']),
    {
        id: 'compost',
        station: 'table',
        inputs: [{ itemId: 'plant_fiber', qty: 3 }, { itemId: 'oran_berry', qty: 1 }],
        output: item('compost', 3),
        learn: 'scroll',
        themeTags: recipeThemes([{ itemId: 'plant_fiber', qty: 3 }, { itemId: 'oran_berry', qty: 1 }]),
    },

    // ─── flower crafts (2026-11-18, docs/art/orders/2026-11-18-flower-craft-art.md) ───
    // Made from picked blooms. An input is one item id, so the v2 handoff's
    // "blooms of any colors" is a fixed mix per look, the colors its art
    // shows; each look of the Bouquet and the Wreath is its own piece and
    // recipe. The Bloom Crown is the v2 crown of picked blooms; the older
    // Flower Crown below keeps its fiber and twigs. The Lucky Charm is the
    // one use of a Lucky Clover: carried, it helps the garden breed.
    piece(
        'bouquet_vase',
        'table',
        [{ itemId: 'bloom_red', qty: 2 }, { itemId: 'bloom_yellow', qty: 2 }, { itemId: 'bloom_white', qty: 1 }, { itemId: 'string', qty: 1 }],
        [],
    ),
    piece(
        'bouquet_wrapped',
        'table',
        [{ itemId: 'bloom_pink', qty: 2 }, { itemId: 'bloom_blue', qty: 2 }, { itemId: 'bloom_yellow', qty: 1 }, { itemId: 'string', qty: 1 }],
        [],
    ),
    piece(
        'wreath_flower',
        'table',
        [{ itemId: 'bloom_red', qty: 2 }, { itemId: 'bloom_white', qty: 2 }, { itemId: 'bloom_blue', qty: 2 }, { itemId: 'twigs', qty: 3 }],
        [],
    ),
    piece('wreath_ribbon', 'table', [{ itemId: 'bloom_pink', qty: 3 }, { itemId: 'bloom_blue', qty: 3 }, { itemId: 'twigs', qty: 3 }], []),
    wearable('bloom-crown', 'table', [{ itemId: 'bloom_red', qty: 4 }, { itemId: 'plant_fiber', qty: 2 }], []),
    tool('lucky_charm', [{ itemId: 'lucky_clover', qty: 1 }, { itemId: 'string', qty: 1 }], []),

    // The Crafting Table is bought, never made: nothing can be crafted before
    // there is one. Its upgrades are `CRAFT_TABLE_UPGRADES`.
    piece('tool_rack', 'table', [{ itemId: 'plank', qty: 2 }, { itemId: 'nails', qty: 2 }], ['saw', 'hammer']),

    // ─── craft-only furniture (doc 53 §10) ───
    // The four starters are what a first table makes from one forest clear
    // and the workshop's bulk fiber (doc 53 §3.2), so none of them needs the
    // Anvil's nails.
    piece('rustic_stool', 'table', [{ itemId: 'plank', qty: 4 }], ['saw'], 'starter'),
    piece('fiber_mat', 'table', [{ itemId: 'plant_fiber', qty: 8 }], [], 'starter'),
    piece('twig_wreath', 'table', [{ itemId: 'twigs', qty: 3 }], [], 'starter'),
    piece('woven_basket', 'table', [{ itemId: 'plant_fiber', qty: 3 }], [], 'starter'),
    piece('plank_shelf', 'table', [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 2 }], ['saw', 'hammer']),
    piece('plank_table', 'table', [{ itemId: 'plank', qty: 6 }, { itemId: 'nails', qty: 4 }], ['saw', 'hammer']),
    piece('iron_lantern', 'table', [{ itemId: 'iron_ingot', qty: 1 }, { itemId: 'glass', qty: 1 }], ['hammer', 'tongs']),
    piece(
        'glass_lamp',
        'table',
        [{ itemId: 'glass', qty: 2 }, { itemId: 'copper_ore', qty: 1 }, { itemId: 'string', qty: 1 }],
        ['tongs'],
    ),
    piece('clay_vase', 'potter', [{ itemId: 'clay', qty: 6 }], []),
    piece(
        'crop_bed_reviver',
        'table',
        [{ itemId: 'plank', qty: 2 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'reviver_seed', qty: 1 }],
        [],
    ),
    piece('clay_planter', 'potter', [{ itemId: 'clay', qty: 4 }, { itemId: 'plant_fiber', qty: 2 }], ['shovel']),
    piece('yarn_cushion', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'wool_tuft', qty: 2 }], ['needle']),
    piece(
        'patchwork_quilt_bed',
        'sewing',
        [{ itemId: 'cloth', qty: 4 }, { itemId: 'plank', qty: 6 }, { itemId: 'wool_tuft', qty: 4 }],
        ['needle', 'saw'],
    ),
    piece('cloth_banner', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'twigs', qty: 2 }], ['needle']),

    // ─── Wares pieces now made, not bought ───
    // The thirty pieces that got art in #609, less the eleven a prize wall or
    // the pond hands out and the weeds a thirsty flower turns into. Once a
    // second route to the counter, now the only one: a recipe takes its piece
    // off the Wares roll (the owner, 2026-10-05; doc 53 §13 Q2).
    piece('banner', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'string', qty: 1 }, { itemId: 'twigs', qty: 1 }], ['needle']),
    piece(
        'bed',
        'table',
        [{ itemId: 'plank', qty: 8 }, { itemId: 'nails', qty: 6 }, { itemId: 'cloth', qty: 2 }],
        ['saw', 'hammer'],
    ),
    piece('bookshelf', 'table', [{ itemId: 'plank', qty: 8 }, { itemId: 'nails', qty: 4 }], ['saw', 'hammer']),
    piece('candle', 'anvil', [{ itemId: 'copper_ore', qty: 2 }, { itemId: 'string', qty: 1 }], ['tongs']),
    piece(
        'chair_soft',
        'sewing',
        [{ itemId: 'plank', qty: 4 }, { itemId: 'cloth', qty: 2 }, { itemId: 'wool_tuft', qty: 2 }],
        ['saw', 'needle'],
    ),
    piece(
        'clock',
        'table',
        [{ itemId: 'plank', qty: 2 }, { itemId: 'copper_ore', qty: 3 }, { itemId: 'glass', qty: 1 }, { itemId: 'nails', qty: 2 }],
        ['saw', 'hammer'],
    ),
    piece('cushion', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'wool_tuft', qty: 1 }], ['needle']),
    piece('flowerbed', 'table', [{ itemId: 'clay', qty: 3 }, { itemId: 'plant_fiber', qty: 4 }], ['shovel']),
    piece(
        'lamp',
        'table',
        [{ itemId: 'plank', qty: 1 }, { itemId: 'glass', qty: 2 }, { itemId: 'copper_ore', qty: 1 }],
        ['saw'],
    ),
    piece(
        'mailbox',
        'table',
        [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 1 }, { itemId: 'copper_ore', qty: 1 }],
        ['saw', 'hammer'],
    ),
    piece(
        'painting_large',
        'table',
        [{ itemId: 'plank', qty: 2 }, { itemId: 'cloth', qty: 2 }, { itemId: 'feather', qty: 2 }],
        ['saw', 'paintbrush'],
    ),
    piece(
        'painting_small',
        'table',
        [{ itemId: 'plank', qty: 1 }, { itemId: 'cloth', qty: 1 }, { itemId: 'feather', qty: 1 }],
        ['paintbrush'],
    ),
    piece('plant_leafy', 'potter', [{ itemId: 'clay', qty: 4 }, { itemId: 'plant_fiber', qty: 4 }], ['shovel']),
    piece(
        'plant_tall',
        'potter',
        [{ itemId: 'clay', qty: 6 }, { itemId: 'wood', qty: 4 }, { itemId: 'plant_fiber', qty: 6 }],
        ['shovel'],
    ),
    piece('rug_round', 'loom', [{ itemId: 'string', qty: 3 }, { itemId: 'plant_fiber', qty: 6 }], ['scissors']),
    piece('vase', 'potter', [{ itemId: 'clay', qty: 3 }, { itemId: 'glass', qty: 1 }, { itemId: 'plant_fiber', qty: 2 }], []),
    piece(
        'well',
        'table',
        [{ itemId: 'clay', qty: 10 }, { itemId: 'plank', qty: 6 }, { itemId: 'iron_ingot', qty: 1 }, { itemId: 'string', qty: 2 }],
        ['shovel', 'saw', 'hammer'],
    ),
    piece('window', 'table', [{ itemId: 'glass', qty: 4 }, { itemId: 'plank', qty: 3 }], ['saw']),

    // ─── wardrobe pieces (doc 53 §10) ───
    // Sewn or woven. The café's earned pieces stay the café's (doc 45
    // §16.7); v2's Wardrobe-shelf pieces are further down.
    wearable('knit-beanie', 'sewing', [{ itemId: 'string', qty: 3 }, { itemId: 'wool_tuft', qty: 2 }], ['needle']),
    wearable('feather-headband', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'feather', qty: 3 }], ['needle']),
    wearable('shell-necklace', 'sewing', [{ itemId: 'string', qty: 2 }, { itemId: 'shell', qty: 4 }], ['scissors']),
    wearable('cloth-scarf', 'loom', [{ itemId: 'cloth', qty: 1 }, { itemId: 'string', qty: 2 }], []),

    // ─── v2 (2026-11-18): a fuller book ───
    // Each station keeps one trade. The table is woodwork and the guild's
    // gear, the anvil metal, the wheel yarn and knits, the loom woven cloth,
    // the machine soft things and plush, the potter clay, stone and glass.

    // A second way to string: plant fiber for a player with no wool.
    {
        id: 'string_fiber',
        station: 'spinning',
        inputs: [{ itemId: 'plant_fiber', qty: 3 }],
        output: item('string'),
        learn: 'scroll',
        themeTags: recipeThemes([{ itemId: 'plant_fiber', qty: 1 }]),
    },

    // Power-ups: everyday dungeon items only (`isNeverCraftable` names what
    // never is). Their inputs always sell for at least what the shop asks
    // for the output, so a craft never beats the counter or prints Poké.
    powerUp('iron_thorn', 'anvil', [{ itemId: 'iron_ingot', qty: 3 }], ['tongs', 'hammer'], 3),
    powerUp('silver_spike', 'anvil', [{ itemId: 'iron_ingot', qty: 2 }, { itemId: 'crystal_shard', qty: 1 }], ['tongs'], 2),
    powerUp('gravelerock', 'table', [{ itemId: 'iron_ore', qty: 5 }, { itemId: 'clay', qty: 10 }], ['pickaxe'], 4),
    powerUp('geo_pebble', 'table', [{ itemId: 'sand', qty: 10 }, { itemId: 'clay', qty: 10 }], ['pickaxe'], 6),
    powerUp('blast_seed', 'table', [{ itemId: 'copper_ore', qty: 6 }, { itemId: 'plant_fiber', qty: 10 }], ['shovel']),
    powerUp('sleep_seed', 'table', [{ itemId: 'wool_tuft', qty: 6 }, { itemId: 'plant_fiber', qty: 7 }], ['shovel']),
    powerUp('stun_seed', 'table', [{ itemId: 'copper_ore', qty: 5 }, { itemId: 'plant_fiber', qty: 10 }], ['shovel']),
    powerUp('warp_seed', 'table', [{ itemId: 'crystal_shard', qty: 1 }, { itemId: 'plant_fiber', qty: 10 }], ['shovel']),
    powerUp('escape_orb', 'potter', [{ itemId: 'glass', qty: 3 }, { itemId: 'crystal_shard', qty: 3 }], []),
    powerUp('warp_orb', 'potter', [{ itemId: 'glass', qty: 5 }, { itemId: 'crystal_shard', qty: 5 }], []),
    powerUp(
        'petrify_orb',
        'potter',
        [{ itemId: 'glass', qty: 4 }, { itemId: 'crystal_shard', qty: 2 }, { itemId: 'iron_ingot', qty: 2 }],
        [],
    ),
    powerUp(
        'totter_orb',
        'potter',
        [{ itemId: 'glass', qty: 3 }, { itemId: 'crystal_shard', qty: 4 }, { itemId: 'feather', qty: 10 }],
        [],
    ),
    powerUp(
        'slumber_orb',
        'potter',
        [{ itemId: 'glass', qty: 2 }, { itemId: 'crystal_shard', qty: 4 }, { itemId: 'wool_tuft', qty: 8 }],
        [],
    ),
    powerUp(
        'cleanse_orb',
        'potter',
        [{ itemId: 'glass', qty: 4 }, { itemId: 'crystal_shard', qty: 3 }, { itemId: 'shell', qty: 14 }],
        [],
    ),

    // Statues: guild and dungeon figures in clay and stone at the potter,
    // the starter plush at the sewing machine.
    piece('statue_guild', 'potter', [{ itemId: 'clay', qty: 12 }, { itemId: 'gold_nugget', qty: 1 }], ['chisel']),
    piece('statue_dungeon', 'potter', [{ itemId: 'clay', qty: 12 }, { itemId: 'crystal_shard', qty: 1 }], ['chisel']),
    piece('statue_friend', 'potter', [{ itemId: 'clay', qty: 12 }, { itemId: 'copper_ore', qty: 2 }], ['chisel']),
    piece('crystal_geode', 'potter', [{ itemId: 'crystal_shard', qty: 1 }, { itemId: 'clay', qty: 2 }], ['chisel']),
    piece('crystal_cluster', 'potter', [{ itemId: 'crystal_shard', qty: 3 }, { itemId: 'clay', qty: 4 }], ['chisel']),
    piece('beach_sandcastle', 'potter', [{ itemId: 'sand', qty: 8 }, { itemId: 'shell', qty: 3 }], ['shovel']),
    piece('spooky_gravestone', 'potter', [{ itemId: 'clay', qty: 8 }, { itemId: 'sand', qty: 2 }], ['chisel']),
    piece('festival_daruma', 'potter', [{ itemId: 'clay', qty: 4 }, { itemId: 'plant_fiber', qty: 4 }], ['paintbrush']),
    piece('explorer_globe', 'table', [{ itemId: 'plank', qty: 1 }, { itemId: 'copper_ore', qty: 1 }, { itemId: 'plant_fiber', qty: 4 }], ['saw']),
    piece(
        'explorer_compass',
        'anvil',
        [{ itemId: 'copper_ore', qty: 3 }, { itemId: 'glass', qty: 1 }, { itemId: 'iron_ingot', qty: 1 }],
        ['tongs'],
    ),
    ...['bulbasaur', 'charmander', 'squirtle', 'eevee', 'jigglypuff', 'togepi', 'psyduck', 'mudkip'].map(species =>
        piece(`doll_${species}`, 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'wool_tuft', qty: 1 }], ['needle']),
    ),
    piece('toys_plush', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'wool_tuft', qty: 1 }], ['needle']),

    // Base decorations: the guild's board and sign, an explorer's kit, a
    // Kecleon crate, a treasure chest, berry baskets and dungeon tiles.
    piece('sign', 'table', [{ itemId: 'plank', qty: 2 }, { itemId: 'nails', qty: 1 }], ['saw', 'hammer']),
    piece(
        'mission_board',
        'table',
        [{ itemId: 'plank', qty: 8 }, { itemId: 'nails', qty: 6 }, { itemId: 'plant_fiber', qty: 10 }],
        ['saw', 'hammer'],
    ),
    piece(
        'chest',
        'table',
        [{ itemId: 'plank', qty: 6 }, { itemId: 'nails', qty: 4 }, { itemId: 'iron_ingot', qty: 1 }],
        ['saw', 'hammer'],
    ),
    piece('crate', 'table', [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 2 }], ['saw', 'hammer']),
    piece('campfire', 'table', [{ itemId: 'wood', qty: 6 }, { itemId: 'twigs', qty: 6 }, { itemId: 'clay', qty: 4 }], ['axe']),
    piece(
        'cottage_birdhouse',
        'table',
        [{ itemId: 'plank', qty: 2 }, { itemId: 'nails', qty: 1 }, { itemId: 'twigs', qty: 2 }],
        ['saw', 'hammer'],
    ),
    piece(
        'garden_scarecrow',
        'table',
        [{ itemId: 'wood', qty: 3 }, { itemId: 'plant_fiber', qty: 8 }, { itemId: 'string', qty: 2 }],
        ['saw'],
    ),
    piece('berry_basket_blue', 'table', [{ itemId: 'plant_fiber', qty: 6 }, { itemId: 'oran_berry', qty: 2 }], []),
    piece('berry_basket_red', 'table', [{ itemId: 'plant_fiber', qty: 6 }, { itemId: 'cheri_berry', qty: 2 }], []),
    piece('explorer_map', 'table', [{ itemId: 'plant_fiber', qty: 6 }, { itemId: 'feather', qty: 1 }], ['paintbrush']),
    piece(
        'festival_lantern_stand',
        'table',
        [{ itemId: 'plank', qty: 1 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'string', qty: 1 }],
        ['saw'],
    ),
    piece('garden_lantern_post', 'anvil', [{ itemId: 'iron_ingot', qty: 2 }, { itemId: 'glass', qty: 1 }], ['tongs', 'hammer']),
    piece('extra_fireplace_tools', 'anvil', [{ itemId: 'iron_ingot', qty: 1 }, { itemId: 'wood', qty: 2 }], ['tongs']),
    piece('festival_wind_chime', 'anvil', [{ itemId: 'copper_ore', qty: 3 }, { itemId: 'string', qty: 1 }], ['tongs']),
    piece('wall_guild_tapestry', 'loom', [{ itemId: 'cloth', qty: 3 }, { itemId: 'string', qty: 3 }], []),
    piece('picnic_blanket', 'loom', [{ itemId: 'cloth', qty: 1 }, { itemId: 'string', qty: 1 }], []),
    piece('toys_kite', 'spinning', [{ itemId: 'string', qty: 4 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'twigs', qty: 2 }], []),
    piece('rug_long', 'loom', [{ itemId: 'string', qty: 3 }, { itemId: 'plant_fiber', qty: 6 }], ['scissors']),
    piece('explorer_bag', 'sewing', [{ itemId: 'leather', qty: 2 }, { itemId: 'string', qty: 1 }], ['needle']),
    piece('tile_wonder', 'potter', [{ itemId: 'clay', qty: 2 }, { itemId: 'sand', qty: 1 }], []),
    piece('tile_switch', 'potter', [{ itemId: 'clay', qty: 2 }, { itemId: 'shell', qty: 1 }], []),
    piece('garden_bird_bath', 'potter', [{ itemId: 'clay', qty: 6 }, { itemId: 'shell', qty: 2 }], []),
    piece('block_guild', 'potter', [{ itemId: 'clay', qty: 4 }, { itemId: 'copper_ore', qty: 1 }], ['chisel']),

    // Cosmetics: Wardrobe pieces a crafter can make. A recipe takes its
    // piece off the Wardrobe shelf, as it does a Wares piece of furniture.
    wearable('scarf-red', 'loom', [{ itemId: 'cloth', qty: 1 }, { itemId: 'string', qty: 1 }], []),
    wearable('scarf-striped', 'spinning', [{ itemId: 'wool_tuft', qty: 3 }, { itemId: 'string', qty: 2 }], []),
    wearable('beanie', 'spinning', [{ itemId: 'wool_tuft', qty: 4 }, { itemId: 'string', qty: 1 }], []),
    wearable('flower-lei', 'spinning', [{ itemId: 'plant_fiber', qty: 6 }, { itemId: 'string', qty: 2 }], []),
    wearable('neck-bandana', 'sewing', [{ itemId: 'cloth', qty: 1 }], ['scissors']),
    wearable('bandana-head', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'string', qty: 1 }], ['needle']),
    wearable('leaf-hat', 'sewing', [{ itemId: 'plant_fiber', qty: 8 }, { itemId: 'string', qty: 1 }], ['needle']),
    wearable('pith-helmet', 'sewing', [{ itemId: 'cloth', qty: 2 }, { itemId: 'plant_fiber', qty: 4 }], ['needle']),
    wearable('feather-pin', 'sewing', [{ itemId: 'feather', qty: 4 }, { itemId: 'string', qty: 1 }], ['needle']),
    wearable('flower-crown', 'table', [{ itemId: 'plant_fiber', qty: 6 }, { itemId: 'twigs', qty: 2 }], []),
    wearable('bell-collar', 'anvil', [{ itemId: 'copper_ore', qty: 2 }, { itemId: 'leather', qty: 1 }], ['tongs']),
    wearable('clover-pin', 'anvil', [{ itemId: 'copper_ore', qty: 1 }, { itemId: 'plant_fiber', qty: 2 }], ['tongs']),
    wearable('goggles', 'potter', [{ itemId: 'glass', qty: 2 }, { itemId: 'leather', qty: 1 }], []),
    wearable('round-glasses', 'potter', [{ itemId: 'glass', qty: 2 }, { itemId: 'copper_ore', qty: 1 }], []),
    // ─── v2, wired (2026-11-18): the art order's rows ───
    // docs/art/orders/2026-11-18-crafting-art-order.md, recipe for recipe. The
    // story teaches five (Lugia, Jirachi, Manaphy, Groudon, the guild badge)
    // and the rank ladder teaches the five trophies; the rest are scrolls.

    // Two new materials: paper from fiber, dye from two berries.
    {
        id: 'paper',
        station: 'loom',
        inputs: [{ itemId: 'plant_fiber', qty: 3 }],
        output: item('paper'),
        learn: 'starter',
    },
    {
        id: 'dye',
        station: 'potter',
        inputs: [{ itemId: 'pecha_berry', qty: 1 }, { itemId: 'cheri_berry', qty: 1 }],
        output: item('dye', 4),
        learn: 'starter',
    },

    // Stone statues at the potter, on a chisel.
    piece(
        'statue_wigglytuff',
        'potter',
        [{ itemId: 'stone', qty: 16 }, { itemId: 'gold_nugget', qty: 1 }, { itemId: 'dye', qty: 2 }],
        ['chisel'],
    ),
    piece(
        'statue_chatot',
        'potter',
        [{ itemId: 'stone', qty: 8 }, { itemId: 'feather', qty: 4 }, { itemId: 'dye', qty: 1 }],
        ['chisel'],
    ),
    ...['pikachu', 'piplup', 'riolu', 'chikorita', 'cyndaquil', 'totodile', 'eevee'].map(species =>
        piece(`statue_${species}`, 'potter', [{ itemId: 'stone', qty: 10 }, { itemId: 'dye', qty: 1 }], ['chisel']),
    ),
    piece('statue_lugia', 'potter', [{ itemId: 'stone', qty: 16 }, { itemId: 'crystal_shard', qty: 2 }], ['chisel'], { kind: 'beat', beat: 'act1.lugia' }),
    // The last day of Jirachi's week.
    piece('statue_jirachi', 'potter', [{ itemId: 'stone', qty: 8 }, { itemId: 'crystal_shard', qty: 1 }], ['chisel'], { kind: 'beat', beat: 'act2.jirachi-day-7' }),
    // Manaphy has no act beat of its own: this is the scene where it opens the pond.
    piece(
        'statue_manaphy',
        'potter',
        [{ itemId: 'stone', qty: 8 }, { itemId: 'shell', qty: 6 }, { itemId: 'dye', qty: 1 }],
        ['chisel'],
        { kind: 'beat', beat: 'square.pond' },
    ),
    piece('statue_groudon', 'potter', [{ itemId: 'stone', qty: 18 }, { itemId: 'iron_ore', qty: 4 }], ['chisel'], { kind: 'beat', beat: 'act2.groudon' }),
    piece('kangaskhan_rock', 'potter', [{ itemId: 'stone', qty: 20 }, { itemId: 'clay', qty: 6 }], ['chisel']),
    piece('wonder_tile_plinth', 'potter', [{ itemId: 'stone', qty: 6 }, { itemId: 'crystal_shard', qty: 1 }], []),

    // Rank trophies at the anvil, one cup shape in five metals.
    piece('trophy_bronze', 'anvil', [{ itemId: 'copper_ore', qty: 4 }, { itemId: 'stone', qty: 4 }], ['tongs'], { kind: 'rank', tier: 2 }),
    piece('trophy_silver', 'anvil', [{ itemId: 'iron_ingot', qty: 1 }, { itemId: 'stone', qty: 4 }], ['tongs'], { kind: 'rank', tier: 3 }),
    piece('trophy_gold', 'anvil', [{ itemId: 'gold_nugget', qty: 1 }, { itemId: 'stone', qty: 4 }], ['tongs'], { kind: 'rank', tier: 4 }),
    piece('trophy_diamond', 'anvil', [{ itemId: 'crystal_shard', qty: 1 }, { itemId: 'stone', qty: 4 }], ['tongs'], { kind: 'rank', tier: 5 }),
    piece(
        'trophy_master',
        'anvil',
        [{ itemId: 'gold_nugget', qty: 1 }, { itemId: 'dye', qty: 1 }, { itemId: 'stone', qty: 4 }],
        ['tongs'],
        { kind: 'rank', tier: 9 },
    ),

    // Base decorations.
    piece(
        'guild_lantern',
        'table',
        [{ itemId: 'plank', qty: 2 }, { itemId: 'glass', qty: 1 }, { itemId: 'dye', qty: 1 }],
        ['saw'],
    ),
    piece(
        'treasure_chest_deluxe',
        'table',
        [{ itemId: 'plank', qty: 6 }, { itemId: 'iron_ingot', qty: 1 }, { itemId: 'gold_nugget', qty: 1 }, { itemId: 'nails', qty: 4 }],
        ['saw', 'hammer'],
    ),
    piece(
        'kecleon_wares_crate',
        'table',
        [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 2 }, { itemId: 'dye', qty: 1 }],
        ['saw', 'hammer'],
    ),
    piece(
        'chimecho_bell_stand',
        'anvil',
        [{ itemId: 'copper_ore', qty: 3 }, { itemId: 'plank', qty: 2 }, { itemId: 'string', qty: 1 }],
        ['tongs'],
    ),
    piece(
        'expedition_map_wall',
        'table',
        [{ itemId: 'paper', qty: 4 }, { itemId: 'string', qty: 2 }, { itemId: 'plank', qty: 1 }],
        ['paintbrush'],
    ),
    piece(
        'outlaw_board',
        'table',
        [{ itemId: 'plank', qty: 8 }, { itemId: 'nails', qty: 6 }, { itemId: 'paper', qty: 6 }],
        ['saw', 'hammer'],
    ),
    piece('apple_display', 'table', [{ itemId: 'plank', qty: 2 }, { itemId: 'apple_red', qty: 3 }], ['saw']),
    piece(
        'gummi_jar_shelf',
        'potter',
        [{ itemId: 'glass', qty: 3 }, { itemId: 'plank', qty: 1 }, { itemId: 'dye', qty: 2 }],
        [],
    ),
    piece(
        'spinda_juice_bar',
        'table',
        [{ itemId: 'plank', qty: 6 }, { itemId: 'glass', qty: 2 }, { itemId: 'dye', qty: 2 }, { itemId: 'nails', qty: 4 }],
        ['saw', 'hammer'],
    ),
    piece(
        'cafe_juice_press',
        'anvil',
        [{ itemId: 'copper_ore', qty: 2 }, { itemId: 'glass', qty: 1 }, { itemId: 'plank', qty: 1 }],
        ['tongs'],
    ),
    piece(
        'dojo_dummy',
        'sewing',
        [{ itemId: 'plant_fiber', qty: 4 }, { itemId: 'cloth', qty: 1 }, { itemId: 'wood', qty: 2 }],
        ['needle'],
    ),
    piece(
        'pelipper_post_box',
        'table',
        [{ itemId: 'plank', qty: 2 }, { itemId: 'copper_ore', qty: 1 }, { itemId: 'dye', qty: 1 }],
        ['saw'],
    ),
    piece(
        'guild_banner_wigglytuff',
        'loom',
        [{ itemId: 'cloth', qty: 1 }, { itemId: 'dye', qty: 1 }, { itemId: 'string', qty: 1 }],
        [],
    ),
    piece(
        'explorer_campfire_set',
        'table',
        [{ itemId: 'wood', qty: 6 }, { itemId: 'stone', qty: 8 }, { itemId: 'iron_ingot', qty: 1 }],
        ['axe'],
    ),
    piece('tile_signal', 'potter', [{ itemId: 'clay', qty: 1 }, { itemId: 'sand', qty: 2 }], []),
    // The sixteen starter tents, sewn from cloth on a plank frame.
    ...[
        'bulbasaur', 'charmander', 'chikorita', 'chimchar', 'cyndaquil', 'mudkip', 'phanpy', 'pikachu',
        'piplup', 'riolu', 'shinx', 'squirtle', 'torchic', 'totodile', 'treecko', 'turtwig',
    ].map(species =>
        piece(
            `tent_${species}`,
            'sewing',
            [{ itemId: 'cloth', qty: 4 }, { itemId: 'string', qty: 4 }, { itemId: 'plank', qty: 6 }, { itemId: 'dye', qty: 2 }],
            ['needle', 'saw'],
        ),
    ),

    // Wardrobe looks. A held item's look is only a look: wearing the Pecha
    // Scarf look blocks no poison, so it carries `-look` in its id.
    wearable(
        'pecha-scarf-look',
        'loom',
        [{ itemId: 'cloth', qty: 1 }, { itemId: 'dye', qty: 1 }, { itemId: 'string', qty: 1 }],
        [],
    ),
    wearable(
        'defense-scarf-look',
        'loom',
        [{ itemId: 'cloth', qty: 1 }, { itemId: 'dye', qty: 1 }, { itemId: 'string', qty: 1 }],
        [],
    ),
    wearable('power-band-look', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'dye', qty: 1 }], ['needle']),
    wearable('special-band-look', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'dye', qty: 1 }], ['needle']),
    wearable('zinc-band-look', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'copper_ore', qty: 1 }], ['needle']),
    wearable(
        'xray-specs-look',
        'potter',
        [{ itemId: 'glass', qty: 2 }, { itemId: 'copper_ore', qty: 1 }, { itemId: 'dye', qty: 1 }],
        [],
    ),
    wearable(
        'insomniscope-look',
        'potter',
        [{ itemId: 'glass', qty: 2 }, { itemId: 'leather', qty: 1 }, { itemId: 'dye', qty: 1 }],
        [],
    ),
    wearable('guild-badge', 'anvil', [{ itemId: 'gold_nugget', qty: 1 }, { itemId: 'string', qty: 1 }], ['tongs'], { kind: 'beat', beat: 'act1.guild-induction' }),
    wearable(
        'explorer-hat',
        'sewing',
        [{ itemId: 'cloth', qty: 2 }, { itemId: 'leather', qty: 1 }, { itemId: 'feather', qty: 1 }],
        ['needle'],
    ),
    wearable('ribbon-bow', 'loom', [{ itemId: 'cloth', qty: 1 }, { itemId: 'dye', qty: 1 }], []),

    // Power-ups, priced like the rest: inputs sell for the shop's price.
    powerUp(
        'meal_box',
        'table',
        [{ itemId: 'apple_red', qty: 4 }, { itemId: 'oran_berry', qty: 2 }, { itemId: 'plank', qty: 3 }],
        ['saw'],
    ),
    powerUp('berry_snack', 'table', [{ itemId: 'oran_berry', qty: 2 }, { itemId: 'pecha_berry', qty: 2 }], []),
    powerUp(
        'power_drink',
        'potter',
        [{ itemId: 'cheri_berry', qty: 4 }, { itemId: 'glass', qty: 2 }, { itemId: 'crystal_shard', qty: 1 }],
        [],
    ),
    powerUp(
        'guard_drink',
        'potter',
        [{ itemId: 'rawst_berry', qty: 4 }, { itemId: 'glass', qty: 2 }, { itemId: 'iron_ingot', qty: 1 }],
        [],
    ),
    powerUp(
        'swift_drink',
        'potter',
        [{ itemId: 'chesto_berry', qty: 4 }, { itemId: 'glass', qty: 2 }, { itemId: 'feather', qty: 10 }, { itemId: 'copper_ore', qty: 4 }],
        [],
    ),
    powerUp('stick', 'table', [{ itemId: 'wood', qty: 10 }, { itemId: 'twigs', qty: 7 }], ['axe'], 5),
    powerUp('corsola_twig', 'table', [{ itemId: 'shell', qty: 20 }, { itemId: 'twigs', qty: 10 }], [], 3),
    powerUp(
        'cacnea_spike',
        'anvil',
        [{ itemId: 'iron_ore', qty: 9 }, { itemId: 'plant_fiber', qty: 10 }],
        ['tongs'],
        3,
    ),

    // ─── Hearthside Kitchen (2026-11-24) ───
    // The set's six crafted pieces (docs/art/furniture-sets-2026-11,
    // art-order/hearth.json), each on the station the approved set names.
    piece('hearth_work_table', 'table', [{ itemId: 'plank', qty: 8 }, { itemId: 'nails', qty: 4 }], ['saw', 'hammer']),
    piece('hearth_spice_shelf', 'table', [{ itemId: 'plank', qty: 2 }, { itemId: 'glass', qty: 2 }], ['saw']),
    piece('hearth_cutting_board', 'table', [{ itemId: 'plank', qty: 3 }], ['saw']),
    piece('hearth_pot_rack', 'anvil', [{ itemId: 'iron_ingot', qty: 1 }, { itemId: 'copper_ore', qty: 2 }], ['tongs', 'hammer']),
    piece('hearth_rag_rug', 'loom', [{ itemId: 'string', qty: 3 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'dye', qty: 1 }], ['scissors']),
    piece('hearth_crock_set', 'potter', [{ itemId: 'clay', qty: 3 }], []),

    // ─── Brookstone Washroom (2026-11-24) ───
    // The set's four NEW crafted pieces (docs/art/furniture-sets-2026-11,
    // art-order/brook.json), each on the station the approved set names.
    piece('brook_stone_stool', 'potter', [{ itemId: 'stone', qty: 6 }, { itemId: 'cloth', qty: 1 }], []),
    piece('brook_wall_shelf', 'table', [{ itemId: 'plank', qty: 2 }, { itemId: 'glass', qty: 2 }], ['saw']),
    piece('brook_bath_mat', 'loom', [{ itemId: 'string', qty: 3 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'dye', qty: 1 }], ['scissors']),
    piece('brook_soap_dish', 'potter', [{ itemId: 'clay', qty: 2 }, { itemId: 'plant_fiber', qty: 1 }], []),

    // ─── Chartroom Study (2026-11-24) ───
    // The set's three crafted NEW pieces (docs/art/furniture-sets-2026-11,
    // art-order/chart.json), each on the station the approved set names.
    piece('chart_compass_rug', 'loom', [{ itemId: 'string', qty: 3 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'dye', qty: 2 }], ['scissors']),
    piece('chart_spyglass', 'anvil', [{ itemId: 'copper_ore', qty: 2 }, { itemId: 'glass', qty: 1 }], ['tongs', 'hammer']),
    piece('chart_inkstand', 'table', [{ itemId: 'plank', qty: 1 }], ['saw']),

    // ─── Snug Burrow (2026-11-24) ───
    // The set's five crafted pieces (docs/art/furniture-sets-2026-11,
    // art-order/burrow.json), each on the station the approved set names.
    piece(
        'burrow_bed_bench',
        'sewing',
        [{ itemId: 'plank', qty: 3 }, { itemId: 'cloth', qty: 2 }, { itemId: 'wool_tuft', qty: 2 }],
        ['saw', 'needle'],
    ),
    piece('burrow_peg_rail', 'table', [{ itemId: 'plank', qty: 2 }, { itemId: 'copper_ore', qty: 1 }], ['saw']),
    piece('burrow_floor_cushion', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'wool_tuft', qty: 1 }, { itemId: 'string', qty: 1 }], ['needle']),
    piece('burrow_curtains', 'loom', [{ itemId: 'cloth', qty: 1 }, { itemId: 'string', qty: 1 }], ['scissors']),
    piece('burrow_book_stack', 'table', [{ itemId: 'paper', qty: 1 }], []),

    // ─── Emberglow Parlor (2026-11-24) ───
    // The set's four crafted NEW pieces (docs/art/furniture-sets-2026-11,
    // art-order/ember.json), each on the station the approved set names.
    piece('ember_log_hoop', 'anvil', [{ itemId: 'copper_ore', qty: 2 }, { itemId: 'wood', qty: 2 }], ['tongs']),
    piece('ember_floor_cushion', 'sewing', [{ itemId: 'cloth', qty: 1 }, { itemId: 'wool_tuft', qty: 1 }, { itemId: 'dye', qty: 1 }], ['needle']),
    piece('ember_drapes', 'loom', [{ itemId: 'string', qty: 3 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'dye', qty: 2 }], ['scissors']),
    piece('ember_photo_frames', 'table', [{ itemId: 'plank', qty: 1 }], ['saw']),
];

/**
 * A power-up (v2): an everyday dungeon item, made `qty` at a time and
 * learned from a scroll. Never one `isNeverCraftable` names.
 */
function powerUp(
    id: string,
    station: CraftStationId,
    inputs: readonly CraftIngredient[],
    tools: readonly string[],
    qty = 1,
): CraftRecipeDef {
    return {
        id, station, inputs, ...(tools.length ? { tools } : {}), output: item(id, qty), learn: 'scroll',
        themeTags: recipeThemes(inputs),
        // The orbs and the stat drinks: the strongest things a table makes.
        ...(station === 'potter' ? { level: CRAFT_TABLE_MAX_LEVEL } : {}),
    };
}

/**
 * A piece of furniture a station makes (doc 53 §10), the craft-only ones and
 * the Wares pieces crafting took over. Scroll-learned unless it is one of the
 * four starters.
 */
function piece(
    id: string,
    station: CraftStationId,
    inputs: readonly CraftIngredient[],
    tools: readonly string[],
    learn: LearnSource = 'scroll',
): CraftRecipeDef {
    return {
        id, station, inputs, ...(tools.length ? { tools } : {}), output: { kind: 'furniture', id, qty: 1 },
        ...learnedFrom(learn, inputs),
    };
}

/** A piece of the art packs. The recipe's id is a save key, never renamed; the ware is the shop's (`wareId`). */
function packPiece(
    id: string, name: string, ware: string, station: CraftStationId,
    inputs: readonly CraftIngredient[], tools: readonly string[], learn: LearnSource = 'scroll',
): CraftRecipeDef {
    return {
        id, station, inputs, ...(tools.length ? { tools } : {}), output: { kind: 'ware', id: ware, qty: 1, name },
        ...learnedFrom(learn, inputs),
    };
}

/**
 * The `earnedBy` of a wardrobe piece a recipe makes (doc 53 §3.1). No
 * milestone ever fires it: the craft is what owns the piece.
 */
export const CRAFTED_ACCESSORY_PREFIX = 'craft:';

export function craftedAccessoryEarnedBy(recipeId: string): string {
    return `${CRAFTED_ACCESSORY_PREFIX}${recipeId}`;
}

/** The recipe that makes a crafted wardrobe piece, from its `earnedBy`; undefined for any other piece. */
export function craftRecipeForEarnedBy(earnedBy: string | undefined): CraftRecipeDef | undefined {
    if (!earnedBy?.startsWith(CRAFTED_ACCESSORY_PREFIX)) return undefined;
    const recipe = getCraftRecipe(earnedBy.slice(CRAFTED_ACCESSORY_PREFIX.length));
    return recipe?.output.kind === 'accessory' ? recipe : undefined;
}

/**
 * A wardrobe piece (doc 53 §10, §15). The recipe id is the piece's id in
 * snake_case, like every other recipe id. A craft-only piece names it back
 * through `craftedAccessoryEarnedBy`; a Wardrobe-shelf piece keeps its
 * `earnedBy` and leaves the shelf for its recipe (`isCraftGated`).
 */
function wearable(
    accessoryId: string,
    station: CraftStationId,
    inputs: readonly CraftIngredient[],
    tools: readonly string[],
    learn: LearnSource = 'scroll',
): CraftRecipeDef {
    return {
        id: accessoryId.replace(/-/g, '_'),
        station,
        inputs,
        ...(tools.length ? { tools } : {}),
        output: { kind: 'accessory', id: accessoryId, qty: 1 },
        ...learnedFrom(learn, inputs),
    };
}

/**
 * Items no recipe may ever make, by name (owner, 2026-11-18): the revival
 * seeds, the level and stat items a first clear or a rescue hands out, the
 * orbs a rank-up hands out, the Link Box and the Key, the special Gummis and
 * the Golden Thorn. The rule
 * that reads it also refuses whole categories (held items, TMs, keys, boxes),
 * every Gummi, every Golden item and every evolution item or mega stone
 * (`isNeverCraftable`, `shared/lib/craft-resolver/craft-catalog.ts`).
 */
export const NEVER_CRAFTABLE_ITEMS: readonly string[] = [
    'reviver_seed', 'max_reviver_seed', 'joy_seed', 'golden_seed', 'life_seed', 'doom_seed',
    'protein', 'iron', 'calcium', 'zinc', 'max_elixir',
    'wonder_orb', 'luminous_orb', 'all_mach_orb',
    'nectar', 'wonder_gummi', 'rainbow_gummi',
    'link_box', 'key', 'golden_thorn', 'poke_money',
];

/**
 * The two upgrades of the Crafting Table, in order. Known from the start and
 * made of raw finds and shop goods only, so no level ever waits on a scroll.
 * Not in `CRAFT_RECIPES`: no scroll teaches one, and nothing is handed over.
 * Having made one is stored as its id among the known recipes
 * (`PmdCraftingRecord.known`), which every build keeps, older ones included.
 */
export const CRAFT_TABLE_UPGRADES: readonly CraftRecipeDef[] = [
    upgrade(2, [{ itemId: 'wood', qty: 8 }, { itemId: 'iron_ore', qty: 4 }, { itemId: 'clay', qty: 6 }]),
    upgrade(3, [
        { itemId: 'iron_ore', qty: 10 }, { itemId: 'copper_ore', qty: 4 },
        { itemId: 'leather', qty: 4 }, { itemId: 'crystal_shard', qty: 1 },
    ]),
];

function upgrade(level: CraftTableLevel, inputs: readonly CraftIngredient[]): CraftRecipeDef {
    const id = craftTableUpgradeId(level);
    return { id, station: 'table', inputs, tools: ['hammer', 'saw'], output: { kind: 'level', id, qty: 1 }, learn: 'starter' };
}

export function craftTableUpgradeId(level: CraftTableLevel): string {
    return `crafting_table_level_${level}`;
}

/** The level the known ids say the table has reached. */
export function craftTableLevelOf(known: ReadonlySet<string>): CraftTableLevel {
    if (known.has(craftTableUpgradeId(3))) return 3;
    return known.has(craftTableUpgradeId(2)) ? 2 : 1;
}

/** The level an upgrade row leads to; undefined for every other recipe. */
export function upgradeLevelOf(recipe: CraftRecipeDef): CraftTableLevel | undefined {
    if (recipe.output.kind !== 'level') return undefined;
    return recipe.id === craftTableUpgradeId(3) ? 3 : 2;
}

/** The upgrade a table of this level can have next; undefined at the top. */
export function nextCraftTableUpgrade(level: CraftTableLevel): CraftRecipeDef | undefined {
    return CRAFT_TABLE_UPGRADES[level - 1];
}

/** The table level a recipe needs. */
export function craftLevelOf(recipe: CraftRecipeDef): CraftTableLevel {
    return recipe.level ?? CRAFT_STATION_LEVEL[recipe.station];
}

/** The level a player's retired stations are worth; 1 for none. */
export function levelFromStations(ownedFurnitureIds: Iterable<string>): CraftTableLevel {
    let level: CraftTableLevel = 1;
    for (const id of ownedFurnitureIds) {
        const worth = RETIRED_STATION_LEVEL[id];
        if (worth && worth > level) level = worth;
    }
    return level;
}

/**
 * Showpieces of the art packs (owner, 2026-12-24): made and never sold.
 * Sudowoodo's shop and the furnished rooms show them without a price.
 */
export const PACK_SHOWPIECE_RECIPES: readonly CraftRecipeDef[] = [
    packPiece('pack_ringed_planet', 'Ringed planet', '461/R461_Planet_3', 'potter', [{ itemId: 'crystal_shard', qty: 3 }, { itemId: 'glass', qty: 2 }, { itemId: 'copper_ore', qty: 6 }], []),
    packPiece('pack_striped_planet', 'Striped planet', '461/R461_Planet_1', 'potter', [{ itemId: 'crystal_shard', qty: 2 }, { itemId: 'glass', qty: 2 }, { itemId: 'dye', qty: 2 }, { itemId: 'copper_ore', qty: 4 }], []),
    packPiece('pack_glowing_meteor', 'Glowing meteor', '461/R461_Meteor_2', 'potter', [{ itemId: 'crystal_shard', qty: 2 }, { itemId: 'stone', qty: 12 }, { itemId: 'copper_ore', qty: 4 }], ['chisel']),
    packPiece('pack_planet_lamp', 'Planet lamp', '461/R461_Neon_Planet_1', 'anvil', [{ itemId: 'crystal_shard', qty: 3 }, { itemId: 'glass', qty: 3 }, { itemId: 'copper_ore', qty: 5 }], ['tongs', 'hammer']),
    packPiece('pack_neon_falling_star', 'Neon falling star', '255/R255_Neon_Falling_Star_1', 'anvil', [{ itemId: 'crystal_shard', qty: 3 }, { itemId: 'glass', qty: 4 }, { itemId: 'copper_ore', qty: 6 }], ['tongs', 'hammer']),
    packPiece('pack_neon_moon', 'Neon moon', '254/R254_Neon_Moon_1', 'anvil', [{ itemId: 'crystal_shard', qty: 2 }, { itemId: 'glass', qty: 3 }, { itemId: 'copper_ore', qty: 5 }], ['tongs', 'hammer']),
    packPiece('pack_rocket_statue', 'Rocket statue', '158/R158_Statuette_Rocket_1', 'anvil', [{ itemId: 'iron_ingot', qty: 4 }, { itemId: 'clay', qty: 10 }, { itemId: 'dye', qty: 2 }], ['tongs', 'hammer']),
    packPiece('pack_satellite_dish', 'Satellite dish', '461/R461_Satellite_Receiver_1', 'anvil', [{ itemId: 'iron_ingot', qty: 5 }, { itemId: 'copper_ore', qty: 10 }, { itemId: 'crystal_shard', qty: 2 }], ['tongs', 'hammer']),
    packPiece('pack_moon_seat', 'Moon seat', '461/R461_Pouf_Moon_1', 'sewing', [{ itemId: 'cloth', qty: 5 }, { itemId: 'wool_tuft', qty: 10 }], ['needle']),
    packPiece('pack_star_seat', 'Star seat', '163/R163_Pouf_Star_1', 'sewing', [{ itemId: 'cloth', qty: 5 }, { itemId: 'wool_tuft', qty: 10 }], ['needle']),
    packPiece('pack_piano', 'Piano', '262/R262_Piano_1', 'table', [{ itemId: 'plank', qty: 18 }, { itemId: 'iron_ingot', qty: 4 }, { itemId: 'string', qty: 8 }, { itemId: 'gold_nugget', qty: 1 }], ['saw', 'hammer']),
    packPiece('pack_red_electric_guitar', 'Red electric guitar', '320/R320_Music_Guitar_2', 'table', [{ itemId: 'plank', qty: 6 }, { itemId: 'copper_ore', qty: 8 }, { itemId: 'string', qty: 6 }, { itemId: 'dye', qty: 2 }], ['saw', 'hammer']),
    packPiece('pack_painted_ukulele', 'Painted ukulele', '456/R456_Ukelele_01', 'table', [{ itemId: 'plank', qty: 6 }, { itemId: 'string', qty: 4 }, { itemId: 'dye', qty: 2 }, { itemId: 'feather', qty: 2 }], ['saw', 'hammer']),
    packPiece('pack_red_synthesizer', 'Red synthesizer', '320/R320_Music_Synthesizer_1', 'anvil', [{ itemId: 'iron_ingot', qty: 4 }, { itemId: 'copper_ore', qty: 14 }, { itemId: 'glass', qty: 2 }, { itemId: 'dye', qty: 2 }], ['tongs', 'hammer']),
    packPiece('pack_record_player', 'Record player', '166/R166_Vinyl_player_1', 'table', [{ itemId: 'plank', qty: 8 }, { itemId: 'copper_ore', qty: 10 }, { itemId: 'glass', qty: 2 }, { itemId: 'leather', qty: 2 }], ['saw', 'hammer']),
    packPiece('pack_grandfather_clock', 'Grandfather clock', '169/R169_Old_clock_1', 'table', [{ itemId: 'plank', qty: 18 }, { itemId: 'iron_ingot', qty: 3 }, { itemId: 'glass', qty: 3 }, { itemId: 'gold_nugget', qty: 2 }], ['saw', 'hammer']),
    packPiece('pack_giant_ruby', 'Giant ruby', '470/R470_Precious_Stone_1', 'potter', [{ itemId: 'crystal_shard', qty: 6 }, { itemId: 'gold_nugget', qty: 1 }, { itemId: 'dye', qty: 2 }], ['chisel']),
    packPiece('pack_stack_of_gold_bars', 'Stack of gold bars', '354/R354_Stack_of_Gold_Bar_1', 'anvil', [{ itemId: 'gold_nugget', qty: 8 }], ['tongs', 'hammer']),
    packPiece('pack_safe', 'Safe', '354/R354_Safe_1', 'anvil', [{ itemId: 'iron_ingot', qty: 9 }, { itemId: 'copper_ore', qty: 6 }], ['tongs', 'hammer']),
    packPiece('pack_knights_shield', "Knight's shield", '470/R470_Medieval_Shield_1', 'anvil', [{ itemId: 'iron_ingot', qty: 5 }, { itemId: 'leather', qty: 2 }, { itemId: 'dye', qty: 2 }], ['tongs', 'hammer']),
    packPiece('pack_dragon_banner', 'Dragon banner', '470/R470_Medieval_Flag_2', 'sewing', [{ itemId: 'cloth', qty: 5 }, { itemId: 'string', qty: 4 }, { itemId: 'dye', qty: 3 }], ['needle']),
    packPiece('pack_glass_display_case', 'Glass display case', '470/R470_Exhibition_Stand_1', 'potter', [{ itemId: 'glass', qty: 8 }, { itemId: 'iron_ingot', qty: 4 }, { itemId: 'stone', qty: 8 }], []),
    packPiece('pack_circus_cannon', 'Circus cannon', '460/R460_Cannon_1', 'anvil', [{ itemId: 'iron_ingot', qty: 9 }, { itemId: 'plank', qty: 8 }, { itemId: 'dye', qty: 3 }], ['tongs', 'hammer']),
    packPiece('pack_toy_train', 'Toy train', '403/R403_Train_1', 'table', [{ itemId: 'plank', qty: 5 }, { itemId: 'iron_ingot', qty: 2 }, { itemId: 'dye', qty: 3 }], ['saw', 'hammer']),
    packPiece('pack_bunch_of_balloons', 'Bunch of balloons', '460/R460_Air_Balloons_2', 'sewing', [{ itemId: 'leather', qty: 4 }, { itemId: 'string', qty: 10 }, { itemId: 'dye', qty: 4 }, { itemId: 'feather', qty: 10 }], ['needle']),
    packPiece('pack_horned_toy_monster', 'Horned toy monster', '163/R163_Toy_Monster_1', 'sewing', [{ itemId: 'cloth', qty: 3 }, { itemId: 'wool_tuft', qty: 6 }, { itemId: 'dye', qty: 1 }], ['needle']),
    packPiece('pack_spiky_toy_monster', 'Spiky toy monster', '368/R368_Monster_2', 'sewing', [{ itemId: 'cloth', qty: 3 }, { itemId: 'wool_tuft', qty: 6 }, { itemId: 'dye', qty: 2 }], ['needle']),
    packPiece('pack_popcorn_machine', 'Popcorn machine', '409/R409_Popcorn_Machine_1', 'anvil', [{ itemId: 'iron_ingot', qty: 4 }, { itemId: 'glass', qty: 4 }, { itemId: 'copper_ore', qty: 8 }, { itemId: 'dye', qty: 2 }], ['tongs', 'hammer']),
    packPiece('pack_pizza_oven', 'Pizza oven', '303/R303_Pizza_Oven_1', 'potter', [{ itemId: 'stone', qty: 40 }, { itemId: 'clay', qty: 24 }, { itemId: 'iron_ingot', qty: 2 }], ['chisel']),
    packPiece('pack_star_lights', 'Star lights', '261/R261_Lights_Stars_2', 'loom', [{ itemId: 'string', qty: 10 }, { itemId: 'glass', qty: 6 }, { itemId: 'copper_ore', qty: 10 }, { itemId: 'crystal_shard', qty: 2 }], ['scissors']),
    packPiece('pack_street_lamp', 'Street lamp', '458/R458_Street_Lamp_1', 'anvil', [{ itemId: 'iron_ingot', qty: 6 }, { itemId: 'glass', qty: 4 }, { itemId: 'copper_ore', qty: 4 }], ['tongs', 'hammer']),
    packPiece('pack_palm_tree', 'Palm tree', '458/R458_Palm_Tree_1', 'table', [{ itemId: 'wood', qty: 24 }, { itemId: 'plant_fiber', qty: 20 }, { itemId: 'clay', qty: 8 }], ['saw', 'hammer']),
];

const SHOWPIECES: ReadonlySet<string> = new Set(PACK_SHOWPIECE_RECIPES.map(({ output }) => output.id));

/** Whether a piece of the packs is only to be made: no shop has it, and it has no price. */
export function isCraftOnly(ware: string): boolean {
    return furnitureConverts() && SHOWPIECES.has(ware);
}

/**
 * Furniture of the art packs that is made (owner's list, 2026-12-23). A table
 * of its own, for its pieces are no items: they are in no registry, go home
 * and are never sold. The shop
 * sells them too, but for the showpieces at the end; none is a prize.
 */
export const PACK_PIECE_RECIPES: readonly CraftRecipeDef[] = [
    packPiece('pack_low_stool', 'Low stool', '268/R268_Stool_1', 'table', [{ itemId: 'plank', qty: 10 }, { itemId: 'twigs', qty: 8 }], ['saw'], 'starter'),
    packPiece('pack_barrel', 'Barrel', '216/R216_Barrel_1', 'table', [{ itemId: 'plank', qty: 6 }, { itemId: 'nails', qty: 4 }], ['saw', 'hammer']),
    packPiece('pack_water_barrel', 'Water barrel', '417/R417_Barrel_2', 'table', [{ itemId: 'plank', qty: 6 }, { itemId: 'iron_ore', qty: 3 }], ['saw']),
    packPiece('pack_wooden_bucket', 'Wooden bucket', '258/R258_Bucket_1', 'table', [{ itemId: 'plank', qty: 5 }, { itemId: 'iron_ore', qty: 2 }], ['saw'], 'starter'),
    packPiece('pack_log', 'Log', '303/R303_Log_1', 'table', [{ itemId: 'wood', qty: 10 }], [], 'starter'),
    packPiece('pack_log_with_a_branch', 'Log with a branch', '303/R303_Log_2', 'table', [{ itemId: 'wood', qty: 8 }, { itemId: 'twigs', qty: 4 }], [], 'starter'),
    packPiece('pack_garden_fence', 'Garden fence', '267/R267_Fence_1', 'table', [{ itemId: 'plank', qty: 8 }, { itemId: 'twigs', qty: 14 }], ['saw', 'hammer'], 'starter'),
    packPiece('pack_low_fence', 'Low fence', '417/R417_Fence_1', 'table', [{ itemId: 'twigs', qty: 30 }, { itemId: 'plank', qty: 8 }], ['saw', 'hammer']),
    packPiece('pack_garden_bench', 'Garden bench', '117/R117_Bench_1', 'table', [{ itemId: 'plank', qty: 11 }, { itemId: 'nails', qty: 5 }, { itemId: 'twigs', qty: 12 }], ['saw', 'hammer']),
    packPiece('pack_step_ladder', 'Step ladder', '264/R264_Ladder_1', 'table', [{ itemId: 'plank', qty: 14 }, { itemId: 'nails', qty: 5 }, { itemId: 'twigs', qty: 16 }], ['saw', 'hammer']),
    packPiece('pack_round_table', 'Round table', '112/R112_Table_1', 'table', [{ itemId: 'plank', qty: 8 }, { itemId: 'nails', qty: 5 }], ['saw', 'hammer']),
    packPiece('pack_carved_table', 'Carved table', '120/R120_Table_1', 'table', [{ itemId: 'plank', qty: 14 }, { itemId: 'nails', qty: 5 }, { itemId: 'stone', qty: 6 }], ['saw', 'hammer']),
    packPiece('pack_open_shelf', 'Open shelf', '104/R104_Shelf_1', 'table', [{ itemId: 'plank', qty: 13 }, { itemId: 'nails', qty: 5 }], ['saw', 'hammer']),
    packPiece('pack_wall_shelf', 'Wall shelf', '105/R105_Shelf_1', 'table', [{ itemId: 'plank', qty: 13 }, { itemId: 'nails', qty: 5 }], ['saw', 'hammer']),
    packPiece('pack_bookcase', 'Bookcase', '151/R151_Bookcase_1', 'table', [{ itemId: 'plank', qty: 22 }, { itemId: 'nails', qty: 10 }, { itemId: 'stone', qty: 10 }], ['saw', 'hammer']),
    packPiece('pack_treasure_chest', 'Treasure chest', '118/R118_Chest_1', 'table', [{ itemId: 'plank', qty: 12 }, { itemId: 'nails', qty: 5 }, { itemId: 'gold_nugget', qty: 2 }], ['saw', 'hammer']),
    packPiece('pack_red_birdhouse', 'Red birdhouse', '469/R469_Birdhouse_2', 'table', [{ itemId: 'plank', qty: 4 }, { itemId: 'twigs', qty: 10 }, { itemId: 'feather', qty: 3 }], ['saw']),
    packPiece('pack_blue_birdhouse', 'Blue birdhouse', '469/R469_Birdhouse_3', 'table', [{ itemId: 'plank', qty: 4 }, { itemId: 'twigs', qty: 10 }, { itemId: 'feather', qty: 3 }], ['saw']),
    packPiece('pack_flower_box', 'Flower box', '267/R267_Box_With_Flowers_1', 'table', [{ itemId: 'plank', qty: 6 }, { itemId: 'twigs', qty: 10 }, { itemId: 'clay', qty: 10 }], ['saw']),
    packPiece('pack_seedling_stand', 'Seedling stand', '469/R469_Stand_for_Seedlings_1', 'table', [{ itemId: 'plank', qty: 8 }, { itemId: 'twigs', qty: 12 }, { itemId: 'clay', qty: 10 }], ['saw']),
    packPiece('pack_twig_basket', 'Twig basket', '268/R268_Basket_1', 'table', [{ itemId: 'twigs', qty: 16 }, { itemId: 'plant_fiber', qty: 4 }], [], 'starter'),
    packPiece('pack_carrying_basket', 'Carrying basket', '218/R218_Basket_1', 'table', [{ itemId: 'twigs', qty: 12 }, { itemId: 'plant_fiber', qty: 8 }], []),
    packPiece('pack_yellow_basket', 'Yellow basket', '104/R104_Basket_1', 'table', [{ itemId: 'twigs', qty: 10 }, { itemId: 'plant_fiber', qty: 8 }, { itemId: 'dye', qty: 1 }], []),
    packPiece('pack_clay_pot', 'Clay pot', '114/R114_Pot_1', 'potter', [{ itemId: 'clay', qty: 10 }], []),
    packPiece('pack_white_vase', 'White vase', '206/R206_Vase_1', 'potter', [{ itemId: 'clay', qty: 6 }, { itemId: 'sand', qty: 4 }], []),
    packPiece('pack_orange_vase', 'Orange vase', '271/R271_Vase_3', 'potter', [{ itemId: 'clay', qty: 14 }, { itemId: 'dye', qty: 1 }], []),
    packPiece('pack_blue_vase', 'Blue vase', '212/R212_Vase_1', 'potter', [{ itemId: 'clay', qty: 4 }, { itemId: 'glass', qty: 2 }], []),
    packPiece('pack_garden_stone', 'Garden stone', '267/R267_Stone_1', 'potter', [{ itemId: 'stone', qty: 16 }], ['chisel']),
    packPiece('pack_flat_garden_stone', 'Flat garden stone', '267/R267_Stone_3', 'potter', [{ itemId: 'stone', qty: 14 }], ['chisel']),
    packPiece('pack_candle', 'Candle', '120/R120_Candle_1', 'potter', [{ itemId: 'copper_ore', qty: 2 }, { itemId: 'clay', qty: 4 }, { itemId: 'string', qty: 1 }], []),
    packPiece('pack_three_candles', 'Three candles', '251/R251_Candles_1', 'potter', [{ itemId: 'clay', qty: 8 }, { itemId: 'copper_ore', qty: 2 }, { itemId: 'string', qty: 2 }], []),
    packPiece('pack_plant_on_a_stand', 'Plant on a stand', '108/R108_Plant_on_stand_1', 'potter', [{ itemId: 'plank', qty: 5 }, { itemId: 'clay', qty: 10 }, { itemId: 'plant_fiber', qty: 10 }], []),
    packPiece('pack_wall_clock', 'Wall clock', '119/R119_Clock_1', 'anvil', [{ itemId: 'plank', qty: 3 }, { itemId: 'copper_ore', qty: 5 }, { itemId: 'glass', qty: 1 }], ['tongs']),
    packPiece('pack_red_lantern', 'Red lantern', '418/R418_Lantern_1', 'loom', [{ itemId: 'twigs', qty: 10 }, { itemId: 'paper', qty: 2 }, { itemId: 'dye', qty: 1 }], ['scissors']),
    packPiece('pack_striped_cushion', 'Striped cushion', '456/R456_Cushion_1', 'sewing', [{ itemId: 'cloth', qty: 2 }, { itemId: 'wool_tuft', qty: 5 }], ['needle']),
    packPiece('pack_soft_bed', 'Soft bed', '319/R319_Pet_Bed_1', 'sewing', [{ itemId: 'cloth', qty: 3 }, { itemId: 'wool_tuft', qty: 8 }], ['needle']),
    ...PACK_SHOWPIECE_RECIPES,
];

const BY_ID: ReadonlyMap<string, CraftRecipeDef> = new Map([...CRAFT_RECIPES, ...PACK_PIECE_RECIPES].map(recipe => [recipe.id, recipe]));

export function getCraftRecipe(id: string): CraftRecipeDef | undefined {
    return BY_ID.get(id);
}

/** Whether a recipe is taught, sold and made: not one for furniture the art packs' took the place of, and one for theirs only once it did. */
export function isCraftOffered({ output }: CraftRecipeDef): boolean {
    if (output.kind === 'ware') return furnitureConverts();
    return !(output.kind === 'furniture' && isConvertedFurniture(output.id));
}

/** The recipes there are for a player, in table order. */
export function offeredCraftRecipes(): readonly CraftRecipeDef[] {
    return [...CRAFT_RECIPES, ...PACK_PIECE_RECIPES].filter(isCraftOffered);
}

/** The starter set (doc 53 §3.2), in table order. */
export function starterCraftRecipeIds(): string[] {
    return [...CRAFT_RECIPES, ...PACK_PIECE_RECIPES.filter(isCraftOffered)].filter(recipe => recipe.learn === 'starter').map(recipe => recipe.id);
}
