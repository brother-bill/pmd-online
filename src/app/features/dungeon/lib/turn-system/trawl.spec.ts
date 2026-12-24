import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { SeededModifierId } from '@singularity/pmd-contracts';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { AppEvents, EventBus } from '../../../../shared/events';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { EntityAction } from './entity-types';
import type { PlayerInput } from './player-input';
import { TurnEngine } from './turn-engine';

/**
 * Trawl, the Weekly Trial's omen (doc 95 §4), through the real turn loop: as
 * a floor begins, its lying items come to the leader, who keeps one. Input,
 * animation and the prompts are fake.
 */

const LEADER: GridPosition = { x: 4, y: 1 };
const ORAN: GridPosition = { x: 1, y: 1 };
const ROCKS: GridPosition = { x: 7, y: 2 };

interface Options {
    omen?: SeededModifierId | null;
    /** A Meowth stands beside the leader, empty-handed (Pickup). */
    meowth?: boolean;
    bagFull?: boolean;
}

function fixture({ omen = 'trawl', meowth = false, bagFull = false }: Options = {}) {
    const tiles = Array.from({ length: 9 }, () =>
        Array.from({ length: 4 }, (_, y) => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = y === 0 || y === 3 ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL;
            tile.room_index = 0;
            return tile;
        }),
    );
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    state.setItemAt(ORAN.x, ORAN.y, 'oran_berry');
    state.setItemAt(ROCKS.x, ROCKS.y, 'gravelerock', 4);

    const order: string[] = [];
    let turns = 0;
    let bag: { itemKey: string; count: number }[] = bagFull ? [{ itemKey: 'stick', count: 3 }] : [];
    const store = {
        dungeonActive: () => turns < 1,
        turnNumber: () => turns,
        advanceTurn: () => { turns++; },
        floorNumber: () => 1,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: () => null,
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
        addToInventory: (itemKey: string, count: number) => {
            if (bagFull && bag.length > 0) return false;
            bag = [...bag, { itemKey, count }];
            return true;
        },
        removeInventorySlot: (index: number) => {
            const slot = bag[index];
            bag = bag.filter((_, i) => i !== index);
            return slot ?? null;
        },
        looseCount: () => 0,
        unpaidItems: () => [],
        endReason: () => null,
    };
    const body = (id: string, species: string, position: GridPosition, isPlayer: boolean) => ({
        id, speciesName: species, position: { ...position }, direction: 'right' as const,
        stats: createEntityStats(species, 10), moves: ['Scratch'], isPlayer, isAlly: !isPlayer,
        statuses: [], heldItem: null as string | null, executeAction: () => Promise.resolve(),
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
    });
    const leader = {
        ...body('player', 'Treecko', LEADER, true),
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            order.push('leader-prompt');
            return Promise.resolve<EntityAction>({ type: 'wait' });
        },
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const ally = body('ally-1', 'Meowth', { x: 3, y: 1 }, false);
    const grid = new EntityGrid();
    grid.add(leader as never);
    if (meowth) grid.add(ally as never);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (_x: number, y: number) => ({ type: y === 1 || y === 2 ? 2 : 0, roomIndex: 0 }) } as never,
        leader as never,
        state,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    // Never resolves first: a prompt or a flight here always answers itself.
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs')
        .mockImplementation(() => new Promise(resolve => setTimeout(resolve, 0)));
    engine.setSeededModifier(omen);
    const inputs: PlayerInput[] = [];
    engine.onPlayerInput = input => { if (input.kind === 'choice') inputs.push(input); };
    engine.onTrawlGather = vi.fn(async () => { order.push('gather'); });
    /** Answer the pick with the item of this key, or null for none. */
    const keep = (itemKey: string | null) => {
        const pick = vi.fn<NonNullable<TurnEngine['onTrawlPick']>>(async items => {
            order.push('pick');
            return itemKey === null ? null : items.findIndex(item => item.itemKey === itemKey);
        });
        engine.onTrawlPick = pick;
        return pick;
    };
    const lying = () => state.getItemLocations();
    return { engine, state, store, order, inputs, keep, lying, ally, bag: () => bag };
}

describe('Trawl (doc 95 §4)', () => {
    it('gathers the floor, asks, bags the kept stack whole, and only then hands over the turn', async () => {
        const f = fixture();
        const pick = f.keep('gravelerock');
        const picked = vi.fn();
        EventBus.on(AppEvents.ITEM_PICKED_UP, picked);
        await f.engine.run();

        const offer = [
            { ...ORAN, itemKey: 'oran_berry', count: 1 },
            { ...ROCKS, itemKey: 'gravelerock', count: 4 },
        ];
        expect(f.engine.onTrawlGather).toHaveBeenCalledWith(offer, LEADER);
        expect(pick).toHaveBeenCalledExactlyOnceWith(offer);
        expect(f.order).toEqual(['gather', 'pick', 'log:dungeon.log.trawl.kept', 'leader-prompt']);
        expect(f.bag()).toEqual([{ itemKey: 'gravelerock', count: 4 }]);
        expect(f.lying()).toEqual([]);
        expect(picked).toHaveBeenCalledExactlyOnceWith({ ...LEADER, itemKey: 'gravelerock', count: 4 });
        expect(f.inputs).toEqual([{ kind: 'choice', prompt: 'trawl', keep: 'gravelerock' }]);
    });

    it('keeps none: the bag is as it was, every item is gone, and the log hears it', async () => {
        const f = fixture();
        f.keep(null);
        await f.engine.run();
        expect(f.bag()).toEqual([]);
        expect(f.lying()).toEqual([]);
        expect(f.order).toContain('log:dungeon.log.trawl.kept-none');
        expect(f.inputs).toEqual([{ kind: 'choice', prompt: 'trawl', keep: null }]);
    });

    it('offers what a Pickup ally left: its find is its own', async () => {
        const f = fixture({ meowth: true });
        const pick = f.keep(null);
        await f.engine.run();
        expect(f.ally.heldItem).toBe('oran_berry');
        expect(pick.mock.calls[0][0].map(item => item.itemKey)).toEqual(['gravelerock']);
    });

    it('a full bag goes to the swap prompt: the dropped stack lies at the leader\'s feet', async () => {
        const f = fixture({ bagFull: true });
        f.keep('oran_berry');
        f.engine.onFullBagPrompt = vi.fn(async () => 0);
        await f.engine.run();
        expect(f.engine.onFullBagPrompt).toHaveBeenCalledExactlyOnceWith('oran_berry', 'trawl');
        expect(f.bag()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
        expect(f.lying()).toEqual([{ ...LEADER, itemKey: 'stick', count: 3 }]);
        expect(f.inputs).toEqual([
            { kind: 'choice', prompt: 'trawl', keep: 'oran_berry' },
            { kind: 'choice', prompt: 'full-bag', drop: 0 },
        ]);
    });

    it('a full bag left as it is: the kept item waits at the leader\'s feet, and the log says so', async () => {
        const f = fixture({ bagFull: true });
        f.keep('oran_berry');
        f.engine.onFullBagPrompt = async () => null;
        await f.engine.run();
        expect(f.bag()).toEqual([{ itemKey: 'stick', count: 3 }]);
        expect(f.lying()).toEqual([{ ...LEADER, itemKey: 'oran_berry', count: 1 }]);
        expect(f.order).toContain('log:dungeon.log.trawl.left-full');
    });

    it('never lands the kept item on a Poké pile already under the leader', async () => {
        const f = fixture({ bagFull: true });
        f.state.setItemAt(LEADER.x, LEADER.y, POKE_MONEY_ITEM_ID, 50);
        f.keep('oran_berry');
        f.engine.onFullBagPrompt = async () => null;
        await f.engine.run();
        expect(f.state.getTileStateAt(LEADER.x, LEADER.y)?.hasItem).toMatchObject({ itemKey: POKE_MONEY_ITEM_ID, count: 50 });
        expect(f.lying().map(item => item.itemKey).sort()).toEqual(['oran_berry', POKE_MONEY_ITEM_ID].sort());
    });

    it.each<[string, (f: ReturnType<typeof fixture>) => void, Options]>([
        ['a run with no omen', () => undefined, { omen: null }],
        ['the other omen', () => undefined, { omen: 'hallucination' }],
        ['a floor already in play (a leader switch)', f => f.engine.continueFloor(), {}],
    ])('does nothing on %s', async (_name, arrange, options) => {
        const f = fixture(options);
        const pick = f.keep('oran_berry');
        arrange(f);
        await f.engine.run();
        expect(pick).not.toHaveBeenCalled();
        expect(f.lying()).toHaveLength(2);
    });

    it('asks nothing on a floor with nothing lying on it', async () => {
        const f = fixture();
        f.state.clearFloorItems();
        const pick = f.keep(null);
        await f.engine.run();
        expect(pick).not.toHaveBeenCalled();
        expect(f.engine.onTrawlGather).not.toHaveBeenCalled();
        expect(f.inputs).toEqual([]);
    });

    it('gives nothing and records nothing when the floor ends under the prompt', async () => {
        const f = fixture();
        f.engine.onTrawlPick = async () => {
            f.engine.halt();
            return 0;
        };
        await f.engine.run();
        expect(f.bag()).toEqual([]);
        expect(f.inputs).toEqual([]);
        expect(f.order).not.toContain('leader-prompt');
    });

    it('spends no gameplay draw: the next one is the same with the omen or without', async () => {
        const drawAfter = async (omen: SeededModifierId | null) => {
            seedGameplayRng(95);
            const f = fixture({ omen });
            f.keep('oran_berry');
            await f.engine.run();
            return randInt(1_000_000_000);
        };
        expect(await drawAfter('trawl')).toBe(await drawAfter(null));
    });
});

describe('a question that waits for the floor (`onFloorReady`)', () => {
    it('comes once the HUD has the floor, and the leader is not prompted before it is answered', async () => {
        const f = fixture({ omen: null });
        let answer = (): void => undefined;
        const ready = vi.fn(() => {
            f.order.push('question');
            return new Promise<void>(resolve => { answer = resolve; });
        });
        f.engine.onFloorReady = ready;
        const run = f.engine.run();
        await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(f.store.syncEntities).toHaveBeenCalled();
        expect(f.order).not.toContain('leader-prompt');
        answer();
        await run;
        expect(f.order.indexOf('leader-prompt')).toBeGreaterThan(f.order.indexOf('question'));
        expect(ready).toHaveBeenCalledOnce();
    });
});
