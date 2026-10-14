import { of } from 'rxjs';
import type { ExpeditionResultsData } from '../../../shared/components/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { TestBed } from '@angular/core/testing';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { PmdAuthService } from '../../services/auth/pmd-auth.service';
import { RescueService } from '../../services/rescue/rescue.service';
import { rescueJobToMission } from '../../services/rescue/rescue.service';
import type { RescueCompletionResult } from '../../services/rescue/rescue.service';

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
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            activeMissions: [entry], sharedMissionsDone: new Set(), rescueVisit: {},
            pendingRescueCompletions: new Map(),
            missionClientTiles: new Map([[mission.id, { x: 2, y: 3 }]]), missionClientSprites: new Map(),
            dungeonState: { clearMissionClient }, dungeonTurnStore: store,
            run: { runSeed: () => 123, isActive: () => true, isTutorial: () => false, sparring: () => false, dojoBout: () => null },
            rescue: { complete }, saveService: { completeMission, abandonMission },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        }) as DungeonScene;
        return { scene, store, entry, complete, completeMission, abandonMission, clearMissionClient,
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
        h.resolve({ kind: 'success', job });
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
    it('retains an unrewarded accepted mission for retry when unavailable', async () => {
        const h = setup();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        h.resolve({ kind: 'unavailable' });
        await h.pending();
        expect(h.entry.doc.status).toBe('accepted');
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.abandonMission).not.toHaveBeenCalled();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        expect(h.complete).toHaveBeenCalledTimes(2);
        h.resolve({ kind: 'success', job });
        await h.pending();
    });
    it('does not write, log or animate into a replacement visit', async () => {
        const h = setup();
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        Object.assign(h.scene, { rescueVisit: {}, activeMissions: [] });
        const log = vi.spyOn(h.store, 'addMessage');
        h.resolve({ kind: 'success', job });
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
        h.resolve({ kind: 'success', job });
        await returning;
        expect(persistLeader).not.toHaveBeenCalled();
    });
    it('joins shared floor completions to the same in-flight owner acknowledgment', async () => {
        const h = setup();
        Object.assign(h.scene, { reconcileReplicatedEscorts: async () => {}, stepOffOccupiedSpawn: vi.fn() });
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        invoke(h.scene, 'adoptSharedFloor', { completedMissions: [mission.id], defeatedEnemies: [], reinforcements: [] }, 'resync');
        expect(h.complete).toHaveBeenCalledTimes(1);
        expect(h.completeMission).not.toHaveBeenCalled();
        h.resolve({ kind: 'success', job });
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
        const open = vi.fn(() => ({ closed: of(undefined) }));
        Object.assign(h.scene, {
            run: { runSeed: () => 123, isActive: () => true, isTutorial: () => false, sparring: () => false, dojoBout: () => null,
                dungeon: () => null, isPit: () => false, isRaid: () => false, endRun: vi.fn() },
            persistLeader: async () => {}, collectPartySummary: () => [],
            saveService: { completeMission: h.completeMission, abandonMission: h.abandonMission,
                getMissions: async () => [h.entry.doc], returnLootToBag, earnMoney, awardRp },
            db: { clearRunState: vi.fn() }, syncService: { pushSnapshot: vi.fn() },
            cleanupTurnSystem: vi.fn(), changeScene: vi.fn(), dialogService: { open },
        });
        invoke(h.scene, 'settleMissionCompletion', mission.id);
        const returning = invoke(h.scene, 'returnToHub') as Promise<void>;
        expect(returnLootToBag).not.toHaveBeenCalled();
        h.resolve(kind === 'success' ? { kind, job } : kind === 'refused' ? { kind, code: 'claim-expired' } : { kind });
        await returning;
        const results = (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
        expect(results.rescuesCompleted).toBe(kind === 'success' ? 1 : 0);
        expect(results.rpEarned).toBe(0);
        expect(results.moneyEarned).toBe(55);
        expect(returnLootToBag).toHaveBeenCalledExactlyOnceWith([{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }], 'run:123');
        expect(earnMoney).toHaveBeenCalledWith(55);
        expect(awardRp).not.toHaveBeenCalled();
    });

    it('banks ordinary run loot after the real completion request times out', async () => {
        TestBed.overrideProvider(PmdAuthService, { useValue: { getValidAccessToken: async () => 'fixture-token', accountVersion: 1 } });
        const h = setup();
        h.store.resumeRunState(1, 80, [{ itemKey: 'oran_berry', count: 2 }], 0, 55);
        h.store.setEndReason('escape');
        const returnLootToBag = vi.fn(async () => ({ toBag: [{ itemId: 'oran_berry', qty: 2 }], toStorage: [], owed: [] }));
        const earnMoney = vi.fn();
        const open = vi.fn(() => ({ closed: of(undefined) }));
        Object.assign(h.scene, {
            rescue: TestBed.inject(RescueService),
            run: { runSeed: () => 123, isActive: () => true, isTutorial: () => false, sparring: () => false, dojoBout: () => null,
                dungeon: () => null, isPit: () => false, isRaid: () => false, endRun: vi.fn() },
            persistLeader: async () => {}, collectPartySummary: () => [],
            saveService: { completeMission: h.completeMission, abandonMission: h.abandonMission,
                getMissions: async () => [h.entry.doc], returnLootToBag, earnMoney, awardRp: vi.fn() },
            db: { clearRunState: vi.fn() }, syncService: { pushSnapshot: vi.fn() },
            cleanupTurnSystem: vi.fn(), changeScene: vi.fn(), dialogService: { open },
        });
        let signal: AbortSignal | null | undefined;
        vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
            signal = init.signal;
            signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        })));
        vi.useFakeTimers();
        try {
            invoke(h.scene, 'settleMissionCompletion', mission.id);
            let returned = false;
            const returning = (invoke(h.scene, 'returnToHub') as Promise<void>).then(() => { returned = true; });
            await vi.advanceTimersByTimeAsync(5999);
            expect(returnLootToBag).not.toHaveBeenCalled();
            expect(returned).toBe(false);
            await vi.advanceTimersByTimeAsync(1);
            expect(returned).toBe(true);
            await returning;
            expect(signal?.aborted).toBe(true);
            expect(returnLootToBag).toHaveBeenCalledExactlyOnceWith([{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }], 'run:123');
            expect(earnMoney).toHaveBeenCalledWith(55);
            expect(h.completeMission).not.toHaveBeenCalled();
            expect(h.entry.doc.status).toBe('accepted');
            const results = (open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }])[1].data;
            expect(results.rescuesCompleted).toBe(0);
        } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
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
