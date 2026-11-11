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
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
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

    it('reports misused promises in shared/lib', async () => {
        assert.equal(
            await severity('src/app/shared/lib/lint-probe.ts', '@typescript-eslint/no-misused-promises'),
            'error',
        );
    });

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
