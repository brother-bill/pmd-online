import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { of } from 'rxjs';

import { DungeonScene } from './dungeon.scene';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonStateManager } from '../lib/dungeon-state';
import { layShopWares } from '../lib/floor-dressing';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { resetGameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import type { Tile } from '../../../shared/lib/floor-generator';
import type { PmdRunState } from '../../../core/services/database/database.service';

/**
 * Nothing a team took off a floor is there again after an SOS (owner
 * 2026-12-23: "need to make sure people can't duplicate"), while what it left
 * keeps re-rolling ("i am fine with continuing to re-roll items").
 *
 * A freeze through the real `maybePostRescue`, its row through the real
 * `parkedRunResume`, and the floor built again on another contents seed, as
 * `buildDungeon` does, with the row's looted tiles marked on it.
 */

const DEF = DUNGEON_REGISTRY[0];
const SIZE = 14;
const ITEM_TILES = [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 6, y: 2 }];
const BURIED = [{ x: 3, y: 11 }, { x: 5, y: 11 }, { x: 7, y: 11 }];
const inShop = (x: number, y: number) => x >= 8 && x <= 11 && y >= 4 && y <= 8;
const has = (list: { x: number; y: number }[], x: number, y: number) => list.some(at => at.x === x && at.y === y);

/** Ground to row 9 and rock below it: three floor items, three in the rock, and a stall. */
function tiles(): Tile[][] {
    return Array.from({ length: SIZE }, (_, x) =>
        Array.from({ length: SIZE }, (__, y) => ({
            terrain_flags: { terrain_type: y >= 10 ? 0 : 1, f_in_kecleon_shop: inShop(x, y) },
            spawn_or_visibility_flags: { f_item: has(ITEM_TILES, x, y) || has(BURIED, x, y) },
        } as unknown as Tile)));
}

/** The floor as a visit builds it: the seed's tiles, its own contents. */
function buildFloor(state: DungeonStateManager, contentsSeed: number): void {
    seedGameplayRng(1);
    state.processGenerationResult(tiles(), NEUTRAL_LOOT_KEY);
    state.rerollFloorItems(contentsSeed, NEUTRAL_LOOT_KEY);
    state.buryItems(tiles(), contentsSeed);
    layShopWares(state, contentsSeed, 10);
}

const wares = (state: DungeonStateManager) => state.getItemLocations().filter(item => inShop(item.x, item.y));
const loose = (state: DungeonStateManager) => state.getItemLocations().filter(item => !inShop(item.x, item.y));
const tilesOf = (items: { x: number; y: number }[]) => items.map(({ x, y }) => ({ x, y }));

function sceneOn(state: DungeonStateManager, over: { pit?: boolean } = {}) {
    let floor = 2;
    const saveRunState = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        auth: { isSignedIn: () => false },
        saveService: { getProfile: async () => ({ money: 0 }), holdSosWallets: async () => {} }, crashReports: { reportRejection: () => () => undefined },
        nameText: (key: string) => key,
        trans: { instant: (key: string) => key },
        dialogService: { confirm: async () => true, open: () => ({ closed: of(undefined) }) },
        rescueCodes: { sosCodeFor: () => 'SOSCODE' },
        db: { saveRunState },
        dungeonState: state,
        snapshotPartyVitals: () => [],
        leaveGuardedClients: () => undefined,
        battleSfx: { play: async () => undefined },
        dungeonTurnStore: {
            floorNumber: () => floor, belly: () => 50, turnNumber: () => 9, shopHostile: () => false,
            shopTheftValue: () => 0, maxBellyRaise: () => 0, runMoney: () => 120, inventory: () => [],
        },
        run: {
            runSeed: () => 123, restedBellyBonus: () => 0, cafeMealOn: () => null,
            isActive: () => true, isPit: () => over.pit === true, onBossFloor: () => false, stairsLeadToBoss: () => true,
            coatRecord: (on: number) => ({ coatSalt: 5, coatsTaken: on === 2 ? [3] : [] }),
        },
    });
    const call = (name: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].call(scene, ...args);
    return {
        scene,
        call,
        goDown: () => { floor++; },
        async freeze(): Promise<PmdRunState> {
            expect(await call('maybePostRescue', DEF)).toBe(true);
            // As the save hands it back
            return JSON.parse(JSON.stringify(saveRunState.mock.lastCall![0])) as PmdRunState;
        },
    };
}

/** The rescued team's floor: rebuilt on `contentsSeed`, then marked as the resume does. */
function rescuedFloor(row: PmdRunState, contentsSeed: number): DungeonStateManager {
    const state = new DungeonStateManager();
    buildFloor(state, contentsSeed);
    state.markLooted(parkedRunResume(row, row.floorNumber).lootedTiles ?? []);
    return state;
}

const RESUME_SEEDS = Array.from({ length: 30 }, (_, i) => 1000 + i);

function visit() {
    const state = new DungeonStateManager();
    buildFloor(state, 77);
    return state;
}

afterEach(() => resetGameplayRng());

describe('what a team took is not there again after an SOS', () => {
    it('floor items: the taken tile stays empty, the rest are laid again and re-rolled', async () => {
        const state = visit();
        state.pickUpItem(2, 2);
        // A full-bag swap leaves something else on the tile it took from
        state.pickUpItem(4, 2);
        state.setItemAt(4, 2, 'gravelerock');
        const row = await sceneOn(state).freeze();

        const left = new Set<string>();
        for (const seed of RESUME_SEEDS) {
            const items = loose(rescuedFloor(row, seed));
            expect(tilesOf(items)).toEqual([{ x: 6, y: 2 }]);
            left.add(items[0].itemKey);
        }
        expect(left.size).toBeGreaterThan(1);
    });

    it('buried items: one dug out and picked up, and one taken out of the wall, are gone; one only dug out is not', async () => {
        const state = visit();
        expect(tilesOf(state.getBuriedItemLocations())).toEqual(BURIED);
        state.digOutBuriedItem(3, 11);
        state.pickUpItem(3, 11);
        state.takeBuriedItem(5, 11);
        state.digOutBuriedItem(7, 11);
        const back = rescuedFloor(await sceneOn(state).freeze(), 1000);
        expect(tilesOf(back.getBuriedItemLocations())).toEqual([{ x: 7, y: 11 }]);
    });

    it('Kecleon: the re-rolled shelf never holds more wares than were left on it, wherever they are laid', async () => {
        const state = visit();
        const stock = wares(state);
        expect(stock.length).toBeGreaterThan(2);
        for (const ware of stock.slice(0, -2)) state.pickUpItem(ware.x, ware.y);
        const row = await sceneOn(state).freeze();
        for (const seed of RESUME_SEEDS) expect(wares(rescuedFloor(row, seed))).toHaveLength(2);

        // Bought empty, it stays empty
        for (const ware of wares(state)) state.pickUpItem(ware.x, ware.y);
        const empty = await sceneOn(state).freeze();
        for (const seed of RESUME_SEEDS) expect(wares(rescuedFloor(empty, seed))).toEqual([]);
    });

    it('a second SOS on the same floor still holds what the first one took', async () => {
        const state = visit();
        state.pickUpItem(2, 2);
        state.takeBuriedItem(5, 11);
        const [ware] = wares(state);
        state.pickUpItem(ware.x, ware.y);
        const left = wares(state).length;
        let row = await sceneOn(state).freeze();
        for (const seed of [4000, 4001, 4002]) {
            const back = rescuedFloor(row, seed);
            expect(has(loose(back), 2, 2)).toBe(false);
            expect(back.hasBuriedItemAt(5, 11)).toBe(false);
            expect(wares(back).length).toBeLessThanOrEqual(left);
            row = await sceneOn(back).freeze();
        }
    });

    it('a shelf nobody touched is stocked afresh, and a ware put back counts as left', async () => {
        const state = visit();
        const untouched = await sceneOn(state).freeze();
        expect(untouched.lootedTiles).toEqual([]);
        const stock = wares(state);
        const [ware] = stock;
        state.pickUpItem(ware.x, ware.y);
        state.setShopItemAt(ware.x, ware.y, ware.itemKey, ware.count, 100);
        // The same shelf again (a rejoined party's floor): every ware is on it
        expect(wares(rescuedFloor(await sceneOn(state).freeze(), 77))).toEqual(stock);
    });

    it('on a shelf that was not re-rolled, exactly the wares that were left are left', async () => {
        const state = visit();
        const [, second] = wares(state);
        state.pickUpItem(second.x, second.y);
        expect(wares(rescuedFloor(await sceneOn(state).freeze(), 77))).toEqual(wares(state));
    });

    it('a row frozen before the ledger was saved resumes with the whole floor, as it did', async () => {
        const state = visit();
        state.pickUpItem(2, 2);
        const { lootedTiles: _tiles, ...old } = await sceneOn(state).freeze();
        expect(tilesOf(loose(rescuedFloor(old as PmdRunState, 1000)))).toEqual(ITEM_TILES);
    });
});

describe('a run frozen in a room no resume builds keeps the ledger of the floor behind it', () => {
    it('the boss arena: the rescued team comes back above it, to the floor as it left it', async () => {
        const state = visit();
        state.pickUpItem(2, 2);
        const h = sceneOn(state);
        const enterBossFloor = vi.fn(async () => {
            state.processGenerationResult(tiles(), NEUTRAL_LOOT_KEY);
            state.pickUpItem(6, 2);
            h.goDown();
        });
        Object.defineProperty(h.scene, 'bossFloor', { value: { enterBossFloor } });
        await h.call('performFloorAdvance');
        expect(enterBossFloor).toHaveBeenCalledOnce();
        expect(await h.freeze()).toMatchObject({ floorNumber: 3, lootedTiles: ['2,2'], coatsTaken: [3] });
    });

    it('a Pit arena is resumed on its own number, so its own ledger stands', async () => {
        const state = visit();
        state.pickUpItem(2, 2);
        const h = sceneOn(state, { pit: true });
        Object.defineProperty(h.scene, 'bossFloor', { value: { enterBossFloor: async () => {
            state.processGenerationResult(tiles(), NEUTRAL_LOOT_KEY);
            state.pickUpItem(6, 2);
        } } });
        await h.call('performFloorAdvance');
        expect((await h.freeze()).lootedTiles).toEqual(['6,2']);
    });

    it('a detour room, which has the number of the floor it was entered from', async () => {
        const state = visit();
        state.pickUpItem(2, 2);
        const h = sceneOn(state);
        Object.assign(h.scene, {
            detourPending: 'room',
            clearTutorialCoach: () => undefined,
            clearBazaarStalls: () => undefined,
            tilesetStandIns: () => [],
            dungeonLoader: { loadOrStandIn: async () => ({ mapName: 'tiny_woods' }) },
            buildDetourFloor: async () => {
                state.processGenerationResult(tiles(), NEUTRAL_LOOT_KEY);
                state.pickUpItem(6, 2);
            },
        });
        Object.assign((h.scene as unknown as { run: object }).run, { isDojo: () => false });
        await h.call('buildDungeon', 'tiny_woods', 2);
        expect((await h.freeze()).lootedTiles).toEqual(['2,2']);
    });
});
