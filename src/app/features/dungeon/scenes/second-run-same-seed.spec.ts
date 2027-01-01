import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService, type PmdPendingGrant, type PmdRunState } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { PendingGrantStore } from '../../../core/services/grant/pending-grant.store';
import { SaveService } from '../../../core/services/save/save.service';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * Loot with no room anywhere is owed once for each run. A seed can be played
 * again (a shared one, or a party's run entered again), and the second run's
 * loot was refused as the first's, already paid, and lost.
 *
 * The scene's real entry step (`settleLootRound`) and its real `RETURN_TO_HUB`
 * settlement, over the real save service with the bag and storage full.
 */
const DUNGEON = DUNGEON_REGISTRY[0];
const SEED = 1234;
const LOOT = 'joy_ribbon';
const FIRST_ID = `loot:${DUNGEON.id}:${SEED}:${LOOT}`;
const TIER1 = rankForRp(0);
const READ_FAILED = new Error('The read failed');

function setup(owed: PmdPendingGrant[] = []) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: Array.from({ length: TIER1.bagSlots }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })),
        storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
        pendingGrants: owed as unknown as Record<string, unknown>[],
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    const save = TestBed.inject(SaveService);
    const run = TestBed.inject(DungeonRunService);
    const store = TestBed.inject(DungeonTurnStore);
    /** The parked row, as far as the entry reads it: when it was last saved. */
    let savedAt: string | null = null;
    const reports: unknown[] = [];
    const handlers = new Map<string, () => Promise<void>>();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        dungeonTurnStore: store,
        saveService: save,
        input: {},
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
        persistLeader: async () => undefined,
        crashReports: { reportRejection: () => (error: unknown) => { reports.push(error); } },
        activeMissions: [],
        missionClientSprites: new Map(),
        db: {
            clearRunState: vi.fn(),
            getRunState: async () => (savedAt === null ? null : ({ updatedAt: savedAt } as PmdRunState)),
        },
        syncService: { pushSnapshot: async () => undefined },
        cleanupTurnSystem: vi.fn(),
        refundUnsentItems: vi.fn(),
        dialogService: { open: () => ({ closed: of(undefined) }) },
        changeScene: vi.fn(),
    }) as unknown as DungeonScene;
    DungeonScene.prototype['setupEventHandlers'].call(scene);

    /** Into the dungeon: a fresh run, or the parked one last saved at `resumedFrom`. */
    const enter = async (resumedFrom: string | null = null) => {
        savedAt = resumedFrom;
        store.startDungeon();
        store.setBagCap(TIER1.bagSlots);
        run.startRun(DUNGEON, SEED);
        await scene['settleLootRound'](resumedFrom !== null);
    };
    const walkOutWith = async (qty: number) => {
        store.addInventoryStack(LOOT, qty);
        store.setEndReason('escape');
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
    };
    const grants = TestBed.inject(PendingGrantStore);
    return {
        save,
        /** The next read of the parked run fails. */
        failParkedRead: () => void vi.spyOn((scene as unknown as { db: { getRunState(): Promise<unknown> } }).db, 'getRunState')
            .mockRejectedValueOnce(READ_FAILED),
        grants,
        reports,
        enter,
        walkOutWith,
        owedQty: async () => (await grants.queued()).filter(row => row.itemId === LOOT).reduce((sum, row) => sum + row.qty, 0),
        ids: async () => (await grants.all()).map(row => row.id).sort(),
        flags: async () => Object.keys((await save.getProfile()).storyFlags),
    };
}

const paid = (createdAt: string): PmdPendingGrant => ({
    id: FIRST_ID, itemId: LOOT, qty: 1, status: 'settled', outcome: 'bag', source: 'loot', createdAt, settledAt: createdAt,
});

/** Between the times the specs below give, and before any real clock. */
const SAVED = '2026-01-02T00:00:00.000Z';
const BEFORE = '2026-01-01T00:00:00.000Z';
const AFTER = '2026-01-03T00:00:00.000Z';

describe.each([false, true])('a second run on one seed (bag limits %s)', limitsOn => {
    useBagLimits(limitsOn);
    let s: ReturnType<typeof setup>;

    beforeEach(() => {
        s = setup();
    });

    it('owes its own loot, while the first run\'s is still owed', async () => {
        await s.enter();
        await s.walkOutWith(1);
        await s.enter();
        await s.walkOutWith(1);
        await s.enter();
        await s.walkOutWith(1);
        expect(await s.owedQty()).toBe(3);
        expect(s.reports).toEqual([]);
    });

    it('owes its own loot after the first run\'s was paid or left behind', async () => {
        await s.enter();
        await s.walkOutWith(1);
        for (const row of await s.grants.queued()) await s.grants.settle(row.id, 'bag');
        await s.enter();
        await s.walkOutWith(1);
        expect(await s.owedQty()).toBe(1);
    });

    it('owes its own loot when what the save was paid before could not be read at its entry', async () => {
        await s.enter();
        await s.walkOutWith(1);
        vi.spyOn(s.grants, 'all').mockRejectedValueOnce(READ_FAILED);
        await s.enter();
        expect(s.reports).toEqual([READ_FAILED]);
        await s.walkOutWith(1);
        expect(await s.owedQty()).toBe(2);
        // …and the run after it is told apart from both
        await s.enter();
        await s.walkOutWith(1);
        expect(await s.owedQty()).toBe(3);
    });

    it('resumed when its parked run could not be read, is still the run it was', async () => {
        await s.enter();
        await s.walkOutWith(1);
        await s.enter();
        s.failParkedRead();
        await s.enter(new Date(Date.now() + 60_000).toISOString());
        expect(s.reports).toEqual([READ_FAILED]);
        await s.walkOutWith(1);
        expect(await s.ids()).toEqual([FIRST_ID.replace(`${SEED}`, `${SEED}#2`), FIRST_ID]);
        expect(await s.owedQty()).toBe(2);
    });

    it('settles nothing while it still cannot tell which run it is', async () => {
        await s.enter();
        await s.walkOutWith(1);
        vi.spyOn(s.grants, 'all').mockRejectedValueOnce(READ_FAILED).mockRejectedValueOnce(READ_FAILED);
        await s.enter();
        await expect(s.walkOutWith(1)).rejects.toBe(READ_FAILED);
        expect(await s.ids()).toEqual([FIRST_ID]);
    });

    it('asked again after a reload, owes nothing twice', async () => {
        await s.enter();
        await s.walkOutWith(1);
        await s.enter();
        await s.walkOutWith(1);
        const owed = await s.ids();
        // The page died before the parked row went, and the run is resumed: twice over
        await s.enter(new Date(Date.now() - 60_000).toISOString());
        await s.enter(new Date(Date.now() + 60_000).toISOString());
        await s.walkOutWith(1);
        expect(await s.ids()).toEqual(owed);
        expect(await s.owedQty()).toBe(2);
    });
});

describe('receipts from before runs were told apart', () => {
    useBagLimits(false);

    it('a run on a seed nobody was paid on keeps the id it always had, and remembers nothing', async () => {
        const s = setup();
        await s.enter();
        await s.walkOutWith(1);
        expect(await s.ids()).toEqual([FIRST_ID]);
        expect(await s.flags()).toEqual([]);
    });

    it('still refuse the same run, resumed after its return stopped', async () => {
        const s = setup([paid(AFTER)]);
        await s.enter(SAVED);
        // …and again, now that its entry has saved it after the receipt
        await s.enter(new Date().toISOString());
        await s.walkOutWith(1);
        expect(await s.ids()).toEqual([FIRST_ID]);
        expect(await s.owedQty()).toBe(0);
    });

    it('do not refuse a second run that was already parked', async () => {
        const s = setup([paid(BEFORE)]);
        await s.enter(SAVED);
        await s.walkOutWith(1);
        expect(await s.owedQty()).toBe(1);
    });

    it('do not refuse a new run', async () => {
        const s = setup([paid(BEFORE)]);
        await s.enter();
        await s.walkOutWith(1);
        expect(await s.owedQty()).toBe(1);
    });
});

it('a dungeon remembers one run\'s round at a time', async () => {
    const s = setup([paid(BEFORE)]);
    await s.save.runLootRound({ activityId: DUNGEON.id, runSeed: SEED, savedAt: null });
    expect(await s.flags()).toEqual([`loot.run.${DUNGEON.id}:${SEED}#2`]);
    await s.save.runLootRound({ activityId: DUNGEON.id, runSeed: SEED + 1, savedAt: null });
    expect(await s.flags()).toEqual([]);
});
