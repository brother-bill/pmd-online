import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PartyGoodsService } from '../../../../core/services/party-goods/party-goods.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { rescueClaimLapsed } from '../../../../shared/lib/mission-ledger/rescue-mission-ids';
import type { RankUp } from '../../../../shared/lib/rank/rank-rewards';
import { claimRewardScene } from '../../../dungeon/lib/missions/claim-reward-scene';
import { RescueConfirmService } from '../../../dungeon/services/rescue-confirm.service';
import { settleLapsedUnasked } from '../../../dungeon/services/rescue-reclaim';
import {
    RescueService,
    rescueCodeFrom,
    rescueJobIdFrom,
    rescueMissionAsPaid,
    rescueOfferPaid,
    rescuePointsWithheld,
    rescueRewardLeft,
} from '../../../dungeon/services/rescue.service';
import { RewardSceneService } from '../../../story/services/reward-scene.service';
import { MissionPayoutService } from './mission-payout.service';
import { postCreditLine, rescueLimitLine } from './mission-turn-in.service';

/** One rescue the square turned in by itself. */
export interface RescueTurnedIn {
    missionId: string;
    /** A code rescue: its rescuer owes the fallen team an all-clear code. */
    byCode: boolean;
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** A rescue this pass paid, for its scene. */
interface PaidRescue {
    doc: PmdMissionDoc;
    mission: Mission;
    bonusItem: string | null;
    pointsOnly: boolean;
    rewardLeft: boolean;
    rpWithheld: boolean;
    crossed: RankUp[];
    after: string[];
}

/** A finished player rescue, board or code, waiting to be turned in. */
export function isCompletedRescue(doc: Pick<PmdMissionDoc, 'id' | 'status'>): boolean {
    return doc.status === 'completed' && (rescueJobIdFrom(doc.id) !== null || rescueCodeFrom(doc.id) !== null);
}

/**
 * Turns finished rescues in by themselves (owner 2026-12-06, dec7 review):
 * "players must NOT have to claim each completed rescue by hand". Like the
 * original games, every rescue the rescuer completed is paid when they are
 * back in town, and the reward scenes play back to back.
 *
 * A board rescue is paid once api-time has confirmed it
 * (`RescueConfirmService`). One still too new to confirm is left completed
 * while the confirmer keeps asking in the background, and the square calls
 * this again when `confirmed$` says it is through. A withdrawn SOS and an
 * unreachable server are left for the board's Turn in, which still works and
 * says what happened in words. A code rescue has no server to ask, and is
 * paid at once.
 *
 * A lapsed claim is refused once: the confirmer writes it on the job
 * (`rescueClaimLapsed`), and no later visit sends that completion again.
 * What a visit does instead is look the job up (`settleLapsedUnasked`). One
 * the server will not give again is let go, and a box says so first. One the
 * board still lists stays finished: claiming it again is the rescuer's
 * choice, which the board's Turn in asks and an arrival never does (doc 82
 * §4). One that could not be looked up is looked up on the next visit.
 *
 * A shared SOS another rescuer reached first is confirmed with
 * `reward: 'points-only'`: it pays the rank points alone
 * (`MissionPayoutService.pay`'s `pointsOnly`), and its scene says why. So is
 * one past the rescuer's own daily limit, whose reward stays on offer
 * (`rescueRewardLeft`): a box after its scene says that. One
 * past the pair caps (`rpWon: false`, #6390) pays no rank points at all.
 *
 * After its scene, a board rescue says what it paid into the Post Vault, or
 * why it paid nothing (doc 100 §6), in a box of its own: the credit is the
 * Post's, so the Pokémon who gives the thanks does not say it. An older
 * server that sends no `postCredit` gets no such box.
 *
 * A rescue whose offered item has no room left in today's limit on goods
 * from other players (doc 100 §4.8) waits, finished, for a later visit:
 * api-time answers the same confirmation again. The board's Turn in says so.
 */
@Injectable({ providedIn: 'root' })
export class RescueTurnInService {
    private readonly save = inject(SaveService);
    private readonly confirmer = inject(RescueConfirmService);
    private readonly rescue = inject(RescueService);
    private readonly payout = inject(MissionPayoutService);
    private readonly grants = inject(ItemGrantService);
    private readonly goods = inject(PartyGoodsService);
    private readonly rewardScene = inject(RewardSceneService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);

    /** The pass in progress; a second caller waits for it and runs after. */
    private queue: Promise<unknown> = Promise.resolve();

    /**
     * Turn in every completed rescue that can be. `alive` is the caller's
     * visit: once it is over, nothing more is paid or shown (what was paid
     * stays paid, and the rest waits for the next pass).
     */
    turnInCompleted(alive: () => boolean): Promise<RescueTurnedIn[]> {
        const run = this.queue.then(() => this.pass(alive));
        this.queue = run.catch(() => undefined);
        return run;
    }

    private async pass(alive: () => boolean): Promise<RescueTurnedIn[]> {
        if (!alive()) return [];
        const docs = (await this.save.getMissions()).filter(isCompletedRescue);
        const paid: PaidRescue[] = [];
        const text: Translate = (key, params) => String(this.trans.instant(key, params));
        const lost: PmdMissionDoc[] = [];
        let unreached = false;
        for (const doc of docs) {
            if (!alive()) break;
            let mission = doc.missionJson as unknown as Mission;
            let bonusItem: string | null = null;
            let pointsOnly = false;
            let rewardLeft = false;
            let rpWithheld = false;
            let after: string[] = [];
            let vaultPoke: number | undefined;
            const jobId = rescueJobIdFrom(doc.id);
            if (jobId !== null) {
                const result = rescueClaimLapsed(doc) ? null : await this.confirmer.confirm(jobId);
                if (!alive()) break;
                if (!result || (result.kind === 'refused' && result.code === 'claim-expired')) {
                    const outcome = await this.settleLapsed(jobId, alive);
                    if (outcome === 'gone') lost.push(doc);
                    // Said on the visit that was refused, not on each one after it.
                    if (outcome === 'unavailable' && result) unreached = true;
                    continue;
                }
                if (result.kind !== 'success') continue;
                // A shared SOS another rescuer reached first, or a rescuer
                // past their own limit: this completion won the points alone.
                pointsOnly = result.reward === 'points-only';
                rewardLeft = rescueRewardLeft(result.job);
                // The offer the completion's own copy names (`rescueOfferPaid`),
                // as the board's turn-in pays it.
                bonusItem = pointsOnly ? null : rescueOfferPaid(result.job);
                if (bonusItem && (await this.goods.refresh()) < 1) continue;
                if (!alive()) break;
                // Past the pair caps (#6390): the rescue counts, the rank points do not.
                rpWithheld = rescuePointsWithheld(result.job);
                mission = rescueMissionAsPaid(mission, rpWithheld);
                after = [
                    rescueLimitLine({ rewardLeft, rpWithheld }, mission.reward.rp, text),
                    postCreditLine(result.job.postCredit, text),
                ].filter(line => line !== '');
                vaultPoke = result.job.postCredit?.paid;
            }
            // One rescue whose payout fails (reported) stays finished, and
            // must not keep the others from being turned in.
            const payment = await this.payout
                .pay(doc, mission, { bonusItem, treasure: null, pointsOnly, via: 'arrival', vaultPoke })
                .catch((error: unknown) => {
                    this.crashReports.reportRejection('hub/rescue-payout')(error);
                    return null;
                });
            if (payment) paid.push({ doc, mission, bonusItem, pointsOnly, rewardLeft, rpWithheld, crossed: payment.crossed, after });
        }
        const turnedIn = paid.length > 0 ? await this.showPaid(paid, text, alive) : [];
        await this.showLapsed(lost, unreached, text, alive);
        return turnedIn;
    }

    /** Look up a lapsed claim, and start confirming one the server gave again. */
    private async settleLapsed(jobId: number, alive: () => boolean): Promise<Awaited<ReturnType<typeof settleLapsedUnasked>>> {
        const outcome = await settleLapsedUnasked({ rescue: this.rescue, jobId, alive });
        if (outcome === 'reclaimed') {
            void this.confirmer.reclaimed(jobId).catch(this.crashReports.reportRejection('hub/rescue-reconfirm'));
        }
        return outcome;
    }

    /**
     * Say what became of the lapsed claims, a line for each rescue lost, and
     * only then let those go: one whose box was never shown is kept, for the
     * next visit to say.
     */
    private async showLapsed(lost: PmdMissionDoc[], unreached: boolean, text: Translate, alive: () => boolean): Promise<void> {
        const narration = lost.map(() => text('story.rescue.claim-taken'));
        if (unreached) narration.push(text('story.rescue.reclaim-unavailable'));
        if (narration.length === 0 || !alive()) return;
        try {
            await this.rewardScene.play({ thankers: [], narration, rewards: [] });
            // A visit that ended under the box may not have shown it.
            if (!alive()) return;
            for (const doc of lost) await this.save.abandonMission(doc.id);
        } catch (error) {
            this.crashReports.reportRejection('hub/rescue-lapsed')(error);
        }
    }

    /** The paid rescues' scenes, back to back, then the rank-ups. */
    private async showPaid(paid: PaidRescue[], text: Translate, alive: () => boolean): Promise<RescueTurnedIn[]> {
        // Make room BEFORE the scenes, as the board does: a reward handed
        // over inside a scene the player cannot skip must not find the bag full.
        if (alive()) await this.grants.drain({ interactive: true });
        for (const { mission, bonusItem, pointsOnly, rewardLeft, rpWithheld, after } of paid) {
            if (!alive()) break;
            const scene = claimRewardScene(
                { ...mission, reward: { ...mission.reward, bonusItem: bonusItem ?? undefined } },
                undefined,
                itemId => itemNameText(itemId, text),
                { pointsOnly, rewardLeft, rpWithheld },
            );
            await this.rewardScene.play(scene).catch(this.crashReports.reportRejection('hub/rescue-reward-scene'));
            if (after.length === 0 || !alive()) continue;
            await this.rewardScene
                .play({ thankers: [], narration: after, rewards: [] })
                .catch(this.crashReports.reportRejection('hub/rescue-post-credit'));
        }
        if (alive()) await this.payout.showRankUps(paid.flatMap(entry => entry.crossed));
        return paid.map(({ doc }) => ({ missionId: doc.id, byCode: rescueCodeFrom(doc.id) !== null }));
    }
}
