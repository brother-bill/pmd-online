/**
 * What scripts/english-literals.mjs counts as English a player might read,
 * and what it leaves alone. Run: `pnpm run lint`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prose, scanSource } from './english-literals.mjs';

describe('prose', () => {
    for (const text of ['The party is full.', 'Use the seed', '${name} joined the party.', 'A hidden staircase!']) {
        it(`reads "${text}" as English`, () => assert.ok(prose(text)));
    }
    for (const text of [
        'story.register.notice.full',
        'Moves',
        '.frame-foot .actions button',
        'https://example.com/a b',
        '/assets/sound files',
        'pmd-dialog frame wide',
        '{ display: none; }',
    ]) {
        it(`leaves "${text}" alone`, () => assert.equal(prose(text), null));
    }
});

describe('scanSource', () => {
    const scan = code => scanSource('probe.ts', code).map(hit => hit.text);

    it('finds a notice built in code', () => {
        assert.deepEqual(scan(`this.notice.set('The party is full.');`), ['The party is full.']);
    });

    it('skips logs, crash reports and thrown errors', () => {
        assert.deepEqual(
            scan(`
                console.warn('Save database closed under the tab');
                mplog('scene went on unordered');
                throw new Error('Something went very wrong');
                const e = new TypeError('Not a valid code at all');
            `),
            [],
        );
    });

    it('skips decorators: inline templates belong to pmd/no-hardcoded-text', () => {
        assert.deepEqual(scan('@Component({ template: `<p>Hello there friend</p>` }) class A {}'), []);
    });

    it('reports the line of each hit', () => {
        assert.deepEqual(scanSource('probe.ts', `const a = 1;\nconst b = 'Two words here';`), [{ line: 2, text: 'Two words here' }]);
    });
});
