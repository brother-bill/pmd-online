import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Scenes } from '../../../../shared/enums/scenes';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { STORY_DEV_BACKUP_KEY, StoryDevStateService } from '../../../../core/services/dev-state/story-dev-state.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { FeatureGateService } from '../feature-gate.service';
import { StoryStageService } from './story-stage.service';
import { REPLAY_POLL_MS, REPLAY_QUIET_MS, SceneLedgerStageService } from './scene-ledger-stage.service';
import type { StoryStep } from '../../lib/story-stage/story-timeline';

/**
 * A ledger replay stages its scene on a throwaway save and gives the real
 * one back whole (owner playtest 2026-11-29). Proved here over the real
 * `StoryDevStateService` (the parked save in localStorage) and a recording
 * stand-in for the shared stage, so every write, travel and the walk back
 * are seen in order.
 */

const REAL_BLOB = { profile: { money: 1234 }, roster: [] };

function step(kind: 'hub' | 'boss'): StoryStep {
    const home = kind === 'boss' ? ({ kind: 'boss', dungeonId: 'tiny-woods' } as const) : ({ kind: 'hub' } as const);
    return {
        kind: 'beat',
        index: 4,
        campaignId: 'act1',
        beat: { id: kind === 'boss' ? 'act1.bidoof' : 'act1.alakazam-sighting', home },
        adds: { beats: [], clears: [], flags: [], grants: [] },
    } as unknown as StoryStep;
}

function setup(opts: { company?: boolean; sceneKey?: string; runActive?: boolean; boss?: boolean; storyNames?: unknown; played?: () => boolean } = {}) {
    const calls: string[] = [];
    const reset = vi.fn();
    const scene = {
        scene: { key: opts.sceneKey ?? Scenes.DistrictSouth },
        sys: { settings: { data: { from: 'south-gate' } } },
        player: { inputLocked: false, sprite: { x: 412, y: 300, body: { reset } } },
        cutsceneActive: false,
    };
    let control = false;
    const stage = {
        stepOfBeat: vi.fn((beat: string) => (beat === 'act9.none' ? null : step(opts.boss ? 'boss' : 'hub'))),
        stateBefore: vi.fn(() => ({ beats: ['act1.awakening'], clears: [], flags: [], grants: [] })),
        levelFor: () => 7,
        teamLevels: async () => ({ hero: { level: 9, held: 9, recommended: 7 }, partner: { level: 7, held: 5, recommended: 7 } }),
        withLoopAsleep: async <T>(work: () => Promise<T>) => work(),
        writeState: vi.fn(async (_state: unknown, team: { leader: string }) => {
            calls.push(`write as ${team.leader}`);
        }),
        travelTo: vi.fn(async () => {
            calls.push('travel');
            return true;
        }),
        winBossFight: vi.fn(async () => {
            calls.push('win');
            return true;
        }),
        hasControl: () => control,
        leaveDungeonIfIn: vi.fn(async () => undefined),
        enterScene: vi.fn(async (key: string, _watch: unknown, data: object) => {
            calls.push(`enter ${key} ${JSON.stringify(data)}`);
            return true;
        }),
        waitForControl: vi.fn(async () => true),
        currentScene: () => scene,
    };
    const importBlob = vi.fn(async (blob: unknown, options: object) => {
        calls.push(`restore ${JSON.stringify(blob)} ${JSON.stringify(options)}`);
        return { recipesKept: 0, playtimeRaised: false, runsKept: 0 };
    });
    const queued = [{ id: 'kept' }];
    const settle = vi.fn(async () => undefined);
    const played = opts.played ?? (() => calls.includes('travel'));
    TestBed.configureTestingModule({
        providers: [
            { provide: StoryStageService, useValue: stage },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => ({ heroRosterId: 'h', partnerRosterId: 'p', quizNature: 'Calm', teamName: 'Embers', rankPoints: 0 }),
                    getRoster: async () => [
                        { id: 'h', species: 'Cyndaquil' },
                        { id: 'p', species: 'Totodile' },
                    ],
                    importBlob,
                },
            },
            { provide: SyncService, useValue: { buildSaveBlob: async () => structuredClone(REAL_BLOB) } },
            { provide: UnlockLedgerStore, useValue: { queued: async () => queued, settle } },
            { provide: ProgressService, useValue: { whenLoaded: async () => undefined } },
            { provide: ProgressionService, useValue: { refresh: async () => ({ dungeons: new Set() }) } },
            { provide: FeatureGateService, useValue: { refresh: async () => ({}) } },
            { provide: StoryStateService, useValue: { hasBeat: async () => played(), storyNames: async () => opts.storyNames ?? null } },
            { provide: DialogService, useValue: { closeAll: vi.fn(), hasOpenDialogs: () => false } },
            { provide: PartySessionService, useValue: { hasCompany: signal(opts.company ?? false) } },
            { provide: DungeonRunService, useValue: { isActive: () => opts.runActive ?? false } },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => calls.push(`crash ${String(error)}`) } },
        ],
    });
    const service = TestBed.inject(SceneLedgerStageService);
    return {
        service,
        stage,
        calls,
        reset,
        importBlob,
        settle,
        queued,
        scene,
        parked: TestBed.inject(StoryDevStateService),
        setControl: (on: boolean) => (control = on),
    };
}

describe('SceneLedgerStageService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it("calls the replay's two leads what this save's story calls them (owner 2027-01-02)", async () => {
        const reading = (name: string) => ({ name, own: null, byDefault: name });
        const t = setup({ storyNames: { player: reading('Ash'), partner: reading('Fletchinder') } });
        t.setControl(true);
        await t.service.replay('act1.alakazam-sighting', 'story.ledger.scene.act1-alakazam-sighting');
        // Eleven letters is a species, never a name: the throwaway's own default says it.
        expect(t.stage.writeState.mock.calls[0]?.[1]).toMatchObject({ storyNames: { player: 'Ash', partner: null } });
    });

    it('puts back the quiz natures the parked blob does not carry', async () => {
        const t = setup();
        const linked = { id: 'h', moves: ['Tackle', 'Leer'], moveLinks: [true], iqSkillsOff: ['Item Catcher'], quizNature: 'Calm' };
        vi.spyOn(TestBed.inject(SaveService), 'getRoster').mockResolvedValue([
            { ...linked, species: 'Cyndaquil' },
            { id: 'p', species: 'Totodile', moves: ['Scratch', 'Leer'], moveLinks: [false] },
        ] as never);
        t.setControl(true);
        await t.service.replay('act1.alakazam-sighting', 'story.ledger.scene.act1-alakazam-sighting');
        expect(t.importBlob).toHaveBeenCalledExactlyOnceWith(REAL_BLOB, { keepPlaytime: true, rosterLocal: [{ id: 'h', quizNature: 'Calm' }] });
    });

    it('puts back the move links and IQ switches a park of an older build kept beside its blob', async () => {
        const t = setup();
        const rosterLocal = [{ id: 'h', moves: ['Tackle', 'Leer'], moveLinks: [true], iqSkillsOff: ['Item Catcher'] }];
        t.setControl(true);
        const backup = t.parked.readBackup.bind(t.parked);
        vi.spyOn(t.parked, 'readBackup').mockImplementation(() => {
            const parked = backup();
            return parked && { ...parked, blob: { ...(parked.blob as object), rosterLocal } };
        });
        await t.service.replay('act1.alakazam-sighting', 'story.ledger.scene.act1-alakazam-sighting');
        expect(t.importBlob).toHaveBeenCalledExactlyOnceWith(REAL_BLOB, { keepPlaytime: true, rosterLocal });
    });

    it('stages a scene on a throwaway save, then puts the real one back and walks the player to where they stood', async () => {
        const t = setup();
        t.stage.travelTo.mockImplementationOnce(async () => {
            t.calls.push('travel');
            // The scene runs on the throwaway: the real save is parked as a replay's.
            expect(t.parked.replaying()).toBe(true);
            expect(t.parked.devSlot()).toBe(false);
            t.queued.push({ id: 'from-the-replay' });
            t.setControl(true);
            return true;
        });
        await expect(t.service.replay('act1.alakazam-sighting', 'story.ledger.scene.act1-alakazam-sighting')).resolves.toBe('replayed');
        expect(t.calls).toEqual([
            'write as Cyndaquil',
            'travel',
            `restore ${JSON.stringify(REAL_BLOB)} {"keepPlaytime":true}`,
            `enter ${Scenes.DistrictSouth} {"from":"south-gate"}`,
        ]);
        expect(t.stage.writeState).toHaveBeenCalledWith(
            { beats: ['act1.awakening'], clears: [], flags: [], grants: [] },
            { nature: 'Calm', leader: 'Cyndaquil', partner: 'Totodile', teamName: 'Embers' },
            expect.anything(),
            1,
        );
        // The throwaway's unlock-ledger rows are settled unsent; the real save's are kept.
        expect(t.settle).toHaveBeenCalledWith(['from-the-replay']);
        expect(t.reset).toHaveBeenCalledWith(412, 300);
        expect(t.parked.active()).toBe(false);
        expect(localStorage.getItem(STORY_DEV_BACKUP_KEY)).toBeNull();
        expect(t.service.status()).toBeNull();
    });

    it('replays a boss scene on its arena without a fight: the win is pressed for the outro', async () => {
        const t = setup({ boss: true, played: () => t.calls.includes('win') });
        t.setControl(true);
        await expect(t.service.replay('act1.bidoof', 'story.ledger.scene.act1-bidoof')).resolves.toBe('replayed');
        expect(t.calls.slice(0, 3)).toEqual(['write as Cyndaquil', 'travel', 'win']);
        expect(t.stage.leaveDungeonIfIn).toHaveBeenCalled();
        expect(t.calls.some(call => call.startsWith('restore'))).toBe(true);
    });

    it("waits out a boss floor's run settlement: the real save comes back only once its results are up", async () => {
        const t = setup({ boss: true, played: () => t.calls.includes('win') });
        t.setControl(true);
        t.stage.travelTo.mockImplementation(async () => {
            t.calls.push('travel');
            t.scene.scene.key = Scenes.Dungeon;
            return true;
        });
        (t.scene as { settlingRun?: boolean }).settlingRun = true;
        const replay = t.service.replay('act1.bidoof', 'story.ledger.scene.act1-bidoof');
        await new Promise(resolve => setTimeout(resolve, REPLAY_QUIET_MS + 4 * REPLAY_POLL_MS));
        expect(t.calls).toContain('win');
        expect(t.calls.some(call => call.startsWith('restore')), 'nothing is put back under a settlement').toBe(false);
        expect(t.stage.leaveDungeonIfIn).not.toHaveBeenCalled();
        (t.scene as { settlingRun?: boolean }).settlingRun = false;
        await expect(replay).resolves.toBe('replayed');
        expect(t.calls.some(call => call.startsWith('restore'))).toBe(true);
    }, 15_000);

    it('Leave replay ends it at once and still puts everything back', async () => {
        const t = setup({ played: () => false });
        const running = t.service.replay('act1.alakazam-sighting', 'story.ledger.scene.act1-alakazam-sighting');
        await vi.waitFor(() => expect(t.service.status()?.phase).toBe('playing'));
        t.service.leave();
        await expect(running).resolves.toBe('left');
        expect(t.calls.at(-2)).toContain('restore');
        expect(t.calls.at(-1)).toBe(`enter ${Scenes.DistrictSouth} {"from":"south-gate"}`);
        expect(t.parked.active()).toBe(false);
    });

    it('a travel that never came up still puts the real save back', async () => {
        const t = setup();
        t.stage.travelTo.mockResolvedValueOnce(false);
        await expect(t.service.replay('act1.alakazam-sighting', 'k')).resolves.toBe('travel');
        expect(t.importBlob).toHaveBeenCalledOnce();
        expect(t.parked.active()).toBe(false);
    });

    it('stages nothing when the real save cannot be parked', async () => {
        const t = setup();
        vi.spyOn(t.parked, 'writeBackup').mockReturnValue(false);
        await expect(t.service.replay('act1.alakazam-sighting', 'k')).resolves.toBe('backup');
        expect(t.stage.writeState).not.toHaveBeenCalled();
        expect(t.importBlob).not.toHaveBeenCalled();
    });

    it('never stages in company, from a dungeon floor, or over a parked save', () => {
        expect(setup({ company: true }).service.blocker()).toBe('company');
        TestBed.resetTestingModule();
        expect(setup({ sceneKey: Scenes.Dungeon }).service.blocker()).toBe('dungeon');
        TestBed.resetTestingModule();
        const t = setup();
        expect(t.service.blocker()).toBeNull();
        t.parked.writeBackup({ save: {} });
        expect(t.service.blocker()).toBe('busy');
        t.parked.clearBackup();
    });

    it('stages only a beat that has a place on the story line', () => {
        const { service } = setup();
        expect(service.canStage('act1.alakazam-sighting')).toBe(true);
        expect(service.canStage('act9.none')).toBe(false);
    });

    it("puts a replay's parked save back at boot, before anything plays", async () => {
        const t = setup();
        t.parked.writeBackup({ save: REAL_BLOB, ledgerQueued: ['kept'] }, new Date(), 'replay');
        t.service.start();
        await vi.waitFor(() => expect(t.parked.active()).toBe(false));
        expect(t.importBlob).toHaveBeenCalledWith(REAL_BLOB, { keepPlaytime: true });
    });

    it("leaves the story browser's dev slot alone at boot", async () => {
        const t = setup();
        t.parked.writeBackup({ save: REAL_BLOB }, new Date(), 'dev');
        t.service.start();
        await Promise.resolve();
        expect(t.importBlob).not.toHaveBeenCalled();
        expect(t.parked.devSlot()).toBe(true);
        t.parked.clearBackup();
    });
});
