import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { discussButton, discussForm } from './discuss-button.ts';
import { html } from './html.ts';

test('the button reads Discuss, is named for its row and names its own address; the name is escaped', () => {
    assert.equal(
        discussButton('move', 'uturn', 'U-turn').value,
        '<button formaction="/api/pmd/wiki/discuss/move/uturn" aria-label="Discuss U-turn on Discord">Discuss</button>',
    );
    assert.match(discussButton('ability', 'x', 'A "B"').value, /aria-label="Discuss A &quot;B&quot; on Discord"/);
});

test('the form posts, and has no address of its own', () => {
    assert.equal(discussForm(html`<p>${discussButton('move', 'x', 'X')}</p>`).value, `<form method="post"><p>${discussButton('move', 'x', 'X').value}</p></form>\n`);
});
