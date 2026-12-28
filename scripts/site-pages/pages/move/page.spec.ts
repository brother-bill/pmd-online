/**
 * The page of each move somebody learns: which moves have one, that each
 * says what its row on the type page says, and that who learns it and how is
 * the game's own answer (`speciesMoves`), whole, however it is folded.
 */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { calculableMoves, inputsFromFragment } from '../../../../src/app/features/wiki/damage-calculator/damage-calculator.ts';
import { moveByName, moveFacts, RANGE_MEANINGS, speciesMoves } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { allTms } from '../../../../src/app/shared/config/shops/tm-stall.config.ts';
import { LIMITS, parseHtml, releaseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { searchEntry } from '../../core/search-index.ts';
import type { SitePage } from '../../core/page.ts';
import { discussPath, spaLinkTargets } from '../../core/site.ts';
import { pages as dungeonPages } from '../dungeons/page.ts';
import { speciesPath, wikiData } from '../dungeons/wiki-data.ts';
import { pages as itemPages } from '../items/page.ts';
import { movePath, PARENT_PATH, pages as typePages, rangeLabel, typePath } from '../moves/page.ts';
import { pages as pokemonPages } from '../pokemon/page.ts';
import { pages as sectionPages } from '../wiki-sections/page.ts';
import { mysteryDungeonText } from './mystery-dungeon.ts';
import { learnedMovePages, levelRows, pages, SHOWN_LEARNERS, splitRows } from './page.ts';

const list = await pages();
const facts = await learnedMovePages();
const site = createSiteContext(
    [...sectionPages(), ...dungeonPages(), ...(await pokemonPages()), ...itemPages(), ...typePages(), ...list],
    await spaLinkTargets(),
);
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const docOf = (page: SitePage) => parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
const docOfMove = (name: string) => docOf(site.page(movePath({ name }))!);
const wayOf = (doc: Document, label: string) =>
    text([...doc.querySelectorAll('#how-to-get-it ~ ul > li')].find(item => text(item.querySelector('strong')) === label));

test('758 moves have a page: every one some form learns here, and none that is withheld or lent', () => {
    assert.equal(list.length, 758);
    assert.equal(new Set(list.map(page => page.path)).size, list.length, 'no two names share an address');
    for (const { move, learners } of facts) {
        assert.ok(move.implemented && !move.lentAs, move.name);
        assert.ok(learners.length > 0, move.name);
        const page = site.page(movePath(move))!;
        assert.equal(page.h1, move.name);
        assert.equal(page.parent, PARENT_PATH);
        assert.match(page.path, /^\/wiki\/move\/[a-z0-9]+(-[a-z0-9]+)*\/$/);
    }
    const without = moveFacts().filter(move => !site.page(movePath(move)));
    assert.equal(without.length, 134);
    for (const name of ['Max Flare', 'Inferno Overdrive', 'Struggle', 'Hidden Power Bug']) {
        assert.ok(without.includes(moveByName(name)!), name);
    }
    assert.equal(without.filter(move => !move.implemented).length, moveFacts().filter(move => !move.implemented).length);
});

test('the address is the move’s words, and Psychic’s page is not the Psychic type’s', () => {
    assert.equal(movePath({ name: 'Flamethrower' }), '/wiki/move/flamethrower/');
    assert.equal(movePath({ name: 'U-turn' }), '/wiki/move/u-turn/');
    assert.equal(movePath({ name: "King's Shield" }), '/wiki/move/kings-shield/');
    assert.notEqual(movePath({ name: 'Psychic' }), typePath('Psychic'));
    assert.ok(site.page(movePath({ name: 'Psychic' })) && site.page(typePath('Psychic')));
});

test('titles and descriptions fit their ranges and are unique on the site', () => {
    for (const field of ['title', 'description'] as const) {
        const values = site.pages.map(page => page[field]);
        assert.equal(new Set(values).size, values.length, `${field}s are unique`);
        for (const page of list) {
            assert.ok(page[field].length >= LIMITS[field].min && page[field].length <= LIMITS[field].max, `${page.path}: ${page[field]}`);
        }
    }
});

test('each page says what the move’s row says, with its range in words, and names everyone who learns it', () => {
    const calculable = new Set(calculableMoves());
    for (const page of facts) {
        const { move, learners } = page;
        const doc = docOf(site.page(movePath(move))!);
        assert.equal(text(doc.querySelector('.site-lede')), (move.description ?? '').replace(/\s+/g, ' ').trim(), move.name);
        const cells = Object.fromEntries(
            [...doc.querySelector('main table')!.querySelectorAll('tr')].map(row => [text(row.children[0]), text(row.children[1])]),
        );
        assert.equal(cells['Type'], move.type);
        assert.equal(cells['Category'], move.category);
        assert.equal(cells['Power'].split(':')[0], move.power, move.name);
        assert.equal(cells['Accuracy'], move.accuracy);
        assert.equal(cells['PP'], String(move.pp));
        assert.equal(cells['Range'], `${rangeLabel(move.range)}: ${RANGE_MEANINGS[move.range]}`);
        const main = [...doc.querySelectorAll('main a')].map(a => a.getAttribute('href')!);
        assert.equal(main.includes(`/wiki#damage-calculator?m=${move.id}`), calculable.has(move.name), move.name);
        assert.ok(main.includes(typePath(move.type)) && main.includes(PARENT_PATH), move.name);
        assert.equal(text(doc.querySelector('#mystery-dungeon + p')), mysteryDungeonText(move), move.name);
        const discuss = [...doc.querySelectorAll<HTMLButtonElement>('main button')];
        assert.deepEqual(
            discuss.map(button => [text(button), button.form?.getAttribute('method'), button.getAttribute('formaction'), button.getAttribute('aria-label')]),
            [['Discuss', 'post', discussPath('move', move.id), `Discuss ${move.name} on Discord`]],
            'the same post as its row on the type page',
        );

        // Folding hides nothing: every name is on the page, once in each list it belongs to.
        const named = [...doc.querySelectorAll('section td, section details > p')].flatMap(node => text(node).split(', '));
        const expected = learners.flatMap(({ species, levels, tm, egg }) =>
            Array<string>(new Set(levels).size + Number(tm) + Number(egg)).fill(species));
        assert.deepEqual(named.sort(), expected.sort(), move.name);
        const linked = [...doc.querySelectorAll('section a[href^="/wiki/pokemon/"]')].map(a => [text(a), a.getAttribute('href')]);
        for (const [name, href] of linked) assert.equal(href, speciesPath(name!), move.name);
        releaseHtml(doc);
    }
});

test('the Discuss button stays out of what the search keeps of a page', () => {
    const found = list.filter(page => /\bDiscuss\b/.test(searchEntry(page.path, renderPage(page, site, { stylesheet: '/s.css' })).text));
    assert.deepEqual(found.map(page => page.path), []);
});

test('who learns a move is the game’s own answer for that Pokémon', async () => {
    const byId = new Map(facts.map(page => [page.move.id, page]));
    for (const { name } of wikiData().species.slice(0, 60)) {
        for (const { move, levels, tm, egg, tutor } of await speciesMoves(name)) {
            const learner = byId.get(move.id)!.learners.find(entry => entry.species === name);
            assert.deepEqual(learner, { species: name, levels, tm, egg, tutor }, `${name}: ${move.name}`);
        }
    }
});

test('Flamethrower: its TM, its levels and what Electivire asks', () => {
    const doc = docOfMove('Flamethrower');
    assert.match(wayOf(doc, 'By level:'), /^By level: \d+ Pokémon\.$/);
    assert.match(wayOf(doc, 'TM:'), /^TM: TM Flamethrower works on \d+ Pokémon\.$/);
    assert.ok(doc.querySelector('a[href="/wiki/items/tm/#tm_flamethrower"]'), 'the TM’s own row');
    assert.equal(wayOf(doc, 'Egg move:'), 'Egg move: no Pokémon.');
    const tutor = wayOf(doc, 'Electivire');
    assert.ok(tutor.includes(`gives it back to a Pokémon that has reached its level, for ${BALANCE.relearnCost} Poké.`), tutor);
    assert.ok(tutor.includes('for Iron Ingot ×3 and Cloth ×2.'), tutor);
    assert.ok(!tutor.includes('egg move'), tutor);
    const [shown] = [...doc.querySelectorAll('section table')];
    assert.equal(text(shown.querySelector('tbody th')), 'On evolving');
    assert.match(text(doc.querySelector('details summary')), /^The other \d+, at higher levels$/);
});

test('a move with no TM says none, and an egg move says what Electivire asks and from which rank', () => {
    const doc = docOfMove('Belly Drum');
    const sold = new Set(allTms().flatMap(item => (item.effect.kind === 'teach-move' ? [item.effect.move] : [])));
    assert.equal(sold.has('Belly Drum'), false);
    assert.equal(wayOf(doc, 'TM:'), 'TM: none.');
    assert.match(wayOf(doc, 'Egg move:'), /^Egg move: \d+ Pokémon\. Only the first Pokémon of a line can hatch, and it does not hatch with every egg move on its list\.$/);
    assert.ok(wayOf(doc, 'Electivire').includes('teaches it as an egg move, for 15,000 Poké (2,000 Poké for a Pokémon you hatched from an Egg), once your team reaches Silver rank.'));
});

test('a move only another form learns names that form and says so', () => {
    const only = facts.filter(page => page.formsOnly).map(page => page.move.name);
    assert.ok(only.includes('Freeze Shock') && only.length < 20, only.join(', '));
    const doc = docOfMove('Freeze Shock');
    assert.ok(text(doc.querySelector('[aria-labelledby="how-to-get-it"]')).includes('No Pokémon listed in Where Pokémon live learns this move. Only the forms named here do.'));
    assert.equal(text(doc.querySelector('section td')), 'Kyurem-Black');
});

test('a short list is whole; a long one shows its first levels and folds the rest', () => {
    const learner = (species: string, levels: number[]) => ({ species, levels, tm: false, egg: false, tutor: [] });
    const many = (n: number, level: number) => Array.from({ length: n }, (_, i) => learner(`L${level}N${i}`, [level]));
    const few = levelRows([learner('A', [5, 1]), learner('B', [5])]);
    assert.deepEqual(few.map(row => [row.level, row.learners.map(entry => entry.species)]), [[1, ['A']], [5, ['A', 'B']]]);
    assert.deepEqual(splitRows(few).folded, []);
    const long = splitRows(levelRows([...many(20, 1), ...many(20, 2), ...many(1, 3)]));
    assert.deepEqual([long.shown.map(row => row.level), long.folded.map(row => row.level)], [[1], [2, 3]]);
    assert.deepEqual(splitRows(levelRows(many(SHOWN_LEARNERS + 1, 1))).shown, [], 'one long level is folded whole');
});

test('the damage calculator opens on the move the link names', () => {
    assert.equal(inputsFromFragment('damage-calculator?m=flamethrower')?.move, 'Flamethrower');
    for (const name of calculableMoves()) {
        assert.equal(inputsFromFragment(`damage-calculator?m=${moveByName(name)!.id}`)?.move, name);
    }
});
