import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { SEALED_KEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { DungeonStateManager } from '../dungeon-state';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { EventBus } from '../../../../shared/events/event-bus';
import { entityRef } from '../../../../shared/lib/log-line/log-line';
import { AppEvents } from '../../../../shared/events/event-types';
import type { EntityAction } from './entity-types';
import type { PlayerInput } from './player-input';
import { randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Stepping onto the stairs (#5511, part 1): whatever lies on them is picked
 * up FIRST, and then the floor's exit asks "Proceed / Cancel" (EoS) instead
 * of leaving at once. Driven through the real run loop, at both places a
 * leader's step lands: the turn's own move and a speed sub-round's. Only
 * input, animation and the dialogs are fake.
 */

const REAL_STAIRS: GridPosition = { x: 3, y: 1 };
const HIDDEN_STAIRS: GridPosition = { x: 6, y: 1 };
const SEALED_STAIRS: GridPosition = { x: 9, y: 1 };
const APPLE = 'apple';

/** A 12×3 corridor: the floor's exit, a hidden staircase and a sealed one. */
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
    for (const { x, y } of [REAL_STAIRS, HIDDEN_STAIRS]) {
        tiles[x][y].spawn_or_visibility_flags.f_stairs = true;
        tiles[x][y].terrain_flags.f_stairs = true;
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY, HIDDEN_STAIRS);
    state.sealStairsAt(SEALED_STAIRS.x, SEALED_STAIRS.y);
    return state;
}

interface FixtureOptions {
    /** The staircase the leader steps onto, from the tile to its left. */
    target?: GridPosition;
    /** Step in a speed sub-round (travel speed 2) instead of the turn's move. */
    speed?: boolean;
    /** Every bag add is refused until the full-bag swap frees a slot. */
    bagFull?: boolean;
    /** Unpaid wares in hand: leaving with them is the theft. */
    unpaid?: boolean;
    /** Keys in the bag, for the sealed staircase. */
    keys?: number;
    /**
     * A party floor in round mode: each committed action is mirrored (the
     * scene's `onPlayerActionCommitted`), and the first one ends the run.
     */
    party?: boolean;
}

function fixture(opts: FixtureOptions = {}) {
    const target = opts.target ?? REAL_STAIRS;
    const state = makeState();
    const order: string[] = [];
    let turns = 0;
    let bag: { itemKey: string; count: number }[] = opts.bagFull ? [{ itemKey: 'stick', count: 3 }] : [];
    let bagFull = !!opts.bagFull;
    let keys = opts.keys ?? 0;
    let active = true;
    const store = {
        dungeonActive: () => active && turns < 1,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        floorNumber: () => 4,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => bag,
        inventorySlots: () => bag.length,
        bagCap: () => 1,
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        terrainData: () => null,
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn((key: string) => void order.push(`log:${key}`)),
        showFloorBanner: vi.fn(),
        addToInventory: vi.fn((itemKey: string, count: number) => {
            if (bagFull) return false;
            bag = [...bag, { itemKey, count }];
            return true;
        }),
        removeInventorySlot: vi.fn((index: number) => {
            const slot = bag[index];
            if (!slot) return null;
            bag = bag.filter((_, i) => i !== index);
            bagFull = false;
            return slot;
        }),
        looseCount: (itemKey: string) => (itemKey === SEALED_KEY_ITEM_ID ? keys : 0),
        removeFromInventory: vi.fn((itemKey: string, count = 1) => {
            if (itemKey !== SEALED_KEY_ITEM_ID) return 0;
            const taken = Math.min(count, keys);
            keys -= taken;
            return taken;
        }),
        unpaidItems: () => (opts.unpaid ? [{ itemKey: 'oran_berry' }] : []),
        commitShopTheft: vi.fn(() => {
            order.push('theft');
            return 100;
        }),
        earnRunMoney: vi.fn(),
        endReason: () => null,
    };
    // The wares are held on the carpet the stairs stand on (the only way a
    // theft reaches the stairs: stepping OFF the carpet opens the sheet).
    if (opts.unpaid) vi.spyOn(state, 'isShopTileAt').mockReturnValue(true);

    const from = { x: target.x - 1, y: target.y };
    const step: EntityAction = { type: 'move', direction: 'right', targetPosition: { ...target } };
    let prompts = 0;
    const leader = {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { ...from },
        direction: 'right' as const,
        stats: createEntityStats('Piplup', 10),
        moves: ['Pound'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            // The step is the turn's first action, every later one a wait.
            // At travel speed 2 that first prompt IS the speed sub-round
            // (#5790: a full action there, down the same player phase).
            prompts++;
            return Promise.resolve<EntityAction>(prompts === 1 ? step : { type: 'wait' });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    if (opts.speed) leader.stats.travelSpeed = 2;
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
    const committed: EntityAction[] = [];
    if (opts.party) {
        engine.mpRoundMode = () => true;
        engine.onPlayerActionCommitted = action => {
            committed.push(action);
            active = false;
        };
    }

    /** Run the loop, collecting the floor-leaving events in `order`. */
    async function run(): Promise<void> {
        const advanced = (payload: { floor: number }) => void order.push(`advance:${payload.floor}`);
        const hidden = () => void order.push('hidden-taken');
        const sealed = () => void order.push('sealed-taken');
        const picked = (payload: { itemKey: string }) => void order.push(`picked:${payload.itemKey}`);
        EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
        EventBus.on(AppEvents.HIDDEN_STAIRS_TAKEN, hidden);
        EventBus.on(AppEvents.SEALED_STAIRS_TAKEN, sealed);
        EventBus.on(AppEvents.ITEM_PICKED_UP, picked);
        try {
            await engine.run();
        } finally {
            EventBus.off(AppEvents.FLOOR_ADVANCED, advanced);
            EventBus.off(AppEvents.HIDDEN_STAIRS_TAKEN, hidden);
            EventBus.off(AppEvents.SEALED_STAIRS_TAKEN, sealed);
            EventBus.off(AppEvents.ITEM_PICKED_UP, picked);
        }
    }

    /** Answer the stairs prompt, recording that it was asked. */
    function answerStairs(answer: boolean | null | Promise<boolean | null>) {
        engine.onConfirmStairs = vi.fn(async () => {
            order.push('stairs-prompt');
            return answer;
        });
        return engine.onConfirmStairs;
    }

    return {
        engine, state, store, leader, order, committed, run, answerStairs,
        turns: () => turns, bag: () => bag, prompts: () => prompts,
    };
}

const SITES = [
    { name: 'the turn’s own step', speed: false },
    { name: 'a speed sub-round step', speed: true },
];

for (const site of SITES) {
    describe(`stairs offer — ${site.name}`, () => {
        it('takes the item on the stairs, THEN asks', async () => {
            const f = fixture({ speed: site.speed });
            f.state.setItemAt(REAL_STAIRS.x, REAL_STAIRS.y, APPLE, 1);
            f.answerStairs(true);

            await f.run();

            expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
            expect(f.state.getTileStateAt(REAL_STAIRS.x, REAL_STAIRS.y)?.hasItem?.pickedUp).toBe(true);
            expect(f.order.filter(e => !e.startsWith('log:'))).toEqual([
                `picked:${APPLE}`,
                'stairs-prompt',
                'advance:5',
            ]);
        });

        it('a full bag on the stairs: the swap prompt, then the stairs prompt', async () => {
            const f = fixture({ speed: site.speed, bagFull: true });
            f.state.setItemAt(REAL_STAIRS.x, REAL_STAIRS.y, APPLE, 1);
            f.engine.onFullBagPrompt = vi.fn(async () => {
                f.order.push('swap-prompt');
                return 0;
            });
            f.answerStairs(false);

            await f.run();

            expect(f.order.filter(e => e.endsWith('-prompt'))).toEqual(['swap-prompt', 'stairs-prompt']);
            // The swap went through: the apple in the bag, the stick on the stairs.
            expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
            expect(f.state.getTileStateAt(REAL_STAIRS.x, REAL_STAIRS.y)?.hasItem).toMatchObject({
                itemKey: 'stick',
                pickedUp: false,
            });
        });

        it('Cancel: no FLOOR_ADVANCED, no theft, the turn spent and the leader on the stairs', async () => {
            const f = fixture({ speed: site.speed, unpaid: true });
            const prompt = f.answerStairs(false);

            await f.run();

            expect(prompt).toHaveBeenCalledOnce();
            expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
            expect(f.order).not.toContain('theft');
            expect(f.store.commitShopTheft).not.toHaveBeenCalled();
            expect(f.order).toContain('log:dungeon.log.stairs.stayed');
            expect(f.order).not.toContain('log:dungeon.log.tile.stairs-found');
            expect(f.turns(), 'the step spent the turn and the round ran out').toBe(1);
            // At double speed the step was the sub-round's: the normal round still asked.
            expect(f.prompts()).toBe(site.speed ? 2 : 1);
            expect(f.leader.position).toEqual(REAL_STAIRS);
        });

        it('Proceed: the theft is committed, then FLOOR_ADVANCED', async () => {
            const f = fixture({ speed: site.speed, unpaid: true });
            f.answerStairs(true);

            await f.run();

            expect(f.store.commitShopTheft).toHaveBeenCalledOnce();
            const theft = f.order.indexOf('theft');
            const advance = f.order.indexOf('advance:5');
            expect(theft).toBeGreaterThanOrEqual(0);
            expect(advance).toBeGreaterThan(theft);
            expect(f.order).toContain('log:dungeon.log.tile.stairs-found');
            expect(f.order).not.toContain('log:dungeon.log.stairs.stayed');
        });

        it('a job still open asks ONE question: "leave anyway?", never Proceed / Cancel too', async () => {
            const f = fixture({ speed: site.speed });
            const stairs = f.answerStairs(true);
            f.engine.floorMissionPending = () => true;
            const leaveMission = vi.fn(async () => false);
            f.engine.onLeaveUnfinishedMission = leaveMission;

            await f.run();

            expect(leaveMission).toHaveBeenCalledOnce();
            expect(stairs).not.toHaveBeenCalled();
            expect(f.order).toContain('log:dungeon.log.stairs.mission-stayed');
            expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
        });

        it('the quest item on the stairs, picked up there, closes the job before the exit asks', async () => {
            const f = fixture({ speed: site.speed });
            f.state.setItemAt(REAL_STAIRS.x, REAL_STAIRS.y, APPLE, 1);
            let pending = true;
            // The scene's ITEM_PICKED_UP listener records the find at once.
            const found = () => {
                pending = false;
            };
            EventBus.on(AppEvents.ITEM_PICKED_UP, found);
            f.engine.floorMissionPending = () => pending;
            const leaveMission = vi.fn(async () => false);
            f.engine.onLeaveUnfinishedMission = leaveMission;
            const stairs = f.answerStairs(true);
            try {
                await f.run();
            } finally {
                EventBus.off(AppEvents.ITEM_PICKED_UP, found);
            }

            expect(leaveMission).not.toHaveBeenCalled();
            expect(stairs).toHaveBeenCalledOnce();
        });

        it('a hidden staircase with an item: the item is taken, and the offer is the detour as before', async () => {
            const f = fixture({ speed: site.speed, target: HIDDEN_STAIRS });
            f.state.setItemAt(HIDDEN_STAIRS.x, HIDDEN_STAIRS.y, APPLE, 1);
            const stairs = f.answerStairs(true);
            const hidden = vi.fn(async () => true);
            f.engine.onHiddenStairs = hidden;

            await f.run();

            expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
            expect(hidden).toHaveBeenCalledOnce();
            expect(stairs).not.toHaveBeenCalled();
            expect(f.state.getStairLocations().find(s => s.hidden)?.seen).toBe(true);
            expect(f.order.filter(e => !e.startsWith('log:'))).toEqual([`picked:${APPLE}`, 'hidden-taken']);
        });

        it('a sealed staircase with an item and a Key: the item is taken, then the Key offer', async () => {
            const f = fixture({ speed: site.speed, target: SEALED_STAIRS, keys: 1 });
            f.state.setItemAt(SEALED_STAIRS.x, SEALED_STAIRS.y, APPLE, 1);
            const stairs = f.answerStairs(true);
            const sealed = vi.fn(async () => true);
            f.engine.onSealedStairs = sealed;

            await f.run();

            expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
            expect(sealed).toHaveBeenCalledOnce();
            expect(stairs).not.toHaveBeenCalled();
            expect(f.store.removeFromInventory).toHaveBeenCalledWith(SEALED_KEY_ITEM_ID, 1);
            expect(f.order.filter(e => !e.startsWith('log:'))).toEqual([`picked:${APPLE}`, 'sealed-taken']);
        });

        it('a sealed staircase with an item and NO Key: the item is still taken, and the seal says so', async () => {
            const f = fixture({ speed: site.speed, target: SEALED_STAIRS });
            f.state.setItemAt(SEALED_STAIRS.x, SEALED_STAIRS.y, APPLE, 1);
            const stairs = f.answerStairs(true);
            const sealed = vi.fn(async () => true);
            f.engine.onSealedStairs = sealed;

            await f.run();

            expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
            expect(sealed).not.toHaveBeenCalled();
            expect(stairs).not.toHaveBeenCalled();
            expect(f.order).toContain('log:dungeon.log.tile.stairs-sealed');
            expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
        });

        it('a withdrawn question (answered null): nothing leaves and nothing is said', async () => {
            const f = fixture({ speed: site.speed, unpaid: true });
            f.answerStairs(null);

            await f.run();

            expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
            expect(f.order).not.toContain('log:dungeon.log.stairs.stayed');
            expect(f.store.commitShopTheft).not.toHaveBeenCalled();
        });

        it('a Proceed that lands after the engine was halted (the floor torn down while asking) leaves nothing', async () => {
            const f = fixture({ speed: site.speed, unpaid: true });
            let answer!: (value: boolean) => void;
            f.answerStairs(new Promise<boolean>(yes => (answer = yes)));

            const running = f.run();
            for (let i = 0; i < 50 && !f.order.includes('stairs-prompt'); i++) await Promise.resolve();
            expect(f.order).toContain('stairs-prompt');
            f.engine.halt();
            answer(true);
            await running;

            expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
            expect(f.order).not.toContain('log:dungeon.log.stairs.stayed');
            expect(f.order).not.toContain('log:dungeon.log.tile.stairs-found');
            expect(f.store.commitShopTheft).not.toHaveBeenCalled();
            expect(f.turns(), 'the step of a floor that is gone ends nothing').toBe(0);
        });

        it('no hook wired: the stairs leave at once, as before the prompt', async () => {
            const f = fixture({ speed: site.speed, unpaid: true });

            await f.run();

            expect(f.order).toContain('advance:5');
            expect(f.store.commitShopTheft).toHaveBeenCalledOnce();
        });
    });
}

describe('stairs offer — the debug pickup', () => {
    it('debugTakeFloorItem takes the item off the stairs and never leaves', async () => {
        const f = fixture();
        f.leader.position = { ...REAL_STAIRS };
        f.state.setItemAt(REAL_STAIRS.x, REAL_STAIRS.y, APPLE, 1);
        const stairs = f.answerStairs(true);
        const advanced = vi.fn();
        EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
        try {
            expect(f.engine.debugTakeFloorItem()).toBe(APPLE);
        } finally {
            EventBus.off(AppEvents.FLOOR_ADVANCED, advanced);
        }
        expect(stairs).not.toHaveBeenCalled();
        expect(advanced).not.toHaveBeenCalled();
    });
});

/**
 * The co-op turn clock and an open stairs prompt (ticket stairs-prompt-party,
 * measured here). The engine awaits the question INSIDE the step that
 * reached the stairs, before that step is mirrored to the party. So while
 * the prompt is open this player has not acted: the round waits on them,
 * and only the floor host's turn clock (`BALANCE.coopTurnTimeoutMs`) moves
 * it on without them. The scene answers the prompt Cancel when that clock
 * runs out on us (`DungeonScene.onOwnTurnTimedOut`, `co-op-stairs-prompt.spec.ts`).
 */
describe('stairs offer — a party round and the open question', () => {
    it('the step is not on the wire while its question is open, and goes out once answered Cancel', async () => {
        const f = fixture({ party: true });
        let answer!: (value: boolean) => void;
        const prompt = f.answerStairs(new Promise<boolean>(yes => (answer = yes)));

        const running = f.run();
        for (let i = 0; i < 50 && !f.order.includes('stairs-prompt'); i++) await Promise.resolve();
        expect(prompt).toHaveBeenCalledOnce();
        for (let i = 0; i < 50; i++) await Promise.resolve();
        expect(f.committed, 'nothing mirrored: the round is still waiting on this player').toEqual([]);

        answer(false);
        await running;

        expect(f.committed).toEqual([{ type: 'move', direction: 'right', targetPosition: REAL_STAIRS }]);
        expect(f.order).toContain('log:dungeon.log.stairs.stayed');
        expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
    });

    it('halted while asking (the stairs vote resolved and the floor went): the step is never mirrored', async () => {
        const f = fixture({ party: true });
        let answer!: (value: boolean) => void;
        f.answerStairs(new Promise<boolean>(yes => (answer = yes)));

        const running = f.run();
        for (let i = 0; i < 50 && !f.order.includes('stairs-prompt'); i++) await Promise.resolve();
        f.engine.halt();
        answer(true);
        await running;

        expect(f.committed).toEqual([]);
        expect(f.order.some(e => e.startsWith('advance:'))).toBe(false);
    });
});

describe('onPlayerInput (doc 87 §5.3, SR-6): every command the engine accepts', () => {
    /** The full-bag swap and the stairs, answered: three commands, one of them the step. */
    async function played(listen: boolean): Promise<{ inputs: PlayerInput[]; order: string[]; draw: number }> {
        seedGameplayRng(87);
        const f = fixture({ bagFull: true });
        f.state.setItemAt(REAL_STAIRS.x, REAL_STAIRS.y, APPLE, 1);
        f.engine.onFullBagPrompt = vi.fn(async () => 0);
        f.answerStairs(false);
        const inputs: PlayerInput[] = [];
        if (listen) f.engine.onPlayerInput = input => void inputs.push(input);
        await f.run();
        return { inputs, order: f.order, draw: randInt(1_000_000_000) };
    }

    it('hears the leader\'s action, then each prompt\'s answer, in the order they were made', async () => {
        const { inputs } = await played(true);
        expect(inputs).toEqual([
            { kind: 'action', action: { type: 'move', direction: 'right', targetPosition: REAL_STAIRS } },
            { kind: 'choice', prompt: 'full-bag', drop: 0 },
            { kind: 'choice', prompt: 'stairs', answer: false },
        ]);
    });

    it('changes nothing: the same run and the same next draw with a listener or without', async () => {
        const heard = await played(true);
        const unheard = await played(false);
        expect(heard.order).toEqual(unheard.order);
        expect(heard.draw).toBe(unheard.draw);
    });

    /** A step onto a plain tile below a Secret Bazaar counter, with the keeper's sheet answered. */
    async function atTheCounter(answer: string | null | undefined): Promise<{ inputs: PlayerInput[]; stalls: string[] }> {
        const target = { x: 1, y: 1 };
        const f = fixture({ target });
        f.state.setBazaarStall(target.x, 0, { kind: 'wares', species: 'Ursaring' });
        const stalls: string[] = [];
        f.engine.onBazaarStall = vi.fn(async (kind: string) => {
            stalls.push(kind);
            return answer;
        });
        const inputs: PlayerInput[] = [];
        f.engine.onPlayerInput = input => void inputs.push(input);
        await f.run();
        return { inputs, stalls };
    }

    it('hears the Secret Bazaar keeper\'s sheet: the stall and the offer taken there', async () => {
        const { inputs, stalls } = await atTheCounter('buy:oran_berry');
        expect(stalls).toEqual(['wares']);
        expect(inputs).toEqual([
            { kind: 'action', action: { type: 'move', direction: 'right', targetPosition: { x: 1, y: 1 } } },
            { kind: 'choice', prompt: 'bazaar', stall: 'wares', offer: 'buy:oran_berry' },
        ]);
    });

    it('hears a stall left with nothing taken, and nothing when no sheet opened', async () => {
        expect((await atTheCounter(null)).inputs.at(-1)).toEqual({ kind: 'choice', prompt: 'bazaar', stall: 'wares', offer: null });
        const unopened = await atTheCounter(undefined);
        expect(unopened.stalls).toEqual(['wares']);
        expect(unopened.inputs.map(input => input.kind)).toEqual(['action']);
    });

    it('hears nothing for a prompt nobody wired (the engine\'s own default is no choice)', async () => {
        const f = fixture();
        const inputs: PlayerInput[] = [];
        f.engine.onPlayerInput = input => void inputs.push(input);
        await f.run();
        // Unwired stairs leave at once: the step is the only command.
        expect(inputs).toEqual([{ kind: 'action', action: { type: 'move', direction: 'right', targetPosition: REAL_STAIRS } }]);
    });
});

describe('shut stairs (a Pit mini boss, doc 103 §2.1)', () => {
    const GUARD = entityRef('foe', 'Dwebble');

    it.each([
        ['the exit', REAL_STAIRS, 'advance:5'],
        ['the hidden staircase', HIDDEN_STAIRS, 'hidden-taken'],
        ['the sealed staircase, Key in hand', SEALED_STAIRS, 'sealed-taken'],
    ])('%s asks nothing while the guard stands, and opens when it falls', async (_name, target, left) => {
        for (const guard of [GUARD, null]) {
            const f = fixture({ target, keys: 1 });
            f.engine.stairsGuard = () => guard;
            const asks = [f.answerStairs(true), vi.fn(async () => true), vi.fn(async () => true)];
            f.engine.onHiddenStairs = asks[1] as () => Promise<boolean>;
            f.engine.onSealedStairs = asks[2] as () => Promise<boolean>;
            await f.run();
            const asked = asks.reduce((sum, ask) => sum + vi.mocked(ask!).mock.calls.length, 0);
            if (guard) {
                expect(asked).toBe(0);
                expect(f.store.addMessage).toHaveBeenCalledWith('dungeon.log.stairs.shut', { name: GUARD });
                // The banner too: a phone on its side rests the log as an icon
                expect(f.store.showFloorBanner).toHaveBeenCalledExactlyOnceWith('dungeon.log.stairs.shut', { name: 'Dwebble' });
                expect(f.order).not.toContain(left);
                // The step was still a step, and no Key was spent
                expect(f.leader.position).toEqual(target);
                expect(f.turns()).toBe(1);
                expect(f.store.looseCount(SEALED_KEY_ITEM_ID)).toBe(1);
            } else {
                expect(asked).toBe(1);
                expect(f.store.showFloorBanner).not.toHaveBeenCalled();
                expect(f.order).toContain(left);
            }
        }
    });

    it('still lets the leader pick up what lies on them', async () => {
        const f = fixture();
        f.engine.stairsGuard = () => GUARD;
        f.state.setItemAt(REAL_STAIRS.x, REAL_STAIRS.y, APPLE, 1);
        await f.run();
        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
    });

    it('is never got past through a Pitfall a Random Trap turned out to be', () => {
        const f = fixture();
        const fall = () => (f.engine as unknown as { applyPitfall(body: unknown): boolean }).applyPitfall(f.leader);
        const advanced = vi.fn();
        EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
        try {
            f.engine.stairsGuard = () => GUARD;
            expect(fall()).toBe(false);
            expect(advanced).not.toHaveBeenCalled();
            expect(f.order).toContain('log:dungeon.log.trap.scrambled-out');
            f.engine.stairsGuard = () => null;
            expect(fall()).toBe(true);
            expect(advanced).toHaveBeenCalledOnce();
        } finally {
            EventBus.off(AppEvents.FLOOR_ADVANCED, advanced);
        }
    });
});
