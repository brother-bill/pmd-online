import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * A move's own critical-hit ratio (doc 83's "no category ticket" crit rows):
 * the dex's `critRatio > 1` raises the crit roll's base to
 * `BALANCE.highCritRate` (Explorers' 30% for Slash, Karate Chop, Night Slash
 * and Razor Leaf), and `willCrit` (Wicked Blow, Surging Strikes) makes it 1.
 * The roll is still ONE draw per strike, so the seeded stream keeps its shape.
 */

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    ability: string,
): DungeonEntity {
    const entity: DungeonEntity = {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 30),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
    // No Super Luck, no armor: the base rate alone decides.
    entity.stats.ability = ability;
    return entity;
}

/** A leader beside a foe, one room, a real StatusEngine. */
function duel() {
    const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } }, 'Static');
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 3, y: 2 }, direction: 'left' }, 'Run Away');
    const entities = [leader, foe];
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0.5);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getWeather: () => null,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
    };
    return { leader, foe, context, statusEngine };
}

/** One use of `moveName`, the foe back at full HP first so nothing faints. */
function strike(leader: DungeonEntity, foe: DungeonEntity, moveName: string, context: TurnEngineContext) {
    foe.stats.hp = foe.stats.maxHp;
    leader.moves = [moveName];
    return CombatResolver.resolve(leader, { type: 'attack', moveName, direction: 'right' }, context);
}

/** Every gameplay draw returns `value`; counts them. */
function pinRolls(value: number): { draws: number } {
    const counter = { draws: 0 };
    setGameplayRng(() => {
        counter.draws++;
        return value;
    });
    return counter;
}

afterEach(() => resetGameplayRng());

describe('a move\'s own critical-hit ratio', () => {
    it('Slash crits on a roll under 30%, where Tackle needs one under 12%', () => {
        const { leader, foe, context } = duel();
        const between = (BALANCE.critRate + BALANCE.highCritRate) / 2;

        pinRolls(between);
        expect(strike(leader, foe, 'Slash', context)[0].isCritical).toBe(true);
        expect(strike(leader, foe, 'Tackle', context)[0].isCritical).toBe(false);

        // Just under and at the threshold: the base is exactly highCritRate.
        pinRolls(BALANCE.highCritRate - 1e-9);
        expect(strike(leader, foe, 'Slash', context)[0].isCritical).toBe(true);
        pinRolls(BALANCE.highCritRate);
        expect(strike(leader, foe, 'Slash', context)[0].isCritical).toBe(false);
    });

    it('a seeded stream crits Slash about 30% of the time, Tackle about 12%', () => {
        const { leader, foe, context } = duel();
        const rate = (moveName: string): number => {
            setGameplayRng(mulberry32(5461));
            const strikes = 400;
            let crits = 0;
            for (let i = 0; i < strikes; i++) {
                if (strike(leader, foe, moveName, context)[0].isCritical) crits++;
            }
            return crits / strikes;
        };
        const slash = rate('Slash');
        const tackle = rate('Tackle');
        expect(Math.abs(slash - BALANCE.highCritRate)).toBeLessThan(0.06);
        expect(Math.abs(tackle - BALANCE.critRate)).toBeLessThan(0.05);
    });

    it('Wicked Blow always crits, even on the top roll; Lucky Chant still turns it away', () => {
        const { leader, foe, context, statusEngine } = duel();
        pinRolls(0.999);
        const [hit] = strike(leader, foe, 'Wicked Blow', context);
        expect(hit.hit).toBe(true);
        expect(hit.isCritical).toBe(true);

        statusEngine.apply(foe, 'luckyChant');
        expect(strike(leader, foe, 'Wicked Blow', context)[0].isCritical).toBe(false);
    });

    it('every strike of Surging Strikes is a critical hit', () => {
        const { leader, foe, context } = duel();
        pinRolls(0.999);
        const results = strike(leader, foe, 'Surging Strikes', context).filter(result => result.hit);
        expect(results.length).toBeGreaterThan(0);
        for (const result of results) expect(result.isCritical).toBe(true);
    });

    it('a raised or sure ratio still costs one draw: Slash and Wicked Blow draw as many as Tackle', () => {
        const { leader, foe, context } = duel();
        const draws = (moveName: string, value: number): number => {
            const counter = pinRolls(value);
            strike(leader, foe, moveName, context);
            return counter.draws;
        };
        for (const value of [0.05, 0.2, 0.9]) {
            const tackle = draws('Tackle', value);
            expect(draws('Slash', value), `Slash at ${value}`).toBe(tackle);
            expect(draws('Wicked Blow', value), `Wicked Blow at ${value}`).toBe(tackle);
        }
    });
});
