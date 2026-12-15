import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { HomeDeedsService } from '../../../home/services/home-deeds.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { FeatureGateService } from '../../../town/services/feature-gate.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { StoryDevService, storyBossDungeons } from './story-dev.service';
import { bossFloorDungeon } from '../../../town/lib/story-stage/story-timeline';
import type { DungeonDevRefusal } from '../../../dungeon/services/dungeon-dev-actions';
import { GUARDIAN_VOICES } from '../../../dungeon/config/guardian-voices.config';
import { StoryDevStateService } from '../../../../core/services/dev-state/story-dev-state.service';
import { STORY_DESCENTS } from '../../../story/config/story-descents.config';
import { STORY_QUESTS, getStoryQuest, type StoryQuestDef } from '../../../story/config/story-quests';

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
 *   board station opened once the NEW visit is created, the walker has
 *   control and no dialog is up. A restart keeps the scene's key and its
 *   old walker, so a board opened before the new visit belonged to the old
 *   one and never wrote its beat.
 *
 * A jump that throws is a refusal the panel shows ('failed'), reported to
 * the crash reports; it used to leave the panel closed and nothing on
 * screen. The write itself (`stateBefore`) is `story-timeline.spec.ts`'s.
 *
 * The second half is the state machine the panel and the banner read
 * (owner 2026-11-01: "the Play buttons get greyed out ... nothing happens"):
 * `progress` with its label and phase while a jump runs, `cancel()` ending
 * the next poll as the `cancelled` outcome, `retry()` running the same jump,
 * `outcome` when a travel did not land, `arrival` once it did, `lastChange`
 * (the record diffed before and after every write, points, quests and
 * Flags-tab edits alike), and `blocker()` before anything is tried. And the
 * two quest modes: Start now accepts the quest inside the write and goes
 * into its dungeon; Set progress here writes and stays.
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
    /** What the floor's Dev tools buttons answer, in order; null (it acted) once empty. */
    const devRefusals: (DungeonDevRefusal | null)[] = [];
    let runDungeon: { id: string; floors: number } | null = null;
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
        // `BaseScene.rebuildDebugScene`: the restart, then the new visit's
        // create a beat later. Until then the OLD walker still reads as free.
        rebuildDebugScene: vi.fn(async () => {
            scene.scene.restart({});
            await new Promise(resolve => setTimeout(resolve, 5 * POLL_MS));
            calls.push('square rebuilt');
        }),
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
            const def = getDungeonById(dungeonId)!;
            const descent = STORY_DESCENTS.find(d => d.dungeonId === dungeonId);
            runDungeon = { id: dungeonId, floors: descent ? descent.floors - 1 : def.floors };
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
        // `DungeonScene.devAction`, as `runDungeonDevAction` presses it.
        devAction: vi.fn((action: string): DungeonDevRefusal | null => {
            const refusal = devRefusals.length ? devRefusals.shift()! : null;
            calls.push(`dev ${action}${refusal ? ` refused ${refusal}` : ''}`);
            return refusal;
        }),
        // `DungeonScene.leaveDebugRun`: back to the square, the run dropped.
        leaveDebugRun: vi.fn(() => {
            calls.push('leave run');
            scene.scene.key = Scenes.HubWorld;
            runActive = false;
            runDungeon = null;
            liveFloor = null;
        }),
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

    // The save's record, as the fakes hold it: what the what-changed readout diffs.
    const record = {
        beats: new Set<string>(),
        flags: new Set<string>(),
        clears: new Set<string>(),
        rankPoints: 0,
        /** Beats the profile reports on top of the written ones, surviving the wipe (a stray edit). */
        stray: new Set<string>(),
        /** The roster: each write's hero and Partner get fresh ids, as `addToRoster` mints them. */
        roster: [] as { id: string; level: number; xp: number }[],
        heroId: null as string | null,
        partnerId: null as string | null,
    };
    let minted = 0;
    const addMember = (role: 'hero' | 'partner') => {
        const entry = { id: `${role}-${++minted}`, level: 5, xp: 0 };
        record.roster.push(entry);
        if (role === 'hero') record.heroId ??= entry.id;
        else record.partnerId ??= entry.id;
        return entry;
    };
    /** The Partner's habitat (Pikachu's, as `planCampLedger` grants it for the anchors). */
    const partnerCamp = 'camp.owned.energetic-forest';
    /** The dungeon after Tiny Woods in the registry: what its clear opens here. */
    const second = DUNGEON_REGISTRY.find(d => d.index === 2)!;
    /** The unlock web the fake evaluates: Tiny Woods, plus the dungeon after each clear. */
    const unlocked = () => {
        const open = new Set(['tiny-woods']);
        for (const id of record.clears) {
            const next = DUNGEON_REGISTRY.find(d => d.index === (getDungeonById(id)?.index ?? 0) + 1);
            if (next) open.add(next.id);
        }
        return open;
    };
    const save = {
        resetSave: vi.fn(async () => {
            record.beats.clear();
            record.flags.clear();
            record.clears.clear();
            record.rankPoints = 0;
            record.roster = [];
            record.heroId = null;
            record.partnerId = null;
            calls.push('wipe');
        }),
        completeQuiz: vi.fn(async () => {
            if (opts.throwOnWrite) throw new Error('quota exceeded');
            calls.push('quiz');
            return addMember('hero');
        }),
        recruitPartner: vi.fn(async () => addMember('partner')),
        // The ledger grants the anchors' camps; the Partner's only once it is on the roster.
        ensureCampLedger: vi.fn(async () => {
            if (record.partnerId) record.flags.add(partnerCamp);
            calls.push('camp ledger');
        }),
        updateProfile: vi.fn(async (patch: { rankPoints?: number }) => {
            if (patch.rankPoints !== undefined) record.rankPoints = patch.rankPoints;
        }),
        setStoryFlag: vi.fn(async (flag: string, on = true) => {
            if (on) record.flags.add(flag);
            else record.flags.delete(flag);
        }),
        getRoster: vi.fn(async () => record.roster.map(entry => ({ ...entry }))),
        updateRosterEntry: vi.fn(async (id: string, patch: { level?: number; xp?: number }) => {
            const entry = record.roster.find(member => member.id === id);
            if (entry) Object.assign(entry, patch);
        }),
        getProfile: vi.fn(async () => ({
            heroRosterId: record.heroId,
            partnerRosterId: record.partnerId,
            storyFlags: Object.fromEntries([...record.flags].map(flag => [flag, true])),
            story: { beats: Object.fromEntries([...record.beats, ...record.stray].map(beat => [`spine.${beat}`, true])) },
            rankPoints: record.rankPoints,
        })),
        acceptMission: vi.fn(async (mission: { id: string }) => {
            calls.push(`accept ${mission.id}`);
            return 'accepted' as const;
        }),
        importBlob: vi.fn(async () => undefined),
    };
    const storyState = {
        resetStory: vi.fn(async () => calls.push('reset story')),
        markBeat: vi.fn(async (beat: string) => {
            record.beats.add(beat);
            calls.push(`beat ${beat}`);
        }),
        unmarkBeat: vi.fn(async (beat: string) => {
            record.beats.delete(beat);
        }),
        cast: vi.fn(async () => null),
    };
    const dialogsOpened: unknown[] = [];
    const crashReports = fakeCrashReports();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DEV_TOOLS, useValue: { canUseDevTools: () => true } },
            { provide: CrashReportService, useValue: crashReports },
            { provide: SceneService, useValue: { getCurrentScene: () => scene } },
            { provide: SyncService, useValue: { buildSaveBlob: async () => ({ profile: {}, roster: [], savedAt: 'now' }) } },
            { provide: SaveService, useValue: save },
            { provide: DatabaseService, useValue: { clearRunState: vi.fn(async () => undefined) } },
            {
                provide: DungeonRunService,
                useValue: {
                    clearLastRunLog: vi.fn(),
                    isActive: () => runActive,
                    onBossFloor: () => onBossFloor,
                    // `applyStoryDescent`: an Act 4 Keeper's run is its capped copy.
                    dungeon: () => runDungeon,
                },
            },
            { provide: ProgressService, useValue: { reset: vi.fn(async () => undefined), clearedIds: () => record.clears } },
            {
                provide: ProgressionService,
                useValue: {
                    recordClear: vi.fn(async (def: { id: string }) => {
                        record.clears.add(def.id);
                        calls.push(`clear ${def.id}`);
                    }),
                    refresh: vi.fn(async () => ({ regions: new Set<string>(), threads: new Set<string>(), dungeons: unlocked() })),
                },
            },
            {
                provide: FeatureGateService,
                useValue: {
                    refresh: vi.fn(async () => {
                        calls.push('gates refreshed');
                        // The chat badge remembers on the guild induction (TOWN_FEATURES).
                        return { chat: record.beats.has('act1.guild-induction') };
                    }),
                },
            },
            { provide: HomeDeedsService, useValue: { grantTutorialPlot: vi.fn(async () => undefined), grantPlot: vi.fn(async () => undefined) } },
            { provide: StoryStateService, useValue: storyState },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => dialogsOpen,
                    closeAll: vi.fn(),
                    // A story box that the reader closes at once.
                    open: vi.fn((_component: unknown, config: unknown) => {
                        dialogsOpened.push(config);
                        return { closed: of(undefined) };
                    }),
                },
            },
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
        ],
    });
    const service = TestBed.inject(StoryDevService);
    const pointIndex = (beatId: string) => service.points().find(row => row.beatId === beatId)!.index;
    return {
        service,
        scene,
        save,
        calls,
        record,
        second,
        dialogsOpened,
        crashReports,
        storyDevState,
        pointIndex,
        devRefusals,
        setBossFloor: (on: boolean) => (onBossFloor = on),
        dispose: () => EventBus.off(AppEvents.FLOOR_ADVANCED, onAdvance),
    };
}

/** Run the polls for `ms` without waiting for the work to settle. */
async function tick(ms: number): Promise<void> {
    for (let elapsed = 0; elapsed < ms; elapsed += POLL_MS) await vi.advanceTimersByTimeAsync(POLL_MS);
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
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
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
        // The banner's strip: what did not come up, with Retry behind it.
        expect(service.outcome()).toEqual({ label: 'Traveling to Mt. Thunder 3F', refusal: 'travel' });
        expect(service.arrival()).toBeNull();
        expect(service.progress()).toBeNull();
        expect(service.busy()).toBe(false);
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

    it("an Act 4 Keeper's point jumps to the story descent's boss floor, not the dungeon's full depth (R59)", async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, calls, pointIndex, setBossFloor } = fixture;
        EventBus.on(AppEvents.FLOOR_ADVANCED, () => setBossFloor(true));

        const result = await settle(service.jumpTo(pointIndex('act4.munkidori'), { travel: true }), 20_000);

        expect(result).toBeNull();
        expect(calls).toContain('run side-path');
        // Side Path is 76 floors and a Keeper on B77F; the story's run is 14 and the Keeper on B15F.
        expect(calls.filter(call => call.startsWith('jump '))).toEqual(['jump 14']);
        expect(calls).toContain('advance 15');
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

    it('an interaction point restarts the square, then opens the board on the NEW visit once the walker has control', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.wrongness-posted'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.openStation).toHaveBeenCalledWith('board');
        expect(calls.slice(calls.indexOf('restart {}'))).toEqual(['restart {}', 'dialogs closed', 'square rebuilt', 'station board']);
        expect(calls).toContain('beat act1.vignette-bell');
    });

    it('a square whose rebuild never settles is the travel refusal, and no board opens on the old visit', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, pointIndex } = fixture;
        scene.rebuildDebugScene.mockImplementation(() => new Promise<void>(() => undefined));

        const result = await settle(service.jumpTo(pointIndex('act1.wrongness-posted'), { travel: true }), 70_000);

        expect(result).toBe('travel');
        expect(scene.openStation).not.toHaveBeenCalled();
        expect(service.busy()).toBe(false);
    });

    it('a point reached from a district enters the square instead of restarting it', async () => {
        const fixture = make({ origin: Scenes.DistrictNorth });
        dispose = fixture.dispose;
        const { service, scene, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('act1.vignette-bell'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, {});
        expect(scene.scene.restart).not.toHaveBeenCalled();
    });

    it('S-4 follows A1-5 on the line and comes before S-5: the pond waits for its door (the first graypatch)', () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { pointIndex } = fixture;

        expect(pointIndex('square.pond')).toBeGreaterThan(pointIndex('act1.first-graypatch'));
        expect(pointIndex('square.pond')).toBeLessThan(pointIndex('square.yard'));
    });

    it("S-5: a map beat played at a station walks up to it (the Play Yard's table), as a player sets it off", async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('square.yard'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.DistrictNorth, {});
        expect(scene.openStation).toHaveBeenCalledWith('yard');
        expect(calls.indexOf('station yard')).toBeGreaterThan(calls.indexOf(`enter ${Scenes.DistrictNorth}`));
        expect(service.arrival()?.text).toMatch(/^Waiting for: walking up to the Play Yard's table on the Guild Grounds/);
    });

    it('S-4: the pond plays on arrival, so the jump enters the Landing and opens nothing, with the door open', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, pointIndex } = fixture;

        const result = await settle(service.jumpTo(pointIndex('square.pond'), { travel: true }));

        expect(result).toBeNull();
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.DistrictSouth, {});
        expect(scene.openStation).not.toHaveBeenCalled();
        expect(service.arrival()).toEqual({
            canFire: true,
            text: expect.stringMatching(/^Waiting for: arriving on the Landing \(south road\) with the pond open\./),
        });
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
        expect(service.outcome()?.refusal).toBe('failed');
    });
});

describe('StoryDevService — the strip, Cancel and Retry', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    it('progress names the write, then the travel, with the seconds ticking, and is gone once the jump lands', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex } = fixture;
        const index = pointIndex('act1.first-graypatch');

        expect(service.progress()).toBeNull();
        const jump = service.jumpTo(index, { travel: true });
        // The write is all microtasks here: one poll later the travel is under way.
        await tick(POLL_MS);
        expect(service.progress()).toMatchObject({ phase: 'travelling', label: 'Traveling to Mt. Thunder 3F' });
        expect(service.busy()).toBe(true);
        expect(service.blocker()).toBe('busy');
        // A second jump while one runs is the busy refusal, and leaves the first alone.
        expect(await service.jumpTo(index, { travel: false })).toBe('busy');
        expect(service.progress()?.phase).toBe('travelling');
        // The seconds tick while the floor card holds (floor 1 goes live at 0.9s, floor 3 at 1.3s).
        await tick(1_000);
        expect(service.progress()?.phase).toBe('travelling');
        expect(service.elapsedMs()).toBeGreaterThanOrEqual(1_000);

        expect(await settle(jump)).toBeNull();
        expect(service.progress()).toBeNull();
        expect(service.elapsedMs()).toBe(0);
        expect(service.outcome()).toBeNull();
        expect(service.blocker()).toBeNull();
        // Landed: the banner says what the point waits for.
        expect(service.arrival()).toEqual({
            canFire: true,
            text: "On floor 3 of Mt. Thunder: it is in the stairs' room.",
        });
    });

    it('Cancel ends the travel at its next poll as the cancelled outcome, and Retry runs the same jump again', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, pointIndex } = fixture;

        const jump = service.jumpTo(pointIndex('act1.first-graypatch'), { travel: true });
        await tick(3 * POLL_MS);
        expect(calls).toContain('run mt-thunder');
        service.cancel();
        expect(await settle(jump)).toBe('cancelled');
        expect(service.outcome()).toEqual({ label: 'Traveling to Mt. Thunder 3F', refusal: 'cancelled' });
        expect(calls).not.toContain('jump 2');
        expect(service.busy()).toBe(false);
        expect(service.progress()).toBeNull();
        // The save IS written: the slot stands at the point.
        expect(service.point()).toBe(pointIndex('act1.first-graypatch'));

        // Retry: the same jump, landing this time.
        expect(await settle(service.retry())).toBeNull();
        expect(service.outcome()).toBeNull();
        expect(scene.openDebugRun).toHaveBeenCalledTimes(2);
        expect(calls.filter(call => call === 'floor 3 live')).toHaveLength(1);
        expect(service.arrival()?.canFire).toBe(true);
    });

    it('Retry with no jump behind it does nothing', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        expect(await fixture.service.retry()).toBeNull();
        expect(fixture.calls).toEqual([]);
    });

    it('a square-entry point lands with what it waits for, and a point already played says nothing will fire', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex, record } = fixture;

        expect(await settle(service.jumpTo(pointIndex('act1.vignette-bell'), { travel: true }))).toBeNull();
        expect(service.arrival()?.text).toMatch(/^Waiting for: square entry\./);

        // A stray edit marks the bell played (the profile reports it after
        // the wipe too), then Play on it again: honest about it.
        record.stray.add('act1.vignette-bell');
        expect(await settle(service.jumpTo(pointIndex('act1.vignette-bell'), { travel: true }))).toBeNull();
        expect(service.arrival()).toMatchObject({ canFire: false });
        expect(service.arrival()?.text).toContain('already marked played');
    });
});

describe('StoryDevService — Play the outro on a boss point (R78)', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    /** The boss floor as the scene enters it: the intro holds the screen for `introMs`, then the leader's prompt opens. */
    function bossFloorWithIntro(fixture: ReturnType<typeof make>, introMs: number) {
        const { scene, calls, setBossFloor } = fixture;
        const onAdvance = () => {
            setBossFloor(true);
            scene.cutsceneActive = true;
            calls.push('intro');
            setTimeout(() => {
                scene.cutsceneActive = false;
                calls.push('intro read');
            }, introMs);
        };
        EventBus.on(AppEvents.FLOOR_ADVANCED, onAdvance);
        const disposeFixture = fixture.dispose;
        dispose = () => {
            EventBus.off(AppEvents.FLOOR_ADVANCED, onAdvance);
            disposeFixture();
        };
    }

    it('the Act 1 finale: Play\'s write and travel, the intro read, then the win pressed on the first open prompt', async () => {
        const fixture = make();
        bossFloorWithIntro(fixture, 90_000);
        const { service, calls, pointIndex, devRefusals } = fixture;
        const index = pointIndex('act1.lugia');
        expect(service.points()[index].bossOutro).toBe(true);
        // The first press lands while the boss's turn is still running.
        devRefusals.push('not-your-turn');

        const result = await settle(service.playBossOutro(index), 120_000);

        expect(result).toBeNull();
        // As Play: the save just before the finale, then the run and the boss floor.
        expect(calls).toContain('beat act1.mewtwo');
        expect(calls).not.toContain('beat act1.lugia');
        expect(calls).toContain('run surrounded-sea');
        // Nothing is pressed while the intro is read (a minute and a half
        // here, past the scene bound), and the win is pressed once it acts.
        const travel = calls.slice(calls.indexOf('intro'));
        expect(travel.filter(call => call.startsWith('dev '))).toEqual(['dev defeatAll refused not-your-turn', 'dev defeatAll']);
        expect(travel.indexOf('intro read')).toBeLessThan(travel.indexOf('dev defeatAll refused not-your-turn'));
        expect(service.point()).toBe(index);
        expect(service.lastChange()?.label).toBe(`${service.pointLabel(index)}, for its outro`);
        expect(service.arrival()).toEqual({
            canFire: true,
            text: expect.stringMatching(/^On the boss floor of Surrounded Sea: every enemy was felled through the real defeat path, so the outro plays now/),
        });
        expect(service.outcome()).toBeNull();
    });

    it('pressed again, it writes the same save and wins the same fight again; Retry is the same press', async () => {
        const fixture = make();
        bossFloorWithIntro(fixture, 5 * POLL_MS);
        const { service, scene, calls, pointIndex } = fixture;
        const index = pointIndex('act1.lugia');
        const wiped = () => calls.filter(call => call === 'wipe').length;

        expect(await settle(service.playBossOutro(index))).toBeNull();
        const firstWrite = calls.slice(calls.indexOf('wipe'), calls.indexOf('run surrounded-sea'));
        calls.length = 0;
        expect(await settle(service.playBossOutro(index))).toBeNull();
        expect(calls.slice(calls.indexOf('wipe'), calls.indexOf('run surrounded-sea'))).toEqual(firstWrite);
        expect(await settle(service.retry())).toBeNull();
        expect(wiped()).toBe(2);
        expect(scene.devAction).toHaveBeenCalledTimes(3);
        expect(scene.devAction).toHaveBeenCalledWith('defeatAll');
    });

    it('every point fought on a boss floor has it and no other does; any other point is the no-point refusal', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, pointIndex } = fixture;
        const rows = service.points();
        // The shipped line's boss-floor points, by the rule (a story boss, a
        // boss beat, and a guardian clear wherever the line still has one:
        // since R59 it holds only the clears the story names, and the clear
        // kind's row is pinned with fixture steps in story-dev-catalog.spec).
        const onBossFloor = service.timeline().steps.filter(step => bossFloorDungeon(step) !== null).map(step => step.index);
        expect(rows.filter(row => row.bossOutro).map(row => row.index)).toEqual(onBossFloor);
        expect(rows.filter(row => row.bossOutro).map(row => row.id)).toEqual(expect.arrayContaining(['beat:act1.lugia', 'beat:act1.mewtwo']));
        expect(rows.some(row => row.bossOutro && row.kind === 'boss')).toBe(true);
        expect(rows.find(row => row.beatId === 'act1.first-graypatch')?.bossOutro).toBeUndefined();

        expect(await service.playBossOutro(pointIndex('act1.vignette-bell'))).toBe('no-point');
        expect(await service.playBossOutro(rows.length + 5)).toBe('no-point');
        expect(scene.openDebugRun).not.toHaveBeenCalled();
    });

    it('every "Play the outro" row on the line reaches its boss floor and presses the win there, Meteor Cave\'s phased Deoxys included', async () => {
        const fixture = make();
        bossFloorWithIntro(fixture, 5 * POLL_MS);
        const { service, calls } = fixture;
        const rows = service.points().filter(row => row.bossOutro);
        expect(rows.map(row => row.id)).toEqual(expect.arrayContaining(['beat:act1.lugia', 'boss:meteor-cave']));
        const missed: string[] = [];
        for (const row of rows) {
            calls.length = 0;
            const result = await settle(service.playBossOutro(row.index), 20_000);
            const travel = calls.slice(Math.max(0, calls.indexOf('intro')));
            // The dungeon the row names is the one entered, and the win is pressed once, after its intro.
            if (result !== null || !calls.includes(`run ${row.dungeonId}`) || !travel.includes('dev defeatAll')) {
                missed.push(`${row.id}: ${result} ${JSON.stringify(calls.filter(call => call.startsWith('run ') || call.startsWith('dev ')))}`);
            }
        }
        expect(missed).toEqual([]);
    });

    it('a floor that refuses the win (a party guest\'s) is the no-win outcome on the strip, with Retry behind it', async () => {
        const fixture = make();
        bossFloorWithIntro(fixture, 5 * POLL_MS);
        const { service, calls, pointIndex, devRefusals } = fixture;
        devRefusals.push('party-guest');

        expect(await settle(service.playBossOutro(pointIndex('act1.lugia')))).toBe('no-win');
        expect(calls.filter(call => call.startsWith('dev '))).toEqual(['dev defeatAll refused party-guest']);
        expect(service.outcome()).toEqual({ label: 'Traveling to Surrounded Sea boss floor for the outro', refusal: 'no-win' });
        expect(service.arrival()).toBeNull();
        expect(service.busy()).toBe(false);
    });

    it('Cancel while the intro is read ends it as the cancelled outcome, and nothing is pressed', async () => {
        const fixture = make();
        bossFloorWithIntro(fixture, 60 * 60_000);
        const { service, scene, calls, pointIndex } = fixture;

        const outro = service.playBossOutro(pointIndex('act1.lugia'));
        await tick(3_000);
        expect(calls).toContain('intro');
        expect(service.progress()?.label).toBe('Reading the intro on Surrounded Sea boss floor; the fight is won for you on the first turn');
        service.cancel();
        expect(await settle(outro)).toBe('cancelled');
        expect(scene.devAction).not.toHaveBeenCalled();
    });
});

describe('StoryDevService — what changed', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    it('a Set only reports the unlock delta, the beats, flags and clears the write made, and the features it opened', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex } = fixture;

        expect(service.lastChange()).toBeNull();
        expect(await settle(service.jumpTo(pointIndex('square.charter'), { travel: false }))).toBeNull();
        const change = service.lastChange()!;
        expect(change.label).toMatch(/^point \d+: S-1 The founding charter$/);
        expect(change.lines).toContain(`Dungeons unlocked: ${fixture.second.displayName}.`);
        // The feature's name comes from the pack; with none loaded, its id.
        expect(change.lines.find(line => line.startsWith('Features opened'))).toBe('Features opened: chat.');
        expect(change.lines.find(line => line.startsWith('Beats set'))).toContain('act1.guild-induction');
        expect(change.lines.find(line => line.startsWith('Flags set'))).toContain('bossFirstMet.tiny-woods');
        expect(change.lines).toContain('Clears recorded: Tiny Woods.');
        expect(change.diff.dungeons.added).toEqual([fixture.second.id]);
        expect(service.progress()).toBeNull();
    });

    it('a jump backwards reports what the wipe took away', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex } = fixture;

        await settle(service.jumpTo(pointIndex('square.charter'), { travel: false }));
        await settle(service.jumpTo(pointIndex('act1.bidoof'), { travel: false }));
        const lines = service.lastChange()!.lines;
        expect(lines).toContain(`Dungeons locked again: ${fixture.second.displayName}.`);
        expect(lines).toContain('Features closed again: chat.');
        expect(lines.find(line => line.startsWith('Beats cleared'))).toContain('act1.guild-induction');
        expect(lines).toContain('Clears removed: Tiny Woods.');
    });

    it('a Flags-tab edit reports its own change, with what it opened', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service } = fixture;

        expect(await service.setBeat('act1.guild-induction', true)).toBeNull();
        expect(service.lastChange()).toMatchObject({ label: 'beat act1.guild-induction marked played' });
        expect(service.lastChange()!.lines).toEqual(['Features opened: chat.', 'Beats set: act1.guild-induction.']);

        expect(await service.setFlag('x-flag', true)).toBeNull();
        expect(service.lastChange()!.lines).toEqual(['Flags set: x-flag.']);

        expect(await service.addClear('tiny-woods')).toBeNull();
        expect(service.lastChange()!.lines).toEqual([`Dungeons unlocked: ${fixture.second.displayName}.`, 'Clears recorded: Tiny Woods.']);

        expect(await service.setFlag('x-flag', true)).toBeNull();
        expect(service.lastChange()!.lines).toEqual(['Nothing changed.']);
    });

    it('a jump writes the camp ledger over the finished roster, so the next jump never reports the Partner\'s camp cleared (R77)', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, calls, record, pointIndex } = fixture;

        await settle(service.jumpTo(pointIndex('act1.first-graypatch'), { travel: false }));
        // The ledger ran after the whole write, with the Partner on the roster.
        expect(calls.lastIndexOf('camp ledger')).toBeGreaterThan(calls.lastIndexOf('quiz'));
        expect(record.flags.has('camp.owned.energetic-forest')).toBe(true);
        // A square entry runs the ledger too (`HubWorldScene`): the flag the next "before" holds.
        record.flags.add('camp.owned.energetic-forest');

        await settle(service.jumpTo(pointIndex('act1.first-graypatch') + 1, { travel: false }));
        const lines = service.lastChange()!.lines;
        expect(lines.join(' ')).not.toContain('camp.owned.');
    });
});

describe('StoryDevService — a jump keeps the team\'s levels (R75)', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    /** The slot's hero and Partner, as Dev tools -> Progress leaves them. */
    async function raise(fixture: ReturnType<typeof make>, hero: number, partner: number): Promise<void> {
        const roster = await fixture.save.getRoster();
        for (const entry of roster) {
            const level = entry.id === fixture.record.heroId ? hero : partner;
            await fixture.save.updateRosterEntry(entry.id, { level, xp: 0 });
        }
    }

    const levels = (fixture: ReturnType<typeof make>) => ({
        hero: fixture.record.roster.find(entry => entry.id === fixture.record.heroId)?.level,
        partner: fixture.record.roster.find(entry => entry.id === fixture.record.partnerId)?.level,
    });

    it('levels raised in the slot survive a jump to the first graypatch, and the report says they were kept', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex } = fixture;

        await settle(service.jumpTo(pointIndex('act1.bidoof'), { travel: false }));
        await raise(fixture, 30, 22);
        await settle(service.jumpTo(pointIndex('act1.first-graypatch'), { travel: false }));

        expect(levels(fixture)).toEqual({ hero: 30, partner: 22 });
        const hero = fixture.record.roster.find(entry => entry.id === fixture.record.heroId)!;
        expect(hero.xp).toBeGreaterThan(0);
        expect(service.lastChange()!.lines.at(-1)).toBe(
            'Team levels: Charmander Lv. 30 (kept from the slot; the point recommends Lv. 5), ' +
                'Pikachu Lv. 22 (kept from the slot; the point recommends Lv. 5).',
        );
    });

    it('a member below the recommendation is raised to it, and the report says why', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex } = fixture;

        await settle(service.jumpTo(pointIndex('act1.bidoof'), { travel: false }));
        await raise(fixture, 40, 1);
        await settle(service.jumpTo(pointIndex('act1.lugia'), { travel: false }));

        const after = levels(fixture);
        expect(after.hero).toBe(40);
        expect(after.partner).toBeGreaterThan(5);
        expect(service.lastChange()!.lines.at(-1)).toContain(`Pikachu Lv. ${after.partner} (the level the point recommends; the slot had Lv. 1)`);
    });

    it('a quest and the whole line follow the same rule', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, pointIndex } = fixture;

        await settle(service.jumpTo(pointIndex('act1.bidoof'), { travel: false }));
        await raise(fixture, 60, 55);
        await settle(service.jumpToQuest('whismur-frosty-echo', { mode: 'set' }));
        expect(levels(fixture)).toEqual({ hero: 60, partner: 55 });

        // The line's end recommends more than either held: the recommendation wins.
        await settle(service.jumpToEnd());
        const after = levels(fixture);
        expect(after.hero).toBeGreaterThan(60);
        expect(after.partner).toBe(after.hero);
        expect(service.lastChange()!.lines.at(-1)).toContain(`Charmander Lv. ${after.hero} (the level the point recommends; the slot had Lv. 60)`);
    });
});

describe('StoryDevService — a story quest, started or set', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    it('Start now writes the save to just before the quest, accepts it in the same write, reads its intro and enters its dungeon', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, save, dialogsOpened } = fixture;

        const result = await settle(service.jumpToQuest('whismur-frosty-echo', { mode: 'start' }));

        expect(result).toBeNull();
        // The chain's flag (the first quest claimed), the acceptance inside the write, then the travel.
        expect(save.setStoryFlag).toHaveBeenCalledWith('whismur_arc_started');
        expect(calls.indexOf('accept story-whismur-frosty-echo')).toBeGreaterThan(calls.indexOf('quiz'));
        expect(calls.indexOf('accept story-whismur-frosty-echo')).toBeLessThan(calls.indexOf('restart {}'));
        expect(dialogsOpened).toEqual([
            { data: { lines: ['story.quest.whismur-frosty-echo.intro.1', 'story.quest.whismur-frosty-echo.intro.2'] } },
        ]);
        expect(scene.openDebugRun).toHaveBeenCalledWith('frosty-forest');
        expect(calls.indexOf('run frosty-forest')).toBeGreaterThan(calls.indexOf('restart {}'));
        // The slot stands at the quest, not at a point of the line.
        expect(service.quest()).toBe('whismur-frosty-echo');
        expect(service.point()).toBeNull();
        expect(service.lastChange()?.label).toBe('quest "story.quest-title.whismur-frosty-echo"');
        expect(service.arrival()?.text).toContain('"story.quest-title.whismur-frosty-echo" is accepted (find-item on floor 4)');
    });

    it('Set progress here writes the same save and travels nowhere', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service, scene, calls, save } = fixture;

        const result = await settle(service.jumpToQuest('whismur-frosty-echo', { mode: 'set' }));

        expect(result).toBeNull();
        expect(save.setStoryFlag).toHaveBeenCalledWith('whismur_arc_started');
        expect(save.acceptMission).not.toHaveBeenCalled();
        expect(scene.scene.restart).not.toHaveBeenCalled();
        expect(scene.openDebugRun).not.toHaveBeenCalled();
        expect(calls).toContain('quiz');
        expect(service.quest()).toBe('whismur-frosty-echo');
        expect(service.arrival()).toBeNull();
        expect(service.lastChange()?.lines.find(line => line.startsWith('Flags set'))).toContain('whismur_arc_started');
    });

    it('stamps the beats a quest chain needs: its own requires.beat and a prerequisite\'s setsBeat', async () => {
        // No shipped quest uses beats yet: two fixtures join the catalog for
        // this test only (the dev service reads the catalog itself).
        const base = getStoryQuest('whismur-lost-sibling')!;
        const first: StoryQuestDef = {
            ...base,
            id: 'fixture-beat-first',
            requires: {},
            setsFlags: ['fixture_beat_first'],
            setsBeat: 'quest.fixture-beat-first',
        };
        const second: StoryQuestDef = {
            ...base,
            id: 'fixture-beat-second',
            requires: { quest: first.id, beat: 'square.post-intro' },
            setsFlags: ['fixture_beat_second'],
        };
        const catalog = STORY_QUESTS as StoryQuestDef[];
        catalog.push(first, second);
        try {
            const fixture = make();
            dispose = fixture.dispose;
            const { service, record } = fixture;

            const result = await settle(service.jumpToQuest(second.id, { mode: 'set' }));

            expect(result).toBeNull();
            expect(record.beats.has('square.post-intro')).toBe(true);
            expect(record.beats.has('quest.fixture-beat-first')).toBe(true);
            // The quest's own setsBeat is the claim's, not the setup's.
            expect(service.lastChange()?.lines.join('\n')).not.toContain('fixture-beat-second');
        } finally {
            catalog.splice(catalog.indexOf(first), 2);
        }
    });

    it('a quest nobody declares is the no-point refusal', async () => {
        const fixture = make();
        dispose = fixture.dispose;
        expect(await fixture.service.jumpToQuest('no-such-quest', { mode: 'start' })).toBe('no-point');
        expect(fixture.calls).toEqual([]);
    });
});

/**
 * R80: a station opened in a district waits for the map's arrival story.
 * The walker is free from the map's first frame, while the arrival moment
 * is still being asked; a station opened in that gap went under Spinda's
 * café scene (A2-2a), which then started over it, or was cut off by a
 * station that changes scene, and came back on the next arrival.
 */
describe('StoryDevService — a station waits for the arrival story (R80)', () => {
    let dispose: (() => void) | null = null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
        dispose?.();
        dispose = null;
        vi.useRealTimers();
        localStorage.clear();
    });

    /**
     * Entering the Guild Grounds: the walker free at once, the arrival asked
     * for `askMs`, then handed `beat`; a scene runs for `sceneMs` when
     * `scene` is set.
     */
    function intoGrounds(opts: { beat: string | null; scene: boolean; askMs: number; sceneMs?: number }) {
        const fixture = make();
        dispose = fixture.dispose;
        const { scene, calls } = fixture;
        const arrival = { settled: true, beat: null as string | null };
        Object.assign(scene, { arrivalStoryForDebug: () => ({ ...arrival }) });
        scene.transitionTo.mockImplementation(async (key: Scenes) => {
            calls.push(`enter ${key}`);
            scene.scene.key = key;
            arrival.settled = false;
            arrival.beat = null;
            setTimeout(() => {
                arrival.beat = opts.beat;
                if (!opts.scene) {
                    arrival.settled = true;
                    return;
                }
                scene.cutsceneActive = true;
                calls.push(`scene ${opts.beat}`);
                setTimeout(() => {
                    scene.cutsceneActive = false;
                    arrival.settled = true;
                    calls.push('scene over');
                }, opts.sceneMs ?? 0);
            }, opts.askMs);
        });
        return { ...fixture, arrival };
    }

    it('opens the station only once the café scene is over, however long it is read, and the banner names it', async () => {
        const { service, scene, calls } = intoGrounds({ beat: 'act2.cafe-visitor', scene: true, askMs: 5 * POLL_MS, sceneMs: 90_000 });

        const work = service.openStationIn(Scenes.DistrictNorth, 'casino');
        await tick(30 * POLL_MS);
        // Asked, then playing: nothing opened, and the strip says what it waits on.
        expect(scene.openStation).not.toHaveBeenCalled();
        expect(service.progress()?.label).toBe(
            'Opening the casino station, after A2-2a A legendary customer: due on this save, it plays on arrival first',
        );

        // Read for longer than the travel's own bound (60s): still no refusal.
        const result = await settle(work, 100_000);

        expect(result).toBeNull();
        expect(calls.slice(calls.indexOf(`enter ${Scenes.DistrictNorth}`))).toEqual([
            `enter ${Scenes.DistrictNorth}`,
            'scene act2.cafe-visitor',
            'scene over',
            'station casino',
        ]);
        expect(service.arrival()).toEqual({
            canFire: true,
            text: 'A2-2a A legendary customer (act2.cafe-visitor) is due on this save, so it played on arrival before the casino station opened. Mark it played on the Flags tab to skip it.',
        });
    });

    it('waits for the arrival to be answered even when it plays nothing, and says nothing about it', async () => {
        const { service, scene, calls } = intoGrounds({ beat: 'square.yard', scene: false, askMs: 8 * POLL_MS });

        const work = service.openStationIn(Scenes.DistrictNorth, 'casino');
        await tick(4 * POLL_MS);
        expect(scene.openStation).not.toHaveBeenCalled();

        expect(await settle(work)).toBeNull();
        expect(calls).toContain('station casino');
        expect(service.arrival()).toBeNull();
    });

    it('an arrival that never settles, with no scene playing, is the travel refusal and opens nothing', async () => {
        const { service, scene, arrival } = intoGrounds({ beat: null, scene: false, askMs: 1_000_000 });

        const result = await settle(service.openStationIn(Scenes.DistrictNorth, 'casino'), 70_000);

        expect(arrival.settled).toBe(false);
        expect(result).toBe('travel');
        expect(scene.openStation).not.toHaveBeenCalled();
    });
});

describe('StoryDevService — a boss in its own voice is a boss point (#5072 R55)', () => {
    let dispose: () => void = () => undefined;
    afterEach(() => dispose());

    it("lists each voiced boss as a cutscene point that names its voice, where it was a plain clear", () => {
        const fixture = make();
        dispose = fixture.dispose;
        const { service } = fixture;

        expect([...storyBossDungeons()].filter(id => id in GUARDIAN_VOICES).sort()).toEqual(Object.keys(GUARDIAN_VOICES).sort());
        for (const [dungeonId, voice] of Object.entries(GUARDIAN_VOICES)) {
            const row = service.points().find(point => point.id === `boss:${dungeonId}`);
            expect(row, dungeonId).toBeDefined();
            expect(row!.cutscene, dungeonId).toBe(true);
            expect(row!.title).toBe(`${voice.species} at ${getDungeonById(dungeonId)!.displayName}`);
            expect(row!.note).toBe(`The guardian template in ${voice.species}'s own voice, every visit (GUARDIAN_VOICES).`);
            expect(service.points().some(point => point.id === `clear:${dungeonId}`), dungeonId).toBe(false);
        }
        // A post-game guardian on the plain template is not on the line at all
        // (R59): nothing in the story names Craggy Coast (#47), so the line
        // never clears it.
        expect(service.points().some(point => point.dungeonId === 'craggy-coast')).toBe(false);
    });

    it('keeps the voiced guardians on the line as optional points, and nothing numbered 47 to 90 (R59)', () => {
        const fixture = make();
        dispose = fixture.dispose;
        const points = fixture.service.points();
        const index = (id: string) => getDungeonById(id)!.index;
        // All nine are Acts 2 and 3's optional dungeons (#28 to #45), on the story's path.
        for (const dungeonId of Object.keys(GUARDIAN_VOICES)) expect(index(dungeonId), dungeonId).toBeLessThanOrEqual(46);
        const dungeons = points.flatMap(point => (point.dungeonId ? [point.dungeonId] : []));
        expect(dungeons.filter(id => index(id) >= 47 && index(id) <= 90)).toEqual([]);
        // Harrowfield is point 100 (102 until the camp welcome joined the
        // tutorial's sitting and Persian's grant left the line, 2026-11-29;
        // 100 until Mewtwo's pay-off, A2-5e, joined it, 2026-12-13; 101 until
        // A3-4b became board jobs whose last claim records it, 2026-12-15),
        // and Calyrex comes straight after it (was point 147).
        const harrowfield = points.findIndex(point => point.beatId === 'act4.harrowfield');
        expect(harrowfield + 1).toBe(100);
        expect(points[harrowfield + 1].beatId).toBe('act4.calyrex');
    });
});
