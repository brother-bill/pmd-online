import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { stopAtWrite } from '../../../../testing/stop-at-write';
import { DatabaseService, type PmdRunState } from '../../../core/services/database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../../../core/services/database/database.testing';
import type { RestockItem, RestockMoves } from '../../../core/services/save/pit-restock';
import { SaveService } from '../../../core/services/save/save.service';
import { blobSuspendedRuns, suspendedRunsForBlob } from '../../../core/services/save/suspended-runs';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import { isPitRestFloor, isPitRestockFloor, pitRestockStretch, PIT_ID } from '../../../shared/config/pit-config';
import { setOutExtras, type ItemStack } from '../../../shared/lib/items/item-stacking';
import { restoredRunBag } from './carry-bag';
import { DungeonScene } from './dungeon.scene';
import { restockPitRun, type PitRestockHost } from './pit-restock';
import { NO_MOVES, type PitRestockSheet } from '../lib/pit-restock';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { PitRestockDialogComponent } from '../ui/dialog/pit-restock-dialog/pit-restock-dialog.component';
import { PitRestockUsedDialogComponent } from '../ui/dialog/pit-restock-dialog/pit-restock-used-dialog.component';
import { DungeonRunService } from '../services/dungeon-run.service';

/**
 * The Pit's restock (doc 104 §6) over the real save service, run service, run
 * store and `quicksaveRun`, both ways at once: stopped at each write it makes,
 * every copy is in storage or in the run, and one restock floor serves a run once.
 */
const RUN_SEED = 7;
const floorsWhere = (holds: (floor: number) => boolean) => Array.from({ length: 330 }, (_, i) => i + 1).filter(holds);
/** As a new run sets out: in the order of a day, so with mini bosses. */
const ORDER = { pitDay: '2027-01-04', pitRule: 1 };
const [FIRST, SECOND] = floorsWhere(floor => isPitRestockFloor(RUN_SEED, floor));
const PLAIN_REST = floorsWhere(floor => isPitRestFloor(RUN_SEED, floor) && floor > FIRST)[0];

const BERRIES = bagLimitFor('oran_berry')!;
const STORED = { reviver_seed: 40, oran_berry: 200, power_band: 3, escape_orb: 2, max_elixir: 3 };
const BAG = { reviver_seed: 4, sleep_seed: 9, max_elixir: 7 };
const take = (...items: RestockItem[]): RestockMoves => ({ take: items, store: [] });
const store = (...items: RestockItem[]): RestockMoves => ({ take: [], store: items });
/** Out of storage: four items, the Reviver Seeds back to their one stack. Into it: one it has already, and one it has not. */
const MOVES: RestockMoves = {
    take: [
        { itemId: 'reviver_seed', qty: 6 },
        { itemId: 'oran_berry', qty: 5 },
        { itemId: 'power_band', qty: 2 },
        { itemId: 'escape_orb', qty: 2 },
    ],
    store: [{ itemId: 'max_elixir', qty: 5 }, { itemId: 'sleep_seed', qty: 9 }],
};
const BAG_AFTER = { reviver_seed: 10, oran_berry: 5, power_band: 2, escape_orb: 2, max_elixir: 2 };
const STORED_AFTER = { reviver_seed: 34, oran_berry: 195, power_band: 1, max_elixir: 8, sleep_seed: 9 };
type Counts = Record<string, number>;
const TOTALS: Counts = { ...STORED, reviver_seed: 44, sleep_seed: 9, max_elixir: 10 };

const kept = (scene: object) => (DungeonScene as unknown as { keptBag(scene: object): ItemStack[] }).keptBag(scene);

function setup(floor = FIRST) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        storage: Object.entries(STORED).map(([itemId, qty]) => ({ itemId, qty })),
    });
    const { pmdBag, pmdStorage, pmdRunState } = fake.collections;
    const page = stopAtWrite([pmdBag, pmdStorage, pmdRunState] as unknown as FakeCollection<Record<string, unknown>>[]);
    const reports: unknown[] = [];

    /** A fresh page: every service new, the database as it was left. */
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
        const run = TestBed.inject(DungeonRunService);
        const store = TestBed.inject(DungeonTurnStore);
        const save = TestBed.inject(SaveService);
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run,
            dungeonTurnStore: store,
            db: fake.service,
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            turnEngine: undefined,
            snapshotPartyVitals: () => [],
            snapshotPitParty: () => [{ rosterId: 'leader', species: 'Charmander', dexNo: 4, level: 80, xp: 1, moves: ['Ember'], heldItem: null }],
        });
        const quicksave = () => (scene as unknown as { quicksaveRun(): Promise<boolean> }).quicksaveRun();
        const host: PitRestockHost = { save, store, run, keptBag: () => kept(scene), parkRun: quicksave, report: error => reports.push(error) };
        return { run, store, save, quicksave, host };
    };
    let game = load();
    const parked = () => (pmdRunState.rows as unknown as PmdRunState[]).find(row => row.dungeonId === PIT_ID);
    /** Stand on `at` in run `seed`, from a parked row when there is one. */
    const stand = (at: number, row?: PmdRunState) => {
        const { run, store } = game;
        run.startPitRun(RUN_SEED, ORDER);
        run.pitAdvanceTo(at);
        store.startDungeon();
        store.setBagCap(28);
        if (row) run.resumeSaved(row);
        store.resumeRunState(at, 80, restoredRunBag(row?.inventory ?? Object.entries(BAG).map(([itemKey, count]) => ({ itemKey, count }))));
        store.markFloorArrival(tally(store.inventory()));
    };
    const tally = (rows: readonly { itemKey: string; count: number }[]) =>
        rows.reduce<Counts>((sum, { itemKey, count }) => ({ ...sum, [itemKey]: (sum[itemKey] ?? 0) + count }), {});
    const stored = () => Object.fromEntries((pmdStorage.rows as unknown as { itemId: string; qty: number }[])
        .filter(row => row.qty > 0).map(row => [row.itemId, row.qty])) as Counts;
    const together = (...places: Counts[]) => {
        const sum: Counts = {};
        for (const place of places) for (const [itemId, qty] of Object.entries(place)) sum[itemId] = (sum[itemId] ?? 0) + qty;
        return sum;
    };
    stand(floor);
    return {
        fake, page, reports, parked, stored, together, tally, stand,
        now: () => game,
        liveBag: () => tally(game.store.inventory()),
        parkedBag: () => tally(parked()?.inventory ?? []),
        receipts: () => (pmdStorage.rows as unknown as { tutorialSkipReceipts?: object }[]).flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})),
        restock: (moves = MOVES) => restockPitRun(game.host, moves),
        reload: () => {
            page.revive();
            game = load();
        },
        /** The way into town: every grant drain starts with this. */
        enterTown: () => game.save.normalizeStorageOverflow(),
    };
}

/** Run `body` with the page dying at write 1, 2, ... until the restock makes no more. */
async function atEveryWrite(body: (s: ReturnType<typeof setup>, write: number) => Promise<void>): Promise<number> {
    for (let write = 1; ; write++) {
        const s = setup();
        await s.now().quicksave();
        s.page.dieAt(write);
        await s.restock();
        const stopped = s.page.died();
        s.reload();
        await body(s, write);
        if (!stopped) return write - 1;
    }
}

describe('the Pit restock', () => {
    useBagLimits(true);
    beforeEach(() => expect([FIRST, SECOND].map(floor => pitRestockStretch(floor))).toEqual([1, 2]));

    it('moves both ways at once, and the saved run and storage have it', async () => {
        const s = setup();
        expect(await s.restock()).toEqual(MOVES);
        expect(s.liveBag()).toEqual(BAG_AFTER);
        // Whole, though a save drops what the team gained on its floor
        expect(s.parkedBag()).toEqual(BAG_AFTER);
        expect(s.stored()).toEqual(STORED_AFTER);
        expect(s.parked()?.pitParty?.[0].restockFloor).toBe(FIRST);
        expect([s.receipts(), s.reports]).toEqual([[], []]);
    });

    it('a restock that only stores is a restock, and what it stored is not brought to the floor any more', async () => {
        const s = setup();
        const moves = store({ itemId: 'reviver_seed', qty: 4 });
        expect(await s.restock(moves)).toEqual(moves);
        expect(s.liveBag()).toEqual({ sleep_seed: 9, max_elixir: 7 });
        expect(s.stored()['reviver_seed']).toBe(44);
        expect(s.now().store.floorArrivalItems()).toMatchObject({ reviver_seed: 0, sleep_seed: 9 });
        expect(await s.restock()).toBeNull();
    });

    describe('back to one stack, what a new run sets out with (owner 2026-12-25)', () => {
        const LIMITED = Object.keys(STORED).filter(itemId => bagLimitFor(itemId) !== undefined);

        it('fills each item to its stack and not one copy past it, though storage and the slots have room', async () => {
            expect(LIMITED).toHaveLength(4);
            for (const itemId of LIMITED) {
                const s = setup();
                const missing = bagLimitFor(itemId)! - (BAG[itemId as keyof typeof BAG] ?? 0);
                const there = STORED[itemId as keyof typeof STORED];
                expect(await s.restock(take({ itemId, qty: missing + 1 })), itemId).toBeNull();
                expect(await s.restock(take({ itemId, qty: Math.min(missing, there) })), itemId).not.toBeNull();
                expect(s.liveBag()[itemId]).toBeLessThanOrEqual(bagLimitFor(itemId)!);
            }
        });

        it('leaves the bag with nothing a new run would have to leave in town', async () => {
            const s = setup();
            await s.restock();
            const rows = Object.entries(s.liveBag()).map(([itemId, qty]) => ({ itemId, qty }));
            expect(setOutExtras(rows)).toEqual([]);
        });

        it('a stack that finds made bigger is never cut, and gets no more', async () => {
            const s = setup();
            const { store: bag } = s.now();
            bag.restoreInventory([{ itemKey: 'reviver_seed', count: 10 }, { itemKey: 'reviver_seed', count: 5 }]);
            bag.markFloorArrival(s.liveBag());
            expect(await s.restock(take({ itemId: 'reviver_seed', qty: 1 }))).toBeNull();
            const berries = take({ itemId: 'oran_berry', qty: BERRIES });
            expect(await s.restock(berries)).toEqual(berries);
            expect(s.liveBag()).toEqual({ reviver_seed: 15, oran_berry: BERRIES });
            expect(s.parkedBag()).toEqual(s.liveBag());
        });

        it('a run parked when a stack was smaller is filled to the stack of today, and not one copy past it', async () => {
            // Parked with a full stack of 10 fewer Berries
            const parked = BERRIES - 10;
            const s = setup();
            s.now().store.restoreInventory(restoredRunBag([{ itemKey: 'oran_berry', count: parked }]));
            s.now().store.markFloorArrival(s.liveBag());
            expect(await s.restock(take({ itemId: 'oran_berry', qty: 11 }))).toBeNull();
            const rest = take({ itemId: 'oran_berry', qty: 10 });
            expect(await s.restock(rest)).toEqual(rest);
            expect(s.now().store.inventory()).toEqual([{ itemKey: 'oran_berry', count: BERRIES }]);
            expect([s.parkedBag(), s.stored()['oran_berry']]).toEqual([{ oran_berry: BERRIES }, STORED.oran_berry - 10]);
        });

        it('counts a find of this floor, which stays in the bag, and no stuck copy, as setting out does', async () => {
            const s = setup();
            const { store: bag } = s.now();
            bag.addToInventory('reviver_seed', 2);
            expect(await s.restock(take({ itemId: 'reviver_seed', qty: 5 }))).toBeNull();
            bag.restoreInventory([{ itemKey: 'reviver_seed', count: 3, sticky: true }, { itemKey: 'reviver_seed', count: 4 }]);
            bag.markFloorArrival(s.liveBag());
            expect(await s.restock(take({ itemId: 'reviver_seed', qty: 6 }))).not.toBeNull();
            expect(bag.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 3, sticky: true }, { itemKey: 'reviver_seed', count: 10 }]);
        });

        it('storing has no such limit, and what does not stack is held to the slots alone', async () => {
            const s = setup();
            const { store: bag } = s.now();
            bag.restoreInventory(Array.from({ length: 5 }, () => ({ itemKey: 'sleep_seed', count: 10 })));
            bag.markFloorArrival(s.liveBag());
            const moves = { take: [{ itemId: 'power_band', qty: 3 }], store: [{ itemId: 'sleep_seed', qty: 50 }] };
            expect(await s.restock(moves)).toEqual(moves);
            expect([s.liveBag(), s.stored()['sleep_seed']]).toEqual([{ power_band: 3 }, 50]);
        });
    });

    describe('all of it or none', () => {
        const untouched = (s: ReturnType<typeof setup>) => {
            expect([s.stored(), s.liveBag(), s.receipts()]).toEqual([STORED, BAG, []]);
            expect(s.now().run.restockOpen(FIRST)).toBe(true);
        };

        it('a full bag takes nothing, unless what is stored frees the slot', async () => {
            const s = setup();
            s.now().store.setBagCap(3);
            const berries = { itemId: 'oran_berry', qty: BERRIES };
            expect(await s.restock(take(berries))).toBeNull();
            untouched(s);
            const swap = { take: [berries], store: [{ itemId: 'sleep_seed', qty: 9 }] };
            expect(await s.restock(swap)).toEqual(swap);
            expect(s.liveBag()).toEqual({ reviver_seed: 4, max_elixir: 7, oran_berry: BERRIES });
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
        });

        it('a full storage takes in nothing new, unless what is taken makes the room', async () => {
            const s = setup();
            // 1 stack of Reviver Seeds, 3 of Oran Berries, 3 bands, 1 of Orbs and 1 of Elixirs
            vi.spyOn(s.now().save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 9, home: 0, materials: 0, exclusive: 0 });
            const seeds = store({ itemId: 'sleep_seed', qty: 9 });
            expect(await s.restock(seeds)).toBeNull();
            untouched(s);
            // Asked past the dialog, the save refuses it too
            expect(await s.now().save.openPitRestock({ runSeed: RUN_SEED, floor: FIRST }, seeds)).toBe(false);
            untouched(s);
            const swap = { ...seeds, take: [{ itemId: 'power_band', qty: 1 }] };
            expect(await s.restock(swap)).toEqual(swap);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
        });

        it('a full storage still fills a stack it has open, as in town', async () => {
            const s = setup();
            vi.spyOn(s.now().save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 9, home: 0, materials: 0, exclusive: 0 });
            expect(await s.restock(store({ itemId: 'max_elixir', qty: 7 }))).not.toBeNull();
            expect(s.stored()['max_elixir']).toBe(10);
        });

        it('more than there is to move, on either side, moves nothing', async () => {
            const s = setup();
            for (const moves of [take({ itemId: 'escape_orb', qty: 3 }), take({ itemId: 'golden_apple', qty: 1 }), store({ itemId: 'sleep_seed', qty: 10 })]) {
                expect(await s.restock(moves)).toBeNull();
                untouched(s);
            }
        });

        it('stuck copies and the Egg stay in the bag', async () => {
            const s = setup();
            const { store: bag } = s.now();
            bag.restoreInventory([{ itemKey: 'sleep_seed', count: 5, sticky: true }, { itemKey: 'sleep_seed', count: 4 }, { itemKey: EGG_ITEM_ID, count: 1 }]);
            bag.markFloorArrival(s.liveBag());
            for (const item of [{ itemId: 'sleep_seed', qty: 5 }, { itemId: EGG_ITEM_ID, qty: 1 }]) expect(await s.restock(store(item))).toBeNull();
            expect(await s.restock(store({ itemId: 'sleep_seed', qty: 4 }))).not.toBeNull();
            expect(bag.inventory()).toEqual([{ itemKey: 'sleep_seed', count: 5, sticky: true }, { itemKey: EGG_ITEM_ID, count: 1 }]);
        });

        it("an item picked up on this floor is not banked: a teammate's saved run may still have it", async () => {
            const s = setup();
            s.now().store.addToInventory('sleep_seed', 1);
            expect(await s.restock(store({ itemId: 'sleep_seed', qty: 10 }))).toBeNull();
            expect(await s.restock(store({ itemId: 'sleep_seed', qty: 9 }))).not.toBeNull();
            // Live the find stays in hand; a save leaves it on the floor, as ever
            expect([s.liveBag()['sleep_seed'], s.parkedBag()['sleep_seed'], s.stored()['sleep_seed']]).toEqual([1, undefined, 9]);
        });

        it('a bag with more stacks than slots can be lightened, and takes nothing until it fits', async () => {
            const s = setup();
            s.now().store.setBagCap(2);
            expect(await s.restock(take({ itemId: 'escape_orb', qty: 1 }))).toBeNull();
            expect(await s.restock(store({ itemId: 'max_elixir', qty: 1 }))).not.toBeNull();
        });
    });

    it('is had once a stretch, and again in the next', async () => {
        const s = setup();
        await s.restock();
        s.now().store.removeFromInventory('oran_berry', 5);
        expect(await s.restock()).toBeNull();
        expect(s.now().run.restockOpen(FIRST)).toBe(false);
        // The next rest floors moved by a floor: still this stretch's
        s.now().run.noteRestock(FIRST - 1);
        expect(s.now().run.restockOpen(FIRST)).toBe(false);
        s.now().run.pitAdvanceTo(SECOND);
        expect(s.now().run.restockOpen(SECOND)).toBe(true);
    });

    it('is not used up by an answer that moves nothing', async () => {
        const s = setup();
        expect(await s.restock(NO_MOVES)).toEqual(NO_MOVES);
        expect(await s.restock()).toEqual(MOVES);
    });

    it('has none on any other floor, in a run from a fixed kit, or with bag limits off', async () => {
        for (const floor of [FIRST - 1, FIRST + 1, PLAIN_REST]) {
            const s = setup(floor);
            expect(await s.restock(), `floor ${floor}`).toBeNull();
            expect(s.stored()).toEqual(STORED);
        }
        const { run } = setup().now();
        const isPit = vi.spyOn(run, 'isPit').mockReturnValue(false);
        expect(run.restockOpen(FIRST)).toBe(false);
        isPit.mockRestore();
        expect(run.restockOpen(FIRST)).toBe(true);
        (BALANCE.bagLimits as { enabled: boolean }).enabled = false;
        expect(run.restockOpen(FIRST)).toBe(false);
    });

    describe('stopped at any write', () => {
        it('every copy is in storage or in the parked run, and the restock is used exactly when the run has the items', async () => {
            const writes = await atEveryWrite(async (s, write) => {
                await s.enterTown();
                expect(s.together(s.stored(), s.parkedBag()), `write ${write}`).toEqual(TOTALS);
                expect(s.receipts(), `write ${write}`).toEqual([]);
                const joined = s.parked()?.pitParty?.[0].restockFloor === FIRST;
                // Both ways or neither, never one of them
                expect([s.parkedBag(), s.stored()], `write ${write}`).toEqual(joined ? [BAG_AFTER, STORED_AFTER] : [BAG, STORED]);

                // Back on the floor: had already, or had now, and never both
                s.stand(FIRST, s.parked());
                expect(await s.restock(), `write ${write}`).toEqual(joined ? null : MOVES);
                expect(s.together(s.stored(), s.liveBag()), `write ${write}`).toEqual(TOTALS);
            });
            // Four items out and two announced, the run saved, six receipts off
            expect(writes).toBe(13);
        });

        it('straight back to the floor, without town in between', async () => {
            await atEveryWrite(async (s, write) => {
                s.stand(FIRST, s.parked());
                await s.restock();
                expect(s.liveBag(), `write ${write}`).toEqual(BAG_AFTER);
                // What was stored joins its row on the next sweep, at the latest
                await s.enterTown();
                expect(s.stored(), `write ${write}`).toEqual(STORED_AFTER);
            });
        });

        it('the run then ended before storage was ever settled', async () => {
            await atEveryWrite(async (s, write) => {
                const { save } = s.now();
                await save.returnParkedItems(s.parked()!, 'storage');
                await s.fake.service.clearRunState(PIT_ID);
                await s.enterTown();
                expect(s.stored(), `write ${write}`).toEqual(TOTALS);
            });
        });

        it('the run then replaced by another device\'s copy of it, which is the cloud\'s word on its bag', async () => {
            await atEveryWrite(async (s, write) => {
                const joined = s.parked()?.pitParty?.[0].restockFloor === FIRST;
                const older = { ...s.parked()!, inventory: [], pitParty: [], updatedAt: '2026-01-01T00:00:00.000Z' };
                await s.fake.service.adoptRunStates([older]);
                await s.enterTown();
                // What the replaced run held went with it; nothing is handed out again, and what it stored stays stored
                expect(s.stored(), `write ${write}`).toEqual(joined ? STORED_AFTER : STORED);
                expect(s.receipts()).toEqual([]);
            });
        });
    });

    it("a restock stopped before the run was saved is not finished by another device's restock on the same floor", async () => {
        const s = setup();
        await s.now().quicksave();
        // Both items announced and the four taken out, and the page dies on the run's save
        s.page.dieAt(7);
        await s.restock();
        s.reload();
        expect(s.receipts()).toHaveLength(6);
        const [mine] = s.parked()!.pitParty!;
        await s.fake.service.adoptRunStates([{ ...s.parked()!, pitParty: [{ ...mine, restockFloor: FIRST }] }]);
        await s.enterTown();
        expect([s.stored(), s.receipts()]).toEqual([STORED, []]);
    });

    it('a restored cloud copy of the run has no second restock', async () => {
        const s = setup();
        await s.restock();
        const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([s.parked()!]) })) as { suspendedRuns: unknown };
        s.reload();
        s.stand(FIRST, blobSuspendedRuns(wire)![0]);
        expect(await s.restock()).toBeNull();
        s.now().run.startPitRun(RUN_SEED, ORDER);
        s.now().run.pitAdvanceTo(FIRST);
        expect(s.now().run.restockOpen(FIRST)).toBe(true);
    });

    describe('at her counter', () => {
        /** Walk up to her on the restock floor: the real `openBazaarStall`, with a dialog the test answers. */
        function counter(s: ReturnType<typeof setup>) {
            const { run, store, save, quicksave } = s.now();
            const opened: { component: unknown; sheet?: PitRestockSheet; answer(moves?: RestockMoves): void }[] = [];
            const addMessage = vi.spyOn(store, 'addMessage');
            const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
                run, dungeonTurnStore: store, saveService: save, quicksaveRun: quicksave,
                crashReports: { reportRejection: () => (error: unknown) => s.reports.push(error) },
                session: { isActive: () => false },
                floorSync: { setMoveDecision: vi.fn(), partyExit: () => ({ deciding: [], leave: null }) },
                moveWaitNotice: { show: vi.fn() },
                inputDevice: { idleMs: () => 0 },
                dialogService: {
                    open: (component: unknown, config?: { data: PitRestockSheet }) => {
                        const closed = new Subject<RestockMoves | undefined>();
                        const answer = (moves?: RestockMoves) => {
                            closed.next(moves);
                            closed.complete();
                        };
                        opened.push({ component, sheet: config?.data, answer });
                        return { closed, close: () => answer() };
                    },
                },
            });
            const talk = async (moves?: RestockMoves) => {
                const n = opened.length;
                const visit = (scene as unknown as { openBazaarStall(kind: string): Promise<unknown> }).openBazaarStall('restock');
                await vi.waitFor(() => expect(opened).toHaveLength(n + 1));
                opened[n].answer(moves);
                // Her visit is nothing the engine records
                expect(await visit).toBeUndefined();
                return opened[n];
            };
            return { talk, lines: () => addMessage.mock.calls };
        }

        it('lists storage and the bag, moves what was confirmed, says how many each way, and then says it is used', async () => {
            const s = setup();
            const { talk, lines } = counter(s);
            const first = await talk(MOVES);
            expect(first.component).toBe(PitRestockDialogComponent);
            expect(first.sheet).toMatchObject({ slotCap: 28 });
            expect(s.tally(first.sheet!.bag)).toEqual(BAG);
            expect(Object.fromEntries(first.sheet!.storable.map(({ itemId, qty }) => [itemId, qty]))).toEqual(BAG);
            expect(s.tally(first.sheet!.stored.map(({ itemId, qty }) => ({ itemKey: itemId, count: qty })))).toEqual(STORED);
            expect(lines()).toEqual([['dungeon.log.floor.restock-stored', { count: 14 }], ['dungeon.log.floor.restocked', { count: 15 }]]);
            expect(s.together(s.stored(), s.parkedBag())).toEqual(TOTALS);

            const after = [s.stored(), s.liveBag()];
            const second = await talk();
            expect(second.component).toBe(PitRestockUsedDialogComponent);
            expect([s.stored(), s.liveBag()]).toEqual(after);
            expect(lines()).toHaveLength(2);
        });

        it('closed without confirming moves nothing and is still there on the next visit', async () => {
            const s = setup();
            const { talk, lines } = counter(s);
            for (const answer of [undefined, NO_MOVES]) {
                expect((await talk(answer)).component).toBe(PitRestockDialogComponent);
                expect([s.stored(), s.liveBag(), s.receipts(), s.parked()]).toEqual([STORED, BAG, [], undefined]);
            }
            expect(lines()).toEqual([]);
            await talk(MOVES);
            expect(s.liveBag()).toEqual(BAG_AFTER);
        });

        it('one that falls through says so, and the player may ask again', async () => {
            const s = setup();
            const { talk, lines } = counter(s);
            vi.spyOn(s.now().save, 'openPitRestock').mockRejectedValueOnce(new Error('QuotaExceededError'));
            await talk(MOVES);
            expect(lines()).toEqual([['dungeon.log.floor.restock-failed']]);
            expect([s.stored(), s.liveBag()]).toEqual([STORED, BAG]);
            expect((await talk(MOVES)).component).toBe(PitRestockDialogComponent);
            expect(s.liveBag()).toEqual(BAG_AFTER);
        });
    });

    describe('while the page lives', () => {
        it('a run save that fails puts everything back, and the player may ask again', async () => {
            const s = setup();
            const before = s.liveBag();
            const refused = new Error('QuotaExceededError');
            const parkRun = vi.fn().mockRejectedValueOnce(refused).mockResolvedValueOnce(false).mockImplementation(s.now().quicksave);
            const ask = () => restockPitRun({ ...s.now().host, parkRun }, MOVES);
            for (let time = 0; time < 2; time++) {
                expect(await ask()).toBeNull();
                expect([s.liveBag(), s.stored(), s.receipts()]).toEqual([before, STORED, []]);
                expect(s.now().store.floorArrivalItems()).toEqual(before);
            }
            expect(s.reports).toEqual([refused]);
            expect(await ask()).toEqual(MOVES);
        });

        it('a save that threw after the run was written stands', async () => {
            const s = setup();
            const parkRun = async () => {
                await s.now().quicksave();
                throw new Error('the clients\' boxes were not noted');
            };
            expect(await restockPitRun({ ...s.now().host, parkRun }, MOVES)).toEqual(MOVES);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
            expect(s.liveBag()).toEqual(s.parkedBag());
        });

        it('a floor left while storage was being written gives everything back', async () => {
            const s = setup();
            const asked = s.restock();
            s.now().store.advanceFloor();
            expect(await asked).toBeNull();
            expect([s.stored(), s.liveBag(), s.receipts()]).toEqual([STORED, BAG, []]);
        });

        it('a floor save and a storage sweep in the middle of it change nothing', async () => {
            const s = setup();
            const { save, quicksave, host } = s.now();
            const asked = restockPitRun({
                ...host,
                save: {
                    getStorage: () => save.getStorage(),
                    getStorageCaps: () => save.getStorageCaps(),
                    normalizeStorageOverflow: () => save.normalizeStorageOverflow(),
                    settlePitRestock: ref => save.settlePitRestock(ref),
                    openPitRestock: async (ref, moves) => {
                        const opened = await save.openPitRestock(ref, moves);
                        await quicksave();
                        await save.normalizeStorageOverflow();
                        return opened;
                    },
                },
            }, MOVES);
            expect(await asked).toEqual(MOVES);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
            expect(s.liveBag()).toEqual(s.parkedBag());
        });

        it('two answers at once are one restock', async () => {
            const s = setup();
            const answers = await Promise.all([s.restock(), s.restock()]);
            expect(answers.filter(answer => answer !== null)).toEqual([MOVES]);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
        });
    });
});
