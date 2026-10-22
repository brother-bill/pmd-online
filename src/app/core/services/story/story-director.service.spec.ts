import { emptyCampaignsRecord } from '../../../shared/lib/story/story-record';
import { STORY_RECORD_VERSION } from '../../../shared/lib/story/story-record';
import { TestBed } from '@angular/core/testing';
import { StoryDirectorService } from './story-director.service';
import { StoryStateService } from './story-state.service';
import { MapPreviewStateService } from '../map-preview/map-preview-state.service';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { TranslationService } from '@singularity/ngx-utils';
import {
    clearStoryCampaigns,
    registerStoryCampaign,
} from '../../../shared/lib/story/campaign-registry';
import { installBuiltInStoryCampaigns } from '../../../shared/lib/story/campaigns';
import { defineCampaign } from '../../../shared/lib/story/campaign';
import { MAX_BEAT_DEFERRALS } from '../../../shared/lib/story/story-director';
import { Scenes } from '../../../shared/enums/scenes';
import { beachOwed } from '../../scenes/beach-intro/intro-owed';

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
        expect(rows.map(row => row.campaign.id)).toEqual(['act1', 'square']);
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
        const { director } = configure(finished);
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
