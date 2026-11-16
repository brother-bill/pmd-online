import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { buildGateSnapshot } from '../../../core/services/progression/gate-snapshot';
import { HOME_ARRIVAL_BEAT } from '../../../shared/lib/story/home-arrival';
import { migrateStoryRecord } from '../../../shared/lib/story/story-record';

@Injectable({ providedIn: 'root' })
export class HomeArrivalService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);

    /**
     * Whether Play owes the plot a scene. Only the tutorial's own seam does:
     * every other returning player, home owner or not, starts in the square's
     * plaza (owner, 2026-11-01: the square is where players head anyway, and
     * the plot is one road west of it).
     */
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
        return false;
    }
}
