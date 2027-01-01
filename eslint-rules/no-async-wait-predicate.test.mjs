/**
 * `pmd/no-async-wait-predicate` against the waits that waited for nothing
 * (story-act1, quiz, community-build) and the ones that do wait. The rule
 * reads types, so the cases are linted in a TypeScript program. Run:
 * `pnpm run test:lint-rules`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule, { PROMISE_HOOKS } from './no-async-wait-predicate.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: {
        parser: tseslint.parser,
        ecmaVersion: 'latest',
        sourceType: 'module',
        parserOptions: {
            projectService: { allowDefaultProject: ['*.ts'], defaultProject: 'tsconfig.json' },
            tsconfigRootDir: APP,
        },
    },
});

const filename = join(APP, 'no-async-wait-predicate.case.ts');
const HEAD = `declare const page: { waitForFunction(p: unknown, arg?: unknown, o?: unknown): Promise<unknown>; evaluate<T>(p: () => T): Promise<T> };
declare function waitInPage(page: unknown, what: string, predicate: () => unknown): Promise<void>;
`;
const ok = code => ({ code: HEAD + code, filename });
const bad = (code, messageId = 'asyncPredicate') => ({ code: HEAD + code, filename, errors: [{ messageId }] });

tester.run('no-async-wait-predicate', rule, {
    valid: [
        ok(`page.waitForFunction(() => document.title === 'up');`),
        ok(`page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 1 });`),
        ok(`page.waitForFunction(() => { const api = (window as any).__pmdTestApi; return !!api.camp3d?.state(); });`),
        ok(`const ready = () => document.hasFocus(); page.waitForFunction(ready);`),
        ok(`page.waitForFunction('window.ready');`),
        ok(`waitInPage(page, 'the plot', () => (window as any).__pmdTestApi.currentScene());`),
        // The fix: evaluate awaits.
        ok(`page.evaluate(async () => (window as any).__pmdTestApi.isQuizCompleted());`),
        // The same names on something that is not the test API.
        ok(`declare const frames: { look(): boolean }; page.waitForFunction(() => frames.look());`),
        // A promise hook beside the wait, not in its predicate.
        ok(`page.waitForFunction((id: unknown) => !!id, (window as any).__pmdTestApi.getRoster());`),
    ],
    invalid: [
        // story-act1.spec.ts
        bad(`page.waitForFunction(async () => { const api = (window as any).__pmdTestApi; return (await api.getStoryRecord()) === null; });`),
        bad(`page.waitForFunction(async function () { return false; });`),
        bad(`page.waitForFunction(() => Promise.resolve(false));`),
        bad(`page.waitForFunction(() => document.fonts.ready.then(() => false));`),
        bad(`page.waitForFunction((on: boolean) => on || Promise.resolve(false), true);`),
        bad(`const settled = async () => false; page.waitForFunction(settled);`),
        bad(`waitInPage(page, 'the plot', async () => false);`),
        // quiz.spec.ts, community-build.spec.ts: \`any\`, so by name.
        bad(`page.waitForFunction(() => (window as any).__pmdTestApi.isQuizCompleted(), undefined, { timeout: 15_000 });`, 'promiseHook'),
        bad(`page.waitForFunction(() => { const api = (window as any).__pmdTestApi; return api?.getProfile(); });`, 'promiseHook'),
        bad(`page.waitForFunction(() => { const lake = (window as any).__pmdTestApi.lakeside; return lake.look(); });`, 'promiseHook'),
        bad(`waitInPage(page, 'the quiz', () => !!(window as any).__pmdTestApi!['isQuizCompleted']());`, 'promiseHook'),
    ],
});

describe('PROMISE_HOOKS', () => {
    it('names only hooks the test API still has', () => {
        const source = [
            'src/app/shell/test-api/test-api.service.ts',
            'src/app/features/home/view-3d/camp/camp-3d-probe.ts',
            'src/app/features/colosseum/view-3d/colosseum-3d-view.component.ts',
            'src/app/features/fishing/view-3d/lakeside-view.component.ts',
        ].map(file => readFileSync(join(APP, file), 'utf8')).join('\n');
        const gone = [...PROMISE_HOOKS].filter(hook => !new RegExp(`^\\s+${hook.split('.').at(-1)}: `, 'm').test(source));
        assert.deepEqual(gone, []);
    });
});
