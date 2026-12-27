import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { RESCUE_SHORTCUTS, rescueShortcutChance, type Mission, type PmdMissionClaim } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { CraftingService } from '../../../../core/services/craft-bench/crafting.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PartyGoodsService } from '../../../../core/services/party-goods/party-goods.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { craftOutputName } from '../../../../shared/lib/craft-resolver/craft-output-name';
import { recipesTaughtAtRank } from '../../../../shared/lib/craft-resolver/craft-teaching';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import type { NewEgg } from '../../../../shared/lib/records/egg-records';
import { EggService, type EggReceipt } from '../egg.service';
import { TaughtRecipesNoticeService } from '../taught-recipes-notice.service';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import type { RankUp } from '../../../../shared/lib/rank/rank-rewards';
import { BALANCE } from '../../../../shared/config/balance.config';
import { StoryTextDialogComponent } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { getStoryQuest, type StoryQuestDef } from '../../../story/config/story-quests';
import type { StoryTextData, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * Who turned a job in: the bulletin board's Turn in, or the square on the
 * team's return (doc 82). Written to the claim record (doc 82 §9).
 */
export type TurnInVia = PmdMissionClaim['via'];

/** What a turn-in paid, once the ledger took it. */
export interface MissionPayment {
    /** Item ids, in the order paid: the job's own, the SOS offer, a treasure, a Dust. */
    itemIds: string[];
    /** The same items' names in the player's language, to print and never to store. */
    itemNames: string[];
    /** Rank tiers the RP crossed; their ceremony is `showRankUps`. */
    crossed: RankUp[];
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
    private readonly crafting = inject(CraftingService);
    private readonly taughtNotice = inject(TaughtRecipesNoticeService);
    private readonly crashReports = inject(CrashReportService);
    private readonly goods = inject(PartyGoodsService);

    /**
     * Pay a completed mission, or null when the ledger refused it (already
     * turned in from another board, or never completed): then nothing past
     * the reward items is paid, and those are keyed by their grant ids, so
     * a genuine turn-in later cannot double them. A turn-in a reload cut
     * short pays nothing twice when it runs again (`claim`, doc 82 §6).
     *
     * `pointsOnly` is a shared SOS another rescuer reached first (the
     * completion's `rewardWon: false`): the reward went to them, so this
     * pays the rank points alone, with no reward item, offer, treasure,
     * Dust or money. The grant ids stay keyed by the mission id, which
     * carries the SOS id, so a retry, a second tab or a refresh adds no
     * grant either way.
     *
     * `egg` is a daily notice's "???" Egg (doc 91 §3), handed over like the
     * reward items: before the status flip, keyed by its grant id
     * (`mission:<id>:egg`), so a reload in between keeps it and a second
     * press cannot pay twice. A player who already holds an Egg gets none.
     *
     * `flags` are a story quest's `setsFlags`, written in the same commit as
     * the money and rank points (doc 82 §6).
     *
     * `via` is who turned it in and `vaultPoke` the Poké api-time minted into
     * the Post Vault for it, when the caller was told (a daily job's first
     * completion). Both go into the claim record (doc 82 §9), which this
     * builds from what it paid and writes with the status flip: the money
     * and rank points as credited (zeros for "points only", and for rank
     * points a rescue's pair caps withheld, as `rescueMissionAsPaid` left
     * them), the item ids in the order paid, and where the Egg went (none
     * for a duplicate).
     */
    async pay(
        doc: Pick<PmdMissionDoc, 'id'>,
        mission: Mission,
        extras: {
            bonusItem: string | null;
            treasure: string | null;
            /** A top-rank daily notice's type Dust (`boardDust`). */
            dust?: string | null;
            egg?: NewEgg | null;
            pointsOnly?: boolean;
            flags?: readonly string[];
            via: TurnInVia;
            vaultPoke?: number;
        },
    ): Promise<MissionPayment | null> {
        const flags = extras.flags ?? [];
        if (extras.pointsOnly) {
            const reward = { money: 0, rp: mission.reward.rp, flags };
            const crossed = await this.claim(doc.id, reward, claimRecord(extras, reward, [], null));
            if (!crossed) return null;
            this.sync.markDirty();
            return { itemIds: [], itemNames: [], crossed, egg: null };
        }
        // Reward items are OWED before the mission is marked claimed
        // (2026-09-12). The status flip is the pay-once bound, so a reload
        // between it and the credit used to lose the reward outright with
        // the ledger insisting it had been paid; a queued grant survives
        // that reload, and the deterministic id makes a second press a
        // no-op rather than a second prize. The money and rank points have
        // their own pay-once receipt, written with them before the flip
        // (`claim`, doc 82 §6).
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
        // A top-rank daily notice's type Dust (doc 88 §5), owed the same way.
        if (extras.dust) {
            await this.grants.grant({
                id: `mission:${doc.id}:exclusive`,
                itemId: extras.dust,
                source: 'mission',
            });
        }
        // A daily notice's Egg (doc 91 §3.4): the egg service refuses a
        // second one, and an id it has received before.
        const egg = extras.egg ? await this.eggs.receive(extras.egg) : null;
        const reward = { money: mission.reward.money, rp: mission.reward.rp, flags };
        const itemIds = [mission.reward.item, extras.bonusItem, extras.treasure, extras.dust].filter((id): id is string => !!id);
        const crossed = await this.claim(doc.id, reward, claimRecord(extras, reward, itemIds, egg));
        if (!crossed) return null;
        // The SOS offer is another player's item: counted and listed once,
        // behind the claim that is won once (doc 100 §4.8).
        if (extras.bonusItem) {
            await this.goods
                .record([{ how: 'thanks', item: extras.bonusItem, count: 1, from: mission.client }])
                .catch(this.crashReports.reportRejection('MissionPayoutService.bonusItem'));
        }
        // A hub checkpoint for the save snapshot
        this.sync.markDirty();
        const itemNames = itemIds.map(id => this.itemName(id));
        return { itemIds, itemNames, crossed, egg };
    }

    /**
     * The money and rank points, then the status flip, then the receipt's
     * clear (doc 82 §6), each a step a reload can land between:
     *
     * - The money, the rank points, the tiers' money, a story quest's flags
     *   and the receipt are ONE
     *   profile commit (`claimMissionReward`), refused (null) unless the doc
     *   is still `completed`. A tab that dies after it and before the flip
     *   finds the receipt on the next turn-in: nothing is added, and the
     *   tiers it recorded come back for the ceremony.
     * - The state machine's word is final: only a `completed` doc becomes
     *   `claimed`, once, and a flip that loses (another turn-in got there
     *   first) pays this caller nothing more and returns null. The claim
     *   record rides in the flip's own patch, so a refused flip writes none.
     * - A receipt left by a tab that died after the flip is swept at load
     *   (`SaveService.normaliseMissions`).
     */
    private async claim(
        missionId: string,
        reward: { money: number; rp: number; flags: readonly string[] },
        record: PmdMissionClaim,
    ): Promise<RankUp[] | null> {
        const claim = await this.save.claimMissionReward(missionId, reward);
        if (!claim) return null;
        if (!(await this.save.setMissionStatus(missionId, 'claimed', record))) return null;
        await this.save.clearMissionClaimReceipts(missionId);
        return claim.crossed;
    }

    /**
     * The rank-up ceremony, one story box per tier crossed. Resolves when
     * the last one closes. A tier that teaches a recipe says so on a last
     * line (doc 53 §15), and one that opens a quest names it, the first
     * time only. So does one that finds shortcuts on rescues, or more of
     * them (doc 105 §10).
     */
    async showRankUps(crossed: readonly RankUp[]): Promise<void> {
        const learned = await this.learnRankRecipes(crossed);
        const closings = crossed.map(tier => {
            const lines = [
                this.t('story.board.rank-up.congrats'),
                // The badge is an ELEMENT on this line, not a character in
                // it: it is drawn from the one definition (doc 04 §Badges),
                // so the day art lands the ceremony shows the art. The
                // sentence still names the tier, which is what a screen
                // reader gets.
                { text: this.t('story.board.rank-up.now', { rank: tier.name }), badge: rankBadgeView(tier.tier) },
                // A tier climbed back into pays its prize once per save
                // (owner 2026-12-19); the line names the small item instead.
                tier.repeat
                    ? this.t('story.board.rank-up.repeat', { item: this.itemName(BALANCE.rankRepeatReward.itemId), slots: tier.bagSlots })
                    : tier.rewardMoney > 0
                        ? this.t('story.board.rank-up.reward', { money: tier.rewardMoney, slots: tier.bagSlots })
                        : this.t('story.board.rank-up.bag', { slots: tier.bagSlots }),
                ...taughtBy(tier)
                    .filter(id => learned.has(id))
                    .map(id => this.t('story.board.rank-up.recipe', { name: craftOutputName(id, (key, params) => this.t(key, params)) })),
                ...questsOpenedBy(tier).map(quest => this.t('story.board.rank-up.quest', { title: this.t(quest.titleKey) })),
                ...shortcutLines(tier).map(({ key, params }) => this.t(key, params)),
            ];
            const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData, StoryTextResult>(
                StoryTextDialogComponent,
                { data: { lines } },
            );
            return ref?.closed ? firstValueFrom(ref.closed, { defaultValue: undefined }) : Promise.resolve(undefined);
        });
        await Promise.all(closings);
    }

    /**
     * Learn what the crossed tiers teach before the ceremony names it, so the
     * square's notice (`TaughtRecipesNoticeService`) does not say it again,
     * and return the ids that were new. `learnTaught` learns the story's
     * recipes too: what no line here names is handed to that notice. A write
     * that fails costs the line, never the ceremony, and leaves the recipe
     * for the notice.
     */
    private async learnRankRecipes(crossed: readonly RankUp[]): Promise<ReadonlySet<string>> {
        const named = new Set(crossed.flatMap(taughtBy));
        if (named.size === 0) return named;
        try {
            const learned = await this.crafting.learnTaught();
            this.taughtNotice.hold(learned.filter(id => !named.has(id)));
            return new Set(learned);
        } catch (error) {
            this.crashReports.reportRejection('rank-up/taught-recipes')(error);
            return new Set();
        }
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

/** The recipes a crossed tier teaches; none when it is climbed back into. */
function taughtBy(tier: RankUp): string[] {
    return tier.repeat ? [] : recipesTaughtAtRank(tier.tier);
}

/** The quest a tier opens on the bulletin board, as a list; none when it is climbed back into. */
function questsOpenedBy(tier: RankUp): StoryQuestDef[] {
    const quest = tier.repeat || !tier.opensQuest ? undefined : getStoryQuest(tier.opensQuest);
    return quest ? [quest] : [];
}

/**
 * What a tier says of the shortcuts on rescues (doc 105 §10), as a list: that
 * it is the first to find them, or that it finds more. The chances are the
 * rule's own (`rescueShortcutChance`). None when the tier is climbed back
 * into, or while the shortcuts are off.
 */
function shortcutLines(tier: RankUp): { key: string; params?: Record<string, number> }[] {
    if (!BALANCE.rescueShortcuts.enabled || tier.repeat) return [];
    const before = rescueShortcutChance(tier.tier - 1);
    if (rescueShortcutChance(tier.tier) <= before) return [];
    return before > 0
        ? [{ key: 'story.board.rank-up.shortcuts-more' }]
        : [{ key: 'story.board.rank-up.shortcuts', params: { floor: RESCUE_SHORTCUTS.floorsPerRoll } }];
}

/**
 * The claim record (doc 82 §9, pmd-contracts' `PmdMissionClaimSchema`) of a
 * turn-in that paid `reward` and `rewardItemIds`. Money and rank points as
 * `claimMissionReward` credits them (never below zero); an Egg turned away as
 * a duplicate gave none, so it leaves no `egg`.
 */
function claimRecord(
    extras: { via: TurnInVia; vaultPoke?: number },
    reward: { money: number; rp: number },
    rewardItemIds: readonly string[],
    egg: EggReceipt | null,
): PmdMissionClaim {
    const vaultPoke = Math.max(0, Math.floor(extras.vaultPoke ?? 0));
    return {
        at: new Date().toISOString(),
        via: extras.via,
        money: Math.max(0, reward.money),
        rp: Math.max(0, reward.rp),
        rewardItemIds: [...rewardItemIds],
        ...(egg !== null && egg !== 'duplicate' ? { egg } : {}),
        ...(vaultPoke > 0 ? { vaultPoke } : {}),
    };
}
