import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import {
    STATUS_ACTIONS,
    STATUS_META,
    StatusEngine,
    hasStatus,
    isEmbargoed,
    isMuzzled,
    isRooted,
    terrifiedBlocksMove,
    walkBlocker,
    type StatusAction,
} from './status-engine';
import { Subject } from 'rxjs';
import { EnemyAI } from './enemy-ai';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { createEntityStats } from './entity-stats-factory';
import { addTimedTravelSpeed } from './travel-speed';
import { pushLog } from '../../../../../testing/log-text';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, EntityAction, EntityStatus, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';

/**
 * What each status still lets its holder do (owner playtest 2026-10-06): a
 * player hit by Sand Tomb could do nothing at all for the whole hold — no
 * Oran Berry, no item, no attack — because `canAct` treated `immobilized`
 * exactly like sleep. In Explorers of Sky a hold stops WALKING and nothing
 * else. `STATUS_ACTIONS` is the one table; this spec holds every row the
 * brief named to EoS, and every gate that lives elsewhere to its row.
 */

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function holding(entity: DungeonEntity, ...types: StatusType[]): DungeonEntity {
    entity.statuses = types.map(type => ({ type, turnsLeft: 3 }) as EntityStatus);
    return entity;
}

const ACTIONS: StatusAction[] = ['move', 'attack', 'useItem', 'throwItem'];

/** The row as a plain [move, attack, useItem, throwItem] tuple. */
function allows(type: StatusType): boolean[] {
    return ACTIONS.map(action => STATUS_ACTIONS[type][action]);
}

describe('STATUS_ACTIONS — the EoS rules, row by row', () => {
    it('has a row for every status STATUS_META knows, and no other', () => {
        expect(Object.keys(STATUS_ACTIONS).sort()).toEqual(Object.keys(STATUS_META).sort());
    });

    it('sleep, napping, nightmare, frozen, petrified and recharging allow nothing', () => {
        for (const type of ['sleep', 'napping', 'nightmare', 'freeze', 'petrified', 'recharging'] as const) {
            expect(allows(type), type).toEqual([false, false, false, false]);
            expect(STATUS_ACTIONS[type].turn, type).toBeDefined();
        }
    });

    it('cringe and recharging take exactly one turn; the sleeps and freeze hold every turn', () => {
        expect(STATUS_ACTIONS.cringe.turn).toBe('lostOnce');
        expect(STATUS_ACTIONS.recharging.turn).toBe('lostOnce');
        for (const type of ['sleep', 'napping', 'nightmare', 'freeze', 'petrified'] as const) {
            expect(STATUS_ACTIONS[type].turn, type).toBe('lost');
        }
    });

    it('paralysis keeps its skip chance and allows everything on a turn it spares', () => {
        const turn = STATUS_ACTIONS.paralysis.turn;
        expect(typeof turn === 'object' && turn.skipChance()).toBe(BALANCE.paralysisSkipChance);
        expect(allows('paralysis')).toEqual([true, true, true, true]);
    });

    it('confusion allows everything (where it sends things is a separate roll)', () => {
        expect(allows('confusion')).toEqual([true, true, true, true]);
        expect(STATUS_ACTIONS.confusion.turn).toBeUndefined();
    });

    it('immobilized blocks walking only, and never takes the turn', () => {
        expect(allows('immobilized')).toEqual([false, true, true, true]);
        expect(STATUS_ACTIONS.immobilized.turn).toBeUndefined();
        expect(STATUS_ACTIONS.immobilized.refusedKey).toBe('dungeon.log.status.immobilized.blocked');
    });

    it('every row that takes the turn has a line to say so', () => {
        for (const [type, rule] of Object.entries(STATUS_ACTIONS)) {
            if (rule.turn) expect(rule.refusedKey, type).toMatch(/^dungeon\.log\.status\..+$/);
        }
    });
});

describe('the gates that live elsewhere agree with their row', () => {
    it('Ingrain: no walking (and `isRooted` still anchors it against warps)', () => {
        const rooted = holding(makeEntity({ id: 'a', speciesName: 'Bulbasaur' }), 'ingrain');
        expect(allows('ingrain')).toEqual([false, true, true, true]);
        expect(isRooted(rooted)).toBe(true);
        expect(walkBlocker(rooted)).toBe('ingrain');
    });

    it('a hold is not a root: it does not anchor against a warp', () => {
        const held = holding(makeEntity({ id: 'a', speciesName: 'Bulbasaur' }), 'immobilized');
        expect(isRooted(held)).toBe(false);
        expect(walkBlocker(held)).toBe('immobilized');
    });

    it('Embargo: no item, no throw (`isEmbargoed`, the item handler gate)', () => {
        const barred = holding(makeEntity({ id: 'a', speciesName: 'Bulbasaur' }), 'embargo');
        expect(allows('embargo')).toEqual([true, true, false, false]);
        expect(isEmbargoed(barred)).toBe(true);
    });

    it('Terrified: no attacks; a status move still goes (`terrifiedBlocksMove`)', () => {
        const scared = holding(makeEntity({ id: 'a', speciesName: 'Bulbasaur' }), 'terrified');
        expect(allows('terrified')).toEqual([true, false, true, true]);
        expect(terrifiedBlocksMove(scared, 'Physical')).toBe(true);
        expect(terrifiedBlocksMove(scared, 'Status')).toBe(false);
    });

    it('Muzzled narrows eating only, so its item column stays open', () => {
        const muzzled = holding(makeEntity({ id: 'a', speciesName: 'Bulbasaur' }), 'muzzled');
        expect(isMuzzled(muzzled)).toBe(true);
        expect(allows('muzzled')[2]).toBe(true);
    });

    it('walkBlocker leaves the turn-takers out: they never reach a step', () => {
        expect(walkBlocker(holding(makeEntity({ id: 'a', speciesName: 'Pidgey' }), 'sleep'))).toBeNull();
        expect(walkBlocker(holding(makeEntity({ id: 'a', speciesName: 'Pidgey' }), 'confusion'))).toBeNull();
    });
});

describe('canAct reads the table', () => {
    it('an immobilized Pokémon may act', () => {
        const engine = new StatusEngine(() => 0);
        const lines: string[] = [];
        const held = holding(makeEntity({ id: 'a', speciesName: 'Pidgey' }), 'immobilized');
        expect(engine.canAct(held, pushLog(lines))).toBe(true);
        expect(lines).toEqual([]);
        expect(hasStatus(held, 'immobilized')).toBe(true);
    });

    it('sleep takes the turn and stays; cringe takes one and is spent', () => {
        const engine = new StatusEngine(() => 0);
        const lines: string[] = [];
        const sleeper = holding(makeEntity({ id: 'a', speciesName: 'Pidgey' }), 'sleep');
        expect(engine.canAct(sleeper, pushLog(lines))).toBe(false);
        expect(engine.canAct(sleeper, pushLog(lines))).toBe(false);
        expect(hasStatus(sleeper, 'sleep')).toBe(true);

        const flinched = holding(makeEntity({ id: 'b', speciesName: 'Pidgey' }), 'cringe');
        expect(engine.canAct(flinched, pushLog(lines))).toBe(false);
        expect(hasStatus(flinched, 'cringe')).toBe(false);
        expect(engine.canAct(flinched)).toBe(true);
        expect(lines.at(-1)).toMatch(/flinched/);
    });

    it("keeps the old order: a cringe is spent before sleep's line, and paralysis draws only when nothing harder held", () => {
        const rng = vi.fn(() => 0);
        const engine = new StatusEngine(rng);
        const lines: string[] = [];
        const both = holding(makeEntity({ id: 'a', speciesName: 'Pidgey' }), 'sleep', 'cringe', 'paralysis');
        expect(engine.canAct(both, pushLog(lines))).toBe(false);
        expect(lines).toEqual(['Pidgey flinched and couldn\'t act!']);
        expect(hasStatus(both, 'cringe')).toBe(false);
        expect(engine.canAct(both, pushLog(lines))).toBe(false);
        expect(lines.at(-1)).toMatch(/fast asleep/);
        expect(rng).not.toHaveBeenCalled();
    });

    it('paralysis skips on a roll under its chance and acts on one over it', () => {
        const para = () => holding(makeEntity({ id: 'a', speciesName: 'Pidgey' }), 'paralysis');
        expect(new StatusEngine(() => BALANCE.paralysisSkipChance - 0.01).canAct(para())).toBe(false);
        expect(new StatusEngine(() => BALANCE.paralysisSkipChance).canAct(para())).toBe(true);
    });
});

/**
 * The engine's own gates, on the minimal harness `unhidden-statuses.spec.ts`
 * uses: a store stub and a grid, no scene.
 */
describe('the engine: a hold refuses the step and nothing else', () => {
    function makeEngine() {
        const messages: string[] = [];
        const store = {
            inventory: () => [],
            addMessage: pushLog(messages),
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
            syncEntities: vi.fn(),
            turnNumber: () => 1,
        };
        const grid = new EntityGrid();
        const player = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        grid.add(player);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 2 }) } as never,
            player as never,
            { getTileStateAt: () => null } as never,
        );
        return { engine, player, messages };
    }

    it('canMoveTo refuses every tile while held, and gives them back when it ends', () => {
        const { engine, player } = makeEngine();
        expect(engine.canMoveTo(player, { x: 2, y: 1 })).toBe(true);
        holding(player, 'immobilized');
        expect(engine.canMoveTo(player, { x: 2, y: 1 })).toBe(false);
        player.statuses = [];
        expect(engine.canMoveTo(player, { x: 2, y: 1 })).toBe(true);
    });
});

describe('an immobilized foe still attacks what is in reach', () => {
    beforeEach(() => setGameplayRng(() => 0.99));
    afterEach(() => resetGameplayRng());

    function board(distance: number) {
        const enemy = holding(makeEntity({ id: 'enemy-1', speciesName: 'Geodude', moves: ['Tackle'] }), 'immobilized');
        const player = makeEntity({
            id: 'player', speciesName: 'Machop', isPlayer: true, position: { x: 1 + distance, y: 1 },
        });
        const bodies = [enemy, player];
        const context: TurnEngineContext = {
            getEntityAt: pos => bodies.find(e => e.position.x === pos.x && e.position.y === pos.y),
            // The engine's own rule (`TurnEngine.canMoveTo`): a hold walks nowhere.
            canMoveTo: entity => walkBlocker(entity) === null,
            isWalkable: () => true,
            getTurnNumber: () => 1,
            getPhase: () => 'enemy',
            getEntitiesById: id => bodies.find(e => e.id === id),
            addMessage: () => undefined,
            removeEntity: () => undefined,
            getAllCombatants: () => bodies,
        };
        return { enemy, context };
    }

    it('swings at an adjacent player', () => {
        const { enemy, context } = board(1);
        expect(new StatusEngine(() => 0).canAct(enemy)).toBe(true);
        expect(EnemyAI.decide(enemy, context).type).toBe('attack');
    });

    it('never chooses a step it cannot take', () => {
        const { enemy, context } = board(4);
        expect(EnemyAI.decide(enemy, context).type).not.toBe('move');
    });
});

/**
 * The real run loop, as `slow-speed-turns.spec.ts` drives it: only input,
 * animation and rendering are fake, so what is asserted is the loop's own
 * prompting.
 */
function loop(rounds: number, action: () => EntityAction = () => ({ type: 'wait' })) {
    let turns = 0;
    const messages: string[] = [];
    const store = {
        dungeonActive: () => turns < rounds,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        addMessage: pushLog(messages),
    };
    const prompted: number[] = [];
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as EntityStatus[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            prompted.push(turns);
            return Promise.resolve<EntityAction>(action());
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, player, prompted, messages };
}

describe('the leader under a hold, in the real loop', () => {
    it('is prompted every turn (it used to be skipped like a sleeper)', async () => {
        const { engine, player, prompted, messages } = loop(4);
        player.statuses = [{ type: 'immobilized', turnsLeft: 10 }];
        await engine.run();
        expect(prompted).toEqual([0, 1, 2, 3]);
        expect(messages.filter(line => /immobilized and can't move/.test(line))).toEqual([]);
    });

    it('a sleeper still is not', async () => {
        const { engine, player, prompted } = loop(3);
        player.statuses = [{ type: 'sleep', turnsLeft: 10 }];
        await engine.run();
        expect(prompted).toEqual([]);
    });
});

describe('a timed slow, in the real loop', () => {
    it('skips every other turn until its counter ends, then gives every turn back', async () => {
        const turnsSlowed = 4;
        const { engine, player, prompted, messages } = loop(8);
        addTimedTravelSpeed(player.stats, -1, turnsSlowed);
        await engine.run();
        // Four world ticks at half speed (turns 0–3), then every turn.
        expect(prompted).toEqual([0, 2, 4, 5, 6, 7]);
        expect(messages.filter(line => /too slowly/.test(line))).toHaveLength(2);
        expect(messages).toContain("Pikachu's movement speed returned to normal!");
    });
});

describe("the leader's refused step (DungeonPlayer → adapter)", () => {
    function leader() {
        const actions$ = new Subject<EntityAction>();
        const service = new DungeonActionService();
        actions$.subscribe(action => service.submitAction(action));
        const player = {
            turnLocked: false,
            currentGridPosition: { x: 1, y: 1 },
            direction: 'down' as const,
            defaultMoveName: 'Tackle',
            useMove: vi.fn(),
            releaseStaleActionLock: vi.fn(() => false),
            face: vi.fn(),
            sprite: undefined,
            movementRooted: undefined as (() => boolean) | undefined,
            onRootedStep: undefined as (() => void) | undefined,
            aimHeldBy: undefined as (() => 'charge' | 'strike' | null) | undefined,
            onTurnRefused: undefined as (() => void) | undefined,
            tileOccupiedCheck: undefined as unknown,
        };
        const adapter = new PlayerEntityAdapter(
            player as never, 'Pikachu', '0025', 10, service,
        );
        adapter.wireEntityGrid(new EntityGrid());
        const lines: string[] = [];
        const ctx = { addMessage: pushLog(lines) } as unknown as TurnEngineContext;
        return { adapter, player, actions$, lines, ctx };
    }

    it('says why once per prompt, spends nothing, and the prompt still takes an item', async () => {
        const { adapter, player, actions$, lines, ctx } = leader();
        adapter.statuses = [{ type: 'immobilized', turnsLeft: 3 }];
        expect(player.movementRooted?.()).toBe(true);

        let settled = false;
        const prompt = adapter.waitForAction(ctx).then(action => {
            settled = true;
            return action;
        });
        // A held arrow key asks every frame: one line, and the turn is not spent.
        player.onRootedStep?.();
        player.onRootedStep?.();
        await Promise.resolve();
        expect(lines).toEqual(["Pikachu is immobilized and can't move!"]);
        expect(settled).toBe(false);

        actions$.next({ type: 'useItem', itemKey: 'oran_berry' });
        await expect(prompt).resolves.toMatchObject({ type: 'useItem', itemKey: 'oran_berry' });
    });

    it('a charging leader holds its aim and says why it cannot turn, once a charge', () => {
        const { adapter, player, lines, ctx } = leader();
        void adapter.waitForAction(ctx);
        expect(player.aimHeldBy?.()).toBeNull();
        adapter.striking = true;
        expect(player.aimHeldBy?.()).toBe('strike');

        const charge = (moveName: string) => {
            adapter.stats.charging = { moveName, direction: 'down' };
            expect(player.aimHeldBy?.()).toBe('charge');
            // A held key asks every frame.
            player.onTurnRefused?.();
            player.onTurnRefused?.();
        };
        charge('Solar Beam');
        expect(lines).toEqual(["Pikachu can't turn while charging Solar Beam!"]);
        charge('Solar Beam');
        charge('Bide');
        expect(lines.slice(1)).toEqual(["Pikachu can't turn while charging Solar Beam!", 'Pikachu is storing energy!']);

        adapter.destroy();
        expect([player.aimHeldBy, player.onTurnRefused]).toEqual([undefined, undefined]);
    });

    it('a free leader walks: nothing refuses the step', () => {
        const { adapter, player } = leader();
        expect(player.movementRooted?.()).toBe(false);
        adapter.statuses = [{ type: 'confusion', turnsLeft: 3 }];
        expect(player.movementRooted?.()).toBe(false);
    });

    it('an engine write to the facing turns the sprite (an aimed or a confused throw)', () => {
        const { adapter, player } = leader();
        adapter.direction = 'up';
        expect(player.face).toHaveBeenCalledWith('up');
    });
});
