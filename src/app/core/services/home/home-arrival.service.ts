import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import { StoryStateService } from '../story/story-state.service';
import { buildGateSnapshot } from '../progression/gate-snapshot';
import { coldStartAtHome, HOME_ARRIVAL_BEAT } from '../../../shared/lib/story/home-arrival';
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
        const campaigns = await this.story.campaignsRecord();
        // A found child whose family has not yet thanked the team at home:
        // the thanks (and then the welcome) are the plot's to play, and the
        // plot it stands on has been granted. Without the grant, the square
        // grants it and sends the team on.
        if (profile.storyFlags?.['tutorial-child-found'] === true &&
            snapshot.beats.has('square.plot') && !snapshot.beats.has('act1.tutorial')) return true;
        // A completed, paid rescue may have committed its plot immediately
        // before closing the game. The real Plot scene still owes its welcome.
        // Grandfathered tutorial records have no payment receipt and retain
        // their existing town routing. No preview spends the welcome beat.
        if ((profile.storyFlags?.['tutorial-reward-paid'] === true ||
            profile.storyFlags?.['tutorial-skip-home-pending'] === true) &&
            snapshot.beats.has('act1.tutorial') && snapshot.beats.has('square.plot') &&
            (profile.storyFlags?.['tutorial-skip-home-pending'] === true || !snapshot.beats.has(HOME_ARRIVAL_BEAT))) return true;
        return coldStartAtHome(snapshot, campaigns, storyCampaigns());
    }
}
