import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { ProgressService } from '../progress/progress.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { storyCampaigns } from '../../../shared/lib/story/campaign-registry';
import { HOME_ARRIVAL_BEAT, plazaSpawnOwed } from '../../../shared/lib/story/home-arrival';
import { emptyGateSnapshot } from '../../../shared/lib/progression/gate';
import '../../../shared/lib/story/campaigns';

@Injectable({ providedIn: 'root' })
export class HomeArrivalService {
    private readonly save = inject(SaveService);
    private readonly story = inject(StoryStateService);
    private readonly progress = inject(ProgressService);

    /** Only the menu asks this; dungeon-return destinations remain scene-owned. */
    async startAtHome(): Promise<boolean> {
        if (!(await this.story.hasBeat(HOME_ARRIVAL_BEAT))) return false;
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();
        const strip = (key: string) => key.startsWith('spine.') ? key.slice(6) : key;
        const snapshot = {
            ...emptyGateSnapshot(),
            beats: new Set(Object.entries(profile.story?.beats ?? {})
                .filter(([, done]) => done === true).map(([key]) => strip(key))),
            choices: Object.fromEntries(Object.entries(profile.story?.choices ?? {})
                .map(([key, value]) => [strip(key), value])),
            clearedCounts: Object.fromEntries(DUNGEON_REGISTRY
                .filter(dungeon => this.progress.isCleared(dungeon.id))
                .map(dungeon => [dungeon.id, 1])),
            rankTier: rankForRp(profile.rankPoints).tier,
        };
        return !plazaSpawnOwed(snapshot, await this.story.campaignsRecord(), storyCampaigns());
    }
}
