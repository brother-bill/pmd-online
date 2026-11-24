/**
 * scripts/lint-eslint.mjs splits `eslint .` into one process per TypeScript
 * program. These hold its patterns to the tsconfigs: a file in the wrong part
 * is still linted, by the same program, but it builds a second program in
 * that process and puts the memory peak back (2026-11-23: 6.6 GB with three
 * programs in one process). Run by `pnpm run lint`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CACHE_ARGS, E2E_PATTERNS, PARTS, SPEC_PATTERNS, partArgs } from './lint-eslint.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const tsconfig = name => JSON.parse(readFileSync(join(APP, name), 'utf8'));

describe('lint-eslint parts', () => {
    it('lints every root .ts file in the spec part, because only tsconfig.spec.json owns them', () => {
        const include = tsconfig('tsconfig.spec.json').include;
        const rootTs = readdirSync(APP).filter(f => f.endsWith('.ts'));
        assert.ok(rootTs.length > 0);
        for (const file of rootTs) {
            assert.ok(include.includes(file), `${file} is a root .ts file outside tsconfig.spec.json's include`);
        }
        assert.ok(SPEC_PATTERNS.includes('*.ts'));
    });

    it('gives the spec part exactly what tsconfig.editor.json leaves out of src/', () => {
        const editor = tsconfig('tsconfig.editor.json');
        assert.deepEqual(editor.include, ['src/**/*.ts']);
        assert.deepEqual(
            [...editor.exclude].sort(),
            SPEC_PATTERNS.filter(p => p.startsWith('src/')).sort(),
        );
    });

    it('gives the e2e part the directory of its own tsconfig', () => {
        assert.deepEqual(E2E_PATTERNS, ['e2e']);
        assert.deepEqual(tsconfig('e2e/tsconfig.json').include, ['**/*.ts']);
    });

    it('lints the rest of `eslint .` in the app part, ignoring exactly what the other parts lint', () => {
        const app = PARTS.find(p => p.name === 'app');
        assert.equal(app.args[0], '.');
        const ignored = app.args.filter((_, i) => app.args[i - 1] === '--ignore-pattern');
        assert.deepEqual(ignored, ['e2e/**', ...SPEC_PATTERNS]);
        assert.deepEqual(
            PARTS.map(p => p.name),
            ['e2e', 'spec', 'app'],
        );
    });

    it('keeps the content cache unless --no-cache is passed, and names each part in {part}', () => {
        const spec = PARTS.find(p => p.name === 'spec');
        assert.deepEqual(partArgs(spec, []).slice(spec.args.length, spec.args.length + CACHE_ARGS.length), CACHE_ARGS);
        const cold = partArgs(spec, ['--no-cache', '-o', 'lint-{part}.json']);
        assert.ok(!cold.includes('--cache-strategy'));
        assert.ok(cold.includes('lint-spec.json'));
    });
});
