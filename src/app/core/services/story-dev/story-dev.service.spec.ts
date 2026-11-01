import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Scenes } from '../../../shared/enums/scenes';
import { EventBus } from '../../../shared/events/event-bus';
import { AppEvents } from '../../../shared/events/event-types';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from '../database/database.service';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { DialogService } from '../dialog/dialog.service';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { HomeDeedsService } from '../home/home-deeds.service';
import { MAP_PREVIEW_SCENE_LOADER } from '../map-preview/map-preview.service';
import { ProgressService } from '../progress/progress.service';
import { ProgressionService } from '../progression/progression.service';
import { SaveService } from '../save/save.service';
import { SceneService } from '../scene/scene.service';
import { StoryStateService } from '../story/story-state.service';
import { SyncService } from '../sync/sync.service';
import { FeatureGateService } from '../town/feature-gate.service';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import { StoryDevService } from './story-dev.service';
import { StoryDevStateService } from './story-dev-state.service';

/**
 * Play in the story browser: the save written, then the REAL scene code
 * handed the point (owner 2026-11-01: "why can't i see all these other
 * cutscenes?"). One case per kind of home, each asserting the trigger path
 * the dev tool exercises, never a cutscene staged by hand:
 *
 * - an injected room (A1-5, Mt. Thunder floor 3): the run is opened as in
 *   play, and the floor jump waits for the floor to be LIVE (the engine at
 *   the leader's prompt, `DungeonScene.floorLiveForDebug`) before the
 *   store's floor is moved and `FLOOR_ADVANCED` raised, then waits for that
 *   floor to be built and live. The store's phase read 'player' through the
 *   whole floor-card hold before the scene had wired `FLOOR_ADVANCED`, so
 *   the jump keyed on it was raised into nothing: the store said floor 2,
 *   the scene stood on floor 1, and the graypatch room never armed.
 * - a square entry (A1-6, the evening bell): the square is RESTARTED after
 *   the write, with the browser's "applying" flag already down, so the
 *   entry flow's `hub-enter` moment runs on the new save.
 * - an interaction (A1-8a, the job board): the square restarted, then the
 *   board station opened once the walker has control and no dialog is up.
 *
 * A jump that throws is a refusal the panel shows ('failed'), reported to
 * the crash reports; it used to leave the panel closed and nothing on
 * screen. The write itself (`stateBefore`) is `story-timeline.spec.ts`'s.
 */

const POLL_MS = 100;

function make(opts: { origin?: Scenes; throwOnWrite?: boolean } = {}) {
    const calls: string[] = [];
    let runActive = false;
    let onBossFloor = false;
    /** The floor the fake scene has built AND whose prompt is open; null while staging. */
    let liveFloor: number | null = null;
    let storeFloor = 1;
    let dialogsOpen = false;
    const storyDevState = { applying: null as boolean | null };

    const scene = {
        scene: {
            key: opts.origin ?? Scenes.HubWorld,
            isActive: () => true,
            restart: vi.fn((data?: object) => {
                storyDevState.applying = TestBed.inject(StoryDevStateService).applying();
                calls.push(`restart ${JSON.stringify(data)}`);
                // The panel's own close lands a beat later: no control until it has.
                dialogsOpen = true;
                setTimeout(() => {
                    dialogsOpen = false;
                    calls.push('dialogs closed');
                }, 3 * POLL_MS);
            }),
        },
        player: { inputLocked: false },
        cutsceneActive: false,
        transitionTo: vi.fn(async (key: Scenes) => {
            calls.push(`enter ${key}`);
            scene.scene.key = key;
        }),
        openStation: vi.fn(async (key: string) => {
            calls.push(`station ${key}`);
        }),
        openDebugRun: vi.fn(async (dungeonId: string) => {
            calls.push(`run ${dungeonId}`);
            scene.scene.key = Scenes.Dungeon;
            runActive = true;
            // `startDungeon`: the store reads a player phase at once…
            storeFloor = 1;
            // …while the floor card holds and the handlers are not wired yet.
            setTimeout(() => {
                liveFloor = 1;
                calls.push('floor 1 live');
            }, 9 * POLL_MS);
            return true;
        }),
        floorLiveForDebug: vi.fn((floor?: number) => liveFloor !== null && (floor === undefined || liveFloor === floor)),
        leaveDebugRun: vi.fn(),
    };

    // The scene's own FLOOR_ADVANCED handler, as `setupEventHandlers` wires
    // it: present only once the first floor is live.
    const onAdvance = ({ floor }: { floor: number }) => {
        if (liveFloor === null) return;
        calls.push(`advance ${floor}`);
        liveFloor = null;
        setTimeout(() => {
            storeFloor = floor;
            liveFloor = floor;
            calls.push(`floor ${floor} live`);
        }, 4 * POLL_MS);
    };
    EventBus.on(AppEvents.FLOOR_ADVANCED, onAdvance);

    const save = {
        resetSave: vi.fn(async () => calls.push('wipe')),
        completeQuiz: vi.fn(async () => {
            if (opts.throwOnWrite) throw new Error('quota exceeded');
            calls.push('quiz');
            return { id: 'hero' };
        }),
        recruitPartner: vi.fn(async () => ({ id: 'partner' })),
        updateProfile: vi.fn(async () => undefined),
        setStoryFlag: vi.fn(async () => undefined),
        getRoster: vi.fn(async () => [{ id: 'hero' }, { id: 'partner' }]),
        updateRosterEntry: vi.fn(async () => undefined),
        getProfile: vi.fn(async () => ({ storyFlags: {}, story: {}, rankPoints: 0 })),
        importBlob: vi.fn(async () => undefined),
    };
    const storyState = {
        resetStory: vi.fn(async () => calls.push('reset story')),
        markBeat: vi.fn(async (beat: string) => calls.push(`beat ${beat}`)),
        unmarkBeat: vi.fn(async () => undefined),
        cast: vi.fn(async () => null),
    };
    const crashReports = fakeCrashReports();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevSettings: () => true } },
            { provide: CrashReportService, useValue: crashReports },
            { provide: SceneService, useValue: { getCurrentScene: () => scene } },
            { provide: SyncService, useValue: { buildSaveBlob: async () => ({ profile: {}, roster: [], savedAt: 'now' }) } },
            { provide: SaveService, useValue: save },
            { provide: DatabaseService, useValue: { clearRunState: vi.fn(async () => undefined) } },
            {
                provide: DungeonRunService,
                useValue: { clearLastRunLog: vi.fn(), isActive: () => runActive, onBossFloor: () => onBossFloor },
            },
            { provide: ProgressService, useValue: { reset: vi.fn(async () => undefined), clearedIds: () => new Set<string>() } },
            {
                provide: ProgressionService,
                useValue: { recordClear: vi.fn(async (def: { id: string }) => calls.push(`clear ${def.id}`)), refresh: vi.fn(async () => undefined) },
            },
            { provide: FeatureGateService, useValue: { refresh: vi.fn(async () => calls.push('gates refreshed')) } },
            { provide: HomeDeedsService, useValue: { grantTutorialPlot: vi.fn(async () => undefined), grantPlot: vi.fn(async () => undefined) } },
            { provide: StoryStateService, useValue: storyState },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogsOpen, closeAll: vi.fn(), open: vi.fn() } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: UnlockLedgerStore, useValue: { queued: async () => [], settle: async () => undefined } },
            {
                provide: DungeonTurnStore,
                useValue: {
                    dungeonActive: () => runActive,
                    playerEntity: () => (runActive ? { id: 'hero' } : undefined),
                    phase: () => 'player',
                    floorNumber: () => storeFloor,
                    jumpToFloor: vi.fn((floor: number) => {
                        storeFloor = floor;
                        calls.push(`jump ${floor}`);
                    }),
                },
            },
            { provide: MAP_PREVIEW_SCENE_LOADER, useValue: async () => class {} },
        ],
    });
    const service = TestBed.inject(StoryDevService);
    const pointIndex = (beatId: string) => service.points().find(row => row.beatId === beatId)!.index;
    return {
        service,
        scene,
        calls,
        crashReports,
        storyDevState,
        pointIndex,
        setBossFloor: (on: boolean) => (onBossFloor = on),
        dispose: () => EventBus.off(AppEvents.FLOOR_ADVANCED, onAdvance),
    };
}

/** Drive a jump to its end under fake timers (the polls are 100 ms apart). */
async function settle<T>(work: Promise<T>, ms = 5_000): Promise<T> {
    let done = false;
    let outcome!: T;
    void work.then(value => {
        outcome = value;
        done = true;
    });
    for (let elapsed = 0; elapsed < ms && !done; elapsed += POLL_MS) {
        await vi.advanceTimersByTimeAsync(POLL_MS);
    }
    expect(done, `the jump settled within ${ms}ms`).toBe(true);
    return outcome;
}

describe('StoryDevService — Play travels where the point plays', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    it('an injected-room point: the run opens as in play and the jump waits for a LIVE floor, then for its arrival', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.first-graypatch'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.openDebugRun).toHaveBeenCalledWith('mt-thunder');
        // The jump is raised only once floor 1 is live (the handlers wired),
        // and the travel ends only once floor 3 is built and live.
        const travel = calls.slice(calls.indexOf('run mt-thunder'));
        expect(travel).toEqual(['run mt-thunder', 'floor 1 live', 'jump 2', 'advance 3', 'floor 3 live']);
        expect(scene.floorLiveForDebug).toHaveBeenLastCalledWith(3);
        // The write came first: beats before it, the gates refreshed, then the run.
        expect(calls.indexOf('gates refreshed')).toBeLessThan(calls.indexOf('run mt-thunder'));
        expect(calls).toContain('beat act1.guild-induction');
        expect(calls).not.toContain('beat act1.first-graypatch');
    });

    it('an injected-room point whose floor never goes live is the travel refusal, not a silent stand on the wrong floor', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, pointIndex } = fixture;
        scene.floorLiveForDebug.mockImplementation(() => false);

        const result = await settle(service.jumpTo(pointIndex('act1.first-graypatch'), { travel: true }), 70_000);

        expect(result).toBe('travel');
        expect(calls).not.toContain('jump 2');
    });

    it('a boss point is reported as soon as the run hands over to its boss floor', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, calls, pointIndex, setBossFloor } = fixture;
        EventBus.on(AppEvents.FLOOR_ADVANCED, () => setBossFloor(true));

        const result = await settle(service.jumpTo(pointIndex('act1.mewtwo'), { travel: true }));

        expect(result).toBeNull();
        expect(calls).toContain('run western-cave');
        expect(calls.filter(call => call.startsWith('jump '))).toHaveLength(1);
    });

    it('a square-entry point restarts the square after the write, with the applying flag down, so hub-enter runs on the new save', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, storyDevState, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.vignette-bell'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.scene.restart).toHaveBeenCalledTimes(1);
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(storyDevState.applying).toBe(false);
        expect(calls.indexOf('gates refreshed')).toBeLessThan(calls.indexOf('restart {}'));
        expect(calls).toContain('clear mt-blaze');
        expect(calls).not.toContain('beat act1.vignette-bell');
    });

    it('an interaction point restarts the square, then opens the board once the walker has control', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.wrongness-posted'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.openStation).toHaveBeenCalledWith('board');
        expect(calls.slice(calls.indexOf('restart {}'))).toEqual(['restart {}', 'dialogs closed', 'station board']);
        expect(calls).toContain('beat act1.vignette-bell');
    });

    it('a point reached from a district enters the square instead of restarting it', async () => {
        const fixture = make({ origin: Scenes.DistrictNorth });
        dispose = fixture.dispose;
        const { service, scene, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.vignette-bell'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, expect.anything(), {});
        expect(scene.scene.restart).not.toHaveBeenCalled();
    });

    it('a jump that throws is the failed refusal, reported, never a closed panel and nothing', async () => {
        const fixture = make({ throwOnWrite: true });
        dispose = fixture.dispose;
        const { service, scene, crashReports, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.vignette-bell'), { travel: true }));

        expect(result).toBe('failed');
        expect(crashReports.wheres()).toEqual(['story-dev/jump']);
        expect(scene.scene.restart).not.toHaveBeenCalled();
        expect(service.busy()).toBe(false);
    });
});
