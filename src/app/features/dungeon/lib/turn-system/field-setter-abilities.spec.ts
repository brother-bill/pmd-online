import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { fieldStatBoost, holdsStrongWinds, PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { calculatePMDDamage, explainPMDDamage, isCalcAbility } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { PMD_NEUTRAL } from '../../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import type { PMDDamageContext } from '../../../../shared/lib/pokemon-data/pmd-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLogKeys } from '../../../../../testing/log-text';
import {
    abilityStrongWindsOnFloor,
    floorEntryTerrain,
    resolveDefenderOnHit,
    resolveWeatherVerdicts,
    weatherSetterVerdicts,
    type AbilityHitHooks,
} from './ability-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { AbilityField, DungeonEntity, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { strikeDamageContext } from './strike-inputs';
import { TurnEngine } from './turn-engine';

/**
 * Terrain and weather setters (#6486, part 16): the four Surges and Hadron
 * Engine lay their terrain as a solo floor begins; Orichalcum Pulse brings
 * sun and Delta Stream clear skies through the weather verdicts; Orichalcum
 * Pulse and Hadron Engine raise a stat under their own field; Delta Stream's
 * winds shelter a Flying type; Sand Spit and Seed Sower change the floor
 * when a hit lands on them.
 */

const LEVEL = 30;
const SCALAR = BALANCE.abilities.fieldStatScalar;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, species: string, x: number, side: Side, abilities: string[]): DungeonEntity {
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
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the rows', () => {
    it.each([
        ['Electric Surge', 'electricTerrain'],
        ['Grassy Surge', 'grassyTerrain'],
        ['Misty Surge', 'mistyTerrain'],
        ['Psychic Surge', 'psychicTerrain'],
        ['Hadron Engine', 'electricTerrain'],
    ] as const)('%s lays %s as a floor begins', (name, terrain) => {
        expect(PMD_ABILITY_EFFECTS[name]?.mechanic).toEqual({ kind: 'terrainSetter', terrain });
    });

    it('Orichalcum Pulse is a sun verdict and Delta Stream a clear one, so presence carries them as it is', () => {
        expect(PMD_ABILITY_EFFECTS['Orichalcum Pulse']?.mechanic).toEqual({ kind: 'weatherSetter', weather: 'sun' });
        expect(PMD_ABILITY_EFFECTS['Delta Stream']?.mechanic).toEqual({ kind: 'weatherSetter', weather: 'clear' });
        expect(PMD_ABILITY_EFFECTS['Delta Stream']?.also).toEqual([{ kind: 'strongWinds' }]);
        const koraidon = body('enemy-0', 'Koraidon', 2, 'foe', ['Orichalcum Pulse']);
        const rayquaza = body('player', 'Rayquaza-Mega', 1, 'player', ['Delta Stream']);
        expect(weatherSetterVerdicts([koraidon])).toEqual(['sun']);
        expect(resolveWeatherVerdicts(weatherSetterVerdicts([koraidon, rayquaza]))).toBe('clear');
    });

    it('Sand Spit and Seed Sower change the floor on a hit', () => {
        expect(PMD_ABILITY_EFFECTS['Sand Spit']?.mechanic).toEqual({ kind: 'hitSetsField', weather: 'sandstorm' });
        expect(PMD_ABILITY_EFFECTS['Seed Sower']?.mechanic).toEqual({ kind: 'hitSetsField', terrain: 'grassyTerrain' });
    });

    it('the calc holds none of the four whose damage it changed, so nothing is applied twice', () => {
        for (const name of ['Orichalcum Pulse', 'Hadron Engine', 'Sand Spit', 'Seed Sower']) {
            expect(isCalcAbility(name), name).toBe(false);
        }
    });
});

describe('the floor-entry terrain (floorEntryTerrain)', () => {
    it('lays the holder’s terrain, the first of Electric, Grassy, Misty and Psychic on a tie', () => {
        const lele = body('enemy-0', 'Tapu Lele', 2, 'foe', ['Psychic Surge']);
        const bulu = body('enemy-1', 'Tapu Bulu', 3, 'foe', ['Grassy Surge']);
        expect(floorEntryTerrain([lele])).toMatchObject({ terrain: 'psychicTerrain', holder: lele, ability: 'Psychic Surge' });
        expect(floorEntryTerrain([lele, bulu])).toMatchObject({ terrain: 'grassyTerrain', holder: bulu });
        expect(floorEntryTerrain([bulu, lele])?.terrain).toBe('grassyTerrain');
    });

    it('a fainted holder, or none, lays nothing', () => {
        const koko = body('enemy-0', 'Tapu Koko', 2, 'foe', ['Electric Surge']);
        expect(floorEntryTerrain([body('player', 'Mew', 1, 'player', ['Synchronize'])])).toBeUndefined();
        koko.stats.hp = 0;
        expect(floorEntryTerrain([koko])).toBeUndefined();
    });
});

/** A bare engine on one floor, over a store that keeps the sky and the conditions. */
function makeEngine(leaderAbilities: string[], foeAbilities: string[] = ['Synchronize']) {
    const keys: string[] = [];
    const logKey = pushLogKeys(keys);
    let weather: { type: string; remainingTurns: number } | null = null;
    let conditions: { type: FloorConditionType; remainingTurns: number | null }[] = [];
    const store = {
        inventory: () => [],
        addMessage: (key: string, params?: Record<string, unknown>) => logKey(key, params as never),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: () => undefined,
        allyTacticFor: () => 'normal' as const,
        currentWeather: () => weather?.type ?? null,
        weather: () => weather,
        setWeather: (type: string, turns: number) => {
            weather = { type, remainingTurns: turns };
        },
        floorConditions: () => conditions,
        setFloorCondition: (type: FloorConditionType, turns: number | null, replaces: readonly FloorConditionType[] = []) => {
            conditions = [...conditions.filter(c => c.type !== type && !replaces.includes(c.type)), { type, remainingTurns: turns }];
        },
    };
    const grid = new EntityGrid();
    const leader = body('player', 'Arboliva', 1, 'player', leaderAbilities);
    const foe = body('enemy-0', 'Tapu Koko', 2, 'foe', foeAbilities);
    const engine = new TurnEngine(store as never, grid, {} as never, leader as never, {} as never);
    grid.add(leader);
    engine.setEnemies([foe]);
    const enterFloor = () => (engine as unknown as { applyFloorEntryTerrain(): void }).applyFloorEntryTerrain();
    return { engine, leader, foe, keys, enterFloor, weather: () => weather, conditions: () => conditions };
}

describe('on floor entry (TurnEngine.applyFloorEntryTerrain)', () => {
    it('a wild Surge lays its terrain for the rest of a solo floor, and says so', () => {
        const { keys, enterFloor, conditions } = makeEngine(['Synchronize'], ['Electric Surge']);
        enterFloor();
        expect(conditions()).toEqual([{ type: 'electricTerrain', remainingTurns: null }]);
        expect(keys).toEqual(['dungeon.log.ability.entry-stats', 'dungeon.log.weather.condition.began']);
    });

    it('lays none on a party floor, where a terrain has no wire field', () => {
        const { engine, keys, enterFloor, conditions } = makeEngine(['Grassy Surge'], ['Electric Surge']);
        engine.puppetEnemyPhase = () => false;
        enterFloor();
        expect(conditions()).toEqual([]);
        expect(keys).toEqual([]);
    });
});

describe('on a hit (TurnEngine.setFieldByAbility)', () => {
    const sand: AbilityField = { weather: 'sandstorm' };
    const grass: AbilityField = { terrain: 'grassyTerrain' };

    it('Sand Spit starts a sandstorm for the damaging weather’s turns, unless one is already blowing', () => {
        const { engine, leader, keys, weather } = makeEngine(['Sand Spit']);
        expect(engine.setFieldByAbility(leader, sand, 'Sand Spit')).toBe(true);
        expect(weather()).toEqual({ type: 'sandstorm', remainingTurns: BALANCE.damagingWeatherTurns });
        expect(keys).toEqual(['dungeon.log.ability.hit-stats', 'dungeon.log.weather.flavor.sandstorm']);
        expect(engine.setFieldByAbility(leader, sand, 'Sand Spit')).toBe(false);
        expect(keys).toHaveLength(2);
    });

    it('a party guest’s game leaves the sky to the floor host', () => {
        const { engine, leader, weather } = makeEngine(['Sand Spit']);
        engine.weatherFromHost = () => true;
        expect(engine.setFieldByAbility(leader, sand, 'Sand Spit')).toBe(false);
        expect(weather()).toBeNull();
        // The floor host owns the sky: it starts it, and its FloorWeather sends it.
        engine.weatherFromHost = () => false;
        engine.puppetEnemyPhase = () => false;
        expect(engine.setFieldByAbility(leader, sand, 'Sand Spit')).toBe(true);
    });

    it('Seed Sower lays Grassy Terrain for the move’s turns over another terrain, on a solo floor only', () => {
        const { engine, leader, keys, conditions, enterFloor } = makeEngine(['Seed Sower'], ['Electric Surge']);
        enterFloor();
        keys.length = 0;
        expect(engine.setFieldByAbility(leader, grass, 'Seed Sower')).toBe(true);
        expect(conditions()).toEqual([{ type: 'grassyTerrain', remainingTurns: BALANCE.floorConditionTurns.grassyTerrain }]);
        expect(keys).toEqual(['dungeon.log.ability.hit-stats', 'dungeon.log.weather.condition.began']);
        expect(engine.setFieldByAbility(leader, grass, 'Seed Sower')).toBe(false);

        const party = makeEngine(['Seed Sower']);
        party.engine.puppetEnemyPhase = () => false;
        expect(party.engine.setFieldByAbility(party.leader, grass, 'Seed Sower')).toBe(false);
        expect(party.conditions()).toEqual([]);
    });
});

describe('the reaction (resolveDefenderOnHit)', () => {
    function hooks(set: AbilityField[]): AbilityHitHooks {
        return {
            rng: () => {
                throw new Error('no draw');
            },
            applyStatus: () => false,
            dealRecoil: () => undefined,
            addMessage: () => undefined,
            setField: (_holder, field) => {
                set.push(field);
                return true;
            },
        };
    }

    it('a hit the holder survives changes the floor, whoever struck and however they left, with no draw', () => {
        const attacker = body('player', 'Mew', 1, 'player', ['Synchronize']);
        const silicobra = body('enemy-0', 'Silicobra', 2, 'foe', ['Sand Spit']);
        const arboliva = body('enemy-1', 'Arboliva', 3, 'foe', ['Seed Sower']);
        const set: AbilityField[] = [];
        resolveDefenderOnHit(attacker, silicobra, null, 10, hooks(set), { counters: false, regular: true });
        attacker.stats.hp = 0;
        resolveDefenderOnHit(attacker, arboliva, null, 10, hooks(set), { regular: true });
        expect(set).toEqual([{ weather: 'sandstorm' }, { terrain: 'grassyTerrain' }]);
    });

    it('no damage, or its own hit, changes nothing', () => {
        const silicobra = body('enemy-0', 'Silicobra', 2, 'foe', ['Sand Spit']);
        const set: AbilityField[] = [];
        resolveDefenderOnHit(body('player', 'Mew', 1, 'player', ['Synchronize']), silicobra, null, 0, hooks(set));
        resolveDefenderOnHit(silicobra, silicobra, null, 10, hooks(set));
        expect(set).toEqual([]);
    });
});

/** Total damage over the 16 rolls, Mew into `defender` at level 50. */
function rolls(attacker: string, defender: string, move: string, abilities: string[], extra: Partial<PMDDamageContext> = {}): number {
    const result = calculatePMDDamage(attacker, defender, move, {
        attackerLevel: 50,
        defenderLevel: 50,
        attackerAbilities: abilities,
        defenderAbilities: [],
        ...extra,
    });
    return result.damageRolls.reduce((sum, roll) => sum + roll, 0);
}

describe('Orichalcum Pulse and Hadron Engine (fieldStatBoost)', () => {
    it('is on only under its own sky or terrain', () => {
        expect(fieldStatBoost(['Orichalcum Pulse'], 'sunny', null)).toEqual({
            ability: 'Orichalcum Pulse', stat: 'atk', scalar: SCALAR, when: 'sunny',
        });
        expect(fieldStatBoost(['Orichalcum Pulse'], 'rain', 'electricTerrain')).toBeUndefined();
        expect(fieldStatBoost(['Hadron Engine'], null, 'electricTerrain')?.stat).toBe('spa');
        expect(fieldStatBoost(['Hadron Engine'], 'sunny', 'grassyTerrain')).toBeUndefined();
    });

    it('Orichalcum Pulse: a physical hit in sun is a third stronger, a special one, Body Press and Foul Play are not', () => {
        const ratio = (move: string) =>
            rolls('Mew', 'Mew', move, ['Orichalcum Pulse'], { weather: 'sunny' }) / rolls('Mew', 'Mew', move, [], { weather: 'sunny' });
        expect(ratio('Tackle')).toBeCloseTo(SCALAR, 1);
        expect(ratio('Psychic')).toBe(1);
        expect(ratio('Body Press')).toBe(1);
        expect(ratio('Foul Play')).toBe(1);
        expect(rolls('Mew', 'Mew', 'Tackle', ['Orichalcum Pulse'])).toBe(rolls('Mew', 'Mew', 'Tackle', []));
    });

    it('Hadron Engine: a special hit on Electric Terrain is a third stronger, and the trace names it', () => {
        const on = { terrain: 'electricTerrain' } as const;
        expect(rolls('Mew', 'Mew', 'Psychic', ['Hadron Engine'], on) / rolls('Mew', 'Mew', 'Psychic', [], on)).toBeCloseTo(SCALAR, 1);
        expect(rolls('Mew', 'Mew', 'Tackle', ['Hadron Engine'], on)).toBe(rolls('Mew', 'Mew', 'Tackle', [], on));
        const { trace } = explainPMDDamage('Mew', 'Mew', 'Psychic', {
            attackerLevel: 50, defenderLevel: 50, attackerAbilities: ['Hadron Engine'], ...on,
        });
        expect(trace.modifiers.find(step => step.id === 'field-stat')).toMatchObject({
            factor: SCALAR, about: { side: 'attacker', ability: 'Hadron Engine', stat: 'spa', when: 'electricTerrain' },
        });
    });
});

describe('Delta Stream (strongWinds)', () => {
    it('an Electric move into a Normal/Flying type is a neutral hit in the winds', () => {
        const calm = calculatePMDDamage('Mew', 'Pidgeot', 'Thunderbolt', { attackerLevel: 50, defenderLevel: 50 });
        const windy = calculatePMDDamage('Mew', 'Pidgeot', 'Thunderbolt', { attackerLevel: 50, defenderLevel: 50, strongWinds: true });
        expect(calm.typeEffectiveness).toBeGreaterThan(PMD_NEUTRAL);
        expect(windy.typeEffectiveness).toBe(PMD_NEUTRAL);
        expect(windy.damage[1]).toBeLessThan(calm.damage[1]);
        // The same hit as into a body the move hits neutral (Mew).
        const neutral = calculatePMDDamage('Mew', 'Mew', 'Thunderbolt', { attackerLevel: 50, defenderLevel: 50 });
        expect(neutral.typeEffectiveness).toBe(PMD_NEUTRAL);
    });

    it('a second type still counts, and a move the Flying type resists is left alone', () => {
        // Rock into Charizard: Fire still takes it super effectively.
        const rock = calculatePMDDamage('Mew', 'Charizard', 'Rock Slide', { attackerLevel: 50, defenderLevel: 50, strongWinds: true });
        expect(rock.typeEffectiveness).toBeGreaterThan(PMD_NEUTRAL);
        const grass = (strongWinds: boolean) =>
            calculatePMDDamage('Mew', 'Pidgeot', 'Energy Ball', { attackerLevel: 50, defenderLevel: 50, strongWinds }).damage;
        expect(grass(true)).toEqual(grass(false));
    });

    it('holds while a living holder is on the floor, and the strike context says so', () => {
        const rayquaza = body('player', 'Rayquaza-Mega', 1, 'player', ['Delta Stream']);
        const pidgeot = body('enemy-0', 'Pidgeot', 2, 'foe', ['Keen Eye']);
        const foe = body('enemy-1', 'Pikachu', 3, 'foe', ['Static']);
        expect(holdsStrongWinds(['Delta Stream'])).toBe(true);
        expect(abilityStrongWindsOnFloor([rayquaza, pidgeot])).toBe(true);
        const bodies = [rayquaza, pidgeot, foe];
        const context = {
            getEntityAt: (pos: { x: number; y: number }) => bodies.find(b => b.position.x === pos.x && b.position.y === pos.y),
            getFloorBodies: () => bodies,
            getFloorConditions: () => [],
        } as unknown as TurnEngineContext;
        expect(strikeDamageContext(foe, pidgeot, 'Thunderbolt', {}, context, false).strongWinds).toBe(true);
        rayquaza.stats.hp = 0;
        expect(abilityStrongWindsOnFloor([rayquaza, pidgeot])).toBe(false);
        expect('strongWinds' in strikeDamageContext(foe, pidgeot, 'Thunderbolt', {}, context, false)).toBe(false);
    });
});
