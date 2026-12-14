import { Injectable, inject } from '@angular/core';
import { StoryStateService } from '../../story/services/story-state.service';
import { FeatureGateService } from './feature-gate.service';
import { TOWN_TRAVEL_STOPS, isTravelStopHere, type TownTravelStop } from '../config/town-travel';

/** One Travel page row: the stop, and whether the player is standing at it. */
export interface TownTravelRow {
    readonly stop: TownTravelStop;
    readonly here: boolean;
}

/**
 * Which fast-travel stops are open (`town-travel.ts`): a stop is open when
 * the road or door it stands for is. Reads only, like the gates it asks,
 * and total: a save that cannot be read shuts a gated stop, never opens it,
 * and never throws.
 */
@Injectable({ providedIn: 'root' })
export class TownTravelService {
    private readonly storyState = inject(StoryStateService);
    private readonly featureGates = inject(FeatureGateService);

    /** The open stops, in the page's order, each saying whether it is `sceneKey`'s place. */
    async rows(sceneKey: string | undefined): Promise<readonly TownTravelRow[]> {
        const open = await Promise.all(TOWN_TRAVEL_STOPS.map(stop => this.isOpen(stop)));
        return TOWN_TRAVEL_STOPS.filter((_, index) => open[index]).map(stop => ({
            stop,
            here: isTravelStopHere(stop, sceneKey),
        }));
    }

    /** Is this stop's road or door open? */
    async isOpen(stop: TownTravelStop): Promise<boolean> {
        try {
            if (stop.beat && !(await this.storyState.hasBeat(stop.beat))) return false;
            if (stop.feature && !(await this.featureGates.isRemembered(stop.feature))) return false;
            return true;
        } catch {
            return false;
        }
    }
}
