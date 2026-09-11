import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { resetGameplayRng, setGameplayRng } from '../rng';
import { createEntityStats } from './entity-stats-factory';
import { calculatePMDDamage } from '../../pokemon-data';
import type { DamageTrace, DungeonEntity, TurnEngineContext } from './entity-types';

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const statuses: { targetId: string; status: string }[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: msg => void messages.push(msg),
        removeEntity: () => undefined,
        addDamageTrace: (_trace: DamageTrace) => undefined,
        applyStatusToEntity: (target, status) => {
            statuses.push({ targetId: target.id, status });
            return true;
        },
    };
    return { context, messages, statuses };
}

/** Player attacker one tile left of the enemy target (front-1 reachable). */
function duel(attackerSpecies: string, targetSpecies: string) {
    const attacker = makeEntity({
        id: 'p',
        speciesName: attackerSpecies,
        isPlayer: true,
        position: { x: 1, y: 1 },
        direction: 'right',
    });
    const target = makeEntity({
        id: 'e',
        speciesName: targetSpecies,
        position: { x: 2, y: 1 },
    });
    return { attacker, target, ...makeContext([attacker, target]) };
}

describe('multi-hit moves (stage 1)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('Fury Attack strikes 3 times at rng 0.5 and sums per-strike rolls', () => {
        const { attacker, context, messages } = duel('Spearow', 'Rattata');

        const results = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Fury Attack' },
            context,
        );

        // rng pinned 0.5: distribution roll → 3 strikes; each strike picks
        // roll index 8 of the SINGLE-hit table
        const single = calculatePMDDamage('Spearow', 'Rattata', 'Fury Attack', {
            attackerLevel: 10,
            defenderLevel: 10,
            hitsOverride: 1,
            isCritical: false,
            isTeamMember: true,
        });
        const perStrike = Math.max(1, single.damageRolls[8]);
        expect(results[0].damage).toBe(perStrike * 3);
        expect(messages.join(' ')).toMatch(/Hit 3 times!/);
    });

    it('the strike-count distribution follows mainline odds', () => {
        // Bullet Seed: multihit [2,5], 100 accuracy — the pinned rng value
        // drives ONLY crit + the distribution roll, so the count is exact
        const expected: Record<number, number> = { 0.2: 2, 0.5: 3, 0.75: 4, 0.9: 5 };
        for (const [r, count] of Object.entries(expected)) {
            setGameplayRng(() => Number(r));
            const { attacker, target, context, messages } = duel('Bulbasaur', 'Rattata');
            CombatResolver.resolve(
                attacker,
                { type: 'attack', moveName: 'Bullet Seed' },
                context,
            );
            expect(messages.join(' '), `r=${r}`).toMatch(
                new RegExp(`Hit ${count} times!`),
            );
            expect(target.stats.hp, `r=${r}`).toBeLessThan(target.stats.maxHp);
        }
    });

    it('single-hit moves draw no extra rng (Tackle damage unchanged)', () => {
        const { attacker, context } = duel('Spearow', 'Rattata');
        const [result] = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Tackle' },
            context,
        );
        const calc = calculatePMDDamage('Spearow', 'Rattata', 'Tackle', {
            attackerLevel: 10,
            defenderLevel: 10,
            isCritical: false,
            isTeamMember: true,
        });
        expect(result.damage).toBe(Math.max(1, calc.damageRolls[8]));
    });
});

describe('two-turn charge + recharge (stage 2)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('Solar Beam charges on first use: no damage, state stored', () => {
        const { attacker, target, context, messages } = duel('Bulbasaur', 'Rattata');

        const results = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Solar Beam', direction: 'right' },
            context,
        );

        expect(results[0].damage).toBe(0);
        expect(target.stats.hp).toBe(target.stats.maxHp);
        expect(attacker.stats.charging).toEqual({ moveName: 'Solar Beam', direction: 'right' });
        expect(messages.join(' ')).toMatch(/began charging/i);
    });

    it('a chargedRelease action fires immediately at full power', () => {
        const { attacker, target, context } = duel('Bulbasaur', 'Rattata');

        const results = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Solar Beam', direction: 'right', chargedRelease: true },
            context,
        );

        expect(results[0].damage).toBeGreaterThan(0);
        expect(target.stats.hp).toBeLessThan(target.stats.maxHp);
    });

    it('sunny weather skips Solar Beam’s charge turn', () => {
        const { attacker, target, context } = duel('Bulbasaur', 'Rattata');
        (context as { getWeather?: () => string }).getWeather = () => 'sunny';

        const results = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Solar Beam', direction: 'right' },
            context,
        );

        expect(attacker.stats.charging).toBeUndefined();
        expect(results[0].damage).toBeGreaterThan(0);
        expect(target.stats.hp).toBeLessThan(target.stats.maxHp);
    });

    it('Hyper Beam applies the recharging status to the attacker on a hit', () => {
        const { attacker, target, context, statuses } = duel('Rattata', 'Zubat');

        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Hyper Beam', direction: 'right' },
            context,
        );

        expect(target.stats.hp).toBeLessThan(target.stats.maxHp);
        expect(statuses).toContainEqual({ targetId: 'p', status: 'recharging' });
    });
});

describe('self-destruct (stage 3)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('Self-Destruct faints the user after dealing damage', () => {
        const { attacker, target, context, messages } = duel('Voltorb', 'Rattata');

        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Self-Destruct', direction: 'right' },
            context,
        );

        expect(target.stats.hp).toBeLessThan(target.stats.maxHp);
        expect(attacker.stats.hp).toBe(0);
        expect(messages.join(' ')).toMatch(/blew itself up/i);
    });

    it('non-selfdestruct moves leave the user standing', () => {
        const { attacker, context } = duel('Voltorb', 'Rattata');
        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Tackle', direction: 'right' },
            context,
        );
        expect(attacker.stats.hp).toBeGreaterThan(0);
    });
});

describe('trapping via top-level volatileStatus (stage 4)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('Wrap deals damage AND immobilizes the target', () => {
        const { attacker, target, context, statuses } = duel('Ekans', 'Rattata');

        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Wrap', direction: 'right' },
            context,
        );

        expect(target.stats.hp).toBeLessThan(target.stats.maxHp);
        expect(statuses).toContainEqual({ targetId: 'e', status: 'immobilized' });
    });
});

describe('Counter / Mirror Coat (stage 5)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('an incoming physical hit is remembered on the target', () => {
        const { attacker, target, context } = duel('Rattata', 'Machop');
        CombatResolver.resolve(attacker, { type: 'attack', moveName: 'Tackle' }, context);
        expect(target.stats.lastDamageTaken?.physical).toBeGreaterThan(0);
    });

    it('Counter returns double the stored physical damage', () => {
        const { attacker, target, context } = duel('Machop', 'Rattata');
        attacker.stats.lastDamageTaken = { physical: 7 };

        const [result] = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Counter', direction: 'right' },
            context,
        );

        expect(result.damage).toBe(14);
        expect(target.stats.hp).toBe(target.stats.maxHp - 14);
    });

    it('Counter fails with nothing stored', () => {
        const { attacker, target, context, messages } = duel('Machop', 'Rattata');

        const [result] = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Counter', direction: 'right' },
            context,
        );

        expect(result.damage).toBe(0);
        expect(target.stats.hp).toBe(target.stats.maxHp);
        expect(messages.join(' ')).toMatch(/but it failed/i);
    });

    it('Counter cannot touch Ghost types', () => {
        const { attacker, target, context, messages } = duel('Machop', 'Gastly');
        attacker.stats.lastDamageTaken = { physical: 7 };

        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Counter', direction: 'right' },
            context,
        );

        expect(target.stats.hp).toBe(target.stats.maxHp);
        expect(messages.join(' ')).toMatch(/doesn't affect/i);
    });

    it('Mirror Coat keys off special damage, not physical', () => {
        const { attacker, context, messages } = duel('Wobbuffet', 'Rattata');
        attacker.stats.lastDamageTaken = { physical: 9 };

        const [failed] = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Mirror Coat', direction: 'right' },
            context,
        );
        expect(failed.damage).toBe(0);
        expect(messages.join(' ')).toMatch(/but it failed/i);

        attacker.stats.lastDamageTaken = { special: 6 };
        const [result] = CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Mirror Coat', direction: 'right' },
            context,
        );
        expect(result.damage).toBe(12);
    });
});

describe('raw-stat channel + stat-drop immunity (stage 6)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    const base = {
        attackerLevel: 10,
        defenderLevel: 10,
        isCritical: false,
        isTeamMember: true,
    } as const;

    it('an attack-stat bonus (Power Band / Protein) raises physical damage', () => {
        const plain = calculatePMDDamage('Machop', 'Rattata', 'Tackle', { ...base });
        const banded = calculatePMDDamage('Machop', 'Rattata', 'Tackle', {
            ...base,
            attackerCombatBonuses: { atk: 10 },
        });
        expect(banded.damage[1]).toBeGreaterThan(plain.damage[1]);
    });

    it('a defense-stat bonus (Defense Scarf / Iron) reduces incoming physical damage', () => {
        const plain = calculatePMDDamage('Machop', 'Rattata', 'Tackle', { ...base });
        const guarded = calculatePMDDamage('Machop', 'Rattata', 'Tackle', {
            ...base,
            defenderCombatBonuses: { def: 10 },
        });
        expect(guarded.damage[1]).toBeLessThan(plain.damage[1]);
    });

    it('zero bonuses leave damage bit-identical (golden safety)', () => {
        const plain = calculatePMDDamage('Machop', 'Rattata', 'Tackle', { ...base });
        const zeroed = calculatePMDDamage('Machop', 'Rattata', 'Tackle', {
            ...base,
            attackerCombatBonuses: { atk: 0 },
            defenderCombatBonuses: { def: 0 },
        });
        expect(zeroed.damageRolls).toEqual(plain.damageRolls);
    });

    it('a resolver duel with combatBonuses deals more damage than without', () => {
        const plainDuel = duel('Machop', 'Rattata');
        const [plain] = CombatResolver.resolve(
            plainDuel.attacker,
            { type: 'attack', moveName: 'Tackle' },
            plainDuel.context,
        );
        const boostedDuel = duel('Machop', 'Rattata');
        boostedDuel.attacker.stats.combatBonuses = { atk: 10 };
        const [boosted] = CombatResolver.resolve(
            boostedDuel.attacker,
            { type: 'attack', moveName: 'Tackle' },
            boostedDuel.context,
        );
        expect(boosted.damage).toBeGreaterThan(plain.damage);
    });

    it('Keen Eye blocks opponent accuracy drops but not attack drops', () => {
        const { attacker, target, context, messages } = duel('Rattata', 'Sentret');
        target.stats.ability = 'Keen Eye';
        const accBefore = target.stats.statStages.accuracy;

        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Sand Attack', direction: 'right' },
            context,
        );
        expect(target.stats.statStages.accuracy).toBe(accBefore);
        expect(messages.join(' ')).toMatch(/prevents stat loss/i);

        const atkBefore = target.stats.statStages.atk;
        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'Growl', direction: 'right' },
            context,
        );
        expect(target.stats.statStages.atk).toBeLessThan(atkBefore);
    });

    it('Clear Body blocks everything — including String Shot slows', () => {
        const { attacker, target, context } = duel('Rattata', 'Beldum');
        target.stats.ability = 'Clear Body';

        CombatResolver.resolve(
            attacker,
            { type: 'attack', moveName: 'String Shot', direction: 'right' },
            context,
        );

        expect(target.stats.travelSpeed).toBe(1);
    });
});
