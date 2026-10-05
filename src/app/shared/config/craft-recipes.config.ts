/**
 * The crafting recipe table (doc 53 §3.1, §4.2): what a station turns
 * materials into. Data only — what a player can make right now, and which
 * copies a craft spends, is `shared/lib/crafting/craft-resolver.ts`.
 *
 * Not the café's `RECIPES` (`recipes.config.ts`): that is the dish catalogue,
 * and a dish is never an item. These rows are named `CRAFT_RECIPES` so the
 * two can never be imported for each other.
 *
 * The rows are the refining steps, the sixteen tools, and the five crafted
 * stations plus the Tool Rack (doc 53 §4.2). Crafted furniture and wardrobe
 * pieces come with their own rows (doc 53 §10), which is why `output.kind`
 * already allows them.
 *
 * Quantities keep doc 53 §7's first invariant: what a recipe spends sells
 * for less than what it makes, so crafting a find always beats selling it
 * raw. `craft-recipes.config.spec.ts` holds every row to it.
 */

/** A crafting station (doc 53 §4.2). The Crafting Table is `table`. */
export type CraftStationId = 'table' | 'anvil' | 'sewing' | 'loom' | 'spinning' | 'potter';

/** Every station, in the order the dialog's tabs will show them. */
export const CRAFT_STATIONS: readonly CraftStationId[] = ['table', 'anvil', 'spinning', 'loom', 'sewing', 'potter'];

export interface CraftIngredient {
    /** An `ITEM_REGISTRY` id of any category except `tool`. */
    itemId: string;
    qty: number;
}

export interface CraftOutput {
    /** `item` and `furniture` name an `ITEM_REGISTRY` row, `accessory` an `ACCESSORIES` one. */
    kind: 'item' | 'furniture' | 'accessory';
    id: string;
    qty: number;
}

export interface CraftRecipeDef {
    /** Snake_case like item ids; the output's own id unless two recipes make it. */
    id: string;
    station: CraftStationId;
    /** Spent. Listed once per item id. */
    inputs: readonly CraftIngredient[];
    /** `tool` ids that must be owned. Never spent (doc 53 §1.1). */
    tools?: readonly string[];
    output: CraftOutput;
    /**
     * `starter`: known from the first Crafting Table (doc 53 §3.2), so every
     * starter is a `table` recipe. `scroll`: learned from a recipe scroll
     * (§3.3).
     */
    learn: 'starter' | 'scroll';
}

function item(id: string, qty = 1): CraftOutput {
    return { kind: 'item', id, qty };
}

/**
 * A station (or the Tool Rack), made at the Crafting Table and learned from a
 * scroll (doc 53 §4.2). A station never needs anything only it, or a station
 * made after it, can make: the Anvil is raw ore and wood, never ingots, so
 * the first anvil is reachable from the table alone.
 */
function station(id: string, inputs: readonly CraftIngredient[], tools: readonly string[]): CraftRecipeDef {
    return { id, station: 'table', inputs, tools, output: { kind: 'furniture', id, qty: 1 }, learn: 'scroll' };
}

/**
 * A tool, made at the table. Tools are a chain of their own: the Hammer is
 * the one made bare-handed, and every other tool needs it or a tool it made.
 */
function tool(
    id: string,
    inputs: readonly CraftIngredient[],
    tools: readonly string[],
    learn: CraftRecipeDef['learn'] = 'scroll',
): CraftRecipeDef {
    return { id, station: 'table', inputs, ...(tools.length ? { tools } : {}), output: item(id), learn };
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
        learn: 'scroll',
    },
    {
        id: 'cloth',
        station: 'loom',
        inputs: [{ itemId: 'plant_fiber', qty: 4 }],
        output: item('cloth'),
        learn: 'scroll',
    },
    {
        id: 'string',
        station: 'spinning',
        inputs: [{ itemId: 'wool_tuft', qty: 1 }],
        output: item('string', 2),
        learn: 'scroll',
    },
    {
        id: 'glass',
        station: 'potter',
        inputs: [{ itemId: 'sand', qty: 3 }],
        output: item('glass'),
        learn: 'scroll',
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
    tool('tongs', [{ itemId: 'iron_ore', qty: 2 }, { itemId: 'wood', qty: 1 }], ['hammer']),
    tool('axe', [{ itemId: 'wood', qty: 2 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer']),
    tool('pickaxe', [{ itemId: 'wood', qty: 2 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer']),
    tool('shovel', [{ itemId: 'plank', qty: 1 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer']),
    tool('chisel', [{ itemId: 'wood', qty: 1 }, { itemId: 'iron_ingot', qty: 1 }], ['hammer']),
    tool('needle', [{ itemId: 'iron_ingot', qty: 1 }], ['tongs']),
    tool('scissors', [{ itemId: 'iron_ingot', qty: 1 }], ['hammer']),
    tool('paintbrush', [{ itemId: 'twigs', qty: 2 }, { itemId: 'feather', qty: 2 }], []),
    tool('ruler', [{ itemId: 'plank', qty: 1 }], ['saw']),
    tool('glue', [{ itemId: 'leather', qty: 1 }, { itemId: 'shell', qty: 2 }], []),
    tool('net', [{ itemId: 'string', qty: 3 }, { itemId: 'twigs', qty: 2 }], ['scissors']),
    tool('recipe_scroll', [{ itemId: 'plant_fiber', qty: 4 }, { itemId: 'feather', qty: 1 }], []),
    tool('blueprint', [{ itemId: 'plant_fiber', qty: 4 }, { itemId: 'feather', qty: 1 }], ['ruler']),
    tool('toolbox', [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 4 }], ['hammer', 'saw']),

    // ─── stations (doc 53 §4.2) ───
    // Wheel → loom → machine is the textile chain: each needs what the one
    // before it makes. The Crafting Table itself is not here — it is bought
    // (doc 53 §2.3), because nothing can be crafted before there is one.
    station('anvil', [{ itemId: 'iron_ore', qty: 4 }, { itemId: 'wood', qty: 4 }], ['hammer']),
    station('spinning_wheel', [{ itemId: 'plank', qty: 3 }, { itemId: 'twigs', qty: 4 }], ['saw', 'hammer']),
    station('loom', [{ itemId: 'plank', qty: 4 }, { itemId: 'string', qty: 4 }], ['saw', 'hammer']),
    station(
        'sewing_machine',
        [{ itemId: 'iron_ingot', qty: 2 }, { itemId: 'nails', qty: 5 }, { itemId: 'cloth', qty: 1 }],
        ['hammer', 'needle'],
    ),
    station('potters_wheel', [{ itemId: 'clay', qty: 6 }, { itemId: 'plank', qty: 2 }], ['saw']),
    station('tool_rack', [{ itemId: 'plank', qty: 2 }, { itemId: 'nails', qty: 2 }], ['saw', 'hammer']),
];

const BY_ID: ReadonlyMap<string, CraftRecipeDef> = new Map(CRAFT_RECIPES.map(recipe => [recipe.id, recipe]));

export function getCraftRecipe(id: string): CraftRecipeDef | undefined {
    return BY_ID.get(id);
}

/** The starter set (doc 53 §3.2), in table order. */
export function starterCraftRecipeIds(): string[] {
    return CRAFT_RECIPES.filter(recipe => recipe.learn === 'starter').map(recipe => recipe.id);
}
