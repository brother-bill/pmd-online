/**
 * Market item-table generator (design doc 24 §4.1, T6b).
 *
 * The Trade Post is server-authoritative, so api-time and the client must
 * agree — byte for byte — on which ids the server will mint, stock or accept a
 * listing for, and what Kecleon Imports asks for them. That agreement lives in
 * @singularity/pmd-contracts as `TRADE_RULES`, generated from the client's item
 * registry (the single source of prices) rather than hand-maintained on both
 * sides.
 *
 * WHY THIS IMPORTS APP SOURCE. `ITEM_REGISTRY` is not a literal: the furniture
 * and swatch registries are folded into it at RUNTIME, and prices come from
 * `furniturePrice()`/`swatchPrice()`. Reading the file as text — the trick
 * `audit-item-assets.ts` uses, correctly, for a literal-only asset sweep —
 * would miss all 252 furniture rows here. So the module has to evaluate, which
 * needs `scripts/ts-extension-resolver.mjs`; read that file's header for why
 * the workaround lives in the script layer instead of the app's tsconfig.
 *
 * THE RULE IS THE DOC'S, NOT `ItemDef.vaultEligible`. Doc 24 §4.1 states it:
 *
 *     vaultEligible = !megaStone && !evolutionItem && id !== POKE_MONEY_ITEM_ID
 *                     && sellPrice > 0   (unsellable one-time buys, 2026-09-15)
 *                     && !retired        (sold and found nowhere, 2026-12-12)
 *                     && !replaced       (old furniture, converted in the save it
 *                                         is in: it never changes hands)
 *                     && !forme item    (doc 109: from its own boss alone)
 *                     && !gender item   (doc 111: the Mirror Ribbon)
 *                     && !lookalike      (doc 06 §3.12: the lookalikes and the
 *                                         Plain Seed, #6643)
 *                     && !treasure box   (doc 88 §9 Q5: it holds nothing but
 *                                         exclusive items)
 *
 * `ItemDef.vaultEligible` is a leftover from a second, dropped market design
 * whose flag means very nearly the OPPOSITE (it is true for exactly the mega
 * stones, evolution items and key items this rule excludes). Filtering on it
 * is how this generator came to emit a table no consumer wanted. Deriving from
 * the doc's rule keeps the output tied to the vocabulary that shipped.
 *
 * WARES_CATALOG (#4598, the server owns Sudowoodo's day stock). api-time rolls
 * the Wares counter's day stock itself, and it has no item, accessory or
 * recipe registry, so the candidates it rolls from are emitted here, appended
 * after the trade rules. One row per thing the counter can roll:
 *
 *     furniture  every id `isWaresRollCandidate` accepts (an ITEM_REGISTRY
 *                furniture row with shopWeight > 0, not a mega stone, not
 *                `isCraftGated('furniture', id)`)
 *                id = item id, shelf = the furniture def's category,
 *                buyPrice / sellPrice / shopWeight = the ItemDef's,
 *                set = true when any FURNITURE_SETS row lists the id
 *                (the Wares set slots draw from these, owner 2026-11-24)
 *     wardrobe   `waresAccessories()` minus `isCraftGated('accessory', id)`
 *                id = wardrobeWareId(def.id), shelf 'wardrobe', slot = def.slot,
 *                buyPrice = wardrobePrice(def), sellPrice 0, shopWeight 1
 *     scroll     CRAFT_RECIPES and PACK_PIECE_RECIPES with learn 'scroll'
 *                id = scrollWareId(recipe.id), shelf 'workshop',
 *                buyPrice = BALANCE.crafting.scrollPrice, sellPrice 0,
 *                shopWeight 1
 *
 * Sorted by id in UTF-16 code-unit order (`<`, never `localeCompare`, which
 * is locale-dependent and treats ':' and '_' as ignorable), frozen, only
 * wardrobe rows carry a `slot` and only set-member furniture rows a `set`. Every helper above is imported from the app,
 * never restated, so a recipe or accessory added there changes this table
 * with no edit here.
 *
 * WHERE IT WRITES. `src/market-items.generated.ts` inside
 * `@singularity/pmd-contracts`, found by package resolution (`packageDir`),
 * so the generator works wherever the lib is mounted. It stays in
 * pmd-contracts because api-time reads the table from there. Once the
 * shared libs live in their own repositories (epic 74), every item, price,
 * accessory or recipe change that moves this table is a pmd-shared PR with
 * the regenerated file, plus a submodule pointer bump in each consumer
 * (pmd-online and api-time) before either deploys it.
 *
 * Run:   pnpm run generate:market-items
 * Check: pnpm run validate:market-items   (drift guard; exits 1 on mismatch)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID, isFormeItem, isLookalikeFamily } from '../src/app/shared/config/item-registry.ts';
import type { ItemDef } from '../src/app/shared/config/item-registry.ts';
import { isTreasureBox } from '../src/app/shared/config/treasure-box.config.ts';
import { getFurnitureDef } from '../src/app/shared/config/furniture-registry.ts';
import { FURNITURE_SETS } from '../src/app/features/home/config/furniture-sets.config.ts';
import { waresAccessories } from '../src/app/shared/config/accessories.config.ts';
import { BALANCE } from '../src/app/shared/config/balance.config.ts';
import { CRAFT_RECIPES, PACK_PIECE_RECIPES } from '../src/app/shared/config/craft-recipes.config.ts';
import { isReplacedFurniture } from '../src/app/shared/config/furniture-old.config.ts';
import {
    isCraftGated,
    isWaresRollCandidate,
    scrollWareId,
    wardrobePrice,
    wardrobeWareId,
} from '../src/app/shared/config/shops/shop.config.ts';
import { packageDir } from './package-dir.ts';

const TARGET = join(
    packageDir('@singularity/pmd-contracts', import.meta.url, { source: true }),
    'src/market-items.generated.ts',
);

/**
 * A floor, not a formality: the whole point of importing the registry rather
 * than scraping it is that the furniture rows arrive at runtime. If a refactor
 * breaks that fold, the table must fail loudly instead of quietly shipping a
 * market with no furniture in it.
 */
const MIN_ROWS = 380;
const MIN_FURNITURE_ROWS = 200;

/** doc 24 §4.1: progression-bound items out, and Poké is the wallet. */
/**
 * The Crafting Table joined the converted furniture on 2026-12-29, after the
 * table in pmd-contracts was made. Its row says what the server still says
 * until pmd-contracts is made anew; then this set goes. No player can list
 * one meanwhile: a converted piece is in no list of the bag.
 */
const LISTED_UNTIL_NEXT_TABLE: ReadonlySet<string> = new Set(['crafting_table']);

const isVaultEligible = (item: ItemDef): boolean =>
    item.megaStone !== true &&
    item.evolutionItem !== true &&
    item.id !== POKE_MONEY_ITEM_ID &&
    // An item nobody can sell is not tradeable: the Watering Can (doc 31 D4)
    // is a one-time Wares buy with sellPrice 0, and api-time's
    // market-contracts.spec requires a positive refSell on every eligible
    // row — it failed the 2026-09-15 backend deploy on exactly that row.
    item.sellPrice > 0 &&
    // A retired item (Heat Wave's TM, owner 2026-12-12) is sold and found
    // nowhere, so the server must not mint one as a Vault or board reward.
    // Its row stays, so a copy a player already holds keeps its prices.
    item.retired !== true &&
    // Old furniture the art packs' replaced: every copy is converted once, in
    // the save that holds it, so none may pass from one save to another.
    (item.replaced !== true || LISTED_UNTIL_NEXT_TABLE.has(item.id)) &&
    // A lookalike, or the Plain Seed only a Reviser Seed leaves behind
    // (doc 06 §3.12, #6643): never minted, never a board reward.
    !isLookalikeFamily(item) &&
    // An item that gives a Pokémon another forme (doc 109): its boss's alone.
    !isFormeItem(item.id) &&
    // The Mirror Ribbon (doc 111): off the Vault, as the evolution items are.
    item.genderItem !== true &&
    // The Treasure Box (doc 88 §9 Q5): the exclusive items' own box.
    !isTreasureBox(item.id);

/** doc 24 §4.1 price bands, keyed off the reference buy price. */
const bandFor = (refBuy: number): string =>
    refBuy < 100 ? 'common' : refBuy < 500 ? 'uncommon' : refBuy < 2000 ? 'rare' : 'unique';

/**
 * Crafting stock and tools never reach the market (doc 53 §1.4). The owner
 * settled it on 2026-10-04 (doc 53 §13 Q1): "materials should not be
 * tradeable on the market, but players can trade between each other in a
 * session" — so this is permanent, not a holding position, and it covers the
 * tools too. Player-to-player hand-offs are a separate in-session feature
 * and never touch this table.
 *
 * The rows are OMITTED rather than emitted `vaultEligible: false`. Either
 * keeps them off the Import stall, but omission is what keeps
 * `BOARD_REWARD_POOLS` and the stall byte-identical for every id that
 * existed before (pmd-contracts `board-rewards.ts` excludes the two
 * categories as well, for the day this filter is ever deleted). The one row
 * that leaves is the Watering Can's, which was never eligible.
 *
 * Explorers of Sky's exclusive items are left out the same way (doc 88 §9
 * Q5: EoS has no player market for them), so their 629 rows (EX-1a) left
 * the table byte-identical and needed no library change.
 */
const OFF_MARKET_CATEGORIES: ReadonlySet<ItemDef['category']> = new Set(['material', 'tool', 'exclusive']);

/**
 * …and neither does a crafted-only piece (`source: 'craft'`, the stations a
 * recipe makes): the same ruling names "crafted-only pieces" beside the
 * materials. Omitted for the same byte-identical reason. The Crafting Table
 * is Kecleon's (`source: 'wares'`), so it is an ordinary furniture row.
 */
const isCraftedOnly = (item: ItemDef): boolean => getFurnitureDef(item.id)?.source === 'craft';

/**
 * The lookalikes and the Plain Seed (doc 06 §3.12, #6643) are omitted too,
 * not emitted ineligible, for the materials' reason: an absent row keeps
 * `TRADE_RULES`, the Import stall and `BOARD_REWARD_POOLS` byte-identical,
 * so their arrival moves nothing in pmd-contracts. `isVaultEligible` refuses
 * them as well, for the day this filter is deleted.
 *
 * So is the Treasure Box (doc 88 §9 Q5, EX-4a), by its id: it holds nothing
 * but exclusive items, which are off the market, and its category `box` is
 * on it (the eight deposit boxes).
 *
 * And so are the items that give a Pokémon another forme (doc 109 §4, the
 * second trap): a held row is on the market by default, market items are what
 * the board pays, and a new row would move every notice's reward. The Mirror
 * Ribbon (doc 111) is a held row too, and is left out with them.
 */
const rows = Object.values(ITEM_REGISTRY)
    .filter(
        item =>
            !OFF_MARKET_CATEGORIES.has(item.category) &&
            !isCraftedOnly(item) &&
            !isLookalikeFamily(item) &&
            !isFormeItem(item.id) &&
            !item.genderItem &&
            !isTreasureBox(item.id),
    )
    .sort((a, b) => a.id.localeCompare(b.id));

if (rows.length < MIN_ROWS) {
    console.error(
        `✖ only ${rows.length} items in ITEM_REGISTRY (expected ≥ ${MIN_ROWS}) — ` +
            'the registry did not evaluate fully; refusing to write a truncated table.',
    );
    process.exit(1);
}
const furnitureRows = rows.filter(item => item.category === 'furniture').length;
if (furnitureRows < MIN_FURNITURE_ROWS) {
    console.error(
        `✖ only ${furnitureRows} furniture rows (expected ≥ ${MIN_FURNITURE_ROWS}) — ` +
            'FURNITURE_REGISTRY is no longer folded into ITEM_REGISTRY.',
    );
    process.exit(1);
}

/** One row the Wares counter can roll; the emitted shape, field for field. */
interface WaresRow {
    id: string;
    kind: 'furniture' | 'wardrobe' | 'scroll';
    shelf: string;
    slot?: 'hat' | 'face' | 'neck';
    set?: true;
    buyPrice: number;
    sellPrice: number;
    shopWeight: number;
}

/**
 * Every furniture id a set lists (`FURNITURE_SETS`, the app's sets table).
 * The flag is what api-time's two daily set slots draw from
 * (docs/art/furniture-sets-2026-11, "Set slots in the daily Wares roll"),
 * since pmd-contracts has no sets table of its own. A set added or edited
 * there therefore moves this file and api-time's roll.
 */
const SET_MEMBER_IDS: ReadonlySet<string> = new Set(FURNITURE_SETS.flatMap(set => set.members));

/**
 * The Wares floors, for the furniture floor's reason: each kind arrives from a
 * runtime fold (the furniture registry into ITEM_REGISTRY, the accessory and
 * recipe catalogues through their builders). A fold that comes back empty must
 * fail here, not ship a counter api-time can roll nothing from.
 */
const MIN_WARES_FURNITURE_ROWS = 140;
const MIN_WARES_WARDROBE_ROWS = 30;
const MIN_WARES_SCROLL_ROWS = 60;

const waresFurniture: WaresRow[] = Object.values(ITEM_REGISTRY)
    .filter(item => isWaresRollCandidate(item.id))
    .map(item => {
        const def = getFurnitureDef(item.id);
        if (!def) {
            console.error(
                `✖ Wares candidate "${item.id}" has no FURNITURE_REGISTRY row, so it has no shelf — ` +
                    'refusing to write a Wares catalog with a row api-time cannot place.',
            );
            process.exit(1);
        }
        return {
            id: item.id,
            kind: 'furniture',
            shelf: def.category,
            ...(SET_MEMBER_IDS.has(item.id) ? { set: true as const } : {}),
            buyPrice: item.buyPrice,
            sellPrice: item.sellPrice,
            shopWeight: item.shopWeight,
        };
    });
const waresWardrobe: WaresRow[] = waresAccessories()
    .filter(def => !isCraftGated('accessory', def.id))
    .map(def => ({
        id: wardrobeWareId(def.id),
        kind: 'wardrobe',
        shelf: 'wardrobe',
        slot: def.slot,
        buyPrice: wardrobePrice(def),
        sellPrice: 0,
        shopWeight: 1,
    }));
// None for furniture the art packs' took the place of: its recipe is made nowhere any more.
const waresScrolls: WaresRow[] = [...CRAFT_RECIPES, ...PACK_PIECE_RECIPES].filter(recipe => recipe.learn === 'scroll' && !(recipe.output.kind === 'furniture' && isReplacedFurniture(recipe.output.id))).map(recipe => ({
    id: scrollWareId(recipe.id),
    kind: 'scroll',
    shelf: 'workshop',
    buyPrice: BALANCE.crafting.scrollPrice,
    sellPrice: 0,
    shopWeight: 1,
}));

for (const [kind, count, floor] of [
    ['furniture', waresFurniture.length, MIN_WARES_FURNITURE_ROWS],
    ['wardrobe', waresWardrobe.length, MIN_WARES_WARDROBE_ROWS],
    ['scroll', waresScrolls.length, MIN_WARES_SCROLL_ROWS],
] as const) {
    if (count < floor) {
        console.error(
            `✖ only ${count} Wares ${kind} rows (expected ≥ ${floor}) — ` +
                'a registry fold broke; refusing to write a truncated Wares catalog.',
        );
        process.exit(1);
    }
}

const waresRows = [...waresFurniture, ...waresWardrobe, ...waresScrolls].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
);
for (let i = 1; i < waresRows.length; i++) {
    if (waresRows[i - 1].id === waresRows[i].id) {
        console.error(`✖ Wares id "${waresRows[i].id}" appears twice — the shelf prefixes no longer keep the kinds apart.`);
        process.exit(1);
    }
}

const waresBody = waresRows
    .map(row => {
        const slot = row.slot === undefined ? '' : `slot: ${JSON.stringify(row.slot)}, `;
        const set = row.set ? 'set: true, ' : '';
        return (
            `    { id: ${JSON.stringify(row.id)}, kind: ${JSON.stringify(row.kind)}, ` +
            `shelf: ${JSON.stringify(row.shelf)}, ${slot}${set}` +
            `buyPrice: ${row.buyPrice}, sellPrice: ${row.sellPrice}, shopWeight: ${row.shopWeight} },`
        );
    })
    .join('\n');

const body = rows
    .map(item => {
        // JSON.stringify, not a hand-rolled escaper: these ids and categories
        // are emitted as double-quoted TS literals, so the quoting rules are
        // JSON's exactly.
        const id = JSON.stringify(item.id);
        return (
            `    ${id}: { id: ${id}, category: ${JSON.stringify(item.category)}, ` +
            `refBuy: ${item.buyPrice}, refSell: ${item.sellPrice}, ` +
            `vaultEligible: ${isVaultEligible(item)}, ` +
            `band: ${JSON.stringify(bandFor(item.buyPrice))} },`
        );
    })
    .join('\n');

const content = `// GENERATED FILE — DO NOT EDIT BY HAND.
//
// Source: apps/pmd-online \`ITEM_REGISTRY\` (shared/config/item-registry.ts).
// Regenerate with \`pnpm run generate:market-items\` in apps/pmd-online and
// check for drift with \`pnpm run validate:market-items\` (ticket T6b adds both
// scripts; this table was generated by the same rule they encode).
//
// Why this file exists (design doc 24 §4.1): the SERVER has no item registry —
// \`ITEM_REGISTRY\` is client-only and 30k lines of gameplay data the API has no
// business carrying. The market needs exactly three facts per item: that it
// exists, its reference prices, and whether the server will ever mint, stock or
// accept a listing for it. That is this table and nothing more.
//
// The derivation rule, stated once so a reader can check the output:
//   refBuy        = ItemDef.buyPrice
//   refSell       = ItemDef.sellPrice
//   vaultEligible = !megaStone && !evolutionItem && id !== 'poke_money' && refSell > 0 && !retired && !replaced
//   band          = refBuy < 100 ? common : < 500 ? uncommon : < 2000 ? rare : unique
//
// Crafting materials, tools and crafted-only furniture have no row at all
// (pmd-online doc 53 §1.4): the owner ruled them off the market for good, and
// an absent row keeps the Import stall and the board's reward pools exactly
// as they were.
//
// "Vault-eligible" is a WHITELIST OF WHAT THE SERVER ITSELF CREATES, not a
// filter on anything a client sends — nothing enters the vault from a client
// payload (doc 24 §2.2). Mega stones and evolution items are excluded because
// they are progression-bound; Poké is the wallet, not an item.

/** Item classes the market prices against (design doc 24 §4.1). */
export type TradeBand = 'common' | 'uncommon' | 'rare' | 'unique';

export interface TradeRule {
    id: string;
    category: string;
    /** Kecleon Imports asks \`refBuy × importMarkup\`; the price ceiling scales off it. */
    refBuy: number;
    /** Kecleon Imports pays \`refSell × importBuyback\`; the price floor scales off it. */
    refSell: number;
    /** Whether the server will mint, stock, or accept a listing for this id. */
    vaultEligible: boolean;
    band: TradeBand;
}

export const TRADE_RULES: Readonly<Record<string, TradeRule>> = Object.freeze({
${body}
});

/** Every id the server will trade, sorted — the Import stall draws from this. */
export const VAULT_ELIGIBLE_ITEM_IDS: readonly string[] = Object.freeze(
    Object.values(TRADE_RULES)
        .filter(rule => rule.vaultEligible)
        .map(rule => rule.id),
);

/** The rule for an id, or undefined when the server has never heard of it. */
export function tradeRuleFor(itemId: string): TradeRule | undefined {
    return Object.prototype.hasOwnProperty.call(TRADE_RULES, itemId)
        ? TRADE_RULES[itemId]
        : undefined;
}

/** True only for ids the server is willing to mint, stock or list. */
export function isVaultEligible(itemId: string): boolean {
    return tradeRuleFor(itemId)?.vaultEligible === true;
}

// ─── Sudowoodo Wares (#4598) ───
//
// What the Wares counter can roll, so api-time rolls the day stock itself.
// Source: apps/pmd-online's item, furniture, accessory and recipe registries,
// through the shop's own helpers (shared/config/shops/shop.config.ts).
//
// The derivation rule, stated once so a reader can check the output:
//   furniture  isWaresRollCandidate(id): ITEM_REGISTRY category 'furniture',
//              shopWeight > 0, not a mega stone, not crafted-only
//              (isCraftGated('furniture', id)). shelf = the furniture def's
//              category; buyPrice, sellPrice, shopWeight = the ItemDef's.
//              set: true when a FURNITURE_SETS row (the app's sets table)
//              lists the id; the Wares set slots draw from those rows.
//   wardrobe   waresAccessories() minus isCraftGated('accessory', id).
//              id = 'wardrobe:' + accessory id, shelf 'wardrobe',
//              slot = the accessory's slot, buyPrice = its tier's
//              BALANCE.wardrobePrice, sellPrice 0, shopWeight 1.
//   scroll     CRAFT_RECIPES and PACK_PIECE_RECIPES with learn 'scroll'. id = 'scroll:' + recipe id,
//              shelf 'workshop', buyPrice = BALANCE.crafting.scrollPrice,
//              sellPrice 0, shopWeight 1.
//
// Sorted by id in UTF-16 code-unit order. Only wardrobe rows carry a slot,
// and only set-member furniture rows a set.

/** One row the Wares counter can roll (#4598). */
export interface WaresCatalogRow {
    id: string;
    kind: 'furniture' | 'wardrobe' | 'scroll';
    shelf: string;
    slot?: 'hat' | 'face' | 'neck';
    /** A member of a live furniture set: in the pool of the day's set slots. Furniture only. */
    set?: true;
    buyPrice: number;
    sellPrice: number;
    shopWeight: number;
}

const WARES_ROWS: WaresCatalogRow[] = [
${waresBody}
];

/** Every Wares candidate, sorted by id and frozen — api-time rolls the day's counter from this. */
export const WARES_CATALOG: readonly WaresCatalogRow[] = Object.freeze(
    WARES_ROWS.map(row => Object.freeze(row)),
);
`;

const eligibleCount = rows.filter(isVaultEligible).length;

if (process.argv.includes('--check')) {
    let current = '';
    try {
        current = readFileSync(TARGET, 'utf8');
    } catch {
        console.error(
            '✖ market-items.generated.ts is missing — run generate:market-items',
        );
        process.exit(1);
    }
    if (current !== content) {
        console.error(
            '✖ market-items.generated.ts is out of date with the item registry.\n' +
                '  Run: pnpm --filter @singularity/pmd-online generate:market-items',
        );
        process.exit(1);
    }
    console.log(
        `✔ trade-rule table in sync (${rows.length} rules, ${eligibleCount} vault-eligible, ` +
            `${waresRows.length} Wares rows).`,
    );
} else {
    writeFileSync(TARGET, content);
    console.log(
        `Generated ${rows.length} trade rules (${eligibleCount} vault-eligible) and ` +
            `${waresRows.length} Wares rows into ${TARGET}`,
    );
}
