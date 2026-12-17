import { Injectable, inject } from '@angular/core';
import { MARKET_CONFIG, boardEgg } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { boardTreasure } from '../../../../shared/lib/items/board-treasure';
import { isBoardClaimOpen } from '../../../../shared/lib/mission-ledger/board-claim-window';
import type { NewEgg } from '../../../../shared/lib/records/egg-records';
import { rescueJobIdFrom } from '../../../dungeon/services/rescue.service';
import { DungeonSpawnTablesService } from '../../../dungeon/services/dungeon-spawn-tables.service';
import { getStoryQuest } from '../../../story/config/story-quests';
import type { StoryQuestDef } from '../../../story/config/story-quests';
import { StoryQuestService } from '../../../story/services/story-quest.service';
import { noticeEgg } from '../../lib/eggs/board-egg';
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

/**
 * A board rescue as the server confirmed it (`RescueConfirmService`). The
 * caller confirms; the turn-in pays these terms, not the doc's own copy.
 */
export interface ConfirmedRescue {
    /** The job as paid (`rescueMissionAsPaid`): its rank points dropped past the pair caps. */
    mission: Mission;
    /** The poster's thank-you offer, from the completion's copy (`rescueOfferPaid`). */
    bonusItem: string | null;
    /** A shared SOS another rescuer reached first: the rank points alone. */
    pointsOnly: boolean;
    /** Past the pair caps (#6390): the rescue counts, the rank points do not. */
    rpWithheld: boolean;
}

/** A turn-in that paid. Everything a caller needs to say what was paid. */
export interface TurnInPaid {
    kind: 'paid';
    payment: MissionPayment;
    /** The mission as paid: the doc's own, or a confirmed rescue's terms. */
    mission: Mission;
    /** The server recorded a first completion and minted the vault's Post credit. */
    vaultCredited: boolean;
    /** The SOS thank-you offer paid, if any. */
    bonusItem: string | null;
    /** A top-rank daily notice's treasure (`boardTreasure`), if any. */
    treasure: string | null;
    /** The story quest this turned in, if it was one: its outro is the caller's to play. */
    quest: StoryQuestDef | null;
    pointsOnly: boolean;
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
 * confirmed. It opens no UI. The bulletin board, and later the square's
 * arrival step, present the outcome; neither decides or pays.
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
        if (doc.boardDate) {
            options.asking?.();
            const completion = await this.sync.completeBoardMission(doc.boardDate, doc.id);
            if (completion.kind === 'window-closed') return this.expire(doc);
            vaultCredited = completion.kind === 'recorded' && completion.credited;
        }
        const rescue = options.rescue;
        const paidMission = rescue?.mission ?? mission;
        const bonusItem = rescue ? rescue.bonusItem : (mission.reward.bonusItem ?? null);
        const pointsOnly = rescue?.pointsOnly ?? false;
        // A top-rank daily notice's treasure (owner 2026-12-04).
        const treasure = boardTreasure(mission);
        const quest = (mission.kind === 'story' ? getStoryQuest(mission.id.replace(/^story-/, '')) : undefined) ?? null;
        // The quest's flags go in the payout's one commit with the money
        // (doc 82 §6), so a reload cannot pay one without the other.
        const payment = await this.payout.pay(doc, paidMission, {
            bonusItem,
            treasure,
            egg,
            pointsOnly,
            flags: quest?.setsFlags,
            via: options.via,
            vaultPoke: vaultCredited ? postCreditPoke(paidMission) : undefined,
        });
        if (!payment) return { kind: 'already-turned-in' };
        // The quest's beat, after the commit (`markBeat` is idempotent).
        if (quest) await this.storyQuests.recordClaim(quest);
        return {
            kind: 'paid',
            payment,
            mission: paidMission,
            vaultCredited,
            bonusItem,
            treasure,
            quest,
            pointsOnly,
            rpWithheld: rescue?.rpWithheld ?? false,
        };
    }

    /** A turn-in after the window closed: the job goes, nothing pays. */
    private async expire(doc: PmdMissionDoc): Promise<TurnInOutcome> {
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
