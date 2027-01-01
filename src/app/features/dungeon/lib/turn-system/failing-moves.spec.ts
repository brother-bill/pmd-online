import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toLogLine } from '../../../../shared/lib/log-line/log-line';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { StatusType } from '../../../../shared/types/status';
import { allyDamageOptions } from './ally-move-scoring';
import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { moveUseFailed } from './move-outcome';

/**
 * The main-series moves that fail where their condition is not met (doc 83
 * §3.18): Steel Roller, Poltergeist, Synchronoise and Sky Drop. Each hit for
 * 1 until 2027-01-01, because the damage calculator answered 0 and the roll's
 * floor made a hit of it.
 */

const FAILED = 'dungeon.log.combat.failed';

function body(species: string, over: Partial<DungeonEntity> = {}, ability?: string): DungeonEntity {
    const stats = createEntityStats(species, 50);
    delete stats.secondAbility;
    stats.ability = ability ?? 'Run Away';
    stats.maxHp = stats.hp = 900;
    return {
        id: 'hero', speciesName: species, pokemonId: '0000', position: { x: 1, y: 1 }, direction: 'right', stats,
        moves: ['Tackle'], statuses: [], isPlayer: true, isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(), destroy: () => undefined,
        ...over,
    };
}

const foe = (species: string, over: Partial<DungeonEntity> = {}, ability?: string) =>
    body(species, { id: 'foe', isPlayer: false, position: { x: 2, y: 1 }, direction: 'left', ...over }, ability);
const under = (...types: StatusType[]) => ({ statuses: types.map(type => ({ type, turnsLeft: 5, data: {} })) });
const HOLDING = { heldItem: 'oran_berry' };

function world(bodies: DungeonEntity[], conditions: FloorConditionType[] = [], log: string[] = []): TurnEngineContext {
    const living = () => bodies.filter(b => b.stats.hp > 0);
    return {
        getEntityAt: pos => living().find(b => b.position.x === pos.x && b.position.y === pos.y),
        canMoveTo: () => true, isWalkable: pos => pos.x >= 0 && pos.y >= 0 && pos.x < 12 && pos.y < 12,
        getTurnNumber: () => 1, getPhase: () => 'player', removeEntity: () => undefined, getRoomIndex: () => 0,
        addMessage: (message, params) => void log.push(toLogLine(message, params).key),
        getEntitiesById: id => bodies.find(b => b.id === id),
        getAllEnemies: () => living().filter(b => !b.isPlayer && !b.isAlly),
        getAllAllies: () => living().filter(b => b.isAlly),
        getTeamLeader: () => bodies.find(b => b.isPlayer),
        getAllCombatants: living, getFloorBodies: () => bodies,
        getFloorConditions: () => conditions, getDungeonLevel: () => 99,
    };
}

/** One use of `move` by `user` (a two-turn move's release) on `target`. */
function use(move: string, user: DungeonEntity, target: DungeonEntity, conditions: FloorConditionType[] = []) {
    const log: string[] = [];
    let draws = 0;
    setGameplayRng(() => (draws++, 0.5));
    const action = { type: 'attack' as const, moveName: move, direction: user.direction, chargedRelease: true };
    const results = CombatResolver.resolve(user, action, world([user, target], conditions, log));
    return { results, log, draws, dealt: 900 - target.stats.hp };
}

type Case = [move: string, where: string, user: () => DungeonEntity, target: () => DungeonEntity, floor?: FloorConditionType[]];

const FAILS: Case[] = [
    ['Steel Roller', 'no terrain', () => body('Mew'), () => foe('Golduck')],
    ['Steel Roller', 'a floor condition that is no terrain', () => body('Mew'), () => foe('Golduck'), ['gravity', 'mudSport']],
    ['Poltergeist', 'empty hands', () => body('Mew'), () => foe('Golduck')],
    ['Poltergeist', 'an item only the user holds', () => body('Mew', HOLDING), () => foe('Golduck')],
    ['Synchronoise', 'no shared type', () => body('Mew'), () => foe('Snorlax')],
    ['Synchronoise', 'a shared type Soak took', () => body('Mew'), () => foe('Slowbro', under('soaked'))],
    ['Sky Drop', 'a Flying type', () => body('Mew'), () => foe('Pidgeot')],
    ['Sky Drop', 'a body of 460 kg', () => body('Mew'), () => foe('Snorlax')],
    ['Sky Drop', 'a body Heavy Metal takes past 200 kg', () => body('Mew'), () => foe('Dusknoir', {}, 'Heavy Metal')],
    ['Sky Drop', 'Gravity', () => body('Mew'), () => foe('Golduck'), ['gravity']],
];

const WORKS: Case[] = [
    ['Steel Roller', 'a terrain', () => body('Mew'), () => foe('Golduck'), ['mistyTerrain']],
    ['Poltergeist', 'a target that holds an item', () => body('Mew'), () => foe('Golduck', HOLDING)],
    ['Synchronoise', 'a shared type', () => body('Mew'), () => foe('Slowbro')],
    ['Synchronoise', 'a type both were given', () => body('Mew', under('soaked')), () => foe('Snorlax', under('soaked'))],
    ['Sky Drop', 'a body it can lift', () => body('Mew'), () => foe('Golduck')],
    ['Sky Drop', 'a Flying type that has landed', () => body('Mew'), () => foe('Pidgeot', under('roosting'))],
    ['Sky Drop', 'a body Light Metal makes light', () => body('Mew'), () => foe('Tyranitar', {}, 'Light Metal')],
];

const old = (fighter: DungeonEntity) => Object.assign(fighter, { oldMoveTypes: true as const });

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('a move whose condition is not met', () => {
    it.each(FAILS)('%s fails on %s: the line says so, nothing is dealt and nothing drawn', (move, _, user, target, floor) => {
        const { results, log, draws, dealt } = use(move, user(), target(), floor);
        expect(dealt).toBe(0);
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({ hit: false, damage: 0 });
        expect(log.filter(key => key === FAILED)).toHaveLength(1);
        expect(log).not.toContain('dungeon.log.combat.took-damage');
        expect(draws).toBe(0);
        // What Stomping Tantrum reads.
        expect(moveUseFailed(results)).toBe(true);
    });

    it.each(WORKS)('%s lands its power on %s', (move, _, user, target, floor) => {
        const { log, dealt } = use(move, user(), target(), floor);
        expect(dealt).toBeGreaterThan(15);
        expect(log).not.toContain(FAILED);
    });

    it('Synchronoise hits the one beside it that shares a type, and fails on the other', () => {
        const user = body('Mew');
        const [shares, other] = [foe('Slowbro'), foe('Snorlax', { id: 'foe-2', position: { x: 1, y: 2 } })];
        const log: string[] = [];
        CombatResolver.resolve(user, { type: 'attack', moveName: 'Synchronoise', direction: 'right' }, world([user, shares, other], [], log));
        expect(shares.stats.hp).toBeLessThan(900);
        expect(other.stats.hp).toBe(900);
        expect(log.filter(key => key === FAILED)).toHaveLength(1);
    });

    it.each(FAILS)('%s on %s still hits in a Colosseum bout of rules 1 and 2', (move, where, user, target, floor) => {
        const { log, dealt } = use(move, old(user()), target(), floor);
        // The calculator never weighed a body by its Heavy Metal, so there the hit was whole.
        if (where.includes('Heavy Metal')) expect(dealt).toBeGreaterThan(15);
        else expect(dealt).toBe(1);
        expect(log).not.toContain(FAILED);
    });
});

describe('a guest’s screen, which hears only that the hit did nothing', () => {
    const replay = (move: string, target: DungeonEntity) => {
        const log: string[] = [];
        const wild = foe('Mew');
        CombatResolver.applyReplicatedHit(wild, target, move, { miss: true, damage: 0, eff: 0 }, true, world([wild, target], [], log));
        expect(target.stats.hp).toBe(900);
        return log;
    };

    it('says a Synchronoise that shares no type failed, and a real miss missed', () => {
        expect(replay('Synchronoise', body('Snorlax'))).toContain(FAILED);
        expect(replay('Synchronoise', body('Slowbro'))).toEqual(['dungeon.log.combat.missed']);
        expect(replay('Tackle', body('Snorlax'))).toEqual(['dungeon.log.combat.missed']);
    });
});

describe('no AI chooses one that would fail', () => {
    const chosen = (chooser: DungeonEntity, others: DungeonEntity[], floor?: FloorConditionType[]) => {
        const picks = new Set<string | undefined>();
        for (let i = 0; i < 40; i++) {
            setGameplayRng(() => (i + 0.5) / 40);
            picks.add(EnemyAI.decide(chooser, world([...others, chooser], floor)).moveName);
        }
        return picks;
    };
    /** The user of a case as a wild Pokémon, and its target as the leader it faces. */
    const wild = (made: DungeonEntity, move: string) => Object.assign(made, { ...SIDES.wild, moves: [move, 'Growl'] });
    /** The moves a partner has to choose from beside its target. */
    const offered = (made: DungeonEntity, move: string, target: DungeonEntity, floor?: FloorConditionType[]) => {
        const ally = Object.assign(made, { ...SIDES.partner, moves: [move] });
        return allyDamageOptions(ally, world([body('Eevee', { position: { x: 1, y: 2 } }), ally, target], floor), () => false).map(o => o.moveName);
    };
    const leader = (made: DungeonEntity) => Object.assign(made, SIDES.leader);
    const SIDES = {
        wild: { id: 'wild', isPlayer: false, position: { x: 2, y: 1 }, direction: 'left' as const },
        leader: { id: 'hero', isPlayer: true, position: { x: 1, y: 1 }, direction: 'right' as const },
        partner: { id: 'ally-1', isPlayer: false, isAlly: true, position: { x: 1, y: 1 } },
    };

    it.each(FAILS)('a wild Pokémon leaves %s alone on %s', (move, _, user, target, floor) => {
        expect(chosen(wild(user(), move), [leader(target())], floor)).not.toContain(move);
    });

    it.each(WORKS)('a wild Pokémon uses %s on %s', (move, _, user, target, floor) => {
        expect(chosen(wild(user(), move), [leader(target())], floor)).toContain(move);
    });

    it.each(FAILS)('a partner is not offered %s on %s', (move, _, user, target, floor) => {
        expect(offered(user(), move, target(), floor)).not.toContain(move);
    });

    it.each(WORKS)('a partner is offered %s on %s', (move, _, user, target, floor) => {
        expect(offered(user(), move, target(), floor)).toContain(move);
    });

    it.each(FAILS)('a fighter of an old Colosseum bout still uses %s on %s', (move, _, user, target, floor) => {
        expect(chosen(wild(old(user()), move), [leader(target())], floor)).toContain(move);
    });
});
