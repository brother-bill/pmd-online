import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { isVaultEligible } from '@singularity/pmd-contracts';

import { EXPLORERS_DIFFERENT, EXPLORERS_ITEM_PAGES, EXPLORERS_SAME } from '../../../../src/app/features/wiki/wiki.content.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { describeItem, isFormeItem, isHeldBackItem, isLookalike, ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from '../../../../src/app/shared/config/item-registry.ts';
import { itemIconChain } from '../../../../src/app/shared/lib/items/item-icon.ts';
import { TRADE_CATEGORY_RULES } from '../../../../src/app/shared/lib/items/item-trade.ts';
import { PENDING_UPLOAD } from '../../../assets/asset-refs.ts';
import { builtSite } from '../../core/built-site.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { pages as aboutPages } from '../about/page.ts';
import { pages as contentsPages } from '../contents/page.ts';
import { pages as ownMovePages } from '../move/page.ts';
import { movePath, pages as movePages } from '../moves/page.ts';
import { pages as sectionPages, sectionPath } from '../wiki-sections/page.ts';
import {
    ASSET_BASE,
    CATEGORY_PAGES,
    categoryPath,
    ICON_SIZE,
    NOT_COMPARED,
    PAGE_CATEGORIES,
    type PageCategory,
    PARENT_PATH,
    pages,
    renderIcon,
    SAME_AS_EXPLORERS,
} from './page.ts';

const spa = await spaLinkTargets();
const all = [...aboutPages(), ...contentsPages(), ...sectionPages(), ...movePages(), ...(await ownMovePages()), ...pages()];
const site = createSiteContext(all, spa);
const docs = new Map(pages().map(page => [page.path, parseHtml(renderPage(page, site, { stylesheet: '/s.css' }))]));
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const inRange = (value: string, low: number, high: number) => value.length >= low && value.length <= high;
const items = Object.values(ITEM_REGISTRY);
/**
 * Categories with no page here: furniture is the home wiki's, the Egg gets EG-6's Eggs entry (doc 91 §9),
 * and exclusive items have a wiki section of their own (`wiki-exclusive.content.ts`).
 */
const LEFT_OUT: readonly string[] = ['furniture', 'egg', 'exclusive'];
/** Every item with a row here: not furniture, the Egg or an exclusive item, not a lookalike (the wiki's own table, doc 06 §3.12), and not one nothing hands out yet (doc 111). */
const nonFurniture = items.filter(item => !LEFT_OUT.includes(item.category) && !isLookalike(item) && !isHeldBackItem(item));
const lookalikes = items.filter(item => isLookalike(item));

/** Every item row on every page: [page path, row]. */
const rows = [...docs].flatMap(([path, doc]) => [...doc.querySelectorAll('main tbody tr')].map(row => [path, row] as const));
const rowOf = (id: string) => rows.find(([, row]) => row.id === id)![1];

test('one page per item category but furniture, the Egg and exclusive items, under /wiki/items/', () => {
    const categories = [...new Set(items.map(item => item.category))].filter(category => !LEFT_OUT.includes(category)).sort();
    assert.deepEqual([...PAGE_CATEGORIES].sort(), categories);
    assert.ok(!(PAGE_CATEGORIES as string[]).includes('furniture'), 'furniture is the home wiki’s');
    assert.ok(!(PAGE_CATEGORIES as string[]).includes('egg'), 'the Egg is the Eggs entry’s');
    assert.ok(!(PAGE_CATEGORIES as string[]).includes('exclusive'), 'exclusive items are the wiki section’s, /wiki/exclusive-items/');
    const list = pages();
    assert.equal(list.length, PAGE_CATEGORIES.length);
    list.forEach((page, i) => {
        const category = PAGE_CATEGORIES[i];
        assert.equal(page.path, `/wiki/items/${category}/`);
        assert.equal(page.path, categoryPath(category));
        assert.equal(page.parent, PARENT_PATH);
        assert.equal(page.h1, CATEGORY_PAGES[category].h1);
        assert.deepEqual(page.hub, { label: page.h1, order: i });
    });
    assert.equal(PARENT_PATH, sectionPath('items'), 'the items wiki section’s page is the parent');
    assert.ok(site.page(PARENT_PATH), 'and it exists');
    assert.ok(site.page('/wiki/exclusive-items/'), 'so does the exclusive items section’s page');
});

test('titles, descriptions and h1s fit their ranges and are unique on the site', () => {
    for (const page of pages()) {
        assert.ok(inRange(page.title, 10, 60), `${page.path}: "${page.title}" (${page.title.length})`);
        assert.ok(inRange(page.description, 70, 160), `${page.path}: ${page.description.length} characters`);
    }
    for (const field of ['title', 'description', 'h1'] as const) {
        const values = all.map(page => page[field]);
        assert.equal(new Set(values).size, values.length, `${field}s are unique`);
    }
});

test('every item but furniture, the Egg, exclusive items and the lookalikes appears exactly once, on its own category’s page, and none of those does', () => {
    const ids = rows.map(([, row]) => row.id);
    assert.equal(ids.length, nonFurniture.length);
    assert.deepEqual([...ids].sort(), nonFurniture.map(item => item.id).sort());
    assert.equal(new Set(ids).size, ids.length, 'no item twice');
    for (const [path, row] of rows) assert.equal(path, categoryPath(ITEM_REGISTRY[row.id].category as PageCategory), row.id);
    for (const item of items.filter(i => LEFT_OUT.includes(i.category))) assert.ok(!ids.includes(item.id), item.id);
    // A lookalike's row would say what its disguise says (doc 06 §3.12).
    assert.ok(lookalikes.length >= 11, 'the lookalikes are in the registry');
    for (const item of lookalikes) assert.ok(!ids.includes(item.id), item.id);
    assert.equal(ids.includes('mirror_ribbon'), BALANCE.genderItem.dropsEnabled, 'the Mirror Ribbon has a row once it can be found');
});

test('the lookalikes are told, with what each really does, on the items section’s page', () => {
    const page = sectionPages().find(p => p.path === PARENT_PATH)!;
    const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
    const table = [...doc.querySelectorAll('main table')].find(t => text(t.querySelector('caption')) === 'Lookalike items');
    assert.ok(table, 'a "Lookalike items" table');
    const names = [...table.querySelectorAll('tbody th')].map(text);
    assert.deepEqual([...names].sort(), lookalikes.map(item => item.name).sort());
    const bodyRows: Element[] = [...table.querySelectorAll('tbody tr')];
    for (const item of lookalikes) {
        const tr = bodyRows.find(r => text(r.querySelector('th')) === item.name);
        assert.ok(tr, item.id);
        const cells: string[] = [...tr.children].map(cell => text(cell));
        assert.equal(cells[2], item.lookalike!.truth, item.id);
    }
});

test('each row is anchored by the item id and shows its name and describeItem, word for word', () => {
    for (const item of nonFurniture) {
        const row = rowOf(item.id);
        const name = row.querySelector('th')!;
        assert.equal(name.getAttribute('scope'), 'row');
        assert.equal(text(name), item.name);
        assert.equal(text(row.children[2]), describeItem(item.id).replace(/\s+/g, ' ').trim(), item.id);
    }
});

test('each TM links its move, once, to that move’s own page; no other item has a move link', () => {
    let tms = 0;
    for (const item of nonFurniture) {
        const links = [...rowOf(item.id).querySelectorAll('a[href^="/wiki/move"]')];
        if (item.effect.kind !== 'teach-move') {
            assert.equal(links.length, 0, item.id);
            continue;
        }
        tms++;
        assert.equal(links.length, 1, item.id);
        assert.equal(text(links[0]), item.effect.move);
        const href = links[0].getAttribute('href')!;
        assert.equal(href, movePath({ name: item.effect.move }), item.id);
        assert.equal(site.page(href)?.h1, item.effect.move, item.id);
    }
    assert.equal(tms, items.filter(item => item.category === 'tm').length);
    assert.ok(tms > 100, `${tms} TMs`);
});

test('rows are in name order on each page', () => {
    for (const doc of docs.values()) {
        const names = [...doc.querySelectorAll('main tbody th')].map(text);
        assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
    }
});

test('every icon is itemIconChain’s first link that is on the CDN, never one waiting on its upload, square, sized and with alt text', () => {
    for (const item of nonFurniture) {
        const chain = itemIconChain(item.id).filter(icon => !Object.hasOwn(PENDING_UPLOAD, icon.path));
        const img = rowOf(item.id).querySelector('img');
        if (chain.length === 0) {
            assert.equal(img, null, `${item.id} has no icon`);
            continue;
        }
        assert.ok(img, item.id);
        assert.equal(img.getAttribute('src'), `${ASSET_BASE}/${chain[0].path}`, item.id);
        assert.match(img.getAttribute('src')!, /^https:\/\/assets\.tahatime\.com\//);
        assert.equal(img.getAttribute('alt'), `${item.name} icon`);
        assert.equal(img.getAttribute('width'), String(ICON_SIZE));
        assert.equal(img.getAttribute('height'), String(ICON_SIZE));
        const style = img.getAttribute('style') ?? '';
        assert.match(style, chain[0].strip ? /object-fit: cover; object-position: left center/ : /object-fit: contain/, item.id);
    }
    // Every row has an icon today; a row without one would be a registry gap worth seeing.
    assert.ok(nonFurniture.every(item => itemIconChain(item.id).length > 0));
});

test('a strip icon is cropped to its first frame; a still one is contained', () => {
    const doc = (markup: string) => parseHtml(`<!DOCTYPE html><html><body>${markup}</body></html>`).querySelector('img')!;
    const strip = doc(String(renderIcon({ path: 'objects/lamp.png', strip: true }, 'Lamp icon')));
    assert.equal(strip.getAttribute('src'), `${ASSET_BASE}/objects/lamp.png`);
    assert.equal(strip.getAttribute('alt'), 'Lamp icon');
    assert.equal(strip.getAttribute('style'), `width: ${ICON_SIZE}px; height: ${ICON_SIZE}px; object-fit: cover; object-position: left center`);
    const still = doc(String(renderIcon({ path: 'item/apple.png', strip: false }, 'Apple icon')));
    assert.equal(still.getAttribute('style'), `width: ${ICON_SIZE}px; height: ${ICON_SIZE}px; object-fit: contain`);
});

test('the trade cell follows TRADE_CATEGORY_RULES for a party, and the Post’s own rule for the Trade Post', () => {
    for (const item of nonFurniture) {
        const party = TRADE_CATEGORY_RULES[item.category] === 'yes' && item.id !== POKE_MONEY_ITEM_ID && !isFormeItem(item.id);
        assert.equal(text(rowOf(item.id).children[3]), `In a party: ${party ? 'Yes' : 'No'}. At the Trade Post: ${isVaultEligible(item.id) ? 'Yes' : 'No'}.`, item.id);
    }
    assert.match(text(rowOf(POKE_MONEY_ITEM_ID).children[3]), /^In a party: No\./, 'Poké is never traded');
    assert.match(text(rowOf('blue_orb').children[3]), /^In a party: No\./, 'a form item comes from its own boss alone');
    for (const category of PAGE_CATEGORIES) {
        const lede = text(docs.get(categoryPath(category))!.querySelector('main .site-lede + p'));
        assert.ok(lede.includes(TRADE_CATEGORY_RULES[category] === 'yes' ? 'You can hand these' : 'You cannot hand these'), category);
    }
});

test('the Explorers of Sky cell reads EXPLORERS_SAME and EXPLORERS_DIFFERENT as they are', () => {
    let same = 0;
    let different = 0;
    for (const item of nonFurniture) {
        const cell = rowOf(item.id).children[4];
        const group = EXPLORERS_SAME[item.id];
        if (group) {
            same++;
            const link = cell.querySelector('a')!;
            assert.equal(link.getAttribute('href'), EXPLORERS_ITEM_PAGES[group].href);
            assert.equal(link.getAttribute('rel'), 'noopener');
            assert.equal(text(cell), `${SAME_AS_EXPLORERS} ${EXPLORERS_ITEM_PAGES[group].label}`);
        } else if (EXPLORERS_DIFFERENT[item.id]) {
            different++;
            assert.equal(text(cell), EXPLORERS_DIFFERENT[item.id]);
        } else {
            assert.equal(text(cell), NOT_COMPARED, item.id);
        }
    }
    // Every compared item has a page here, so none of them is lost.
    assert.equal(same, Object.keys(EXPLORERS_SAME).length);
    assert.equal(different, Object.keys(EXPLORERS_DIFFERENT).length);
});

test('every page links back to /wiki/items/ and to each other category page', () => {
    for (const [path, doc] of docs) {
        const hrefs = [...doc.querySelectorAll('main a')].map(a => a.getAttribute('href'));
        assert.ok(hrefs.includes(PARENT_PATH), path);
        for (const category of PAGE_CATEGORIES) {
            if (categoryPath(category) !== path) assert.ok(hrefs.includes(categoryPath(category)), `${path} -> ${category}`);
        }
    }
});

test('the ItemList carries every row, in order, with its anchor', () => {
    for (const page of pages()) {
        const nodes = typeof page.jsonLd === 'function' ? page.jsonLd(site) : page.jsonLd!;
        const list = nodes.find(node => node['@type'] === 'ItemList')!;
        const elements = list.itemListElement as { name: string; url: string }[];
        const shown = [...docs.get(page.path)!.querySelectorAll('main tbody tr')];
        assert.equal(list.numberOfItems, shown.length);
        assert.deepEqual(elements.map(entry => entry.url), shown.map(row => `https://pmd-online.com${page.path}#${row.id}`));
    }
});

test('the build writes every category page, lists each in sitemap.xml, and its check passes', async () => {
    const { outDir, result } = await builtSite();
    assert.deepEqual(result.problems, []);
    for (const category of PAGE_CATEGORIES) {
        assert.ok(result.written.includes(`/wiki/items/${category}/index.html`), category);
        assert.ok(result.sitemapUrls.includes(`https://pmd-online.com/wiki/items/${category}/`), category);
    }
    const contents = parseHtml(readFileSync(join(outDir, 'wiki/contents/index.html'), 'utf8'));
    for (const category of PAGE_CATEGORIES) {
        assert.ok(contents.querySelector(`main a[href="${categoryPath(category)}"]`), `contents lists ${category}`);
    }
});

test('with bag limits on, a page with an item that stacks says how many one bag slot holds, and with them off no page does (doc 104 §8)', () => {
    const headings = (doc: Document) => [...doc.querySelectorAll('main thead th')].map(text);
    const draw = (category: PageCategory) =>
        parseHtml(renderPage(pages().find(page => page.path === categoryPath(category))!, site, { stylesheet: '/s.css' }));
    const config = BALANCE.bagLimits as { enabled: boolean };
    const shipped = config.enabled;
    try {
        config.enabled = false;
        for (const category of PAGE_CATEGORIES) assert.ok(!headings(draw(category)).includes('Per bag slot'), category);
        config.enabled = true;
        const seeds = draw('seed');
        assert.equal(headings(seeds).at(-1), 'Per bag slot');
        const last = (id: string) => text([...seeds.querySelectorAll('main tbody tr')].find(row => row.id === id)?.lastElementChild);
        assert.equal(last('reviver_seed'), '10');
        assert.equal(last('quick_seed'), '5');
        assert.ok(!headings(draw('held')).includes('Per bag slot'), 'nothing held stacks');
    } finally {
        config.enabled = shipped;
    }
});
