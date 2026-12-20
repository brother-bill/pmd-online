import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SQUARE_V5_FIXED, liveSquareV5Files, readSquareV5Manifest } from './square-v5-live.mjs';

const MANIFEST = { contract: 'square-v5.0123abcd.json', atlas: 'atlas/square-v5-atlas.89abcdef.json' };

test('a manifest names the hashed contract and index; nothing outside the folder', () => {
    assert.deepEqual(readSquareV5Manifest(MANIFEST), MANIFEST);
    assert.deepEqual(readSquareV5Manifest({ contract: MANIFEST.contract }), { contract: MANIFEST.contract, atlas: null });
    assert.equal(readSquareV5Manifest({ contract: '../sprites/x.json' }), null);
    assert.equal(readSquareV5Manifest({ contract: MANIFEST.contract, atlas: 'https://evil.test/a.json' }), null);
    assert.equal(readSquareV5Manifest([MANIFEST]), null);
});

test('the live files come from the manifest, asked for past every cache, else the fixed names', async () => {
    const asked = [];
    const answer = (status, body) => async (url) => {
        asked.push(url);
        return new Response(body === undefined ? null : JSON.stringify(body), { status });
    };
    assert.deepEqual(await liveSquareV5Files('https://cdn.test', answer(200, MANIFEST)), MANIFEST);
    assert.match(asked[0], /^https:\/\/cdn\.test\/feature\/hub-world\/square-v5\/manifest\.json\?v=\d+$/);
    assert.deepEqual(await liveSquareV5Files('https://cdn.test', answer(404)), SQUARE_V5_FIXED);
    assert.deepEqual(await liveSquareV5Files('https://cdn.test', answer(200, { contract: 'x' })), SQUARE_V5_FIXED);
    assert.deepEqual(await liveSquareV5Files('https://cdn.test', async () => { throw new TypeError('offline'); }), SQUARE_V5_FIXED);
});
