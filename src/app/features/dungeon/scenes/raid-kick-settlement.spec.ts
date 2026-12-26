import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { carryBagIntoRun } from './carry-bag';
import { isRaidKick, RAID_KICK_HEADING_KEY } from './expedition-settlement';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { ResolvedRaidWeek } from '../services/raid-schedule.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { RAID_ID } from '../../../shared/config/raid-config';
import { AppEvents } from '../../../shared/events';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A kick out of a raid never pays the faint penalty (owner, dec7 2026-12-06).
 *
 * The Kyogre raid's players reported the whole inventory gone after being
 * kicked. The kick is the floor clock's wind (doc 30 §1.3), which ends the
 * run as a `'defeat'`, and a defeat in a raid can never be an SOS, so it went
 * through the collapse branch every time: ALL the player's Poké
 * (`collapseMoneyLossPct` 1.0), half the bag, the run's locked Poké, and the
 * rest of the bag into storage. A raid kick now settles as a walk-out. A raid
 * FAINT is still a collapse, and so is the wind in any other dungeon.
 *
 * Save & leave (Rest) is the other half of the report: it parks the run with
 * its bag and never reaches the settlement at all. The board that used to
 * delete that park is `raid-park-board.spec.ts`.
 *
 * Driven over the scene's REAL `RETURN_TO_HUB` and `SUSPEND_RUN` handlers,
 * the real save service, run store and run service, as `loot-return.spec.ts`
 * does; only the dialog, the scene change and the run-state store are doubles.
 */

const WEEK: ResolvedRaidWeek = {
    weekKey: '2026-W49',
    raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: DUNGEON_REGISTRY[0].id },
    source: 'server',
};

const WALLET = 2400;

describe('a raid the wind kicked the team out of (dec7: the Kyogre raid wiped the inventory)', () => {
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(async () => {
        const db = fakeDatabaseService({
            bag: [
                { itemId: 'oran_berry', qty: 4 },
                { itemId: 'apple_red', qty: 2 },
            ],
        });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db.service }] });
        save = TestBed.inject(SaveService);
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        await save.earnMoney(WALLET);
        store.startDungeon();
        store.setBagCap(16);
    });

    async function enter(raid: boolean) {
        if (raid) expect(run.startRaidRun(WEEK, 4242)).toBe(true);
        else run.startRun(DUNGEON_REGISTRY[0], 4242);
        await carryBagIntoRun(save, store, run.isActive());
        expect(await save.getBag()).toEqual([]);
        store.earnRunMoney(300);
    }

    function sceneDouble(extra: Record<string, unknown> = {}) {
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const handlers = new Map<string, () => Promise<void>>();
        const clearRunState = vi.spyOn(TestBed.inject(DatabaseService), 'clearRunState');
        const maybePostRescue = vi.fn(async () => false);
        const scene = {
            run,
            dungeonTurnStore: store,
            saveService: save,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            crashReports: { reportRejection: () => () => undefined },
            collectPartySummary: () => [],
            activeMissions: [],
            missionClientSprites: new Map(),
            db: TestBed.inject(DatabaseService),
            syncService: { pushSnapshot: async () => {}, pushSuspendedRun: async () => true },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            dialogService: { open },
            changeScene: vi.fn(),
            maybePostRescue,
            // The real money cut, so a collapse is measured, not assumed.
            applyCollapsePenalty: DungeonScene.prototype['applyCollapsePenalty'],
            ...extra,
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        const results = () => (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
        return { handlers, results, clearRunState, maybePostRescue };
    }

    const wallet = async () => (await save.getProfile()).money;
    const bag = async () => Object.fromEntries((await save.getBag()).map(row => [row.itemId, row.qty]));

    it('brings the whole bag home to the bag, keeps the wallet and credits the run Poké', async () => {
        await enter(true);
        store.setEndReason('defeat', null, 'wind');
        const { handlers, results, clearRunState, maybePostRescue } = sceneDouble();
        await handlers.get(AppEvents.RETURN_TO_HUB)!();

        expect(await bag()).toEqual({ oran_berry: 4, apple_red: 2 });
        expect(await save.getStorage()).toEqual([]);
        expect(await wallet()).toBe(WALLET + 300);
        expect(results()).toMatchObject({
            outcome: 'clear',
            headingKey: RAID_KICK_HEADING_KEY,
            moneyLost: 0,
            lootLostQty: 0,
            moneyEarned: 300,
        });
        // A raid has no SOS, and a kick is no faint to post one for.
        expect(maybePostRescue).not.toHaveBeenCalled();
        // The run is over: the park under the raid's id goes, nothing else.
        expect(clearRunState).toHaveBeenCalledExactlyOnceWith(RAID_ID);
    });

    it('a raid faint is still the collapse, penalty and all', async () => {
        await enter(true);
        store.setEndReason('defeat');
        const { handlers, results } = sceneDouble();
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        expect(results().outcome).toBe('collapse');
        expect(results().headingKey).toBeUndefined();
        expect(results().lootLostQty).toBeGreaterThan(0);
        expect(await wallet()).toBeLessThan(WALLET);
        expect(await save.getBag()).toEqual([]);
    });

    it('the wind anywhere but a raid is still the collapse it always was', async () => {
        await enter(false);
        store.setEndReason('defeat', null, 'wind');
        const { handlers, results } = sceneDouble();
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        expect(results().outcome).toBe('collapse');
        expect(results().lootLostQty).toBeGreaterThan(0);
        expect(await wallet()).toBeLessThan(WALLET);
    });

    it('Save & leave parks the raid with its bag and takes nothing', async () => {
        await enter(true);
        let parked: string[] = [];
        const { handlers, results } = sceneDouble({
            quicksaveRun: async () => { parked = store.inventory().map(item => `${item.itemKey}x${item.count}`); },
        });
        await handlers.get(AppEvents.SUSPEND_RUN)!();
        expect(parked).toEqual(expect.arrayContaining(['oran_berryx4', 'apple_redx2']));
        expect(await wallet()).toBe(WALLET);
        expect(await save.getStorage()).toEqual([]);
        // No settlement ran: no results, no collapse.
        expect(() => results()).toThrow();
    });
});

describe('isRaidKick', () => {
    const raid = () => true;
    const notRaid = () => false;
    it('is the wind, in a raid, and nothing else', () => {
        expect(isRaidKick('defeat', 'wind', raid)).toBe(true);
        expect(isRaidKick('defeat', null, raid)).toBe(false);
        expect(isRaidKick('defeat', 'wind', notRaid)).toBe(false);
        expect(isRaidKick('escape', 'wind', raid)).toBe(false);
        expect(isRaidKick(null, null, raid)).toBe(false);
    });
});
