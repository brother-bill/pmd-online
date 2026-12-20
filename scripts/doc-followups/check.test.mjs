/**
 * The doc-followups check: each of its four rules, the allowlist, what it
 * does not read (code spans, fences, link targets), generated regions, the
 * baseline in both directions, and the Open items parser #6319's sweep reuses.
 * Run with `node --test` (chained in `pnpm run lint`).
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DOC_FOLLOWUPS_ALLOWLIST } from './allowlist.mjs';
import {
    baselineOf,
    candidateName,
    checkDoc,
    formatReport,
    generatedRegions,
    main,
    openItemsOf,
    readOpenItems,
    requiresOpenItems,
    scanBlocks,
    untrackedFollowups,
} from './check.mjs';

// An audit doc: rule (d) holds only design docs, and has its own tests below.
const PATH = 'docs/audit/99-test.md';
const DESIGN = 'docs/design/99-test.md';
const doc = (...lines) => lines.join('\n');
const findings = (text, options) => checkDoc(PATH, text, options);
const rules = (text, options) => findings(text, options).map((f) => `${f.line}:${f.rule}`);

test('a clean doc passes, with or without an Open items section', () => {
    assert.deepEqual(findings(doc('# Title', '', 'Everything here shipped.')), []);
    assert.deepEqual(
        findings(doc('# Title', '', '## Open items', '', '- #1234 the gate reads the ledger', '- none (the owner parked it)')),
        [],
    );
});

test('(a) an Open items bullet with no ticket id and no none (reason) fails', () => {
    const text = doc(
        '# Title',
        '',
        '## Open items',
        '',
        '- #1234 tracked',
        '- the gate still reads the old flag',
        '- none',
        '- none ()',
        '- none (asked and answered: the owner keeps it)',
    );
    assert.deepEqual(rules(text), ['6:a', '7:a', '8:a']);
    assert.match(findings(text)[0].message, /ticket id \(#1234\) or with none \(<reason>\)/);
});

test('(a) a nested bullet belongs to its parent and is not checked on its own', () => {
    const text = doc('# Title', '', '## Open items', '', '- #1234 the gate', '  - its first half', '  - its second half', '- #99 the board');
    assert.deepEqual(findings(text), []);
    assert.deepEqual(
        openItemsOf(text).map((item) => item.line),
        [5, 8],
    );
});

test('(b) a marker word with no ticket in its block fails, one finding per block', () => {
    const text = doc(
        '# Title',
        '',
        'The board is a follow-up,',
        'and so is the deferred chest.',
        '',
        '- TODO: the sea sound.',
        '',
        '| row | phase 2 |',
        '',
        '## Open questions',
        '',
        'Not yet checked against Bulbapedia.',
    );
    assert.deepEqual(rules(text), ['3:b', '6:b', '8:b', '10:b', '12:b']);
    assert.match(findings(text)[0].message, /"deferred", "follow-up" with no ticket id/);
});

test('(b) a ticket id anywhere in the same block excuses it, and only that block', () => {
    const text = doc(
        '# Title',
        '',
        'The board is a follow-up',
        '(#4321).',
        '',
        '- deferred: api-time#620 holds it',
        '- deferred, with no ticket',
        '',
        '| a | follow-up | #77 |',
        '| b | follow-up | none |',
    );
    assert.deepEqual(rules(text), ['7:b', '10:b']);
});

test('(b) a link anchor or a page name is not a ticket id', () => {
    assert.deepEqual(rules(doc('# T', '', 'A follow-up, see [doc 4](04-team-rank.md#3-ranks).')), ['3:b']);
    assert.deepEqual(rules(doc('# T', '', 'A follow-up, see doc.md#3.')), ['3:b']);
    assert.deepEqual(rules(doc('# T', '', 'A follow-up in [the ticket](https://example.test/issues/1) #12.')), []);
});

test('(b) the marker words match whole words, in their spellings', () => {
    for (const line of ['a follow up', 'the followups', 'Phase two', 'phase-2', 'two open questions', 'a todo', 'not yet  checked']) {
        assert.deepEqual(rules(doc('# T', '', line)), ['3:b'], line);
    }
    for (const line of ['phase 20', 'phase 2.5 of the plan', 'a phase 1 build', 'undeferred', 'TODOS', 'questions left open', 'checked, not yet shipped']) {
        assert.deepEqual(rules(doc('# T', '', line)), [], line);
    }
});

test('(b) code spans, fences and link targets are not read', () => {
    const text = doc(
        '# Title',
        '',
        'The `deferred` category and ``a `follow-up` span``.',
        '',
        '```ts',
        '// TODO: not read',
        'const phase = "phase 2";',
        '```',
        '',
        '~~~',
        'open question',
        '~~~',
        '',
        'See [the plan](plan.md#follow-up) and <https://example.test/todo>.',
        '',
        '[ref]: notes.md#deferred',
    );
    assert.deepEqual(findings(text), []);
});

test('(b) the comment lines are not read: GENERATED and the baseline itself', () => {
    assert.deepEqual(findings(doc('# T', '', '<!-- doc-followups-baseline: 0 -->', '', '<!-- a follow-up note -->')).map((f) => f.rule), ['baseline']);
});

test('(b) blocks under Open items are skipped, nested headings included', () => {
    const text = doc('# Title', '', '## Open items', '', 'Deferred, all of it:', '', '- #1 the follow-up', '', '### Phase 2', '', 'TODO.', '', '## Next', '', 'TODO.');
    assert.deepEqual(rules(text), ['15:b']);
});

test('(b) the allowlist: a string anywhere in the block, a RegExp, and an entry kept to its files', () => {
    const allowlist = [
        { pattern: 'mechanic:deferred', reason: 'a category' },
        { pattern: /\bdeferred focus\b/i, reason: 'a mechanism' },
        { pattern: 'phase 2 of the fight', reason: 'a boss phase', files: ['docs/audit/71-act-4.md'] },
    ];
    const text = doc('# T', '', 'Its MECHANIC:DEFERRED row.', '', 'Opening uses Deferred Focus.', '', 'In phase 2 of the fight the chains come.');
    assert.deepEqual(rules(text, { allowlist }), ['7:b']);
    assert.deepEqual(checkDoc('docs/audit/71-act-4.md', text, { allowlist }), []);
});

test('the shipped allowlist: every entry carries a reason, and its category entry excuses its category', () => {
    for (const entry of DOC_FOLLOWUPS_ALLOWLIST) {
        assert.ok(entry.reason && entry.reason.length > 10, String(entry.pattern));
        assert.ok(typeof entry.pattern === 'string' || entry.pattern instanceof RegExp);
    }
    assert.deepEqual(findings(doc('# T', '', 'Gust is mechanic:deferred today.')), []);
});

test('generated regions: under the H1 the whole file, under a heading to the next heading at its level or above', () => {
    const whole = scanBlocks(doc('# Audit', '', '<!-- GENERATED by x -->', '', '## A', '', 'TODO', '', '## B', '', 'TODO'));
    assert.deepEqual(generatedRegions(whole), [[1, Infinity]]);
    assert.deepEqual(untrackedFollowups(PATH, whole), []);

    const text = doc(
        '# Doc', //  1
        '', //       2
        '## 7. Ledger', // 3
        '', //       4
        '<!-- GENERATED by `pnpm run audit` -->', // 5
        '', //       6
        'TODO generated', // 7
        '', //       8
        '### Floor', // 9
        '', //       10
        'deferred generated', // 11
        '', //       12
        '## 8. Next', // 13
        '', //       14
        'TODO by hand', // 15
    );
    const blocks = scanBlocks(text);
    assert.deepEqual(generatedRegions(blocks), [[3, 12]]);
    assert.deepEqual(rules(text), ['15:b']);
});

test('(c) a generated doc: every Needs a decision candidate is named by an Open items bullet', () => {
    const text = doc(
        '# Ability audit',
        '',
        '<!-- GENERATED by scripts/audit.ts -->',
        '',
        '## Needs a decision',
        '',
        '- `water-bubble` — halves fire damage; nothing reads it',
        '- **Strong Jaw**: biting moves',
        '- Sand Veil (weather evasion)',
        '- [Illuminate](wiki.md): encounter rate',
        '',
        '## Open items',
        '',
        '- #6400 `water-bubble`',
        '- none (strong jaw is declined by the owner)',
    );
    assert.deepEqual(rules(text), ['9:c', '10:c']);
    assert.match(findings(text)[0].message, /candidate "Sand Veil" is named by no Open items bullet/);
});

test('(c) applies only to a generated doc', () => {
    const text = doc('# Hand-written', '', '## Needs a decision', '', '- `x` — something', '', '## Open items', '', '- #1 y');
    assert.deepEqual(findings(text), []);
});

test('(c) a generated doc with candidates and no Open items fails on each', () => {
    const text = doc('# A', '', '<!-- GENERATED -->', '', '## Needs a decision', '', '- `a` — one', '- `b` — two');
    assert.deepEqual(rules(text), ['7:c', '8:c']);
});

test('candidate names: a code span, bold, a link, or the words before the first separator', () => {
    assert.equal(candidateName('- `water-bubble` — x'), 'water-bubble');
    assert.equal(candidateName('- **Strong Jaw**: x'), 'Strong Jaw');
    assert.equal(candidateName('- [Illuminate](wiki.md): x'), 'Illuminate');
    assert.equal(candidateName('- Sand Veil (weather)'), 'Sand Veil');
    assert.equal(candidateName('- Sand Veil — weather'), 'Sand Veil');
    assert.equal(candidateName('1. Rain Dish, a heal'), 'Rain Dish');
});

test('the baseline: at N it passes, above N every hit is reported', () => {
    const at = doc('# T', '', '<!-- doc-followups-baseline: 2 -->', '', 'A follow-up.', '', 'TODO.');
    assert.deepEqual(findings(at), []);
    const above = doc('# T', '', '<!-- doc-followups-baseline: 1 -->', '', 'A follow-up.', '', 'TODO.');
    assert.deepEqual(rules(above), ['5:b', '7:b']);
    assert.match(findings(above)[0].message, /the doc's baseline allows 1, it has 2/);
});

test('the baseline: below N it fails once on the comment, asking for the lower count', () => {
    const below = doc('# T', '', '<!-- doc-followups-baseline: 3 -->', '', 'A follow-up.');
    assert.deepEqual(findings(below), [
        { line: 3, rule: 'baseline', message: 'doc-followups-baseline is 3 and the doc has 1: lower it to 1' },
    ]);
    const none = doc('# T', '', '<!-- doc-followups-baseline: 2 -->', '', 'All shipped.');
    assert.match(findings(none)[0].message, /no untracked follow-ups left: delete the comment/);
    const zero = doc('# T', '', '<!-- doc-followups-baseline: 0 -->', '', 'All shipped.');
    assert.deepEqual(rules(zero), ['3:baseline']);
    assert.deepEqual(baselineOf(below), { line: 3, count: 3 });
    assert.equal(baselineOf('# T'), null);
});

test('(d) every design doc has an Open items section with a bullet, even one that leaves nothing undone', () => {
    const missing = checkDoc(DESIGN, doc('# Title', '', 'Everything here shipped.'));
    assert.deepEqual(missing.map((f) => `${f.line}:${f.rule}`), ['1:d']);
    assert.match(missing[0].message, /design doc with no ## Open items section/);
    assert.match(missing[0].message, /none \(nothing left undone: <why>\)/);

    const empty = checkDoc(DESIGN, doc('# Title', '', '## 7. Open items', '', 'Nothing left.', '', '## After', '', '- #1 not an Open item'));
    assert.deepEqual(empty.map((f) => `${f.line}:${f.rule}`), ['3:d']);
    assert.match(empty[0].message, /has no bullet/);

    assert.deepEqual(checkDoc(DESIGN, doc('# Title', '', '## §9 Open items', '', '- none (nothing left undone: shipped 2026-12)')), []);
    assert.deepEqual(checkDoc(DESIGN, doc('# Title', '', '### Open items', '', '- #12 frozen: parked')), []);
    assert.deepEqual(checkDoc(DESIGN, doc('# Title', '', '# Open items', '', '- #12 the gate')).map((f) => f.rule), ['d'], 'an H1 is the title, not the section');
});

test('(d) holds docs/design/<name>.md only: not the README, a subfolder, or an audit', () => {
    assert.equal(requiresOpenItems('docs/design/69-dungeon-hud-and-gate.md'), true);
    assert.equal(requiresOpenItems('docs/design/music-catalog.md'), true);
    assert.equal(requiresOpenItems('docs/design/README.md'), false);
    assert.equal(requiresOpenItems('docs/design/cafe-art/inventory.md'), false);
    assert.equal(requiresOpenItems('docs/audit/belly-costs.md'), false);
    assert.deepEqual(checkDoc('docs/design/README.md', doc('# Index', '', 'The docs.')), []);
    assert.deepEqual(checkDoc('docs/design/cafe-art/inventory.md', doc('# Inventory', '', 'Rows.')), []);
});

test('the baseline does not excuse (a), (c) or (d)', () => {
    assert.deepEqual(
        checkDoc(DESIGN, doc('# T', '', '<!-- doc-followups-baseline: 1 -->', '', 'TODO.')).map((f) => `${f.line}:${f.rule}`),
        ['1:d'],
    );
});

test('the baseline does not excuse (a) or (c)', () => {
    const text = doc('# T', '', '<!-- doc-followups-baseline: 1 -->', '', 'TODO.', '', '## Open items', '', '- the board');
    assert.deepEqual(rules(text), ['9:a']);
});

test('the parser: id, ids, done, superseded, frozen, none and a broken bullet', () => {
    const text = doc(
        '# T',
        '',
        '## 9. Open items',
        '',
        'Intro prose is not a bullet.',
        '',
        '- #1234 the gate reads the ledger',
        '- #12, #34 and api-time#620: the board, both halves',
        '- #55 done: the chest',
        '- **#56** (done)',
        '- [#57](https://example.test/57) superseded by #99: folded into the raid',
        '- #58 — superseded by pmd-world#7',
        '- #59 frozen: the Daily Card, parked by the owner',
        '- none (the owner parked it (2026-12-01))',
        '- the sea sound',
        '  - with a nested note',
        '',
        '## After',
        '',
        '- #1 not an Open item',
    );
    assert.deepEqual(openItemsOf(text), [
        { line: 7, ids: ['#1234'], status: 'open', reason: 'the gate reads the ledger' },
        { line: 8, ids: ['#12', '#34', 'api-time#620'], status: 'open', reason: 'the board, both halves' },
        { line: 9, ids: ['#55'], status: 'done', reason: 'the chest' },
        { line: 10, ids: ['#56'], status: 'done', reason: '' },
        { line: 11, ids: ['#57'], status: 'superseded', supersededBy: '#99', reason: 'folded into the raid' },
        { line: 12, ids: ['#58'], status: 'superseded', supersededBy: 'pmd-world#7', reason: '' },
        { line: 13, ids: ['#59'], status: 'frozen', reason: 'the Daily Card, parked by the owner' },
        { line: 14, ids: [], status: 'none', reason: 'the owner parked it (2026-12-01)' },
        { line: 15, ids: [], status: 'open', reason: 'the sea sound - with a nested note' },
    ]);
});

test('readOpenItems reads a file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'doc-followups-'));
    try {
        const file = join(dir, 'doc.md');
        writeFileSync(file, doc('# T', '', '## Open items', '', '- #6319 the sweep', '- none (nothing to do)', ''));
        assert.deepEqual(readOpenItems(file), [
            { line: 5, ids: ['#6319'], status: 'open', reason: 'the sweep' },
            { line: 6, ids: [], status: 'none', reason: 'nothing to do' },
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('main: scans docs/audit and docs/design only, exits 1 with a summary, 0 when clean', () => {
    const root = mkdtempSync(join(tmpdir(), 'doc-followups-'));
    try {
        for (const dir of ['docs/audit', 'docs/design/sub', 'docs/faq']) mkdirSync(join(root, dir), { recursive: true });
        writeFileSync(join(root, 'docs/faq/a.md'), '# FAQ\n\nTODO everywhere.\n');
        writeFileSync(join(root, 'docs/audit/ok.md'), '# Audit\n\nShipped (#12 was the follow-up).\n');
        writeFileSync(join(root, 'docs/design/sub/bad.md'), '# Bad\n\nA follow-up.\n');
        const out = [];
        const err = [];
        const io = { root, cwd: root, log: (s) => out.push(s), error: (s) => err.push(s) };
        assert.equal(main([], io), 1);
        assert.match(err.join('\n'), /^docs\/design\/sub\/bad\.md:3 {2}\(b\) "follow-up" with no ticket id/);
        assert.match(err.join('\n'), /doc-followups: 1 finding\(s\) in 1 doc\(s\): docs\/design\/sub\/bad\.md\./);
        assert.doesNotMatch(err.join('\n'), /faq/);

        assert.equal(main(['--', 'docs/audit'], io), 0);
        assert.match(out.join('\n'), /1 doc\(s\) clean/);
        assert.equal(main(['docs/faq/a.md'], io), 0, 'a path outside the scanned folders is not read');

        writeFileSync(join(root, 'docs/design/sub/bad.md'), '# Bad\n\n<!-- doc-followups-baseline: 1 -->\n\nA follow-up.\n');
        assert.equal(main([], io), 0);
        assert.match(out.at(-1), /2 doc\(s\) clean \(1 baselined follow-up\(s\) left to ticket\)/);

        writeFileSync(join(root, 'docs/design/README.md'), '# Index\n\nThe docs.\n');
        writeFileSync(join(root, 'docs/design/12-gate.md'), '# Gate\n\nShipped.\n');
        err.length = 0;
        assert.equal(main([], io), 1, 'a design doc with no Open items fails; the README and a subfolder file do not');
        assert.match(err.join('\n'), /^docs\/design\/12-gate\.md:1 {2}\(d\) design doc with no ## Open items section/);
        assert.match(err.join('\n'), /1 finding\(s\) in 1 doc\(s\): docs\/design\/12-gate\.md\./);
        writeFileSync(join(root, 'docs/design/12-gate.md'), '# Gate\n\n## Open items\n\n- none (nothing left undone: shipped)\n');
        assert.equal(main([], io), 0);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('formatReport: nothing to report is empty; otherwise the summary comes last', () => {
    assert.equal(formatReport([]), '');
    const report = formatReport([{ path: PATH, line: 3, rule: 'a', message: 'm' }]);
    assert.match(report, /^docs\/audit\/99-test\.md:3 {2}\(a\) m\n/);
    assert.match(report.split('\n').at(-1), /pnpm run lint:doc-followups/);
});
