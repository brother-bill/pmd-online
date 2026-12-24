import { strict as assert } from 'node:assert';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { ABILITY_TABLE, OPEN_MOVES_URL, WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { WIKI_MEDIA, wikiMediaLoop, wikiMediaStill } from '../../../../src/app/features/wiki/wiki-media.ts';
import { DUNGEON_SPAWN_TABLES } from '../../../../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { liveSpawnIndex } from '../../../../src/app/features/wiki/spawn-finder/spawn-finder-data.ts';
import {
    DUNGEON_MYSTERY_URL,
    FLOOR_GENERATION_ROWS,
    FLOOR_GENERATION_SECTION_ID,
    FLOOR_GENERATION_TEXT,
    floorGenerationBands,
} from '../../../../src/app/features/wiki/lib/floor-generation.ts';
import { buildSite } from '../../core/build.ts';
import { parseHtml } from '../../core/check.ts';
import { DISCUSS_HEADING } from '../../core/discuss-link.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { APP_ROOT, PAGES_DIR, SITE_ORIGIN, spaLinkTargets } from '../../core/site.ts';
import { discussLinks, fixtureBuild } from '../../core/spec-fixtures.ts';
import { pages as contentsPages } from '../contents/page.ts';
import { OPEN_MOVES_PATH, openTopics } from '../open-moves/page.ts';
import { PATCH_NOTES_PATH } from '../patch-notes/page.ts';
import {
    COMMUNITY_LINKS_CONFIG,
    DISCORD_FEEDBACK_FORUM_URL,
    discordInviteToShow,
} from '../../../../src/app/shared/config/community-links.config.ts';
import {
    EEVEE_CHART, EVOLUTION_ITEM_TABLE, EVOLUTION_SECTION_ID, TREASURE_SECTION_ID,
} from '../../../../src/app/features/wiki/wiki-treasure.content.ts';
import {
    COOP_PARAGRAPH_KEYS,
    COOP_PARAMS,
    COOP_TOPIC_TITLE,
    DESCRIPTION_OVERRIDES,
    DIFFERENCE_LABEL,
    EN_PACK,
    NOTE_LABEL,
    PARENT_PATH,
    READER_FIGURES,
    SECTION_LISTS,
    pages,
    englishWords,
    renderFigure,
    rewriteHref,
    sectionPath,
    topicIds,
    translate,
} from './page.ts';

const spa = await spaLinkTargets();
const all = [...contentsPages(), ...pages()];
const site = createSiteContext(all, spa);
const docs = new Map(pages().map(page => [page.path, parseHtml(renderPage(page, site, { stylesheet: '/s.css' }))]));
const docOf = (id: string) => docs.get(sectionPath(id))!;
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const inRange = (value: string, low: number, high: number) => value.length >= low && value.length <= high;

test('one page per section, in WIKI_SECTIONS order, at /wiki/<id>/ with the id unchanged', () => {
    const list = pages();
    assert.equal(list.length, WIKI_SECTIONS.length);
    list.forEach((page, i) => {
        const section = WIKI_SECTIONS[i];
        assert.equal(page.path, `/wiki/${section.id}/`);
        assert.equal(page.h1, section.title);
        assert.equal(page.parent, PARENT_PATH);
        assert.deepEqual(page.hub, { label: section.title, order: i });
    });
    for (const section of WIKI_SECTIONS) assert.ok(spa['/wiki'].includes(section.id), `/wiki#${section.id} is the same section`);
});

test('titles fit 10-60 characters and every title and description is unique on the site', () => {
    for (const page of pages()) assert.ok(inRange(page.title, 10, 60), `${page.path}: "${page.title}"`);
    for (const field of ['title', 'description', 'h1'] as const) {
        const values = all.map(page => page[field]);
        assert.equal(new Set(values).size, values.length, `${field}s are unique`);
    }
});

test('description overrides cover exactly the summaries outside 70-160, and fit it themselves', () => {
    const missing = WIKI_SECTIONS.filter(section => !inRange(section.summary, 70, 160)).map(section => section.id);
    assert.deepEqual(Object.keys(DESCRIPTION_OVERRIDES).sort(), missing.sort());
    for (const [id, description] of Object.entries(DESCRIPTION_OVERRIDES)) {
        assert.ok(inRange(description, 70, 160), `${id}: ${description.length} characters`);
    }
    for (const page of pages()) assert.ok(inRange(page.description, 70, 160), page.path);
    // Pinned word for word: a change here is a deliberate edit, as a change to wiki.content.ts would be.
    assert.deepEqual(DESCRIPTION_OVERRIDES, {
        features: 'Everything you can do in PMD Online, the free Pokémon Mystery Dungeon fan game, one linked line each.',
        traps: 'The traps hidden on PMD Online dungeon floors, what each one does when you step on it, and the one tile that helps.',
        statuses: 'Every status condition PMD Online tracks in a dungeon, what each one does to a Pokémon, and how long it lasts.',
        party: 'Your team in PMD Online: levels, experience, moves, evolution and which Pokémon come with you into a dungeon.',
        recruitment: 'Recruit the Pokémon you beat in PMD Online dungeons, and feed them Gummis to raise their IQ and learn IQ skills.',
        home: 'Build, decorate and sleep in your own place in PMD Online, and invite your friends over to visit your home.',
        dojo: 'The dojo in PMD Online: a belt ladder of practice bouts against set teams, and friendly spars with other players.',
        pastimes: 'The Play Yard and other pastimes in PMD Online: games that pay tickets, where nothing can set your progress back.',
        gaps: 'What is missing or not finished yet in PMD Online, and where it still differs from the Pokémon Mystery Dungeon games.',
    });
});

test('every page renders the summary and every topic as an h2, with its paragraphs, bullets and boxes', () => {
    for (const section of WIKI_SECTIONS) {
        const doc = docOf(section.id);
        const main = doc.querySelector('main')!;
        assert.equal(text(main.querySelector('h1')), section.title);
        assert.equal(text(main.querySelector('.site-lede')), section.summary);
        const ids = topicIds(section.topics);
        const paragraphs = [...main.querySelectorAll('p')].map(text);
        const items = [...main.querySelectorAll('li')].map(text);
        section.topics.forEach((topic, i) => {
            const heading = doc.getElementById(ids[i]);
            assert.equal(heading?.localName, 'h2', `${section.id}: ${topic.title}`);
            if (topic.title !== COOP_TOPIC_TITLE) {
                assert.equal(text(heading), topic.title);
                for (const paragraph of topic.paragraphs ?? []) assert.ok(paragraphs.includes(paragraph), `${section.id}: ${paragraph}`);
            }
            for (const bullet of topic.bullets ?? []) assert.ok(items.includes(bullet), `${section.id}: ${bullet}`);
            if (topic.difference) assert.ok(paragraphs.includes(`${DIFFERENCE_LABEL} ${topic.difference}`), `${section.id}: difference`);
            if (topic.note) assert.ok(paragraphs.includes(`${NOTE_LABEL} ${topic.note}`), `${section.id}: note`);
        });
        assert.ok(!text(main).includes('Code sources'), `${section.id}: no sources disclosure`);
        for (const source of section.sources) assert.ok(!text(main).includes(source), `${section.id}: ${source} is not shown`);
    }
});

test('every table renders its caption, scoped headings and every row', () => {
    for (const section of WIKI_SECTIONS) {
        const tables = section.topics.flatMap(topic => [topic.table, topic.extraTable, topic.more?.table].filter(t => t !== undefined));
        // The finders' tables are their own (the tests below), and so is a section's list, not a topic's.
        const rendered = [...docOf(section.id).querySelectorAll('main table')].filter(table => !table.closest('.spawn-finder, .floor-generation, .site-move-list'));
        assert.equal(rendered.length, tables.length, section.id);
        tables.forEach((table, i) => {
            const element = rendered[i];
            // The Abilities table alone has a column the wiki's content does not: the Discuss links.
            const discuss = table === ABILITY_TABLE;
            const headings = [...table.headings, ...(discuss ? [DISCUSS_HEADING] : [])];
            assert.equal(text(element.querySelector('caption')), table.caption);
            assert.deepEqual([...element.querySelectorAll('thead th')].map(th => th.getAttribute('scope')), headings.map(() => 'col'));
            assert.deepEqual([...element.querySelectorAll('thead th')].map(text), headings);
            const rows = [...element.querySelectorAll('tbody tr')];
            assert.equal(rows.length, table.rows.length, `${section.id}: ${table.caption}`);
            rows.forEach((row, r) => {
                assert.deepEqual([...row.children].map(text), [...table.rows[r].map(cell => cell.replace(/\s+/g, ' ').trim()), ...(discuss ? ['Discuss'] : [])]);
                assert.equal(row.children[0].getAttribute('scope'), 'row');
            });
        });
    }
});

test('a section with a list has it first, after links to every topic, whose heading ids stay as they were', () => {
    assert.deepEqual(Object.keys(SECTION_LISTS), ['moves']);
    const main = docOf('moves').querySelector('main')!;
    const list = main.querySelector('.site-move-list')!;
    const topics = WIKI_SECTIONS.find(section => section.id === 'moves')!.topics;
    // Old links end in these: a new part of the page may not take one, and a retitled topic breaks one.
    const kept = ['withheld-moves', 'range', 'move-ranks', 'pp-and-sealed-moves', 'recoil-weather-heals-and-growth'];
    assert.deepEqual([...main.querySelectorAll('h2')].map(h2 => h2.id), [...kept, 'discussion-and-patch-notes']);
    assert.deepEqual([...main.querySelectorAll('[id]')].filter(node => node.localName !== 'h2'), [], 'nothing else on the page takes an id');
    const links = [...main.querySelectorAll('.site-lede + p a')];
    assert.deepEqual(links.map(a => [a.getAttribute('href'), text(a)]), kept.map((id, i) => [`#${id}`, topics[i].title]));
    const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & 4) !== 0;
    assert.ok(follows(links.at(-1)!, list), 'the links stand before the list');
    assert.ok(follows(list, main.querySelector('h2')!), 'and the topics after it');
    for (const section of WIKI_SECTIONS) if (section.id !== 'moves') assert.equal(docOf(section.id).querySelector('.site-move-list'), null, section.id);
});

test('the spawn finder is drawn as tables of the live index: every dungeon, every living Pokémon, and the rest', () => {
    const index = liveSpawnIndex(DUNGEON_SPAWN_TABLES);
    const finders = WIKI_SECTIONS.filter(section => section.topics.some(topic => topic.finder === 'spawn-finder'));
    assert.deepEqual(finders.map(section => section.id), ['where-pokemon-live']);
    const [byDungeon, bySpecies, elsewhere] = [...docOf('where-pokemon-live').querySelectorAll('.spawn-finder table')];
    const rowHeads = (table: Element) => [...table.querySelectorAll('tbody tr')].map(row => {
        assert.equal(row.children[0].getAttribute('scope'), 'row');
        return text(row.children[0]);
    });
    assert.deepEqual(rowHeads(byDungeon), index.dungeons.map(dungeon => dungeon.name));
    assert.deepEqual(rowHeads(bySpecies), index.species.filter(s => s.foundIn.length > 0).map(s => s.name));
    assert.deepEqual(rowHeads(elsewhere), index.species.filter(s => s.foundIn.length === 0 && s.otherLines.length > 0).map(s => s.name));
    const gabite = [...bySpecies.querySelectorAll('tbody tr')].find(row => text(row.children[0]) === 'Gabite')!;
    assert.equal(row(gabite, 1), 'ガバイト');
    for (const { dungeonId } of index.speciesByName.get('Gabite')!.foundIn) {
        assert.ok(row(gabite, 2).includes(index.dungeonById.get(dungeonId)!.name), dungeonId);
    }
    assert.ok(row(byDungeon.querySelector('tbody tr')!, 1).startsWith('In Hometown Wilds.'));
    for (const table of [byDungeon, bySpecies, elsewhere]) {
        assert.ok(text(table.querySelector('caption')));
        for (const th of table.querySelectorAll('thead th')) assert.equal(th.getAttribute('scope'), 'col');
    }
});

const row = (tr: Element, cell: number) => text(tr.children[cell]);

test('/wiki#id links become /wiki/<id>/ pages that exist; https links carry rel="noopener"', () => {
    let rewritten = 0;
    for (const section of WIKI_SECTIONS) {
        const anchors = [...docOf(section.id).querySelectorAll('main a')];
        for (const link of section.topics.flatMap(topic => topic.links ?? [])) {
            const href = rewriteHref(link.href);
            const anchor = anchors.find(a => a.getAttribute('href') === href && text(a) === link.label);
            assert.ok(anchor, `${section.id}: ${link.label} -> ${href}`);
            if (link.href.startsWith('/wiki#')) {
                rewritten++;
                assert.match(href, /^\/wiki\/[a-z][a-z-]*\/$/);
                assert.ok(site.page(href), `${href} is a generated page`);
                assert.equal(href, sectionPath(link.href.slice('/wiki#'.length)));
            }
            if (href.startsWith('https://')) assert.equal(anchor.getAttribute('rel'), 'noopener');
        }
        for (const anchor of anchors) assert.ok(!/^\/wiki#/.test(anchor.getAttribute('href') ?? '') || spa['/wiki'].includes(anchor.getAttribute('href')!.slice(6)));
    }
    assert.ok(rewritten > 20, `the features list alone links most sections (${rewritten})`);
});

test('the moves and abilities pages link the generated open-moves page on this origin', () => {
    assert.equal(OPEN_MOVES_URL, SITE_ORIGIN + OPEN_MOVES_PATH);
    for (const id of ['moves', 'abilities']) {
        const hrefs = [...docOf(id).querySelectorAll('main a')].map(a => a.getAttribute('href'));
        assert.ok(hrefs.includes(OPEN_MOVES_URL), `/wiki/${id}/ links ${OPEN_MOVES_URL}`);
    }
});

test('the Abilities table has a Discuss link on every row, and no other table of any section has one', async () => {
    const doc = docOf('abilities');
    const links = discussLinks(doc);
    assert.deepEqual(links.map(link => link.row), ABILITY_TABLE.rows.map(row => row[0]));
    assert.equal(new Set(links.map(link => link.key)).size, links.length, 'one topic per ability');
    const table = [...doc.querySelectorAll('main table')].find(node => text(node.querySelector('caption')) === ABILITY_TABLE.caption)!;
    assert.equal(discussLinks(doc).length, table.querySelectorAll('tbody td:last-child a').length, 'all in that table');
    assert.equal(table.querySelectorAll('thead th').length, table.querySelectorAll('tbody tr:first-child > *').length);
    // An ability on both pages is one topic: the same id from either.
    const keys = new Map(links.map(link => [link.row, link.key]));
    for (const topic of await openTopics()) if (keys.has(topic.name) && topic.kind === 'ability') assert.equal(keys.get(topic.name), topic.key);
    for (const section of WIKI_SECTIONS) if (section.id !== 'abilities') assert.equal(discussLinks(docOf(section.id)).length, 0, section.id);
});

test('Co-op turns shows the Journal lines from en.json with the reader params', () => {
    const section = WIKI_SECTIONS.find(s => s.topics.some(topic => topic.title === COOP_TOPIC_TITLE));
    assert.ok(section, 'a section has the co-op topic');
    const pack = JSON.parse(readFileSync(EN_PACK, 'utf8'));
    const doc = docOf(section.id);
    const id = topicIds(section.topics)[section.topics.findIndex(topic => topic.title === COOP_TOPIC_TITLE)];
    const heading = doc.getElementById(id)!;
    assert.equal(text(heading), pack.story.journal.coop_title);
    const shown = [...heading.parentElement!.querySelectorAll('p')].map(text);
    const expected = COOP_PARAGRAPH_KEYS.map(key => pack.story.journal[key.split('.').pop()!]
        .replace('{{range}}', String(COOP_PARAMS.range))
        .replace('{{seconds}}', String(COOP_PARAMS.seconds)));
    assert.deepEqual(shown, expected);
    assert.ok(shown.every(line => !line.includes('{{')));
    assert.ok(shown[0].includes(`${COOP_PARAMS.range} tiles`));
    assert.ok(shown[1].includes(`${COOP_PARAMS.seconds}-second`));
});

test('translate fills holes and refuses a missing key or param', () => {
    const pack = { a: { b: 'x {{n}} y {{ m }}' } };
    assert.equal(translate('a.b', { n: 1, m: 'two' }, pack), 'x 1 y two');
    assert.throws(() => translate('a.c', {}, pack), /no string/);
    assert.throws(() => translate('a.b', { n: 1 }, pack), /no value/);
});

test('the planting figure shows its caption, a still only when one exists, and never the Journal action', () => {
    const sections = WIKI_SECTIONS.filter(section => section.topics.some(topic => topic.figure));
    assert.ok(sections.length > 0);
    for (const section of sections) {
        const main = docOf(section.id).querySelector('main')!;
        for (const { figure } of section.topics.filter(topic => topic.figure)) {
            assert.ok([...main.querySelectorAll('figcaption')].map(text).includes(figure!.caption));
            if (figure!.journalAction) assert.ok(!text(main).includes(figure!.journalAction), 'no journal action');
        }
        // The planting time-lapse has no still yet; a game capture always has one, and a gallery is art.
        assert.equal(main.querySelectorAll('figure:not(.site-capture):not(.site-gallery) img').length, 0, 'no still for the time-lapse yet');
    }
    const still = { url: 'https://assets.tahatime.com/x.png', alt: 'A flower bed', width: 320, height: 64 };
    const figure = parseHtml(`<!DOCTYPE html><html><body>${renderFigure({ kind: 'planting-timelapse', caption: 'c', journalAction: 'Open' }, { 'planting-timelapse': still })}</body></html>`);
    const img = figure.querySelector('figure img')!;
    assert.equal(img.getAttribute('src'), still.url);
    assert.equal(img.getAttribute('alt'), still.alt);
    assert.equal(img.getAttribute('width'), '320');
    assert.equal(img.getAttribute('height'), '64');
    assert.ok(!text(figure.body).includes('Open'));
});

test('a game capture is a lazy still with its English alt, and its loop plays only where motion is welcome', () => {
    const en = JSON.parse(readFileSync(EN_PACK, 'utf8'));
    const shown = WIKI_SECTIONS.flatMap(section => section.topics.flatMap(topic =>
        topic.figure?.kind === 'capture' ? [{ section, media: WIKI_MEDIA[topic.figure.media], caption: topic.figure.caption }] : []));
    assert.equal(shown.length, Object.keys(WIKI_MEDIA).length);
    for (const { section, media, caption } of shown) {
        const img = docOf(section.id).querySelector(`main figure.site-capture img[src="${wikiMediaStill(media)}"]`);
        assert.ok(img, `${section.id}: ${media.id}`);
        const alt = media.altKey.split('.').reduce((at, part) => at[part], en);
        assert.equal(img.getAttribute('alt'), alt);
        assert.equal(img.getAttribute('loading'), 'lazy');
        assert.equal(img.getAttribute('width'), String(media.width));
        assert.equal(img.getAttribute('height'), String(media.height));
        assert.equal(text(img.closest('figure')!.querySelector('figcaption')), caption);
        const source = img.closest('picture')!.querySelector('source');
        if (media.kind === 'loop') {
            assert.equal(source?.getAttribute('srcset'), wikiMediaLoop(media));
            assert.equal(source?.getAttribute('media'), '(prefers-reduced-motion: no-preference)');
            assert.equal(source?.getAttribute('type'), 'image/webp');
        } else {
            assert.equal(source, null, `${media.id} is a still`);
        }
    }
});

test('a first-read page opens with its two lines, and folds the longer text under its topic', () => {
    for (const section of WIKI_SECTIONS.filter(s => s.inShort)) {
        const main = docOf(section.id).querySelector('main')!;
        assert.deepEqual([...main.querySelectorAll('.site-in-short li')].map(text), [...section.inShort!]);
        const folded = section.topics.filter(topic => topic.more);
        assert.equal(main.querySelectorAll('details').length, folded.length, section.id);
        for (const topic of folded) {
            assert.ok([...main.querySelectorAll('details summary')].map(text).includes(`More about ${topic.title}`));
        }
        for (const topic of section.topics.filter(t => t.diagram)) {
            const steps = [...main.querySelectorAll('.site-diagram li strong')].map(text);
            for (const step of topic.diagram!.steps) assert.ok(steps.includes(step.label), step.label);
        }
    }
});

test('a tool figure links its section on the reader, where it runs; a picture does not', () => {
    for (const section of WIKI_SECTIONS) {
        for (const { figure } of section.topics.filter(topic => topic.figure)) {
            const label = READER_FIGURES[figure!.kind];
            const links = [...docOf(section.id).querySelectorAll('main a')].filter(a => text(a) === label);
            if (label) assert.deepEqual(links.map(a => a.getAttribute('href')), [`/wiki#${section.id}`], section.id);
        }
    }
    assert.ok(WIKI_SECTIONS.some(section => section.topics.some(topic => topic.figure?.kind === 'damage-calculator')));
});

test('every page ends by sending the reader to the Discord #feedback forum and the patch notes', () => {
    const invite = discordInviteToShow(COMMUNITY_LINKS_CONFIG);
    assert.ok(invite, 'the build ships an invite');
    for (const [path, doc] of docs) {
        const heading = doc.getElementById('discussion-and-patch-notes')!;
        assert.equal(text(heading), 'Discussion and patch notes', path);
        const hrefs = [...heading.parentElement!.querySelectorAll('a')].map(a => [text(a), a.getAttribute('href')]);
        assert.deepEqual(hrefs.slice(0, 2), [
            ['#feedback forum on Discord', DISCORD_FEEDBACK_FORUM_URL],
            ['Join it first', invite],
        ], path);
        assert.ok(!/comment/i.test(text(heading.parentElement)), `${path}: no comments left to point at`);
    }
    // The patch notes page is linked once the site has it (this spec's site
    // is the sections and the contents only, so the label stands as text).
    const label = (context: typeof site, id: string) =>
        parseHtml(renderPage(pages().find(page => page.path === sectionPath(id))!, context, { stylesheet: '/s.css' }))
            .getElementById('discussion-and-patch-notes')!.parentElement!.querySelector(`a[href="${PATCH_NOTES_PATH}"]`);
    const first = WIKI_SECTIONS[0].id;
    assert.equal(label(site, first), null);
    const withNotes = createSiteContext([...all, { ...all[0], path: PATCH_NOTES_PATH }], spa);
    assert.equal(text(label(withNotes, first)), 'patch notes');
});

test('the build writes every section, lists each in sitemap.xml, and its check passes', async () => {
    const outDir = fixtureBuild();
    // The credits link the attribution records the real build copies from public/.
    cpSync(join(APP_ROOT, 'public/asset-attribution'), join(outDir, 'asset-attribution'), { recursive: true });
    const result = await buildSite({ outDir, pagesDir: PAGES_DIR, sitemapSeed: null });
    assert.deepEqual(result.problems, []);
    for (const section of WIKI_SECTIONS) {
        assert.ok(result.written.includes(`/wiki/${section.id}/index.html`), section.id);
        assert.ok(result.sitemapUrls.includes(`https://pmd-online.com/wiki/${section.id}/`), section.id);
    }
    const contents = parseHtml(readFileSync(join(outDir, 'wiki/contents/index.html'), 'utf8'));
    for (const section of WIKI_SECTIONS) {
        assert.ok(contents.querySelector(`main a[href="/wiki/${section.id}/"]`), `contents lists ${section.id}`);
    }
});

test('how floors are generated: one column per band and one row per setting, every cell the profile\'s words', () => {
    const sections = WIKI_SECTIONS.filter(section => section.topics.some(topic => topic.finder === 'floor-generation'));
    assert.deepEqual(sections.map(section => section.id), [FLOOR_GENERATION_SECTION_ID]);
    const root = docOf(FLOOR_GENERATION_SECTION_ID).querySelector('.floor-generation')!;
    const [table] = [...root.querySelectorAll('table')];
    const bands = floorGenerationBands();
    assert.equal(text(table.querySelector('caption')), englishWords(FLOOR_GENERATION_TEXT.caption));
    const heads = [...table.querySelectorAll('thead th')];
    for (const th of heads) assert.equal(th.getAttribute('scope'), 'col');
    assert.deepEqual(heads.map(text), [englishWords(FLOOR_GENERATION_TEXT.settingHeading), ...bands.map(band => englishWords(FLOOR_GENERATION_TEXT.bandHeading(band)))]);
    const rows = [...table.querySelectorAll('tbody tr')];
    assert.equal(rows.length, FLOOR_GENERATION_ROWS.length);
    rows.forEach((tr, r) => {
        const spec = FLOOR_GENERATION_ROWS[r];
        assert.equal(tr.children[0].getAttribute('scope'), 'row');
        assert.equal(text(tr.children[0]), englishWords(spec.label));
        bands.forEach((band, b) => assert.equal(text(tr.children[b + 1]), spec.cell(band).map(englishWords).join(' '), `${spec.id} ${band.minDl}`));
    });
    // The page's own words, and the lineage's two links: dungeon-mystery and the credits.
    assert.ok(text(root).includes('Traps and Wonder Tiles'));
    assert.ok(text(root).includes('EpicYoshiMaster'));
    const hrefs = [...root.querySelectorAll('a')].map(a => a.getAttribute('href'));
    assert.deepEqual(hrefs, [DUNGEON_MYSTERY_URL, sectionPath('credits')]);
    assert.equal(root.querySelector('a[href^="https://"]')!.getAttribute('rel'), 'noopener');
    assert.equal(root.querySelectorAll('h3').length, 2, 'notes and lineage sit under the topic heading');
});

test('a gallery and a table row draw the game’s own art beside their words, alt empty, sized', () => {
    const main = docOf(EVOLUTION_SECTION_ID).querySelector('main')!;
    const gallery = main.querySelector('figure.site-gallery')!;
    assert.ok(gallery, 'the Eevee chart is a gallery');
    const tiles = [...gallery.querySelectorAll('li')];
    assert.deepEqual(tiles.map(li => text(li.querySelector('strong'))), EEVEE_CHART.tiles.map(tile => tile.label));
    const sylveon = tiles.find(li => text(li.querySelector('strong')) === 'Sylveon')!;
    assert.ok(text(sylveon).includes('Fairy type. With a Luminous Ribbon.'));
    const [portrait, ribbon] = [...sylveon.querySelectorAll('img')];
    assert.match(portrait.getAttribute('src')!, /^https:\/\/assets\.tahatime\.com\/portraits\/0700\//);
    assert.match(ribbon.getAttribute('src')!, /^https:\/\/assets\.tahatime\.com\/item\//);
    for (const img of main.querySelectorAll('img')) {
        assert.equal(img.getAttribute('alt'), '', 'art beside its name is decoration');
        assert.ok(Number(img.getAttribute('width')) > 0 && Number(img.getAttribute('height')) > 0);
    }
    // The evolution item table: an icon in each row heading, then the name.
    const table = [...main.querySelectorAll('table')].find(t => text(t.querySelector('caption')) === EVOLUTION_ITEM_TABLE.caption)!;
    const heads = [...table.querySelectorAll('tbody th[scope="row"]')];
    assert.equal(heads.length, EVOLUTION_ITEM_TABLE.rows.length);
    heads.forEach((head, i) => {
        assert.equal(head.querySelectorAll('img').length, 1);
        assert.equal(text(head), EVOLUTION_ITEM_TABLE.rows[i][0]);
    });
    assert.ok(docOf(TREASURE_SECTION_ID).querySelector('main figure.site-gallery img[src$="Key_Brown.None.png"]'), 'the Key’s icon');
});

test('a topic\'s keyed bullets are English list items on its static page', () => {
    const section = WIKI_SECTIONS.find(candidate => candidate.topics.some(topic => topic.keyedBullets))!;
    const topic = section.topics.find(candidate => candidate.keyedBullets)!;
    const items = [...docOf(section.id).querySelectorAll('main li')].map(text);
    for (const line of topic.keyedBullets!) {
        const words = englishWords(line);
        assert.ok(!words.startsWith('story.'), words);
        assert.ok(items.includes(words), words);
    }
});
