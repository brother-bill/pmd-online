/**
 * The filters on `/wiki/moves/`: the form and the learner file say what the
 * game says, and the script, run on the page as the build renders it (in a
 * jsdom window, the real learner file handed to it), filters, counts, and
 * keeps the address a link to what is shown.
 */
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';

import { MOVE_TYPES, moveFacts, moveLearners, speciesMoves, type MoveFacts } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { compilePageScript } from '../../core/build.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { speciesSlug, wikiData } from '../dungeons/wiki-data.ts';
import { pages as sectionPages } from '../wiki-sections/page.ts';
import { addressName, countLine, installMoveFilters, learnedNames, MESSAGES, nameKey, readLearners, type Learners, type LoadLearners } from './move-filters.ts';
import { learnerFile, MOVE_LEARNERS, toGaps } from './move-learners.ts';
import { MOVE_FILTERS_SCRIPT, POWER_OPTIONS } from './move-list.ts';
import { PARENT_PATH, pages, rangeLabel } from './page.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis } };

const site = createSiteContext([...sectionPages(), ...pages()], await spaLinkTargets());
const page = site.page(PARENT_PATH)!;
const DATA_URL = '/static/move-learners.0123456789ab.json';
const markup = renderPage(page, { ...site, data: DATA_URL }, { stylesheet: '/s.css' });
const file: Learners = await learnerFile();
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const names = (moves: readonly MoveFacts[]) => moves.map(move => move.name);
/** Long enough for a loaded file, a pause of 0 ms and the filtering after them. */
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

/** The page at an address, with the script running on it. */
async function open(query = '', load: LoadLearners = () => Promise.resolve(file)) {
    const { window } = new JSDOM(markup, { url: `https://pmd-online.com${PARENT_PATH}${query}` });
    const asked: string[] = [];
    installMoveFilters(
        window,
        url => {
            asked.push(url);
            return load(url);
        },
        0,
    );
    await settle();
    const doc = window.document;
    const field = (name: string) => doc.querySelector<HTMLInputElement | HTMLSelectElement>(`.site-filters [name="${name}"]`)!;
    return {
        window,
        doc,
        asked,
        field,
        shown: () => [...doc.querySelectorAll<HTMLElement>('.site-move-list tbody tr')].filter(row => !row.hidden).map(row => text(row.querySelector('a'))),
        status: () => text(doc.querySelector('[role="status"]')),
        address: () => window.location.href.slice(`https://pmd-online.com${PARENT_PATH}`.length),
        async pick(name: string, value: string) {
            field(name).value = value;
            field(name).dispatchEvent(new window.Event('change', { bubbles: true }));
            await settle();
        },
        async type(name: string, value: string) {
            field(name).value = value;
            field(name).dispatchEvent(new window.Event('input', { bubbles: true }));
            await settle();
        },
        async press(name: string, key: string) {
            field(name).dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
            await settle();
        },
    };
}

test('the script imports nothing, and the build’s copy is a module that runs nothing without a page', async () => {
    assert.equal(page.script, MOVE_FILTERS_SCRIPT);
    assert.equal(page.data, MOVE_LEARNERS);
    const js = compilePageScript(MOVE_FILTERS_SCRIPT);
    const module = (await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)) as { installMoveFilters?: unknown };
    assert.equal(typeof module.installMoveFilters, 'function');
});

test('without the script the filters are hidden and every move is listed', () => {
    const { document } = new JSDOM(markup, { url: 'https://pmd-online.com/' }).window;
    assert.ok(document.querySelector<HTMLElement>('[data-move-filters]')!.hidden);
    assert.equal(document.querySelectorAll('.site-move-list tbody tr[hidden]').length, 0);
});

test('every control is a native one with a label, and the count is a polite status line outside the form', async () => {
    const { doc } = await open();
    assert.ok(!doc.querySelector<HTMLElement>('[data-move-filters]')!.hidden, 'the script shows them');
    const controls = [...doc.querySelectorAll<HTMLInputElement>('.site-filters input, .site-filters select')];
    assert.deepEqual(controls.map(control => control.name), ['name', 'type', 'category', 'power', 'range', 'learned-by', 'how']);
    assert.deepEqual(
        controls.map(control => control.labels![0].firstChild!.textContent),
        ['Name', 'Type', 'Category', 'Power', 'Range', 'Learned by', 'How it learns it'],
    );
    assert.equal(doc.querySelectorAll('.site-filters [tabindex], [data-move-clear][tabindex]').length, 0);
    assert.equal(doc.querySelector('[data-move-clear]')!.localName, 'button');
    assert.equal(text(doc.querySelector('[role="status"]')), 'All 892 moves.');
});

test('every option matches some move, and each kind of option together covers every move once', async () => {
    const view = await open();
    for (const name of ['type', 'category', 'power', 'range']) {
        const seen: string[] = [];
        for (const option of [...(view.field(name) as HTMLSelectElement).options].slice(1)) {
            await view.pick(name, option.value);
            const shown = view.shown();
            assert.ok(shown.length > 0, `${name}=${option.value}`);
            seen.push(...shown);
        }
        assert.deepEqual(seen.sort(), names(moveFacts()).sort(), name);
        await view.pick(name, '');
    }
    assert.equal(view.asked.length, 0, 'who learns what is not fetched until it is asked for');
});

test('each filter shows the moves the game’s facts name', async () => {
    const view = await open();
    const all = moveFacts();
    await view.pick('type', 'fire');
    assert.deepEqual(view.shown(), names(all.filter(move => move.type === 'Fire')));
    await view.pick('category', 'special');
    await view.pick('power', '80-99');
    const strong = all.filter(move => move.type === 'Fire' && move.category === 'Special' && Number(move.power) >= 80 && Number(move.power) <= 99);
    assert.deepEqual(view.shown(), names(strong));
    assert.equal(view.status(), `${strong.length} moves of 892: Fire, Special, power 80 to 99.`);
    assert.equal(view.address(), '?type=fire&category=special&power=80-99');
    await view.pick('type', '');
    await view.pick('category', '');
    await view.pick('power', '');
    await view.pick('range', 'room');
    assert.deepEqual(view.shown(), names(all.filter(move => move.range === 'room')));
    assert.equal(view.status(), `${view.shown().length} moves of 892: range ${rangeLabel('room')}.`);
    await view.pick('range', '');
    await view.type('name', 'Uturn');
    assert.deepEqual(view.shown(), ['U-turn'], 'spaces and hyphens do not count');
    assert.equal(view.status(), '1 move of 892: name “Uturn”.');
});

test('the power bands leave no number out', () => {
    const bands = POWER_OPTIONS.filter(option => option.min !== undefined);
    bands.slice(1).forEach((band, i) => assert.equal(band.min, bands[i].max! + 1));
    assert.equal(bands.at(-1)!.max, undefined);
});

test('the learner file says what each Pokémon’s own list says', async () => {
    assert.ok(readLearners(JSON.parse(JSON.stringify(file))));
    assert.deepEqual(file.pokemon, wikiData().species.map(species => species.name));
    assert.deepEqual(file.moves.map(([name]) => name), names(moveFacts()), 'a row for each move, no name twice');
    assert.equal(new Set(names(moveFacts())).size, moveFacts().length);
    for (const name of ['Charmander', 'Mr. Mime', 'Flabébé', file.pokemon[0], file.pokemon.at(-1)!]) {
        // By key: the data writes é as a letter and its accent.
        const at = file.pokemon.findIndex(pokemon => nameKey(pokemon) === nameKey(name));
        const moves = await speciesMoves(file.pokemon[at]);
        assert.ok(moves.length > 0, name);
        const learned = (how: string) => [...learnedNames(file, at, how)].sort();
        assert.deepEqual(learned(''), moves.map(entry => entry.move.name).sort(), name);
        assert.deepEqual(learned('level'), moves.filter(entry => entry.levels.length > 0).map(entry => entry.move.name).sort(), name);
        assert.deepEqual(learned('tm'), moves.filter(entry => entry.tm).map(entry => entry.move.name).sort(), name);
        assert.deepEqual(learned('egg'), moves.filter(entry => entry.egg).map(entry => entry.move.name).sort(), name);
    }
    assert.equal(learnedNames(file, null, '').size, (await moveLearners(file.pokemon)).size, 'with no Pokémon, every move somebody learns');
    assert.deepEqual(toGaps([4, 5, 9]), [4, 1, 4]);
    const gzip = gzipSync(JSON.stringify(file), { level: 9 }).length;
    assert.ok(gzip < 64 * 1024, `${gzip} bytes to download`);
});

test('every Pokémon can be typed as it is written, and is spelled in the address as its own page is', () => {
    assert.equal(new Set(file.pokemon.map(nameKey)).size, file.pokemon.length, 'no two share a key');
    for (const name of file.pokemon) {
        assert.equal(addressName(name), speciesSlug(name));
        assert.equal(nameKey(addressName(name)), nameKey(name), name);
    }
});

test('Learned by: half a name waits, a whole one filters, and how it learns it narrows that', async () => {
    const view = await open();
    view.field('learned-by').focus();
    await settle();
    assert.deepEqual(view.asked, [DATA_URL]);
    assert.equal(view.doc.querySelectorAll('datalist option').length, file.pokemon.length, 'the names to pick from');
    await view.type('learned-by', 'charm');
    assert.equal(view.status(), 'All 892 moves.', 'half a name is not a mistake yet');
    await view.type('learned-by', 'charmander');
    const moves = await speciesMoves('Charmander');
    assert.deepEqual(view.shown().sort(), moves.map(entry => entry.move.name).sort());
    assert.equal(view.status(), `${moves.length} moves of 892: learned by Charmander.`);
    assert.equal(view.field('learned-by').value, 'charmander', 'nothing rewrites a field being typed in');
    await view.pick('how', 'tm');
    assert.deepEqual(view.shown().sort(), moves.filter(entry => entry.tm).map(entry => entry.move.name).sort());
    assert.match(view.status(), /: learned by Charmander from a TM\.$/);
    assert.equal(view.address(), '?learned-by=charmander&how=tm');
    await view.type('learned-by', '');
    assert.match(view.status(), /: learned from a TM\.$/, 'with no Pokémon, the moves any of them learns that way');
    assert.equal(view.asked.length, 1, 'fetched once');
});

test('a name no Pokémon has is said so, filters nothing and stays out of the address', async () => {
    const view = await open('?type=fire');
    await view.type('learned-by', 'Charmandr');
    await view.press('learned-by', 'Enter');
    const fire = moveFacts().filter(move => move.type === 'Fire').length;
    assert.equal(view.status(), `${MESSAGES.unknown('Charmandr')} ${fire} moves of 892: Fire.`);
    const field = view.field('learned-by');
    assert.equal(field.getAttribute('aria-invalid'), 'true');
    assert.equal(view.doc.getElementById(field.getAttribute('aria-describedby')!), view.doc.querySelector('[role="status"]'));
    assert.equal(view.address(), '?type=fire');
    await view.pick('learned-by', 'Charmander');
    assert.equal(field.getAttribute('aria-invalid'), 'false');
    assert.ok(!field.hasAttribute('aria-describedby'));
});

test('a shared link opens on its filters; what it does not know is ignored, and the rest of the address stays', async () => {
    const view = await open('?utm=x&type=psychic&learned-by=mr-mime&how=level&range=nowhere#range');
    assert.equal(view.field('type').value, 'psychic');
    assert.equal(view.field('learned-by').value, 'Mr. Mime');
    assert.equal(view.field('range').value, '');
    assert.match(view.status(), /^\d+ moves of 892: Psychic, learned by Mr\. Mime by level\.$/);
    const again = view.shown();
    await view.pick('category', 'status');
    assert.equal(view.address(), '?utm=x&type=psychic&learned-by=mr-mime&how=level&category=status#range');
    await view.pick('category', '');
    assert.deepEqual((await open(view.address())).shown(), again);
});

test('Back to other filters shows them', async () => {
    const view = await open('?type=fire');
    view.window.history.replaceState(null, '', `${PARENT_PATH}?type=water`);
    view.window.dispatchEvent(new view.window.PopStateEvent('popstate'));
    await settle();
    assert.match(view.status(), /: Water\.$/);
    assert.equal(view.field('type').value, 'water');
});

test('nothing left: the empty table and its box go, and clearing brings every move back', async () => {
    const view = await open('?type=fire&name=water');
    const box = view.doc.querySelector<HTMLElement>('.site-table')!;
    assert.equal(view.status(), 'No moves match: Fire, name “water”.');
    assert.ok(box.hidden);
    view.doc.querySelector<HTMLButtonElement>('[data-move-clear]')!.click();
    await settle();
    assert.ok(!box.hidden);
    assert.equal(view.shown().length, 892);
    assert.equal(view.status(), 'All 892 moves.');
    assert.equal(view.address(), '');
});

test('the learner file failing to load is said, keeps the link, and the next try asks again', async () => {
    let down = true;
    const view = await open('?learned-by=charmander', () => (down ? Promise.reject(new Error('503')) : Promise.resolve(file)));
    assert.equal(view.status(), `${MESSAGES.failed} All 892 moves.`);
    await view.pick('type', 'fire');
    assert.equal(view.address(), '?learned-by=charmander&type=fire');
    down = false;
    await view.press('learned-by', 'Enter');
    assert.match(view.status(), /^\d+ moves of 892: Fire, learned by Charmander\.$/);
    assert.equal(readLearners({ version: 2, pokemon: [], moves: [] }), null, 'a file of another shape is a failure too');
});

test('an answer that comes late does not undo a later choice', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const view = await open('?learned-by=charmander', () => new Promise(resolve => (answer = resolve)));
    assert.equal(view.status(), MESSAGES.loading);
    await view.pick('learned-by', '');
    await view.pick('type', 'water');
    answer(file);
    await settle();
    assert.match(view.status(), /: Water\.$/);
});

test('the count’s words', () => {
    assert.equal(countLine(892, 892, []), 'All 892 moves.');
    assert.equal(countLine(1, 892, ['Fire']), '1 move of 892: Fire.');
    assert.equal(countLine(0, 892, ['Fire', 'Status']), 'No moves match: Fire, Status.');
    assert.equal(MOVE_TYPES.length, 18);
});
