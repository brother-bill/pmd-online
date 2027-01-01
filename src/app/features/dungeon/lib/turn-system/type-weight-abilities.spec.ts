import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    abilityWeightScalar,
    convertedMoveType,
    PMD_ABILITY_EFFECTS,
    TYPE_CONVERSION_EXEMPT_MOVES,
} from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { calculatePMDDamage, explainPMDDamage, isCalcAbility } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { getPMDMove } from '../../../../shared/lib/pokemon-data/pmd-move-adapter';
import { PMD_SUPER_EFFECTIVE } from '../../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { pushLog } from '../../../../../testing/log-text';
import { DungeonStateManager } from '../dungeon-state';
import { abilityMoveType } from './ability-engine';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { strikeDamageContext, strikeMoveType } from './strike-inputs';
import { TurnEngine } from './turn-engine';

/**
 * Move type, weight and an extra hit (#6486, part 14). Refrigerate,
 * Aerilate and Pixilate convert a Normal move for the whole engine, not only
 * the calculator's roll; Heavy Metal and Light Metal change the weight the
 * weight-keyed moves read; Stakeout doubles a hit on a Pokémon that arrived
 * this turn. Parental Bond's second strike is `extra-swing.spec.ts`'s.
 */

const LEVEL = 30;

function body(id: string, species: string, x: number, abilities: string[], flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, LEVEL);
    stats.ability = abilities[0];
    if (abilities[1]) stats.secondAbility = abilities[1];
    else delete stats.secondAbility;
    stats.maxHp = stats.hp = 400;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

const hero = (species: string, ...abilities: string[]) => body('hero', species, 1, abilities, { isPlayer: true });
const foe = (species: string, ...abilities: string[]) => body('enemy-1', species, 2, abilities);

function world(entities: DungeonEntity[], extra: Partial<TurnEngineContext> = {}): TurnEngineContext {
    const messages: string[] = [];
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        ...extra,
    };
}

function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string) {
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, world([attacker, target]));
    return result;
}

const ctx = { attackerLevel: LEVEL, defenderLevel: LEVEL };

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('Refrigerate, Aerilate, Pixilate: a Normal move is converted for the whole engine', () => {
    it('keeps the damage half the calculator’s, with the conversion in `also`', () => {
        for (const [name, to] of [['Refrigerate', 'Ice'], ['Aerilate', 'Flying'], ['Pixilate', 'Fairy']] as const) {
            const row = PMD_ABILITY_EFFECTS[name];
            expect(row.mechanic, name).toEqual({ kind: 'smogonDamage' });
            expect(row.also, name).toEqual([{ kind: 'convertMoveType', from: 'Normal', to }]);
            expect(isCalcAbility(name), name).toBe(true);
        }
    });

    it('strikeMoveType reads the conversion where it reads Normalize, and the regular attack stays typeless', () => {
        const aurorus = hero('Aurorus', 'Refrigerate');
        const context = world([aurorus]);
        const tackle = strikeMoveType(aurorus, getPMDMove('Tackle'), context);
        expect(tackle.effectType).toBe('Ice');
        expect(tackle.abilityType).toBe('Ice');
        // The calc is never told the converted type: it converts the move itself.
        expect(tackle.floorType).toBeUndefined();
        expect(strikeMoveType(aurorus, getPMDMove('Tackle'), context, true).effectType).toBeUndefined();
        // A move of another type is its own.
        expect(strikeMoveType(aurorus, getPMDMove('Ember'), context).effectType).toBe('Fire');
    });

    it('comes before Ion Deluge, which then has no Normal move to retype', () => {
        const aurorus = hero('Aurorus', 'Refrigerate');
        const context = world([aurorus], { getFloorConditions: () => ['ionDeluge'] });
        expect(strikeMoveType(aurorus, getPMDMove('Tackle'), context).effectType).toBe('Ice');
        const plain = hero('Rattata', 'Guts');
        expect(strikeMoveType(plain, getPMDMove('Tackle'), world([plain], { getFloorConditions: () => ['ionDeluge'] })).effectType)
            .toBe('Electric');
    });

    it('leaves a move whose type comes from something else alone', () => {
        expect(TYPE_CONVERSION_EXEMPT_MOVES.has('weatherball')).toBe(true);
        expect(convertedMoveType(['Pixilate'], 'weatherball', 'Normal')).toBeUndefined();
        expect(convertedMoveType(['Pixilate'], 'hiddenpower', 'Normal')).toBeUndefined();
        expect(convertedMoveType(['Pixilate'], 'tackle', 'Normal')).toEqual({ type: 'Fairy', ability: 'Pixilate', stronger: true });
        // …and the calculator is kept to the same rule: a clear-sky Weather
        // Ball, which this game renames for its own rule, rolls as without it.
        const withIt = calculatePMDDamage('Altaria', 'Rattata', 'Weather Ball', { ...ctx, attackerAbilities: ['Pixilate'] });
        const without = calculatePMDDamage('Altaria', 'Rattata', 'Weather Ball', { ...ctx, attackerAbilities: ['Cloud Nine'] });
        expect(withIt.damage).toEqual(without.damage);
    });

    it('the type swap reads the converted type: an Ice Tackle is super effective on a Dragon', () => {
        const refrigerated = explainPMDDamage('Aurorus', 'Dratini', 'Tackle', { ...ctx, attackerAbilities: ['Refrigerate'] });
        expect(refrigerated.result.typeEffectiveness).toBe(PMD_SUPER_EFFECTIVE);
        expect(refrigerated.trace.moveType).toBe('Ice');
        expect(refrigerated.trace.typeConversion).toEqual({ ability: 'Refrigerate', from: 'Normal', to: 'Ice' });
        // The calc's own rule adds the fifth of power, and the trace shows it.
        expect(refrigerated.trace.power).toBe(48);
        // Aurorus is Rock/Ice: the converted Tackle earns the same-type bonus.
        expect(refrigerated.result.isSTAB).toBe(true);
        // Ice on a Ghost is no immunity, so nothing is halved.
        const ghost = calculatePMDDamage('Aurorus', 'Gastly', 'Tackle', { ...ctx, attackerAbilities: ['Refrigerate'] });
        expect(ghost.typeEffectiveness).toBe(1);
    });

    it('the typeless regular attack gets neither the conversion nor the power', () => {
        const regular = { ...ctx, typeless: true };
        expect(calculatePMDDamage('Aurorus', 'Dratini', 'Tackle', { ...regular, attackerAbilities: ['Refrigerate'] }).damage)
            .toEqual(calculatePMDDamage('Aurorus', 'Dratini', 'Tackle', { ...regular, attackerAbilities: ['Snow Warning'] }).damage);
    });

    it('Wonder Guard reads it: an Aerilate Tackle is super effective on Shedinja and gets through', () => {
        const shedinja = () => {
            const s = foe('Shedinja', 'Wonder Guard');
            s.stats.hp = s.stats.maxHp = 1;
            return s;
        };
        expect(strike(hero('Pinsir', 'Hyper Cutter'), shedinja(), 'Tackle').damage).toBe(0);
        expect(strike(hero('Pinsir', 'Aerilate'), shedinja(), 'Tackle').damage).toBeGreaterThan(0);
    });

    it('the AI scores the move by its converted type, and by Normalize’s', () => {
        expect(abilityMoveType(foe('Amaura', 'Refrigerate'), getPMDMove('Tackle'))).toBe('Ice');
        expect(abilityMoveType(foe('Amaura', 'Refrigerate'), getPMDMove('Ember'))).toBe('Fire');
        expect(abilityMoveType(foe('Skitty', 'Normalize'), getPMDMove('Ember'))).toBe('Normal');
        expect(abilityMoveType(foe('Rattata', 'Guts'), getPMDMove('Tackle'))).toBe('Normal');
    });
});

describe('Heavy Metal and Light Metal: the weight a move reads', () => {
    it('reads the tuned factors, and the two cancel out', () => {
        expect(PMD_ABILITY_EFFECTS['Heavy Metal'].mechanic).toEqual({ kind: 'weightScalar', scalar: BALANCE.abilities.heavyMetalWeightScalar });
        expect(PMD_ABILITY_EFFECTS['Light Metal'].mechanic).toEqual({ kind: 'weightScalar', scalar: BALANCE.abilities.lightMetalWeightScalar });
        expect(abilityWeightScalar(['Light Metal', 'Heavy Metal'])).toBe(1);
        expect(isCalcAbility('Heavy Metal')).toBe(false);
    });

    it('Low Kick hits a Heavy Metal target harder and a Light Metal one less hard', () => {
        const kick = (abilities: string[]) =>
            explainPMDDamage('Machop', 'Duraludon', 'Low Kick', { ...ctx, defenderAbilities: abilities });
        const plain = kick(['Stalwart']);
        const heavy = kick(['Heavy Metal']);
        const light = kick(['Light Metal']);
        // The weight is the move's own rule, a factor on the damage.
        const rule = (result: ReturnType<typeof kick>) =>
            result.trace.modifiers.find(modifier => modifier.id === 'move-rule')?.factor ?? 1;
        expect(rule(heavy)).toBeGreaterThan(rule(plain));
        expect(rule(light)).toBeLessThan(rule(plain));
        expect(heavy.result.damage[0]).toBeGreaterThan(plain.result.damage[0]);
        expect(rule(kick(['Light Metal', 'Heavy Metal']))).toBe(rule(plain));
        expect(heavy.trace.weights).toEqual([{ side: 'defender', abilities: ['Heavy Metal'], factor: 2, kg: 80 }]);
        expect(kick(['Light Metal', 'Heavy Metal']).trace.weights)
            .toEqual([{ side: 'defender', abilities: ['Light Metal', 'Heavy Metal'], factor: 1, kg: 40 }]);
        expect(plain.trace.weights).toBeUndefined();
    });

    it('Heavy Slam reads both weights, and no other move gets a weight step', () => {
        const slam = explainPMDDamage('Duraludon', 'Machop', 'Heavy Slam', { ...ctx, attackerAbilities: ['Heavy Metal'] });
        expect(slam.trace.weights).toEqual([{ side: 'attacker', abilities: ['Heavy Metal'], factor: 2, kg: 80 }]);
        expect(explainPMDDamage('Duraludon', 'Machop', 'Tackle', { ...ctx, attackerAbilities: ['Heavy Metal'] }).trace.weights)
            .toBeUndefined();
    });
});

describe('Stakeout: double damage on a Pokémon that arrived this turn', () => {
    const stakeoutOf = (result: ReturnType<typeof explainPMDDamage>) =>
        result.trace.modifiers.find(modifier => modifier.id === 'stakeout');

    it('is a pmd-damage step for a holder, off the arrival flag alone', () => {
        const scalar = BALANCE.abilities.stakeoutScalar;
        expect(PMD_ABILITY_EFFECTS['Stakeout'].mechanic).toEqual({ kind: 'freshTargetPower', scalar });
        const fresh = explainPMDDamage('Gumshoos', 'Rattata', 'Tackle', { ...ctx, attackerAbilities: ['Stakeout'], defenderArrivedThisTurn: true });
        expect(stakeoutOf(fresh)?.factor).toBe(scalar);
        expect(stakeoutOf(explainPMDDamage('Gumshoos', 'Rattata', 'Tackle', { ...ctx, attackerAbilities: ['Stakeout'] }))).toBeUndefined();
        expect(stakeoutOf(explainPMDDamage('Gumshoos', 'Rattata', 'Tackle', { ...ctx, attackerAbilities: ['Strong Jaw'], defenderArrivedThisTurn: true })))
            .toBeUndefined();
    });

    it('the strike context carries the flag only for a holder whose target arrived', () => {
        const target = foe('Rattata', 'Guts');
        const arrived = world([], { arrivedThisTurn: () => true });
        expect(strikeDamageContext(hero('Gumshoos', 'Stakeout'), target, 'Tackle', {}, arrived, false).defenderArrivedThisTurn).toBe(true);
        expect(strikeDamageContext(hero('Gumshoos', 'Strong Jaw'), target, 'Tackle', {}, arrived, false)).not.toHaveProperty('defenderArrivedThisTurn');
        expect(strikeDamageContext(hero('Gumshoos', 'Stakeout'), target, 'Tackle', {}, world([]), false)).not.toHaveProperty('defenderArrivedThisTurn');
    });

    describe('the turn engine keeps who arrived', () => {
        function makeEngine(leader: DungeonEntity, others: DungeonEntity[]) {
            const grid = new EntityGrid();
            grid.add(leader);
            for (const other of others) grid.add(other);
            const logged: LogLine[] = [];
            let turn = 4;
            let phase = 'player';
            const store = {
                addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
                syncEntities: vi.fn(),
                turnNumber: vi.fn(() => turn),
                phase: () => phase,
            };
            const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, new DungeonStateManager());
            const internals = engine as unknown as { noteArrivals(bodies: readonly DungeonEntity[]): void };
            return {
                engine,
                store,
                arrive: (...bodies: DungeonEntity[]) => internals.noteArrivals(bodies),
                nextTurn: () => void turn++,
                inPhase: (next: string) => void (phase = next),
            };
        }

        it('a body that arrives is fresh for the rest of that turn, and not the next', () => {
            const rattata = foe('Rattata', 'Guts');
            const h = makeEngine(hero('Gumshoos', 'Stakeout'), [rattata]);
            expect(h.engine.arrivedThisTurn(rattata)).toBe(false);
            h.arrive(rattata);
            expect(h.engine.arrivedThisTurn(rattata)).toBe(true);
            h.nextTurn();
            expect(h.engine.arrivedThisTurn(rattata)).toBe(false);
        });

        it('one that arrives in the world phase, after every swing, is fresh in the next turn', () => {
            const rattata = foe('Rattata', 'Guts');
            const h = makeEngine(hero('Gumshoos', 'Stakeout'), [rattata]);
            h.inPhase('world');
            h.arrive(rattata);
            expect(h.engine.arrivedThisTurn(rattata)).toBe(false);
            h.nextTurn();
            expect(h.engine.arrivedThisTurn(rattata)).toBe(true);
        });

        it('keeps nothing, and reads no turn, with no holder on the floor', () => {
            const rattata = foe('Rattata', 'Guts');
            const h = makeEngine(hero('Gumshoos', 'Strong Jaw'), [rattata]);
            h.arrive(rattata);
            expect(h.store.turnNumber).not.toHaveBeenCalled();
            expect(h.engine.arrivedThisTurn(rattata)).toBe(false);
        });

        it('a late spawn is noted where it is added', () => {
            const late = body('enemy-2', 'Rattata', 3, ['Guts']);
            const h = makeEngine(hero('Gumshoos', 'Stakeout'), []);
            expect(h.engine.addEnemy(late)).toBe(true);
            expect(h.engine.arrivedThisTurn(late)).toBe(true);
        });
    });
});
