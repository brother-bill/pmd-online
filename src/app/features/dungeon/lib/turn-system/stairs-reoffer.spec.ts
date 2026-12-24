import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { SEALED_KEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { DungeonStateManager } from '../dungeon-state';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { EventBus } from '../../../../shared/events/event-bus';
import { entityRef, type LogEntityRef } from '../../../../shared/lib/log-line/log-line';
import { AppEvents } from '../../../../shared/events/event-types';
import type { EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Asking the stairs again from where the leader stands (#5511 part 2,
 * `TurnEngine.offerStairs`): the walk-up prompt's and the ground menu's
 * Stairs row. Driven through the real run loop with the leader parked at
 * an open prompt, which is where both callers reach it. Only input,
 * animation and the dialogs are fake.
 *
 * What it pins: it refuses off the stairs, mid-round and while a question
 * is already open; asking spends no turn; Cancel keeps the leader where it
 * stands; Proceed emits FLOOR_ADVANCED once; and the pending
 * `waitForAction` the Proceed lands on never strands the loop: solo the
 * loop ends (the advance tears the engine down), and on a party floor the
 * stairs-wait idle takes over with no round and no second prompt.
 *
 * And from BESIDE the floor's exit while a teammate stands on it (ticket
 * stairs-prompt-party): the teammate who answered Cancel is a body nobody
 * can step onto, so the same question is asked from the next tile, and its
 * Proceed leaves by that staircase.
 */

const STAIRS: GridPosition = { x: 3, y: 1 };
const HIDDEN_STAIRS: GridPosition = { x: 6, y: 1 };
const SEALED_STAIRS: GridPosition = { x: 9, y: 1 };
const FLOOR: GridPosition = { x: 1, y: 1 };

function makeState(): DungeonStateManager {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    for (const { x, y } of [STAIRS, HIDDEN_STAIRS]) {
        tiles[x][y].spawn_or_visibility_flags.f_stairs = true;
        tiles[x][y].terrain_flags.f_stairs = true;
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY, HIDDEN_STAIRS);
    state.sealStairsAt(SEALED_STAIRS.x, SEALED_STAIRS.y);
    return state;
}

interface Deferred<T> {
    promise: Promise<T>;
    resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(yes => (resolve = yes));
    return { promise, resolve };
}

function fixture(opts: { at?: GridPosition; party?: boolean; keys?: number } = {}) {
    const state = makeState();
    const events: string[] = [];
    let turns = 0;
    let active = true;
    let phase = 'player';
    let keys = opts.keys ?? 0;
    const store = {
        dungeonActive: () => active,
        phase: () => phase,
        setPhase: (next: string) => {
            phase = next;
        },
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        floorNumber: () => 4,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        inventorySlots: () => 0,
        bagCap: () => 8,
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        terrainData: () => null,
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn((key: string) => void events.push(`log:${key}`)),
        addToInventory: vi.fn(() => true),
        looseCount: (itemKey: string) => (itemKey === SEALED_KEY_ITEM_ID ? keys : 0),
        removeFromInventory: vi.fn((itemKey: string, count = 1) => {
            if (itemKey !== SEALED_KEY_ITEM_ID) return 0;
            const taken = Math.min(count, keys);
            keys -= taken;
            return taken;
        }),
        unpaidItems: () => [],
        commitShopTheft: vi.fn(() => 0),
        earnRunMoney: vi.fn(),
    };

    /** The prompt the loop is parked on, or null while none is open. */
    let prompt: Deferred<EntityAction> | null = null;
    let prompts = 0;
    const promptOpened: (() => void)[] = [];
    const leader = {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { ...(opts.at ?? STAIRS) },
        direction: 'right' as const,
        stats: createEntityStats('Piplup', 10),
        moves: ['Pound'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        get promptOpen() {
            return prompt !== null;
        },
        waitForAction: () => {
            prompts++;
            prompt = deferred<EntityAction>();
            for (const wake of promptOpened.splice(0)) wake();
            return prompt.promise;
        },
        executeAction: () => Promise.resolve(),
        /** The adapter's rule: an open prompt is consumed with a synthetic wait. */
        tickIdleWait: () => {
            if (!prompt) return false;
            const open = prompt;
            prompt = null;
            open.resolve({ type: 'wait', synthetic: true });
            return true;
        },
        lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (_x: number, y: number) => ({ type: y === 1 ? 2 : 0, roomIndex: 0 }) } as never,
        leader as never,
        state as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();

    /** The scene's party wiring: the stairs wait begins on FLOOR_ADVANCED. */
    let waitingAtStairs = false;
    const committed: EntityAction[] = [];
    if (opts.party) {
        engine.mpRoundMode = () => true;
        engine.mpFloorDone = () => waitingAtStairs;
        // The idle's own wait, mirrored as the stairs wait always has: the
        // run under test ends there, rather than idle forever.
        engine.onPlayerActionCommitted = action => {
            committed.push(action);
            active = false;
        };
    }

    const advanced = () => {
        events.push('advance');
        waitingAtStairs = true;
    };
    const hidden = () => void events.push('hidden-taken');
    const sealed = () => void events.push('sealed-taken');
    EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
    EventBus.on(AppEvents.HIDDEN_STAIRS_TAKEN, hidden);
    EventBus.on(AppEvents.SEALED_STAIRS_TAKEN, sealed);
    cleanups.push(() => {
        EventBus.off(AppEvents.FLOOR_ADVANCED, advanced);
        EventBus.off(AppEvents.HIDDEN_STAIRS_TAKEN, hidden);
        EventBus.off(AppEvents.SEALED_STAIRS_TAKEN, sealed);
    });

    let running: Promise<void> | null = null;
    let finished = false;
    /** Start the loop and wait until it is parked at the leader's prompt. */
    async function atPrompt(): Promise<void> {
        const opened = new Promise<void>(wake => promptOpened.push(wake));
        running = engine.run().then(() => {
            finished = true;
        });
        cleanups.push(() => engine.halt());
        await opened;
    }

    /** Let the loop run what it can (it awaits only microtasks here). */
    async function flush(): Promise<void> {
        for (let i = 0; i < 50; i++) await Promise.resolve();
    }

    /** The stairs question, answered `answer`, recording that it was asked. */
    function answerStairs(answer: boolean | Deferred<boolean>) {
        const ask = vi.fn(async () => {
            events.push('stairs-prompt');
            return typeof answer === 'boolean' ? answer : answer.promise;
        });
        engine.onConfirmStairs = ask;
        return ask;
    }

    return {
        engine,
        state,
        store,
        leader,
        grid,
        events,
        committed,
        atPrompt,
        flush,
        answerStairs,
        turns: () => turns,
        prompts: () => prompts,
        promptOpen: () => prompt !== null,
        finished: () => finished,
        running: () => running,
        setPhase: (next: string) => {
            phase = next;
        },
    };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

describe('offerStairs — when it asks at all', () => {
    it('refuses off the stairs: nothing asked, the prompt still open', async () => {
        const f = fixture({ at: FLOOR });
        const ask = f.answerStairs(true);
        await f.atPrompt();

        expect(f.engine.stairsOfferHere()).toBeNull();
        expect(await f.engine.offerStairs()).toBe(false);
        expect(ask).not.toHaveBeenCalled();
        expect(f.promptOpen()).toBe(true);
    });

    it('refuses while a Pit mini boss keeps the stairs shut, and asks once it fell (doc 103 §2.1)', async () => {
        const f = fixture();
        const ask = f.answerStairs(false);
        let guard: LogEntityRef | null = entityRef('foe', 'Dwebble');
        f.engine.stairsGuard = () => guard;
        await f.atPrompt();
        expect(f.engine.stairsOfferHere()).toBeNull();
        expect(await f.engine.offerStairs()).toBe(false);
        expect(ask).not.toHaveBeenCalled();
        guard = null;
        expect(f.engine.stairsOfferHere()).toBe('plain');
        await f.engine.offerStairs();
        expect(ask).toHaveBeenCalledOnce();
    });

    it('refuses mid-round: before the loop runs, and outside the player phase', async () => {
        const f = fixture();
        const ask = f.answerStairs(true);

        // No loop, no prompt.
        expect(await f.engine.offerStairs()).toBe(false);

        await f.atPrompt();
        f.setPhase('enemy');
        expect(await f.engine.offerStairs()).toBe(false);
        expect(ask).not.toHaveBeenCalled();
    });

    it('refuses while its question (or a talk) is already open', async () => {
        const f = fixture();
        const answer = deferred<boolean>();
        const ask = f.answerStairs(answer);
        await f.atPrompt();

        const first = f.engine.offerStairs();
        await f.flush();
        expect(ask).toHaveBeenCalledOnce();
        expect(await f.engine.offerStairs()).toBe(false);
        expect(await f.engine.talkTo({ x: STAIRS.x + 1, y: STAIRS.y })).toBe(false);

        answer.resolve(false);
        expect(await first).toBe(false);
        expect(ask).toHaveBeenCalledOnce();
    });

    it('refuses a sealed staircase with no Key, and offers the Key with one', async () => {
        const locked = fixture({ at: SEALED_STAIRS });
        await locked.atPrompt();
        expect(locked.engine.stairsOfferHere()).toBeNull();
        expect(await locked.engine.offerStairs()).toBe(false);
        expect(locked.events).not.toContain('log:dungeon.log.tile.stairs-sealed');

        const keyed = fixture({ at: SEALED_STAIRS, keys: 1 });
        const sealed = vi.fn(async () => false);
        keyed.engine.onSealedStairs = sealed;
        await keyed.atPrompt();
        expect(keyed.engine.stairsOfferHere()).toBe('sealed');
        expect(await keyed.engine.offerStairs()).toBe(false);
        expect(sealed).toHaveBeenCalledOnce();
        expect(keyed.store.removeFromInventory).not.toHaveBeenCalled();
    });
});

describe('offerStairs — Cancel', () => {
    it('spends no turn, keeps the leader on the stairs and the prompt open, and can ask again', async () => {
        const f = fixture();
        const ask = f.answerStairs(false);
        await f.atPrompt();

        expect(f.engine.stairsOfferHere()).toBe('plain');
        expect(await f.engine.offerStairs()).toBe(false);
        await f.flush();

        expect(ask).toHaveBeenCalledOnce();
        expect(f.events).toContain('log:dungeon.log.stairs.stayed');
        expect(f.events).not.toContain('advance');
        expect(f.turns()).toBe(0);
        expect(f.prompts(), 'the same prompt, never a second one').toBe(1);
        expect(f.promptOpen()).toBe(true);
        expect(f.leader.position).toEqual(STAIRS);
        expect(f.finished()).toBe(false);

        // Asked again from the same spot, still free.
        expect(await f.engine.offerStairs()).toBe(false);
        expect(ask).toHaveBeenCalledTimes(2);
        expect(f.turns()).toBe(0);
    });

    it('with a job still open asks ONE question, "leave anyway?", and staying costs nothing', async () => {
        const f = fixture();
        const ask = f.answerStairs(true);
        f.engine.floorMissionPending = () => true;
        const leaveMission = vi.fn(async () => false);
        f.engine.onLeaveUnfinishedMission = leaveMission;
        await f.atPrompt();

        expect(await f.engine.offerStairs()).toBe(false);
        expect(leaveMission).toHaveBeenCalledOnce();
        expect(ask).not.toHaveBeenCalled();
        expect(f.events).toContain('log:dungeon.log.stairs.mission-stayed');
        expect(f.turns()).toBe(0);
        expect(f.promptOpen()).toBe(true);
    });
});

describe('offerStairs — Proceed', () => {
    it('solo: FLOOR_ADVANCED once, no turn spent, and the parked loop ends', async () => {
        const f = fixture();
        f.answerStairs(true);
        await f.atPrompt();

        expect(await f.engine.offerStairs()).toBe(true);
        await f.running();

        expect(f.events.filter(e => e === 'advance')).toHaveLength(1);
        expect(f.events).toContain('log:dungeon.log.tile.stairs-found');
        expect(f.turns()).toBe(0);
        expect(f.prompts(), 'no prompt after the floor was left').toBe(1);
        expect(f.finished()).toBe(true);
        expect(f.engine.isLive()).toBe(false);
    });

    it('party: the stairs-wait idle takes over the pending prompt, with no round and no second prompt', async () => {
        const f = fixture({ party: true });
        f.answerStairs(true);
        await f.atPrompt();

        expect(await f.engine.offerStairs()).toBe(true);
        await f.running();

        expect(f.events.filter(e => e === 'advance')).toHaveLength(1);
        // The idle's own (non-synthetic) wait is what reached the wire, as
        // it does after the step's Proceed; the prompt's synthetic wake was
        // not a round and committed nothing.
        expect(f.committed).toEqual([{ type: 'wait' }]);
        expect(f.prompts()).toBe(1);
        expect(f.turns()).toBe(0);
    });

    it('a hidden staircase asks its own detour, and Proceed takes it', async () => {
        const f = fixture({ at: HIDDEN_STAIRS });
        f.state.revealHiddenStairs(HIDDEN_STAIRS.x, HIDDEN_STAIRS.y);
        const ask = f.answerStairs(true);
        const hidden = vi.fn(async () => true);
        f.engine.onHiddenStairs = hidden;
        await f.atPrompt();

        expect(f.engine.stairsOfferHere()).toBe('hidden');
        expect(await f.engine.offerStairs()).toBe(true);
        await f.running();

        expect(hidden).toHaveBeenCalledOnce();
        expect(ask).not.toHaveBeenCalled();
        expect(f.events.filter(e => e === 'hidden-taken')).toHaveLength(1);
        expect(f.events).not.toContain('advance');
    });
});

/** A teammate's mirror standing on `at`: a remote peer's body on the grid. */
function teammateOn(grid: EntityGrid, at: GridPosition): void {
    grid.add({
        id: 'peer-bbb',
        speciesName: 'Pikachu',
        position: { ...at },
        stats: createEntityStats('Pikachu', 10),
        moves: ['Thunder Shock'],
        statuses: [],
        isPlayer: false,
        isAlly: true,
        isRemotePeer: true,
    } as never);
}

describe('offerStairs — from beside the exit, a teammate on it (ticket stairs-prompt-party)', () => {
    const BESIDE: GridPosition = { x: STAIRS.x - 1, y: STAIRS.y };

    it('asks the same question from the next tile, and Proceed leaves by that staircase', async () => {
        const f = fixture({ at: BESIDE, party: true });
        teammateOn(f.grid, STAIRS);
        const ask = f.answerStairs(true);
        await f.atPrompt();

        expect(f.engine.stairsOfferHere()).toBe('plain');
        expect(f.engine.stairsOffer()).toEqual({ kind: 'plain', at: STAIRS, beside: true });
        expect(await f.engine.offerStairs()).toBe(true);
        await f.running();

        expect(ask).toHaveBeenCalledOnce();
        expect(f.events.filter(e => e === 'advance')).toHaveLength(1);
        // The leader never moved: the stairs wait starts where they stand.
        expect(f.leader.position).toEqual(BESIDE);
        expect(f.turns()).toBe(0);
        expect(f.committed).toEqual([{ type: 'wait' }]);
    });

    it('Cancel from beside costs nothing, as on the stairs', async () => {
        const f = fixture({ at: BESIDE, party: true });
        teammateOn(f.grid, STAIRS);
        const ask = f.answerStairs(false);
        await f.atPrompt();

        expect(await f.engine.offerStairs()).toBe(false);
        expect(ask).toHaveBeenCalledOnce();
        expect(f.events).not.toContain('advance');
        expect(f.events).toContain('log:dungeon.log.stairs.stayed');
        expect(f.promptOpen()).toBe(true);
        expect(f.turns()).toBe(0);
    });

    it('a job still open asks "leave anyway?" from beside too', async () => {
        const f = fixture({ at: BESIDE, party: true });
        teammateOn(f.grid, STAIRS);
        f.engine.floorMissionPending = () => true;
        const leaveMission = vi.fn(async () => true);
        f.engine.onLeaveUnfinishedMission = leaveMission;
        await f.atPrompt();

        expect(await f.engine.offerStairs()).toBe(true);
        await f.running();
        expect(leaveMission).toHaveBeenCalledOnce();
        expect(f.events.filter(e => e === 'advance')).toHaveLength(1);
    });

    it('nobody on the exit, or anybody but a teammate on it: nothing to ask from beside', async () => {
        const empty = fixture({ at: BESIDE });
        empty.answerStairs(true);
        await empty.atPrompt();
        expect(empty.engine.stairsOffer()).toBeNull();
        expect(await empty.engine.offerStairs()).toBe(false);

        const foe = fixture({ at: BESIDE });
        foe.grid.add({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { ...STAIRS },
            stats: createEntityStats('Rattata', 5),
            moves: ['Tackle'],
            statuses: [],
            isPlayer: false,
            isAlly: false,
        } as never);
        foe.answerStairs(true);
        await foe.atPrompt();
        expect(foe.engine.stairsOffer()).toBeNull();
        expect(await foe.engine.offerStairs()).toBe(false);
    });

    it('two tiles away: nothing to ask', async () => {
        const f = fixture({ at: { x: STAIRS.x - 2, y: STAIRS.y }, party: true });
        teammateOn(f.grid, STAIRS);
        await f.atPrompt();
        expect(f.engine.stairsOffer()).toBeNull();
    });

    it('never a detour from beside: a teammate on a hidden staircase asks nothing', async () => {
        const f = fixture({ at: { x: HIDDEN_STAIRS.x - 1, y: HIDDEN_STAIRS.y }, party: true });
        f.state.revealHiddenStairs(HIDDEN_STAIRS.x, HIDDEN_STAIRS.y);
        teammateOn(f.grid, HIDDEN_STAIRS);
        await f.atPrompt();
        expect(f.engine.stairsOffer()).toBeNull();
    });
});

describe('offerStairs — a question the floor took away', () => {
    it('answered null (withdrawn): nothing leaves, nothing is said, and the prompt is still open', async () => {
        const f = fixture();
        f.engine.onConfirmStairs = vi.fn(async () => null);
        await f.atPrompt();

        expect(await f.engine.offerStairs()).toBe(false);
        expect(f.events).not.toContain('advance');
        expect(f.events).not.toContain('log:dungeon.log.stairs.stayed');
        expect(f.promptOpen()).toBe(true);
    });

    it('a Proceed that lands after the engine was halted (the floor torn down) leaves nothing', async () => {
        const f = fixture({ party: true });
        const answer = deferred<boolean>();
        f.answerStairs(answer);
        await f.atPrompt();

        const asking = f.engine.offerStairs();
        await f.flush();
        f.engine.halt();
        answer.resolve(true);

        expect(await asking).toBe(false);
        expect(f.events).not.toContain('advance');
        expect(f.events).not.toContain('log:dungeon.log.tile.stairs-found');
        expect(f.events).not.toContain('log:dungeon.log.stairs.stayed');
    });
});
