/**
 * `pmd/no-feature-import`: every import form, from both platform trees, and
 * the files the rule leaves alone. Run: `pnpm run lint` (node --test).
 */
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from './no-feature-import.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
});

const reported = { messageId: 'featureImport' };
const core = 'src/app/core/services/save/save.service.ts';
const shared = 'src/app/shared/lib/items/bag.ts';

tester.run('no-feature-import', rule, {
    valid: [
        // The platform importing the platform.
        { filename: core, code: `import { x } from '../../../shared/lib/items/bag';` },
        { filename: shared, code: `import { x } from '../../../core/services/logger/logger.service';` },
        // A package, and a folder that only starts with the word.
        { filename: core, code: `import { Injectable } from '@angular/core';` },
        { filename: core, code: `import { x } from './features-list';` },
        // A feature importing the platform, or another feature.
        { filename: 'src/app/features/town/services/shop.service.ts', code: `import { x } from '../../../core/services/save/save.service';` },
        { filename: 'src/app/features/town/services/shop.service.ts', code: `import { y } from '../../home/lib/plot';` },
        // The app shell wires features in.
        { filename: 'src/app/app.component.ts', code: `import { x } from './features/town/ui/hub-menu/hub-menu.component';` },
    ],
    invalid: [
        { filename: core, code: `import { x } from '../../../features/town/services/shop.service';`, errors: [reported] },
        { filename: shared, code: `import type { X } from '../../../features/dungeon/lib/turn-system/entity-types';`, errors: [reported] },
        { filename: shared, code: `export { x } from '../../../features/home/lib/plot';`, errors: [reported] },
        { filename: shared, code: `export * from '../../../features/home/lib/plot';`, errors: [reported] },
        { filename: core, code: `const m = await import('../../../features/dev-tools/services/debug-tools.service');`, errors: [reported] },
    ],
});
