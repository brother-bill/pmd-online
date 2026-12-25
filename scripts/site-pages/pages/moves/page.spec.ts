import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { isMoveImplemented } from '../../../../src/app/features/dungeon/lib/turn-system/move-support.ts';
import {
    accuracyText,
    inGameText,
    learnedMoves,
    MOVE_TYPES,
    moveAnchor,
    moveByName,
    moveFacts,
    RANGE_MEANINGS,
    RULE_POWER,
} from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { BLOCKED_MOVES, MOVE_SUPPORT } from '../../../../src/app/features/wiki/wiki.content.ts';
import { getPMDMove, moveDetails, pmdGenerations } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-adapter.ts';
import { PMD_MOVE_DATA } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts';
import { PMD_MOVE_DESCRIPTIONS } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-descriptions.ts';
import { PMD_MOVE_OVERRIDES } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-overrides.ts';
import { levelUpLearnset } from '../../../../src/app/shared/lib/pokemon-data/pmd-learnset.ts';
import { builtSite } from '../../core/built-site.ts';
import { parseHtml, releaseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { discussLinks } from '../../core/spec-fixtures.ts';
import { pages as aboutPages } from '../about/page.ts';
import { pages as contentsPages } from '../contents/page.ts';
import { pages as dungeonPages } from '../dungeons/page.ts';
import { wikiData } from '../dungeons/wiki-data.ts';
import { pages as movePages } from '../move/page.ts';
import { pages as pokemonPages, EVOLVING_LEVEL, LEARNED, SKIPPED } from '../pokemon/page.ts';
import { pages as sectionPages, sectionPath } from '../wiki-sections/page.ts';
import { MOVE_LIST_CAPTION, MOVE_LIST_HEADINGS } from './move-list.ts';
import { moveHref, movePath, noPageText, PARENT_PATH, pages, rangeLabel, typePath } from './page.ts';

const spa = await spaLinkTargets();
const pokemon = await pokemonPages();
const all = [...aboutPages(), ...contentsPages(), ...sectionPages(), ...dungeonPages(), ...pokemon, ...(await movePages()), ...pages()];
const site = createSiteContext(all, spa);
const docs = new Map(pages().map(page => [page.path, parseHtml(renderPage(page, site, { stylesheet: '/s.css' }))]));
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const inRange = (value: string, low: number, high: number) => value.length >= low && value.length <= high;
const dexMoves = [...pmdGenerations.get(9).moves];

/** Every move row on every type page: [page path, row]. */
const rows = [...docs].flatMap(([path, doc]) => [...doc.querySelectorAll('main tbody tr')].map(row => [path, row] as const));
/** A dex move's row. */
const rowOf = (name: string) => rows.find(([, row]) => row.id === moveAnchor(name))![1];

test('one page per type, under the moves wiki section’s page', () => {
    const list = pages();
    assert.equal(list.length, MOVE_TYPES.length);
    assert.equal(new Set(MOVE_TYPES).size, 18);
    list.forEach((page, i) => {
        const type = MOVE_TYPES[i];
        assert.equal(page.path, `/wiki/moves/${type.toLowerCase()}/`);
        assert.equal(page.path, typePath(type));
        assert.equal(page.parent, PARENT_PATH);
        assert.equal(page.h1, `${type} moves`);
        assert.deepEqual(page.hub, { label: page.h1, order: i });
    });
    assert.equal(PARENT_PATH, sectionPath('moves'), 'the moves wiki section owns /wiki/moves/');
    assert.ok(site.page(PARENT_PATH), 'and its page exists');
});

test('the types are exactly the ones the engine’s moves have', () => {
    const types = new Set(dexMoves.map(move => getPMDMove(move.name).type));
    assert.deepEqual([...types].sort(), [...MOVE_TYPES].sort());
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

test('every move appears exactly once, on its own type’s page', () => {
    assert.equal(moveAnchor('Hidden Power Bug'), 'hiddenpowerbug', 'the Hidden Power types share a dex id, not an anchor');
    const ids = rows.map(([, row]) => row.id);
    assert.equal(ids.length, dexMoves.length);
    assert.equal(ids.length, MOVE_SUPPORT.total, 'the moves the wiki’s Moves section counts');
    assert.equal(new Set(ids).size, ids.length, 'no move twice');
    assert.deepEqual([...ids].sort(), dexMoves.map(move => moveAnchor(move.name)).sort());
    for (const move of dexMoves) {
        const [path] = rows.find(([, row]) => row.id === moveAnchor(move.name))!;
        assert.equal(path, typePath(getPMDMove(move.name).type), move.name);
    }
});

test('rows are in name order on each page', () => {
    for (const doc of docs.values()) {
        const names = [...doc.querySelectorAll('main tbody th')].map(text);
        assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
    }
});

test('each row shows the engine’s category, power, accuracy, PP and range', () => {
    for (const dex of dexMoves) {
        const move = getPMDMove(dex.name);
        const cells = rowOf(dex.name).children;
        assert.equal(cells[0].getAttribute('scope'), 'row');
        assert.equal(text(cells[0]), dex.name);
        assert.equal(text(cells[1]), move.category, dex.name);
        const power = text(cells[2]);
        if (move.category === 'Status') assert.equal(power, '—', dex.name);
        else if (PMD_MOVE_OVERRIDES[dex.id]?.damageRule) assert.ok(Object.values(RULE_POWER).includes(power as never), `${dex.name}: ${power}`);
        else assert.equal(power, String(move.basePower), dex.name);
        assert.equal(text(cells[3]), accuracyText(move.accuracy), dex.name);
        assert.equal(text(cells[4]), String(move.maxPp), dex.name);
        assert.equal(text(cells[5]), rangeLabel(move.range), dex.name);
    }
});

test('PP and a sure hit are the generated Explorers of Sky data where no hand override says otherwise', () => {
    let checked = 0;
    for (const dex of dexMoves) {
        const data = PMD_MOVE_DATA[dex.id];
        if (!data) continue;
        const override = PMD_MOVE_OVERRIDES[dex.id];
        const cells = rowOf(dex.name).children;
        if (data.pmdPp !== undefined && override?.pmdPp === undefined) assert.equal(text(cells[4]), String(data.pmdPp), dex.name);
        if (data.pmdAccuracy === 0 && override?.pmdAccuracy === undefined) assert.equal(text(cells[3]), 'Sure hit', dex.name);
        checked++;
    }
    assert.ok(checked > 400, `${checked} generated rows checked`);
});

test('the description is this game’s own line where it has one', () => {
    let own = 0;
    for (const dex of dexMoves) {
        const cell = text(rowOf(dex.name).children[6]).replace(/ ?Discuss$/, '');
        assert.equal(cell, (moveDetails(dex.name).description ?? '').replace(/\s+/g, ' ').trim(), dex.name);
        const line = PMD_MOVE_OVERRIDES[dex.id]?.pmdDescription ?? PMD_MOVE_DESCRIPTIONS[dex.id];
        if (line) {
            assert.equal(cell, line.replace(/\s+/g, ' ').trim(), dex.name);
            own++;
        }
    }
    assert.ok(own > 400, `${own} moves carry this game’s line`);
});

test('the implemented and withheld split is the engine’s, with the wiki’s reasons', () => {
    let works = 0;
    const withheld = new Map<string, string[]>();
    for (const dex of dexMoves) {
        const cell = text(rowOf(dex.name).children[7]);
        if (isMoveImplemented(dex.name)) {
            // A move that works and has no page of its own says why, after the word.
            const why = noPageText(moveByName(dex.name)!, site);
            assert.equal(cell, why ? `Works. ${why}.` : 'Works', dex.name);
            works++;
            continue;
        }
        const match = /^Withheld: (.+)$/.exec(cell);
        assert.ok(match, `${dex.name}: ${cell}`);
        withheld.set(match[1], [...(withheld.get(match[1]) ?? []), dex.name]);
    }
    assert.equal(works, MOVE_SUPPORT.implemented);
    assert.equal(rows.length - works, MOVE_SUPPORT.total - MOVE_SUPPORT.implemented);
    // The in-game wiki's table, row for row: reason, count, names.
    assert.deepEqual(
        [...withheld].map(([reason, names]) => [reason, String(names.length), [...names].sort().join(', ')]).sort(),
        BLOCKED_MOVES.rows.map(row => [...row]).sort(),
    );
    assert.equal(inGameText({ implemented: true, withheldReason: undefined }), 'Works');
});

test('every row has the Discuss link to its own move, under what the move does and in no column of its own', () => {
    for (const [path, doc] of docs) {
        const shown = [...doc.querySelectorAll('main tbody tr')];
        assert.deepEqual(discussLinks(doc), shown.map(row => ({ key: `move:${row.id}`, row: text(row.children[0]) })), path);
        for (const row of shown) assert.equal(text(row.children[6].lastElementChild), 'Discuss', row.id);
        // A ninth column makes the page scroll sideways at 1024px (page.ts).
        assert.equal(doc.querySelectorAll('main thead th').length, 8, path);
    }
});

test('a row’s name opens the move’s own page when it has one, and is plain text when it has none', () => {
    let linked = 0;
    for (const move of moveFacts()) {
        const link = rowOf(move.name).querySelector('th a');
        const own = site.page(movePath(move));
        assert.equal(link?.getAttribute('href'), own?.path, move.name);
        if (own) linked++;
    }
    assert.equal(linked, 757);
});

test('each page explains the range words it uses and links every other type', () => {
    for (const [path, doc] of docs) {
        const legend = text(doc.querySelector('#range-words + ul'));
        const used = new Set([...doc.querySelectorAll('main tbody tr')].map(row => text(row.children[5])));
        for (const [range, meaning] of Object.entries(RANGE_MEANINGS)) {
            const label = rangeLabel(range as keyof typeof RANGE_MEANINGS);
            assert.equal(legend.includes(`${label}: ${meaning}.`), used.has(label), `${path}: ${label}`);
        }
        const hrefs = [...doc.querySelectorAll('main a')].map(a => a.getAttribute('href'));
        assert.ok(hrefs.includes(PARENT_PATH), path);
        for (const type of MOVE_TYPES) if (typePath(type) !== path) assert.ok(hrefs.includes(typePath(type)), `${path} -> ${type}`);
    }
});

test('the Moves page lists every move once, by name, each opening its own page, or its row on its type’s page and saying why it has none', () => {
    const doc = parseHtml(renderPage(site.page(PARENT_PATH)!, site, { stylesheet: '/s.css' }));
    const list = doc.querySelector('main table.site-move-list')!;
    assert.equal(list, doc.querySelector('main table'), 'the list comes first');
    assert.equal(text(list.querySelector('caption')), MOVE_LIST_CAPTION);
    assert.deepEqual([...list.querySelectorAll('thead th')].map(text), [...MOVE_LIST_HEADINGS]);
    const listed = [...list.querySelectorAll('tbody tr')];
    assert.equal(listed.length, 892);
    assert.equal(listed.length, MOVE_SUPPORT.total);
    assert.deepEqual(listed.map(row => text(row.querySelector('th a'))), moveFacts().map(move => move.name));
    const reasons = new Map<string, number>();
    moveFacts().forEach((move, i) => {
        const cells = [...listed[i].children];
        const href = cells[0].querySelector('a')!.getAttribute('href')!;
        const own = site.page(movePath(move));
        assert.equal(href, own ? own.path : moveHref(move), move.name);
        const [path, id] = moveHref(move).split('#');
        assert.ok(docs.get(path)?.getElementById(id), `${move.name} still has its row at ${path}#${id}`);
        // The same facts, in the same words, as its row on its type's page.
        const target = [...rowOf(move.name).children].map(text);
        assert.deepEqual(cells.slice(1).map(text), [move.type, ...target.slice(1, 6)], move.name);
        const note = cells[0].querySelector('small');
        assert.equal(note === null, own !== undefined, `${move.name}: a note exactly when it has no page`);
        if (!note) return;
        assert.equal(target[7], move.implemented ? `Works. ${text(note)}.` : text(note), move.name);
        const reason = text(note).startsWith('Withheld: ') ? 'withheld' : text(note);
        reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    });
    assert.deepEqual(Object.fromEntries(reasons), {
        withheld: MOVE_SUPPORT.total - MOVE_SUPPORT.implemented,
        'No Pokémon learns it here: it is a Max Move': 19,
        'No Pokémon learns it here: it is a Z-Move': 35,
        'No Pokémon learns it here: it is what a Pokémon does with no PP left': 1,
        'No Pokémon learns it here': 31,
    });
    assert.equal(list.querySelectorAll('[id]').length, 0, 'the headings under the list keep their names to themselves');
});

test('the Moves page links the 18 type pages, by type, before the list', () => {
    const doc = parseHtml(renderPage(site.page(PARENT_PATH)!, site, { stylesheet: '/s.css' }));
    const nav = doc.querySelector('main nav.site-keyed-links')!;
    assert.equal(nav.getAttribute('aria-label'), 'Moves by type');
    assert.equal(text(nav.querySelector('p')), 'Moves by type');
    const links = [...nav.querySelectorAll('li a')];
    assert.deepEqual(links.map(a => [text(a), a.getAttribute('href')]), MOVE_TYPES.map(type => [type, typePath(type)]));
    for (const link of links) assert.ok(docs.has(link.getAttribute('href')!), text(link));
    assert.ok(nav.compareDocumentPosition(doc.querySelector('main table')!) & 4, 'before the list');
});

test('drawn as blocks on a phone, the list still says which column a fact is from and that it is a table', () => {
    const doc = parseHtml(renderPage(site.page(PARENT_PATH)!, site, { stylesheet: '/s.css' }));
    const list = doc.querySelector('.site-move-list')!;
    const roles = (selector: string) => [...new Set([...list.querySelectorAll(selector)].map(node => node.getAttribute('role')))];
    assert.equal(list.getAttribute('role'), 'table');
    assert.deepEqual(roles('thead, tbody'), ['rowgroup']);
    assert.deepEqual(roles('tr'), ['row']);
    assert.deepEqual(roles('thead th'), ['columnheader']);
    assert.deepEqual(roles('tbody th'), ['rowheader']);
    assert.deepEqual(roles('td'), ['cell']);
    for (const row of list.querySelectorAll('tbody tr')) {
        [...row.children].forEach((cell, i) => {
            const heading = MOVE_LIST_HEADINGS[i];
            const own = heading === 'Move' || heading === 'Category';
            assert.equal(cell.getAttribute('data-label'), own ? null : heading);
        });
    }
});

test('the ItemList carries every row, in order, at the move’s own page or else its anchor', () => {
    for (const page of pages()) {
        const nodes = typeof page.jsonLd === 'function' ? page.jsonLd(site) : page.jsonLd!;
        const list = nodes.find(node => node['@type'] === 'ItemList')!;
        const elements = list.itemListElement as { url: string }[];
        const shown = [...docs.get(page.path)!.querySelectorAll('main tbody tr')];
        assert.equal(list.numberOfItems, shown.length);
        assert.deepEqual(elements.map(entry => entry.url), shown.map(row => `https://pmd-online.com${row.querySelector('th a')?.getAttribute('href') ?? `${page.path}#${row.id}`}`));
    }
});

test('a species learns its newest generation’s level-up list, in its order', async () => {
    for (const name of ['Bulbasaur', 'Venusaur', 'Charmeleon', 'Cascoon', 'Snivy', 'Lopunny', 'Rotom-Wash']) {
        const list = await levelUpLearnset(name);
        assert.ok(list.length > 0, name);
        const learnset = await learnedMoves(name);
        const known = list.filter(([, move]) => moveByName(move) !== undefined);
        assert.deepEqual(learnset.moves.map(entry => [entry.level, entry.move.name]), known, name);
    }
});

test('the list is one generation’s, not the earliest level any generation teaches', async () => {
    const snivy = await learnedMoves('Snivy');
    const levels = snivy.moves.map(entry => entry.level);
    assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
    assert.equal(snivy.moves.find(entry => entry.move.name === 'Vine Whip')?.level, 7);
    assert.deepEqual(
        snivy.moves.filter(entry => entry.move.name === 'Leaf Storm').map(entry => entry.level),
        [40],
        'Scarlet/Violet’s 9L40, not 7L43 beside it',
    );
    const venusaur = await learnedMoves('Venusaur');
    assert.equal(venusaur.moves[0].level, 0, 'the move learned on evolving stays at level 0');
    assert.equal(venusaur.moves[0].move.name, 'Petal Blizzard');
});

test('every species page lists its moves, and every learnset link resolves to a move row', () => {
    const typeIds = new Map([...docs].map(([path, doc]) => [path, new Set([...doc.querySelectorAll('[id]')].map(node => node.id))]));
    let links = 0;
    let evolving = 0;
    for (const species of wikiData().species) {
        const page = pokemon.find(p => p.path === species.path)!;
        const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
        const section = doc.querySelector('section[aria-labelledby="moves"]');
        assert.ok(section, species.name);
        assert.equal(text(section.querySelector('h2')), 'Moves it learns');
        const learnRows = [...section.querySelectorAll('tbody tr')];
        assert.ok(learnRows.length > 0, `${species.name} learns something`);
        for (const learnRow of learnRows) {
            const link = learnRow.querySelector('a');
            assert.ok(link, `${species.name}: ${text(learnRow)}`);
            const href = link.getAttribute('href')!;
            const [path, id] = href.split('#');
            assert.ok(typeIds.get(path)?.has(id), `${species.name} links ${href}`);
            const move = moveFacts().find(entry => entry.id === id)!;
            assert.equal(href, moveHref(move));
            assert.equal(text(link), move.name);
            assert.equal(text(learnRow.children[4]), move.implemented ? LEARNED : SKIPPED, `${species.name}: ${move.name}`);
            if (text(learnRow.children[0]) === EVOLVING_LEVEL) evolving++;
            links++;
        }
        releaseHtml(doc);
    }
    assert.ok(links > 10000, `${links} learnset links`);
    assert.ok(evolving > 0, 'the mainline evolve moves are named as such');
});

test('the build writes every type page, lists each in sitemap.xml, and its check passes', async () => {
    const { outDir, result } = await builtSite();
    assert.deepEqual(result.problems, []);
    for (const type of MOVE_TYPES) {
        assert.ok(result.written.includes(`${typePath(type)}index.html`), type);
        assert.ok(result.sitemapUrls.includes(`https://pmd-online.com${typePath(type)}`), type);
    }
    // The list's page is told where its filters' data is, loads their script, and is one page whatever they are.
    const list = parseHtml(readFileSync(join(outDir, 'wiki/moves/index.html'), 'utf8'));
    const learners = list.querySelector('[data-move-filters]')!.getAttribute('data-learners')!;
    assert.match(learners, /^\/static\/move-learners\.[0-9a-f]{12}\.json$/);
    assert.ok(result.written.includes(learners));
    assert.match(list.querySelector('script[type="module"]')!.getAttribute('src')!, /^\/static\/move-filters\.[0-9a-f]{12}\.js$/);
    assert.equal(list.querySelector('link[rel="canonical"]')!.getAttribute('href'), `https://pmd-online.com${PARENT_PATH}`);
    const contents = parseHtml(readFileSync(join(outDir, 'wiki/contents/index.html'), 'utf8'));
    for (const type of MOVE_TYPES) assert.ok(contents.querySelector(`main a[href="${typePath(type)}"]`), `contents lists ${type}`);
    const bulbasaur = parseHtml(readFileSync(join(outDir, 'wiki/pokemon/bulbasaur/index.html'), 'utf8'));
    assert.ok(bulbasaur.querySelector('section[aria-labelledby="moves"] a[href="/wiki/moves/grass/#vinewhip"]'), 'a species links its moves in the built output');
});
