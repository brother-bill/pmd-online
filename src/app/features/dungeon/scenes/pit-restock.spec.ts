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
import type { RestockItem } from '../../../core/services/save/pit-restock';
import { SaveService } from '../../../core/services/save/save.service';
import { blobSuspendedRuns, suspendedRunsForBlob } from '../../../core/services/save/suspended-runs';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { isPitRestFloor, isPitRestockFloor, pitRestockStretch, PIT_ID } from '../../../shared/config/pit-config';
import { restoredRunBag } from './carry-bag';
import { DungeonScene } from './dungeon.scene';
import { restockPitRun, type PitRestockHost } from './pit-restock';
import type { PitRestockSheet } from '../lib/pit-restock';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { PitRestockDialogComponent } from '../ui/dialog/pit-restock-dialog/pit-restock-dialog.component';
import { PitRestockUsedDialogComponent } from '../ui/dialog/pit-restock-dialog/pit-restock-used-dialog.component';
import { DungeonRunService } from '../services/dungeon-run.service';

/**
 * The Pit's restock (doc 104 §6) over the real save service, run service, run
 * store and `quicksaveRun`: stopped at each write it makes, every copy is in
 * storage or in the run, and one restock floor refills a run once.
 */
const RUN_SEED = 7;
const floorsWhere = (holds: (floor: number) => boolean) => Array.from({ length: 330 }, (_, i) => i + 1).filter(holds);
const [FIRST, SECOND] = floorsWhere(floor => isPitRestockFloor(RUN_SEED, floor));
const PLAIN_REST = floorsWhere(floor => isPitRestFloor(RUN_SEED, floor) && floor > FIRST)[0];

const STORED = { reviver_seed: 40, oran_berry: 200, power_band: 3, escape_orb: 2 };
const PICKS: RestockItem[] = [
    { itemId: 'reviver_seed', qty: 6 },
    { itemId: 'oran_berry', qty: 5 },
    { itemId: 'power_band', qty: 2 },
    { itemId: 'escape_orb', qty: 9 },
    { itemId: 'golden_apple', qty: 1 },
];
/** The 6 Seeds asked for (one full stack with the 4 in the bag), the 5 Berries, both bands, the 2 Orbs there are, and no Apple. */
const MOVED: RestockItem[] = [
    { itemId: 'reviver_seed', qty: 6 },
    { itemId: 'oran_berry', qty: 5 },
    { itemId: 'power_band', qty: 2 },
    { itemId: 'escape_orb', qty: 2 },
];
type Counts = Record<string, number>;
const TOTALS: Counts = { ...STORED, reviver_seed: 44 };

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
        const host: PitRestockHost = { save, store, run, parkRun: quicksave, report: error => reports.push(error) };
        return { run, store, save, quicksave, host };
    };
    let game = load();
    const parked = () => (pmdRunState.rows as unknown as PmdRunState[]).find(row => row.dungeonId === PIT_ID);
    /** Stand on `at` in run `seed`, from a parked row when there is one. */
    const stand = (at: number, row?: PmdRunState) => {
        const { run, store } = game;
        run.startPitRun(RUN_SEED);
        run.pitAdvanceTo(at);
        store.startDungeon();
        store.setBagCap(28);
        if (row) run.resumeSaved(row);
        store.resumeRunState(at, 80, restoredRunBag(row?.inventory ?? [{ itemKey: 'reviver_seed', count: 4 }]));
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
        restock: (picks = PICKS) => restockPitRun(game.host, picks),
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

    it('moves what was picked from storage to the run bag, and the saved run holds it at once', async () => {
        const s = setup();
        expect(await s.restock()).toEqual(MOVED);
        expect(s.liveBag()).toEqual({ reviver_seed: bagLimitFor('reviver_seed'), oran_berry: 5, power_band: 2, escape_orb: 2 });
        // Whole, though a save drops what the team gained on its floor
        expect(s.parkedBag()).toEqual(s.liveBag());
        expect(s.stored()).toEqual({ reviver_seed: 34, oran_berry: 195, power_band: 1 });
        expect(s.parked()?.pitParty?.[0].restockFloor).toBe(FIRST);
        expect([s.receipts(), s.reports]).toEqual([[], []]);
    });

    it('takes no more than the bag has slots for', async () => {
        const s = setup();
        s.now().store.setBagCap(3);
        expect(await s.restock()).toEqual([MOVED[0], MOVED[1], { itemId: 'power_band', qty: 1 }]);
        expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
    });

    it('takes past one stack while slots are free, however many the bag has (owner 2026-12-25)', async () => {
        const s = setup();
        await s.now().quicksave();
        s.stand(FIRST, { ...s.parked()!, inventory: [{ itemKey: 'reviver_seed', count: 99 }, { itemKey: 'reviver_seed', count: 21 }] });
        expect(await s.restock([{ itemId: 'reviver_seed', qty: 40 }])).toEqual([{ itemId: 'reviver_seed', qty: 40 }]);
        expect(s.liveBag()['reviver_seed']).toBe(160);
        expect(s.parkedBag()).toEqual(s.liveBag());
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
        expect(await s.restock([])).toEqual([]);
        expect(await s.restock([{ itemId: 'golden_apple', qty: 1 }, { itemId: 'oran_berry', qty: 0 }])).toEqual([]);
        expect(await s.restock()).toEqual(MOVED);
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
                expect(s.parkedBag()['reviver_seed'], `write ${write}`).toBe(joined ? 10 : 4);

                // Back on the floor: had already, or had now, and never both
                s.stand(FIRST, s.parked());
                expect(await s.restock(), `write ${write}`).toEqual(joined ? null : MOVED);
                expect(s.together(s.stored(), s.liveBag()), `write ${write}`).toEqual(TOTALS);
            });
            // Four items out, the run saved, four receipts off
            expect(writes).toBe(9);
        });

        it('straight back to the floor, without town in between', async () => {
            await atEveryWrite(async (s, write) => {
                s.stand(FIRST, s.parked());
                await s.restock();
                expect(s.together(s.stored(), s.liveBag()), `write ${write}`).toEqual(TOTALS);
                expect(s.liveBag()['reviver_seed'], `write ${write}`).toBe(10);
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
                // What the replaced run held went with it; nothing is handed out again
                expect(s.stored()['reviver_seed'], `write ${write}`).toBe(joined ? 34 : 40);
                expect(s.receipts()).toEqual([]);
            });
        });
    });

    it('a restored cloud copy of the run has no second restock', async () => {
        const s = setup();
        await s.restock();
        const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([s.parked()!]) })) as { suspendedRuns: unknown };
        s.reload();
        s.stand(FIRST, blobSuspendedRuns(wire)![0]);
        expect(await s.restock()).toBeNull();
        s.now().run.startPitRun(RUN_SEED);
        s.now().run.pitAdvanceTo(FIRST);
        expect(s.now().run.restockOpen(FIRST)).toBe(true);
    });

    describe('at her counter', () => {
        /** Walk up to her on the restock floor: the real `openBazaarStall`, with a dialog the test answers. */
        function counter(s: ReturnType<typeof setup>) {
            const { run, store, save, quicksave } = s.now();
            const opened: { component: unknown; sheet?: PitRestockSheet; answer(picks?: RestockItem[]): void }[] = [];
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
                        const closed = new Subject<RestockItem[] | undefined>();
                        const answer = (picks?: RestockItem[]) => {
                            closed.next(picks);
                            closed.complete();
                        };
                        opened.push({ component, sheet: config?.data, answer });
                        return { closed, close: () => answer() };
                    },
                },
            });
            const talk = async (picks?: RestockItem[]) => {
                const n = opened.length;
                const visit = (scene as unknown as { openBazaarStall(kind: string): Promise<unknown> }).openBazaarStall('restock');
                await vi.waitFor(() => expect(opened).toHaveLength(n + 1));
                opened[n].answer(picks);
                // Her visit is nothing the engine records
                expect(await visit).toBeUndefined();
                return opened[n];
            };
            return { talk, lines: () => addMessage.mock.calls };
        }

        it('lists storage, moves what was confirmed, says how many, and then says it is used', async () => {
            const s = setup();
            const { talk, lines } = counter(s);
            const first = await talk(PICKS);
            expect(first.component).toBe(PitRestockDialogComponent);
            expect(first.sheet).toMatchObject({ slotCap: 28, bag: [{ itemKey: 'reviver_seed', count: 4 }] });
            expect(s.tally(first.sheet!.stored.map(({ itemId, qty }) => ({ itemKey: itemId, count: qty })))).toEqual(STORED);
            expect(lines()).toEqual([['dungeon.log.floor.restocked', { count: 15 }]]);
            expect(s.together(s.stored(), s.parkedBag())).toEqual(TOTALS);

            const after = [s.stored(), s.liveBag()];
            const second = await talk();
            expect(second.component).toBe(PitRestockUsedDialogComponent);
            expect([s.stored(), s.liveBag()]).toEqual(after);
            expect(lines()).toHaveLength(1);
        });

        it('closed without confirming takes nothing and is still there on the next visit', async () => {
            const s = setup();
            const { talk, lines } = counter(s);
            for (const answer of [undefined, []]) {
                expect((await talk(answer)).component).toBe(PitRestockDialogComponent);
                expect([s.stored(), s.liveBag(), s.receipts(), s.parked()]).toEqual([STORED, { reviver_seed: 4 }, [], undefined]);
            }
            expect(lines()).toEqual([]);
            await talk(PICKS);
            expect(s.liveBag()['reviver_seed']).toBe(10);
        });

        it('one that falls through says so, and the player may ask again', async () => {
            const s = setup();
            const { talk, lines } = counter(s);
            vi.spyOn(s.now().save, 'takeForPitRestock').mockRejectedValueOnce(new Error('QuotaExceededError'));
            await talk(PICKS);
            expect(lines()).toEqual([['dungeon.log.floor.restock-failed']]);
            expect([s.stored(), s.liveBag()]).toEqual([STORED, { reviver_seed: 4 }]);
            expect((await talk(PICKS)).component).toBe(PitRestockDialogComponent);
            expect(s.liveBag()['reviver_seed']).toBe(10);
        });
    });

    describe('while the page lives', () => {
        it('a run save that fails puts everything back, and the player may ask again', async () => {
            const s = setup();
            const before = s.liveBag();
            const refused = new Error('QuotaExceededError');
            const parkRun = vi.fn().mockRejectedValueOnce(refused).mockResolvedValueOnce(false).mockImplementation(s.now().quicksave);
            const ask = () => restockPitRun({ ...s.now().host, parkRun }, PICKS);
            for (let time = 0; time < 2; time++) {
                expect(await ask()).toBeNull();
                expect([s.liveBag(), s.stored(), s.receipts()]).toEqual([before, STORED, []]);
                expect(s.now().store.floorArrivalItems()).toEqual(before);
            }
            expect(s.reports).toEqual([refused]);
            expect(await ask()).toEqual(MOVED);
        });

        it('a save that threw after the run was written stands', async () => {
            const s = setup();
            const parkRun = async () => {
                await s.now().quicksave();
                throw new Error('the clients\' boxes were not noted');
            };
            expect(await restockPitRun({ ...s.now().host, parkRun }, PICKS)).toEqual(MOVED);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
            expect(s.liveBag()).toEqual(s.parkedBag());
        });

        it('a floor left while storage was being written gives everything back', async () => {
            const s = setup();
            const asked = s.restock();
            s.now().store.advanceFloor();
            expect(await asked).toBeNull();
            expect([s.stored(), s.liveBag(), s.receipts()]).toEqual([STORED, { reviver_seed: 4 }, []]);
        });

        it('a floor save and a storage sweep in the middle of it change nothing', async () => {
            const s = setup();
            const { save, quicksave, host } = s.now();
            const asked = restockPitRun({
                ...host,
                save: {
                    getStorage: () => save.getStorage(),
                    settlePitRestock: ref => save.settlePitRestock(ref),
                    takeForPitRestock: async (ref, picks) => {
                        const taken = await save.takeForPitRestock(ref, picks);
                        await quicksave();
                        await save.normalizeStorageOverflow();
                        return taken;
                    },
                },
            }, PICKS);
            expect(await asked).toEqual(MOVED);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
            expect(s.liveBag()).toEqual(s.parkedBag());
        });

        it('two answers at once are one restock', async () => {
            const s = setup();
            const answers = await Promise.all([s.restock(), s.restock()]);
            expect(answers.filter(answer => answer !== null)).toEqual([MOVED]);
            expect(s.together(s.stored(), s.liveBag())).toEqual(TOTALS);
        });
    });
});
