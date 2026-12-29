import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { classifyEffect, correctedCompatible } from './generate-exclusive-items.ts';
import { run } from './audit-exclusive-items.ts';
import { describeExclusiveEffect as describeEffect } from '../src/app/shared/config/exclusive-items/exclusive-effect-text.ts';

test('the committed report is the one the script writes', () => {
    // `pnpm run audit:exclusive-items -- --write` after any change to the
    // source table, the engine map, the tracking or the registry.
    assert.equal(run(['--check']), 0);
});

test('reads the request\'s sentences as Explorers of Sky means them (phearow, Discord)', () => {
    assert.deepEqual(
        classifyEffect('When in the Treasure Bag, it will raise the Sp. Attack of all compatible Pokémon by 10, and their Sp. Defense by 7.'),
        { kind: 'statBoost', spAtk: 10, spDef: 7 },
    );
    assert.deepEqual(
        classifyEffect('When in the Treasure Bag, it raises the Movement Speed of all compatible Pokémon by 1 when the weather is Sunny.'),
        { kind: 'weatherSpeed', weather: 'sunny' },
    );
    assert.deepEqual(
        classifyEffect('When in the Treasure Bag, it prevents all compatible Pokémon from being damaged by Fire-type moves.'),
        { kind: 'typeGuard', type: 'Fire' },
    );
    assert.deepEqual(
        classifyEffect('When in the Treasure Bag, all damage done to compatible Pokémon by Flying-type moves will be converted into healing instead.'),
        { kind: 'typeAbsorb', type: 'Flying' },
    );
});

test('a sentence no rule knows stays unclassified, so the fidelity spec fails on it', () => {
    const effect = classifyEffect('When in the Treasure Bag, something nobody has seen happens.');
    assert.equal(effect.kind, 'unclassified');
    assert.match(describeEffect(effect), /^UNCLASSIFIED/);
});

test('puts a page\'s wrong Pokémon right, and says when the wiki has done so itself', () => {
    assert.deepEqual(correctedCompatible('Impact Torc', ['Nidoqueen', 'Nidoran♀', 'Nidorino']), ['Nidoqueen', 'Nidoran♀', 'Nidorina']);
    assert.deepEqual(correctedCompatible('Hail Scarf', ['Froslass', 'Glalie', 'Snover']), ['Froslass', 'Glalie', 'Snorunt']);
    // Any other page is read as it stands: King Sash is a Nidorino's.
    assert.deepEqual(correctedCompatible('King Sash', ['Nidoking', 'Nidoran♂', 'Nidorino']), ['Nidoking', 'Nidoran♂', 'Nidorino']);
    assert.throws(() => correctedCompatible('Hail Scarf', ['Froslass', 'Glalie', 'Snorunt']), /drop its COMPATIBLE_CORRECTIONS row/);
});
