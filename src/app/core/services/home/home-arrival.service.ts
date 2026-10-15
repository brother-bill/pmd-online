import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import { StoryStateService } from '../story/story-state.service';
import { buildGateSnapshot } from '../progression/gate-snapshot';
import { coldStartAtHome } from '../../../shared/lib/story/home-arrival';
import { migrateStoryRecord } from '../../../shared/lib/story/story-record';
import { storyCampaigns } from '../../../shared/lib/story/campaign-registry';
import '../../../shared/lib/story/campaigns';

@Injectable({ providedIn: 'root' })
export class HomeArrivalService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);
    private readonly story = inject(StoryStateService);

    async coldStartAtHome(): Promise<boolean> {
        // A persisted welcome does not manufacture a plot in an imported or repaired save.
        if ((await this.save.getHome()).tier === undefined) return false;
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();
        // Destination preview must see the same legacy migration as StoryState reads.
        const snapshot = buildGateSnapshot({
            profile: { ...profile, story: migrateStoryRecord(profile.story) },
            clearedIds: this.progress.clearedIds(),
            arrivedRegionIds: this.progress.arrivedRegionIds(),
        });
        return coldStartAtHome(snapshot, await this.story.campaignsRecord(), storyCampaigns());
    }
}
