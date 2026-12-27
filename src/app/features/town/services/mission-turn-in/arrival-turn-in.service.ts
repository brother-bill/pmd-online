import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { claimRewardScene } from '../../../dungeon/lib/missions/claim-reward-scene';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { rewardSceneSkip, type RewardSceneSkip } from '../../../story/lib/reward-scene';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { TurnInSummaryDialogComponent } from '../../ui/dialog/turn-in-summary-dialog/turn-in-summary-dialog.component';
import { turnInSummary, type TurnInSummaryData } from '../../ui/dialog/turn-in-summary-dialog/turn-in-summary';
import { BoardRecruitOfferService } from './board-recruit-offer.service';
import { MissionPayoutService } from './mission-payout.service';
import { MissionTurnInService, type BatchTurnIn, type TurnInPaid } from './mission-turn-in.service';

/** The square's side of an arrival's turn-in: its visit, and its walker. */
export interface ArrivalTurnInHost {
    /** False once the visit is over: nothing more is paid or shown. */
    alive: () => boolean;
    /** Hold (true) or free (false) the walker, so nobody walks off mid-claim. */
    holdWalker: (held: boolean) => void;
}

/**
 * Finished daily jobs and story quests, turned in on arrival in the square
 * (doc 82 §2–§8). The square calls `turnInFinished` once per quiet entry,
 * before its expedition board opens and before the owed-grant drain; rescues
 * keep their own pass (`RescueTurnInService`), just before this one, and are
 * not listed here.
 *
 * 1. The walker is held and a polite status line says how many jobs are
 *    being turned in, while their server words are out
 *    (`MissionTurnInService.turnInAll`: all at once, one timeout at most).
 * 2. One reward scene per paid job, daily jobs and story quests alike,
 *    oldest first (owner 2026-12-19: "it should cycle through the thank
 *    yous from all the pokemon related to those missions"): the client
 *    (and, on a rescue job, the Pokémon brought home) thanks the team, a
 *    quest's outro is read, and the client hands over that job's rewards
 *    one press at a time (`claimRewardScene`). Every box carries one Skip
 *    that ends the batch: no more scenes, straight to the summary. A
 *    Lastlight quest's scene plays here too.
 * 3. ONE "Jobs turned in" summary (`TurnInSummaryDialogComponent`): the
 *    totals, and every job that was not paid.
 * 4. The rank-ups, every tier every job crossed.
 * 5. A rescued Pokémon's ask, for each paid daily rescue whose "???" was
 *    the client (`BoardRecruitOfferService`, owner 2026-12-21: "It should
 *    ask to join the team after the turn-in"), oldest job first.
 *
 * Before any of it, a claimed quest whose story beat a closed tab lost gets
 * it recorded (`StoryQuestService.recordMissedClaims`), with nothing shown.
 *
 * The scenes are presentation: every job was paid in step 1, and nothing
 * here pays; step 5 adds a Pokémon only on the player's Yes. An item with
 * no room is owed: the drain that follows places it, with at most one
 * make-room panel, on the next visit if a Resume at the board came between.
 * Nothing is shown when nothing finished.
 */
@Injectable({ providedIn: 'root' })
export class ArrivalTurnInService {
    private readonly turnIns = inject(MissionTurnInService);
    private readonly payout = inject(MissionPayoutService);
    private readonly recruitOffers = inject(BoardRecruitOfferService);
    private readonly rewardScene = inject(RewardSceneService);
    private readonly storyQuests = inject(StoryQuestService);
    private readonly dialogs = inject(DialogService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);

    /** Turn in every finished job, and show what came of it. Resolves with each job's outcome. */
    async turnInFinished(host: ArrivalTurnInHost): Promise<BatchTurnIn[]> {
        // Reported, never thrown: a repair that fails waits for the next
        // entry and does not hold up the jobs finished now.
        await this.storyQuests.recordMissedClaims(host.alive).catch(this.crashReports.reportRejection('hub/quest-beats'));
        const docs = await this.turnIns.finishedJobs();
        if (docs.length === 0 || !host.alive()) return [];
        host.holdWalker(true);
        try {
            const notice = this.notices.show({
                text: docs.length === 1
                    ? this.t('story.turn-in-summary.notice.one')
                    : this.t('story.turn-in-summary.notice.many', { count: docs.length }),
                dismissLabel: this.t('story.turn-in-summary.notice.dismiss'),
                // Up until the words are back, however long that is.
                durationMs: 0,
            });
            let results: BatchTurnIn[];
            try {
                results = await this.turnIns.turnInAll(docs, { via: 'arrival', alive: host.alive });
            } finally {
                notice.dismiss();
            }
            const paid = results.flatMap(({ outcome }) => (outcome.kind === 'paid' ? [outcome] : []));
            const skip = rewardSceneSkip();
            for (const turnIn of paid) {
                if (!host.alive()) return results;
                if (skip.skipped()) break;
                await this.playScene(turnIn, skip);
                // A story scene hands the walker back when it ends.
                host.holdWalker(true);
            }
            if (!host.alive()) return results;
            const summary = turnInSummary(results, (key, params) => this.t(key, params));
            if (summary) await this.showSummary(summary);
            if (host.alive()) await this.payout.showRankUps(paid.flatMap(turnIn => turnIn.payment.crossed));
            for (const { recruit } of paid) {
                if (!host.alive()) return results;
                if (recruit) await this.recruitOffers.ask(recruit).catch(this.crashReports.reportRejection('hub/turn-in-recruit'));
            }
            return results;
        } finally {
            host.holdWalker(false);
        }
    }

    /** One paid job's reward scene at the arrival: the thanks, a quest's outro, the handout (doc 82 §3). */
    private async playScene(turnIn: TurnInPaid, skip: RewardSceneSkip): Promise<void> {
        const { quest, mission, bonusItem, treasure, dust, pointsOnly, rpWithheld } = turnIn;
        const outro = quest ? this.storyQuests.lines(quest.outro, await this.storyQuests.lineParams()) : undefined;
        const scene = claimRewardScene(
            { ...mission, reward: { ...mission.reward, bonusItem: bonusItem ?? undefined } },
            outro,
            itemId => itemNameText(itemId, (key, params) => this.t(key, params)),
            { pointsOnly, rpWithheld, treasure, dust },
        );
        await this.rewardScene.play({ ...scene, skip }).catch(this.crashReports.reportRejection('hub/turn-in-scene'));
    }

    private async showSummary(data: TurnInSummaryData): Promise<void> {
        const ref = this.dialogs.open<TurnInSummaryDialogComponent, TurnInSummaryData, void>(TurnInSummaryDialogComponent, { data });
        if (ref?.closed) await firstValueFrom(ref.closed, { defaultValue: undefined });
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
