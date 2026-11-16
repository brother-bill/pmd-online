import { Injectable, inject } from '@angular/core';
import { TUTORIAL_REWARD } from '../config/tutorial.config';
import type { RankTier } from '../../../shared/config/rank.config';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';

/** The receipt flag that makes the Poké and RP pay-once (`claimStoryReward`). */
export const TUTORIAL_REWARD_FLAG = 'tutorial-reward-paid';

/** Each material's grant id: the receipt that makes it pay-once. */
export const tutorialMaterialGrantId = (itemId: string) => `story:act1.tutorial:${itemId}`;

/**
 * The tutorial rescue's reward (`TUTORIAL_REWARD`): the Poké, the RP and the
 * starter materials the parent hands over at home (`PlotScene`, the family's
 * thank-you). It moved here from the square with the scene; what it writes,
 * and the receipts it writes them under, did not change.
 */
@Injectable({ providedIn: 'root' })
export class TutorialRewardService {
    private readonly grants = inject(ItemGrantService);
    private readonly save = inject(SaveService);

    /**
     * Pay it, or finish paying it. Every write is idempotent on its own
     * receipt — each material on its grant id, the Poké and RP on
     * `tutorial-reward-paid` — so a retry after any interruption pays what is
     * still missing and nothing twice.
     *
     * Resolves with the rank tiers the RP crossed on THIS call (none on a
     * retry that finds it already claimed), or null when `alive` went false
     * before the claim, in which case the caller shows no handout.
     */
    async pay(alive: () => boolean): Promise<RankTier[] | null> {
        for (const material of TUTORIAL_REWARD.materials) {
            if (!alive()) return null;
            await this.grants.grant({ id: tutorialMaterialGrantId(material.itemId), ...material });
        }
        if (!alive()) return null;
        const { crossed } = await this.save.claimStoryReward(TUTORIAL_REWARD_FLAG, TUTORIAL_REWARD.money, TUTORIAL_REWARD.rp);
        return crossed;
    }
}
