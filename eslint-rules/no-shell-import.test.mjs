/**
 * `pmd/no-shell-import`: every import form, from each tree below the shell,
 * and the files the rule leaves alone. Run: `pnpm run lint` (node --test).
 */
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from './no-shell-import.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
});

const reported = { messageId: 'shellImport' };
const core = ['src/app', 'core/services/scene/scene.service.ts'].join('/');
const shared = 'src/app/shared/lib/items/bag.ts';
const feature = 'src/app/features/town/scenes/hub-world/hub-world.scene.ts';

tester.run('no-shell-import', rule, {
    valid: [
        // What the shell fills, reached by its own file.
        { filename: core, code: `import { SceneCatalog } from '../../scenes/scene-catalog';` },
        // A folder that only starts with the word, and a package.
        { filename: shared, code: `import { x } from './shell-colors';` },
        { filename: feature, code: `import { Injectable } from '@angular/core';` },
        // The app root and the shell itself may.
        { filename: 'src/app/app.config.ts', code: `import { provideGameScenes } from './shell/game-scenes';` },
        { filename: 'src/app/shell/game-scenes.ts', code: `import { x } from './test-api-loader';` },
    ],
    invalid: [
        { filename: core, code: `import { GAME_SCENES } from '../../../shell/game-scenes';`, errors: [reported] },
        { filename: shared, code: `import type { X } from '../../../shell/game-scenes';`, errors: [reported] },
        { filename: feature, code: `export { GAME_SCENES } from '../../../../shell/game-scenes';`, errors: [reported] },
        { filename: feature, code: `export * from '../../../../shell/game-scenes';`, errors: [reported] },
        { filename: feature, code: `const m = import('../../../../shell/test-api-loader');`, errors: [reported] },
    ],
});
