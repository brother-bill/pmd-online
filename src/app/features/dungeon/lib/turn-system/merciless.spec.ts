import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { eosAbilities } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Merciless (player report 2026-12-04, "Toxapex in its entirety does not
 * work"): Toxapex's first ability had no row in the ability table, so it
 * did nothing at all. Every hit it lands on a poisoned Pokémon is now a
 * critical hit. Still ONE crit draw per strike, as Focus Energy's sure crit,
 * so the seeded stream keeps its shape; the armors still turn it away.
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
    // The one ability under test; no second one to muddy it.
    entity.stats.ability = ability;
    delete entity.stats.secondAbility;
    return entity;
}

/** A Toxapex leader beside a foe, one room, a real StatusEngine. */
function duel(leaderAbility = 'Merciless', foeAbility = 'Run Away') {
    const leader = makeEntity({ id: 'leader', speciesName: 'Toxapex', isPlayer: true, position: { x: 2, y: 2 } }, leaderAbility);
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 3, y: 2 }, direction: 'left' }, foeAbility);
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

describe('Merciless', () => {
    it("is Toxapex's first ability, beside Limber", () => {
        expect(eosAbilities('Toxapex')).toEqual(['Merciless', 'Limber']);
    });

    it('crits a poisoned target on the top roll, and a healthy one not', () => {
        const { leader, foe, context, statusEngine } = duel();
        pinRolls(0.999);
        expect(strike(leader, foe, 'Poison Jab', context)[0].isCritical).toBe(false);

        statusEngine.apply(foe, 'poison');
        const [hit] = strike(leader, foe, 'Poison Jab', context);
        expect(hit.hit).toBe(true);
        expect(hit.isCritical).toBe(true);
    });

    it('crits a badly poisoned target too', () => {
        const { leader, foe, context, statusEngine } = duel();
        statusEngine.apply(foe, 'badPoison');
        pinRolls(0.999);
        expect(strike(leader, foe, 'Liquidation', context)[0].isCritical).toBe(true);
    });

    it('does nothing without the ability', () => {
        const { leader, foe, context, statusEngine } = duel('Limber');
        statusEngine.apply(foe, 'poison');
        pinRolls(0.999);
        expect(strike(leader, foe, 'Poison Jab', context)[0].isCritical).toBe(false);
    });

    it('is turned away by Shell Armor', () => {
        const { leader, foe, context, statusEngine } = duel('Merciless', 'Shell Armor');
        statusEngine.apply(foe, 'poison');
        pinRolls(0.999);
        expect(strike(leader, foe, 'Poison Jab', context)[0].isCritical).toBe(false);
    });

    it("draws exactly what Focus Energy's sure crit draws", () => {
        // A crit changes how many draws follow it, so the yardstick is the
        // other sure crit, not a strike that did not crit.
        const draws = (ability: string, focus: boolean): number => {
            const { leader, foe, context, statusEngine } = duel(ability);
            statusEngine.apply(foe, 'poison');
            if (focus) statusEngine.apply(leader, 'focusEnergy');
            const counter = pinRolls(0.5);
            expect(strike(leader, foe, 'Poison Jab', context)[0].isCritical).toBe(true);
            return counter.draws;
        };
        expect(draws('Merciless', false)).toBe(draws('Limber', true));
    });
});
