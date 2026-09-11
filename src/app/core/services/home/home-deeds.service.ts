import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { HOME_TIERS, homeGateSatisfied, homeTier } from '../../../shared/config/home.config';
import type { HomeTierDef } from '../../../shared/config/home.config';
import { StoryStateService } from '../story/story-state.service';

/**
 * Persian's deeds (design doc 22 §1.1, T2b): the four loans that turn a
 * campsite into a yard.
 *
 * "The loan is a purchase, not debt: there is no repayment schedule, no
 * interest, no nagging — Animal Crossing's mortgage is the JOKE, not the
 * mechanic, and Persian tells it himself." So this service has exactly one
 * verb, `buy`, and no ledger.
 *
 * Payment comes out of the BANK (doc 22 §9), never carried Poké: you cannot
 * lose a deed to a collapse.
 */

export type DeedRefusal = 'no-next-tier' | 'gate-locked' | 'not-enough-banked';

export type DeedResult =
    | { ok: true; tier: HomeTierDef }
    | { ok: false; reason: DeedRefusal };

export function deedRefusalKey(reason: DeedRefusal): string {
    return `story.home.deed.refused.${reason}`;
}

/** What the bank counter needs to render one row. */
export interface DeedOffer {
    def: HomeTierDef;
    price: number;
    /** Gate satisfied AND the vault covers it. */
    affordable: boolean;
    unlocked: boolean;
}

@Injectable({ providedIn: 'root' })
export class HomeDeedsService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly story = inject(StoryStateService);

    /** Highest tier owned; -1 before Persian grants the plot at all. */
    async ownedTier(): Promise<number> {
        const home = await this.save.getHome();
        return home.tier ?? -1;
    }

    /** The single deed Persian is willing to sell next, if any. */
    async nextTier(): Promise<HomeTierDef | undefined> {
        const owned = await this.ownedTier();
        return HOME_TIERS.find(t => t.tier === owned + 1);
    }

    /** The whole ladder, for the Charter page and the bank counter. */
    async offers(): Promise<DeedOffer[]> {
        const [owned, profile] = await Promise.all([this.ownedTier(), this.save.getProfile()]);
        const banked = profile.bankMoney ?? 0;
        const offers: DeedOffer[] = [];
        for (const def of HOME_TIERS) {
            if (def.tier <= owned) continue;
            // The campsite is Persian's GIFT, not his stock (doc 22 §1.1) —
            // it arrives with the `square.plot` scene, so it never appears
            // at the counter, locked or otherwise.
            if (def.loanPoke === 0) continue;
            const unlocked = homeGateSatisfied(def.unlock, {
                hasBeat: () => false,
                ownedTier: owned,
            });
            offers.push({
                def,
                price: def.loanPoke,
                unlocked,
                affordable: unlocked && banked >= def.loanPoke,
            });
        }
        return offers;
    }

    /**
     * Buy the next deed. Money moves first and the tier is stamped second,
     * so a failure between them costs the player nothing they can see —
     * and the reverse order would hand out free houses.
     */
    async buy(tier: number): Promise<DeedResult> {
        const def = homeTier(tier);
        const owned = await this.ownedTier();
        if (!def || def.tier !== owned + 1) return { ok: false, reason: 'no-next-tier' };

        const satisfied = homeGateSatisfied(def.unlock, {
            hasBeat: () => false,
            ownedTier: owned,
        });
        if (!satisfied) return { ok: false, reason: 'gate-locked' };

        if (!(await this.save.spendBankMoney(def.loanPoke))) {
            return { ok: false, reason: 'not-enough-banked' };
        }
        await this.save.updateHome({ tier: def.tier });
        // The standing axis moves +1 toward Persian on each deed (doc 22 §1.1)
        try {
            await this.story.markBeat(`home.deed.${def.tier}`);
        } catch {
            // A story-record hiccup must never cost a deed already paid for
        }
        this.sync.markDirty();
        return { ok: true, tier: def };
    }

    /** Persian's line for a tier: one on purchase, one standing at the bank. */
    purchaseLineKey(tier: number): string {
        return `story.home.persian.tier${tier}.buy`;
    }

    standingLineKey(tier: number): string {
        return `story.home.persian.tier${tier}.hint`;
    }
}
