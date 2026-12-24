import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { run } from './audit-sprite-variants.ts';

test('the committed report is the one the script writes', async () => {
    // `pnpm run audit:sprite-variants -- --write` after a change to the rule
    // classes (src/testing/sprite-form-classes.ts), the forms fixture
    // (`--refresh`) or the sprite-sets fixture (`emit:sprite-sets`).
    assert.equal(await run(['--check']), 0);
});
