import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    highestStatBoost,
    highestStatOf,
    PMD_ABILITY_EFFECTS,
} from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { calculatePMDDamage, explainPMDDamage, isCalcAbility } from '../../../../shared/lib/pokemon-data/pmd-damage';
import type { PMDDamageContext } from '../../../../shared/lib/pokemon-data/pmd-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import { abilityHighestStatSpeed, abilityKnockoutStages } from './ability-engine';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { StatusEngine } from './status-engine';
import { battleStatsOf, strikeDamageContext } from './strike-inputs';

/**
 * The highest stat, in sun or on Electric Terrain (#6486, part 15).
 * Protosynthesis and Quark Drive raise their holder's highest stat by
 * `BALANCE.abilities.highestStatScalar` while the floor's sky, or its
 * terrain, is theirs: a pmd-damage step for the four battle stats, a held
 * movement-speed level for Speed.
 */

const LEVEL = 30;
const SCALAR = BALANCE.abilities.highestStatScalar;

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

/** Lay out a body's five stats, Attack to Speed, so its highest is known. */
function withStats(entity: DungeonEntity, atk: number, def: number, spAtk: number, spDef: number, speed: number): DungeonEntity {
    Object.assign(entity.stats, { atk, def, spAtk, spDef, speed });
    return entity;
}

function world(
    entities: DungeonEntity[],
    weather: string | null,
    conditions: readonly FloorConditionType[] = [],
): TurnEngineContext {
    const messages: string[] = [];
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => weather,
        getFloorConditions: () => conditions,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
    };
}

/** The `highest-stat` steps of one hit, in the order the trace took them. */
function highestStatSteps(attacker: DungeonEntity, target: DungeonEntity, moveName: string, context: TurnEngineContext) {
    const damage = strikeDamageContext(attacker, target, moveName, {}, context, false);
    const { trace } = explainPMDDamage(attacker.speciesName, target.speciesName, moveName, damage);
    return trace.modifiers.filter(modifier => modifier.id === 'highest-stat');
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the rows', () => {
    it.each([
        ['Protosynthesis', { weather: 'sunny' }],
        ['Quark Drive', { terrain: 'electricTerrain' }],
    ] as const)('%s raises the highest stat by the tuned factor, one speed level for Speed', (name, when) => {
        expect(PMD_ABILITY_EFFECTS[name]?.mechanic).toEqual({
            kind: 'highestStatBoost',
            ...when,
            scalar: SCALAR,
            speedLevels: BALANCE.abilities.speedLevelsPerBoost,
        });
        // pmd-damage applies them off the floor; the calc never holds either.
        expect(isCalcAbility(name)).toBe(false);
    });
});

describe('the rules', () => {
    it('the highest stat is read as the stats are, the first of Attack to Speed on a tie', () => {
        expect(highestStatOf({ atk: 50, def: 60, spa: 70, spd: 80, spe: 90 })).toBe('spe');
        expect(highestStatOf({ atk: 90, def: 60, spa: 70, spd: 80, spe: 90 })).toBe('atk');
        expect(highestStatOf({ atk: 50, def: 80, spa: 70, spd: 80, spe: 80 })).toBe('def');
        expect(highestStatOf({ atk: 50, def: 60, spa: 80, spd: 80, spe: 70 })).toBe('spa');
    });

    it('Beast Boost reads the same rule', () => {
        const holder = withStats(body('player', 'Nihilego', 1, ['Beast Boost']), 50, 60, 70, 80, 90);
        const fallen = body('enemy-1', 'Rattata', 2, ['Run Away']);
        fallen.stats.hp = 0;
        expect(abilityKnockoutStages(holder, fallen)).toEqual([{ ability: 'Beast Boost', stages: { spe: 1 } }]);
    });

    it('is on only under its own sky or terrain', () => {
        const stats = { atk: 90, def: 60, spa: 70, spd: 80, spe: 50 };
        expect(highestStatBoost(['Protosynthesis'], 'sunny', null, stats)).toEqual({
            ability: 'Protosynthesis', stat: 'atk', scalar: SCALAR, speedLevels: 1, when: 'sunny',
        });
        expect(highestStatBoost(['Protosynthesis'], 'rain', 'electricTerrain', stats)).toBeUndefined();
        expect(highestStatBoost(['Quark Drive'], 'sunny', null, stats)).toBeUndefined();
        expect(highestStatBoost(['Quark Drive'], null, 'electricTerrain', stats)?.when).toBe('electricTerrain');
        expect(highestStatBoost(['Quark Drive'], null, 'grassyTerrain', stats)).toBeUndefined();
        expect(highestStatBoost(['Blaze'], 'sunny', 'electricTerrain', stats)).toBeUndefined();
    });

    it('a Speed that is highest is a speed level, and only while the floor is right', () => {
        const fast = withStats(body('player', 'Iron Bundle', 1, ['Quark Drive']), 50, 60, 70, 80, 90);
        expect(abilityHighestStatSpeed(fast, null, 'electricTerrain')).toEqual({ ability: 'Quark Drive', levels: 1 });
        expect(abilityHighestStatSpeed(fast, 'sunny', null)).toEqual({ ability: 'Quark Drive', levels: 0 });
        const strong = withStats(body('player', 'Iron Hands', 1, ['Quark Drive']), 90, 60, 70, 80, 50);
        expect(abilityHighestStatSpeed(strong, null, 'electricTerrain')).toEqual({ ability: 'Quark Drive', levels: 0 });
        expect(abilityHighestStatSpeed(body('player', 'Mew', 1, ['Synchronize']), 'sunny', 'electricTerrain')).toBeUndefined();
    });
});

describe('the damage step (pmd-damage)', () => {
    const tusk = () => withStats(body('player', 'Great Tusk', 1, ['Protosynthesis'], { isPlayer: true }), 90, 60, 70, 80, 50);
    const target = () => body('enemy-1', 'Rattata', 2, ['Run Away']);

    it('an Attack that is highest makes a physical hit stronger in sun, and nothing outside it', () => {
        const attacker = tusk();
        const foe = target();
        const [step] = highestStatSteps(attacker, foe, 'Tackle', world([attacker, foe], 'sunny'));
        expect(step).toMatchObject({ factor: SCALAR, about: { side: 'attacker', ability: 'Protosynthesis', stat: 'atk', when: 'sunny' } });
        expect(highestStatSteps(attacker, foe, 'Tackle', world([attacker, foe], null))).toEqual([]);
        expect(highestStatSteps(attacker, foe, 'Tackle', world([attacker, foe], 'rain'))).toEqual([]);

        const sunny = strikeDamageContext(attacker, foe, 'Tackle', {}, world([attacker, foe], 'sunny'), false);
        const clear = strikeDamageContext(attacker, foe, 'Tackle', {}, world([attacker, foe], null), false);
        const [sunnyMid, clearMid] = [sunny, clear].map(context => {
            const { trace } = explainPMDDamage('Great Tusk', 'Rattata', 'Tackle', context);
            return trace.beforeSpread ?? 0;
        });
        expect(sunnyMid / clearMid).toBeCloseTo(SCALAR, 9);
    });

    it('raises only the stat the hit uses: a special move from an Attack holder is not', () => {
        const attacker = tusk();
        const foe = target();
        expect(highestStatSteps(attacker, foe, 'Ember', world([attacker, foe], 'sunny'))).toEqual([]);
        // Nor Foul Play, which strikes with the target's Attack.
        expect(highestStatSteps(attacker, foe, 'Foul Play', world([attacker, foe], 'sunny'))).toEqual([]);
    });

    it('a Defense or Special Defense that is highest takes the matching hits more lightly', () => {
        const wall = withStats(body('enemy-1', 'Iron Treads', 2, ['Quark Drive']), 50, 60, 70, 90, 50);
        const attacker = body('player', 'Pikachu', 1, ['Static'], { isPlayer: true });
        const electric = world([attacker, wall], null, ['electricTerrain']);
        const [step] = highestStatSteps(attacker, wall, 'Thunder Shock', electric);
        expect(step).toMatchObject({ about: { side: 'defender', ability: 'Quark Drive', stat: 'spd', when: 'electricTerrain' } });
        expect(step?.factor).toBeCloseTo(1 / SCALAR, 12);
        // A physical hit lands on its Defense, which is not its highest.
        expect(highestStatSteps(attacker, wall, 'Tackle', electric)).toEqual([]);
    });

    it('Quark Drive needs no footing: a floating holder has it on Electric Terrain', () => {
        const moth = withStats(body('player', 'Iron Moth', 1, ['Quark Drive'], { isPlayer: true }), 50, 60, 90, 80, 70);
        expect(moth.stats.types).toContain('Fire');
        const foe = target();
        const [step] = highestStatSteps(moth, foe, 'Ember', world([moth, foe], null, ['electricTerrain']));
        expect(step).toMatchObject({ factor: SCALAR, about: { stat: 'spa' } });
    });

    it('a Speed that is highest changes no hit', () => {
        const bundle = withStats(body('player', 'Iron Bundle', 1, ['Quark Drive'], { isPlayer: true }), 50, 60, 70, 80, 90);
        const foe = target();
        expect(highestStatSteps(bundle, foe, 'Tackle', world([bundle, foe], null, ['electricTerrain']))).toEqual([]);
    });

    it('with no live Speed it reads the species build, as the wiki calculator does', () => {
        const context: Partial<PMDDamageContext> = { attackerLevel: LEVEL, defenderLevel: LEVEL, weather: 'sunny', attackerAbilities: ['Protosynthesis'] };
        // Great Tusk's Attack is its highest base stat by a distance.
        const { trace } = explainPMDDamage('Great Tusk', 'Rattata', 'Tackle', context);
        expect(trace.modifiers.find(modifier => modifier.id === 'highest-stat')?.about?.stat).toBe('atk');
        expect(calculatePMDDamage('Great Tusk', 'Rattata', 'Tackle', context).damage[1])
            .toBeGreaterThan(calculatePMDDamage('Great Tusk', 'Rattata', 'Tackle', { ...context, weather: undefined }).damage[1]);
    });
});

describe('the strike context carries the sky and the terrain', () => {
    it('writes the floor’s terrain only when one is on it, and the body’s Speed with its stats', () => {
        const attacker = body('player', 'Iron Hands', 1, ['Quark Drive'], { isPlayer: true });
        const foe = body('enemy-1', 'Rattata', 2, ['Run Away']);
        const on = strikeDamageContext(attacker, foe, 'Tackle', {}, world([attacker, foe], 'sunny', ['electricTerrain', 'gravity']), false);
        expect(on).toMatchObject({ weather: 'sunny', terrain: 'electricTerrain' });
        const off = strikeDamageContext(attacker, foe, 'Tackle', {}, world([attacker, foe], null, ['gravity']), false);
        expect('terrain' in off).toBe(false);
        expect(battleStatsOf(attacker).speed).toBe(attacker.stats.speed);
    });
});

describe('the speed level: the status engine lays and lifts it', () => {
    function engine(weather: { now: string | null }, conditions: { now: FloorConditionType[] }) {
        const statuses = new StatusEngine(() => 0.5);
        statuses.getWeather = () => weather.now;
        statuses.getFloorConditions = () => conditions.now;
        const lines: string[] = [];
        return { statuses, lines, say: pushLog(lines) };
    }

    it('sun moves a Protosynthesis holder whose Speed is highest a level faster, and its end takes the level away', () => {
        const weather = { now: 'sunny' as string | null };
        const { statuses, lines, say } = engine(weather, { now: [] });
        const holder = withStats(body('player', 'Flutter Mane', 1, ['Protosynthesis'], { isPlayer: true }), 50, 60, 70, 80, 90);
        statuses.tickTravelSpeed(holder, say);
        expect(holder.stats.travelSpeed).toBe(2);
        expect(lines.some(line => /Protosynthesis raised its movement speed/.test(line))).toBe(true);
        // A held change: it does not wear off while the sun lasts.
        for (let turn = 0; turn < 30; turn++) statuses.tickTravelSpeed(holder, say);
        expect(holder.stats.travelSpeed).toBe(2);
        weather.now = null;
        statuses.tickTravelSpeed(holder, say);
        expect(holder.stats.travelSpeed).toBe(1);
        expect(holder.stats.travelSpeedChanges).toBeUndefined();
    });

    it('Electric Terrain does it for Quark Drive, and a holder whose Speed is not highest stays as it is', () => {
        const conditions = { now: ['electricTerrain'] as FloorConditionType[] };
        const { statuses, say } = engine({ now: null }, conditions);
        const fast = withStats(body('player', 'Iron Bundle', 1, ['Quark Drive'], { isPlayer: true }), 50, 60, 70, 80, 90);
        const strong = withStats(body('enemy-1', 'Iron Hands', 2, ['Quark Drive']), 90, 60, 70, 80, 50);
        statuses.tickTravelSpeed(fast, say);
        statuses.tickTravelSpeed(strong, say);
        expect(fast.stats.travelSpeed).toBe(2);
        expect(strong.stats.travelSpeed).toBe(1);
        conditions.now = ['grassyTerrain'];
        statuses.tickTravelSpeed(fast, say);
        expect(fast.stats.travelSpeed).toBe(1);
    });

    it('sits beside Quick Feet’s rise: each is laid and lifted on its own condition', () => {
        const weather = { now: 'sunny' as string | null };
        const { statuses, lines, say } = engine(weather, { now: [] });
        const holder = withStats(body('player', 'Flutter Mane', 1, ['Quick Feet', 'Protosynthesis'], { isPlayer: true }), 50, 60, 70, 80, 90);
        statuses.tickTravelSpeed(holder, say);
        expect(holder.stats.travelSpeed).toBe(2);
        lines.length = 0;
        expect(statuses.apply(holder, 'poison', say)).toBe(true);
        expect(holder.stats.travelSpeed).toBe(3);
        expect(lines.some(line => /Quick Feet raised its movement speed/.test(line))).toBe(true);
        weather.now = null;
        statuses.tickTravelSpeed(holder, say);
        expect(holder.stats.travelSpeed).toBe(2);
        statuses.cure(holder, 'poison', say);
        expect(holder.stats.travelSpeed).toBe(1);
    });

    it('a Wonder Tile’s wipe is undone on the next tick while the sun lasts', () => {
        const { statuses, say } = engine({ now: 'sunny' }, { now: [] });
        const holder = withStats(body('player', 'Flutter Mane', 1, ['Protosynthesis'], { isPlayer: true }), 50, 60, 70, 80, 90);
        statuses.tickTravelSpeed(holder, say);
        holder.stats.travelSpeed = 1;
        delete holder.stats.travelSpeedChanges;
        delete holder.stats.travelSpeedBase;
        statuses.tickTravelSpeed(holder, say);
        expect(holder.stats.travelSpeed).toBe(2);
    });

    it('a party member’s mirror is left to its own client', () => {
        const { statuses, say } = engine({ now: 'sunny' }, { now: [] });
        const mirror = withStats(body('peer-1', 'Flutter Mane', 1, ['Protosynthesis'], { isAlly: true, isRemotePeer: true }), 50, 60, 70, 80, 90);
        statuses.tickTravelSpeed(mirror, say);
        expect(mirror.stats.travelSpeed).toBe(1);
    });
});
