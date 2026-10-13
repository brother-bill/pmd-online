import { TestBed } from '@angular/core/testing';
import { HomeArrivalService } from './home-arrival.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { ProgressService } from '../progress/progress.service';
import { installBuiltInStoryCampaigns } from '../../../shared/lib/story/campaigns';
import { emptyCampaignsRecord } from '../../../shared/lib/story/story-record';

function setup(held: string[], cleared: string[] = []) {
    installBuiltInStoryCampaigns();
    const beats = new Set(held);
    const record = emptyCampaignsRecord();
    const campaignsRecord = vi.fn(async () => record);
    TestBed.configureTestingModule({ providers: [
        { provide: SaveService, useValue: { getProfile: async () => ({
            rankPoints: 0, story: { beats: Object.fromEntries(held.map(id => [`spine.${id}`, true])) },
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
    it('leaves legacy saves in town until the home welcome is recorded', async () => {
        const { service, campaignsRecord } = setup(['act1.awakening', 'square.plot']);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(campaignsRecord).toHaveBeenCalledTimes(1);
    });

    it('starts a welcomed player at home without spending story counters', async () => {
        const { service, record } = setup(['act1.awakening', 'home.arrival', 'square.plot']);
        expect(await service.coldStartAtHome()).toBe(true);
        expect(record).toEqual(emptyCampaignsRecord());
    });

    it('sends a welcomed player with a pending Alakazam scene to the plaza', async () => {
        const { service, record } = setup(['act1.awakening', 'home.arrival', 'square.plot'], ['tiny-woods']);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(record).toEqual(emptyCampaignsRecord());
    });
});
