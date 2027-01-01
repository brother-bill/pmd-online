import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { floorMoveReach } from './floor-conditions';
import { EXPANDING_FORCE_MOVE, GRASSY_GLIDE_MOVE, type FloorConditionType } from './floor-condition-type';
import { RangeResolver, liveMoveReach } from './range-resolver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { DASH_REACH, ROOM_FOES_REACH } from '../../../../shared/lib/pokemon-data/move-rules/range';
import { liveDetails } from '../../ui/hud/dungeon-move-cards.component';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The two moves whose reach the floor changes (doc 83 §3.13, "Behavior
 * (decided)"; `floorMoveReach`): Expanding Force reaches every foe in the
 * room on Psychic Terrain, and Grassy Glide is the two-tile dash on Grassy
 * Terrain, each under a grounded user only. The strike, the AI and the HUD
 * card read the same answer.
 */

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 30,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 2, y: 2 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/** An open 12×12 room. */
function makeBoard(entities: DungeonEntity[], conditions: FloorConditionType[] = []): TurnEngineContext {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0.5);
    return {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: pos => pos.x >= 0 && pos.x < 12 && pos.y >= 0 && pos.y < 12,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getWeather: () => null,
        getFloorConditions: () => conditions,
        getDungeonLevel: () => 99,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getAllAllies: () => entities.filter(e => e.isAlly && e.stats.hp > 0),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly && e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
        placeEntity: (entity, pos) => {
            entity.position = { ...pos };
            return true;
        },
    };
}

const ids = (bodies: readonly DungeonEntity[]) => bodies.map(b => b.id).sort();

/** The AI's ranged rung, which skips a front-1 move before it asks the resolver. */
const rangedPick = (entity: DungeonEntity, target: DungeonEntity, context: TurnEngineContext) =>
    (EnemyAI as unknown as {
        tryRangedAttack(e: DungeonEntity, t: DungeonEntity, c: TurnEngineContext): EntityAction | null;
    }).tryRangedAttack(entity, target, context);

beforeEach(() => setGameplayRng(() => 0.01));
afterEach(() => resetGameplayRng());

describe('floorMoveReach', () => {
    const walker = makeEntity({ id: 'walker', speciesName: 'Bulbasaur' });
    const bird = makeEntity({ id: 'bird', speciesName: 'Pidgey' });

    it('spreads Expanding Force to the foes in the room on Psychic Terrain, under a grounded user', () => {
        expect(floorMoveReach(EXPANDING_FORCE_MOVE, walker, ['psychicTerrain'])).toBe(ROOM_FOES_REACH);
        expect(floorMoveReach(EXPANDING_FORCE_MOVE, walker, ['grassyTerrain'])).toBeUndefined();
        expect(floorMoveReach(EXPANDING_FORCE_MOVE, walker, [])).toBeUndefined();
        expect(floorMoveReach(EXPANDING_FORCE_MOVE, bird, ['psychicTerrain'])).toBeUndefined();
        // Gravity grounds the bird.
        expect(floorMoveReach(EXPANDING_FORCE_MOVE, bird, ['psychicTerrain', 'gravity'])).toBe(ROOM_FOES_REACH);
    });

    it('makes Grassy Glide the dash on Grassy Terrain, under a grounded user', () => {
        expect(floorMoveReach(GRASSY_GLIDE_MOVE, walker, ['grassyTerrain'])).toBe(DASH_REACH);
        expect(floorMoveReach(GRASSY_GLIDE_MOVE, walker, ['psychicTerrain'])).toBeUndefined();
        expect(floorMoveReach(GRASSY_GLIDE_MOVE, walker, [])).toBeUndefined();
        expect(floorMoveReach(GRASSY_GLIDE_MOVE, bird, ['grassyTerrain'])).toBeUndefined();
    });

    it('leaves every other move to its row', () => {
        expect(floorMoveReach('Psychic', walker, ['psychicTerrain'])).toBeUndefined();
        expect(floorMoveReach('Energy Ball', walker, ['grassyTerrain'])).toBeUndefined();
    });

    it('starts from the rows the terrain changes: a front-1 Grassy Glide and a front-1 Expanding Force', () => {
        expect(getPMDMove(GRASSY_GLIDE_MOVE).range).toBe('front-1');
        expect(getPMDMove(EXPANDING_FORCE_MOVE).range).toBe('front-1');
    });
});

describe('Expanding Force on the board', () => {
    function room(conditions: FloorConditionType[], species = 'Abra') {
        const user = makeEntity({ id: 'user', speciesName: species, isPlayer: true, moves: [EXPANDING_FORCE_MOVE] });
        const ahead = makeEntity({ id: 'ahead', speciesName: 'Rattata', position: { x: 5, y: 2 } });
        const behind = makeEntity({ id: 'behind', speciesName: 'Rattata', position: { x: 0, y: 6 } });
        const partner = makeEntity({ id: 'partner', speciesName: 'Rattata', isAlly: true, position: { x: 2, y: 4 } });
        const context = makeBoard([user, ahead, behind, partner], conditions);
        return { user, ahead, context };
    }

    it('reaches every foe in the room on Psychic Terrain, and no teammate', () => {
        const { user, context } = room(['psychicTerrain']);
        expect(ids(RangeResolver.findTargetsInRange(user, EXPANDING_FORCE_MOVE, context))).toEqual(['ahead', 'behind']);
        expect(ids(RangeResolver.findAiTargetsInRange(user, EXPANDING_FORCE_MOVE, context))).toEqual(['ahead', 'behind']);
    });

    it('stays the tile in front off the terrain, and under a user off the ground', () => {
        for (const { user, ahead, context } of [room([]), room(['grassyTerrain']), room(['psychicTerrain'], 'Natu')]) {
            expect(ids(RangeResolver.findTargetsInRange(user, EXPANDING_FORCE_MOVE, context))).toEqual([]);
            ahead.position = { x: 3, y: 2 };
            expect(ids(RangeResolver.findTargetsInRange(user, EXPANDING_FORCE_MOVE, context))).toEqual(['ahead']);
        }
    });

    it('lands on both foes when it is used there', () => {
        const { user, context } = room(['psychicTerrain']);
        const results = CombatResolver.resolve(user, { type: 'attack', moveName: EXPANDING_FORCE_MOVE, direction: 'right' }, context);
        expect(results.map(r => r.targetId).sort()).toEqual(['ahead', 'behind']);
    });
});

describe('Grassy Glide on the board', () => {
    function lane(conditions: FloorConditionType[], species = 'Bulbasaur') {
        const user = makeEntity({ id: 'user', speciesName: species, isAlly: true, moves: [GRASSY_GLIDE_MOVE] });
        const foe = makeEntity({ id: 'foe', speciesName: 'Geodude', position: { x: 4, y: 2 }, direction: 'left' });
        const context = makeBoard([user, foe], conditions);
        return { user, foe, context };
    }

    it('reaches a foe two tiles off on Grassy Terrain: the strike, the AI and its ranged rung agree', () => {
        const { user, foe, context } = lane(['grassyTerrain']);
        expect(ids(RangeResolver.findTargetsInRange(user, GRASSY_GLIDE_MOVE, context))).toEqual(['foe']);
        expect(ids(RangeResolver.findAiTargetsInRange(user, GRASSY_GLIDE_MOVE, context))).toEqual(['foe']);
        expect(rangedPick(user, foe, context)).toEqual({ type: 'attack', direction: 'right', moveName: GRASSY_GLIDE_MOVE });
        const results = CombatResolver.resolve(user, { type: 'attack', moveName: GRASSY_GLIDE_MOVE, direction: 'right' }, context);
        expect(results.map(r => r.targetId)).toEqual(['foe']);
        expect(results[0].hit).toBe(true);
    });

    it('stays a front-1 hit off the terrain', () => {
        for (const conditions of [[], ['psychicTerrain']] as FloorConditionType[][]) {
            const { user, foe, context } = lane(conditions);
            expect(RangeResolver.findTargetsInRange(user, GRASSY_GLIDE_MOVE, context)).toEqual([]);
            expect(rangedPick(user, foe, context)).toBeNull();
        }
    });

    it('stays a front-1 hit under a user off the ground, on Grassy Terrain too', () => {
        const { user, foe, context } = lane(['grassyTerrain'], 'Pidgey');
        expect(RangeResolver.findTargetsInRange(user, GRASSY_GLIDE_MOVE, context)).toEqual([]);
        expect(liveMoveReach(GRASSY_GLIDE_MOVE, getPMDMove(GRASSY_GLIDE_MOVE), user, context).range).toBe('front-1');
        expect(rangedPick(user, foe, context)).toBeNull();
    });
});

describe('the move card (dungeon-move-cards liveDetails)', () => {
    const walker = makeEntity({ id: 'walker', speciesName: 'Bulbasaur' });
    const bird = makeEntity({ id: 'bird', speciesName: 'Pidgey' });

    it('shows the range this floor gives the leader', () => {
        expect(liveDetails(GRASSY_GLIDE_MOVE, walker, { weather: null, conditions: ['grassyTerrain'] }).range).toBe('front-2');
        expect(liveDetails(EXPANDING_FORCE_MOVE, walker, { weather: null, conditions: ['psychicTerrain'] }).range).toBe('room');
    });

    it('shows the row off the terrain, off the ground and with no leader', () => {
        const row = (name: string) => getPMDMove(name).range;
        expect(liveDetails(GRASSY_GLIDE_MOVE, walker, { weather: null, conditions: [] }).range).toBe(row(GRASSY_GLIDE_MOVE));
        expect(liveDetails(GRASSY_GLIDE_MOVE, bird, { weather: null, conditions: ['grassyTerrain'] }).range).toBe(row(GRASSY_GLIDE_MOVE));
        expect(liveDetails(EXPANDING_FORCE_MOVE, undefined, { weather: null, conditions: ['psychicTerrain'] }).range).toBe(row(EXPANDING_FORCE_MOVE));
    });
});
