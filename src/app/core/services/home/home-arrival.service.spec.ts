import { TestBed } from '@angular/core/testing';
import { HomeArrivalService } from './home-arrival.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { ProgressService } from '../progress/progress.service';
import { installBuiltInStoryCampaigns } from '../../../shared/lib/story/campaigns';
import { emptyCampaignsRecord, migrateStoryRecord } from '../../../shared/lib/story/story-record';

function setup(held: string[], cleared: string[] = [], home: { tier?: number } = { tier: 0 }, storyFlags: Record<string, boolean> = {}) {
    installBuiltInStoryCampaigns();
    const beats = new Set(held);
    const record = emptyCampaignsRecord();
    const campaignsRecord = vi.fn(async () => record);
    TestBed.configureTestingModule({ providers: [
        { provide: SaveService, useValue: { getHome: async () => home, getProfile: async () => ({
            rankPoints: 0, storyFlags, story: { v: 3, beats: Object.fromEntries([...held, 'act1.tutorial'].map(id => [`spine.${id}`, true])) },
        }) } },
        { provide: StoryStateService, useValue: {
            hasBeat: async (id: string) => beats.has(id), campaignsRecord,
        } },
        { provide: ProgressService, useValue: {
            whenLoaded: async () => undefined, clearedIds: () => new Set(cleared),
            arrivedRegionIds: () => new Set(['eastern-isles']),
        } },
    ] });
    return { service: TestBed.inject(HomeArrivalService), record, campaignsRecord };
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
        const { service, record } = setup(['act1.awakening', 'home.arrival', 'square.plot'], ['tiny-woods']);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(record).toEqual(emptyCampaignsRecord());
    });
});

describe('tutorial first-visit seam reload', () => {
    it('routes a paid tutorial with a granted plot to its still-unspent home welcome', async () => {
        const { service, record } = setup(['act1.awakening', 'square.plot'], [], { tier: 0 }, { 'tutorial-reward-paid': true });
        expect(await service.coldStartAtHome()).toBe(true);
        expect(record).toEqual(emptyCampaignsRecord());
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
