import { of } from 'rxjs';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RescueService } from '../services/rescue.service';
import { RescueConfirmService } from '../services/rescue-confirm.service';
import { rescueJobToMission } from '../services/rescue.service';
import type { RescueCompletionResult } from '../services/rescue.service';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

const job = { id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 1, seed: '123',
    teamName: 'Fallen', leaderSpecies: 'Pikachu', status: 'rescued' as const, createdAt: '2026-10-14' };
const mission = rescueJobToMission(job);
const invoke = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method].apply(scene, args);

describe('real rescue marker acknowledgment boundary', () => {
    beforeEach(() => TestBed.configureTestingModule({}));
    function setup() {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.resumeRunState(1, 80, [{ itemKey: 'oran_berry', count: 2 }]);
        let resolve!: (result: RescueCompletionResult) => void;
        const complete = vi.fn(() => new Promise<RescueCompletionResult>(done => { resolve = done; }));
        const completeMission = vi.fn().mockResolvedValue(true);
        const abandonMission = vi.fn().mockResolvedValue(undefined);
        const doc = { id: mission.id, status: 'accepted', missionJson: mission };
        const entry = { mission, doc };
        const clearMissionClient = vi.fn();
        // After claim-expired: the board no longer lists the job, unless a test says otherwise.
        const lapsedClaimState = vi.fn<RescueService['lapsedClaimState']>().mockResolvedValue('gone');
        const claimOutcome = vi.fn<RescueService['claimOutcome']>().mockResolvedValue({ kind: 'gone' });
        const confirm = vi.fn().mockResolvedValue(true);
        const reclaimed = vi.fn<RescueConfirmService['reclaimed']>().mockResolvedValue({ kind: 'refused', code: 'rescue-too-soon' });
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            activeMissions: [entry], sharedMissionsDone: new Set(), rescueVisit: {},
            pendingRescueCompletions: new Map(),
            missionClientTiles: new Map([[mission.id, { x: 2, y: 3 }]]), missionClientSprites: new Map(),
            dungeonState: { clearMissionClient }, dungeonTurnStore: store,
            run: { runSeed: () => 123, isActive: () => true, isTutorial: () => false, sparring: () => false, dojoBout: () => null, hasUnaskedRecruits: () => false },
            // The marker asks through the confirmer (`RescueConfirmService`),
            // which retries a too-soon in the background; its own spec covers that.
            rescue: { lapsedClaimState, claimOutcome }, rescueConfirm: { confirm: complete, reclaimed }, saveService: { completeMission, abandonMission },
            dialogService: { confirm }, trans: { instant: (key: string) => key },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        }) as DungeonScene;
        return { scene, store, entry, complete, completeMission, abandonMission, clearMissionClient,
            lapsedClaimState, claimOutcome, confirm, reclaimed,
            resolve: (result: RescueCompletionResult) => resolve(result),
            pending: () => Promise.all((scene as unknown as { pendingRescueCompletions: Map<string, Promise<void>> }).pendingRescueCompletions.values()) };
    }
    it('removes the physical marker but keeps the owner ledger pending until acknowledged', async () => {
        const h = setup();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        expect(h.clearMissionClient).toHaveBeenCalledTimes(1);
        expect(h.complete).toHaveBeenCalledTimes(1);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.entry.doc.status).toBe('accepted');
        h.resolve({ kind: 'success', job, reward: 'full' });
        await h.pending();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { reached: true });
        expect(h.entry.doc.status).toBe('completed');
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        expect(h.complete).toHaveBeenCalledTimes(1);
    });
    it.each(['rescue-withdrawn', 'claim-expired'] as const)('abandons %s without rewards or touching ordinary loot', async code => {
        const h = setup();
        const inventory = h.store.inventory();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'refused', code });
        await h.pending();
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.abandonMission).toHaveBeenCalledExactlyOnceWith(mission.id);
        expect(h.store.inventory()).toEqual(inventory);
        expect(h.store.missionObjectives()).toEqual([]);
    });
    // api-time #552: `rescue-too-soon` keeps the claim server-side. The team
    // WAS reached, so the mission completes here; the confirmer asks the
    // server again in the background, and the turn-in back in town pays.
    it('completes a too-soon rescue locally and says it will be confirmed', async () => {
        const h = setup();
        const log = vi.spyOn(h.store, 'addMessage');
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'refused', code: 'rescue-too-soon' });
        await h.pending();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { reached: true });
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.lapsedClaimState).not.toHaveBeenCalled();
        expect(h.entry.doc.status).toBe('completed');
        expect(log.mock.calls.map(([key]) => key)).toEqual([
            'dungeon.log.mission.rescue-complete', 'dungeon.log.rescue.too-soon',
        ]);
    });

    // A rescuer who claimed yesterday and reached the team today: the claim
    // lapsed (6 hours), the server reopened the job as it refused, and the
    // rescuer is asked to claim it again rather than losing it.
    it('claims a lapsed rescue again when the job is still open and the rescuer agrees', async () => {
        const h = setup();
        h.lapsedClaimState.mockResolvedValue('claimable');
        h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: { ...job, status: 'claimed' } });
        const log = vi.spyOn(h.store, 'addMessage');
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'refused', code: 'claim-expired' });
        await h.pending();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.rescue.reclaim-title', confirmLabel: 'story.rescue.reclaim-confirm',
        }), expect.anything());
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { reached: true });
        expect(log.mock.calls.map(([key]) => key)).toEqual([
            'dungeon.log.mission.rescue-complete', 'dungeon.log.rescue.reclaimed',
        ]);
        // The new claim's completion is asked for in the background.
        expect(h.reclaimed).toHaveBeenCalledExactlyOnceWith(42);
    });

    it.each([
        ['declines', 'claimable', false, { kind: 'claimed', job }, 'dungeon.log.rescue.claim-expired'],
        ['finds the job taken', 'gone', true, { kind: 'gone' }, 'dungeon.log.rescue.claim-taken'],
        ['loses the claim race', 'claimable', true, { kind: 'gone' }, 'dungeon.log.rescue.claim-taken'],
    ] as const)('abandons a lapsed claim when the rescuer %s', async (_case, state, agree, claim, line) => {
        const h = setup();
        h.lapsedClaimState.mockResolvedValue(state);
        h.claimOutcome.mockResolvedValue(claim);
        h.confirm.mockResolvedValue(agree);
        const log = vi.spyOn(h.store, 'addMessage');
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'refused', code: 'claim-expired' });
        await h.pending();
        expect(h.confirm).toHaveBeenCalledTimes(state === 'gone' ? 0 : 1);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.abandonMission).toHaveBeenCalledExactlyOnceWith(mission.id);
        expect(log.mock.calls.map(([key]) => key)).toEqual([line]);
    });

    it.each([
        ['the board cannot be read', 'unreachable', { kind: 'gone' }],
        ['the claim cannot be sent', 'claimable', { kind: 'unavailable' }],
    ] as const)('records the reached team, for the board to claim again, when %s', async (_case, state, claim) => {
        const h = setup();
        h.lapsedClaimState.mockResolvedValue(state);
        h.claimOutcome.mockResolvedValue(claim);
        const log = vi.spyOn(h.store, 'addMessage');
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'refused', code: 'claim-expired' });
        await h.pending();
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { reached: true });
        expect(h.entry.doc.status).toBe('completed');
        expect(log.mock.calls.map(([key]) => key)).toEqual([
            'dungeon.log.mission.rescue-complete', 'dungeon.log.rescue.reclaim-unavailable',
        ]);
    });

    it('never asks about a withdrawn SOS', async () => {
        const h = setup();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'refused', code: 'rescue-withdrawn' });
        await h.pending();
        expect(h.lapsedClaimState).not.toHaveBeenCalled();
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.abandonMission).toHaveBeenCalledOnce();
    });

    // Discord 2026-12-10 (user 2354): "The rescue could not be confirmed.
    // Try again." with the marker already gone from the floor, and nothing
    // left to try. The team WAS reached: the rescue is recorded as a
    // too-soon one is, and the confirmer and the turn-in in town finish it.
    it('records a reached rescue the guild could not confirm, for the turn-in to confirm later', async () => {
        const h = setup();
        const log = vi.spyOn(h.store, 'addMessage');
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'unavailable' });
        await h.pending();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { reached: true });
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.lapsedClaimState).not.toHaveBeenCalled();
        expect(h.entry.doc.status).toBe('completed');
        expect(log.mock.calls.map(([key]) => key)).toEqual([
            'dungeon.log.mission.rescue-complete', 'dungeon.log.rescue.unavailable',
        ]);
        // Done on this floor: a second touch asks nothing.
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        expect(h.complete).toHaveBeenCalledTimes(1);
    });
    it('does not write, log or animate into a replacement visit', async () => {
        const h = setup();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        Object.assign(h.scene, { rescueVisit: {}, activeMissions: [] });
        const log = vi.spyOn(h.store, 'addMessage');
        h.resolve({ kind: 'success', job, reward: 'full' });
        await h.pending();
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });
    it('run end waits for the owned pending completion before settlement', async () => {
        const h = setup();
        const persistLeader = vi.fn().mockResolvedValue(undefined);
        Object.assign(h.scene, { persistLeader });
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        const returning = invoke(h.scene, 'returnToHub') as Promise<void>;
        expect(persistLeader).not.toHaveBeenCalled();
        // Replaced while awaiting: the old return must not settle the new run either.
        Object.assign(h.scene, { rescueVisit: {} });
        h.resolve({ kind: 'success', job, reward: 'full' });
        await returning;
        expect(persistLeader).not.toHaveBeenCalled();
    });
    it('joins shared floor completions to the same in-flight owner acknowledgment', async () => {
        const h = setup();
        Object.assign(h.scene, { reconcileReplicatedEscorts: async () => {}, stepOffOccupiedSpawn: vi.fn(),
            floorSync: { memberTiles: () => [{ x: 3, y: 3 }] } });
        invoke(h.scene, 'partySaysJobDone', mission.id, 'mate');
        invoke(h.scene, 'adoptSharedFloor', { completedMissions: [mission.id], defeatedEnemies: [], reinforcements: [] }, 'resync');
        expect(h.complete).toHaveBeenCalledTimes(1);
        expect(h.completeMission).not.toHaveBeenCalled();
        h.resolve({ kind: 'success', job, reward: 'full' });
        await h.pending();
        expect(h.completeMission).toHaveBeenCalledTimes(1);
    });

    it.each(['success', 'refused', 'unavailable'] as const)('settles ordinary run loot with %s while reporting only acknowledged rescues', async kind => {
        const h = setup();
        h.store.resumeRunState(1, 80, [{ itemKey: 'oran_berry', count: 2 }], 0, 55);
        h.store.setEndReason('escape');
        const returnLootToBag = vi.fn(async () => ({ toBag: [{ itemId: 'oran_berry', qty: 2 }], toStorage: [], owed: [] }));
        const earnMoney = vi.fn();
        const awardRp = vi.fn();
        const clearRunState = vi.fn();
        const open = vi.fn(() => ({ closed: of(undefined) }));
        Object.assign(h.scene, {
            run: { runSeed: () => 123, isActive: () => true, isTutorial: () => false, sparring: () => false, dojoBout: () => null,
                dungeon: () => null, isPit: () => false, isRaid: () => false, floorsSkipped: () => 0, endRun: vi.fn() },
            persistLeader: async () => {}, collectPartySummary: () => [],
            saveService: { completeMission: h.completeMission, abandonMission: h.abandonMission,
                getMissions: async () => [h.entry.doc], returnLootToBag, earnMoney, awardRp, unstickAll: async () => 0 },
            db: { clearRunState }, syncService: { pushSnapshot: vi.fn() },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(), dialogService: { open },
        });
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        const returning = invoke(h.scene, 'returnToHub') as Promise<void>;
        expect(returnLootToBag).not.toHaveBeenCalled();
        h.resolve(kind === 'success' ? { kind, job, reward: 'full' } : kind === 'refused' ? { kind, code: 'claim-expired' } : { kind });
        await returning;
        const results = (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
        // A rescue reached but not yet confirmed is still a rescue done.
        expect(results.rescuesCompleted).toBe(kind === 'refused' ? 0 : 1);
        expect(results.rpEarned).toBe(0);
        expect(results.moneyEarned).toBe(55);
        expect(returnLootToBag).toHaveBeenCalledExactlyOnceWith([{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }], 'run:123');
        expect(earnMoney).toHaveBeenCalledWith(55);
        expect(awardRp).not.toHaveBeenCalled();
        // No dungeon, so no id to clear: `clearRunState()` without one drops
        // every parked run on the device, bags and all.
        expect(clearRunState).not.toHaveBeenCalled();
    });

    it('banks ordinary run loot after the real completion request times out', async () => {
        TestBed.overrideProvider(PmdAuthService, { useValue: { isSignedIn: () => true, renewSession: async () => false, accountVersion: 1 } });
        TestBed.overrideProvider(SaveService, { useValue: { getMissions: async () => [] } });
        const h = setup();
        h.store.resumeRunState(1, 80, [{ itemKey: 'oran_berry', count: 2 }], 0, 55);
        h.store.setEndReason('escape');
        const returnLootToBag = vi.fn(async () => ({ toBag: [{ itemId: 'oran_berry', qty: 2 }], toStorage: [], owed: [] }));
        const earnMoney = vi.fn();
        const open = vi.fn(() => ({ closed: of(undefined) }));
        Object.assign(h.scene, {
            rescue: TestBed.inject(RescueService),
            rescueConfirm: TestBed.inject(RescueConfirmService),
            run: { runSeed: () => 123, isActive: () => true, isTutorial: () => false, sparring: () => false, dojoBout: () => null,
                dungeon: () => null, isPit: () => false, isRaid: () => false, floorsSkipped: () => 0, endRun: vi.fn() },
            persistLeader: async () => {}, collectPartySummary: () => [],
            saveService: { completeMission: h.completeMission, abandonMission: h.abandonMission,
                getMissions: async () => [h.entry.doc], returnLootToBag, earnMoney, awardRp: vi.fn(), unstickAll: async () => 0 },
            db: { clearRunState: vi.fn() }, syncService: { pushSnapshot: vi.fn() },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(), dialogService: { open },
        });
        const http = TestBed.inject(HttpTestingController);
        vi.useFakeTimers();
        try {
            invoke(h.scene, 'settleMissionCompletion', mission.id);
            // Sent, and never answered.
            const request = http.expectOne({ method: 'POST', url: '/api/pmd/rescues/42/complete' });
            let returned = false;
            const returning = (invoke(h.scene, 'returnToHub') as Promise<void>).then(() => { returned = true; });
            await vi.advanceTimersByTimeAsync(5999);
            expect(returnLootToBag).not.toHaveBeenCalled();
            expect(returned).toBe(false);
            await vi.advanceTimersByTimeAsync(1);
            expect(returned).toBe(true);
            await returning;
            expect(request.cancelled).toBe(true);
            expect(returnLootToBag).toHaveBeenCalledExactlyOnceWith([{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }], 'run:123');
            expect(earnMoney).toHaveBeenCalledWith(55);
            // Reached, to be confirmed: recorded for the turn-in.
            expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(mission.id, { reached: true });
            expect(h.entry.doc.status).toBe('completed');
            const results = (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
            expect(results.rescuesCompleted).toBe(1);
            http.verify();
        } finally { vi.useRealTimers(); }
    });

    it('keeps the offline code rescue path immediately completed without a server', () => {
        const h = setup();
        const id = 'player-rescue-code-ABC';
        h.entry.mission = { ...mission, id };
        h.entry.doc.id = id;
        const mintAokCode = vi.fn();
        Object.assign(h.scene, { mintAokCode });
        invoke(h.scene, 'settleMissionCompletion', id);
        expect(h.complete).not.toHaveBeenCalled();
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(id, { reached: true });
        expect(h.entry.doc.status).toBe('completed');
        expect(mintAokCode).toHaveBeenCalledWith('ABC');
    });

});
