import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { claimRewardScene } from '../../../dungeon/lib/missions/claim-reward-scene';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { TurnInSummaryDialogComponent } from '../../ui/dialog/turn-in-summary-dialog/turn-in-summary-dialog.component';
import { turnInSummary, type TurnInSummaryData } from '../../ui/dialog/turn-in-summary-dialog/turn-in-summary';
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
 * after the gift arrivals and before the owed-grant drain; rescues keep
 * their own pass (`RescueTurnInService`) and are not listed here.
 *
 * 1. The walker is held and a polite status line says how many jobs are
 *    being turned in, while their server words are out
 *    (`MissionTurnInService.turnInAll`: all at once, one timeout at most).
 * 2. One reward scene per story quest, oldest first: the client (and the
 *    Pokémon brought home) thanks the team and the outro is read, with no
 *    handout. A Lastlight quest's scene plays here too.
 * 3. ONE "Jobs turned in" summary (`TurnInSummaryDialogComponent`).
 * 4. The rank-ups, every tier every job crossed.
 *
 * Items are owed, never placed here: the drain that follows places them,
 * with at most one make-room panel. Nothing is shown when nothing finished.
 */
@Injectable({ providedIn: 'root' })
export class ArrivalTurnInService {
    private readonly turnIns = inject(MissionTurnInService);
    private readonly payout = inject(MissionPayoutService);
    private readonly rewardScene = inject(RewardSceneService);
    private readonly storyQuests = inject(StoryQuestService);
    private readonly dialogs = inject(DialogService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);

    /** Turn in every finished job, and show what came of it. Resolves with each job's outcome. */
    async turnInFinished(host: ArrivalTurnInHost): Promise<BatchTurnIn[]> {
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
            for (const turnIn of paid) {
                if (!host.alive()) return results;
                if (turnIn.quest) await this.playQuestScene(turnIn);
                // A story scene hands the walker back when it ends.
                host.holdWalker(true);
            }
            if (!host.alive()) return results;
            const summary = turnInSummary(results, (key, params) => this.t(key, params));
            if (summary) await this.showSummary(summary);
            if (host.alive()) await this.payout.showRankUps(paid.flatMap(turnIn => turnIn.payment.crossed));
            return results;
        } finally {
            host.holdWalker(false);
        }
    }

    /** A story quest's reward scene at the arrival: the thank-you and the outro, no handout (doc 82 §3). */
    private async playQuestScene(turnIn: TurnInPaid): Promise<void> {
        const quest = turnIn.quest;
        if (!quest) return;
        const outro = this.storyQuests.lines(quest.outro, await this.storyQuests.lineParams());
        const scene = claimRewardScene(turnIn.mission, outro, undefined, { handout: false });
        if (scene) await this.rewardScene.play(scene).catch(this.crashReports.reportRejection('hub/turn-in-scene'));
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
