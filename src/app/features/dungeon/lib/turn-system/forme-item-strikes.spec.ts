import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { HELD_FORMES, calculatePMDDamage, primalFormes } from '../../../../shared/lib/pokemon-data';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { abilityTheftRefusal, knockOffRefusal } from './held-item-take';
import { strikeDamageContext, strikeSpeciesOf } from './strike-inputs';

/**
 * What the forme items do to a strike (doc 109 §4, §5): the main series' 20%
 * for two move types, by the damage calculator's own rule, and a Primal
 * rolled as its Primal. And who may take one off a hand: nobody but its team.
 */

function body(species: string, over: Partial<DungeonEntity> = {}, statsSpecies = species): DungeonEntity {
    return {
        id: 'a', speciesName: species, pokemonId: '0000', position: { x: 1, y: 1 }, direction: 'right',
        stats: createEntityStats(statsSpecies, 50), moves: ['Tackle'], isPlayer: true, isAlly: false, statuses: [],
        ...over,
    } as DungeonEntity;
}
const TARGET = body('Mew', { id: 'b', isPlayer: false });
const context = { getEntityAt: () => undefined, getFloorConditions: () => [] } as unknown as TurnEngineContext;
const roll = (attacker: DungeonEntity, move: string): number => {
    const result = calculatePMDDamage(strikeSpeciesOf(attacker), 'Mew', move, strikeDamageContext(attacker, TARGET, move, {}, context, false));
    return (result.damage[0] + result.damage[1]) / 2;
};

/** One move of each type the three items boost, and one none does. */
const MOVES = { Steel: 'Flash Cannon', Dragon: 'Dragon Pulse', Water: 'Surf', Ghost: 'Shadow Ball', Electric: 'Thunderbolt' } as const;

describe.each(HELD_FORMES.filter(row => row.how === 'held').map(row => [row.itemName, row] as const))('%s', (_name, row) => {
    const origin = (heldItem: string | null) => body(row.species, { formeSpecies: row.forme, heldItem }, row.forme);

    it.each(Object.entries(MOVES))('%s moves: a fifth stronger when they are its own, and no other', (type, move) => {
        const ratio = roll(origin(row.itemId), move) / roll(origin(null), move);
        expect(ratio).toBeCloseTo(row.boosts!.includes(type as never) ? 1.2 : 1, 1);
        if (!row.boosts!.includes(type as never)) expect(ratio).toBe(1);
        else expect(ratio).toBeGreaterThan(1.15);
    });

    it('says the same two types in the item’s words, works on a Pokémon stored as its forme, and not through Klutz', () => {
        expect(ITEM_REGISTRY[row.itemId].formeBoosts).toEqual(row.boosts);
        const move = MOVES[row.boosts![0] as keyof typeof MOVES];
        expect(roll(body(row.forme, { heldItem: row.itemId }), move)).toBeGreaterThan(roll(body(row.forme), move));
        const klutz = origin(row.itemId);
        klutz.stats.ability = 'Klutz';
        expect('attackerItem' in strikeDamageContext(klutz, TARGET, move, {}, context, false)).toBe(false);
        expect('attackerItem' in strikeDamageContext(body('Mew', { heldItem: row.itemId }), TARGET, move, {}, context, false)).toBe(false);
    });
});

it('a Primal rolls as its Primal: Primal Groudon’s Fire moves get the same-type bonus', () => {
    const groudon = body('Groudon', { megaForme: 'Primal' }, 'Groudon-Primal');
    expect(strikeSpeciesOf(groudon)).toBe('Groudon-Primal');
    const stab = (attacker: DungeonEntity) =>
        calculatePMDDamage(strikeSpeciesOf(attacker), 'Mew', 'Flamethrower', strikeDamageContext(attacker, TARGET, 'Flamethrower', {}, context, false)).isSTAB;
    expect(stab(groudon)).toBe(true);
    expect(stab(body('Groudon'))).toBe(false);
    expect(primalFormes().map(primal => strikeSpeciesOf(body(primal.baseSpecies, { megaForme: 'Primal' }))))
        .toEqual(primalFormes().map(primal => primal.megaSpecies));
});

describe('nobody takes one off a team member (doc 109 §3)', () => {
    it.each(HELD_FORMES.map(row => row.itemId))('%s', heldItem => {
        const holder = body('Dialga', { heldItem });
        const foe = { ...TARGET, heldItem: null };
        expect(abilityTheftRefusal({ taker: foe, loser: holder, puppet: false, anchored: false })).toBe('its-own');
        expect(knockOffRefusal({ user: foe, holder, puppet: false, ownLeader: true, anchored: false })).toBe('its-own');
        // An ordinary band still goes.
        const banded = { ...holder, heldItem: 'power_band' };
        expect(abilityTheftRefusal({ taker: foe, loser: banded, puppet: false, anchored: false })).toBeNull();
        expect(knockOffRefusal({ user: foe, holder: banded, puppet: false, ownLeader: true, anchored: false })).toBeNull();
    });
});
