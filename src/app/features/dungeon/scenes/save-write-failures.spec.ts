import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { AppEvents } from '../../../shared/events';

/**
 * The dungeon's fire-and-forget save writes — the floor quicksave and the
 * roster write-back (`persistLeader`) — are not awaited, so a rejection used
 * to reach nobody: no report, and at most a console line. Each now ends in a
 * `.catch` that reports it once and lets the run carry on.
 *
 * "Nothing is left unhandled" needs no assertion of its own: vitest fails
 * the run on an unhandled rejection, so a write that escaped its `.catch`
 * would turn this file red by itself.
 *
 * Rest is the path driven for real (the handler captured from
 * `setupEventHandlers`, as `loot-return.spec.ts` does) because it reaches
 * `persistLeader` without a floor build; the other call sites are held to
 * the same shape by the source check below.
 */
describe('a dungeon save write that rejects', () => {
    const dungeon = DUNGEON_REGISTRY[0];
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;
    let reports: CrashReportService;
    /** Silenced: a rejected write is logged by the crash reporter on purpose. */
    let consoleError: MockInstance<typeof console.error>;

    beforeEach(() => {
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        reports = TestBed.inject(CrashReportService);
        store.startDungeon();
        run.startRun(dungeon, 1234);
    });

    afterEach(() => consoleError.mockRestore());

    /** Rest, for real, over a roster write that always fails. */
    async function restWithFailingRosterWrite() {
        const failure = new Error('QuotaExceededError: roster write refused');
        const updateRosterEntry = vi.fn(async () => {
            throw failure;
        });
        const quicksaveRun = vi.fn(async () => undefined);
        const changeScene = vi.fn();
        const handlers = new Map<string, () => Promise<void>>();
        const scene = {
            run,
            dungeonTurnStore: store,
            input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            // The REAL persistLeader, down to its write.
            persistLeader: DungeonScene.prototype['persistLeader'],
            leaderEntry: { id: 'leader' },
            playerAdapter: { id: 'player', stats: createEntityStats('Pikachu', 10), moves: [] },
            saveService: { updateRosterEntry, settleParkedHands: async () => undefined, unstickAll: async () => 0 },
            crashReports: reports,
            quicksaveRun,
            syncService: { pushSnapshot: async () => true, pushSuspendedRun: async () => true },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            changeScene,
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        await handlers.get(AppEvents.SUSPEND_RUN)!();
        // The `.catch` runs a microtask behind the write it guards.
        await vi.waitFor(() => expect(updateRosterEntry).toHaveBeenCalled());
        await Promise.resolve();
        return { failure, quicksaveRun, changeScene };
    }

    it('is reported once, tagged with the write, and the Rest still goes through', async () => {
        const capture = vi.spyOn(reports, 'captureException');

        const { failure, quicksaveRun, changeScene } = await restWithFailingRosterWrite();

        await vi.waitFor(() => expect(capture).toHaveBeenCalledOnce());
        expect(capture).toHaveBeenCalledWith(failure, {
            tags: { where: 'dungeon/persist-leader' },
            fingerprint: ['rejection', 'dungeon/persist-leader'],
        });
        // The game kept going: the run was parked and the scene left.
        expect(quicksaveRun).toHaveBeenCalledOnce();
        expect(changeScene).toHaveBeenCalledOnce();
        expect(run.isActive()).toBe(false);
    });

    it('fails the same way next time without a second report', async () => {
        const capture = vi.spyOn(reports, 'captureException');
        // Every failure that reached the reporter, through the real one.
        const handled: string[] = [];
        const route = reports.reportRejection.bind(reports);
        vi.spyOn(reports, 'reportRejection').mockImplementation(where => {
            const report = route(where);
            return error => {
                handled.push(where);
                report(error);
            };
        });

        await restWithFailingRosterWrite();
        run.startRun(dungeon, 1234);
        store.startDungeon();
        await restWithFailingRosterWrite();

        // Both failures were handed to the reporter; it sent only the first.
        await vi.waitFor(() => expect(handled).toEqual(['dungeon/persist-leader', 'dungeon/persist-leader']));
        expect(capture).toHaveBeenCalledOnce();
    });

    it('has no bare fire-and-forget quicksave or roster write left in the scene', () => {
        // Specs are bundled for the browser but execute in Node (vitest/jsdom).
        const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const source = readFileSync(
            join(cwd, 'src/app/features/dungeon/scenes/dungeon.scene.ts'),
            'utf-8',
        );
        const fired = [...source.matchAll(/void this\.(persistLeader|quicksaveRun)\(\)(.{0,8})/gs)];
        expect(fired.length).toBeGreaterThanOrEqual(4);
        for (const [call, , after] of fired) {
            expect(after, call).toMatch(/^\.catch\(/);
        }
    });
});
