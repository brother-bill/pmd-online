import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DistrictScene } from '../../town/scenes/district/district.scene';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService, type PmdPendingGrant, type PmdRunState } from '../../../core/services/database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../../../core/services/database/database.testing';
import { SaveService } from '../../../core/services/save/save.service';

/**
 * A finished run's bag comes home once, and whole, whatever write of its
 * return the page dies before.
 *
 * The scene's real `RETURN_TO_HUB` settlement and its real entry build up to
 * the carry (`initTurnSystem`), and the town's real way in
 * (`DistrictScene.finishBagReturnsAtEntry`), over the real save service.
 */
const DUNGEON = DUNGEON_REGISTRY[0];
const SEED = 1234;
const TIER1 = rankForRp(0);
const BUILD_FAILED = new Error('the build stops after the carry');

interface ItemRow { itemId: string; qty: number; stickyQty?: number; lockedQty?: number; tutorialSkipReceipts?: Record<string, boolean> }

const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

/** `tight`: by the time the run ends the home bag has one slot free, and storage room for one stack. */
function setup(tight = false) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        storage: tight ? [{ itemId: 'rubble', qty: TIER1.storageCap - 1 }] : [],
    });
    const { pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdRunState } = fake.collections;
    const page = stopAtWrite([pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdRunState] as unknown as FakeCollection<Record<string, unknown>>[]);
    const reports: unknown[] = [];
    const crashReports = { reportRejection: () => (error: unknown) => { reports.push(error); } };
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    };
    load();

    const scene = () => {
        const run = TestBed.inject(DungeonRunService);
        const store = TestBed.inject(DungeonTurnStore);
        const handlers = new Map<string, () => Promise<void>>();
        const own = Object.assign(Object.create(DungeonScene.prototype) as object, {
            db: fake.service,
            saveService: TestBed.inject(SaveService),
            run,
            dungeonTurnStore: store,
            crashReports,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => undefined,
            collectPartySummary: () => [],
            snapshotPartyVitals: () => [],
            activeMissions: [],
            missionClientSprites: new Map(),
            syncService: { pushSnapshot: async () => undefined },
            cleanupTurnSystem: vi.fn(),
            refundUnsentItems: vi.fn(),
            settleEntryRecruits: async () => undefined,
            dialogService: { open: () => ({ closed: of(undefined) }) },
            changeScene: vi.fn(),
            player: { destroy: vi.fn() },
            runDungeonName: () => 'Test Woods',
            dungeonState: { markLooted: vi.fn(), getLootedTiles: () => [], restoreTrapUses: vi.fn(), getTrapUses: () => ({}), getItemLocations: () => [] },
            drawVisibleTraps: vi.fn(),
            openAcquisitionRun: () => { throw BUILD_FAILED; },
            // Fields the scene declares without a value: unset, not inert
            ...Object.fromEntries(['leaderEntry', 'pendingVitalsRestore', 'pitResumeParty', 'turnsOnFloorCarry', 'carriedBagCustody', 'turnEngine',
                'eggWalk', 'pendingRescueCompletions', 'rescueVisit', 'tutorialTerminal', 'tutorialReturn', 'bossFloorController', 'foundMissionItems',
                'settledMissionItemClaims', 'missionClientTiles', 'exitPlace', 'secretRoom'].map(key => [key, undefined])),
        });
        const stand = new Proxy(own, {
            get: (target, key, receiver) => (key in target ? Reflect.get(target, key, receiver) as unknown : inert),
        }) as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(stand);
        return { run, store, stand, settle: () => handlers.get(AppEvents.RETURN_TO_HUB)!() };
    };
    type Scene = ReturnType<typeof scene>;

    /** Into the dungeon: afresh, or the parked run the way every resume arms it. */
    const enter = async (resumed: PmdRunState | null = null): Promise<Scene> => {
        const s = scene();
        s.store.endDungeon();
        s.run.startRun(DUNGEON, SEED);
        if (resumed) s.run.resumeSaved(resumed);
        await expect((DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)['initTurnSystem']
            .call(s.stand, 4, 4, true)).rejects.toBe(BUILD_FAILED);
        return s;
    };
    /** The entry's first question, with a resume armed or not. */
    const guard = async (resumed: PmdRunState | null) => {
        const s = scene();
        s.run.startRun(DUNGEON, SEED);
        if (resumed) s.run.resumeSaved(resumed);
        return DungeonScene.prototype['guardSavedRun'].call(s.stand);
    };
    const parked = async () => (await fake.service.getRunState(DUNGEON.id)) ?? null;
    const save = () => TestBed.inject(SaveService);
    /** The way into any town map, before anything of it is staged. */
    const arriveInTown = async () => {
        await DistrictScene.prototype['finishBagReturnsAtEntry'].call({ save: save(), crashReports } as unknown as DistrictScene);
    };
    const bag = () => pmdBag.rows as unknown as ItemRow[];
    const storage = () => pmdStorage.rows as unknown as ItemRow[];
    const owed = () => (pmdPendingGrants.rows as unknown as PmdPendingGrant[]).filter(row => row.status !== 'settled');
    const flags = () => Object.keys((pmdProfile.rows[0] as unknown as { storyFlags: Record<string, boolean> }).storyFlags);

    return {
        page,
        /** What home took in while the run was away. */
        fillHome: () => {
            if (tight) bag().push(...Array.from({ length: TIER1.bagSlots - 1 }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })));
        },
        owed: () => owed().map(row => row.itemId),
        reports,
        enter,
        guard,
        parked,
        save,
        arriveInTown,
        flags,
        reload: () => { page.revive(); load(); },
        /** Every copy of an item that is not in a run. */
        total: (itemId: string) => bag().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty, 0) +
            storage().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty + (row.lockedQty ?? 0), 0) +
            owed().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty, 0),
        inBag: (itemId: string) => bag().find(row => row.itemId === itemId)?.qty ?? 0,
        receipts: () => [...bag(), ...storage()].flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})),
    };
}
type Setup = ReturnType<typeof setup>;

/** What the run carried in, and what it found on its last floor, after it was last saved. */
const CARRIED = { oran_berry: 3, apple_red: 2 };
const FOUND = { joy_ribbon: 1 };

async function playOut(s: Setup, end: 'escape' | 'defeat') {
    for (const [itemId, qty] of Object.entries(CARRIED)) await s.save().addToBag(itemId, qty);
    const dungeon = await s.enter();
    expect((await s.parked())?.inventory).toEqual(expect.arrayContaining([expect.objectContaining({ itemKey: 'oran_berry' })]));
    s.fillHome();
    for (const [itemId, qty] of Object.entries(FOUND)) dungeon.store.addInventoryStack(itemId, qty);
    dungeon.store.setEndReason(end);
    return dungeon;
}

/** Back after the page died: into town, and into the run again if town still has it. */
async function comeBack(s: Setup) {
    s.reload();
    await s.arriveInTown();
    const run = await s.parked();
    if (!run) return;
    const again = await s.enter(run);
    again.store.setEndReason('escape');
    await again.settle();
}

/** Fell the page before each write of the settlement in turn, until one lands them all. */
async function atEveryWrite(
    make: () => Setup,
    end: 'escape' | 'defeat',
    check: (s: Setup, at: string, stopped: boolean) => void | Promise<void>,
): Promise<number> {
    for (let write = 1; ; write++) {
        const s = make();
        const dungeon = await playOut(s, end);
        s.page.dieAt(write);
        await dungeon.settle().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
        const stopped = s.page.died();
        await comeBack(s);
        await check(s, `stopped at write ${write}`, stopped);
        if (!stopped) return write;
    }
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each([false, true])('a finished run\'s bag comes home once (bag limits %s)', limitsOn => {
    useBagLimits(limitsOn);

    /** Nothing of the return is left on the save. */
    const settled = async (s: Setup, at: string, stopped = s.page.died()) => {
        expect(await s.parked(), at).toBeNull();
        expect(s.receipts(), at).toEqual([]);
        // Two marks outlive a stop right after the row's delete, and speak for nothing
        const marks = s.flags().filter(flag => flag.startsWith('parked.'));
        expect(marks.length === 0 || (marks.length === 2 && stopped), `${at}: ${marks.join()}`).toBe(true);
        expect(s.reports, at).toEqual([]);
    };

    it('walked out of: every copy once, whatever write the page died before', async () => {
        const writes = await atEveryWrite(() => setup(), 'escape', async (s, at, stopped) => {
            expect(s.total('oran_berry'), at).toBe(3);
            expect(s.total('apple_red'), at).toBe(2);
            if (!stopped) expect(s.total('joy_ribbon'), at).toBe(1);
            await settled(s, at);
        });
        expect(writes).toBeGreaterThan(5);
    });

    it('with room for some of it: the bag, storage and what is owed add up', async () => {
        await atEveryWrite(() => setup(true), 'escape', async (s, at, stopped) => {
            if (!stopped) expect(s.owed()).toEqual(['joy_ribbon']);
            expect(s.total('oran_berry'), at).toBe(3);
            expect(s.total('apple_red'), at).toBe(2);
            await settled(s, at);
        });
    });

    it('after a collapse: what the collapse left is banked once, or the run goes on', async () => {
        const whole = setup();
        await (await playOut(whole, 'defeat')).settle();
        const left = whole.total('oran_berry');
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThan(3);

        let banked = 0;
        await atEveryWrite(() => setup(), 'defeat', async (s, at) => {
            // Stopped before the run was marked as over, it is resumed whole and walked out of
            const total = s.total('oran_berry');
            expect([3, left], at).toContain(total);
            if (total === left) {
                banked++;
                expect(s.inBag('oran_berry'), at).toBe(0);
            } else expect(banked, `${at}: never whole again once it was marked`).toBe(0);
            await settled(s, at);
        });
        expect(banked).toBeGreaterThan(2);
    });

    it('stopped, and stopped again at any write of the finish', async () => {
        for (let first = 1, more = true; more; first++) {
            for (let second = 1; ; second++) {
                const s = setup(true);
                const dungeon = await playOut(s, 'escape');
                s.page.dieAt(first);
                await dungeon.settle().catch(() => undefined);
                more = s.page.died();
                s.reload();
                s.page.dieAt(second);
                await s.arriveInTown();
                const stopped = s.page.died();
                s.reports.length = 0;
                await comeBack(s);
                const at = `stopped at write ${first}, then ${second}`;
                expect([s.total('oran_berry'), s.total('apple_red')], at).toEqual([3, 2]);
                await settled(s, at, more || stopped);
                if (!stopped) break;
            }
        }
    });

    it('a run already over is not entered again, even when nothing in town finished it', async () => {
        let refused = 0;
        for (let write = 1; ; write++) {
            const s = setup();
            const dungeon = await playOut(s, 'escape');
            const before = (await s.parked())!;
            s.page.dieAt(write);
            await dungeon.settle().catch(() => undefined);
            const stopped = s.page.died();
            s.reload();
            const row = await s.parked();
            if (row && row.updatedAt !== before.updatedAt) {
                expect(await s.guard(row), `write ${write}`).toBe('refused');
                expect([s.total('oran_berry'), s.total('apple_red'), s.total('joy_ribbon')], `write ${write}`).toEqual([3, 2, 1]);
                await settled(s, `write ${write}`);
                refused++;
            }
            if (!stopped) break;
        }
        expect(refused).toBeGreaterThan(2);
    });

    it('no run is entered over a bag that cannot be brought home yet', async () => {
        const s = setup();
        const dungeon = await playOut(s, 'escape');
        // The mark and the row are down, the first copies are not
        s.page.dieAt(3);
        await dungeon.settle().catch(() => undefined);
        s.reload();
        expect(await s.parked()).not.toBeNull();
        const failed = new Error('write refused');
        vi.spyOn(s.save(), 'finishBagReturns').mockRejectedValueOnce(failed);
        expect(await s.guard(null)).toBe('refused');
        expect(s.reports).toEqual([failed]);
        s.reports.length = 0;

        // The next try finishes it, and a fresh run goes in with the bag
        const next = await s.enter();
        expect(Object.fromEntries(next.store.inventory().map(stack => [stack.itemKey, stack.count]))).toEqual({ ...CARRIED, ...FOUND });
        expect(s.total('oran_berry')).toBe(0);
    });

    it.each(['bag', 'storage'] as const)('a parked run ended from town (to the %s) is finished too, not resumed', async to => {
        for (let write = 1; ; write++) {
            const s = setup();
            await s.save().addToBag('oran_berry', 3);
            await s.enter();
            const row = (await s.parked())!;
            s.page.dieAt(write);
            await s.save().returnParkedItems(row, to).catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            await comeBack(s);
            expect(s.total('oran_berry'), `write ${write}`).toBe(3);
            expect(await s.parked(), `write ${write}`).toBeNull();
            expect(s.receipts(), `write ${write}`).toEqual([]);
            if (!stopped) return;
        }
    });

    it('marks a stop left behind go with the next run there', async () => {
        for (let write = 1, left = 0; left === 0; write++) {
            const s = setup();
            const dungeon = await playOut(s, 'escape');
            s.page.dieAt(write);
            await dungeon.settle().catch(() => undefined);
            expect(s.page.died()).toBe(true);
            left = (await s.parked()) === null ? 1 : 0;
            if (left === 0) continue;
            s.reload();
            expect(s.flags().filter(flag => flag.startsWith('parked.'))).toHaveLength(2);
            await (await playOut(s, 'escape')).settle();
            expect(s.flags().filter(flag => flag.startsWith('parked.'))).toEqual([]);
            expect(s.total('oran_berry')).toBe(6);
        }
    });

    it('a second run on the seed is a bag of its own', async () => {
        const s = setup();
        await (await playOut(s, 'escape')).settle();
        await (await playOut(s, 'escape')).settle();
        expect([s.total('oran_berry'), s.total('apple_red'), s.total('joy_ribbon')]).toEqual([6, 4, 2]);
        await settled(s, 'twice');
    });
});
