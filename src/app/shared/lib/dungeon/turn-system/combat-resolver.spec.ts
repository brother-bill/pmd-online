import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; importing the real phaser bundle
// crashes under jsdom (no canvas 2d context), so stub the package.
vi.mock('phaser', () => ({
    Events: {
        EventEmitter: class {
            emit(): boolean {
                return true;
            }
            on(): this {
                return this;
            }
            off(): this {
                return this;
            }
        },
    },
}));

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DamageTrace, DungeonEntity, TurnEngineContext } from './entity-types';
import { calculatePMDDamage } from '../../pokemon-data';
import { applyEnemyDamageTuning } from '../../../config/balance.config';

/** Math.random pinned to 0.5: hit (acc 100), no crit (0.12 rate), damage roll index 8. */
const PINNED_RANDOM = 0.5;
const PINNED_ROLL_INDEX = 8;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 5),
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
    const traces: DamageTrace[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: msg => void messages.push(msg),
        removeEntity: () => undefined,
        addDamageTrace: trace => void traces.push(trace),
    };
    return { context, messages, traces };
}

describe('CombatResolver enemy damage tuning', () => {
    const originalRandom = Math.random;

    beforeEach(() => {
        Math.random = () => PINNED_RANDOM;
    });

    afterEach(() => {
        Math.random = originalRandom;
    });

    function expectedRawDamage(attackerName: string, defenderName: string, isTeamMember: boolean) {
        const result = calculatePMDDamage(attackerName, defenderName, 'Tackle', {
            attackerLevel: 5,
            defenderLevel: 5,
            isCritical: false,
            isTeamMember,
        });
        return Math.max(1, result.damageRolls[PINNED_ROLL_INDEX]);
    }

    it('scales enemy → player damage through the tuning layer', () => {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 1, y: 1 },
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        const { context, traces } = makeContext([enemy, player]);

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Rattata', 'Pikachu', false);
        const tuned = applyEnemyDamageTuning(raw, { range: 'front-1' });

        expect(results).toHaveLength(1);
        expect(results[0].hit).toBe(true);
        expect(results[0].damage).toBe(tuned);
        expect(traces).toHaveLength(1);
        expect(traces[0].rawDamage).toBe(raw);
        expect(traces[0].tunedDamage).toBe(tuned);
    });

    it('leaves player → enemy damage untouched', () => {
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context, traces } = makeContext([player, enemy]);

        const results = CombatResolver.resolve(player, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Pikachu', 'Rattata', true);

        expect(results).toHaveLength(1);
        expect(results[0].damage).toBe(raw);
        expect(traces[0].rawDamage).toBe(traces[0].tunedDamage);
    });

    it('scales enemy → ally damage as well', () => {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 1, y: 1 },
        });
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        const { context } = makeContext([enemy, ally]);

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Rattata', 'Pikachu', false);
        expect(results[0].damage).toBe(applyEnemyDamageTuning(raw, { range: 'front-1' }));
    });
});
