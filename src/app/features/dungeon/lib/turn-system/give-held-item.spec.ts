import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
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

/**
 * Give (doc 06 §3.5): the ground menu's per-item Give submits a `giveItem`
 * action, and the engine commits the equip on the player's turn — the held
 * stat bonus goes on and the item leaves the bag for the held slot.
 *
 * Driven through the REAL run loop and the REAL run store: the action is
 * what `waitForAction` answers, exactly as `DungeonActionService` would hand
 * it over, so the dispatch branch is exercised and not just the helper. The
 * menu half (Items → Power Band → Give → "(you)" submits this action) is
 * pinned in `dungeon-ground-menu-bag.spec.ts`.
 *
 * This replaced `e2e/tests/dungeon-give.spec.ts`.
 */
function fixture(
    actions: EntityAction[],
    species = 'Charmander',
    opts: { bagCap?: number; allyHeld?: string } = {},
) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(opts.bagCap ?? 16);

    const player = {
        id: 'player',
        speciesName: species,
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats(species, 10),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        heldItem: null as string | null,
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
    // A teammate to give to, when the test names what it holds.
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
    if (opts.allyHeld !== undefined) grid.add(ally as unknown as DungeonEntity);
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

describe('giving a held item in a dungeon (doc 06 §3.5)', () => {
    it('bag → Give → (you) equips the Power Band and buffs attack', async () => {
        const given: unknown[] = [];
        const onGiven = (data: unknown) => void given.push(data);
        EventBus.on(AppEvents.ITEM_GIVEN, onGiven);

        const { engine, store, player } = fixture([
            { type: 'giveItem', itemKey: 'power_band', targetId: 'player' },
        ]);
        store.addToInventory('power_band', 1);
        const atkBefore = player.stats.atk;

        try {
            await engine.run();
        } finally {
            EventBus.off(AppEvents.ITEM_GIVEN, onGiven);
        }

        expect(player.heldItem).toBe('power_band');
        expect(player.stats.atk).toBe(atkBefore + 10); // Power Band held bonus
        // Moved from the bag to the held slot, not copied
        expect(store.inventory().some(i => i.itemKey === 'power_band')).toBe(false);
        // …and the store snapshot the HUD reads agrees with the entity
        expect(store.playerEntity()?.heldItem).toBe('power_band');
        // The scene persists the equip to the roster off this event
        expect(given).toEqual([
            { targetId: 'player', itemKey: 'power_band', returnedItemKey: null },
        ]);
    });

    it('gives the copy the bag pick named, and leaves the pick spent (player report 2026-12-17)', async () => {
        const { engine, store, player } = fixture([
            { type: 'giveItem', itemKey: 'power_band', targetId: 'player', bagIndex: 0 },
        ]);
        store.addToInventory('power_band', 1);
        store.addToInventory('apple', 1);
        store.addToInventory('power_band', 1);

        await engine.run();

        expect(player.heldItem).toBe('power_band');
        // The FIRST band went, as picked; with no pick the later one would have
        expect(store.inventory()).toEqual([
            { itemKey: 'apple', count: 1 },
            { itemKey: 'power_band', count: 1 },
        ]);
        expect(store.peekChosenStack('power_band')).toBeUndefined();
    });

    /** Discord, 2026-12-04/06: holding a Mega Stone did nothing and nothing said why. */
    describe('a Mega Stone given says where Mega Evolution is', () => {
        async function giveStone(species: string, stone: string) {
            const { engine, store } = fixture([{ type: 'giveItem', itemKey: stone, targetId: 'player' }], species);
            store.addToInventory(stone, 1);
            await engine.run();
            return store.messages().map(line => line.key);
        }

        it('to a leader it fits: the floor hint\'s words, pointing at the menu row', async () => {
            const keys = await giveStone('Sceptile', 'sceptilite');
            expect(keys).toContain('dungeon.log.item.gave-held');
            expect(keys.indexOf('dungeon.log.floor.mega-ready')).toBeGreaterThan(keys.indexOf('dungeon.log.item.gave-held'));
        });

        it('to another species: whose stone it is', async () => {
            const keys = await giveStone('Charmander', 'sceptilite');
            expect(keys).toContain('dungeon.log.floor.mega-wrong-stone');
            expect(keys).not.toContain('dungeon.log.floor.mega-ready');
        });

        it('nothing more for an item that is not a stone', async () => {
            const keys = await giveStone('Charmander', 'power_band');
            expect(keys.filter(key => key.includes('mega'))).toEqual([]);
        });
    });

    /**
     * The Egg is walked in the bag (doc 91 §2.2, §8): an Egg given to hold
     * or thrown onto the floor would not leave the dungeon in the bag, and
     * an Egg not carried out is lost. Both are refused in words.
     */
    describe('the Egg stays in the bag', () => {
        for (const action of [
            { type: 'giveItem', itemKey: 'egg', targetId: 'player' },
            { type: 'throwItem', itemKey: 'egg' },
        ] as EntityAction[]) {
            it(`${action.type} keeps it`, async () => {
                const { engine, store, player } = fixture([action]);
                store.addToInventory('egg', 1);
                await engine.run();
                expect(player.heldItem).toBeNull();
                expect(store.inventory().filter(slot => slot.itemKey === 'egg')).toEqual([
                    expect.objectContaining({ itemKey: 'egg', count: 1 }),
                ]);
                expect(store.messages().map(line => line.key)).toContain('dungeon.log.egg.kept');
            });
        }
    });

    /** An exclusive item works from the bag (doc 88 §3): never held, never thrown. */
    describe('an exclusive item stays in the bag', () => {
        for (const action of [
            { type: 'giveItem', itemKey: 'grass_silk', targetId: 'player' },
            { type: 'throwItem', itemKey: 'grass_silk' },
        ] as EntityAction[]) {
            it(`${action.type} keeps it`, async () => {
                const { engine, store, player } = fixture([action]);
                store.addToInventory('grass_silk', 1);
                await engine.run();
                expect(player.heldItem).toBeNull();
                expect(store.inventory().filter(slot => slot.itemKey === 'grass_silk')).toEqual([
                    expect.objectContaining({ itemKey: 'grass_silk', count: 1 }),
                ]);
                expect(store.messages().map(line => line.key)).toContain('dungeon.log.item.exclusive');
            });
        }
    });

    /**
     * Discord, 2026-12-13: a full bag, one Apple off a stack given to a
     * teammate holding the only Farsight Specs. One off a stack frees no
     * slot, so the Specs had nowhere to go and vanished.
     */
    describe('a swap into a full bag', () => {
        const BAG_CAP = 4;

        /** The bag at its cap: the given item's pile plus fillers. */
        function fillBag(store: InstanceType<typeof DungeonTurnStore>, given: string, count: number) {
            store.addToInventory(given, count);
            for (const filler of ['power_band', 'joy_ribbon', 'oran_berry', 'gravelerock']) {
                if (store.inventorySlots() >= BAG_CAP) break;
                store.addToInventory(filler, 1);
            }
            expect(store.inventorySlots()).toBe(BAG_CAP);
        }

        function countOf(store: InstanceType<typeof DungeonTurnStore>, itemKey: string): number {
            return store.inventory().reduce((n, i) => (i.itemKey === itemKey ? n + i.count : n), 0);
        }

        it('one of a 5-stack is refused, and nothing is lost', async () => {
            const { engine, store, ally } = fixture(
                [{ type: 'giveItem', itemKey: 'apple_red', targetId: 'ally-1' }],
                'Charmander',
                { bagCap: BAG_CAP, allyHeld: 'farsight_specs' },
            );
            fillBag(store, 'apple_red', 5);
            const bagBefore = store.inventory();
            const given: unknown[] = [];
            const onGiven = (data: unknown) => void given.push(data);
            EventBus.on(AppEvents.ITEM_GIVEN, onGiven);
            try {
                await engine.run();
            } finally {
                EventBus.off(AppEvents.ITEM_GIVEN, onGiven);
            }

            expect(ally.heldItem).toBe('farsight_specs');
            expect(store.inventory()).toEqual(bagBefore);
            expect(countOf(store, 'apple_red')).toBe(5);
            expect(given).toEqual([]);
            expect(store.messages()).toContainEqual(
                expect.objectContaining({
                    key: 'dungeon.log.item.give-bag-full',
                    params: expect.objectContaining({
                        item: 'Apple',
                        held: 'Farsight Specs',
                        used: BAG_CAP,
                        max: BAG_CAP,
                    }),
                }),
            );
        });

        it('a single still swaps: its slot is what the held item comes back into', async () => {
            const { engine, store, ally } = fixture(
                [{ type: 'giveItem', itemKey: 'apple_red', targetId: 'ally-1' }],
                'Charmander',
                { bagCap: BAG_CAP, allyHeld: 'farsight_specs' },
            );
            fillBag(store, 'apple_red', 1);
            await engine.run();

            expect(ally.heldItem).toBe('apple_red');
            expect(countOf(store, 'apple_red')).toBe(0);
            expect(countOf(store, 'farsight_specs')).toBe(1);
            expect(store.inventorySlots()).toBe(BAG_CAP);
            expect(store.messages().map(line => line.key)).toContain('dungeon.log.item.traded-held');
        });

        it('one off a stack still swaps when the held item tops up a stack it already has', async () => {
            const { engine, store, ally } = fixture(
                [{ type: 'giveItem', itemKey: 'apple_red', targetId: 'ally-1' }],
                'Charmander',
                { bagCap: BAG_CAP, allyHeld: 'oran_berry' },
            );
            fillBag(store, 'apple_red', 5);
            expect(countOf(store, 'oran_berry')).toBe(1);
            await engine.run();

            expect(ally.heldItem).toBe('apple_red');
            expect(countOf(store, 'apple_red')).toBe(4);
            expect(countOf(store, 'oran_berry')).toBe(2);
        });
    });
});
