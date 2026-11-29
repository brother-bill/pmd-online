/**
 * `/guide/`: what the page decides, and that what the game decides comes
 * from the game. The control tables are pinned to `input-bindings.config.ts`
 * row by row (computed here from the config, not from `controls.ts`), and
 * the first dungeon and the partners to their registries.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { PARTNER_CANDIDATES } from '../../../../src/app/features/story/config/partner-registry.ts';
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { DUNGEON_REGISTRY } from '../../../../src/app/shared/config/dungeon-registry.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { fixturePage } from '../../core/spec-fixtures.ts';
import { loadControls } from './ngx-ui-shim.ts';
import { GUIDE_PATH, GUIDE_SECTIONS, pages } from './page.ts';

type Controls = Awaited<ReturnType<typeof loadControls>>;
type Config = typeof import('../../../../src/app/shared/config/input-bindings.config.ts');
type Labels = typeof import('../../../../src/app/shared/lib/controls-labels/controls-labels.ts');

let controls: Controls;
let config: Config;
let labels: Labels;
let guide: SitePage;
let doc: Document;

const pageSource = readFileSync(new URL('./page.ts', import.meta.url), 'utf8');
const controlsSource = readFileSync(new URL('./controls.ts', import.meta.url), 'utf8');
const deckSource = readFileSync(
    new URL('../../../../src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts', import.meta.url),
    'utf8',
);

/** The cells of a table body, row by row: the row header, then each `<td>`. */
const rowsOf = (table: Element) =>
    [...table.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(cell => cell.textContent ?? ''));

const section = (id: string) => {
    const node = doc.getElementById(id)?.closest('section');
    assert.ok(node, `a section headed #${id}`);
    return node;
};

before(async () => {
    controls = await loadControls();
    // Resolved with the hook in place: loadControls() registered it.
    config = await import('../../../../src/app/shared/config/input-bindings.config.ts');
    labels = await import('../../../../src/app/shared/lib/controls-labels/controls-labels.ts');
    [guide] = await pages();
    const site = createSiteContext([guide], await spaLinkTargets());
    doc = parseHtml(renderPage(guide, site, { stylesheet: '/s.css' }));
});

test('the guide is /guide/, an article in the header nav and on the contents page', async () => {
    assert.equal((await pages()).length, 1);
    assert.equal(guide.path, GUIDE_PATH);
    assert.equal(guide.path, '/guide/');
    assert.deepEqual(guide.nav, { label: 'How to play', order: 0 });
    assert.equal(guide.hub?.label, 'How to play');
    assert.equal(guide.ogType, 'article');
});

test('its JSON-LD is an Article, never HowTo', () => {
    const nodes = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent!));
    const types = nodes.map(node => node['@type']);
    assert.ok(types.includes('Article'));
    assert.ok(!types.includes('HowTo'));
    const article = nodes.find(node => node['@type'] === 'Article');
    assert.equal(article.headline, guide.h1);
    assert.equal(article.url, 'https://pmd-online.com/guide/');
});

test('the sections the ticket names, in order, each in the "On this page" list', () => {
    const ids = GUIDE_SECTIONS.map(s => s.id);
    assert.deepEqual(ids, ['starting', 'controls', 'dungeons', 'saving', 'together', 'settings']);
    assert.deepEqual([...doc.querySelectorAll('main section > h2')].map(h => h.id), ids);
    assert.deepEqual(
        [...doc.querySelectorAll('nav[aria-labelledby="on-this-page"] a')].map(a => a.getAttribute('href')),
        ids.map(id => `#${id}`),
    );
});

test('the first dungeon is DUNGEON_REGISTRY[0], read from the registry, not typed', () => {
    const first = DUNGEON_REGISTRY[0];
    assert.ok(section('starting').textContent!.includes(`head straight into ${first.displayName}, the first dungeon`));
    for (const dungeon of DUNGEON_REGISTRY.slice(0, 5)) {
        assert.ok(!pageSource.includes(dungeon.displayName), `page.ts never spells out ${dungeon.displayName}`);
    }
});

test('the partners are PARTNER_CANDIDATES: every one, in order, and the count', () => {
    const text = section('starting').textContent!;
    assert.ok(text.includes(`The list holds ${PARTNER_CANDIDATES.length} Pokémon`));
    let from = 0;
    for (const species of PARTNER_CANDIDATES) {
        const at = text.indexOf(species, from);
        assert.ok(at >= 0, `${species} is listed, after the one before it`);
        from = at + species.length;
    }
    assert.ok(!pageSource.includes(`'${PARTNER_CANDIDATES[0]}'`), 'page.ts never spells out a partner');
});

test('one table per Controls section, in INPUT_ACTION_GROUPS order, each action once at its shipped default', () => {
    const t = controls.translator();
    const tables = [...section('controls').querySelectorAll('section[aria-labelledby^="controls-"]')];
    const groups = config.INPUT_ACTION_GROUPS.filter(group => tables.some(s => s.getAttribute('aria-labelledby') === `controls-${group.id}`));
    assert.deepEqual(
        tables.map(s => s.getAttribute('aria-labelledby')),
        groups.map(group => `controls-${group.id}`),
        'sections keep the config order',
    );

    const listed = new Map<string, string[]>();
    for (const [i, group] of groups.entries()) {
        const table = tables[i].querySelector('table')!;
        assert.equal(tables[i].querySelector('h3')!.textContent, t(labels.GROUP_LABEL_KEYS[group.id]));
        for (const row of rowsOf(table)) listed.set(row[0], row.slice(1));
    }

    const expected = config.ALL_INPUT_ACTIONS.filter(controls.offered);
    assert.equal(listed.size, expected.length, 'every offered action has exactly one row');
    for (const action of expected) {
        const label = t(labels.ACTION_LABEL_KEYS[action]);
        const cells = listed.get(label);
        assert.ok(cells, `a row for ${action} ("${label}")`);
        const binding = config.DEFAULT_INPUT_BINDINGS[action];
        const keys = binding.keys.length ? binding.keys.map(key => labels.keyName(key, t)).join(', ') : 'None';
        const buttons = binding.buttons.length ? binding.buttons.map(button => labels.padButtonName(button, t)).join(', ') : 'None';
        assert.equal(cells[0], keys, `${action}: keyboard`);
        assert.equal(cells[1], buttons, `${action}: controller`);
        assert.equal(cells[2], controls.touchText(action), `${action}: touch`);
    }
});

test('a section lists an action only where the Controls dialog does: its first group, never one marked listedBelow', () => {
    const owner = new Map<string, string>();
    for (const { group, actions } of controls.sectionActions()) {
        for (const action of actions) {
            assert.ok(!owner.has(action), `${action} listed twice`);
            assert.ok(!(group.listedBelow ?? []).includes(action));
            owner.set(action, group.id);
        }
    }
    assert.equal(owner.get(config.INPUT_ACTIONS.SPRINT), 'walking');
    assert.equal(owner.get(config.INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT), 'camp3d', 'the home3d group hands its camp turns below');
});

test('a changed default changes the table: the cells are computed from the binding', () => {
    const t = controls.translator();
    const sprint = config.INPUT_ACTIONS.SPRINT;
    assert.equal(controls.keyboardText(sprint, t), config.DEFAULT_INPUT_BINDINGS[sprint].keys.map(k => labels.keyName(k, t)).join(', '));
    assert.equal(controls.touchText(config.INPUT_ACTIONS.ISSUE_REPORT), controls.TOUCH_OWN_CONTROL[config.INPUT_ACTIONS.ISSUE_REPORT]);
    assert.equal(controls.touchText(config.INPUT_ACTIONS.DUNGEON_MOVE_1), controls.TOUCH_ON_SCREEN, 'no pad button, no touch pad control');
    assert.doesNotMatch(controlsSource, /keys:\s*\[/, 'controls.ts declares no key of its own');
});

test('the touch pad table matches the controls touch-controls.component.ts draws', () => {
    const { LibGamepadButton } = controls;
    const named = (index: number) => Object.entries(LibGamepadButton).find(([, value]) => value === index)?.[0];
    for (const index of [LibGamepadButton.LT, LibGamepadButton.RT, LibGamepadButton.START]) {
        assert.ok(deckSource.includes(`press($event, BTN.${named(index)})`), `the deck presses ${named(index)}`);
    }
    for (const face of ['A', 'B', 'X', 'Y'] as const) {
        assert.match(deckSource, new RegExp(`index: LibGamepadButton\\.${face}, key: '${face.toLowerCase()}', label: '${face}'`));
        assert.equal(controls.TOUCH_DECK[LibGamepadButton[face]], face);
    }
    assert.match(deckSource, />\s*L\s*<\/button>/);
    assert.match(deckSource, />\s*R\s*<\/button>/);
    assert.equal(controls.TOUCH_DECK[LibGamepadButton.LT], 'L');
    assert.equal(controls.TOUCH_DECK[LibGamepadButton.RT], 'R');
    assert.match(deckSource, /LibGamepadButton\.DPAD_UP/, 'the stick sends the d-pad');
    assert.match(deckSource, /reports\.open\(\)/, 'the ! button opens the report');
    for (const button of [LibGamepadButton.LB, LibGamepadButton.RB, LibGamepadButton.SELECT, LibGamepadButton.L3, LibGamepadButton.R3]) {
        assert.equal(controls.TOUCH_DECK[button], undefined, `${named(button)} has no touch pad control`);
        assert.ok(!deckSource.includes(`BTN.${named(button)})`), `the deck does not press ${named(button)}`);
    }
});

test('the basics table is the Settings screen reference, row for row, with words for the circled letters', () => {
    const pack = controls.englishPack();
    const ref = controls.lookup(pack, 'story.settings.controls.ref') as Record<string, Record<string, string>>;
    const table = section('controls').querySelector('table')!;
    const rows = rowsOf(table);
    assert.deepEqual(rows.map(row => row[0]), Object.values(ref).map(row => row['label']));
    assert.ok(rows.every(row => row.every(cell => !/[ⒶⒷⓍⓎ]/.test(cell))));
    const attack = rows.find(row => row[0] === ref['attack']['label'])!;
    assert.deepEqual(attack.slice(1), [ref['attack']['keyboard'], controls.plainLetters(ref['attack']['gamepad']), ref['attack']['touch']]);
});

test('the other-controller table is padButtonName for each family', () => {
    const t = controls.translator();
    const { LibGamepadButton } = controls;
    const table = section('controls').querySelectorAll('table')[1];
    const first = rowsOf(table)[0];
    assert.deepEqual(first, [
        labels.padButtonName(LibGamepadButton.A, t, 'xbox'),
        labels.padButtonName(LibGamepadButton.A, t, 'playstation'),
        labels.padButtonName(LibGamepadButton.A, t, 'nintendo'),
    ]);
});

test('every table header has a scope, and every key the page reads is in the English pack', () => {
    for (const th of doc.querySelectorAll('main th')) assert.ok(['col', 'row'].includes(th.getAttribute('scope') ?? ''), th.textContent!);
    const t = controls.translator();
    assert.throws(() => t('story.controls.noSuchKey'), /no English text/);
});

test('wiki links go to a WIKI_SECTIONS id: /wiki#<id> today, the static /wiki/<id>/ page once it exists', async () => {
    const ids = new Set(WIKI_SECTIONS.map(s => s.id));
    const hrefs = [...doc.querySelectorAll('main a')].map(a => a.getAttribute('href')!).filter(href => href.startsWith('/wiki'));
    assert.ok(hrefs.length >= 8);
    for (const href of hrefs) assert.ok(ids.has(href.replace('/wiki#', '')), href);

    const items = fixturePage({ path: '/wiki/items/' });
    const site = createSiteContext([guide, items], await spaLinkTargets());
    const withPage = parseHtml(renderPage(guide, site, { stylesheet: '/s.css' }));
    assert.ok(withPage.querySelector('main a[href="/wiki/items/"]'));
    assert.ok(!withPage.querySelector('main a[href="/wiki#items"]'));
});

test('the language names carry their own lang', () => {
    const spans = [...section('settings').querySelectorAll('span[lang]')].map(span => span.getAttribute('lang'));
    assert.deepEqual(spans, ['en', 'es', 'ja']);
});
