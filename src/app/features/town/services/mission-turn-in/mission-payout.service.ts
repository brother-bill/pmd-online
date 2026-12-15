import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { getItemDef } from '../../../../shared/config/item-registry';
import type { NewEgg } from '../../../../shared/lib/records/egg-records';
import { EggService, type EggReceipt } from '../egg.service';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import type { RankTier } from '../../../../shared/config/rank.config';
import { StoryTextDialogComponent } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/** What a turn-in paid, once the ledger took it. */
export interface MissionPayment {
    /** Item names, in the order paid: the job's own, the SOS offer, a treasure. */
    itemNames: string[];
    /** Rank tiers the RP crossed; their ceremony is `showRankUps`. */
    crossed: RankTier[];
    /**
     * What became of the notice's Egg (doc 91 §3.4): in the bag, in the Eggs
     * tab, refused because one is already held, or received before. Null
     * when the job carried none.
     */
    egg: EggReceipt | null;
}

/**
 * Paying a completed mission (doc 04), one way for every caller: the
 * bulletin board's Turn in, and the square's automatic turn-in of finished
 * rescues (`RescueTurnInService`, owner 2026-12-06).
 *
 * What is decided before this is the caller's: whether the server took the
 * completion (a board job's window, a rescue's confirmation), and which
 * extras the completion's own copy names. This only pays.
 */
@Injectable({ providedIn: 'root' })
export class MissionPayoutService {
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly sync = inject(SyncService);
    private readonly dialogService = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly eggs = inject(EggService);

    /**
     * Pay a completed mission, or null when the ledger refused it (already
     * turned in from another board, or never completed): then nothing past
     * the reward items is paid, and those are keyed by their grant ids, so
     * a genuine turn-in later cannot double them.
     *
     * `pointsOnly` is a shared SOS another rescuer reached first (the
     * completion's `rewardWon: false`): the reward went to them, so this
     * pays the rank points alone, with no reward item, offer, treasure or
     * money. The grant ids stay keyed by the mission id, which carries the
     * SOS id, so a retry, a second tab or a refresh adds no grant either way.
     *
     * `egg` is a daily notice's "???" Egg (doc 91 §3), handed over like the
     * reward items: before the status flip, keyed by its grant id
     * (`mission:<id>:egg`), so a reload in between keeps it and a second
     * press cannot pay twice. A player who already holds an Egg gets none.
     */
    async pay(
        doc: Pick<PmdMissionDoc, 'id'>,
        mission: Mission,
        extras: { bonusItem: string | null; treasure: string | null; egg?: NewEgg | null; pointsOnly?: boolean },
    ): Promise<MissionPayment | null> {
        if (extras.pointsOnly) {
            if (!(await this.save.setMissionStatus(doc.id, 'claimed'))) return null;
            const { crossed } = await this.save.awardRp(mission.reward.rp);
            this.sync.markDirty();
            return { itemNames: [], crossed, egg: null };
        }
        // Reward items are OWED before the mission is marked claimed
        // (2026-09-12). The status flip is the pay-once bound, so a reload
        // between it and the credit used to lose the reward outright with
        // the ledger insisting it had been paid; a queued grant survives
        // that reload, and the deterministic id makes a second press a
        // no-op rather than a second prize.
        if (mission.reward.item) {
            await this.grants.grant({
                id: `mission:${doc.id}:reward`,
                itemId: mission.reward.item,
                source: 'mission',
            });
        }
        // The SOS thank-you offer: the item the fallen player set aside for
        // whoever rescued them (owner 2026-12-02)
        if (extras.bonusItem) {
            await this.grants.grant({
                id: `mission:${doc.id}:bonus`,
                itemId: extras.bonusItem,
                source: 'bonus',
            });
        }
        // A top-rank daily notice's treasure (owner 2026-12-04): the
        // client's own extra, decided by the notice's id, owed under a fixed
        // grant id like the reward item above.
        if (extras.treasure) {
            await this.grants.grant({
                id: `mission:${doc.id}:treasure`,
                itemId: extras.treasure,
                source: 'mission',
            });
        }
        // A daily notice's Egg (doc 91 §3.4): the egg service refuses a
        // second one, and an id it has received before.
        const egg = extras.egg ? await this.eggs.receive(extras.egg) : null;
        // The state machine's word is final: only a `completed` doc becomes
        // `claimed`, once.
        if (!(await this.save.setMissionStatus(doc.id, 'claimed'))) return null;
        await this.save.earnMoney(mission.reward.money);
        const { crossed } = await this.save.awardRp(mission.reward.rp);
        // A hub checkpoint for the save snapshot
        this.sync.markDirty();
        const itemNames = [mission.reward.item, extras.bonusItem, extras.treasure]
            .filter((id): id is string => !!id)
            .map(id => getItemDef(id)?.name ?? id);
        return { itemNames, crossed, egg };
    }

    /**
     * The rank-up ceremony, one story box per tier crossed. Resolves when
     * the last one closes.
     */
    async showRankUps(crossed: readonly RankTier[]): Promise<void> {
        const closings = crossed.map(tier => {
            const lines = [
                this.t('story.board.rank-up.congrats'),
                // The badge is an ELEMENT on this line, not a character in
                // it: it is drawn from the one definition (doc 04 §Badges),
                // so the day art lands the ceremony shows the art. The
                // sentence still names the tier, which is what a screen
                // reader gets.
                { text: this.t('story.board.rank-up.now', { rank: tier.name }), badge: rankBadgeView(tier.tier) },
                tier.rewardMoney > 0
                    ? this.t('story.board.rank-up.reward', { money: tier.rewardMoney, slots: tier.bagSlots })
                    : this.t('story.board.rank-up.bag', { slots: tier.bagSlots }),
            ];
            const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData, StoryTextResult>(
                StoryTextDialogComponent,
                { data: { lines } },
            );
            return ref?.closed ? firstValueFrom(ref.closed, { defaultValue: undefined }) : Promise.resolve(undefined);
        });
        await Promise.all(closings);
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
