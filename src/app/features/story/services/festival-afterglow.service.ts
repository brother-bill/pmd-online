import { Injectable, inject } from '@angular/core';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { FESTIVAL_AFTERGLOWS, festivalAfterglow, type FestivalId } from '../lib/festival-afterglow';
import { StoryStateService } from './story-state.service';

/**
 * Is a Lantern Festival still in the air? (`festival-afterglow.ts`.) Read
 * from the save and the game clock each time it is asked: the Landing asks
 * per visit, the lake when it opens and each time it re-reads its clock.
 * Never rejects: a save it cannot read has no afterglow.
 */
@Injectable({ providedIn: 'root' })
export class FestivalAfterglowService {
    private readonly storyState = inject(StoryStateService);
    private readonly clock = inject(GAME_CLOCK);

    async current(): Promise<FestivalId | null> {
        try {
            const clockDays = await this.storyState.clockDays();
            const today = this.clock.gameDay();
            const stamped = FESTIVAL_AFTERGLOWS.filter(row => clockDays[row.beat] === today);
            if (stamped.length === 0) return null;
            const beats = [...new Set(stamped.flatMap(row => [row.beat, row.next]))];
            const played = new Set<string>();
            for (const beat of beats) if (await this.storyState.hasBeat(beat)) played.add(beat);
            return festivalAfterglow({ clockDays, today, played: beat => played.has(beat) });
        } catch {
            return null;
        }
    }
}
