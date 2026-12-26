import { emptyCampaignsRecord } from '../lib/story-record';
import { STORY_RECORD_VERSION } from '../lib/story-record';
import { TestBed } from '@angular/core/testing';
import { StoryDirectorService } from './story-director.service';
import { StoryStateService } from './story-state.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { TranslationService } from '@singularity/ngx-utils';
import {
    clearStoryCampaigns,
    registerStoryCampaign,
} from '../lib/campaign-registry';
import { installBuiltInStoryCampaigns } from '../lib/campaigns';
import { defineCampaign } from '../lib/campaign';
import { MAX_BEAT_DEFERRALS } from '../lib/story-director';
import { Scenes } from '../../../shared/enums/scenes';
import { beachOwed } from '../scenes/beach-intro/intro-owed';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { ACT2_CAMPAIGN } from '../lib/campaigns/act2.campaign';
import { ACT2_EPILOGUE_CAMPAIGN } from '../lib/campaigns/act2-epilogue.campaign';
import { ACT3_CAMPAIGN } from '../lib/campaigns/act3.campaign';
import { ACT3_EPILOGUE_CAMPAIGN } from '../lib/campaigns/act3-epilogue.campaign';
import { ACT4_CAMPAIGN } from '../lib/campaigns/act4.campaign';
import { ACT4_EPILOGUE_CAMPAIGN } from '../lib/campaigns/act4-epilogue.campaign';
import { PARTY_POST_HANDOVER_BEAT, PARTY_POST_RETURN_BEAT, partyPostKeeper } from '../../../shared/lib/party-post-keeper/party-post-keeper';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/**
 * A profile good enough for the director: the story record plus the two
 * fields its gate snapshot reads. `mutateProfile` merges the way the real
 * one does, so a write that spreads a stale record is caught here.
 */
interface FakeProfile {
    rankPoints: number;
    storyFlags: Record<string, boolean>;
    story?: Record<string, unknown>;
}

function configure(profile: FakeProfile, cleared: string[] = []) {
    const state = { profile } as { profile: FakeProfile };
    const saveProfile = {
        getProfile: async () => state.profile,
        updateProfile: async (patch: Partial<FakeProfile>) => {
            state.profile = { ...state.profile, ...patch };
            return state.profile;
        },
        mutateProfile: async <T,>(
            mutate: (current: FakeProfile) => { patch: Partial<FakeProfile>; result: T },
        ) => {
            const { patch, result } = mutate(state.profile);
            if (Object.keys(patch).length > 0) {
                state.profile = { ...state.profile, ...patch };
            }
            return result;
        },
        setStoryFlag: async (flag: string, value = true) => {
            state.profile = {
                ...state.profile,
                storyFlags: { ...state.profile.storyFlags, [flag]: value },
            };
        },
    };

    // `markBeat` now also writes an unlock-audit row (owner 2026-09-21), and
    // `UnlockLedgerStore` injects the real `DatabaseService` unless something
    // says otherwise — which in jsdom never opens, so every beat would spend
    // the store's whole 2s budget waiting for it.
    const db = fakeDatabaseService();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: db.service },
            { provide: SaveService, useValue: saveProfile },
            {
                provide: ProgressService,
                useValue: {
                    whenLoaded: async () => {},
                    isCleared: (id: string) => cleared.includes(id),
                },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });

    return {
        director: TestBed.inject(StoryDirectorService),
        storyState: TestBed.inject(StoryStateService),
        read: () => state.profile,
        unlockRows: db.collections.pmdUnlockLedger.rows,
    };
}

const HUB = { kind: 'hub-enter' } as const;
/** The bulletin board's moment: §10.1's letter and charter are its notices (doc 70 item 15, #6490). */
const BOARD = { kind: 'station', where: 'board' } as const;
/** Arriving on the beach (`BeachIntroScene`) — the cold open's home. */
const BEACH = { kind: 'hub-enter', where: Scenes.BeachIntro } as const;

afterEach(() => {
    clearStoryCampaigns();
    installBuiltInStoryCampaigns();
});

describe('StoryDirectorService (doc 35 §2)', () => {
    it('a brand-new save is offered the awakening on the beach, and only there', async () => {
        const { director } = configure({ rankPoints: 0, storyFlags: {} });
        const answer = await director.moment(BEACH);
        expect(answer.due?.beat.id).toBe('act1.awakening');
        expect(answer.due?.delivery).toBe('home');
        // Never pushed: the square is not handed it, and hands out nothing
        // else ahead of it either.
        expect((await director.moment(HUB)).due).toBeNull();
    });

    it('hands out nothing, and writes nothing, during a developer map preview', async () => {
        const { director, read } = configure({ rankPoints: 0, storyFlags: {} });
        const preview = TestBed.inject(MapPreviewStateService);
        preview.begin('cutscene:beach');
        const before = JSON.stringify(read());
        const answer = await director.moment(BEACH);
        expect(answer).toEqual({ due: null, nudgeKeys: [] });
        expect(JSON.stringify(read())).toBe(before);
        // And the beat is still owed once the preview ends.
        preview.end();
        expect((await director.moment(BEACH)).due?.beat.id).toBe('act1.awakening');
    });

    it('a save that saw the old square cold open is never sent to the beach', async () => {
        // The shape every returning player has: the "Is your name Anthony?"
        // scene wrote this beat, its flat mirror and its choice.
        const { director, storyState } = configure({
            rankPoints: 0,
            storyFlags: { 'act1-awakening': true },
            story: {
                beats: { 'spine.act1.awakening': true },
                choices: { 'spine.awakening-anthony': 'no' },
                witnessed: {},
            },
        });
        // Its record predates the tutorial, so the migration stamps the
        // rescue too and the plea is not owed either.
        expect(await beachOwed(storyState, { getStoryFlag: async () => false })).toBeNull();
        expect((await director.moment(BEACH)).due).toBeNull();
    });

    it('a save that woke on the beach but met the plea in the square goes back to the beach for it', async () => {
        // The old order (until 2026-10-17): beach, then the plea in the
        // square. A current record with the awakening and no rescue owes the
        // plea, and the beach plays it; the square is handed the rescue only
        // to settle it once the child is found.
        const { director, storyState } = configure({
            rankPoints: 0,
            storyFlags: { 'act1-awakening': true },
            story: { v: 3, beats: { 'spine.act1.awakening': true }, choices: {}, witnessed: {} },
        });
        // The real beat reads; the cast (a roster this fake save has not got)
        // is `intro-owed.spec`'s.
        const story = { hasBeat: (beat: string) => storyState.hasBeat(beat), cast: async () => ({}) };
        expect(await beachOwed(story, { getStoryFlag: async () => false })).toBe('plea');
        // The cold open is spent; the beach does not raise a moment for the
        // plea (the rescue's home is the square, which settles it).
        expect((await director.moment(HUB)).due?.beat.id).toBe('act1.tutorial');
    });

    it('pushes the guild induction once the player has had a hub entry to find it', async () => {
        const { director } = configure(
            {
                rankPoints: 0,
                storyFlags: {},
                story: {
                    beats: {
                        'spine.act1.awakening': true,
                        'spine.act1.bidoof': true,
                        'spine.act1.alakazam-sighting': true,
                    },
                    choices: {},
                    witnessed: {},
                },
            },
            ['tiny-woods'],
        );

        // Patience 1: the first hub entry leaves it at the desk (but nudges),
        // the second brings Ampharos into the square. This is the whole
        // "less opt-in" change, in one test.
        const first = await director.moment(HUB);
        expect(first.due).toBeNull();
        expect(first.nudgeKeys).toContain('story.campaign.nudge.guild-induction');

        const second = await director.moment(HUB);
        expect(second.due?.beat.id).toBe('act1.guild-induction');
        expect(second.due?.delivery).toBe('push');
        expect(second.due?.dismissible).toBe(true);
        expect(second.due?.summonsKey).toBe('story.campaign.summons.guild-induction');
    });

    it('a player who walks to the desk still gets it there, first time', async () => {
        const { director } = configure(
            {
                rankPoints: 0,
                storyFlags: {},
                story: {
                    beats: {
                        'spine.act1.awakening': true,
                        'spine.act1.alakazam-sighting': true,
                    },
                    choices: {},
                    witnessed: {},
                },
            },
            ['tiny-woods'],
        );
        const answer = await director.moment({ kind: 'station', where: 'guild' });
        expect(answer.due?.beat.id).toBe('act1.guild-induction');
        expect(answer.due?.delivery).toBe('home');
    });

    it('dismissing a push writes a deferral and no beat', async () => {
        const { director, read } = configure(
            {
                rankPoints: 0,
                storyFlags: {},
                story: {
                    beats: {
                        'spine.act1.awakening': true,
                        'spine.act1.alakazam-sighting': true,
                    },
                    choices: {},
                    witnessed: {},
                },
            },
            ['tiny-woods'],
        );
        await director.moment(HUB);
        const pushed = await director.moment(HUB);
        expect(pushed.due).not.toBeNull();

        await director.dismissed(pushed.due!);
        const story = read().story as {
            beats: Record<string, boolean>;
            campaigns: { byId: Record<string, { deferred?: Record<string, number> }> };
        };
        expect(story.beats['spine.act1.guild-induction']).toBeUndefined();
        expect(story.campaigns.byId['act1'].deferred?.['act1.guild-induction']).toBe(1);
        expect(MAX_BEAT_DEFERRALS).toBeGreaterThan(1);
    });

    it('a beat whose save is swapped under it (a scene ledger replay put back) writes nothing more', async () => {
        const { director, read } = configure({ rankPoints: 0, storyFlags: {} });
        const due = (await director.moment(BEACH)).due!;
        const parked = TestBed.inject(StoryDevStateService);
        const before = JSON.stringify(read());
        // The replay's backup is taken and dropped between the scene's start
        // and its bookkeeping: the chain must not land on the save now in use.
        const playing = director.played(due, () => {
            parked.writeBackup({}, new Date(), 'replay');
            parked.clearBackup();
            return true;
        });
        await playing;
        expect(JSON.stringify(read())).toBe(before);
    });

    it('playing a beat marks it and never re-offers it', async () => {
        const { director, read, unlockRows } = configure({ rankPoints: 0, storyFlags: {} });
        const first = await director.moment(BEACH);
        await director.played(first.due!);

        const story = read().story as { beats: Record<string, boolean> };
        expect(story.beats['spine.act1.awakening']).toBe(true);
        // …and exactly one audit row for it (owner 2026-09-21). Beats gate
        // regions, dungeons and town features, so a beat IS an unlock — but
        // `markBeat` is idempotent and several flows re-call it, so only the
        // first time counts. A ledger full of repeats buries the one row that
        // meant something.
        expect(unlockRows.filter(row => row['kind'] === 'story-beat')).toHaveLength(1);
        expect(unlockRows[0]).toMatchObject({ unlockId: 'act1.awakening' });
        // The flat legacy mirror still happens — nothing about the push model
        // changed how a beat is recorded (doc 35 §8).
        expect(read().storyFlags['act1-awakening']).toBe(true);

        const again = await director.moment(BEACH);
        expect(again.due?.beat.id).not.toBe('act1.awakening');
    });

    it('status() reports each campaign, and the square is locked until induction', async () => {
        const { director } = configure({ rankPoints: 0, storyFlags: {} });
        const rows = await director.status();
        // Act 2 is released (doc 68 §3.2), so real play lists it, after the square.
        // Act 3 and its epilogue are released too (doc 70, part 2), and Act 4 and its (doc 71, part 2).
        expect(rows.map(row => row.campaign.id)).toEqual(['act1', 'square', 'act2', 'act2-epilogue', 'act3', 'act3-epilogue', 'act4', 'act4-epilogue']);
        expect(rows[0]).toMatchObject({ active: true, started: false, complete: false });
        expect(rows[1].active).toBe(false);
    });

    it('status() stamps a legacy finished save as complete, then writes nothing', async () => {
        const required = [
            'act1.awakening',
            'act1.bidoof',
            'act1.alakazam-sighting',
            'act1.guild-induction',
            'act1.first-graypatch',
            'act1.vignette-bell',
            'act1.mewtwo',
            'act1.lugia',
        ];
        const { director, read } = configure({
            rankPoints: 0,
            storyFlags: {},
            story: {
                beats: Object.fromEntries(required.map(id => [`spine.${id}`, true])),
                choices: {},
                witnessed: {},
            },
        });

        const rows = await director.status();
        expect(rows[0].complete).toBe(true);
        expect(rows[0].completedAt).toBeTruthy();
        expect(rows[0].played).toBe(rows[0].total);

        const stampedAt = rows[0].completedAt;
        const again = await director.status();
        // Derived and idempotent — a second look does not re-stamp.
        expect(again[0].completedAt).toBe(stampedAt);
        expect((read().story as { v: number }).v).toBe(STORY_RECORD_VERSION);
    });

    it('a DLC campaign registered at runtime runs after the main story', async () => {
        registerStoryCampaign(
            defineCampaign({
                id: 'dlc-test',
                order: 100,
                nameKey: 'story.campaign.act1.name',
                gate: { kind: 'beat', beat: 'act1.complete' },
                completionBeat: 'dlc-test.complete',
                beats: [{ id: 'dlc-test.arrival', home: { kind: 'hub' }, patience: 0 }],
            }),
        );

        const finished = {
            rankPoints: 0,
            storyFlags: {},
            story: {
                beats: Object.fromEntries(
                    [
                        'act1.awakening',
                        'act1.bidoof',
                        'act1.alakazam-sighting',
                        'act1.guild-induction',
                        'act1.first-graypatch',
                        'act1.vignette-bell',
                        'act1.mewtwo',
                        'act1.wrongness-posted',
                        'act1.lugia',
                        'act1.complete',
                        'square.charter',
                        'square.chat-intro',
                        'square.plot',
                        'square.pond',
                        'square.yard',
                        'square.post-intro',
                    ].map(id => [`spine.${id}`, true]),
                ),
                choices: {},
                witnessed: {},
            },
        };
        // Act 2 opens on the same gate and has the lower order, so the main
        // story comes first: its opening beat is due before the DLC's.
        const { director: first } = configure(finished);
        expect((await first.moment(HUB)).due?.beat.id).toBe('act2.team-alakazam');

        // With Act 2 finished, the DLC's arrival is next.
        TestBed.resetTestingModule();
        const { director } = configure({
            ...finished,
            story: {
                ...finished.story,
                beats: {
                    ...finished.story.beats,
                    ...Object.fromEntries(ACT2_CAMPAIGN.beats.map(b => [`spine.${b.id}`, true])),
                    'spine.act2.complete': true,
                    // …and its epilogue (order 25, also before the DLC's 100).
                    ...Object.fromEntries(ACT2_EPILOGUE_CAMPAIGN.beats.map(b => [`spine.${b.id}`, true])),
                    // …and Act 3 (30) and its epilogue (35), released since part 2.
                    ...Object.fromEntries(ACT3_CAMPAIGN.beats.map(b => [`spine.${b.id}`, true])),
                    'spine.act3.complete': true,
                    ...Object.fromEntries(ACT3_EPILOGUE_CAMPAIGN.beats.map(b => [`spine.${b.id}`, true])),
                    // …and Act 4 (40) and its epilogue (45), released with part 2.
                    ...Object.fromEntries(ACT4_CAMPAIGN.beats.map(b => [`spine.${b.id}`, true])),
                    'spine.act4.complete': true,
                    ...Object.fromEntries(ACT4_EPILOGUE_CAMPAIGN.beats.map(b => [`spine.${b.id}`, true])),
                },
            },
        }, ['apple-woods', 'rock-path', 'side-path', 'forest-path', 'uproar-forest', 'silent-chasm']);
        const answer = await director.moment(HUB);
        expect(answer.due?.beat.id).toBe('dlc-test.arrival');
    });

    it('never reads the network — every input is the local profile', async () => {
        // Guard for doc 21 §6 OFF-1. The only injected collaborators are the
        // local save and the local progress cache; if a fetch is ever added,
        // this TestBed (which provides neither an HttpClient nor an API
        // service) stops resolving and the test fails loudly.
        const { director } = configure({ rankPoints: 0, storyFlags: {} });
        await expect(director.moment(HUB)).resolves.toBeTruthy();
    });
});

describe("StoryDirectorService.vowLog (the Team Log's In your own words)", () => {
    it('reads the answered vows off the save, in story order, without writing', async () => {
        const { director, storyState, read } = configure({
            rankPoints: 0,
            storyFlags: {},
            story: {
                beats: { 'spine.act4.unbinding': true },
                choices: { 'spine.vow-2': 'both', 'spine.vow-1': 'yes', 'spine.vow-3': 'nonsense' },
                witnessed: {},
            },
        });
        // A save with no cast yet: the rows still show, with no name to put in them.
        vi.spyOn(storyState, 'peekCast').mockResolvedValue(null);
        const before = JSON.stringify(read());
        const log = await director.vowLog();
        expect(log.rows.map(row => row.id)).toEqual(['vow-1', 'vow-2', 'kept']);
        expect(log.partner).toBeNull();
        expect(JSON.stringify(read())).toBe(before);
    });

    it('never throws: a failed read is reported and shows nothing', async () => {
        const { director } = configure({ rankPoints: 0, storyFlags: {} });
        const reports = TestBed.inject(CrashReportService);
        const reported = vi.fn();
        vi.spyOn(reports, 'reportRejection').mockReturnValue(reported);
        vi.spyOn(TestBed.inject(SaveService), 'getProfile').mockRejectedValue(new Error('closed'));
        await expect(director.vowLog()).resolves.toEqual({ rows: [], partner: null });
        expect(reports.reportRejection).toHaveBeenCalledWith('story-director/vow-log');
        expect(reported).toHaveBeenCalled();
    });

    it("names the Partner fielded now, for Vow 2's look", async () => {
        const { director, storyState } = configure({
            rankPoints: 0,
            storyFlags: {},
            story: { beats: {}, choices: { 'spine.vow-2': 'look' }, witnessed: {} },
        });
        const partner = { rosterId: 'p', species: 'Pikachu', dexNo: 25, name: 'Sparky', shiny: false };
        vi.spyOn(storyState, 'peekCast').mockResolvedValue({
            original: { hero: { ...partner, name: 'Hero' }, partner },
            current: { hero: { ...partner, name: 'Hero' }, partner },
        });
        expect(await director.vowLog()).toEqual({
            rows: [{ id: 'vow-2', headingKey: 'story.square.log.story.vows.wells', answerKey: 'story.keeper.arceus.first.vow.ask-opt.look' }],
            partner: 'Sparky',
        });
    });
});

describe('StoryStateService campaign state (doc 35 §8)', () => {
    it('migrates a v1 record on first read without losing a beat', async () => {
        const { storyState, read } = configure({
            rankPoints: 0,
            storyFlags: { 'act1-awakening': true },
            story: {
                beats: { 'spine.act1.awakening': true },
                choices: { 'spine.awakening-anthony': 'yes' },
                witnessed: {},
            },
        });

        expect(await storyState.hasBeat('act1.awakening')).toBe(true);
        expect(await storyState.getChoice('awakening-anthony')).toBe('yes');
        expect(await storyState.campaignsRecord()).toEqual({ rest: 0, byId: {} });

        // The read alone writes nothing: migration is on read, and a write
        // per hub entry that changes nothing is a write per hub entry.
        expect((read().story as { v?: number }).v).toBeUndefined();

        // …and the first real write carries the version forward.
        await storyState.markBeat('act1.bidoof');
        const story = read().story as { v: number; beats: Record<string, boolean> };
        expect(story.v).toBe(STORY_RECORD_VERSION);
        expect(story.beats['spine.act1.awakening']).toBe(true);
        expect(story.beats['spine.act1.bidoof']).toBe(true);
        expect(story.beats['spine.act1.tutorial']).toBe(true);
    });

    it('a scoped reset clears that campaign’s scheduling state too', async () => {
        const { storyState, read } = configure({
            rankPoints: 0,
            storyFlags: { 'act1-awakening': true, 'square-charter': true },
            story: {
                v: 2,
                beats: { 'spine.act1.awakening': true, 'spine.square.charter': true },
                choices: {},
                witnessed: {},
                campaigns: {
                    rest: 2,
                    byId: {
                        act1: { deferred: { 'act1.guild-induction': 2 } },
                        square: { deferred: { 'square.pond': 1 } },
                    },
                },
            },
        });

        await storyState.resetStory('act1');
        const story = read().story as {
            beats: Record<string, boolean>;
            campaigns: { rest: number; byId: Record<string, unknown> };
        };
        expect(story.beats['spine.act1.awakening']).toBeUndefined();
        expect(story.beats['spine.square.charter']).toBe(true);
        // A reset that left `deferred` behind would replay Act 1 with its
        // pushes already spent.
        expect(story.campaigns.byId['act1']).toBeUndefined();
        expect(story.campaigns.byId['square']).toBeDefined();
        expect(story.campaigns.rest).toBe(0);
    });

    it('a full reset empties the campaigns container', async () => {
        const { storyState, read } = configure({
            rankPoints: 0,
            storyFlags: { 'act1-awakening': true },
            story: {
                v: 2,
                beats: { 'spine.act1.awakening': true },
                choices: {},
                witnessed: {},
                campaigns: { rest: 2, byId: { act1: { deferred: { x: 3 } } } },
            },
        });
        await storyState.resetStory();
        const story = read().story as {
            beats: Record<string, boolean>;
            campaigns: { rest: number; byId: Record<string, unknown> };
        };
        expect(story.beats).toEqual({});
        expect(story.campaigns).toEqual({ rest: 0, byId: {} });
        expect(read().storyFlags).toEqual({});
    });
});

describe('captured tutorial completion profile ownership', () => {
    it.each(['beat-read', 'profile-queue'] as const)('refuses completion retired during the actual %s boundary', async boundary => {
        installBuiltInStoryCampaigns();
        const fake = fakeDatabaseService({ profile: [{ id: 'main', teamName: 'Original', money: 0, rankPoints: 0,
            storyFlags: {}, story: { v: 3, beats: { 'spine.act1.awakening': true }, choices: {}, witnessed: {},
                campaigns: emptyCampaignsRecord() } }] });
        const database: DatabaseService = fake.service;
        TestBed.configureTestingModule({ providers: [
            { provide: DatabaseService, useValue: database },
            { provide: ProgressService, useValue: { whenLoaded: async () => undefined, isCleared: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ] });
        const save = TestBed.inject(SaveService), story = TestBed.inject(StoryStateService), director = TestBed.inject(StoryDirectorService);
        const { due } = await director.moment({ kind: 'hub-enter' });
        expect(due?.beat.id).toBe('act1.tutorial');
        let finish!: () => void; let started!: () => void;
        const held = new Promise<void>(resolve => { finish = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        let blocker: Promise<unknown> | undefined;
        if (boundary === 'beat-read') {
            const has = story.hasBeat.bind(story);
            vi.spyOn(story, 'hasBeat').mockImplementationOnce(async beat => { const result = await has(beat); started(); await held; return result; });
        } else {
            blocker = save['queueProfileWrite'](async () => held);
            const mutate = save.mutateProfile.bind(save);
            vi.spyOn(save, 'mutateProfile').mockImplementationOnce(async update => { started(); return mutate(update); });
        }
        let alive = true;
        const completion = database.withSaveMutation(database.saveGeneration, () => alive, owned => director.played(due!, owned));
        await entered; alive = false; finish(); await blocker; await completion;
        const profile = await save.getProfile();
        expect(profile.story?.beats?.['spine.act1.tutorial']).not.toBe(true);
        expect(profile.storyFlags['act1-tutorial']).not.toBe(true);
        expect(fake.collections.pmdUnlockLedger.rows.some(row => row['unlockId'] === 'act1.tutorial')).toBe(false);
    });
});

describe("Act 2 key scenes and Jirachi's Week (doc 68 §2.6, §3.7, §3.8)", () => {
    /** Only Act 2 registered, so nothing of Act 1 or the square competes for the square. */
    function act2Only(profile: FakeProfile) {
        clearStoryCampaigns();
        // As if shipped: these tests are about how Act 2 plays once released.
        registerStoryCampaign({ ...ACT2_CAMPAIGN, released: true });
        const clock = { today: '2026-11-03', trusted: true };
        TestBed.overrideProvider(GAME_CLOCK, {
            useValue: { gameDay: () => clock.today, trusted: () => clock.trusted, now: () => new Date() },
        });
        return { ...configure(profile), clock };
    }

    const afterAct1 = (): FakeProfile => ({
        rankPoints: 0,
        storyFlags: {},
        story: { beats: { 'spine.act1.complete': true }, choices: {}, witnessed: {} },
    });

    it('plays one day per game day, stamps the day it played, and never two on one day', async () => {
        const { director, read, clock } = act2Only(afterAct1());

        // Team Alakazam come first (priority 90), the same day as day 1.
        const alakazam = (await director.moment(HUB)).due;
        expect(alakazam?.beat.id).toBe('act2.team-alakazam');
        await director.played(alakazam!);

        const day1 = (await director.moment(HUB)).due;
        expect(day1?.beat.id).toBe('act2.jirachi-day-1');
        await director.played(day1!);

        const story = read().story as { witnessed: Record<string, boolean>; choices: Record<string, string> };
        expect(story.witnessed['spine.act2.jirachi-day-1']).toBe(true);
        expect(story.choices['spine.clock.act2.jirachi-day-1']).toBe('2026-11-03');

        // Same game day: Jirachi sleeps; day 2 waits for tomorrow.
        expect((await director.moment(HUB)).due).toBeNull();
        expect(await director.jirachiWeek()).toMatchObject({ played: 1, next: 2, waiting: 'tomorrow', asleepOnStone: true });

        // Offline the next day: the device's own game day is enough.
        clock.today = '2026-11-04';
        clock.trusted = false;
        expect(director.clockReading()).toEqual({ today: '2026-11-04', source: 'local' });
        const day2 = (await director.moment(HUB)).due;
        expect(day2?.beat.id).toBe('act2.jirachi-day-2');
        await director.played(day2!);
        expect((read().story as { choices: Record<string, string> }).choices['spine.clock.act2.jirachi-day-2']).toBe('2026-11-04');
    });

    describe('a full clear brings the next day forward (owner 2026-12-06, #5705)', () => {
        const choicesOf = (read: () => FakeProfile) => (read().story as { choices: Record<string, string> }).choices;
        const clearStamp = (read: () => FakeProfile, day: number) => choicesOf(read)[`spine.clock-clear.act2.jirachi-day-${day}`];

        async function throughDay1(director: StoryDirectorService) {
            for (const id of ['act2.team-alakazam', 'act2.jirachi-day-1']) {
                const due = (await director.moment(HUB)).due;
                expect(due?.beat.id).toBe(id);
                await director.played(due!);
            }
        }

        it('a clear on the day a day played makes the next one due, and one clear moves the week one day', async () => {
            const { director, read } = act2Only(afterAct1());
            await throughDay1(director);
            expect((await director.moment(HUB)).due).toBeNull();
            expect(await director.jirachiWeek()).toMatchObject({ next: 2, waiting: 'tomorrow', clearBringsForward: true });

            await director.recordFullClear();
            expect(clearStamp(read, 1)).toBe('2026-11-03');
            expect(await director.jirachiWeek()).toMatchObject({ next: 2, waiting: null, clearBringsForward: false });
            const day2 = (await director.moment(HUB)).due;
            expect(day2?.beat.id).toBe('act2.jirachi-day-2');
            await director.played(day2!);

            // The clear was spent on day 2: day 3 waits for tomorrow or another clear.
            expect((await director.moment(HUB)).due).toBeNull();
            expect(await director.jirachiWeek()).toMatchObject({ played: 2, next: 3, waiting: 'tomorrow', clearBringsForward: true });

            await director.recordFullClear();
            expect(clearStamp(read, 2)).toBe('2026-11-03');
            const day3 = (await director.moment(HUB)).due;
            expect(day3?.beat.id).toBe('act2.jirachi-day-3');
            await director.played(day3!);

            // Day 4, the Lantern Festival, keeps the game day: a clear records nothing for it.
            await director.recordFullClear();
            expect(clearStamp(read, 3)).toBeUndefined();
            expect(await director.dueBeat('act2.jirachi-day-4')).toBeNull();
            expect(await director.jirachiWeek()).toMatchObject({ next: 4, waiting: 'tomorrow', clearBringsForward: false });
        });

        it('a clear before a day played does not count for the day after it', async () => {
            const { director, read, storyState } = act2Only(afterAct1());
            // Before day 1: nothing a clear could bring forward has its anchor yet.
            await director.recordFullClear();
            expect(choicesOf(read)).toEqual({});
            await throughDay1(director);
            expect((await director.moment(HUB)).due).toBeNull();
            expect(await storyState.hasBeat('act2.jirachi-day-2')).toBe(false);
        });

        it('the offline local clock stamps the clear, and the day after still comes due on its own', async () => {
            const { director, read, clock } = act2Only(afterAct1());
            await throughDay1(director);
            clock.trusted = false;
            clock.today = '2026-11-04';
            // The next game day on the device's own clock is enough, clear or not.
            const day2 = (await director.moment(HUB)).due;
            expect(day2?.beat.id).toBe('act2.jirachi-day-2');
            await director.played(day2!);
            await director.recordFullClear();
            expect(clearStamp(read, 2)).toBe('2026-11-04');
            expect((await director.moment(HUB)).due?.beat.id).toBe('act2.jirachi-day-3');
        });

        it('the first clear wins: a second one changes nothing', async () => {
            const { director, read, clock } = act2Only(afterAct1());
            await throughDay1(director);
            await director.recordFullClear();
            const before = JSON.stringify(read());
            clock.today = '2026-11-05';
            await director.recordFullClear();
            expect(JSON.stringify(read())).toBe(before);
        });

        it('writes nothing for a caller that no longer owns the save', async () => {
            const { director, read } = act2Only(afterAct1());
            await throughDay1(director);
            const before = JSON.stringify(read());
            await director.recordFullClear(() => false);
            expect(JSON.stringify(read())).toBe(before);
        });

        it('never throws: a failed write is reported and the week waits for its day', async () => {
            const { director, storyState } = act2Only(afterAct1());
            await throughDay1(director);
            const crashReports = TestBed.inject(CrashReportService);
            const report = vi.fn();
            vi.spyOn(crashReports, 'reportRejection').mockReturnValue(report);
            vi.spyOn(storyState, 'markClearedAfter').mockRejectedValue(new Error('disk full'));
            await expect(director.recordFullClear()).resolves.toBeUndefined();
            expect(crashReports.reportRejection).toHaveBeenCalledWith('story-director/record-full-clear');
            expect(report).toHaveBeenCalled();
            expect((await director.moment(HUB)).due).toBeNull();
        });

        it("unplaying a day in the story browser forgets a clear after it, and a scoped reset drops them all", async () => {
            const { director, read, storyState } = act2Only(afterAct1());
            await throughDay1(director);
            await director.recordFullClear();
            await storyState.setClockDay('act2.jirachi-day-1', null);
            expect(clearStamp(read, 1)).toBeUndefined();

            await director.recordFullClear();
            expect(clearStamp(read, 1)).toBe('2026-11-03');
            await storyState.resetStory('act2');
            expect(choicesOf(read)).toEqual({});
        });
    });

    it('a replayed day keeps its first stamp, so the next day is not pushed back', async () => {
        const { director, storyState, read } = act2Only(afterAct1());
        await storyState.setClockDay('act2.jirachi-day-1', '2026-11-01');
        await storyState.setClockDay('act2.jirachi-day-1', '2026-11-03');
        expect((read().story as { choices: Record<string, string> }).choices['spine.clock.act2.jirachi-day-1']).toBe('2026-11-01');
        await storyState.setClockDay('act2.jirachi-day-1', '2026-11-03', { overwrite: true });
        expect(await storyState.clockDays()).toEqual({ 'act2.jirachi-day-1': '2026-11-03' });
        expect(director).toBeTruthy();
    });

    it('witnessed() records an unplayed key scene without marking the beat', async () => {
        const { director, storyState, read } = act2Only(afterAct1());
        await director.witnessed('act2.ho-oh');
        expect(await storyState.hasWitnessed('act2.ho-oh')).toBe(true);
        expect(await storyState.hasBeat('act2.ho-oh')).toBe(false);

        // Not a key scene: ignored.
        await director.witnessed('act2.celebi');
        expect(await storyState.hasWitnessed('act2.celebi')).toBe(false);

        // A guest ahead of the host (beat already played): a replay changes nothing.
        await storyState.markBeat('act2.rascal-heist');
        const before = JSON.stringify(read());
        await director.witnessed('act2.rascal-heist');
        expect(JSON.stringify(read())).toBe(before);
    });
});

describe('Act 2 Movements 0 to 2 on the dev story path (doc 68 §2.2 to §2.4, §3.7)', () => {
    const SOUTH = { kind: 'hub-enter', where: Scenes.DistrictSouth } as const;
    const NORTH = { kind: 'hub-enter', where: Scenes.DistrictNorth } as const;
    const boss = (dungeonId: string) => ({ kind: 'boss-floor', where: dungeonId, floor: 99 }) as const;

    /** Act 2 (unreleased unless `released`), with the dev story slot on or off. */
    function devSlot(active: boolean, released = false) {
        clearStoryCampaigns();
        registerStoryCampaign({ ...ACT2_CAMPAIGN, released });
        const clock = { today: '2026-11-03', trusted: true };
        TestBed.overrideProvider(GAME_CLOCK, { useValue: { gameDay: () => clock.today, trusted: () => clock.trusted, now: () => new Date() } });
        TestBed.overrideProvider(StoryDevStateService, { useValue: { active: () => active, devSlot: () => active, applying: () => false, saveSwaps: () => 0 } });
        const ctx = configure({
            rankPoints: 0,
            storyFlags: {},
            story: { beats: { 'spine.act1.complete': true }, choices: {}, witnessed: {} },
        });
        return { ...ctx, clock };
    }

    it('hands out nothing of an unreleased act outside the dev slot', async () => {
        const { director } = devSlot(false);
        expect((await director.moment(HUB)).due).toBeNull();
        expect((await director.moment(boss('mt-faraway'))).due).toBeNull();
        expect(await director.dueBeat('act2.latios')).toBeNull();
    });

    it('walks every beat of Movements 0 to 2 in the order their homes and gates allow', async () => {
        const { director, storyState, clock } = devSlot(true);
        const play = async (moment: Parameters<StoryDirectorService['moment']>[0], expected: string) => {
            const due = (await director.moment(moment)).due;
            expect(due?.beat.id, expected).toBe(expected);
            expect(due?.delivery).toBe('home');
            await director.played(due!);
        };

        // Movement 0: Team Alakazam, then day 1 the same night; the Landing at dawn.
        await play(HUB, 'act2.team-alakazam');
        await play(HUB, 'act2.jirachi-day-1');
        await play(SOUTH, 'act2.sea-sound');

        // Movement 1: Saltlight waits for the sea sound, and the Keepers are their floors'.
        await play(SOUTH, 'act2.saltlight');
        await play(boss('mt-faraway'), 'act2.ho-oh');
        await play(boss('purity-forest'), 'act2.celebi');

        // Ho-Oh finished Movement 1, so Movement 3 opens: the two weathers.
        await play(HUB, 'act2.two-weathers');

        // Movement 2: the café, Latias, then the heist in the square.
        await play(NORTH, 'act2.cafe-visitor');
        expect((await director.moment(HUB)).due).toBeNull();
        await play(boss('pitfall-valley'), 'act2.latias');
        await play(HUB, 'act2.rascal-heist');

        // The chase is offered by the square until the gang falls in the story run.
        expect((await director.moment(HUB)).due?.beat.id).toBe('act2.rascal-chase');
        expect(await director.dueBeat('act2.rascal-chase')).not.toBeNull();
        // ...and listed on the gate's Story tab and the Team Log meanwhile (R74).
        expect(await director.waitingStoryRuns()).toEqual([{ runId: 'rascal-chase', campaignId: 'act2' }]);
        await director.playedBeat('act2.rascal-chase');
        expect(await storyState.hasBeat('act2.rascal-chase')).toBe(true);
        expect(await director.dueBeat('act2.rascal-chase')).toBeNull();
        expect(await director.waitingStoryRuns()).toEqual([]);

        // Latios is due (Chime's guest run reads this), then played on his floor.
        expect(await director.dueBeat('act2.latios')).not.toBeNull();
        await play(boss('northern-range'), 'act2.latios');
        expect(await director.dueBeat('act2.latios')).toBeNull();

        for (const id of ['act2.team-alakazam', 'act2.ho-oh', 'act2.latias', 'act2.latios', 'act2.rascal-heist']) {
            expect(await storyState.hasBeat(id), id).toBe(true);
        }

        // Same game day: nothing more for the square. Offline the next day, the
        // device's own day brings Jirachi's day 2.
        expect((await director.moment(HUB)).due).toBeNull();
        clock.today = '2026-11-04';
        clock.trusted = false;
        await play(HUB, 'act2.jirachi-day-2');
    });
});

describe('Act 2 whole, on the dev story slot with the offline clock (doc 68 §2, §3.6 to §3.8)', () => {
    const SOUTH = { kind: 'hub-enter', where: Scenes.DistrictSouth } as const;
    const NORTH = { kind: 'hub-enter', where: Scenes.DistrictNorth } as const;
    const boss = (dungeonId: string) => ({ kind: 'boss-floor', where: dungeonId, floor: 99 }) as const;

    /**
     * Act 2 as an unreleased build would be, in the dev story slot, on a
     * device with no server: every game day is the device's own.
     */
    function offlineDevSlot(story: Record<string, unknown> = { beats: { 'spine.act1.complete': true }, choices: {}, witnessed: {} }) {
        clearStoryCampaigns();
        registerStoryCampaign({ ...ACT2_CAMPAIGN, released: false });
        const clock = { today: '2026-11-03', trusted: false };
        TestBed.overrideProvider(GAME_CLOCK, { useValue: { gameDay: () => clock.today, trusted: () => clock.trusted, now: () => new Date() } });
        TestBed.overrideProvider(StoryDevStateService, { useValue: { active: () => true, devSlot: () => true, applying: () => false, saveSwaps: () => 0 } });
        return { ...configure({ rankPoints: 0, storyFlags: {}, story }), clock };
    }

    it('walks every beat of the act, in gate order, and completes only at the old well', async () => {
        const { director, storyState, clock } = offlineDevSlot();
        expect(director.clockReading().source).toBe('local');
        const play = async (moment: Parameters<StoryDirectorService['moment']>[0], expected: string) => {
            const due = (await director.moment(moment)).due;
            expect(due?.beat.id, expected).toBe(expected);
            expect(due?.delivery, expected).toBe('home');
            await director.played(due!);
        };
        const notDue = async (...ids: string[]) => {
            for (const id of ids) expect(await director.dueBeat(id), `${id} should wait`).toBeNull();
        };
        const nextDay = (day: string) => {
            clock.today = day;
        };

        // ─── Movement 0, and day 1 ───
        await notDue('act2.kyogre', 'act2.groudon', 'act2.two-weathers', 'act2.uxie');
        await play(HUB, 'act2.team-alakazam');
        await play(HUB, 'act2.jirachi-day-1');
        await play(SOUTH, 'act2.sea-sound');

        // ─── Movement 1 opens Movement 3 ───
        await play(SOUTH, 'act2.saltlight');
        await play(boss('mt-faraway'), 'act2.ho-oh');
        await play(boss('purity-forest'), 'act2.celebi');
        expect(await director.squareWeather()).not.toBeNull();
        await play(HUB, 'act2.two-weathers');

        // ─── Movement 2 ───
        await play(NORTH, 'act2.cafe-visitor');
        await play(boss('pitfall-valley'), 'act2.latias');
        await play(HUB, 'act2.rascal-heist');
        await director.playedBeat('act2.rascal-chase');
        await play(boss('northern-range'), 'act2.latios');

        // ─── Movement 3: either Keeper first; the Clash needs both, Sky Tower the Clash ───
        await notDue('act2.clash', 'act2.rayquaza');
        await play(boss('stormy-sea'), 'act2.kyogre');
        await notDue('act2.clash');
        await play(boss('magma-cavern'), 'act2.groudon');
        await notDue('act2.rayquaza');
        await play(HUB, 'act2.clash');
        expect(await director.squareWeather()).toBeNull();
        // Dev tools pin a day over the story's own, until they let go.
        director.pinSquareWeather('rain');
        expect(await director.squareWeather()).toBe('rain');
        director.pinSquareWeather('sun');
        expect(await director.squareWeather()).toBe('sun');
        expect(director.squareWeatherPin()).toBe('sun');
        director.pinSquareWeather(undefined);
        expect(await director.squareWeather()).toBeNull();
        await play(boss('sky-tower'), 'act2.rayquaza');

        // Movement 5 waits on the Week (Movement 4).
        await notDue('act2.uxie', 'act2.mesprit', 'act2.azelf', 'act2.old-well');

        // ─── Movement 4: one Jirachi day per game day, never two on one ───
        const days = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'];
        for (const [i, day] of days.entries()) {
            const n = i + 2;
            await notDue(`act2.jirachi-day-${n}`);
            nextDay(day);
            if (n === 4) {
                // The festival is the Landing's, and the square only nudges.
                const square = await director.moment(HUB);
                expect(square.due).toBeNull();
                expect(square.nudgeKeys).toContain('story.campaign.nudge.festival');
                await play(SOUTH, 'act2.jirachi-day-4');
            } else {
                await play(HUB, `act2.jirachi-day-${n}`);
            }
            expect((await director.moment(HUB)).due, `nothing more on ${day}`).toBeNull();
        }
        await notDue('act2.jirachi-day-7');
        nextDay('2026-11-09');
        // Day 7 is Wish Cave's: the square hands out nothing.
        expect((await director.moment(HUB)).due).toBeNull();
        await play(boss('wish-cave'), 'act2.jirachi-day-7');
        expect(await director.jirachiWeek()).toMatchObject({ played: 7, finished: true, asleepOnStone: false });

        // ─── Movement 5: Uxie and Mesprit in either order, Azelf last ───
        await notDue('act2.azelf', 'act2.old-well');
        await play(boss('quicksand-cave'), 'act2.mesprit');
        await notDue('act2.azelf');
        await play(boss('foggy-forest'), 'act2.uxie');
        await notDue('act2.old-well');
        await play(boss('crystal-crossing'), 'act2.azelf');

        // The act is open until its finale plays.
        expect(await storyState.hasBeat('act2.complete')).toBe(false);
        await play(HUB, 'act2.old-well');
        expect(await storyState.hasBeat('act2.complete')).toBe(true);

        // Nothing is left: a complete act hands out nothing, and every
        // beat the registry declares has played.
        expect((await director.moment(HUB)).due).toBeNull();
        for (const def of ACT2_CAMPAIGN.beats) expect(await storyState.hasBeat(def.id), def.id).toBe(true);
        const journal = await director.journal();
        expect(journal.find(row => row.id === 'act2')?.status).toBe('complete');
    });

    it('does not complete until every key scene is witnessed, whatever order they came in', async () => {
        // Every Act 2 beat played except the Clash, which this player only
        // saw as a guest in someone else's party (doc 68 §3.8).
        const beats = Object.fromEntries(
            ['act1.complete', ...ACT2_CAMPAIGN.beats.map(def => def.id).filter(id => id !== 'act2.clash')].map(id => [`spine.${id}`, true]),
        );
        const { director, storyState } = offlineDevSlot({ beats, choices: {}, witnessed: {} });
        await director.status();
        expect(await storyState.hasBeat('act2.complete')).toBe(false);
        expect((await director.journal()).find(row => row.id === 'act2')?.status).toBe('in-progress');

        await director.witnessed('act2.clash');
        expect(await storyState.hasBeat('act2.clash')).toBe(false);
        expect(await storyState.hasBeat('act2.complete')).toBe(true);
    });
});

describe('Act 3 whole, offline, with the next-dusk wait (doc 70 §3 to §10.1, §15.3)', () => {
    const NORTH = { kind: 'hub-enter', where: Scenes.DistrictNorth } as const;
    const boss = (dungeonId: string) => ({ kind: 'boss-floor', where: dungeonId, floor: 99 }) as const;
    /** A New York wall-clock instant in November 2026 (EST, UTC-5). */
    const nyNov = (day: number, hour: number, minute = 0): Date => new Date(Date.UTC(2026, 10, day, hour + 5, minute));

    /** Act 3 and its epilogue on a device with no server: the day and the evening are the device's. */
    function offlineAct3(at: Date, played: readonly string[] = [], cleared: string[] = []) {
        clearStoryCampaigns();
        registerStoryCampaign(ACT3_CAMPAIGN);
        registerStoryCampaign(ACT3_EPILOGUE_CAMPAIGN);
        const clock = { now: at, today: '2026-11-03', trusted: false };
        TestBed.overrideProvider(GAME_CLOCK, {
            useValue: { gameDay: () => clock.today, trusted: () => clock.trusted, now: () => clock.now },
        });
        TestBed.overrideProvider(StoryDevStateService, { useValue: { active: () => true, devSlot: () => true, applying: () => false, saveSwaps: () => 0 } });
        const story = {
            beats: Object.fromEntries(['act2.complete', 'act2.epilogue.kecleon-dinner', ...played].map(id => [`spine.${id}`, true])),
            choices: {},
            witnessed: {},
        };
        return { ...configure({ rankPoints: 0, storyFlags: {}, story }, cleared), clock };
    }

    it('walks every built beat to the map and the epilogue, holding the Long Walk until the next dusk', async () => {
        const cleared: string[] = [];
        const { director, storyState, clock } = offlineAct3(nyNov(3, 12), [], cleared);
        expect(director.clockReading().source).toBe('local');
        const play = async (moment: Parameters<StoryDirectorService['moment']>[0], expected: string) => {
            const due = (await director.moment(moment)).due;
            expect(due?.beat.id, expected).toBe(expected);
            expect(due?.delivery, expected).toBe('home');
            await director.played(due!);
        };
        const notDue = async (...ids: string[]) => {
            for (const id of ids) expect(await director.dueBeat(id), `${id} should wait`).toBeNull();
        };

        // ─── Movement 0: the stutter, then the Refrain ───
        await notDue('act3.briefing', 'act3.dialga');
        await play(HUB, 'act3.square-skips');
        await play(HUB, 'act3.briefing');

        // ─── Movement 1: Halfturn, then the two Keepers in either order ───
        await play(HUB, 'act3.halfturn');
        await notDue('act3.offer');
        await play(boss('spacial-rift'), 'act3.palkia');
        cleared.push('spacial-rift');
        await notDue('act3.offer');
        // Temporal Tower's scene plays; its CLEAR is held back until the end,
        // to show the map waits for every required dungeon.
        await play(boss('temporal-tower'), 'act3.dialga');
        // Corsola, mochi-bound (§8.1): handed out on Spacial Rift floor 12
        // only, and still due on a second ask (a resumed run) until freed.
        const corsolaFloor = { kind: 'floor-enter', where: 'spacial-rift', floor: 12 } as const;
        expect((await director.moment({ ...corsolaFloor, floor: 11 })).due).toBeNull();
        expect((await director.moment({ ...corsolaFloor, where: 'temporal-tower' })).due).toBeNull();
        expect(await director.floorBeatsAt('spacial-rift')).toEqual(['act3.corsola-bound']);
        expect((await director.moment(corsolaFloor)).due?.beat.id).toBe('act3.corsola-bound');
        await play(corsolaFloor, 'act3.corsola-bound');
        expect(await director.floorBeatsAt('spacial-rift')).toEqual([]);
        expect((await director.moment(corsolaFloor)).due).toBeNull();

        // ─── Movement 2: the refusal at noon, the walk at the next dusk ───
        await play(HUB, 'act3.offer');
        expect(await storyState.getChoice('clock.act3.offer')).toBe('2026-11-02');
        await notDue('act3.long-walk');
        expect((await director.moment(HUB)).due).toBeNull();
        clock.now = nyNov(3, 18, 59);
        await notDue('act3.long-walk');
        clock.now = nyNov(3, 19, 5);
        await play(HUB, 'act3.long-walk');

        // ─── Movement 3 ───
        await notDue('act3.stash', 'act3.chime', 'act3.nib');
        await play(HUB, 'act3.empty-post');
        await play(HUB, 'act3.stash');
        await play(NORTH, 'act3.soul-dew');
        // The climb is offered by the square until Chime falls in the story run.
        expect((await director.moment(HUB)).due?.beat.id).toBe('act3.chime');
        await notDue('act3.nib');
        await director.playedBeat('act3.chime');
        await play(HUB, 'act3.nib');

        // ─── Movement 4: the stash goes home, the oath, Giratina, the grief talk ───
        // A3-4b is four board jobs (#6490): due at the board, never pushed
        // to the square, and recorded by the shell's claim (`recordClaim`
        // marks the beat, as here), not by a scene.
        expect(await director.dueBeat('act3.return-to-sender')).not.toBeNull();
        expect((await director.moment(HUB)).due?.beat.id).not.toBe('act3.return-to-sender');
        expect((await director.moment(BOARD)).due?.beat.id).toBe('act3.return-to-sender');
        await storyState.markBeat('act3.return-to-sender');
        await play({ kind: 'station', where: 'guild' }, 'act3.worst-oath');
        expect((await director.moment(HUB)).due).toBeNull();
        await notDue('act3.grief-talk', 'act3.arceus');
        await play(boss('world-abyss'), 'act3.giratina');
        cleared.push('world-abyss');
        await play(HUB, 'act3.grief-talk');
        await play(boss('concealed-ruins'), 'act3.regigigas');

        // ─── Movement 5: the dream and the mochi-bound wait at their floors ───
        // (trimmable: this walk passes them by, and the act still completes)
        await notDue('act3.arceus');
        expect(await director.floorBeatsAt('the-nightmare')).toEqual(['act3.star-dreaming', 'act3.wingull-bound']);
        expect(await director.floorBeatsAt('dark-crater')).toEqual(['act3.pachirisu-bound']);
        expect((await director.moment({ kind: 'floor-enter', where: 'the-nightmare', floor: 6 })).due?.beat.id).toBe('act3.star-dreaming');
        expect((await director.moment({ kind: 'floor-enter', where: 'the-nightmare', floor: 9 })).due?.beat.id).toBe('act3.wingull-bound');
        expect((await director.moment({ kind: 'floor-enter', where: 'the-nightmare', floor: 7 })).due).toBeNull();
        await play(boss('the-nightmare'), 'act3.cresselia');
        cleared.push('the-nightmare');
        await play(boss('dark-crater'), 'act3.darkrai');
        cleared.push('dark-crater');

        // ─── Movement 6 ───
        await notDue('act3.the-road-north');
        await play(boss('hidden-land'), 'act3.arceus');
        cleared.push('hidden-land');
        await play(boss('sky-peak-summit'), 'act3.shaymin');

        // ─── Movement 7: the Observatory, the pick, Charizard, Kyurem, the map ───
        await notDue('act3.reshiram', 'act3.zekrom', 'act3.charizard-goes');
        await play(HUB, 'act3.the-road-north');
        expect(await director.dueBeat('act3.reshiram')).not.toBeNull();
        await play(boss('far-amp-plains'), 'act3.zekrom');
        cleared.push('far-amp-plains');
        // The first door taken is the pick: the other dragon is free play.
        await notDue('act3.reshiram');
        expect(await director.bossBeatAt('wyvern-hill')).toBeNull();
        await notDue('act3.kyurem');
        await play(HUB, 'act3.charizard-goes');
        await play(boss('vast-ice-mountain'), 'act3.kyurem');
        cleared.push('vast-ice-mountain');
        // Every key scene played, but Temporal Tower is not cleared: no map.
        await notDue('act3.map');
        expect((await director.moment(HUB)).due).toBeNull();
        cleared.push('temporal-tower');
        await play(HUB, 'act3.map');
        expect(await storyState.hasBeat('act3.complete')).toBe(true);

        // ─── §10.1: the letter, then the charter, from the board's notices ───
        await play(BOARD, 'act3.epilogue.charizard-letter');
        await play(BOARD, 'act3.epilogue.charter');
        expect(await storyState.hasBeat('act3.epilogue.complete')).toBe(true);
        expect((await director.moment(HUB)).due).toBeNull();
        // Trimmable and never required: the act finished without them.
        for (const id of ['act3.star-dreaming', 'act3.wingull-bound', 'act3.pachirisu-bound', 'act3.reshiram']) {
            expect(await storyState.hasBeat(id), id).toBe(false);
        }
    });

    it('tells the Dungeon Gate when the Long Walk opens, then that it has, and nothing before or after', async () => {
        const { director, clock } = offlineAct3(nyNov(3, 12), ['act3.square-skips', 'act3.briefing', 'act3.halfturn', 'act3.dialga', 'act3.palkia']);
        expect(await director.clockNudge()).toBeNull();
        await director.played((await director.moment(HUB)).due!);
        const longWalk = {
            heldKey: 'story.campaign.nudge.long-walk',
            openKey: 'story.campaign.nudge.long-walk-open',
            inSquare: true,
        };
        expect(await director.clockNudge()).toEqual({ ...longWalk, opensAt: nyNov(3, 19) });
        // The dusk has come: open until it is played, then nothing.
        clock.now = nyNov(3, 19, 5);
        expect(await director.clockNudge()).toEqual({ ...longWalk, opensAt: null });
        await director.played((await director.moment(HUB)).due!);
        expect(await director.clockNudge()).toBeNull();
    });

    it('a personal key scene witnessed in a party does not finish the act', async () => {
        const { director } = offlineAct3(nyNov(3, 12), ['act3.square-skips', 'act3.briefing', 'act3.halfturn', 'act3.dialga', 'act3.palkia']);
        await director.witnessed('act3.offer');
        expect(await director.dueBeat('act3.offer')).not.toBeNull();
    });

    it('a refusal after dusk waits through the next morning for the following evening', async () => {
        const { director, clock } = offlineAct3(nyNov(3, 21), ['act3.square-skips', 'act3.briefing', 'act3.halfturn', 'act3.dialga', 'act3.palkia']);
        const due = (await director.moment(HUB)).due;
        expect(due?.beat.id).toBe('act3.offer');
        await director.played(due!);
        clock.now = nyNov(4, 9);
        clock.today = '2026-11-04';
        expect(await director.dueBeat('act3.long-walk')).toBeNull();
        clock.now = nyNov(4, 19);
        expect(await director.dueBeat('act3.long-walk')).not.toBeNull();
    });
});

describe('Act 4 whole, offline, with the next-game-day wait (doc 71 §3 to §10, §16)', () => {
    const boss = (dungeonId: string) => ({ kind: 'boss-floor', where: dungeonId, floor: 99 }) as const;
    const floor = (n: number) => ({ kind: 'floor-enter', where: 'silent-chasm', floor: n }) as const;
    const LANDING = { kind: 'hub-enter', where: Scenes.DistrictSouth } as const;
    /** Every beat before the festival, for the tests that start at Movement 4 or later. */
    const TO_M3 = [
        'act3.epilogue.charizard-letter', 'act3.epilogue.charter', 'act4.two-seats', 'act4.harrowfield', 'act4.calyrex',
        'act4.hold-it', 'act4.lastlight', 'act4.okidogi', 'act4.munkidori', 'act4.fezandipiti', 'act4.masks', 'act4.ogerpon',
    ];
    const ALL_CLEARS = ['apple-woods', 'rock-path', 'side-path', 'forest-path', 'uproar-forest', 'silent-chasm'];
    /** The party post's keeper on this save (`party-post-keeper.ts`). */
    const postKeeper = async (storyState: StoryStateService) => {
        const held = new Set<string>();
        for (const id of [PARTY_POST_HANDOVER_BEAT, PARTY_POST_RETURN_BEAT]) if (await storyState.hasBeat(id)) held.add(id);
        return partyPostKeeper(beat => held.has(beat));
    };

    /** Act 3's epilogue, Act 4 and its epilogue on a device with no server: the game day is the device's. */
    function offlineAct4(played: readonly string[] = [], cleared: string[] = []) {
        // A test may set up a second save (the guest's, a later act).
        TestBed.resetTestingModule();
        clearStoryCampaigns();
        registerStoryCampaign(ACT3_EPILOGUE_CAMPAIGN);
        registerStoryCampaign(ACT4_CAMPAIGN);
        registerStoryCampaign(ACT4_EPILOGUE_CAMPAIGN);
        const clock = { now: new Date(Date.UTC(2026, 10, 3, 17)), today: '2026-11-03' };
        TestBed.overrideProvider(GAME_CLOCK, {
            useValue: { gameDay: () => clock.today, trusted: () => false, now: () => clock.now },
        });
        TestBed.overrideProvider(StoryDevStateService, { useValue: { active: () => true, devSlot: () => true, applying: () => false, saveSwaps: () => 0 } });
        const story = {
            beats: Object.fromEntries(['act3.complete', ...played].map(id => [`spine.${id}`, true])),
            choices: {},
            witnessed: {},
        };
        return { ...configure({ rankPoints: 0, storyFlags: {}, story }, cleared), clock };
    }

    it('lists the key items from the beats this save played, never from a witnessed one (doc 71 §21 item 6)', async () => {
        const { director, storyState } = offlineAct4([...TO_M3, 'act4.terapagos']);
        const member = (name: string) => ({ rosterId: name, species: 'Pikachu', dexNo: 25, name, shiny: false });
        const pair = { hero: member('Pip'), partner: member('Ember') };
        vi.spyOn(storyState, 'peekCast').mockResolvedValue({ original: pair, current: pair });
        const view = await director.keyItems();
        expect(view.names).toEqual({ player: 'Pip', partner: 'Ember' });
        expect(view.items.map(item => [item.def.id, item.state])).toEqual([
            ['cornerstone-mask', 'passed-on'],
            ['wellspring-mask', 'passed-on'],
            ['hearthflame-mask', 'passed-on'],
            ['stellar-lamp', 'held'],
        ]);
        // Watching another player's farewell hands this save no bell.
        await storyState.markWitnessed('act4.farewell', () => true);
        expect((await director.keyItems()).items.map(item => item.def.id)).not.toContain('partner-bell');
    });

    it('still lists the key items when the roster will not read, with no names', async () => {
        const { director, storyState } = offlineAct4(['act4.okidogi']);
        vi.spyOn(storyState, 'peekCast').mockRejectedValue(new Error('roster closed'));
        const view = await director.keyItems();
        expect(view.names).toBeNull();
        expect(view.items.map(item => item.def.id)).toEqual(['cornerstone-mask']);
    });

    it("walks every beat from Charizard's letter to the epilogue, the walk held to the next game day", async () => {
        const cleared: string[] = [];
        const { director, storyState, clock } = offlineAct4([], cleared);
        expect(director.clockReading().source).toBe('local');
        const play = async (moment: Parameters<StoryDirectorService['moment']>[0], expected: string) => {
            const due = (await director.moment(moment)).due;
            expect(due?.beat.id, expected).toBe(expected);
            expect(due?.delivery, expected).toBe('home');
            await director.played(due!);
        };
        const notDue = async (...ids: string[]) => {
            for (const id of ids) expect(await director.dueBeat(id), `${id} should wait`).toBeNull();
        };

        // ─── Act 3's epilogue first, then Movement 0 ───
        await notDue('act4.two-seats', 'act4.calyrex');
        expect(await director.bossBeatAt('apple-woods')).toBeNull();
        // The square pushes neither: they wait on the board.
        expect((await director.moment(HUB)).due).toBeNull();
        await play(BOARD, 'act3.epilogue.charizard-letter');
        await play(BOARD, 'act3.epilogue.charter');
        await play(HUB, 'act4.two-seats');

        // ─── Movement 1: Harrowfield, Calyrex (the descent's beat), that night ───
        expect(await director.bossBeatAt('apple-woods')).toBe('act4.calyrex');
        expect(await director.bossBeatAt('tiny-meadow')).toBe('act4.enamorus');
        await notDue('act4.hold-it', 'act4.okidogi', 'act4.lastlight');
        await play(HUB, 'act4.harrowfield');
        expect((await director.moment(HUB)).due).toBeNull();
        await play(boss('apple-woods'), 'act4.calyrex');
        cleared.push('apple-woods');
        expect(await director.bossBeatAt('apple-woods')).toBeNull();
        await notDue('act4.okidogi');
        await play(HUB, 'act4.hold-it');
        await play(boss('tiny-meadow'), 'act4.enamorus');

        // ─── Movement 2: Lastlight, the three Paths in any order, Kirlia's masks ───
        await play(HUB, 'act4.lastlight');
        await notDue('act4.ogerpon', 'act4.terapagos', 'act4.masks');
        await play(boss('side-path'), 'act4.munkidori');
        await play(boss('forest-path'), 'act4.fezandipiti');
        await notDue('act4.ogerpon', 'act4.masks');
        await play(boss('rock-path'), 'act4.okidogi');
        cleared.push('side-path', 'forest-path', 'rock-path');
        await play(HUB, 'act4.masks');

        // ─── Movement 3: Ogerpon, and Terapagos (optional) ───
        await play(boss('uproar-forest'), 'act4.ogerpon');
        cleared.push('uproar-forest');
        await play(boss('crystal-cave-depths'), 'act4.terapagos');

        // ─── Movement 4: the festival at the Landing, never in the square ───
        expect((await director.moment(HUB)).due).toBeNull();
        await notDue('act4.walk', 'act4.pecharunt');
        expect(await director.bossBeatAt('silent-chasm')).toBeNull();
        await play(LANDING, 'act4.festival');
        // The walk waits for the next game day, and the Gate says so.
        await notDue('act4.walk');
        expect((await director.moment(HUB)).due).toBeNull();
        expect(await director.clockNudge()).toEqual({
            heldKey: 'story.act4.nudge.walk',
            openKey: 'story.act4.nudge.walk-open',
            inSquare: true,
            // 02:00 in New York on the 4th, EST.
            opensAt: new Date('2026-11-04T07:00:00Z'),
        });
        clock.today = '2026-11-04';
        clock.now = new Date(Date.UTC(2026, 10, 4, 15));
        expect((await director.clockNudge())?.opensAt).toBeNull();
        await play(HUB, 'act4.walk');
        expect(await director.clockNudge()).toBeNull();

        // ─── Movement 5: the Chasm's floors, then Pecharunt and its two personal beats ───
        expect(await director.bossBeatAt('silent-chasm')).toBe('act4.pecharunt');
        expect(await director.floorBeatsAt('silent-chasm')).toEqual(['act4.mouth', 'act4.lost-and-found']);
        expect((await director.moment(floor(2))).due).toBeNull();
        await play(floor(1), 'act4.mouth');
        await play(floor(20), 'act4.lost-and-found');
        await play(boss('silent-chasm'), 'act4.pecharunt');
        // Pecharunt's scene records them after its own beat (`alsoPlays`).
        await notDue('act4.farewell');
        await director.playedBeat('act4.unbinding');
        await director.playedBeat('act4.farewell');
        expect(await storyState.hasBeat('act4.farewell')).toBe(true);

        // ─── Movement 6: three seats, then the Return once the clears are in ───
        await play(HUB, 'act4.three-seats');
        // The Chasm's scene played but its clear is held back: no Return yet.
        await notDue('act4.return');
        expect((await director.moment(HUB)).due).toBeNull();
        cleared.push('silent-chasm');
        await play(HUB, 'act4.return');
        expect(await storyState.hasBeat('act4.complete')).toBe(true);

        // ─── Movement 7: the epilogue, one scene per entry ───
        await play(HUB, 'epilogue.names');
        await play(HUB, 'epilogue.post');
        expect(await postKeeper(storyState)).toBe('chime');
        await play(HUB, 'epilogue.well');
        await play(HUB, 'epilogue.evensong');
        expect(await storyState.hasBeat('act4.epilogue.complete')).toBe(true);
        expect((await director.moment(HUB)).due).toBeNull();
    });

    it('completes only with the required clears, whatever the scenes', async () => {
        const played = [...TO_M3, 'act4.festival', 'act4.walk', 'act4.mouth', 'act4.pecharunt', 'act4.unbinding', 'act4.farewell', 'act4.three-seats'];
        for (const missing of ALL_CLEARS) {
            const { director } = offlineAct4(played, ALL_CLEARS.filter(id => id !== missing));
            expect(await director.dueBeat('act4.return'), missing).toBeNull();
        }
        const { director } = offlineAct4(played, ALL_CLEARS);
        expect(await director.dueBeat('act4.return')).not.toBeNull();
    });

    it("the crossing, the unbinding, the farewell and the Return witnessed in someone else's party are not the guest's own", async () => {
        const { director } = offlineAct4(['act3.epilogue.charizard-letter', 'act3.epilogue.charter', 'act4.two-seats']);
        await director.witnessed('act4.calyrex');
        expect(await director.dueBeat('act4.calyrex')).not.toBeNull();
        expect(await director.bossBeatAt('apple-woods')).toBe('act4.calyrex');

        const late = offlineAct4([...TO_M3, 'act4.festival', 'act4.walk', 'act4.pecharunt'], ALL_CLEARS);
        await late.director.witnessed('act4.unbinding');
        expect(await late.director.dueBeat('act4.unbinding')).not.toBeNull();
        await late.director.playedBeat('act4.unbinding');
        await late.director.witnessed('act4.farewell');
        expect(await late.director.dueBeat('act4.farewell')).not.toBeNull();
        await late.director.playedBeat('act4.farewell');
        await late.director.played((await late.director.moment(HUB)).due!);
        await late.director.witnessed('act4.return');
        expect(await late.director.dueBeat('act4.return')).not.toBeNull();
        expect(await late.storyState.hasBeat('act4.complete')).toBe(false);
    });

    it('hands the party post back to Chime at the epilogue, and Nib its name', async () => {
        const { director, storyState } = offlineAct4(['act3.empty-post', ...TO_M3, 'act4.festival', 'act4.walk', 'act4.pecharunt', 'act4.unbinding', 'act4.farewell', 'act4.three-seats', 'act4.return', 'act4.complete'], ALL_CLEARS);
        await storyState.setChoice('nib-nickname', 'keepsake');
        expect(await postKeeper(storyState)).toBe('zangoose');
        expect((await storyState.storyParams())['nib']).not.toBe('Nib');
        await director.played((await director.moment(HUB)).due!);
        expect((await storyState.storyParams())['nib']).toBe('Nib');
        expect((await director.moment(HUB)).due?.beat.id).toBe('epilogue.post');
        await director.played((await director.moment(HUB)).due!);
        expect(await postKeeper(storyState)).toBe('chime');
    });
});
