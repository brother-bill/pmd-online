import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory (real emitter
// semantics — this spec asserts on emitted events).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { DungeonEntity, EntityAction } from './entity-types';
import { entityRef } from '../../../../shared/lib/log-line/log-line';

/**
 * Take (ticket #3111): a `takeItem` action lifts a party member's held item
 * back into the bag, the mirror of Give (`give-held-item.spec.ts`). The
 * owner gave an item by accident in a playtest (2026-10-27) and could not
 * get it back.
 *
 * Driven through the REAL run loop and the REAL run store, like the Give
 * spec: the action is what `waitForAction` answers, so the dispatch branch
 * runs, not just the helper. The rule itself is `held-item-take.spec.ts`.
 */
interface TakeEvent {
    targetId: string;
    itemKey: string;
}

function fixture(actions: EntityAction[], opts: { bagCap?: number; allyHeld?: string | null } = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(opts.bagCap ?? 16);

    const player = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Charmander', 10),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        heldItem: null as string | null,
        heldItemSticky: false as boolean | undefined,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        waitForAction: (): Promise<EntityAction> => {
            const next = actions.shift();
            // Out of scripted input: end the floor after this round
            if (!next) {
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            }
            return Promise.resolve(next);
        },
    };
    const grid = new EntityGrid();
    const ally = {
        id: 'ally-1',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 5, y: 5 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Thunder Shock'],
        isPlayer: false,
        isAlly: true,
        heldItem: opts.allyHeld ?? null,
        heldItemSticky: false as boolean | undefined,
        statuses: [] as { type: string; turnsLeft: number }[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
    grid.add(ally as unknown as DungeonEntity);
    const engine: TurnEngine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => null } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    // Scheduling is promise-driven; the frame yields and pacing delays are
    // presentation, not behaviour.
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame')
        .mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs')
        .mockResolvedValue();
    return { engine, store, player, ally };
}

/** Run the engine and collect every ITEM_TAKEN it raised. */
async function runCollecting(engine: TurnEngine): Promise<TakeEvent[]> {
    const taken: TakeEvent[] = [];
    const onTaken = (data: TakeEvent) => void taken.push(data);
    EventBus.on(AppEvents.ITEM_TAKEN, onTaken);
    try {
        await engine.run();
    } finally {
        EventBus.off(AppEvents.ITEM_TAKEN, onTaken);
    }
    return taken;
}

function count(store: InstanceType<typeof DungeonTurnStore>, itemKey: string): number {
    return store.inventory().reduce((n, i) => (i.itemKey === itemKey ? n + i.count : n), 0);
}

describe('taking a held item back in a dungeon (ticket #3111)', () => {
    it('takes the leader’s Power Band into the bag and takes its attack off', async () => {
        const { engine, store, player } = fixture([{ type: 'takeItem', targetId: 'player' }]);
        player.heldItem = 'power_band';
        player.stats.atk += 10; // what Give put on (Power Band held bonus)
        const atkBefore = player.stats.atk;

        const taken = await runCollecting(engine);

        expect(player.heldItem).toBeNull();
        expect(player.heldItemSticky).toBe(false);
        expect(player.stats.atk).toBe(atkBefore - 10);
        expect(count(store, 'power_band')).toBe(1);
        expect(store.playerEntity()?.heldItem).toBeFalsy();
        // An empty paw carries no recruit bonus
        expect(engine.leaderRecruitMods().itemBonus).toBe(0);
        expect(store.messages().some(m => m.key === 'dungeon.log.item.took-held')).toBe(true);
        // The scene persists the emptied slot to the roster off this event
        expect(taken).toEqual([{ targetId: 'player', itemKey: 'power_band' }]);
    });

    it('counts the leader’s Friend Bow once after taking it off and giving it back', async () => {
        // The recruit bonus used to be cached twice: once at floor start, once
        // on every Give. Start holding the bow, take it, give it back: the
        // roll must still see +10%, not +20%.
        const { engine, store, player } = fixture([
            { type: 'takeItem', targetId: 'player' },
            { type: 'giveItem', itemKey: 'friend_bow', targetId: 'player' },
        ]);
        player.heldItem = 'friend_bow';
        expect(engine.leaderRecruitMods().itemBonus).toBeCloseTo(0.1);

        await runCollecting(engine);

        expect(player.heldItem).toBe('friend_bow');
        expect(count(store, 'friend_bow')).toBe(0);
        expect(engine.leaderRecruitMods().itemBonus).toBeCloseTo(0.1);
    });

    it('drops the Friend Bow’s bonus the moment it is taken off', async () => {
        const { engine, player } = fixture([{ type: 'takeItem', targetId: 'player' }]);
        player.heldItem = 'friend_bow';

        await runCollecting(engine);

        expect(engine.leaderRecruitMods().itemBonus).toBe(0);
    });

    it('takes an ally’s item the same way', async () => {
        const { engine, store, ally } = fixture([{ type: 'takeItem', targetId: 'ally-1' }], {
            allyHeld: 'defense_scarf',
        });
        ally.stats.def += 10; // Defense Scarf held bonus
        const defBefore = ally.stats.def;

        const taken = await runCollecting(engine);

        expect(ally.heldItem).toBeNull();
        expect(ally.stats.def).toBe(defBefore - 10);
        expect(count(store, 'defense_scarf')).toBe(1);
        expect(taken).toEqual([{ targetId: 'ally-1', itemKey: 'defense_scarf' }]);
    });

    it('refuses into a full bag: the item stays held, nothing else moves', async () => {
        const { engine, store, player } = fixture([{ type: 'takeItem', targetId: 'player' }], { bagCap: 2 });
        store.addToInventory('special_band', 1);
        store.addToInventory('pierce_band', 1);
        player.heldItem = 'power_band';
        const statsBefore = { ...player.stats };
        const bagBefore = store.inventory();

        const taken = await runCollecting(engine);

        expect(player.heldItem).toBe('power_band');
        expect(player.stats.atk).toBe(statsBefore.atk);
        expect(store.inventory()).toEqual(bagBefore);
        expect(taken).toEqual([]);
        const refusal = store.messages().find(m => m.key === 'dungeon.log.item.take-bag-full');
        expect(refusal?.params).toEqual({ item: 'Power Band', name: entityRef('self', 'Charmander'), used: 2, max: 2 });
    });

    it('lets a stackable item merge into a full bag', async () => {
        const { engine, store, ally } = fixture([{ type: 'takeItem', targetId: 'ally-1' }], {
            bagCap: 2,
            allyHeld: 'oran_berry',
        });
        store.addToInventory('oran_berry', 3);
        store.addToInventory('special_band', 1);

        const taken = await runCollecting(engine);

        expect(ally.heldItem).toBeNull();
        expect(count(store, 'oran_berry')).toBe(4);
        expect(store.inventorySlots()).toBe(2);
        expect(taken).toEqual([{ targetId: 'ally-1', itemKey: 'oran_berry' }]);
    });

    it('refuses when nothing is held', async () => {
        const { engine, store } = fixture([{ type: 'takeItem', targetId: 'ally-1' }]);

        const taken = await runCollecting(engine);

        expect(taken).toEqual([]);
        expect(store.inventory()).toEqual([]);
        expect(store.messages().find(m => m.key === 'dungeon.log.item.take-nothing')?.params).toEqual({
            name: entityRef('ally', 'Pikachu'),
        });
    });

    it('spends the turn, like Give', async () => {
        const idle = fixture([]);
        await idle.engine.run();
        const turnsWithoutTake = idle.store.turnNumber();

        const { engine, store, player } = fixture([{ type: 'takeItem', targetId: 'player' }]);
        player.heldItem = 'power_band';
        await engine.run();

        expect(player.heldItem).toBeNull();
        expect(store.turnNumber()).toBe(turnsWithoutTake + 1);
    });
});
