import { Injectable, inject } from '@angular/core';
import { MARKET_CONFIG, boardEgg, isPostCreditReason } from '@singularity/pmd-contracts';
import type { Mission, PostCredit, PostCreditReason } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { boardTreasure } from '../../../../shared/lib/items/board-treasure';
import { isBoardClaimOpen } from '../../../../shared/lib/mission-ledger/board-claim-window';
import { compareMissionAge } from '../../../../shared/lib/mission-ledger/mission-status';
import type { NewEgg } from '../../../../shared/lib/records/egg-records';
import { rescueCodeFrom, rescueJobIdFrom } from '../../../dungeon/services/rescue.service';
import { DungeonSpawnTablesService } from '../../../dungeon/services/dungeon-spawn-tables.service';
import { getStoryQuest } from '../../../story/config/story-quests';
import type { StoryQuestDef } from '../../../story/config/story-quests';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { noticeEgg } from '../../lib/eggs/board-egg';
import { boardDust } from '../../lib/missions/board-dust';
import { boardRecruitOffer, type BoardRecruitOffer } from '../../lib/missions/board-recruit';
import type { MissionTitleText } from '../../lib/missions/mission-title';
import { MissionPayoutService } from './mission-payout.service';
import type { MissionPayment, TurnInVia } from './mission-payout.service';

export type { TurnInVia } from './mission-payout.service';

/**
 * The Poké api-time mints into the Post Vault for a daily job's first
 * completion (`PostCreditService.creditBoardMission`): the reward's money
 * times `postCreditRate`, rounded down. The board says it, and the claim
 * record keeps it (doc 82 §9).
 */
export function postCreditPoke(mission: Pick<Mission, 'reward'>): number {
    return Math.floor(mission.reward.money * MARKET_CONFIG.postCreditRate);
}

/** Why a claim paid no Post credit, in words (`POST_CREDIT_REASONS`). */
const POST_CREDIT_REASON_KEYS: Readonly<Record<PostCreditReason, string>> = {
    'no-run': 'story.board.no-credit.no-run',
    'daily-cap': 'story.board.no-credit.daily-cap',
    'pair-cap': 'story.board.no-credit.pair-cap',
    'reward-taken': 'story.board.no-credit.reward-taken',
};

/**
 * What a claim paid into the Post Vault, or why it paid nothing (doc 100 §6),
 * from the server's own `postCredit`. '' when there is nothing to say: an
 * older server sent none, or it gave no reason this build has words for.
 */
export function postCreditLine(credit: PostCredit | undefined, t: MissionTitleText): string {
    if (!credit) return '';
    if (credit.paid > 0) return t('story.board.vault-credit', { poke: credit.paid });
    return credit.reason !== null && isPostCreditReason(credit.reason) ? t(POST_CREDIT_REASON_KEYS[credit.reason]) : '';
}

/**
 * Why a rescue paid its rank points and no reward though the reward is still
 * there: the rescuer is past the day's limit. '' for any other rescue. One
 * past the pair caps has a line of its own (`rp-withheld`).
 */
export function rescueLimitLine(
    rescue: Pick<ConfirmedRescue, 'rewardLeft' | 'rpWithheld'>, rp: number, t: MissionTitleText,
): string {
    return rescue.rewardLeft && !rescue.rpWithheld ? t('story.board.notice.claimed-past-daily-limit', { rp }) : '';
}

/**
 * A board rescue as the server confirmed it (`RescueConfirmService`). The
 * caller confirms; the turn-in pays these terms, not the doc's own copy.
 */
export interface ConfirmedRescue {
    /** The job as paid (`rescueMissionAsPaid`): its rank points dropped past the pair caps. */
    mission: Mission;
    /** The poster's thank-you offer, from the completion's copy (`rescueOfferPaid`). */
    bonusItem: string | null;
    /** A shared SOS whose reward this rescuer did not win: the rank points alone. */
    pointsOnly: boolean;
    /** ...because they were past a cap, so it is still on offer (`rescueRewardLeft`). */
    rewardLeft: boolean;
    /** Past the pair caps (#6390): the rescue counts, the rank points do not. */
    rpWithheld: boolean;
    /** What the completion paid into the Post Vault, or why nothing; absent from an older server. */
    postCredit?: PostCredit;
}

/** A turn-in that paid. Everything a caller needs to say what was paid. */
export interface TurnInPaid {
    kind: 'paid';
    payment: MissionPayment;
    /** The mission as paid: the doc's own, or a confirmed rescue's terms. */
    mission: Mission;
    /** The server recorded a first completion and minted the vault's Post credit. */
    vaultCredited: boolean;
    /**
     * What the server says the claim paid into the vault, or why it paid
     * nothing (doc 100 §6); absent when it did not say (an older server).
     */
    postCredit?: PostCredit;
    /** The SOS thank-you offer paid, if any. */
    bonusItem: string | null;
    /** A top-rank daily notice's treasure (`boardTreasure`), if any. */
    treasure: string | null;
    /** A top-rank daily notice's type Dust (`boardDust`), if any. */
    dust: string | null;
    /** The story quest this turned in, if it was one: its outro is the caller's to play. */
    quest: StoryQuestDef | null;
    /**
     * A daily rescue notice's rescued Pokémon, who asks to join once the
     * caller's turn-in screens are done (`BoardRecruitOfferService`), or
     * null. Nothing was added for it: the payout never recruits.
     */
    recruit: BoardRecruitOffer | null;
    pointsOnly: boolean;
    rewardLeft: boolean;
    rpWithheld: boolean;
}

/**
 * What a turn-in came to (doc 82 §6):
 * - `expired`: a daily job outside its claim window, by this device's clock
 *   or the server's (`window-closed`). The job was abandoned; nothing paid.
 * - `egg-unreadable`: the notice's Egg could not be named (its spawn table
 *   failed to load). Nothing was told to the server and nothing paid, so a
 *   later turn-in still pays the Egg.
 * - `already-turned-in`: the ledger refused the claim (another board got
 *   there first, or the job was never completed).
 * - `paid`: see `TurnInPaid`.
 */
export type TurnInOutcome =
    | { kind: 'expired' }
    | { kind: 'egg-unreadable' }
    | { kind: 'already-turned-in' }
    | TurnInPaid;

/**
 * One job of an arrival's batch (`turnInAll`) and what it came to. `failed`
 * is a turn-in that threw (reported): nothing past the point it threw was
 * paid, and the job is still finished, for the board or the next arrival.
 */
export interface BatchTurnIn {
    doc: PmdMissionDoc;
    outcome: TurnInOutcome | { kind: 'failed' };
}

/**
 * A finished job the square turns in on arrival (doc 82 §2): a daily board
 * job or a story quest. Rescues, board and code alike, are
 * `RescueTurnInService`'s, which keeps its own pass.
 */
export function isArrivalTurnIn(doc: Pick<PmdMissionDoc, 'id' | 'status'>): boolean {
    return doc.status === 'completed' && rescueJobIdFrom(doc.id) === null && rescueCodeFrom(doc.id) === null;
}

/** What a turn-in learned before paying: everything `pay` needs. */
interface Asked {
    kind: 'asked';
    egg: NewEgg | null;
    vaultCredited: boolean;
    postCredit?: PostCredit;
}

export interface TurnInOptions {
    /** Who turned it in, for the claim record (doc 82 §9). */
    via: TurnInVia;
    /**
     * Called once, just before the server is asked about a daily job, so the
     * caller can say the turn-in is on its way: that word can take
     * `BOARD.completeTimeoutMs` on a hanging network.
     */
    asking?: () => void;
    /** A board rescue's confirmed terms. A board rescue without them is refused. */
    rescue?: ConfirmedRescue;
}

/**
 * The one turn-in decision for a completed mission (doc 82 §6): daily board
 * jobs, story quests, code rescues, and board rescues the caller has
 * confirmed. It opens no UI. The bulletin board and the square's arrival
 * (`ArrivalTurnInService`) present the outcome; neither decides or pays.
 *
 * Board rescues are confirmed by their caller (the board's Turn in, with its
 * refusals and reclaim prompt; the square's `RescueTurnInService`), which
 * hands the confirmed terms in as `rescue`.
 */
@Injectable({ providedIn: 'root' })
export class MissionTurnInService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly serverClock = inject(ServerClock);
    private readonly payout = inject(MissionPayoutService);
    private readonly spawnTables = inject(DungeonSpawnTablesService);
    private readonly storyQuests = inject(StoryQuestService);
    private readonly crashReports = inject(CrashReportService);

    async turnIn(doc: PmdMissionDoc, options: TurnInOptions): Promise<TurnInOutcome> {
        if (rescueJobIdFrom(doc.id) !== null && !options.rescue) {
            throw new Error(`MissionTurnInService: board rescue ${doc.id} turned in without its confirmation`);
        }
        const asked = await this.ask(doc, options.asking);
        if (asked.kind !== 'asked') return asked;
        return this.settle(doc, asked, options);
    }

    /** The finished jobs an arrival turns in (`isArrivalTurnIn`), oldest first. */
    async finishedJobs(): Promise<PmdMissionDoc[]> {
        return (await this.save.getMissions()).filter(isArrivalTurnIn).sort(compareMissionAge);
    }

    /**
     * The square's arrival (doc 82 §5): every job in `docs` that is an
     * arrival's (`isArrivalTurnIn`; a rescue among them is left alone),
     * oldest first (`compareMissionAge`). The server words go out for all
     * of them at once, so a slow link costs one `BOARD.completeTimeoutMs`,
     * not one per job. The payouts then run one at a time in age order,
     * each its own pay-once commit, so the rank tiers each crosses come out
     * in order. Once `alive` says the visit is over, nothing more is paid:
     * those jobs stay finished for the next arrival, and the server, asked
     * again, replays its answer (no second vault credit).
     */
    async turnInAll(
        docs: readonly PmdMissionDoc[],
        options: { via: TurnInVia; alive: () => boolean },
    ): Promise<BatchTurnIn[]> {
        const ordered = docs.filter(isArrivalTurnIn).sort(compareMissionAge);
        const asked = await Promise.all(
            ordered.map(doc => this.ask(doc).catch((error: unknown) => this.failed(error))),
        );
        const results: BatchTurnIn[] = [];
        for (const [i, doc] of ordered.entries()) {
            const step = asked[i];
            if (step.kind !== 'asked') {
                results.push({ doc, outcome: step });
                continue;
            }
            if (!options.alive()) break;
            const outcome = await this.settle(doc, step, { via: options.via }).catch((error: unknown) => this.failed(error));
            results.push({ doc, outcome });
        }
        return results;
    }

    /**
     * Everything a turn-in decides before it pays: the claim window, the
     * notice's Egg and the server's word. Writes nothing but an expired
     * job's abandon.
     */
    private async ask(doc: PmdMissionDoc, asking?: () => void): Promise<Asked | { kind: 'expired' } | { kind: 'egg-unreadable' }> {
        const mission = doc.missionJson as unknown as Mission;
        // A daily board job turns in only inside api-time's window, the
        // posting's game day and the day after (`board-claim-window.ts`).
        // Outside it the server refuses the completion and its vault credit,
        // so nothing pays here either: the job comes off the list.
        if (doc.boardDate && !isBoardClaimOpen(doc.boardDate, this.serverClock.gameDay())) {
            return this.expire(doc);
        }
        // A notice whose "???" is an Egg names it from its floor's spawn
        // table (doc 91 §3.2). A table that cannot be read stops the turn-in
        // here, before the server is told or anything is paid, so turning it
        // in again later still pays the Egg.
        const egg = await this.noticeEgg(mission);
        if (egg === 'unreadable') return { kind: 'egg-unreadable' };
        // The server's word comes BEFORE anything is paid, for the same
        // reason: its clock, not this device's, decides the window. Every
        // other answer pays locally as a turn-in always has; only a first
        // completion (`credited`) minted the vault's Post credit.
        let vaultCredited = false;
        let postCredit: PostCredit | undefined;
        if (doc.boardDate) {
            asking?.();
            const completion = await this.sync.completeBoardMission(doc.boardDate, doc.id);
            if (completion.kind === 'window-closed') return this.expire(doc);
            if (completion.kind === 'recorded') ({ credited: vaultCredited, postCredit } = completion);
        }
        return { kind: 'asked', egg, vaultCredited, postCredit };
    }

    /** The payout, once `ask` cleared it. */
    private async settle(
        doc: PmdMissionDoc,
        asked: Asked,
        options: Pick<TurnInOptions, 'via' | 'rescue'>,
    ): Promise<TurnInOutcome> {
        const mission = doc.missionJson as unknown as Mission;
        const rescue = options.rescue;
        const paidMission = rescue?.mission ?? mission;
        const bonusItem = rescue ? rescue.bonusItem : (mission.reward.bonusItem ?? null);
        const pointsOnly = rescue?.pointsOnly ?? false;
        // A top-rank daily notice's treasure (owner 2026-12-04).
        const treasure = boardTreasure(mission);
        // Or its type Dust (doc 88 §5): never both.
        const dust = boardDust(mission);
        const quest = (mission.kind === 'story' ? getStoryQuest(mission.id.replace(/^story-/, '')) : undefined) ?? null;
        // The server's own figure when it gave one, else the rule both sides know.
        const postCredit = rescue?.postCredit ?? asked.postCredit;
        const vaultCredited = postCredit ? postCredit.paid > 0 : asked.vaultCredited;
        // The quest's flags go in the payout's one commit with the money
        // (doc 82 §6), so a reload cannot pay one without the other.
        const payment = await this.payout.pay(doc, paidMission, {
            bonusItem,
            treasure,
            dust,
            egg: asked.egg,
            pointsOnly,
            flags: quest?.setsFlags,
            via: options.via,
            vaultPoke: vaultCredited ? (postCredit?.paid ?? postCreditPoke(paidMission)) : undefined,
        });
        if (!payment) return { kind: 'already-turned-in' };
        // The quest's beat, after the commit (`markBeat` is idempotent). A tab
        // closed before it is mended on the next square entry
        // (`StoryQuestService.recordMissedClaims`).
        if (quest) await this.storyQuests.recordClaim(quest);
        return {
            kind: 'paid',
            payment,
            mission: paidMission,
            vaultCredited,
            postCredit,
            bonusItem,
            treasure,
            dust,
            quest,
            // A daily rescue notice whose "???" is the rescued Pokémon (owner
            // 2026-12-19): it only asks, after the turn-in (owner 2026-12-21).
            recruit: pointsOnly ? null : boardRecruitOffer(mission),
            pointsOnly,
            rewardLeft: rescue?.rewardLeft ?? false,
            rpWithheld: rescue?.rpWithheld ?? false,
        };
    }

    /** A batch turn-in that threw: reported, and left for later. */
    private failed(error: unknown): { kind: 'failed' } {
        this.crashReports.reportRejection('hub/turn-in')(error);
        return { kind: 'failed' };
    }

    /** A turn-in after the window closed: the job goes, nothing pays. */
    private async expire(doc: PmdMissionDoc): Promise<{ kind: 'expired' }> {
        await this.save.abandonMission(doc.id);
        return { kind: 'expired' };
    }

    /**
     * The Egg a turn-in hands over (doc 91 §3): null when the notice carries
     * none, `unreadable` when its floor's spawn table could not be loaded
     * (reported; the turn-in waits for a retry rather than drop the Egg).
     */
    private async noticeEgg(mission: Mission): Promise<NewEgg | null | 'unreadable'> {
        if (!boardEgg(mission)) return null;
        try {
            return noticeEgg(mission, await this.spawnTables.load());
        } catch (error: unknown) {
            this.crashReports.reportRejection('board/egg-tables')(error);
            return 'unreadable';
        }
    }
}
