/**
 * `node --test scripts/patch-notes/*.test.mjs` (pnpm run test:patch-notes).
 *
 * The committed notes themselves, through the same validator the publish
 * script runs first, plus the pure parts of both scripts on made-up input.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkNote, checkSet, parseNote, wordCount } from './notes.mjs';
import { BACKFILL_FOOTER, planNote, releaseBody } from './publish-backfill.mjs';
import { validateNotes } from './validate.mjs';

const SHA_A = 'a'.repeat(39) + '1';
const SHA_B = 'b'.repeat(39) + '2';
const SING = '5f78082a246e571808d3ed4efe5e298b07d0e099';

const filler = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' ');

function note(extra = '', body = `## Added\n- ${filler}`) {
    return (
        `---\ntag: 2026.09.23+5f78082\ndate: 2026-09-23\npmdSha: ${SHA_A}\n` +
        `singularitySha: ${SING}\nsha7Source: singularity\nperiod: release\n` +
        `title: "September 23, 2026 — A test"\nsource: backfill\n${extra}---\n\n${body}\n`
    );
}

test('every committed note validates, and the set is in one line of history', () => {
    const { notes, problems } = validateNotes();
    assert.deepEqual(problems, []);
    assert.ok(notes.length > 0);
});

test('parses flat frontmatter, quoted strings and booleans', () => {
    const { fields, body } = parseNote(note('internal: true\n'));
    assert.equal(fields.tag, '2026.09.23+5f78082');
    assert.equal(fields.title, 'September 23, 2026 — A test');
    assert.equal(fields.internal, true);
    assert.match(body, /^## Added/);
});

test('a well-formed release note has no problems', () => {
    assert.deepEqual(checkNote('2026.09.23+5f78082.md', parseNote(note())), []);
});

test('the tag must agree with the file name, the date and the right sha', () => {
    const n = parseNote(note().replace('date: 2026-09-23', 'date: 2026-09-22'));
    assert.ok(checkNote('other.md', n).some(p => p.includes('file should be named')));
    assert.ok(
        checkNote('2026.09.23+5f78082.md', n).some(p => p.includes('does not match the tag')),
    );

    const monthly = parseNote(
        note()
            .replace(`singularitySha: ${SING}\n`, '')
            .replace('sha7Source: singularity', 'sha7Source: pmd-online')
            .replace('period: release', 'period: 2026-09'),
    );
    // sha7 5f78082 is the singularity commit's, not the pmd-online pin's.
    assert.ok(
        checkNote('2026.09.23+5f78082.md', monthly).some(p =>
            p.includes('is not the pmd-online sha'),
        ),
    );
});

test('player-facing text refuses internal vocabulary', () => {
    for (const bad of [
        'fixed by the fleet',
        'see #212',
        'commit 537bb671',
        'in src/app/x.ts',
        'a PR landed',
    ]) {
        const problems = checkNote(
            '2026.09.23+5f78082.md',
            parseNote(note('', `## Fixed\n- ${bad} ${filler}`)),
        );
        assert.ok(
            problems.some(p => p.startsWith('contains')),
            bad,
        );
    }
});

test('headings are Added / Changed / Fixed, in that order', () => {
    const body = `## Fixed\n- ${filler}\n\n## Added\n- more`;
    assert.ok(
        checkNote('2026.09.23+5f78082.md', parseNote(note('', body))).some(p =>
            p.includes('out of order'),
        ),
    );
    const odd = `## Improvements\n- ${filler}`;
    assert.ok(
        checkNote('2026.09.23+5f78082.md', parseNote(note('', odd))).some(p =>
            p.includes('is not ##'),
        ),
    );
});

test('short notes pass only when marked internal or short', () => {
    const short = 'Engine work this month; nothing to see yet.';
    assert.ok(
        checkNote('2026.09.23+5f78082.md', parseNote(note('', short))).some(p =>
            p.includes('fewer than'),
        ),
    );
    assert.deepEqual(
        checkNote('2026.09.23+5f78082.md', parseNote(note('internal: true\n', short))),
        [],
    );
    assert.deepEqual(
        checkNote('2026.09.23+5f78082.md', parseNote(note('short: true\n', short))),
        [],
    );
    assert.ok(
        checkNote('2026.09.23+5f78082.md', parseNote(note('short: yes\n', short))).length > 0,
    );
    assert.equal(wordCount('## Added\n- one two\n- three'), 3);
});

test('the set rejects duplicate tags and a broken previousTag chain', () => {
    const a = { file: 'a.md', fields: { tag: 't1', pmdSha: SHA_A } };
    const b = { file: 'b.md', fields: { tag: 't1', pmdSha: SHA_B, previousTag: 't0' } };
    const problems = checkSet([a, b]);
    assert.ok(problems.some(p => p.includes('also used by')));
    assert.ok(problems.some(p => p.includes('previousTag is t0')));
});

// ------------------------------------------------------------ publish planning

const parsed = { file: 'x.md', ...parseNote(note()) };

test('nothing on GitHub yet → create the tag and a published release', () => {
    assert.deepEqual(planNote(parsed, { tagSha: null, release: null }, { update: false }), {
        action: 'create',
        tag: 'create',
    });
});

test('a tag at another sha is a conflict, even with --update', () => {
    const plan = planNote(parsed, { tagSha: SHA_B, release: null }, { update: true });
    assert.equal(plan.action, 'conflict');
});

test('an existing release is skipped unless --update, which also publishes a draft', () => {
    const draft = { id: 1, draft: true, name: 'x', body: 'generated' };
    assert.equal(
        planNote(parsed, { tagSha: SHA_A, release: draft }, { update: false }).action,
        'skip',
    );
    assert.deepEqual(planNote(parsed, { tagSha: SHA_A, release: draft }, { update: true }), {
        action: 'update',
        tag: 'exists',
        publish: true,
    });
    const current = { id: 2, draft: false, name: parsed.fields.title, body: releaseBody(parsed) };
    assert.equal(
        planNote(parsed, { tagSha: SHA_A, release: current }, { update: true }).action,
        'skip',
    );
});

test('the release body is the note plus the backfill footer', () => {
    const body = releaseBody(parsed);
    assert.ok(body.startsWith('## Added'));
    assert.ok(body.trimEnd().endsWith(BACKFILL_FOOTER));
});
