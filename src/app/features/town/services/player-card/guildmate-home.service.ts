import { Injectable, inject } from '@angular/core';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { HomeService } from '../../../home/services/home.service';
import { HomeVisitRequestService } from '../../../home/services/home-visit-request.service';
import { friendCardName } from '../../../multiplayer/ui/dialog/friend-action/friend-action.component';

/**
 * Visit home on a guildmate's player card (doc 102 §4 idea 1): whether their
 * door is open to this player, and the walk there. The door is api-time's to
 * answer (`HomeService.fetchVisitHome`), which says the same of a closed home
 * as of none, so the card does too.
 */
@Injectable({ providedIn: 'root' })
export class GuildmateHomeService {
    private readonly homes = inject(HomeService);
    private readonly visits = inject(HomeVisitRequestService);

    /** Is their home open to me now? False for closed, none, or no answer. Never rejects. */
    async isOpen(player: Pick<PlayerCard, 'userId'>): Promise<boolean> {
        return (await this.homes.fetchHome(String(player.userId))) !== null;
    }

    /** Walk home and on to theirs, as the Friends list's Visit does. */
    visit(player: Readonly<PlayerCard>): Promise<void> {
        return this.visits.request({ kind: 'async', userId: String(player.userId), teamName: friendCardName(player) });
    }
}
