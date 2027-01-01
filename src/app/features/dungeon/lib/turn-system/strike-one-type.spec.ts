import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    calcPMDTypeEffectiveness, explainPMDDamage, getPMDMove, moveDamageRule, moveDetails, pmdGenerations, userMoveDetails,
} from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine } from '../../../../shared/lib/log-line/log-line';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { liveMoveUser, strikeDamageContext, strikeMoveType, strikeSpeciesOf } from './strike-inputs';

/**
 * A strike has one type (`strikeMoveType`): the damage calculator rolls it,
 * the type chart reads it, the log's line and the absorbing abilities read it,
 * and the move card shows it. Raging Bull used to roll as its Tauros breed's
 * type and be resisted as Normal.
 */

interface Floor { weather?: string; conditions?: FloorConditionType[] }

function body(species: string, ability?: string, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 50);
    if (ability) {
        stats.ability = ability;
        delete stats.secondAbility;
    }
    stats.maxHp = stats.hp = 900;
    return {
        id: 'hero', speciesName: species, pokemonId: '0000', position: { x: 1, y: 1 }, direction: 'right', stats,
        moves: ['Tackle'], statuses: [], isPlayer: true, isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(), destroy: () => undefined,
        ...over,
    };
}

const foe = (species: string, ability?: string) => body(species, ability, { id: 'foe', isPlayer: false, position: { x: 2, y: 1 } });

function world(entities: DungeonEntity[], { weather, conditions = [] }: Floor = {}, log: string[] = []): TurnEngineContext {
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true, isWalkable: () => true, getTurnNumber: () => 1, getPhase: () => 'player',
        addMessage: (message, params) => void log.push(toLogLine(message, params).key),
        removeEntity: () => undefined,
        getWeather: () => weather ?? null, getFloorConditions: () => conditions, getDungeonId: () => 'tiny-woods',
    };
}

const USE = { magnitudeLevel: 5, stockpileCount: 1, presentPower: 40, psywaveRatio: 200 };

/** What the calculator, the chart and the reactions each read for one strike, and the middle of its damage. */
function strike(attacker: DungeonEntity, target: DungeonEntity, move: string, floor?: Floor) {
    const context = world([attacker, target], floor);
    const { result, trace } = explainPMDDamage(
        strikeSpeciesOf(attacker), strikeSpeciesOf(target), move, strikeDamageContext(attacker, target, move, USE, context, false),
    );
    return {
        rolled: trace.moveType, path: trace.path, chart: result.typeEffectiveness, damage: result.damage,
        reads: strikeMoveType(attacker, getPMDMove(move), context).effectType,
    };
}

const chartOf = (type: string, species: string) =>
    calcPMDTypeEffectiveness(type as never, createEntityStats(species, 50).types as never, pmdGenerations.get(9));

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the strikes that had two types', () => {
    it.each<[string, string | undefined, string, string, Floor?]>([
        ['Tauros-Paldea-Combat', undefined, 'Raging Bull', 'Fighting'],
        ['Tauros-Paldea-Blaze', undefined, 'Raging Bull', 'Fire'],
        ['Tauros-Paldea-Aqua', undefined, 'Raging Bull', 'Water'],
        ['Tauros', undefined, 'Raging Bull', 'Normal'],
        ['Morpeko-Hangry', undefined, 'Aura Wheel', 'Dark'],
        ['Oricorio', undefined, 'Revelation Dance', 'Fire'],
        ['Oricorio-Sensu', undefined, 'Revelation Dance', 'Ghost'],
        ['Clawitzer', undefined, 'Terrain Pulse', 'Grass', { conditions: ['grassyTerrain'] }],
        ['Clawitzer', undefined, 'Terrain Pulse', 'Fairy', { conditions: ['mistyTerrain'] }],
        ['Castform', undefined, 'Weather Ball', 'Ice', { weather: 'snow' }],
        ['Castform', undefined, 'Weather Ball', 'Electric', { conditions: ['ionDeluge'] }],
        ['Rattata', 'Guts', 'Facade', 'Electric', { conditions: ['ionDeluge'] }],
        ['Delcatty', 'Normalize', 'Low Kick', 'Normal'],
        ['Delcatty', 'Normalize', 'Weather Ball', 'Normal', { weather: 'sunny' }],
        ['Primarina', 'Liquid Voice', 'Hyper Voice', 'Water'],
        ['Primarina', 'Liquid Voice', 'Disarming Voice', 'Water'],
        ['Golem-Alola', 'Galvanize', 'Body Slam', 'Electric'],
    ])('%s (%s) uses %s as %s, everywhere', (species, ability, move, type, floor) => {
        for (const target of ['Golem', 'Gyarados', 'Snorlax']) {
            const { rolled, chart, reads } = strike(body(species, ability), foe(target), move, floor);
            expect({ rolled, reads, chart }).toEqual({ rolled: type, reads: type, chart: chartOf(type, target) });
        }
        const user = liveMoveUser(body(species, ability), { weather: floor?.weather ?? null, conditions: floor?.conditions ?? [], dungeonId: 'tiny-woods' });
        expect(userMoveDetails(move, user)).toEqual({ ...moveDetails(move), type });
    });

    it('no other damaging move has two, on any of these floors', () => {
        // Flying Press hits with two types by its own rule.
        const leftOut = ['Flying Press', 'Struggle', 'Trump Card'];
        const moves = [...pmdGenerations.get(9).moves].map(move => move.name).filter(name => {
            const move = getPMDMove(name);
            return move.category !== 'Status' && moveDamageRule(move.id) !== 'resolver' && !leftOut.includes(name);
        });
        expect(moves.length).toBeGreaterThan(500);
        const split: string[] = [];
        for (const [species, ability] of [['Tauros-Paldea-Aqua'], ['Oricorio'], ['Delcatty', 'Normalize'], ['Primarina', 'Liquid Voice'], ['Sylveon', 'Pixilate']]) {
            const [attacker, target] = [body(species, ability), foe('Golem')];
            for (const floor of [{}, { weather: 'snow' }, { conditions: ['ionDeluge'] }, { conditions: ['grassyTerrain'] }] as Floor[]) {
                for (const move of moves) {
                    const { rolled, path, chart, reads } = strike(attacker, target, move, floor);
                    if (rolled !== reads || (path === 'formula' && chart !== chartOf(reads!, 'Golem'))) split.push(`${species} ${move} ${JSON.stringify(floor)}`);
                }
            }
        }
        expect(split).toEqual([]);
    }, 30_000);
});

describe('what the one type changes in a fight', () => {
    const raging = (attacker: DungeonEntity, target: DungeonEntity) => {
        const log: string[] = [];
        const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName: 'Raging Bull' }, world([attacker, target], {}, log));
        return { result, log };
    };

    it('a Water breed is super effective on a Golem, and the log says so', () => {
        expect(raging(body('Tauros-Paldea-Aqua'), foe('Golem')).log).toContain('dungeon.log.combat.super-effective');
        expect(raging(body('Tauros-Paldea-Aqua'), foe('Gyarados')).log).toContain('dungeon.log.combat.not-very-effective');
    });

    it('Water Absorb drinks a Water breed’s, and takes another breed’s', () => {
        expect(raging(body('Tauros-Paldea-Aqua'), foe('Vaporeon', 'Water Absorb')).result.damage).toBe(0);
        expect(raging(body('Tauros-Paldea-Blaze'), foe('Vaporeon', 'Water Absorb')).result.damage).toBeGreaterThan(0);
    });

    it('Refrigerate’s kind keep the fifth of power the conversion adds, Liquid Voice adds none', () => {
        const mid = (ability: string, move: string) => strike(body('Aurorus', ability), foe('Mew'), move).damage[1];
        expect(mid('Refrigerate', 'Body Slam') / strike(body('Aurorus', 'Snow Warning'), foe('Mew'), 'Ice Punch').damage[1]).toBeCloseTo((85 * 1.2) / 75, 1);
        expect(mid('Liquid Voice', 'Hyper Voice') / mid('Snow Warning', 'Hyper Voice')).toBeCloseTo(1, 1);
    });
});

describe('a strike the calculator was told too little about', () => {
    it('Cut lands its power, and a fighter of an old bout still deals its 1', () => {
        expect(strike(body('Mew'), foe('Snorlax'), 'Cut').damage[0]).toBeGreaterThan(10);
        expect(strike(body('Mew', undefined, { oldMoveTypes: true }), foe('Snorlax'), 'Cut').damage).toEqual([1, 1]);
    });

    it('Steel Roller lands its power on a terrain, and Poltergeist on a target with an item', () => {
        expect(strike(body('Mew'), foe('Snorlax'), 'Steel Roller', { conditions: ['grassyTerrain'] }).damage[0]).toBeGreaterThan(20);
        expect(strike(body('Mew'), foe('Snorlax'), 'Steel Roller').damage).toEqual([1, 1]);
        const holder = foe('Golem');
        holder.heldItem = 'oran_berry';
        expect(strike(body('Mew'), holder, 'Poltergeist').damage[0]).toBeGreaterThan(20);
        expect(strike(body('Mew'), foe('Golem'), 'Poltergeist').damage).toEqual([1, 1]);
    });
});

describe('a fighter of an old Colosseum bout (`oldMoveTypes`)', () => {
    it('keeps both types, so the bout replays to the blow', () => {
        const old = (species: string, move: string, ability?: string, floor?: Floor) =>
            strike(body(species, ability, { oldMoveTypes: true }), foe('Golem'), move, floor);
        expect(old('Tauros-Paldea-Aqua', 'Raging Bull')).toMatchObject({ rolled: 'Water', reads: 'Normal', chart: chartOf('Normal', 'Golem') });
        expect(old('Oricorio', 'Revelation Dance')).toMatchObject({ rolled: 'Fire', reads: 'Fire', chart: chartOf('Normal', 'Golem') });
        expect(old('Delcatty', 'Low Kick', 'Normalize')).toMatchObject({ rolled: 'Fighting', reads: 'Normal' });
        expect(old('Primarina', 'Hyper Voice', 'Liquid Voice')).toMatchObject({ rolled: 'Water', reads: 'Normal' });
    });
});

describe('the type a card shows on a floor (`liveMoveUser`)', () => {
    const shown = (attacker: DungeonEntity, move: string, weather: string | null = null, conditions: FloorConditionType[] = []) =>
        userMoveDetails(move, liveMoveUser(attacker, { weather, conditions })).type;

    it('follows the sky, the terrain and the body’s own state', () => {
        const castform = body('Castform');
        expect(['sunny', 'rain', 'sandstorm', 'hail', 'fog', null].map(sky => shown(castform, 'Weather Ball', sky)))
            .toEqual(['Fire', 'Water', 'Rock', 'Ice', 'Normal', 'Normal']);
        expect(shown(castform, 'Terrain Pulse', null, ['electricTerrain'])).toBe('Electric');
        // Off the ground the terrain gives it nothing, as in the strike.
        expect(shown(body('Pidgey'), 'Terrain Pulse', null, ['electricTerrain'])).toBe('Normal');
        const soaked = body('Oricorio', undefined, { statuses: [{ type: 'soaked', turnsLeft: 5 }] });
        expect(shown(soaked, 'Revelation Dance')).toBe('Water');
    });

    it('a status move keeps its own type, and nobody’s move is the dex’s', () => {
        expect(shown(body('Delcatty', 'Normalize'), 'Thunder Wave')).toBe('Electric');
        expect(userMoveDetails('Weather Ball', liveMoveUser(undefined, { weather: 'rain', conditions: [] })).type).toBe('Normal');
    });

    it('Neutralizing Gas on the floor takes the ability’s type off the card too', () => {
        const gas = body('Weezing-Galar', 'Neutralizing Gas', { id: 'gas' });
        const delcatty = body('Delcatty', 'Normalize', { neutralizingGas: { holders: [gas] } });
        expect(shown(delcatty, 'Ember')).toBe('Fire');
        expect(shown(body('Delcatty', 'Normalize'), 'Ember')).toBe('Normal');
    });
});
