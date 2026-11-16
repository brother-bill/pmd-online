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
 *
 * `ItemDef.vaultEligible` is a leftover from a second, dropped market design
 * whose flag means very nearly the OPPOSITE (it is true for exactly the mega
 * stones, evolution items and key items this rule excludes). Filtering on it
 * is how this generator came to emit a table no consumer wanted. Deriving from
 * the doc's rule keeps the output tied to the vocabulary that shipped.
 *
 * Run:   pnpm run generate:market-items
 * Check: pnpm run validate:market-items   (drift guard; exits 1 on mismatch)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from '../src/app/shared/config/item-registry.ts';
import type { ItemDef } from '../src/app/shared/config/item-registry.ts';
import { getFurnitureDef } from '../src/app/features/home/config/furniture-registry.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TARGET = join(
    __dirname,
    '../../../libs/pmd-contracts/src/market-items.generated.ts',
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
const isVaultEligible = (item: ItemDef): boolean =>
    item.megaStone !== true &&
    item.evolutionItem !== true &&
    item.id !== POKE_MONEY_ITEM_ID &&
    // An item nobody can sell is not tradeable: the Watering Can (doc 31 D4)
    // is a one-time Wares buy with sellPrice 0, and api-time's
    // market-contracts.spec requires a positive refSell on every eligible
    // row — it failed the 2026-09-15 backend deploy on exactly that row.
    item.sellPrice > 0;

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
 */
const OFF_MARKET_CATEGORIES: ReadonlySet<ItemDef['category']> = new Set(['material', 'tool']);

/**
 * …and neither does a crafted-only piece (`source: 'craft'`, the stations a
 * recipe makes): the same ruling names "crafted-only pieces" beside the
 * materials. Omitted for the same byte-identical reason. The Crafting Table
 * is Kecleon's (`source: 'wares'`), so it is an ordinary furniture row.
 */
const isCraftedOnly = (item: ItemDef): boolean => getFurnitureDef(item.id)?.source === 'craft';

const rows = Object.values(ITEM_REGISTRY)
    .filter(item => !OFF_MARKET_CATEGORIES.has(item.category) && !isCraftedOnly(item))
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
//   vaultEligible = !megaStone && !evolutionItem && id !== 'poke_money'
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
        `✔ trade-rule table in sync (${rows.length} rules, ${eligibleCount} vault-eligible).`,
    );
} else {
    writeFileSync(TARGET, content);
    console.log(
        `Generated ${rows.length} trade rules (${eligibleCount} vault-eligible) into ${TARGET}`,
    );
}
