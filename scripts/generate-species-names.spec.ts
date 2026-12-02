import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { parseCsv, render } from './generate-species-names.ts';

test('parseCsv reads quoted fields with commas and doubled quotes', () => {
    assert.deepEqual(parseCsv('a,b\n1,"x, ""y"""\n'), [['a', 'b'], ['1', 'x, "y"']]);
});

test('render keeps Japanese for every species and Spanish only where it differs from English', () => {
    const rows = ['pokemon_species_id,local_language_id,name,genus'];
    for (let dex = 1; dex <= 1025; dex++) {
        rows.push(`${dex},1,ナマエ${dex},`, `${dex},9,Name${dex},`, `${dex},7,${dex === 772 ? 'Código Cero' : `Name${dex}`},`);
    }
    const text = render(rows.join('\n'));
    assert.ok(text.includes('772: "Código Cero",'));
    assert.ok(!text.includes('"Name1"'));
    assert.ok(text.includes('1025: "ナマエ1025",'));
    assert.throws(() => render(rows.slice(0, 10).join('\n')), /Japanese names/);
});
