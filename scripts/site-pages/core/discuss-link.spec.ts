import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { discussLink } from './discuss-link.ts';

test('the link reads Discuss, is named for its row, and is nofollow; the name is escaped', () => {
    assert.equal(
        discussLink('move', 'uturn', 'U-turn').value,
        '<a href="/api/pmd/wiki/discuss/move/uturn" rel="nofollow" aria-label="Discuss U-turn on Discord">Discuss</a>',
    );
    assert.match(discussLink('ability', 'x', 'A "B"').value, /aria-label="Discuss A &quot;B&quot; on Discord"/);
});
