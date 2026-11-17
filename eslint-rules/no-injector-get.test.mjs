/**
 * `pmd/no-injector-get`: the shapes a lazy lookup takes, and what the rule
 * leaves alone. Run: `pnpm run lint` (node --test).
 */
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from './no-injector-get.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
});

const reported = { messageId: 'injectorGet' };
const core = 'src/app/core/services/save/save.service.ts';
const shared = 'src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts';
const feature = 'src/app/features/town/scenes/hub-world/hub-world.scene.ts';

tester.run('no-injector-get', rule, {
    valid: [
        // The declared forms.
        { filename: core, code: `class A { private readonly clock = inject(GAME_CLOCK); }` },
        { filename: feature, code: `class A { private readonly injector = inject(Injector); run() { effect(fn, { injector: this.injector }); } }` },
        // Other things called get.
        { filename: core, code: `const row = this.cache.get(key); const v = map.get('injector');` },
        // The composition root and the test API may look things up.
        { filename: 'src/app/shell/test-api/test-api.service.ts', code: `const s = this.injector.get(SaveService);` },
        { filename: 'src/app/app.config.ts', code: `const s = injector.get(SaveService);` },
    ],
    invalid: [
        { filename: core, code: `class A { m() { return this.injector.get(SyncService); } }`, errors: [reported] },
        { filename: shared, code: `const t = injector.get(TranslationService);`, errors: [reported] },
        { filename: feature, code: `const s = this.injector.get<SessionStore<User>>(SessionStore);`, errors: [reported] },
        { filename: feature, code: `void this.injector\n    .get(MissionPlanAnswerService)\n    .answer(id);`, errors: [reported] },
        { filename: feature, code: `const s = this.envInjector.get(X); const t = this.parentInjector!.get(Y);`, errors: [reported, reported] },
    ],
});
