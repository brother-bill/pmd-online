import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { isAloft, isGrounded } from './floor-conditions';
import { floatsOverGround, hasStatus, isHeldDown, mapDexStatus, StatusEngine, statusRefused } from './status-engine';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { pushLog } from '../../../../../testing/log-text';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import type { StatusType } from '../../../../shared/types/status';

/**
 * The status category's two riders that waited on a dungeon reading (doc 83
 * §3.11, #7114), through the real `CombatResolver` and `StatusEngine`:
 *
 * - Smack Down (and Thousand Arrows, which carries the same `smackdown`
 *   volatile) leaves a body that flies or floats Grounded, and a Grounded
 *   Flying type or Levitate holder takes Earthquake.
 * - Core Enforcer lays Gastro Acid only on a target that has already used a
 *   move this turn (`TurnEngineContext.hasActedThisTurn`).
 *
 * Every draw is pinned at 0.5: the accuracy roll hits, no crit, the middle
 * damage roll.
 */

const START_HP = 900;

function body(id: string, species: string, x: number, ability?: string, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 40);
    stats.ability = ability;
    stats.secondAbility = undefined;
    stats.maxHp = 999;
    stats.hp = START_HP;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

interface Bout {
    readonly context: TurnEngineContext;
    readonly messages: string[];
    /** `entity` strikes with `moveName` (the regular attack when undefined); returns the HP the first target lost. */
    strike(entity: DungeonEntity, moveName: string | undefined): number;
}

/**
 * A floor of `entities` with a real status engine behind
 * `applyStatusToEntity`, and the turn engine's acted record unless
 * `noTurn` leaves it out (a context with no turn).
 */
function bout(entities: DungeonEntity[], opts: { conditions?: FloorConditionType[]; noTurn?: boolean } = {}): Bout {
    const messages: string[] = [];
    const addMessage = pushLog(messages);
    const statuses = new StatusEngine();
    const acted = new Set<string>();
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage,
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status: StatusType, source, data, options) =>
            statuses.apply(target, status, addMessage, source, data, options),
        getFloorConditions: () => opts.conditions ?? [],
        ...(opts.noTurn
            ? {}
            : {
                noteActed: (entity: DungeonEntity) => {
                    acted.add(entity.id);
                },
                hasActedThisTurn: (entity: DungeonEntity) => acted.has(entity.id),
            }),
    };
    setGameplayRng(() => 0.5);
    return {
        context,
        messages,
        strike(entity, moveName) {
            const results = CombatResolver.resolve(entity, { type: 'attack', ...(moveName ? { moveName } : {}) }, context);
            return results[0]?.damage ?? 0;
        },
    };
}

/** What `moveName` deals from a Golem to `target`, Grounded first by a Smack Down when `smacked`. */
function earthquakeOn(species: string, ability: string | undefined, smacked: boolean, conditions: FloorConditionType[] = []): number {
    const golem = body('golem', 'Golem', 1, undefined, { isPlayer: true });
    const target = body('target', species, 2, ability);
    const floor = bout([golem, target], { conditions });
    if (smacked) {
        floor.strike(golem, 'Smack Down');
        expect(hasStatus(target, 'grounded'), `${species} is Grounded`).toBe(true);
        target.stats.hp = START_HP;
    }
    const before = target.stats.hp;
    floor.strike(golem, 'Earthquake');
    return before - target.stats.hp;
}

describe('Smack Down: Grounded (doc 83 §3.11)', () => {
    it('maps the dex volatile Smack Down and Thousand Arrows both carry', () => {
        expect(getMoveMechanics('Smack Down').volatileStatus).toBe('smackdown');
        expect(getMoveMechanics('Thousand Arrows').volatileStatus).toBe('smackdown');
        expect(mapDexStatus('smackdown')).toBe('grounded');
    });

    it('a Flying target hit by Smack Down takes Earthquake at the chart’s neutral, as under Gravity', () => {
        const plain = earthquakeOn('Pidgeot', undefined, false);
        const grounded = earthquakeOn('Pidgeot', undefined, true);
        expect(plain).toBeGreaterThan(0);
        expect(grounded).toBeGreaterThan(plain);
        expect(grounded).toBe(earthquakeOn('Pidgeot', undefined, false, ['gravity']));
    });

    it('a Levitate target hit by Smack Down takes Earthquake, where it took nothing before', () => {
        expect(earthquakeOn('Bronzong', 'Levitate', false)).toBe(0);
        const grounded = earthquakeOn('Bronzong', 'Levitate', true);
        expect(grounded).toBeGreaterThan(0);
        expect(grounded).toBe(earthquakeOn('Bronzong', 'Levitate', false, ['gravity']));
    });

    it('brings a Magnet Rise floater down, and Magnet Rise turns no Ground move away while it holds', () => {
        const golem = body('golem', 'Golem', 1, undefined, { isPlayer: true });
        const snorlax = body('target', 'Snorlax', 2);
        snorlax.statuses = [{ type: 'magnetRise', turnsLeft: BALANCE.magnetRiseTurns }];
        expect(floatsOverGround(snorlax, 'Ground')).toBe(true);
        const floor = bout([golem, snorlax]);
        floor.strike(golem, 'Smack Down');
        expect(hasStatus(snorlax, 'grounded')).toBe(true);
        expect(hasStatus(snorlax, 'magnetRise')).toBe(false);
        expect(floatsOverGround(snorlax, 'Ground')).toBe(false);
        // A held-down body cannot rise again until it lets go.
        expect(statusRefused(snorlax, 'magnetRise', snorlax)).toBe(true);
    });

    it('Thousand Arrows grounds too', () => {
        const golem = body('golem', 'Golem', 1, undefined, { isPlayer: true });
        const pidgeot = body('target', 'Pidgeot', 2);
        bout([golem, pidgeot]).strike(golem, 'Thousand Arrows');
        expect(hasStatus(pidgeot, 'grounded')).toBe(true);
    });

    it('lays nothing, and says nothing, on a body that neither flies nor floats or is held down already', () => {
        const golem = body('golem', 'Golem', 1, undefined, { isPlayer: true });
        const snorlax = body('target', 'Snorlax', 2);
        const floor = bout([golem, snorlax]);
        floor.strike(golem, 'Smack Down');
        expect(snorlax.statuses).toEqual([]);
        expect(statusRefused(snorlax, 'grounded')).toBe(true);

        const pidgeot = body('target', 'Pidgeot', 2);
        const second = bout([golem, pidgeot]);
        second.strike(golem, 'Smack Down');
        const lines = second.messages.length;
        second.strike(golem, 'Smack Down');
        expect(pidgeot.statuses?.filter(s => s.type === 'grounded')).toHaveLength(1);
        expect(second.messages.slice(lines).some(line => /unaffected|no effect/i.test(line))).toBe(false);
        // Levitate under Gastro Acid is no Levitate, so there is nothing to knock down.
        const suppressed = body('target', 'Bronzong', 2, 'Levitate', { statuses: [{ type: 'gastroAcid', turnsLeft: 5 }] });
        expect(isAloft(suppressed)).toBe(false);
        expect(statusRefused(suppressed, 'grounded')).toBe(true);
    });

    it('is on the ground for the floor’s rules, for its length', () => {
        const pidgeot = body('target', 'Pidgeot', 2);
        expect(isGrounded(pidgeot, [])).toBe(false);
        new StatusEngine(() => 0.5).apply(pidgeot, 'grounded');
        expect(isHeldDown(pidgeot)).toBe(true);
        expect(isGrounded(pidgeot, [])).toBe(true);
        expect(pidgeot.statuses?.[0]?.turnsLeft).toBe(BALANCE.groundedTurns);
    });
});

describe('Core Enforcer: Gastro Acid on a target that already moved (doc 83 §3.11)', () => {
    it('carries the rule on the profile, not on its name', () => {
        const mechanics = getMoveMechanics('Core Enforcer');
        expect(mechanics.movedTargetStatus).toBe('gastroAcid');
        expect(mechanics.sources.movedTargetStatus).toBe('rule');
        expect(getMoveMechanics('Dragon Pulse').movedTargetStatus).toBeNull();
    });

    it('suppresses only after the target acted this turn', () => {
        const zygarde = body('zygarde', 'Zygarde', 1, undefined, { isPlayer: true });
        const snorlax = body('target', 'Snorlax', 2, 'Thick Fat');
        const floor = bout([zygarde, snorlax]);

        floor.strike(zygarde, 'Core Enforcer');
        expect(hasStatus(snorlax, 'gastroAcid'), 'not yet moved').toBe(false);

        // The target strikes (the regular attack counts as using a move), then Core Enforcer lands.
        floor.strike(snorlax, undefined);
        floor.strike(zygarde, 'Core Enforcer');
        expect(hasStatus(snorlax, 'gastroAcid'), 'already moved').toBe(true);
    });

    it('lays nothing in a context with no turn', () => {
        const zygarde = body('zygarde', 'Zygarde', 1, undefined, { isPlayer: true });
        const snorlax = body('target', 'Snorlax', 2, 'Thick Fat');
        const floor = bout([zygarde, snorlax], { noTurn: true });
        floor.strike(snorlax, 'Tackle');
        floor.strike(zygarde, 'Core Enforcer');
        expect(hasStatus(snorlax, 'gastroAcid')).toBe(false);
    });

    it('is the turn engine’s record: a strike notes its attacker, and nobody else', () => {
        const leader = body('player', 'Zygarde', 1, undefined, { isPlayer: true });
        const foe = body('enemy-0', 'Snorlax', 2);
        const store = {
            inventory: () => [],
            addMessage: () => undefined,
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
            syncEntities: vi.fn(),
            setPhase: () => undefined,
            allyTacticFor: () => 'normal' as const,
            dungeonActive: () => true,
        };
        const engine = new TurnEngine(store as never, new EntityGrid(), { getTileAt: () => ({ type: 2 }) } as never, leader as never, {} as never);
        expect(engine.hasActedThisTurn(foe)).toBe(false);
        engine.noteActed(foe);
        expect(engine.hasActedThisTurn(foe)).toBe(true);
        expect(engine.hasActedThisTurn(leader)).toBe(false);
    });
});
