import { TestBed } from '@angular/core/testing';
import { HomeArrivalService } from './home-arrival.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { ProgressService } from '../progress/progress.service';
import { installBuiltInStoryCampaigns } from '../../../shared/lib/story/campaigns';
import { emptyCampaignsRecord, migrateStoryRecord } from '../../../shared/lib/story/story-record';
import { storyCampaigns } from '../../../shared/lib/story/campaign-registry';
import { runStoryMoment } from '../../../shared/lib/story/story-director';
import { buildGateSnapshot } from '../progression/gate-snapshot';

function setup(held: string[], cleared: string[] = [], home: { tier?: number } = { tier: 0 }, storyFlags: Record<string, boolean> = {}, tutorialSettled = true) {
    installBuiltInStoryCampaigns();
    const beats = new Set(held);
    const record = emptyCampaignsRecord();
    const campaignsRecord = vi.fn(async () => record);
    const profile = {
        rankPoints: 0, storyFlags,
        story: { v: 3, beats: Object.fromEntries([...held, ...(tutorialSettled ? ['act1.tutorial'] : [])].map(id => [`spine.${id}`, true])) as Record<string, boolean> },
    };
    TestBed.configureTestingModule({ providers: [
        // Reads only: a preview that tried to write would throw on the missing method.
        { provide: SaveService, useValue: { getHome: async () => home, getProfile: async () => profile } },
        { provide: StoryStateService, useValue: {
            hasBeat: async (id: string) => beats.has(id), campaignsRecord,
        } },
        { provide: ProgressService, useValue: {
            whenLoaded: async () => undefined, clearedIds: () => new Set(cleared),
            arrivedRegionIds: () => new Set(['eastern-isles']),
        } },
    ] });
    return { service: TestBed.inject(HomeArrivalService), record, campaignsRecord, profile };
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeArrivalService', () => {
    it.each([undefined, 1, 2, 3])('previews the same record-v%s beats as the real story reader without changing progress', async v => {
        installBuiltInStoryCampaigns();
        const profile = { rankPoints: 0, story: { v, beats: {
            'spine.act1.awakening': true, 'spine.home.arrival': true, 'spine.square.plot': true,
        }, choices: { kept: 'yes' }, witnessed: { old: true }, legacyExtra: 'kept' } };
        const original = structuredClone(profile);
        const save = { getHome: async () => ({ tier: 0 }), getProfile: async () => profile };
        // Use the actual read-only campaign method, not a mocked migration result.
        const reader = Object.create(StoryStateService.prototype) as StoryStateService;
        Object.assign(reader, { save });
        TestBed.configureTestingModule({ providers: [
            { provide: SaveService, useValue: save }, { provide: StoryStateService, useValue: reader },
            { provide: ProgressService, useValue: {
                whenLoaded: async () => undefined, clearedIds: () => new Set(['tiny-woods']),
                arrivedRegionIds: () => new Set(['eastern-isles']),
            } },
        ] });
        expect(await reader.hasBeat('act1.tutorial')).toBe((v ?? 1) < 3);
        // Current-v3 saves still owe the tutorial; only legacy versions are grandfathered.
        expect(await TestBed.inject(HomeArrivalService).coldStartAtHome()).toBe(v === 3);
        expect(profile).toEqual(original);
        expect(migrateStoryRecord(profile.story).beats['spine.act1.awakening']).toBe(true);
    });

    it('leaves legacy saves in town until the home welcome is recorded', async () => {
        const { service, campaignsRecord } = setup(['act1.awakening', 'square.plot']);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(campaignsRecord).toHaveBeenCalledTimes(1);
    });

    it.each([0, 1, 4])('starts a welcomed tier-%s player at home without spending story counters', async tier => {
        const { service, record } = setup(['act1.awakening', 'home.arrival', 'square.plot'], [], { tier });
        expect(await service.coldStartAtHome()).toBe(true);
        expect(record).toEqual(emptyCampaignsRecord());
    });

    it('keeps an unowned save in town even if its welcome beat survived an import', async () => {
        const { service, campaignsRecord } = setup(['act1.awakening', 'home.arrival', 'square.plot'], [], {});
        expect(await service.coldStartAtHome()).toBe(false);
        expect(campaignsRecord).not.toHaveBeenCalled();
    });

    it('sends a welcomed player with a pending Alakazam scene to the plaza', async () => {
        const { service, record, profile } = setup(['act1.awakening', 'home.arrival', 'square.plot'], ['tiny-woods']);
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(record).toEqual(emptyCampaignsRecord());
        // The preview overrides the home without completing the beat: the save is
        // untouched, so the square's own hub-enter still hands it the plaza scene.
        expect(profile).toEqual(before);
        expect(profile.story.beats['spine.act1.alakazam-sighting']).toBeUndefined();
        expect(profile.story.beats['spine.home.arrival']).toBe(true);
        const snapshot = buildGateSnapshot({
            profile: { ...profile, story: migrateStoryRecord(profile.story) },
            clearedIds: new Set(['tiny-woods']), arrivedRegionIds: new Set(['eastern-isles']),
        });
        const due = runStoryMoment({ kind: 'hub-enter' }, snapshot, record, storyCampaigns()).due;
        expect(due?.beat.id).toBe('act1.alakazam-sighting');
        expect(due?.beat.spawn).toBe('plaza');
    });
});

/**
 * The seeds `e2e/tests/home-arrival.spec.ts` used to boot four times, decided
 * here instead. The browser keeps only the plot row (the PlotScene, the walk
 * east and the reload); the menu's routing on this answer is `home-start.spec.ts`.
 */
describe('cold Play destination for the e2e seeds', () => {
    // `HUB_ENTRY_BEATS` (e2e/helpers/boot.ts), which every e2e save spends.
    const ENTRY = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
    const WELCOME = ['square.plot', 'home.arrival'];
    it.each([
        { name: 'a legacy save stays in the square', held: ENTRY, home: {}, cleared: [], atHome: false },
        { name: 'an imported welcome flag with no home stays in the square', held: [...ENTRY, ...WELCOME], home: {}, cleared: [], atHome: false },
        { name: 'a welcomed owner of a tier-1 home starts on the plot', held: [...ENTRY, ...WELCOME], home: { tier: 1 }, cleared: [], atHome: true },
        { name: 'a pending plaza beat overrides the welcomed home', held: [...ENTRY, ...WELCOME], home: { tier: 1 }, cleared: ['tiny-woods'], atHome: false },
    ])('$name', async ({ held, home, cleared, atHome }) => {
        const { service, record, profile } = setup(held, cleared, home);
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(atHome);
        expect(record).toEqual(emptyCampaignsRecord());
        expect(profile).toEqual(before);
    });
});

describe('tutorial first-visit seam reload', () => {
    it('routes a paid tutorial with a granted plot to its still-unspent home welcome', async () => {
        const { service, record } = setup(['act1.awakening', 'square.plot'], [], { tier: 0 }, { 'tutorial-reward-paid': true });
        expect(await service.coldStartAtHome()).toBe(true);
        expect(record).toEqual(emptyCampaignsRecord());
    });

    it.each([false, true])('routes a found child still owed its thanks home, where the family waits (paid: %s)', async paid => {
        // The thanks plays at home now (PlotScene), and records act1.tutorial
        // only once it has; a reload part-way, paid or not, goes back there.
        const { service, record, profile } = setup(['act1.awakening', 'square.plot'], [], { tier: 0 },
            { 'tutorial-child-found': true, ...(paid ? { 'tutorial-reward-paid': true } : {}) }, false);
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(true);
        expect(record).toEqual(emptyCampaignsRecord());
        expect(profile).toEqual(before);
    });

    // A home tier without the grant beat is not the tutorial's plot either.
    it.each([{ home: {} }, { home: { tier: 0 } }])('leaves a found child with no plot grant to the square, which grants it and sends the team home: $home', async ({ home }) => {
        const { service } = setup(['act1.awakening'], [], home, { 'tutorial-child-found': true }, false);
        expect(await service.coldStartAtHome()).toBe(false);
    });
});


describe('unpaid tutorial skip home destination is a read-only preview', () => {
    it.each([false, true])('owes the actual granted welcome even when historic arrival is %s', async historic => {
        const { service, record } = setup(['act1.awakening', 'square.plot', ...(historic ? ['home.arrival'] : [])], [], { tier: 0 }, { 'tutorial-skip-home-pending': true });
        expect(await service.coldStartAtHome()).toBe(true);
        expect(record).toEqual(emptyCampaignsRecord());
    });
    it('does not manufacture an unowned home from a pending marker', async () => {
        const { service } = setup(['act1.awakening', 'square.plot'], [], {}, { 'tutorial-skip-home-pending': true });
        expect(await service.coldStartAtHome()).toBe(false);
    });
    it('still requires the actual plot grant beat', async () => {
        const { service } = setup(['act1.awakening'], [], { tier: 0 }, { 'tutorial-skip-home-pending': true });
        expect(await service.coldStartAtHome()).toBe(false);
    });
});
