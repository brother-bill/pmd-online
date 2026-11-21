/**
 * The American-spelling guard: which words it reads, which it leaves to code,
 * and how it rewrites them. Run with `node --test` (chained in `pnpm run lint`).
 */

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BRITISH_TO_AMERICAN } from './british-words.mjs';
import {
    applyFixes,
    findInRanges,
    FIX_COMMAND,
    formatReport,
    i18nValueRanges,
    inlineTemplateRanges,
    lineAndColumn,
    main,
    markdownRanges,
    matchCase,
    readerFor,
    stringLiteralRanges,
    templateRanges,
} from './check.mjs';

const words = (text, reader) => findInRanges(text, reader(text)).map((hit) => hit.word);
const fixed = (text, reader) => applyFixes(text, findInRanges(text, reader(text)));

test('the owner’s examples all map', () => {
    const owner = {
        colour: 'color',
        centre: 'center',
        cancelled: 'canceled',
        catalogue: 'catalog',
        judgement: 'judgment',
        behaviour: 'behavior',
        neighbour: 'neighbor',
        labelled: 'labeled',
        travelling: 'traveling',
        licence: 'license',
        grey: 'gray',
        favourite: 'favorite',
    };
    for (const [british, american] of Object.entries(owner)) assert.equal(BRITISH_TO_AMERICAN.get(british), american);
});

test('the families inflect', () => {
    assert.equal(BRITISH_TO_AMERICAN.get('recoloured'), 'recolored');
    assert.equal(BRITISH_TO_AMERICAN.get('normalisation'), 'normalization');
    assert.equal(BRITISH_TO_AMERICAN.get('unrecognised'), 'unrecognized');
    assert.equal(BRITISH_TO_AMERICAN.get('paralysed'), 'paralyzed');
    assert.equal(BRITISH_TO_AMERICAN.get('counsellor'), 'counselor');
    assert.equal(BRITISH_TO_AMERICAN.get('marvellous'), 'marvelous');
    assert.equal(BRITISH_TO_AMERICAN.get('recentred'), 'recentered');
    assert.equal(BRITISH_TO_AMERICAN.get('centrepiece'), 'centerpiece');
});

test('words spelled the same in American English are never flagged', () => {
    const american = [
        'emphasis', 'advertise', 'exercise', 'surprise', 'compromise', 'dialogue', 'cancellation', 'propelled',
        'controlled', 'compelled', 'rebelled', 'burnt', 'paralysis', 'hour', 'tour', 'pour', 'detour', 'acre', 'ogre',
        'massacre', 'color', 'center', 'canceled', 'parallel', 'paralleled', 'houndour', 'panpour',
    ];
    for (const word of american) assert.equal(BRITISH_TO_AMERICAN.has(word), false, word);
});

test('matchCase keeps the British word’s case', () => {
    assert.equal(matchCase('colour', 'color'), 'color');
    assert.equal(matchCase('Colour', 'color'), 'Color');
    assert.equal(matchCase('COLOUR', 'color'), 'COLOR');
});

test('Markdown prose is read; code spans, code fences and link targets are not', () => {
    const text = [
        'The colour of the `FlowerColour` row, see [the centre](docs/centre.md).',
        '',
        '```ts',
        "status: 'cancelled';",
        '```',
        '',
        '```text',
        'one soft grey contact shadow',
        '```',
    ].join('\n');
    assert.deepEqual(words(text, markdownRanges), ['colour', 'centre', 'grey']);
});

test('a word that is part of a name in code is left alone', () => {
    const prose = (line) => words(line, markdownRanges);
    assert.deepEqual(prose('catalogue_version and behaviour_id'), []);
    assert.deepEqual(prose('see ui-colours.config.ts and src/colour/x'), []);
    assert.deepEqual(prose('call recentre() on store.catalogue'), []);
    assert.deepEqual(prose('FlowerColour and RhythmJudgement'), []);
    assert.deepEqual(prose('--pmd-colour is a token; https://x.test/colour is a URL'), []);
    assert.deepEqual(prose('colour2 and $colour'), []);
});

test('prose punctuation and hyphenated compounds are still prose', () => {
    assert.deepEqual(words('A colour, the centre. Grey-purple; off-centre (colour-blind).', markdownRanges), [
        'colour', 'centre', 'Grey', 'centre', 'colour',
    ]);
});

test('the English pack: values only, never a key or a {{ param }}', () => {
    const json = '{\n    "colour": {\n        "grey": "A grey {{colour}} sky, cancelled."\n    }\n}\n';
    assert.deepEqual(words(json, i18nValueRanges), ['grey', 'cancelled']);
    assert.equal(fixed(json, i18nValueRanges), '{\n    "colour": {\n        "grey": "A gray {{colour}} sky, canceled."\n    }\n}\n');
});

test('a template: text and read attributes, never bindings, classes or comments', () => {
    const html = [
        '<!-- the colour of it -->',
        '<div class="centre" [style.color]="tag.colour" title="Pick a colour">',
        '  @if (row.colour) { Your favourite {{ row.colour }} }',
        '  <img alt="A grey stone" [attr.aria-label]="labelled" />',
        '</div>',
    ].join('\n');
    assert.deepEqual(words(html, templateRanges), ['colour', 'favourite', 'grey']);
});

test('an inline template is read as a template and the rest of the file as code', () => {
    const ts = [
        '// a colour comment',
        "const colour = 'grey';",
        '@Component({',
        '    template: `<p class="centre">The colour {{ colour }}</p>`,',
        '})',
    ].join('\n');
    assert.deepEqual(words(ts, inlineTemplateRanges), ['colour']);
});

test('prose string literals: a string with a space is prose; ids, holes and comments are not', () => {
    const ts = [
        '// the colour is grey',
        "const id = 'colour';",
        "const line = 'A grey colour';",
        'const note = `Levelling uses ${greyStone(colour)} one curve`;',
        '/* labelled */',
    ].join('\n');
    assert.deepEqual(words(ts, stringLiteralRanges), ['grey', 'colour', 'Levelling']);
    assert.equal(fixed(ts, stringLiteralRanges).split('\n')[3], 'const note = `Leveling uses ${greyStone(colour)} one curve`;');
});

test('readerFor guards en.json, templates, the wiki, the Story Dev script, the attribution ledger and hand-written Markdown, and nothing else', () => {
    assert.equal(readerFor('public/i18n/en.json'), i18nValueRanges);
    assert.equal(readerFor('public/i18n/es.json'), undefined);
    assert.equal(readerFor('public/asset-attribution/manual.json'), i18nValueRanges);
    assert.equal(readerFor('public/zone-ambience/waterfall-lake.json'), undefined);
    assert.equal(readerFor('src/app/features/dev-tools/lib/story-script/story-script-catalog.ts'), stringLiteralRanges);
    assert.equal(readerFor('src/app/features/dev-tools/lib/story-dev/story-dev-catalog.ts'), stringLiteralRanges);
    assert.equal(readerFor('src/app/features/wiki/wiki.component.html'), templateRanges);
    assert.equal(readerFor('src/app/features/wiki/wiki.content.ts'), stringLiteralRanges);
    assert.equal(readerFor('src/app/shared/x.component.ts'), inlineTemplateRanges);
    assert.equal(readerFor('src/app/shared/x.component.spec.ts'), undefined);
    assert.equal(readerFor('docs/design/README.md'), markdownRanges);
    assert.equal(readerFor('THIRD_PARTY_NOTICES.md'), markdownRanges);
    assert.equal(readerFor('AGENTS.md'), undefined);
    assert.equal(readerFor('scripts/american-spelling/british-words.mjs'), undefined);
});

test('the failure report names each file, line, column and American spelling, and ends on the fix command', () => {
    const report = formatReport([
        { path: 'docs/handoffs/player-card-ui.md', line: 12, column: 3, word: 'Behaviour', american: 'Behavior' },
        { path: 'docs/handoffs/player-card-ui.md', line: 30, column: 18, word: 'centred', american: 'centered' },
        { path: 'public/i18n/en.json', line: 4, column: 9, word: 'colour', american: 'color' },
    ]);
    const lines = report.split('\n');
    assert.equal(lines[0], 'docs/handoffs/player-card-ui.md:12:3  Behaviour → Behavior');
    assert.equal(lines[1], 'docs/handoffs/player-card-ui.md:30:18  centred → centered');
    assert.equal(lines[2], 'public/i18n/en.json:4:9  colour → color');
    const summary = lines.slice(lines.indexOf('') + 1).join('\n');
    assert.match(summary, /3 British spelling\(s\) in 2 file\(s\): docs\/handoffs\/player-card-ui\.md, public\/i18n\/en\.json\./);
    assert.match(summary, /"Behavior \(decided\)"/);
    assert.ok(summary.includes(`${FIX_COMMAND} -- docs/handoffs/player-card-ui.md public/i18n/en.json`), summary);
    assert.equal(FIX_COMMAND, 'pnpm run lint:spelling:fix');
    assert.equal(formatReport([]), '');
});

test('the handoff hint appears only when a handoff note is among the files', () => {
    const report = formatReport([{ path: 'docs/design/README.md', line: 1, column: 1, word: 'grey', american: 'gray' }]);
    assert.doesNotMatch(report, /Behavior \(decided\)/);
});

test('lineAndColumn is 1-based', () => {
    assert.deepEqual(lineAndColumn('ab\ncd colour', 6), { line: 2, column: 4 });
    assert.deepEqual(lineAndColumn('colour', 0), { line: 1, column: 1 });
});

test('main over given paths: reports with exit 1, then --fix rewrites and the re-run passes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'american-spelling-'));
    try {
        const file = join(dir, 'handoff.md');
        writeFileSync(file, '# Handoff\n\n## Behaviour (decided)\n\nThe card is centred; `centred_id` stays.\n');
        const errors = [];
        const logs = [];
        const io = { cwd: dir, error: (m) => errors.push(m), log: (m) => logs.push(m) };
        assert.equal(main(['handoff.md'], io), 1);
        const report = errors.join('\n');
        assert.match(report, /handoff\.md:3:4 {2}Behaviour → Behavior/);
        assert.match(report, /handoff\.md:5:13 {2}centred → centered/);
        assert.match(report, /pnpm run lint:spelling:fix -- \S*handoff\.md/);
        assert.equal(main(['--fix', '--', 'handoff.md'], io), 0);
        assert.equal(
            readFileSync(file, 'utf8'),
            '# Handoff\n\n## Behavior (decided)\n\nThe card is centered; `centred_id` stays.\n',
        );
        assert.match(logs.join('\n'), /rewrote 2 British spelling\(s\) in 1 file\(s\)/);
        errors.length = 0;
        assert.equal(main([dir], io), 0);
        assert.deepEqual(errors, []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
