import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { DungeonScene } from './dungeon.scene';
import { bazaarWares } from '../config/secret-bazaar.config';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { parkedRunResume } from '../services/parked-resume';
import { DEPOSIT_BOX_IDS } from '../../../shared/config/deposit-box.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import type { DungeonDetour } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { floorSeedFrom, resetGameplayRng } from '../../../shared/lib/util/rng';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';

/**
 * A room off a staircase is not looted twice (owner 2026-12-23: "need to make
 * sure people can't duplicate"). A run frozen in a treasure room, a sealed
 * chamber or the Secret Bazaar comes back on the floor before it, whose stairs
 * lead there again.
 *
 * The scene's own `buildDungeon`, `maybePostRescue` and `openBazaarStall`; each
 * visit is a new scene on new contents, as after a rescue.
 */

const DEF = getDungeonById('side-path')!;
/** White Silk's floor: its chamber always holds the Silk and a box. */
const FLOOR = 40;
const SILK = 'white_silk';
const DL = 40;

type Call = (name: string, ...args: unknown[]) => Promise<unknown>;

/** One visit to floor 40 on `contentsSeed`, resumed from `row` when there is one. */
function visit(contentsSeed: number, row?: PmdRunState) {
    TestBed.resetTestingModule();
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.resumeRunState(FLOOR, 80, [], 0, 100_000);
    const state = new DungeonStateManager();
    const saveRunState = vi.fn();
    const offers: { id: string; whyKey?: string }[][] = [];
    let answer: string | null = null;
    const scene = Object.assign(
        Object.create(DungeonScene.prototype) as object,
        fakeTileScene('atlas', dtefAtlasFrames()).scene as unknown as object,
        {
            auth: { isSignedIn: () => false },
            saveService: { getProfile: async () => ({ money: 0 }), holdSosWallets: async () => {} }, crashReports: { reportRejection: () => () => undefined },
            nameText: (key: string) => key,
            trans: { instant: (key: string) => key },
            dialogService: {
                confirm: async () => true,
                open: (_component: unknown, config?: { data?: { offers?: { id: string }[] } }) => {
                    if (config?.data?.offers) offers.push(config.data.offers);
                    return { closed: of(config?.data?.offers ? answer : undefined) };
                },
            },
            rescueCodes: { sosCodeFor: () => 'SOSCODE' },
            db: { saveRunState },
            dungeonState: state,
            dungeonTurnStore: store,
            snapshotPartyVitals: () => [],
            playerAdapter: { id: 'leader', speciesName: 'Riolu', stats: { hp: 10, maxHp: 10 } },
            enemies: [],
            bazaarStalls: [],
            bazaarStallSprites: [],
            clearTutorialCoach: () => undefined,
            tilesetStandIns: () => [],
            placeStairSprites: () => undefined,
            dungeonLoader: {
                loadOrStandIn: async () => ({ mapName: 'side_path' }),
                atlasKey: () => 'atlas',
                unloadAllExcept: () => undefined,
            },
            itemManager: { clear: vi.fn(), renderItems: vi.fn(), ensureItemTexturesLoaded: async () => undefined },
            run: {
                runSeed: () => 7,
                dungeon: () => DEF,
                capRunKind: () => 'expedition',
                dl: () => DL,
                floorSeed: (floor: number) => floorSeedFrom(7, floor),
                floorContentsSeed: () => contentsSeed,
                contentsSalt: () => contentsSeed,
                restedBellyBonus: () => 0,
                cafeMealOn: () => null,
                isActive: () => true,
                isPit: () => false,
                isDojo: () => false,
                onBossFloor: () => false,
                stairsLeadToBoss: () => true,
            },
        },
    );
    const call: Call = (name, ...args) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].call(scene, ...args);
    // The floor itself: only what the row says was taken matters here
    if (row) state.markLooted(parkedRunResume(row, FLOOR).lootedTiles ?? []);

    const items = () => new Map(state.getItemLocations().map(item => [`${item.x},${item.y}`, item.itemKey]));
    return {
        store,
        state,
        items,
        async enter(kind: DungeonDetour) {
            Object.assign(scene, { detourPending: kind });
            await call('buildDungeon', 'side_path', FLOOR);
            // As `advanceFloor` does once the room is built
            store.resetForNewFloor();
            return items();
        },
        take(...tiles: string[]) {
            for (const tile of tiles) {
                const [x, y] = tile.split(',').map(Number);
                expect(state.pickUpItem(x, y), tile).toBe(true);
            }
        },
        /** The room's exit, on the floor whose own stairs lead to the boss. */
        async intoTheArena() {
            Object.assign(scene, { leaveGuardedClients: () => undefined, battleSfx: { play: async () => undefined } });
            Object.defineProperty(scene, 'bossFloor', { value: { enterBossFloor: async () => {
                Object.assign(scene, { secretRoom: undefined });
                state.processGenerationResult([], NEUTRAL_LOOT_KEY);
                store.advanceFloor();
                store.resetForNewFloor();
            } } });
            await call('performFloorAdvance');
        },
        async buy(itemKey: string | null) {
            answer = itemKey && `buy:${itemKey}`;
            await call('openBazaarStall', 'wares');
            return offers.at(-1)!;
        },
        async freeze(): Promise<PmdRunState> {
            expect(await call('maybePostRescue', DEF)).toBe(true);
            // As the save hands it back
            return JSON.parse(JSON.stringify(saveRunState.mock.lastCall![0])) as PmdRunState;
        },
    };
}

const without = (tiles: Iterable<string>, ...gone: string[]) => [...tiles].filter(tile => !gone.includes(tile)).sort();

afterEach(() => resetGameplayRng());

describe('a room off a staircase, entered again after an SOS', () => {
    it.each(['room', 'chamber'] as const)('the %s lays out only what was left, and re-rolls it', async kind => {
        const first = visit(100);
        const laid = [...(await first.enter(kind)).keys()];
        expect(laid.length).toBeGreaterThan(3);
        const gone = laid.slice(0, 2);
        first.take(...gone);
        const row = await first.freeze();

        const rolls = new Set<string>();
        for (const seed of [201, 202, 203, 204]) {
            const again = await visit(seed, row).enter(kind);
            expect([...again.keys()].sort()).toEqual(without(laid, ...gone));
            rolls.add([...again.values()].join());
        }
        expect(rolls.size).toBeGreaterThan(1);
    });

    it('a sealed chamber gives its box and its Silk once', async () => {
        const first = visit(100);
        const planted = [...(await first.enter('chamber'))]
            .filter(([, id]) => id === SILK || DEPOSIT_BOX_IDS.includes(id))
            .map(([tile]) => tile);
        expect(planted.length).toBeGreaterThanOrEqual(2);
        first.take(...planted);
        const again = await visit(201, await first.freeze()).enter('chamber');
        expect([...again.values()]).not.toContain(SILK);
        for (const tile of planted) expect(again.has(tile)).toBe(false);
    });

    it('the Secret Bazaar\'s shelf stays short by what was bought', async () => {
        const first = visit(100);
        await first.enter('bazaar');
        await first.buy(bazaarWares(100, DL)[0].itemKey);
        expect(first.store.bazaarWaresSold()).toHaveLength(1);
        const row = await first.freeze();

        const second = visit(201, row);
        await second.enter('bazaar');
        const soldOut = (await second.buy(null)).filter(offer => offer.whyKey === 'story.bazaar.why.soldOut');
        expect(soldOut).toHaveLength(1);
        // …and by both, once another is bought
        await second.buy(bazaarWares(201, DL).at(-1)!.itemKey);
        const third = visit(202, await second.freeze());
        await third.enter('bazaar');
        // Frozen again before the counter is opened: nothing is forgotten
        const fourth = visit(203, await third.freeze());
        await fourth.enter('bazaar');
        expect((await fourth.buy(null)).filter(offer => offer.whyKey === 'story.bazaar.why.soldOut')).toHaveLength(2);
    });

    it('is remembered by a second SOS, on the floor or in another of its rooms', async () => {
        const first = visit(100);
        const laid = [...(await first.enter('room')).keys()];
        first.take(laid[0]);

        // Frozen on the floor before the stairs
        const onFloor = visit(201, await first.freeze());
        const second = visit(202, await onFloor.freeze());
        const chamber = [...(await second.enter('chamber')).keys()];
        // The other room is untouched by what was taken in the first
        expect(chamber).toHaveLength((await visit(202).enter('chamber')).size);
        second.take(chamber[0]);

        const row = await second.freeze();
        expect([...(await visit(203, row).enter('room')).keys()].sort()).toEqual(without(laid, laid[0]));
        expect([...(await visit(203, row).enter('chamber')).keys()].sort()).toEqual(without(chamber, chamber[0]));

        // …and what is left of the room is counted down, not started over
        const third = visit(204, row);
        await third.enter('room');
        third.take(laid[1]);
        expect([...(await visit(205, await third.freeze()).enter('room')).keys()].sort())
            .toEqual(without(laid, laid[0], laid[1]));
    });

    it('is remembered from the boss arena the room led to', async () => {
        const first = visit(100);
        const laid = [...(await first.enter('room')).keys()];
        first.take(laid[0]);
        await first.intoTheArena();
        const row = await first.freeze();
        expect(row.floorNumber).toBe(FLOOR + 1);
        expect([...(await visit(201, row).enter('room')).keys()].sort()).toEqual(without(laid, laid[0]));
    });

    it('is whole when nothing was taken, or when the run was parked before it was recorded', async () => {
        const first = visit(100);
        const laid = await first.enter('room');
        const untouched = await first.freeze();
        expect(untouched.lootedTiles).toEqual([]);
        expect((await visit(201, untouched).enter('room')).size).toBe(laid.size);

        first.take([...laid.keys()][0]);
        const { lootedTiles: _tiles, ...old } = await first.freeze();
        expect((await visit(201, old as PmdRunState).enter('room')).size).toBe(laid.size);
    });
});
