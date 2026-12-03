/**
 * What eslint.config.mjs turns on where. The app maps several of the shared
 * base's rules to 'off' as a backlog; each one that comes back is pinned
 * here, so a later edit to that map cannot quietly turn it off again.
 * Run: `pnpm run lint` (it runs eslint-rules/*.test.mjs).
 *
 * - no-floating-promises: on app-wide since audit LIB-41; the violations
 *   that predate it are counted in eslint-suppressions.json, which only
 *   shrinks.
 * - no-misused-promises: on in pure logic (src/app/shared/lib) only.
 * - no-restricted-imports: `@singularity/contracts` and every subpath of it,
 *   everywhere, since the app dropped the generated client (epic 74), with
 *   the shared library-boundary patterns kept beside it.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { libraryBoundaryPatterns } from '../scripts/eslint/library-boundary.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

// The probe sources below are lint fixtures, not imports. Their specifiers
// are assembled from parts so the superproject's undeclared-imports scan
// (scripts/turbo-task-graph.test.mjs, a regex over `from '<specifier>'`)
// does not read them as this package importing @singularity/contracts or
// @singularity/auth-contract, which it never does.
const scoped = name => ['@singularity', name].join('/');
const CONTRACTS = scoped('contracts');
const PMD_CONTRACTS = scoped('pmd-contracts');
const AUTH_CONTRACT = scoped('auth-contract');
const eslint = new ESLint({ cwd: APP });

async function severity(file, rule) {
    const config = await eslint.calculateConfigForFile(join(APP, file));
    const entry = config.rules[rule];
    const level = Array.isArray(entry) ? entry[0] : entry;
    return { 0: 'off', 1: 'warn', 2: 'error' }[level] ?? level;
}

describe('eslint.config.mjs', () => {
    for (const file of [
        'src/app/features/lint-probe.ts',
        'src/app/core/scenes/lint-probe.ts',
        'src/app/shared/services/lint-probe.ts',
        'src/app/shared/lib/lint-probe.ts',
        'src/app/features/lint-probe.component.spec.ts',
    ]) {
        it(`reports floating promises in ${file}`, async () => {
            assert.equal(await severity(file, '@typescript-eslint/no-floating-promises'), 'error');
        });
    }

    // Player-facing templates take their words from the packs; developer-only
    // screens, the English-only wiki and the pre-Angular index.html do not.
    for (const [file, level] of [
        ['src/app/features/town/ui/x.component.html', 'error'],
        ['src/app/shared/components/dialog/x.component.ts/1_inline-template.component.html', 'error'],
        ['src/app/features/dev-tools/ui/x.component.html', undefined],
        ['src/app/features/wiki/x.component.html', undefined],
        ['src/index.html', undefined],
    ]) {
        it(`no-hardcoded-text is ${level ?? 'off'} in ${file}`, async () => {
            assert.equal(await severity(file, 'pmd/no-hardcoded-text'), level);
        });
    }

    it('reports misused promises in shared/lib', async () => {
        assert.equal(
            await severity('src/app/shared/lib/lint-probe.ts', '@typescript-eslint/no-misused-promises'),
            'error',
        );
    });

    for (const file of [
        'src/app/app.config.ts',
        'src/app/features/lint-probe.ts',
        'src/app/features/lint-probe.component.spec.ts',
        'src/testing/lint-probe.ts',
        'e2e/tests/lint-probe.spec.ts',
    ]) {
        it(`refuses @singularity/contracts in ${file}, types and subpaths included`, async () => {
            const path = join(APP, file);
            const config = await eslint.calculateConfigForFile(path);
            const entry = config.rules['no-restricted-imports'];
            assert.equal(entry[0], 2);
            assert.deepEqual(entry[1].patterns.slice(0, libraryBoundaryPatterns.length), libraryBoundaryPatterns);
            const probe = new ESLint({
                cwd: APP,
                overrideConfigFile: true,
                overrideConfig: {
                    files: ['**/*.ts'],
                    languageOptions: { parser: tseslint.parser, sourceType: 'module' },
                    rules: { 'no-restricted-imports': entry },
                },
            });
            for (const code of [
                `import { x } from '${CONTRACTS}';`,
                `import type { X } from '${CONTRACTS}';`,
                `import { provideApi } from '${CONTRACTS}/angular';`,
                `export { y } from '${CONTRACTS}/analytics-events';`,
            ]) {
                const [result] = await probe.lintText(code, { filePath: join(APP, 'probe.ts') });
                assert.deepEqual(result.messages.map(m => m.ruleId), ['no-restricted-imports'], code);
            }
            const [allowed] = await probe.lintText(
                `import { pmdSave } from '${PMD_CONTRACTS}'; import { getCurrentUser } from '${AUTH_CONTRACT}';`,
                { filePath: join(APP, 'probe.ts') },
            );
            assert.deepEqual(allowed.messages, []);
        });
    }

    it('suppresses existing floating promises only through the counted file', () => {
        const suppressions = JSON.parse(readFileSync(join(APP, 'eslint-suppressions.json'), 'utf8'));
        for (const [file, rules] of Object.entries(suppressions)) {
            for (const [rule, { count }] of Object.entries(rules)) {
                assert.ok(Number.isInteger(count) && count > 0, `${file} ${rule}: ${count}`);
            }
        }
        const counted = Object.values(suppressions).some(rules => '@typescript-eslint/no-floating-promises' in rules);
        assert.ok(counted, 'no-floating-promises has no suppressions: delete this assertion once the backlog is gone');
    });
});
