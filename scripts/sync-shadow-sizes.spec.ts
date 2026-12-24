import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildTable, opaqueWidth, parseShadowSize, renderTable, SHADOW_SIZES_FILE, withVeryLarge, type Sweep } from './sync-shadow-sizes.ts';
import * as committed from '../src/app/shared/config/shadow-sizes.generated.ts';

test('reads ShadowSize off AnimData.xml: 0 small, 1 medium, 2 large, anything else unknown', () => {
    const xml = (value: string) => `<?xml version="1.0" ?>\n<AnimData>\n\t<ShadowSize>${value}</ShadowSize>\n</AnimData>`;
    assert.deepEqual(['0', '1', '2', '7', 'x'].map(v => parseShadowSize(xml(v))), ['small', 'medium', 'large', null, null]);
    assert.equal(parseShadowSize('<AnimData></AnimData>'), null);
});

test('a large body 38 px wide or more is very large; a smaller one, or a wide medium one, is not', () => {
    assert.equal(withVeryLarge('large', 38), 'veryLarge');
    assert.equal(withVeryLarge('large', 37), 'large');
    assert.equal(withVeryLarge('medium', 60), 'medium');
});

test('measures the opaque columns of one atlas rect, not its neighbors', () => {
    const data = new Uint8Array(8 * 2 * 4);
    for (const x of [1, 3, 6]) data[(8 + x) * 4 + 3] = 255;
    assert.equal(opaqueWidth({ data, width: 8 }, { x: 0, y: 0, w: 5, h: 2 }), 3);
    assert.equal(opaqueWidth({ data, width: 8 }, { x: 0, y: 0, w: 5, h: 1 }), 0);
});

test('lists a species once and only the forms that differ from what they inherit', () => {
    const forms = (sizes: Record<string, committed.ShadowSize | null>) => new Map(Object.entries(sizes));
    const sweep: Sweep = new Map([
        [25, forms({ '0000': 'medium', '0000/0001': 'medium' })],
        [6, forms({
            '0000': 'large', '0000/0001': 'large', '0001': 'veryLarge', '0001/0001': 'veryLarge',
            '0002': null, '0003': 'large', '0003/0001': 'small',
        })],
        [10, forms({ '0000': 'small' })],
    ]);
    const table = buildTable(sweep);
    assert.deepEqual(table.species, { small: [10], large: [6], veryLarge: [] });
    assert.deepEqual(table.forms, { '0006/0001': 'veryLarge', '0006/0003/0001': 'small' });
});

test('the committed table is what the script writes', () => {
    const text = readFileSync(SHADOW_SIZES_FILE, 'utf8');
    const today = /as of the (\d{4}-\d{2}-\d{2}) sweep/.exec(text)![1];
    const table = {
        species: {
            small: [...committed.SMALL_SHADOW_DEX_NOS],
            large: [...committed.LARGE_SHADOW_DEX_NOS],
            veryLarge: [...committed.VERY_LARGE_SHADOW_DEX_NOS],
        },
        forms: { ...committed.FORM_SHADOW_SIZES },
    };
    assert.equal(renderTable(table, today), text);
});
