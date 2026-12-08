import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { calcCollisions, classify, holders, probeDamage, run } from './audit-ability-coverage.ts';

const bodies = holders();
const rows = classify(bodies);
const row = (name: string) => {
    const found = rows.find(r => r.name === name);
    assert.ok(found, name);
    return found;
};

test('the committed report is the one the script writes', () => {
    // `pnpm run audit:abilities -- --write` after any change to the table,
    // the damage path or the species' abilities.
    assert.equal(run(['--check']), 0);
});

test('the probe sees a damage half and misses an ability with none', () => {
    const jaw = probeDamage('Strong Jaw');
    assert.ok(jaw);
    assert.equal(jaw.side, 'attacker');
    assert.equal(probeDamage('Leaf Guard'), undefined);
});

test('the reported abilities read as the players did (Discord, 2026-12-04 to 12-06)', () => {
    // Built by this pass: a row each, so the game shows its own line.
    assert.equal(row('Strong Jaw').state, 'works-damage');
    assert.equal(row('Water Bubble').state, 'works-damage');
    // Not built yet: Commander means nothing without a Dondozo to ride.
    assert.equal(row('Commander').state, 'inert');
    // Fomantis holds Leaf Guard alone, so nothing it has works yet.
    assert.ok(row('Leaf Guard').reliant.some(body => body.name === 'Fomantis'));
});

test('lists a body whose second damage ability the calc never holds', () => {
    const lost = calcCollisions(rows, bodies);
    // Fixed by this pass: Thick Fat is applied outside the calc now.
    assert.ok(!lost.some(entry => entry.body.name === 'Azumarill'));
    assert.ok(lost.some(entry => entry.body.name === 'Porygon-Z' && entry.lost === 'Download'));
});
