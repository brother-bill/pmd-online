/**
 * `pmd/feature-order`: both directions, every import form, an unlisted
 * feature, and the files the rule leaves alone. Run: `pnpm run lint`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { URL } from 'node:url';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule, { FEATURE_ORDER } from './feature-order.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
});

const back = { messageId: 'backEdge' };
const dungeon = 'src/app/features/dungeon/services/dungeon-run.service.ts';
const town = 'src/app/core/services/town-ledger/town-records.service.ts';

tester.run('feature-order', rule, {
    valid: [
        // Up the list: town builds on dungeon.
        { filename: town, code: `import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';` },
        // Its own feature, the platform, a package.
        { filename: dungeon, code: `import { x } from '../lib/turn-system/turn-engine';` },
        { filename: dungeon, code: `import { SaveService } from '../../../core/services/save/save.service';` },
        { filename: dungeon, code: `import { Injectable } from '@angular/core';` },
        // A spec composes what it tests.
        { filename: 'src/app/features/dungeon/services/dungeon-run.service.spec.ts', code: `import { x } from '../../town/config/shop.config';` },
        // Outside features/ the rule says nothing.
        { filename: 'src/app/shell/game-scenes.ts', code: `import { x } from '../features/town/scenes/zone/zone.scene';` },
    ],
    invalid: [
        { filename: dungeon, code: `import { x } from '../../town/config/shop.config';`, errors: [back] },
        { filename: dungeon, code: `import type { X } from '../../town/config/shop.config';`, errors: [back] },
        { filename: dungeon, code: `export { x } from '../../town/config/shop.config';`, errors: [back] },
        { filename: dungeon, code: `export * from '../../town/config/shop.config';`, errors: [back] },
        { filename: dungeon, code: `const m = import('../../town/config/shop.config');`, errors: [back] },
        { filename: dungeon, code: `import { x } from '../../brand-new/thing';`, errors: [{ messageId: 'unlisted' }] },
        { filename: 'src/app/features/brand-new/thing.ts', code: `import { x } from '../dungeon/lib/grid';`, errors: [{ messageId: 'unlisted' }] },
    ],
});

describe('FEATURE_ORDER', () => {
    it('lists every folder under src/app/features, once', () => {
        const folders = readdirSync(new URL('../src/app/features', import.meta.url), { withFileTypes: true })
            .filter(entry => entry.isDirectory())
            .map(entry => entry.name)
            .sort();
        assert.deepEqual([...FEATURE_ORDER].sort(), folders);
    });
});
