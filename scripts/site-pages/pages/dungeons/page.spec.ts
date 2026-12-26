import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DUNGEON_SPAWN_TABLES } from '../../../../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { DUNGEON_REGISTRY, dungeonLevel, rankBand, recommendedLevel } from '../../../../src/app/shared/config/dungeon-registry.ts';
import {
    DUNGEON_FLOOR_ROWS,
    FLOOR_GENERATION_SECTION_ID,
    dungeonFloorCell,
    floorGenerationBandFor,
    floorGenerationBands,
} from '../../../../src/app/features/wiki/lib/floor-generation.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { pages as itemPages } from '../items/page.ts';
import { pages as pokemonPages } from '../pokemon/page.ts';
import { englishWords, pages as wikiSectionPages, sectionPath } from '../wiki-sections/page.ts';
import { dungeonFloorLoot, hasOwnSignatures } from '../../../../src/app/features/wiki/lib/floor-loot.ts';
import { lootChance, lootItemName } from '../../../../src/app/features/wiki/wiki-floor-loot.content.ts';
import { floorItemTileOdds } from '../../../../src/app/shared/lib/items/treasure-rates.ts';
import { POKE_MONEY_ITEM_ID } from '../../../../src/app/shared/config/item-registry.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { FLOOR_LOOT_PATH, SIGNATURE_KIND, floorLootRows, itemPagePath, pages } from './page.ts';
import { DUNGEONS_PATH, mergeBands, percent, speciesPath, speciesSlug, wikiData } from './wiki-data.ts';

test('one page per registry dungeon, plus the hub under the wiki contents', () => {
    const emitted = pages();
    const [hub, ...rest] = emitted;
    assert.equal(hub.path, DUNGEONS_PATH);
    assert.equal(hub.parent, '/wiki/contents/');
    assert.ok(hub.hub);
    assert.deepEqual(rest.map(page => page.path), DUNGEON_REGISTRY.map(dungeon => `/wiki/dungeons/${dungeon.id}/`));
    assert.equal(rest[0].title, 'Tiny Woods: floors, Pokémon, boss | PMD Online Wiki');
    for (const page of rest) assert.ok(page.title.startsWith(page.h1), `${page.path}: the title starts with the dungeon's name`);
    for (const page of rest) assert.equal(page.parent, DUNGEONS_PATH);
});

test('titles, descriptions and h1s are unique across the dungeon and Pokémon pages', async () => {
    const all = [...pages(), ...(await pokemonPages())];
    for (const key of ['title', 'description', 'h1'] as const) {
        assert.equal(new Set(all.map(page => page[key])).size, all.length, key);
    }
});

test('the facts are the registry helpers', () => {
    for (const dungeon of wikiData().dungeons) {
        assert.equal(dungeon.recommendedLevel, recommendedLevel(dungeon.def.index));
        assert.equal(dungeon.rank, rankBand(dungeon.def.index));
        assert.equal(dungeon.name, dungeon.def.displayName, 'en.json names every registry dungeon as its displayName');
    }
    const { dungeons } = wikiData();
    assert.equal(dungeons[0].previous, null);
    assert.equal(dungeons.at(-1)!.next, null);
    assert.equal(dungeons[1].previous, dungeons[0]);
});

test('every spawn entry is listed, its floors inside the dungeon, a floorless one on every floor', () => {
    for (const dungeon of wikiData().dungeons) {
        const table = DUNGEON_SPAWN_TABLES[dungeon.def.id];
        assert.deepEqual(new Set(dungeon.spawns.map(spawn => spawn.species)), new Set(table.map(entry => entry.species)), dungeon.def.id);
        for (const entry of table) {
            const spawn = dungeon.spawns.find(s => s.species === entry.species)!;
            const [from, to] = entry.floors ?? [1, dungeon.floors];
            assert.ok(spawn.bands.some(([a, b]) => a <= from && to <= b), `${dungeon.def.id} ${entry.species}`);
            for (const [a, b] of spawn.bands) assert.ok(a >= 1 && b <= dungeon.floors && a <= b, `${dungeon.def.id} ${entry.species}`);
        }
    }
});

test('the helpers: bands merge, slugs are clean, percents read', () => {
    assert.deepEqual(mergeBands([[5, 7], [1, 3], [4, 4], [9, 9]]), [[1, 7], [9, 9]]);
    assert.equal(speciesSlug('Mr. Mime'), 'mr-mime');
    assert.equal(speciesSlug('Farfetch’d'), 'farfetchd');
    assert.equal(speciesSlug('Flabébé'), 'flabebe');
    assert.equal(percent(0.08199999999999999), '8.2%');
    assert.equal(percent(-0.1), '−10%');
    assert.equal(percent(0), '0%');
});

test('a dungeon page links its boss, every species found there and its neighbors', async () => {
    const all = [...pages(), ...(await pokemonPages())];
    const site = createSiteContext(all, await spaLinkTargets());
    for (const dungeon of wikiData().dungeons) {
        const page = all.find(p => p.path === dungeon.path)!;
        const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
        const hrefs = new Set([...doc.querySelectorAll('main a')].map(a => a.getAttribute('href')!));
        for (const href of hrefs) assert.ok(site.has(href), `${dungeon.path} links ${href}`);
        assert.ok(hrefs.has(speciesPath(dungeon.boss.species)), `${dungeon.path} boss`);
        for (const spawn of dungeon.spawns) assert.ok(hrefs.has(speciesPath(spawn.species)), `${dungeon.path} ${spawn.species}`);
        if (dungeon.previous) assert.ok(hrefs.has(dungeon.previous.path));
        if (dungeon.next) assert.ok(hrefs.has(dungeon.next.path));
    }
});

test('a dungeon page shows the floor settings of the band its dungeon level falls in, and links the whole table', async () => {
    const all = [...pages(), ...wikiSectionPages()];
    const site = createSiteContext(all, await spaLinkTargets());
    const bands = floorGenerationBands();
    const seen = new Set<number>();
    for (const dungeon of wikiData().dungeons) {
        const dl = dungeonLevel(dungeon.def.index);
        const band = floorGenerationBandFor(dl, bands);
        assert.ok(dl >= band.minDl && dl <= band.maxDl, dungeon.def.id);
        assert.ok(band.dungeons.includes(dungeon.def), `${dungeon.def.id} is listed in its band`);
        seen.add(band.minDl);
        const doc = parseHtml(renderPage(all.find(p => p.path === dungeon.path)!, site, { stylesheet: '/s.css' }));
        const section = doc.querySelector('section[aria-labelledby="floor-generation"]')!;
        assert.ok(section, dungeon.path);
        const rows = [...section.querySelectorAll('tbody tr')];
        assert.deepEqual(rows.map(tr => text(tr.children[0])), DUNGEON_FLOOR_ROWS.map(row => englishWords(row.label)));
        rows.forEach((tr, r) => {
            assert.equal(tr.children[0].getAttribute('scope'), 'row');
            assert.equal(text(tr.children[1]), dungeonFloorCell(DUNGEON_FLOOR_ROWS[r], dungeon.def, band).map(englishWords).join(' '), `${dungeon.def.id} ${DUNGEON_FLOOR_ROWS[r].id}`);
        });
        assert.ok(text(section).includes(`dungeon level ${dl}`), dungeon.path);
        assert.ok(section.querySelector(`a[href="${sectionPath(FLOOR_GENERATION_SECTION_ID)}"]`), `${dungeon.path} links the table`);
    }
    assert.ok(seen.size > 1, 'the quest spans more than one band');
});

test('a dungeon page lists what its floors lay, with the floor builder’s odds, and links the loot page', async () => {
    const all = [...pages(), ...wikiSectionPages(), ...itemPages()];
    const site = createSiteContext(all, await spaLinkTargets());
    assert.ok(site.has(FLOOR_LOOT_PATH), 'the loot section has a page');
    let split = 0;
    for (const dungeon of wikiData().dungeons) {
        const loot = dungeonFloorLoot(dungeon.def);
        const rows = floorLootRows(loot);
        // Every column is one run of floors, and its chances are the draw's: they add up to 1.
        loot.ranges.forEach((range, i) => {
            const sum = rows.reduce((total, row) => total + row.odds[i], 0);
            assert.ok(Math.abs(sum - 1) < 1e-9, `${dungeon.def.id} ${range.from}-${range.to} sums to ${sum}`);
            for (const row of rows) {
                if (row.itemId === POKE_MONEY_ITEM_ID) assert.equal(row.odds[i], BALANCE.moneyPileChance);
                else assert.ok(Math.abs(row.odds[i] - floorItemTileOdds(row.itemId, range.key)) < 1e-12, `${dungeon.def.id} ${row.itemId}`);
            }
        });
        if (loot.ranges.length > 1) split++;
        const doc = parseHtml(renderPage(all.find(p => p.path === dungeon.path)!, site, { stylesheet: '/s.css' }));
        const section = doc.querySelector('section[aria-labelledby="floor-items"]')!;
        assert.ok(section, dungeon.path);
        const trs = [...section.querySelectorAll('tbody tr')];
        assert.deepEqual(trs.map(tr => text(tr.children[0])), rows.map(row => lootItemName(row.itemId)), dungeon.path);
        trs.forEach((tr, r) => {
            assert.equal(tr.children.length, 2 + loot.ranges.length, dungeon.path);
            assert.deepEqual([...tr.children].slice(2).map(text), rows[r].odds.map(lootChance), `${dungeon.path} ${rows[r].itemId}`);
            const path = itemPagePath(rows[r].itemId);
            assert.equal(tr.querySelector('a')?.getAttribute('href'), path ?? undefined, `${dungeon.path} ${rows[r].itemId}`);
        });
        // Most common first.
        const best = rows.map(row => Math.max(...row.odds));
        for (let i = 1; i < best.length; i++) assert.ok(best[i] <= best[i - 1], `${dungeon.path} row ${i}`);
        for (const range of loot.ranges) {
            for (const id of range.signatures) assert.equal(rows.find(row => row.itemId === id)?.kind, SIGNATURE_KIND, `${dungeon.path} ${id}`);
            for (const row of range.lookalikes) assert.ok(text(section).includes(lootItemName(row.itemId)), `${dungeon.path} ${row.itemId}`);
        }
        assert.ok(section.querySelector(`a[href="${FLOOR_LOOT_PATH}"]`), `${dungeon.path} links the loot page`);
        // Our own signature items are never put down to an Explorers of Sky namesake.
        const signed = loot.ranges.some(range => range.signatures.length > 0);
        assert.equal(text(section).includes('named after an Explorers of Sky dungeon'), signed && !hasOwnSignatures(dungeon.def.id), dungeon.path);
        assert.equal(text(section).includes('signature items'), signed, dungeon.path);
    }
    assert.ok(split > 0, 'some dungeon changes its loot partway down, so its table has a column per run of floors');
});

const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
