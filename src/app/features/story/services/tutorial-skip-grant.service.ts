import { Injectable, inject } from '@angular/core';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { levelForXp } from '../../../shared/lib/xp-engine/xp-engine';
import { BALANCE } from '../../../shared/config/balance.config';
import { tutorialExperience, tutorialFloorItems } from '../config/tutorial-haul';
import { TUTORIAL_REWARD } from '../config/tutorial.config';

/**
 * The profile flag that makes the skip grant pay once. It is also the Poké
 * and RP's receipt (`claimStoryReward`), stamped in the same commit as they
 * land, after everything else. It is NOT the tutorial's own
 * `tutorial-reward-paid`, which the home routing reads as "the rescue was
 * played and paid" (`HomeArrivalService`).
 */
export const TUTORIAL_SKIP_GRANT_FLAG = 'tutorial-skip-grant-paid';

/** Each tutorial floor item's grant id on a skip: the receipt that makes it pay-once. */
export const tutorialSkipItemGrantId = (itemId: string) => `story:act1.tutorial-skip:${itemId}`;

/**
 * Skipping the tutorial leaves nobody weaker (owner 2026-12-02, from
 * launch-day feedback: "bringing people up to the same level or power who
 * skip the tutorial vs play it"). A save that skipped is handed, once, what
 * the tutorial would have given it (`tutorial-haul.ts`):
 *
 * - the tutorial floor's items (Apple, Oran Berry, Reviver Seed), less any
 *   the skip already carried out of the floor;
 * - its starter and partner topped up to the experience the floor's two
 *   enemies pay (never lowered: a Pokémon already past it keeps its own);
 * - the thanks reward (`TUTORIAL_REWARD`: the Poké, the RP and the
 *   materials), under receipts of its own.
 *
 * Every write is idempotent on its own receipt (each item's grant id, an XP
 * top-up that only raises, the flag the Poké and RP land with), and the
 * whole is stamped with `TUTORIAL_SKIP_GRANT_FLAG` last, so a retry after any
 * interruption pays what is still missing and nothing twice. A save that
 * skipped before this existed is paid on its next Play
 * (`TutorialSkipService.recoverPending`).
 */
@Injectable({ providedIn: 'root' })
export class TutorialSkipGrantService {
    private readonly grants = inject(ItemGrantService);
    private readonly save = inject(SaveService);

    /**
     * Pay it if it is owed. `skipping` is the skip's own recovery, before
     * `tutorial-skipped` is stamped; otherwise only a save carrying that flag
     * is owed. `carried` is what the skip already credited from the floor, by
     * item id (absent: unknown, the whole floor's items are granted).
     * Resolves true when nothing is owed any more.
     */
    async settle(alive: () => boolean, opts: { skipping?: boolean; carried?: Readonly<Record<string, number>> } = {}): Promise<boolean> {
        const profile = await this.save.getProfile();
        const flags = profile.storyFlags;
        if (flags[TUTORIAL_SKIP_GRANT_FLAG]) return true;
        if (!opts.skipping && !flags['tutorial-skipped']) return true;
        // A save that found the child played the tutorial through.
        if (flags['tutorial-child-found']) return true;
        if (!alive()) return false;

        for (const [itemId, qty] of Object.entries(tutorialFloorItems())) {
            const owed = qty - Math.max(0, opts.carried?.[itemId] ?? 0);
            if (owed <= 0) continue;
            if (!alive()) return false;
            await this.grants.grant({ id: tutorialSkipItemGrantId(itemId), itemId, qty: owed, source: 'generic' });
        }

        const roster = await this.save.getRoster();
        const bodies: [string | null | undefined, boolean][] = [[profile.heroRosterId, true], [profile.partnerRosterId, false]];
        for (const [id, killer] of bodies) {
            const entry = id ? roster.find(row => row.id === id) : undefined;
            if (!entry || !alive()) continue;
            const target = tutorialExperience(BALANCE.starterLevel, killer);
            // Only a Pokémon still short of the tutorial's haul is raised.
            if (entry.xp >= target || entry.level > BALANCE.starterLevel) continue;
            await this.save.updateRosterEntry(entry.id, { xp: target, level: Math.max(entry.level, levelForXp(target)) }, alive);
        }

        for (const material of TUTORIAL_REWARD.materials) {
            if (!alive()) return false;
            await this.grants.grant({ id: tutorialSkipItemGrantId(material.itemId), itemId: material.itemId, qty: material.qty, source: 'generic' });
        }
        if (!alive()) return false;
        await this.save.claimStoryReward(TUTORIAL_SKIP_GRANT_FLAG, TUTORIAL_REWARD.money, TUTORIAL_REWARD.rp);
        return true;
    }
}
