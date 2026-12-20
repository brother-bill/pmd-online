import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CombatResolver } from './combat-resolver';
import { StatusEngine, STATUS_META, hasStatus, isThroatChopped } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { isSoundMove } from './move-support';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { MOVE_LOCK_REASON_KEYS, MOVE_LOCK_WORD_KEYS, moveCastRefusal } from '../../ui/hud/move-cast';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data/pmd-move-mechanics';
import { BALANCE } from '../../../../shared/config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { DungeonStateManager } from '../dungeon-state';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Throat Chop (doc 83 §3.11, #7114): a landed hit lays the `throatChop`
 * status, and its holder cannot use a sound-based move (the dex's `sound`
 * flag) for `BALANCE.throatChopTurns`. The gate is Heal Block's: one
 * `MoveLockReason` that the engine's cast, its AI scoring and the menus'
 * graying all read. Every other move still works.
 */

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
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

/** A leader facing a sturdy foe on the next tile, through the real resolver and status engine. */
function duel() {
    const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } }, 10);
    const foe = makeEntity({ id: 'foe', speciesName: 'Snorlax', position: { x: 3, y: 2 }, direction: 'left' }, 40);
    leader.stats.ability = 'Static';
    foe.stats.ability = 'Thick Fat';
    const entities = [leader, foe];
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0.5);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: pos => pos.x >= 0 && pos.x < 12 && pos.y >= 0 && pos.y < 12,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getWeather: () => null,
        getFloorConditions: () => [],
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        getTeamLeader: () => leader,
        getAllAllies: () => [],
        getAllEnemies: () => [foe],
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
    };
    return { leader, foe, context, messages, statusEngine };
}

function strike(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

/** A 3×3 room with nothing on it. */
function openRoom(): DungeonStateManager {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 3; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            tile.room_index = 0;
            tiles[x][y] = tile;
        }
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return state;
}

const LEADER_MOVES = ['Hyper Voice', 'Growl', 'Tackle'];

/** The real engine around one leader, for its gate and its cast. */
function engineHarness() {
    const known = {
        dungeonActive: () => true,
        turnNumber: () => 1,
        floorNumber: () => 1,
        belly: () => 100,
        currentWeather: () => null,
        floorConditions: () => [],
        inventory: () => [],
        addMessage: vi.fn(),
        phase: () => 'player',
        allyTacticFor: () => 'together',
        allyTactic: () => 'normal' as const,
        isMpPuppet: () => false,
        isAllyMoveOff: () => false,
    };
    // Whatever this spec does not read is a quiet spy.
    const extras = new Map<string, ReturnType<typeof vi.fn>>();
    const store = new Proxy(known, {
        get(target, key: string) {
            if (key in target) return target[key as keyof typeof target];
            if (!extras.has(key)) extras.set(key, vi.fn());
            return extras.get(key);
        },
    });
    const stats = createEntityStats('Exploud', 20);
    stats.ability = 'Scrappy';
    stats.secondAbility = undefined;
    stats.iqSkills = [];
    const leader = {
        id: 'player',
        speciesName: 'Exploud',
        pokemonId: '0295',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats,
        moves: LEADER_MOVES,
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(),
        tickIdleWait: () => false,
        getAttackHitDelayMs: () => 0,
        getAttackAnimMs: () => 0,
        beginChainedAttack: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const floor = { getTileAt: () => ({ type: 1, roomIndex: 0 }) };
    const engine = new TurnEngine(store as never, grid, floor as never, leader as never, openRoom() as never);
    engine.setMoveLinks(leader.id, [false, false, false]);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        attackMirror: { action: EntityAction; sent: boolean; refused?: boolean } | null;
        executeLinkedChain(action: EntityAction): Promise<boolean>;
    };
    internals.ppTracker.initEntity(leader.id, LEADER_MOVES);
    internals.running = true;
    return {
        engine,
        store,
        leader,
        /** One attack as the engine's attack branch runs it; whether the cast was refused. */
        async cast(moveName: string): Promise<boolean> {
            const mirror = { action: { type: 'attack', moveName, direction: 'down' } as EntityAction, sent: false } as {
                action: EntityAction;
                sent: boolean;
                refused?: boolean;
            };
            internals.attackMirror = mirror;
            await internals.executeLinkedChain(mirror.action);
            internals.attackMirror = null;
            return mirror.refused === true;
        },
        logged: (key: string) => store.addMessage.mock.calls.some(call => call[0] === key),
    };
}

beforeEach(() => setGameplayRng(() => 0.01));
afterEach(() => {
    resetGameplayRng();
    vi.restoreAllMocks();
});

describe('Throat Chop lays the Throat Chop status', () => {
    it('reads as a status secondary the rule file names, with no dex status beside it', () => {
        const mechanics = getMoveMechanics('Throat Chop');
        expect(mechanics.effects).toHaveLength(1);
        expect(mechanics.effects[0]).toMatchObject({
            lays: 'throatChop',
            status: null,
            volatileStatus: null,
            laysOneOf: null,
            chance: 1,
        });
        expect(mechanics.categories).toContain('status-chance');
    });

    it('lands on a hit, for BALANCE.throatChopTurns, with its line', () => {
        const { leader, foe, context, messages } = duel();
        const results = strike(leader, 'Throat Chop', context);
        expect(results.some(result => result.hit && result.targetId === foe.id)).toBe(true);
        expect(foe.stats.hp).toBeGreaterThan(0);
        const status = foe.statuses?.find(s => s.type === 'throatChop');
        expect(status?.turnsLeft).toBe(BALANCE.throatChopTurns);
        expect(isThroatChopped(foe)).toBe(true);
        expect(messages.some(m => m.includes("can't use sound-based moves"))).toBe(true);
    });

    it('is an affliction a cure takes off, and wears off on its clock', () => {
        const { leader, foe, context, statusEngine } = duel();
        strike(leader, 'Throat Chop', context);
        expect(STATUS_META.throatChop.beneficial).toBeUndefined();
        for (let turn = 0; turn < BALANCE.throatChopTurns; turn++) statusEngine.tick(foe);
        expect(hasStatus(foe, 'throatChop')).toBe(false);

        strike(leader, 'Throat Chop', context);
        expect(hasStatus(foe, 'throatChop')).toBe(true);
        context.cureAfflictions?.(foe);
        expect(hasStatus(foe, 'throatChop')).toBe(false);
    });

});

describe('a Throat Chopped body cannot use sound moves', () => {
    it('knows the sound moves by the dex flag', () => {
        expect(isSoundMove('Hyper Voice')).toBe(true);
        expect(isSoundMove('Growl')).toBe(true);
        expect(isSoundMove('Sing')).toBe(true);
        expect(isSoundMove('Tackle')).toBe(false);
        expect(isSoundMove('Throat Chop')).toBe(false);
        expect(isSoundMove('No Such Move')).toBe(false);
    });

    it('grays every sound slot, damaging or status, and leaves the rest open', () => {
        const h = engineHarness();
        expect(h.engine.moveLockReason(h.leader as never, 'Hyper Voice')).toBeNull();

        h.leader.statuses = [{ type: 'throatChop', turnsLeft: 2 }];
        expect(h.engine.moveLockReason(h.leader as never, 'Hyper Voice')).toBe('throatChop');
        expect(h.engine.moveLockReason(h.leader as never, 'Growl')).toBe('throatChop');
        expect(h.engine.moveLockReason(h.leader as never, 'Tackle')).toBeNull();
        expect(h.engine.canEntityUseMove(h.leader.id, 'Hyper Voice')).toBe(false);
        expect(h.engine.canEntityUseMove(h.leader.id, 'Growl')).toBe(false);
        expect(h.engine.canEntityUseMove(h.leader.id, 'Tackle')).toBe(true);

        // What the move wheel and the cards do with the slot's `lockedBy`.
        expect(moveCastRefusal({ name: 'Hyper Voice', currentPp: 5, maxPp: 5, lockedBy: 'throatChop' })).toBe('locked');
        expect(MOVE_LOCK_WORD_KEYS.throatChop).toBe('dungeon.hud.moves.locked.throatChop');
        expect(MOVE_LOCK_REASON_KEYS.throatChop).toBe('dungeon.hud.moves.locked_aria.throatChop');
    });

    it('refuses the leader\'s sound move with its line, and casts any other move', async () => {
        const h = engineHarness();
        h.leader.statuses = [{ type: 'throatChop', turnsLeft: 2 }];

        expect(await h.cast('Hyper Voice')).toBe(true);
        expect(h.logged('dungeon.log.move.throat-chopped')).toBe(true);

        h.store.addMessage.mockClear();
        expect(await h.cast('Tackle')).toBe(false);
        expect(h.logged('dungeon.log.move.throat-chopped')).toBe(false);
    });

    it('lifts the gate when the status wears off', () => {
        const h = engineHarness();
        h.leader.statuses = [{ type: 'throatChop', turnsLeft: 2 }];
        expect(h.engine.canEntityUseMove(h.leader.id, 'Growl')).toBe(false);
        h.leader.statuses = [];
        expect(h.engine.canEntityUseMove(h.leader.id, 'Growl')).toBe(true);
    });
});
