import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TREASURE_HUNT_BOX_ID } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { DungeonStateManager } from '../dungeon-state';
import { applyBazaarOffer, bazaarSheet, type BazaarParty } from '../secret-bazaar';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { TrapEffectHandler } from './trap-effect-handler';
import { TurnEngine } from './turn-engine';

/**
 * A treasure hunt client's Deluxe Box has no way out of the bag while its job
 * is open (doc 05 §1), and the player's own Deluxe Box keeps all of them.
 * Each way runs the real engine, floor state and run store. Which boxes are a
 * client's is `TreasureHunts`' to say (`treasure-hunt.spec.ts`).
 *
 * A fusion tool has none either (doc 113 §14). The other items that give a
 * form go by hand as any held item does (owner 2027-01-01), and by nothing
 * else: the last two blocks here.
 */

const BOX = TREASURE_HUNT_BOX_ID;
const CARPET = { x: 1, y: 1 };
const OFF_CARPET = { x: 4, y: 4 };

function openFloor(): DungeonStateManager {
    const tiles = Array.from({ length: 8 }, (_, x) => Array.from({ length: 8 }, (_unused, y) => ({
        terrain_flags: {
            terrain_type: 1, f_in_monster_house: false, f_in_kecleon_shop: x === CARPET.x && y === CARPET.y,
        },
        spawn_or_visibility_flags: { f_item: false, f_stairs: false, f_trap: false },
    } as unknown as Tile)));
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return state;
}

interface Bag {
    own: number;
    clients: number;
}

function setup(bag: Bag, party: boolean, again = false, item = BOX) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    for (let i = 0; i < bag.own + bag.clients; i++) store.addToInventory(item, 1);
    store.setClientBoxes(Array.from({ length: bag.clients }, () => BOX));

    const actions: EntityAction[] = [];
    const player = {
        id: 'player', speciesName: 'Charmander', pokemonId: '0004',
        position: { ...OFF_CARPET }, direction: 'down' as const,
        stats: createEntityStats('Charmander', 10), moves: ['Scratch'],
        isPlayer: true, isAlly: false, heldItem: null as string | null,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(), executeAction: () => Promise.resolve(),
        tickIdleWait: () => false, lockInput: vi.fn(),
        waitForAction: (): Promise<EntityAction> => {
            const next = actions.shift();
            if (!next) engine.stop();
            return Promise.resolve(next ?? { type: 'wait' });
        },
    };
    const grid = new EntityGrid();
    if (party) {
        // A teammate in the way, who would catch a box thrown to them.
        grid.add({
            id: 'peer', speciesName: 'Pikachu', pokemonId: '0025',
            position: { x: OFF_CARPET.x, y: OFF_CARPET.y + 1 }, direction: 'up' as const,
            stats: createEntityStats('Pikachu', 10), moves: ['Thunder Shock'],
            isPlayer: false, isAlly: true, isRemotePeer: true, heldItem: null, statuses: [],
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(), destroy: () => undefined,
        } as unknown as DungeonEntity);
    }
    const state = openFloor();
    const engine: TurnEngine = new TurnEngine(store, grid, { getTileAt: () => null } as never, player as never, state);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return {
        store, engine, player, state, item,
        /** The leader's turns on one run of the engine, which does not start twice: `again` repeats the action. */
        act: async (action: EntityAction) => {
            actions.push(action, ...(again ? [{ ...action }] : []));
            await engine.run();
        },
        boxes: () => store.inventory().reduce((n, slot) => (slot.itemKey === item ? n + slot.count : n), 0),
        said: () => store.messages().map(line => line.key),
    };
}

type Game = ReturnType<typeof setup>;

const PARTY: BazaarParty = {
    members: [], pp: { missing: () => false, restore: () => undefined }, belly: 100, maxBelly: 100,
} as unknown as BazaarParty;
const swalot = (offer: 'swap' | 'sell') => (game: Game) => {
    applyBazaarOffer('trade', `${offer}:0`, game.store, PARTY, 7, 10);
};

const WAYS: { way: string; line: string; go: (game: Game) => Promise<void> | void }[] = [
    { way: 'placed underfoot', line: 'dungeon.log.egg.kept', go: game => game.act({ type: 'placeItem', itemKey: game.item }) },
    { way: 'thrown', line: 'dungeon.log.egg.kept', go: game => game.act({ type: 'throwItem', itemKey: game.item }) },
    { way: 'given to hold', line: 'dungeon.log.egg.kept', go: game => game.act({ type: 'giveItem', itemKey: game.item, targetId: 'player' }) },
    {
        way: 'left for another item with a full bag',
        line: 'dungeon.log.egg.kept',
        go: async game => {
            game.store.setBagCap(game.store.inventorySlots());
            game.state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, 'oran_berry', 1);
            game.engine.onFullBagPrompt = () => Promise.resolve(0);
            await (game.engine as unknown as { handleFullBag(itemKey: string, at: { x: number; y: number }): Promise<void> })
                .handleFullBag('oran_berry', OFF_CARPET);
        },
    },
    {
        way: 'sold to Kecleon',
        line: 'dungeon.log.shop.wont-buy',
        go: game => {
            Object.assign(game.player.position, CARPET);
            game.engine.onShopSellPrompt = () => Promise.resolve(true);
            return game.act({ type: 'sellItem', itemKey: game.item });
        },
    },
    {
        way: 'shaken loose by a Trip Trap',
        line: 'dungeon.log.trap.tripped',
        go: game => {
            const { trapHandler } = game.engine as unknown as { trapHandler: TrapEffectHandler };
            trapHandler.trip(game.player as unknown as DungeonEntity, game.engine as unknown as TurnEngineContext);
        },
    },
];

for (const party of [false, true]) {
    describe(`a Deluxe Box in the bag, ${party ? 'in a party' : 'solo'}`, () => {
        for (const { way, line, go } of WAYS) {
            it(`the client's is not ${way}`, async () => {
                const game = setup({ own: 0, clients: 1 }, party);
                await go(game);
                expect(game.boxes()).toBe(1);
                expect(game.player.heldItem).toBeNull();
                expect(game.said()).toContain(line);
            });

            it(`the player's own is ${way}`, async () => {
                const game = setup({ own: 1, clients: 0 }, party);
                await go(game);
                expect(game.boxes()).toBe(0);
                expect(game.said()).not.toContain(line);
            });

            it(`with one of each, one is ${way} and the other stays`, async () => {
                const game = setup({ own: 1, clients: 1 }, party, true);
                await go(game);
                await go(game);
                expect(game.boxes()).toBe(1);
                expect(game.said()).toContain(line);
            });
        }

        it("Swalot's sheet lists only a box he may have, and he takes no other", () => {
            for (const offer of ['swap', 'sell'] as const) {
                const rows = (game: Game) => bazaarSheet('trade', 'Swalot', game.store, PARTY, 7, 10).offers
                    .filter(row => game.store.inventory()[Number(row.id.slice(5))].itemKey === BOX).length;
                const client = setup({ own: 0, clients: 1 }, party);
                expect(rows(client)).toBe(0);
                swalot(offer)(client);
                expect(client.boxes()).toBe(1);

                const both = setup({ own: 1, clients: 1 }, party);
                expect(rows(both)).toBeGreaterThan(0);
                swalot(offer)(both);
                expect(both.boxes()).toBe(1);
                expect(rows(both)).toBe(0);
            }
        });

        it('neither can be opened in the dungeon', async () => {
            for (const bag of [{ own: 0, clients: 1 }, { own: 1, clients: 0 }]) {
                const game = setup(bag, party);
                await game.act({ type: 'useItem', itemKey: BOX });
                expect(game.boxes()).toBe(1);
                expect(game.said()).toContain('dungeon.log.item.deposit-box');
            }
        });
    });
}

const FORME_ITEMS = Object.values(ITEM_REGISTRY).filter(item => item.formeFor).map(item => [item.name, item] as const);
const BY_HAND = ['placed underfoot', 'thrown', 'given to hold', 'left for another item with a full bag'];

describe.each(FORME_ITEMS.filter(([, item]) => item.formeFusion))('%s, a fusion tool', (_name, item) => {
    for (const party of [false, true]) {
        it.each(WAYS)(`is not $way${party ? ', in a party' : ''}`, async ({ line, go }) => {
            const game = setup({ own: 1, clients: 0 }, party, false, item.id);
            await go(game);
            expect(game.boxes()).toBe(1);
            expect(game.player.heldItem).toBeNull();
            expect(game.said()).toContain(line);
        });
    }
});

describe.each(FORME_ITEMS.filter(([, item]) => !item.formeFusion))('%s, a held item that gives a form', (_name, item) => {
    for (const party of [false, true]) {
        it.each(WAYS)(`goes by hand only: $way${party ? ', in a party' : ''}`, async ({ way, line, go }) => {
            const byHand = BY_HAND.includes(way);
            const game = setup({ own: 1, clients: 0 }, party, false, item.id);
            await go(game);
            expect(game.boxes()).toBe(byHand ? 0 : 1);
            expect(game.said().includes(line)).toBe(!byHand);
        });
    }
});

describe.each(FORME_ITEMS)('%s, which gives a form', (_name, item) => {
    it('is on no row of Swalot’s', () => {
        const game = setup({ own: 1, clients: 0 }, false, false, item.id);
        for (const offer of ['swap', 'sell'] as const) swalot(offer)(game);
        expect(bazaarSheet('trade', 'Swalot', game.store, PARTY, 7, 10).offers).toEqual([]);
        expect(game.boxes()).toBe(1);
    });

    it('is still there after Use', async () => {
        const game = setup({ own: 1, clients: 0 }, false, false, item.id);
        await game.act({ type: 'useItem', itemKey: item.id });
        expect(game.boxes()).toBe(1);
    });
});

it('a new run keeps nothing for the last one', () => {
    const { store } = setup({ own: 0, clients: 1 }, false);
    store.startDungeon();
    expect(store.clientBoxes()).toEqual([]);
});
