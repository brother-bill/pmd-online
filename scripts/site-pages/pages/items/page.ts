/**
 * `/wiki/items/<category>/` (#5123): one page per item category of
 * `ITEM_REGISTRY`, under the `items` wiki section's page (`/wiki/items/`,
 * written by `pages/wiki-sections/`). Furniture is left out: its pages
 * belong to the home wiki (`wiki-home`). So is the Egg: it gets an Eggs
 * entry with the hatch (doc 91 §9, EG-6), not an item table. So are the
 * exclusive items (doc 88): the wiki's `exclusive-items` section
 * (`wiki-exclusive.content.ts`, /wiki/exclusive-items/) lists them by type
 * and by line of Pokémon, which is how a player looks for one. So are the
 * lookalikes (doc 06 §3.12): a row here says what `describeItem` says, which
 * for a lookalike is its disguise, so they are listed only in the wiki's
 * "Lookalike items" table (`LOOKALIKE_TABLE`), on the `/wiki/items/` page
 * `pages/wiki-sections/` writes, with what each really does.
 *
 * Each item is one table row, anchored by its id (`/wiki/items/seed/#warp_seed`):
 * - its icon, the first link of `itemIconChain` that is on the asset CDN. A
 *   static page runs no script, so it cannot walk the chain on a 404 the way
 *   `ItemIconComponent` does: a link still waiting on its upload
 *   (`PENDING_UPLOAD`) is passed over here.
 *   A `strip` icon (one row of square frames) is cropped to frame 0 with
 *   `object-fit` and `object-position` in a square box;
 * - its name and what it does, `describeItem` word for word. A TM's move, in
 *   those words, opens the move's own page (`moveLink`);
 * - who can trade it: a party trade by `TRADE_CATEGORY_RULES` (through
 *   `isTradeable`, which also refuses Poké), and Pelipper's Trade Post by
 *   `isVaultEligible`, the Post's own rule. They are two different rules,
 *   and the wiki's "Trading & the Trade Post" section explains both;
 * - how it compares with Explorers of Sky, from the wiki's `EXPLORERS_SAME`
 *   and `EXPLORERS_DIFFERENT`, shown as they are;
 * - once the bag's limits are on (`BALANCE.bagLimits`, doc 104 §8), how many
 *   one bag slot holds, on a page with an item that stacks.
 */
import { isVaultEligible } from '@singularity/pmd-contracts';

import { bagLimitCell, EXPLORERS_DIFFERENT, EXPLORERS_ITEM_PAGES, EXPLORERS_SAME } from '../../../../src/app/features/wiki/wiki.content.ts';
import { bagLimitFor } from '../../../../src/app/shared/config/bag-limits.config.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { describeItem, isHeldBackItem, isLookalike, ITEM_REGISTRY, type ItemCategoryId, type ItemDef } from '../../../../src/app/shared/config/item-registry.ts';
import { moveByName } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { itemIconChain, type ItemIcon } from '../../../../src/app/shared/lib/items/item-icon.ts';
import { isTradeable, TRADE_CATEGORY_RULES } from '../../../../src/app/shared/lib/items/item-trade.ts';
import { environment } from '../../../../src/environments/environment.prod.ts';
import { PENDING_UPLOAD } from '../../../assets/asset-refs.ts';
import { itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';
import { moveLink } from '../moves/page.ts';

/** The `items` wiki section's page, which these pages sit under. */
export const PARENT_PATH = '/wiki/items/';

/**
 * The categories with a page here. Furniture's are the home wiki's; the Egg's is EG-6's Eggs entry.
 * Exclusive items have a wiki section of their own, /wiki/exclusive-items/ (`wiki-exclusive.content.ts`).
 */
export type PageCategory = Exclude<ItemCategoryId, 'furniture' | 'egg' | 'exclusive'>;

/** The asset CDN the production build reads (`environment.prod.ts`), no trailing slash. */
export const ASSET_BASE = environment.assetBaseUrl.replace(/\/+$/, '');

/** The square an icon is drawn in, in CSS px. */
export const ICON_SIZE = 32;

interface CategoryCopy {
    /** The page's h1, and its label on the contents page and in the category list. */
    h1: string;
    /** The `<title>`: 10–60 characters. */
    title: string;
    /** The meta description: 70–160 characters. */
    description: string;
    /** The lede under the h1. */
    lede: string;
}

/**
 * The words for each category's page, in reading order. A mapped `Record`,
 * so a new `ItemCategoryId` does not compile until it has a page here (or
 * is left out next to furniture on purpose).
 */
export const CATEGORY_PAGES: Readonly<Record<PageCategory, CategoryCopy>> = {
    food: {
        h1: 'Food items',
        title: 'Food items | PMD Online wiki',
        description: 'Every food item in PMD Online, the free Pokémon Mystery Dungeon fan game: apples, Gummis and more, and what each one does.',
        lede: 'Food fills your Belly in a dungeon, and some of it does more: a Gummi raises IQ, and a few foods heal.',
    },
    berry: {
        h1: 'Berries',
        title: 'Berries | PMD Online wiki',
        description: 'Every Berry in PMD Online, the free Pokémon Mystery Dungeon fan game, with what each one does when eaten or thrown.',
        lede: 'Berries cure a status or restore HP or PP when eaten, and give their effect to whoever they hit when thrown.',
    },
    drink: {
        h1: 'Drinks',
        title: 'Drinks | PMD Online wiki',
        description: 'Every drink in PMD Online, the free Pokémon Mystery Dungeon fan game: Elixirs, stat drinks and what each one does.',
        lede: 'Drinks restore PP or Belly, raise stats for the rest of the floor, or raise one stat for good.',
    },
    seed: {
        h1: 'Seeds',
        title: 'Seeds | PMD Online wiki',
        description: 'Every seed in PMD Online, the free Pokémon Mystery Dungeon fan game, what it does eaten or thrown, and how it compares.',
        lede: 'Seeds are eaten for their effect, and many of them can be thrown to give it to a foe instead.',
    },
    orb: {
        h1: 'Wonder Orbs',
        title: 'Wonder Orbs | PMD Online wiki',
        description: 'Every Wonder Orb in PMD Online, the free Pokémon Mystery Dungeon fan game, what it does on a floor and how it compares.',
        lede: 'An Orb is used up at once, and works on the whole team, every foe in the room or the whole floor.',
    },
    held: {
        h1: 'Held items',
        title: 'Held items | PMD Online wiki',
        description: 'Every held item in PMD Online, the Pokémon Mystery Dungeon fan game: bands, scarves, specs, Mega Stones and evolution items.',
        lede: 'A team member holds one item at a time for its bonus. Mega Stones and evolution items are held items too.',
    },
    throwable: {
        h1: 'Throwing items',
        title: 'Throwing items | PMD Online wiki',
        description: 'Every throwing item in PMD Online, the free Pokémon Mystery Dungeon fan game: spikes, rocks, their damage and range.',
        lede: 'Throwing items are ammunition, thrown at a foe in a straight line or lobbed in an arc over walls. Poké, the money you pick up, is filed here too.',
    },
    tm: {
        h1: 'TMs',
        title: 'TMs | PMD Online wiki',
        description: 'Every TM in PMD Online, the free Pokémon Mystery Dungeon fan game, and the move each one teaches a member of your team.',
        lede: 'A TM teaches its move to a team member, once.',
    },
    key: {
        h1: 'Keys and the Link Box',
        title: 'Keys and the Link Box | PMD Online wiki',
        description: 'The Key and the Link Box in PMD Online, the free Pokémon Mystery Dungeon fan game: a sealed staircase and two linked moves.',
        lede: 'A Key opens a sealed staircase, and a Link Box links two of a team member’s moves together.',
    },
    box: {
        h1: 'Deposit boxes and the Treasure Box',
        title: 'Deposit boxes and the Treasure Box | PMD Online wiki',
        description: 'Every box in PMD Online, the free Pokémon Mystery Dungeon fan game: the deposit boxes and the Treasure Box, opened back in town.',
        lede: 'A box is carried out of a dungeon and opened by Xatu in the square. It is never used from the bag.',
    },
    material: {
        h1: 'Crafting materials',
        title: 'Crafting materials | PMD Online wiki',
        description: 'Every crafting material in PMD Online, the free Pokémon Mystery Dungeon fan game, spent at a crafting station to make things.',
        lede: 'Materials are gathered, bought or crafted, and most are spent at a crafting station.',
    },
    tool: {
        h1: 'Tools',
        title: 'Tools | PMD Online wiki',
        description: 'Every tool in PMD Online, the free Pokémon Mystery Dungeon fan game: the watering cans and the tools a recipe needs.',
        lede: 'A tool is kept, never used up: it lets you tend your garden, or make a recipe that names it.',
    },
};

/** The categories with a page, in reading order. */
export const PAGE_CATEGORIES = Object.keys(CATEGORY_PAGES) as PageCategory[];

/** The site path of a category's page. */
export function categoryPath(category: PageCategory): SitePath {
    return `${PARENT_PATH}${category}/`;
}

/** A category's items, by name. Never a lookalike: those are the wiki's `LOOKALIKE_TABLE`. Nor one nothing hands out yet. */
export function categoryItems(category: PageCategory): ItemDef[] {
    return Object.values(ITEM_REGISTRY)
        .filter(item => item.category === category && !isLookalike(item) && !isHeldBackItem(item))
        .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
}

/** The icon a row shows: the chain's first link the CDN has, or none. */
export function rowIcon(itemId: string): ItemIcon | undefined {
    return itemIconChain(itemId).find(icon => !Object.hasOwn(PENDING_UPLOAD, icon.path));
}

/** An icon's absolute URL on the CDN. */
export function iconUrl(icon: Pick<ItemIcon, 'path'>): string {
    return `${ASSET_BASE}/${icon.path.replace(/^\/+/, '')}`;
}

/**
 * The icon's `<img>`. The box is square, so a strip (square frames side by
 * side) scaled to `cover` fills it with its height and spills sideways, and
 * `object-position: left` keeps frame 0 in view. A still icon is `contain`ed.
 * The stylesheet's `height: auto` would size the box off the PNG instead, so
 * the size is set on the element as well.
 */
export function renderIcon(icon: ItemIcon, alt: string): Html {
    const fit = icon.strip ? 'object-fit: cover; object-position: left center' : 'object-fit: contain';
    return html`<img src="${iconUrl(icon)}" alt="${alt}" width="${ICON_SIZE}" height="${ICON_SIZE}" loading="lazy" style="width: ${ICON_SIZE}px; height: ${ICON_SIZE}px; ${fit}">`;
}

/** The trade cell's words. */
export function tradeText(itemId: string): string {
    const party = isTradeable(itemId) ? 'Yes' : 'No';
    const post = isVaultEligible(itemId) ? 'Yes' : 'No';
    return `In a party: ${party}. At the Trade Post: ${post}.`;
}

/** The words for a category's party trade rule. */
export function categoryTradeSentence(category: PageCategory): string {
    return TRADE_CATEGORY_RULES[category] === 'yes'
        ? 'You can hand these to a friend in your party.'
        : 'You cannot hand these to a friend in your party.';
}

/** What a row says when an item has not been checked against Explorers of Sky. */
export const NOT_COMPARED = 'Not compared yet.';
/** What a row says before the Bulbapedia link of an item that works as in Explorers of Sky. */
export const SAME_AS_EXPLORERS = 'Same as in Explorers of Sky.';

/** The Explorers of Sky cell. */
export function explorersCell(itemId: string): Html {
    const group = EXPLORERS_SAME[itemId];
    if (group) {
        const page = EXPLORERS_ITEM_PAGES[group];
        return html`${SAME_AS_EXPLORERS} <a href="${page.href}" rel="noopener">${page.label}</a>`;
    }
    return html`${EXPLORERS_DIFFERENT[itemId] ?? NOT_COMPARED}`;
}

/** What an item does, `describeItem` word for word; a TM's move in it links to the move. */
export function effectCell(item: ItemDef, site: SiteContext): Html {
    const words = describeItem(item.id);
    if (item.effect.kind !== 'teach-move') return html`${words}`;
    const { move } = item.effect;
    const facts = moveByName(move);
    const at = words.indexOf(move);
    if (!facts || at < 0) throw new Error(`${item.id}: no move to link called "${move}"`);
    return html`${words.slice(0, at)}${moveLink(facts, site)}${words.slice(at + move.length)}`;
}

/** Whether a category's table has the "Per bag slot" column. */
function showsBagLimits(items: readonly ItemDef[]): boolean {
    return BALANCE.bagLimits.enabled && items.some(item => bagLimitFor(item.id) !== undefined);
}

function row(item: ItemDef, site: SiteContext, limits: boolean): Html {
    const icon = rowIcon(item.id);
    return html`<tr id="${item.id}">
<td>${icon && renderIcon(icon, `${item.name} icon`)}</td>
<th scope="row">${item.name}</th>
<td>${effectCell(item, site)}</td>
<td>${tradeText(item.id)}</td>
<td>${explorersCell(item.id)}</td>${limits && html`<td>${bagLimitCell(item.id)}</td>`}
</tr>
`;
}

function categoryNav(current: PageCategory, site: SiteContext): Html {
    return html`<nav aria-label="Item categories">
<h2 id="item-categories">Other item categories</h2>
<ul>
${PAGE_CATEGORIES.filter(category => category !== current).map(
    category => html`<li>${site.link(categoryPath(category), CATEGORY_PAGES[category].h1)}</li>
`,
)}</ul>
</nav>
`;
}

function body(category: PageCategory, site: SiteContext): Html {
    const copy = CATEGORY_PAGES[category];
    const items = categoryItems(category);
    const limits = showsBagLimits(items);
    const count = items.length === 1 ? 'There is 1 item in this category.' : `There are ${items.length} items in this category.`;
    return html`<p class="site-lede">${copy.lede}</p>
<p>${count} ${categoryTradeSentence(category)} The Trade Post deals only in the goods it holds for you, so it has a rule of its own. Every item and its effect is in ${site.link(PARENT_PATH, 'Items & effects')}.</p>
<table>
<caption>${copy.h1} in PMD Online</caption>
<thead><tr><th scope="col">Icon</th><th scope="col">Item</th><th scope="col">What it does</th><th scope="col">Trade</th><th scope="col">Compared with Explorers of Sky</th>${limits && html`<th scope="col">Per bag slot</th>`}</tr></thead>
<tbody>
${items.map(item => row(item, site, limits))}</tbody>
</table>
${categoryNav(category, site)}`;
}

export function pages(): SitePage[] {
    return PAGE_CATEGORIES.map((category, index) => {
        const copy = CATEGORY_PAGES[category];
        const path = categoryPath(category);
        return {
            path,
            title: copy.title,
            description: copy.description,
            h1: copy.h1,
            parent: PARENT_PATH,
            hub: { label: copy.h1, order: index },
            body: site => body(category, site),
            jsonLd: site => [
                itemListNode(
                    `${copy.h1} in PMD Online`,
                    categoryItems(category).map(item => ({ name: item.name, url: `${site.url(path)}#${item.id}`, description: describeItem(item.id) })),
                ),
            ],
        };
    });
}
