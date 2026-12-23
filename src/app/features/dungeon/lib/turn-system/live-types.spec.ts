import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { TypeName } from '@pkmn/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data';
import type { PMDDamageContext } from '../../../../shared/lib/pokemon-data/pmd-types';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { StatusType } from '../../../../shared/types/status';
import { FLOOR_SEED, partyStrikeWorld, SHEET } from '../../../../../testing/party-strike.harness';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { CombatResolver } from './combat-resolver';
import { combatSheetOf } from './combat-sheet';
import { EnemyAI } from './enemy-ai';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { isAloft } from './floor-conditions';
import { lacksTypeCost, liveTypes, retypedContext, TYPE_STATES, typesUnder } from './live-types';
import { isMoveImplemented } from './move-support';
import { resolvePartyStrike } from './party-strike-resolver';
import { applyCombatSheet, applyPeerPresenceToMirror, RemotePeerEntity } from './remote-peer-entity';
import {
    curableByWonderTile,
    hasAfflictingStatus,
    hasStatus,
    isAffliction,
    STATUS_META,
    StatusEngine,
    statusRefused,
    statusTraversal,
} from './status-engine';
import { strikeDamageContext } from './strike-inputs';

/**
 * Live type changes (doc 98): six statuses, one function that reads them
 * (`liveTypes`), and every type rule asking it. No state writes to
 * `EntityStats.types`, so nothing has to be put back and no co-op field is
 * needed. With AI Brooch, which does write it: `exclusive-type-shift.spec.ts`.
 */

function body(id: string, species: string, x: number, team = false): DungeonEntity {
    const stats = createEntityStats(species, 30);
    stats.ability = undefined;
    delete stats.secondAbility;
    stats.maxHp = 300;
    stats.hp = 300;
    return {
        id,
        pokemonId: '0000',
        speciesName: species,
        position: { x, y: 5 },
        direction: team ? 'right' : 'left',
        stats,
        moves: ['Tackle'],
        statuses: [],
        heldItem: null,
        isPlayer: team,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

const withStates = (species: string, ...types: StatusType[]): DungeonEntity => {
    const entity = body('x', species, 1);
    entity.statuses = types.map(type => ({ type, turnsLeft: 5 }));
    return entity;
};

/** `user` casts `moveName` at the body in front of it, statuses landing on the real engine. */
function cast(user: DungeonEntity, target: DungeonEntity | null, moveName: string) {
    const entities = target ? [user, target] : [user];
    const engine = new StatusEngine(() => 0.5);
    const lines: LogLine[] = [];
    const reported: [string, string[]][] = [];
    const context = {
        getEntityAt: (pos: { x: number; y: number }) => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: (key: string | LogLine, params?: LogParams) => void lines.push(toLogLine(key, params)),
        removeEntity: () => undefined,
        getAllAllies: () => [],
        getAllEnemies: () => entities.filter(e => !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities,
        applyStatusToEntity: (to: DungeonEntity, status: StatusType, source?: DungeonEntity) =>
            engine.apply(to, status, (key, params) => void lines.push(toLogLine(key, params)), source),
        reportEnemyItemEffect: (id: string, statuses: string[]) => void reported.push([id, statuses]),
    } as unknown as TurnEngineContext;
    const results = CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
    return { results, keys: lines.map(line => line.key), reported, engine };
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('liveTypes', () => {
    it.each<[string, string, StatusType[], TypeName[]]>([
        ['no state', 'Pidgeot', [], ['Normal', 'Flying']],
        ['an unrelated state', 'Pidgeot', ['burn'], ['Normal', 'Flying']],
        ['Soak', 'Trevenant', ['soaked'], ['Water']],
        ['Magic Powder', 'Trevenant', ['magicPowdered'], ['Psychic']],
        ["Forest's Curse", 'Charizard', ['forestCursed'], ['Fire', 'Flying', 'Grass']],
        ['Trick-or-Treat', 'Snorlax', ['trickOrTreated'], ['Normal', 'Ghost']],
        ['an added type on a pure one', 'Pikachu', ['soaked', 'forestCursed'], ['Water', 'Grass']],
        ['Double Shock', 'Pawmot', ['discharged'], ['Fighting']],
        ['Double Shock on a pure Electric type', 'Pikachu', ['discharged'], []],
        ['Soak over a spent Electric', 'Pikachu', ['discharged', 'soaked'], ['Water']],
        ['Roost', 'Charizard', ['roosting'], ['Fire']],
        ['Roost on a pure Flying type', 'Tornadus', ['roosting'], ['Normal']],
        ['Roost on a haunted pure Flying type', 'Tornadus', ['trickOrTreated', 'roosting'], ['Ghost']],
    ])('%s', (_name, species, states, expected) => {
        const entity = withStates(species, ...states);
        const own = [...entity.stats.types];
        expect(liveTypes(entity)).toEqual(expected);
        expect(entity.stats.types).toEqual(own);
    });
});

describe('the damage calc', () => {
    const roll = (move: string, attacker: string, defender: string, context: Partial<PMDDamageContext> = {}) =>
        calculatePMDDamage(attacker, defender, move, { attackerLevel: 50, defenderLevel: 50, ...context });

    it('hits a body as what it is now, exactly as it hits one born that way', () => {
        const born = roll('Thunderbolt', 'Pikachu', 'Snorlax');
        const plain = roll('Thunderbolt', 'Pikachu', 'Snorlax', { defenderRetyped: ['Normal'] });
        expect(plain).toEqual(born);
        const soaked = roll('Thunderbolt', 'Pikachu', 'Snorlax', { defenderRetyped: ['Water'] });
        expect(soaked.typeEffectiveness).toBe(1.4);
        expect(soaked.damage[1]).toBeGreaterThan(born.damage[1]);
    });

    it('takes the same-type bonus away with the type', () => {
        const own = roll('Thunderbolt', 'Pikachu', 'Snorlax');
        const spent = roll('Thunderbolt', 'Pikachu', 'Snorlax', { attackerRetyped: [] });
        expect(own.isSTAB).toBe(true);
        expect(spent.isSTAB).toBe(false);
        expect(spent.damage[1] / own.damage[1]).toBeCloseTo(1 / 1.5, 1);
    });

    it('hits a typeless body for neutral damage with everything', () => {
        for (const move of ['Earthquake', 'Tackle', 'Shadow Ball', 'Close Combat']) {
            expect(roll(move, 'Machamp', 'Pikachu', { defenderRetyped: [] }).typeEffectiveness, move).toBe(1);
        }
    });

    it('counts a third type, which the calc itself never reads', () => {
        // Fire into Water/Ground is a resist; Grass on top makes it neutral
        // again, so the hit is worth more, by the third slot's own 1.4.
        const two = roll('Flamethrower', 'Charizard', 'Swampert');
        const three = roll('Flamethrower', 'Charizard', 'Swampert', { defenderRetyped: ['Water', 'Ground', 'Grass'] });
        expect(three.typeEffectiveness / two.typeEffectiveness).toBeCloseTo(1.4, 5);
        expect(three.damage[1] / two.damage[1]).toBeCloseTo(1.4, 1);
    });

    it('is handed live types only for a body a state changed', () => {
        const user = body('player', 'Pikachu', 1, true);
        const foe = body('enemy-0', 'Trevenant', 2);
        expect(retypedContext(user, foe)).toEqual({});
        foe.statuses = [{ type: 'soaked', turnsLeft: 5 }];
        const context = strikeDamageContext(user, foe, 'Thunderbolt', {}, { getEntityAt: () => undefined } as unknown as TurnEngineContext, false);
        expect(context.defenderRetyped).toEqual(['Water']);
        expect(context.defenderTypes).toEqual(['Water']);
        expect('attackerRetyped' in context).toBe(false);
    });
});

describe('the four laid on a target', () => {
    it.each<[string, StatusType, string, TypeName[]]>([
        ['Soak', 'soaked', 'Trevenant', ['Water']],
        ['Magic Powder', 'magicPowdered', 'Snorlax', ['Psychic']],
        ["Forest's Curse", 'forestCursed', 'Snorlax', ['Normal', 'Grass']],
        ['Trick-or-Treat', 'trickOrTreated', 'Snorlax', ['Normal', 'Ghost']],
    ])('%s is offered, and lays its state', (move, state, species, types) => {
        expect(isMoveImplemented(move)).toBe(true);
        const user = body('player', 'Psyduck', 1, true);
        const foe = body('enemy-0', species, 2);
        const { results, keys } = cast(user, foe, move);
        expect(results[0]?.statusApplied).toEqual([state]);
        expect(liveTypes(foe)).toEqual(types);
        expect(keys).toContain(`dungeon.log.status.${state}.applied`);
        const turns = foe.statuses?.[0]?.turnsLeft ?? 0;
        expect(turns).toBeGreaterThanOrEqual(BALANCE.typeChangeTurns.min);
        expect(turns).toBeLessThanOrEqual(BALANCE.typeChangeTurns.max);
        // A foe's doing: a harm like any other, and a Wonder Tile lifts it.
        expect(isAffliction(state)).toBe(true);
        expect(curableByWonderTile(state)).toBe(true);
    });

    it('fail where they would change nothing', () => {
        expect(statusRefused(body('a', 'Squirtle', 1), 'soaked')).toBe(true);
        expect(statusRefused(body('a', 'Swampert', 1), 'soaked')).toBe(false);
        expect(statusRefused(body('a', 'Abra', 1), 'magicPowdered')).toBe(true);
        expect(statusRefused(body('a', 'Bulbasaur', 1), 'forestCursed')).toBe(true);
        expect(statusRefused(body('a', 'Gastly', 1), 'trickOrTreated')).toBe(true);
    });

    it('leave alone a species whose type is its ability', () => {
        const arceus = body('a', 'Arceus', 1);
        arceus.stats.ability = 'Multitype';
        expect(statusRefused(arceus, 'soaked')).toBe(true);
        expect(statusRefused(arceus, 'magicPowdered')).toBe(true);
        expect(statusRefused(arceus, 'trickOrTreated')).toBe(false);
    });

    it('replace one another, and an added type sits on a pure one', () => {
        const engine = new StatusEngine(() => 0.5);
        const foe = body('a', 'Snorlax', 1);
        engine.apply(foe, 'forestCursed');
        engine.apply(foe, 'trickOrTreated');
        expect(liveTypes(foe)).toEqual(['Normal', 'Ghost']);
        engine.apply(foe, 'soaked');
        expect(foe.statuses?.map(s => s.type)).toEqual(['soaked']);
        engine.apply(foe, 'forestCursed');
        expect(liveTypes(foe)).toEqual(['Water', 'Grass']);
        engine.apply(foe, 'magicPowdered');
        expect(liveTypes(foe)).toEqual(['Psychic']);
    });

    it('never touch where a body may walk: a Soaked Ghost still leaves the wall it is in', () => {
        const ghost = body('a', 'Gastly', 1);
        const before = statusTraversal(ghost);
        ghost.statuses = [{ type: 'soaked', turnsLeft: 5 }];
        expect(statusTraversal(ghost)).toEqual(before);
        expect(statusTraversal(ghost).walls).toBe(true);
    });

    it('open and close a type’s status immunity', () => {
        const engine = new StatusEngine(() => 0.5);
        expect(engine.apply(withStates('Charmander', 'soaked'), 'burn')).toBe(true);
        expect(engine.apply(body('a', 'Charmander', 1), 'burn')).toBe(false);
    });
});

describe('Roost', () => {
    it('folds a hurt Flying user’s wings until its next turn', () => {
        const user = body('player', 'Pidgeot', 1, true);
        user.stats.hp = 100;
        const { results, engine, keys } = cast(user, null, 'Roost');
        expect(results[0]?.healed).toBe(150);
        expect(results[0]?.statusApplied).toEqual(['roosting']);
        expect(keys).toContain('dungeon.log.status.roosting.applied');
        expect(liveTypes(user)).toEqual(['Normal']);
        expect(isAloft(user)).toBe(false);
        expect(engine.canAct(user)).toBe(true);
        expect(liveTypes(user)).toEqual(['Normal', 'Flying']);
    });

    it('changes nothing at full HP, or on a user that does not fly', () => {
        const full = body('player', 'Pidgeot', 1, true);
        cast(full, null, 'Roost');
        expect(full.statuses).toEqual([]);

        const dunsparce = body('player', 'Dunsparce', 1, true);
        dunsparce.stats.hp = 100;
        const { keys } = cast(dunsparce, null, 'Roost');
        expect(dunsparce.stats.hp).toBe(250);
        expect(dunsparce.statuses).toEqual([]);
        expect(keys).not.toContain('story.dungeon.status.unaffected');
    });
});

describe('a move’s own price is no affliction', () => {
    it.each<StatusType>(['discharged', 'roosting'])('%s', state => {
        const entity = withStates('Zapdos', state);
        expect(STATUS_META[state].ownPrice).toBe(true);
        expect(hasAfflictingStatus(entity)).toBe(false);
        expect(curableByWonderTile(state)).toBe(false);
        new StatusEngine(() => 0.5).cureAfflictions(entity);
        expect(hasStatus(entity, state)).toBe(true);
    });

    it('Natural Cure does not cut a spent Electric short', () => {
        const starmie = body('a', 'Pikachu', 1);
        starmie.stats.ability = 'Natural Cure';
        new StatusEngine(() => 0.5).apply(starmie, 'discharged');
        expect(starmie.statuses?.[0]?.turnsLeft).toBe(-1);
    });
});

describe('the AI', () => {
    it('offers no Double Shock from a body with no Electric left', () => {
        const pawmot = body('enemy-0', 'Pawmot', 2);
        expect(lacksTypeCost(pawmot, 'Double Shock')).toBe(false);
        pawmot.statuses = [{ type: 'discharged', turnsLeft: -1 }];
        expect(lacksTypeCost(pawmot, 'Double Shock')).toBe(true);
        expect(lacksTypeCost(pawmot, 'Close Combat')).toBe(false);
    });

    it('could choose each laid state, and reads what the foe would become', () => {
        for (const move of ['Soak', 'Magic Powder', "Forest's Curse", 'Trick-or-Treat']) {
            expect(EnemyAI.mayChoose(move), move).toBe(true);
        }
        const foe = withStates('Snorlax', 'forestCursed');
        expect(typesUnder(foe, 'soaked')).toEqual(['Water']);
        expect(typesUnder(foe, 'trickOrTreated')).toEqual(['Normal', 'Ghost']);
        expect(liveTypes(foe)).toEqual(['Normal', 'Grass']);
    });
});

describe('on the party wire, with no field of its own', () => {
    const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

    it('rides the combat sheet and presence as the statuses it is', () => {
        const owner = body('player', 'Pawmot', 1, true);
        owner.statuses = [{ type: 'discharged', turnsLeft: -1 }];
        const mirror = new RemotePeerEntity('bbb-peer', 'Pawmot', 30, { x: 2, y: 2 });
        applyCombatSheet(mirror, parseCombatSheet(wire(combatSheetOf(owner)))!);
        expect(liveTypes(mirror)).toEqual(['Fighting']);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, st: 'discharged,soaked' });
        expect(liveTypes(mirror)).toEqual(['Water']);
        // The next floor's presence carries none, and the types are back.
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, st: '' });
        expect(liveTypes(mirror)).toEqual(['Electric', 'Fighting']);
    });

    it('a state this build does not know is dropped, never a type', () => {
        const mirror = new RemotePeerEntity('bbb-peer', 'Pawmot', 30, { x: 2, y: 2 });
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, st: 'becameStellar' });
        expect(mirror.statuses).toEqual([]);
        expect(liveTypes(mirror)).toEqual(['Electric', 'Fighting']);
    });

    it('comes back to its owner in the strike’s `self`', () => {
        const world = partyStrikeWorld({ ...SHEET, species: 'Pawmot', moves: ['Double Shock'] });
        const resolution = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Double Shock', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 1 },
            { localPeerId: 'aaa-host' },
        );
        expect(resolution.self.status).toEqual(['discharged']);
        expect(liveTypes(world.mirror)).toEqual(['Fighting']);
    });

    it('a wild user’s spent type is reported to the other screens', () => {
        const wild = body('enemy-0', 'Pawmot', 2);
        const { reported } = cast(wild, body('player', 'Snorlax', 1, true), 'Double Shock');
        expect(reported).toEqual([['enemy-0', ['discharged']]]);
    });
});

it('every type state is a real status, and nothing else is one', () => {
    for (const state of TYPE_STATES) expect(STATUS_META[state], state).toBeDefined();
});
