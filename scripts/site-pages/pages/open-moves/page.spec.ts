import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { MOVE_SUPPORT } from '../../../../src/app/features/wiki/wiki.content.ts';
import { classify as classifyAbilities, holders, type AbilityRow, type Holder } from '../../../audit-ability-coverage.ts';
import { classify as classifyMoves, enumerateMoves, OWNER_LABEL, shippedSources, type MoveRow, type MoveUsage } from '../../../audit-move-mechanics.ts';
import { UNCHECKED_GROUP } from '../../../audit-move-mechanics.reference.ts';
import { LIMITS, parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { discussButtons } from '../../core/spec-fixtures.ts';
import { pages as contentsPages } from '../contents/page.ts';
import { pages as movePages } from '../moves/page.ts';
import {
    abilityRowId,
    abilitySections,
    moveRowId,
    moveSections,
    NONE_TODAY,
    NOT_TRACKED,
    OPEN_MOVES_H1,
    OPEN_MOVES_PATH,
    openBody,
    openData,
    openTopics,
    pages,
    pokemonRowId,
    TOPIC_KEY_MAX,
    topicsOf,
    type OpenData,
    type OpenTracking,
} from './page.ts';

const spa = await spaLinkTargets();
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

function usage(): MoveUsage {
    return { learnset: new Set(), egg: new Set(), tm: false, enemies: new Set(), bosses: new Set(), dojo: new Set(), starters: new Set() };
}

function moveRow(name: string, gaps: MoveRow['gaps'], extra: Partial<MoveRow> = {}): MoveRow {
    return {
        name,
        id: name.toLowerCase().replace(/[^a-z0-9]+/g, ''),
        eos: false,
        categories: [],
        sources: [],
        usage: usage(),
        risks: [],
        priority: true,
        gaps,
        unchecked: null,
        ...extra,
    };
}

const gap = (owner: MoveRow['gaps'][number]['owner'], what: string) => ({ gap: what, owner, file: 'x.ts', source: 'doc 83 §4' });

/** The fixture: one move per case the page groups. */
const MOVE_FIXTURE: MoveRow[] = [
    moveRow('Fell Stinger', [gap('stat-stages', 'no Attack rise')]),
    moveRow('Spectral Thief', [gap('range', 'room range'), gap('stat-stages', 'no stage theft')]),
    moveRow('Smack Down', [gap('none', 'crit flat'), gap('range', 'wrong range')]),
    moveRow('Clear Smog', [], { unchecked: 'Resets the target stat stages. ' }),
    moveRow('Throat Chop', [], { unchecked: 'Stops sound moves.' }),
    moveRow('Tackle', []),
    moveRow('Rage Fist', [gap('fixed-damage', 'not counted')], { priority: false }),
];

const TRACKING: OpenTracking = {
    moveCategories: { range: { ticket: '#1' } },
    moveCandidates: { smackdown: { none: 'a balance call' }, [UNCHECKED_GROUP]: { ticket: '#2' }, throatchop: { ticket: '#3' } },
    abilities: { inert: { ticket: '#4' }, Kecleon: { ticket: '#5' } },
};

test('section 1 groups the priority differences by owner, one row per move, in the label order', () => {
    const { differs } = moveSections(MOVE_FIXTURE, TRACKING);
    assert.deepEqual(
        differs.map(group => [group.owner, group.id, group.label, group.moves.map(move => move.name)]),
        [
            ['range', 'differs-range', 'Range and field', ['Spectral Thief']],
            ['stat-stages', 'differs-stat-stages', 'Stat moves', ['Fell Stinger']],
        ],
    );
    assert.ok(OWNER_LABEL.range.localeCompare(OWNER_LABEL['stat-stages']) < 0, 'range sorts before stat moves by label');
    const thief = differs[0].moves[0];
    assert.deepEqual(
        thief.gaps.map(g => g.gap),
        ['room range', 'no stage theft'],
        'a move in two categories sits under the first and lists every gap',
    );
    assert.equal(thief.bulbapedia, 'https://bulbapedia.bulbagarden.net/wiki/Spectral_Thief_(move)');
});

test('section 2: unchecked moves and moves with a gap no category owns; non-priority rows are left out', () => {
    const { differs, unchecked, unowned } = moveSections(MOVE_FIXTURE, TRACKING);
    assert.deepEqual(unowned.map(move => move.name), ['Smack Down'], 'a move with any unowned gap is not in section 1 too');
    assert.deepEqual(unowned[0].gaps.map(g => g.gap), ['crit flat', 'wrong range']);
    assert.deepEqual(unchecked.map(move => [move.name, move.dexSays]), [
        ['Clear Smog', 'Resets the target stat stages.'],
        ['Throat Chop', 'Stops sound moves.'],
    ]);
    const listed = [...differs.flatMap(group => group.moves), ...unchecked, ...unowned].map(move => move.name);
    assert.ok(!listed.includes('Tackle') && !listed.includes('Rage Fist'));
});

test('the tracking column: category ticket, own row, the unchecked group, or not tracked', () => {
    const { differs, unchecked, unowned } = moveSections(MOVE_FIXTURE, TRACKING);
    assert.deepEqual(differs[0].moves[0].gaps.map(g => g.tracked), ['#1', NOT_TRACKED], 'stat-stages has no category row in the fixture');
    assert.deepEqual(unowned[0].gaps.map(g => g.tracked), ['none (a balance call)', '#1'], 'an unowned gap reads the move’s own row');
    assert.deepEqual(unchecked.map(move => move.tracked), ['#2', '#3'], 'an unchecked move without a row of its own reads the group row');
});

const EMPTY: Pick<OpenData, 'withheld'> = { withheld: [] };

function holder(name: string, abilities: string[], inGame = true): Holder {
    return { name, num: 1, abilities, inGame };
}

function abilityRow(name: string, state: AbilityRow['state'], held: Holder[], extra: Partial<AbilityRow> = {}): AbilityRow {
    return { name, gen: 3, state, holders: held, reliant: [], mainSeries: `${name} in the main series.`, ...extra };
}

test('abilities: declined, not built, damage half and collisions, with their tracking', () => {
    const kecleon = holder('Kecleon', ['Strong Jaw', 'Tough Claws']);
    const flittle = holder('Flittle', ['Frisk'], false);
    const rows = [
        abilityRow('Frisk', 'declined', [flittle], { reason: 'Nothing acts on it.', reliant: [flittle] }),
        abilityRow('Water Bubble', 'inert', [holder('Dewpider', ['Water Bubble'])]),
        abilityRow('Strong Jaw', 'calc-only', [kecleon], { probe: { side: 'attacker', move: 'Crunch', hp: 1, ratio: 1.5 } }),
        abilityRow('Tough Claws', 'calc-only', [kecleon]),
        abilityRow('Swift Swim', 'works', [holder('Lotad', ['Swift Swim'])]),
    ];
    const sections = abilitySections(rows, [kecleon, flittle], TRACKING);
    assert.deepEqual(sections.declined.map(row => [row.id, row.detail, row.tracked]), [['ability-frisk', 'Nothing acts on it.', undefined]]);
    assert.deepEqual(sections.notBuilt.map(row => [row.id, row.tracked, row.inGame, row.dex]), [['ability-waterbubble', '#4', 1, 1]]);
    assert.deepEqual(sections.damageHalf.map(row => [row.id, row.detail, row.tracked]), [
        ['ability-strongjaw', 'its Crunch ×1.50', NOT_TRACKED],
        ['ability-toughclaws', '', NOT_TRACKED],
    ]);
    assert.equal(sections.collisions.length, 1);
    assert.equal(sections.collisions[0].id, 'pokemon-kecleon');
    assert.equal(sections.collisions[0].tracked, '#5', 'a collision reads its body’s own row first');
    assert.deepEqual(sections.noWorkingAbility.map(body => body.id), ['pokemon-flittle']);

    const data: OpenData = { ...moveSections(MOVE_FIXTURE, TRACKING), ...EMPTY, ...sections };
    assert.deepEqual(
        topicsOf(data).filter(topic => topic.kind === 'ability').map(topic => [topic.key, topic.group]),
        [
            ['ability:frisk', 'Declined, with a reason'],
            ['ability:waterbubble', 'Not built yet'],
            ['ability:strongjaw', 'Only their damage half works'],
            ['ability:toughclaws', 'Only their damage half works'],
        ],
    );
});

test('ids are stable: the moves page’s anchor and @pkmn’s ability id, prefixed', () => {
    assert.equal(moveRowId('Hidden Power Bug'), 'move-hiddenpowerbug');
    assert.equal(moveRowId('U-turn'), 'move-uturn');
    assert.equal(moveRowId('King’s Shield'), 'move-kingsshield');
    assert.equal(abilityRowId('Color Change'), 'ability-colorchange');
    assert.equal(abilityRowId('RKS System'), 'ability-rkssystem');
    assert.equal(pokemonRowId('Mr. Mime'), 'pokemon-mr-mime');
});

test('the fixture renders: the tracking cell words, None today for an empty list', async () => {
    const data: OpenData = {
        ...moveSections(MOVE_FIXTURE, TRACKING),
        ...EMPTY,
        ...abilitySections([], [], TRACKING),
    };
    const page: SitePage = { ...(await pages())[0], body: site => openBody(data, site) };
    const site = createSiteContext([page, ...movePages()], spa);
    const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
    const cells = (id: string) => [...doc.getElementById(id)!.querySelectorAll('td')].map(text);
    assert.deepEqual(cells('move-spectralthief').slice(1, 2), ['Tracked as #1 Not tracked yet']);
    assert.deepEqual(cells('move-smackdown').slice(1, 2), ['none (a balance call) Tracked as #1']);
    assert.deepEqual(cells('move-throatchop').slice(1, 2), ['Tracked as #3']);
    const link = doc.querySelector('#move-fellstinger th a');
    assert.equal(link?.getAttribute('href'), '/wiki/moves/bug/#fellstinger', 'the move links to its row on its type page');
    const after = (id: string) => text(doc.getElementById(id)?.nextElementSibling);
    assert.equal(after('abilities-not-built'), NONE_TODAY);
    assert.equal(after('abilities-declined'), NONE_TODAY);
});

// ─── The shipped page ───

const data = await openData();
const [page] = await pages();
const site = createSiteContext([page, ...contentsPages(), ...movePages()], spa);
const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
const rows = [...doc.querySelectorAll('main tbody tr')];

test('the page: its path, parent, hub and texts', () => {
    assert.equal(page.path, OPEN_MOVES_PATH);
    assert.equal(page.path, '/wiki/open-moves/');
    assert.equal(page.parent, '/wiki/contents/');
    assert.deepEqual(page.hub, { label: OPEN_MOVES_H1 });
    assert.equal(text(doc.querySelector('h1')), OPEN_MOVES_H1);
    assert.ok(page.title.length >= LIMITS.title.min && page.title.length <= LIMITS.title.max, page.title);
    assert.ok(page.description.length >= LIMITS.description.min && page.description.length <= LIMITS.description.max, page.description);
});

test('the shipped page is built from the audit code: section 1 is the priority rows with an owned gap', async () => {
    const moves = classifyMoves(await enumerateMoves(shippedSources()));
    const expected = moves.filter(row => row.priority && row.gaps.length > 0 && row.gaps.every(g => g.owner !== 'none')).map(row => row.name).sort();
    const shown = data.differs.flatMap(group => group.moves.map(move => move.name)).sort();
    assert.deepEqual(shown, expected);
    const unchecked = moves.filter(row => row.priority && row.gaps.length === 0 && row.unchecked);
    assert.equal(data.unchecked.length, unchecked.length);
    for (const group of data.differs) {
        const table = doc.getElementById(group.id)!.nextElementSibling!;
        assert.equal(table.tagName, 'TABLE', `${group.label} has its table`);
        assert.deepEqual([...table.querySelectorAll('tbody tr')].map(row => row.id), group.moves.map(move => move.id));
    }
});

test('an empty list says None today, as the audit docs do', () => {
    for (const [id, list] of [
        ['unchecked', data.unchecked],
        ['unowned', data.unowned],
        ['abilities-not-built', data.notBuilt],
        ['abilities-damage-half', data.damageHalf],
        ['abilities-calc-collisions', data.collisions],
    ] as const) {
        const section: string[] = [];
        for (let node = doc.getElementById(id)!.nextElementSibling; node && !/^H[23]$/.test(node.tagName); node = node.nextElementSibling) {
            // A table with a Discuss button a row stands in its form.
            section.push(node.tagName === 'TABLE' || node.querySelector('table') ? 'TABLE' : text(node));
        }
        assert.equal(section.includes(NONE_TODAY), list.length === 0, `${id}: ${section.join(' | ')}`);
        assert.equal(section.includes('TABLE'), list.length > 0, id);
    }
    // Section 1 holds one h3 and table per category, so it is empty when the next thing after its texts is the next h2.
    const differs: string[] = [];
    for (let node = doc.getElementById('plays-differently')!.nextElementSibling; node && node.tagName !== 'H2'; node = node.nextElementSibling) {
        differs.push(node.tagName === 'TABLE' ? 'TABLE' : text(node));
    }
    assert.equal(differs.includes(NONE_TODAY), data.differs.length === 0, differs.join(' | '));
    assert.equal(differs.filter(part => part === 'TABLE').length, data.differs.length);
});

test('withheld moves are every move the in-game wiki withholds, by its reasons', () => {
    const total = [...MOVE_SUPPORT.blocked.values()].reduce((n, names) => n + names.length, 0);
    assert.equal(data.withheld.reduce((n, group) => n + group.moves.length, 0), total);
    assert.deepEqual(new Set(data.withheld.map(group => group.reason)), new Set(MOVE_SUPPORT.blocked.keys()));
});

test('the abilities are the ability audit’s', () => {
    const abilityRows = classifyAbilities(holders());
    assert.deepEqual(data.declined.map(row => row.name), abilityRows.filter(row => row.state === 'declined').map(row => row.name));
    assert.ok(data.declined.every(row => row.detail.length > 0), 'every declined ability has the table’s reason');
    assert.deepEqual(data.notBuilt.map(row => row.name), abilityRows.filter(row => row.state === 'inert').map(row => row.name));
    assert.deepEqual(data.damageHalf.map(row => row.name), abilityRows.filter(row => row.state === 'calc-only').map(row => row.name));
});

test('every row carries a stable, unique id, and every table head has scope', () => {
    assert.ok(rows.length > 0);
    const ids = rows.map(row => row.id);
    assert.equal(new Set(ids).size, ids.length, 'ids are unique');
    for (const id of ids) assert.match(id, /^(move-[a-z0-9]+|ability-[a-z0-9]+|pokemon-[a-z0-9-]+)$/);
    for (const th of doc.querySelectorAll('main th')) assert.ok(th.getAttribute('scope'), text(th));
});

test('openTopics: one topic per move and ability row, keyed within api-time’s limit', async () => {
    const topics = await openTopics();
    const keys = topics.map(topic => topic.key);
    assert.equal(new Set(keys).size, keys.length, 'keys are unique');
    for (const topic of topics) {
        assert.ok(topic.key.length <= TOPIC_KEY_MAX, topic.key);
        assert.match(topic.key, /^(move|ability):[a-z0-9]+$/);
        assert.equal(topic.key.split(':')[0], topic.kind);
        assert.ok(topic.name.length > 0 && topic.group.length > 0);
    }
    const topicRows = rows.map(row => row.id).filter(id => !id.startsWith('pokemon-'));
    assert.deepEqual(
        keys.map(key => key.replace(':', '-')).sort(),
        topicRows.sort(),
        'the topics are exactly the move and ability rows',
    );
    for (const group of data.differs) {
        for (const move of group.moves) assert.equal(topics.find(topic => topic.kind === 'move' && topic.name === move.name)?.group, group.label);
    }
    const withheld = data.withheld[0];
    assert.equal(topics.find(topic => topic.kind === 'move' && topic.name === withheld.moves[0].name)?.group, `Withheld: ${withheld.reason}`);
});

/** Every table's rows are as wide as its head. */
function assertFullRows(of: Document): void {
    for (const table of of.querySelectorAll('main table')) {
        const width = table.querySelectorAll('thead th').length;
        for (const row of table.querySelectorAll('tbody tr')) assert.equal(row.children.length, width, `${text(table.querySelector('caption'))}: ${row.id}`);
    }
}

test('the Discuss buttons are exactly the topics, one a row, and a Pokémon row has none', async () => {
    const topics = await openTopics();
    assert.ok(topics.length > 0);
    assert.deepEqual(discussButtons(doc), topics.map(topic => ({ key: topic.key, row: topic.name })));
    assertFullRows(doc);
});

test('every kind of table draws the Discuss button, the ones empty in the shipped game too', async () => {
    const kecleon = holder('Kecleon', ['Strong Jaw', 'Tough Claws']);
    const abilities = [
        abilityRow('Frisk', 'declined', [kecleon], { reason: 'Nothing acts on it.' }),
        abilityRow('Water Bubble', 'inert', [kecleon]),
        abilityRow('Strong Jaw', 'calc-only', [kecleon], { probe: { side: 'attacker', move: 'Crunch', hp: 1, ratio: 1.5 } }),
        abilityRow('Tough Claws', 'calc-only', [kecleon]),
    ];
    const fixture: OpenData = { ...moveSections(MOVE_FIXTURE, TRACKING), withheld: data.withheld, ...abilitySections(abilities, [kecleon], TRACKING) };
    const fixturePage: SitePage = { ...page, body: context => openBody(fixture, context) };
    const rendered = parseHtml(renderPage(fixturePage, createSiteContext([fixturePage, ...movePages()], spa), { stylesheet: '/s.css' }));
    assert.deepEqual(discussButtons(rendered).map(button => button.key), topicsOf(fixture).map(topic => topic.key));
    assertFullRows(rendered);
});
