import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import type {
    SEEDED_ATTEMPT_ERRORS,
    SeededAttemptMode,
    SeededAttemptTicket,
    SeededBoardResponse,
    SeededBroughtSave,
    SeededPublicBoardMode,
    SeededPublicBoardResponse,
    SeededRelease,
    SeededTeamVerdict,
    SeededTodayResponse,
} from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import type { SeededEnd, SeededResult, SeededResultRecording } from '../../../shared/lib/records/seeded-records';
import { seededPendingEnds } from '../../../shared/lib/records/seeded-records';
import { mintId } from '../../../shared/lib/util/mint-id';
import { dropSeededLog, keptSeededLog } from '../lib/seeded-input-log/seeded-log-store';
import type * as SeededFetch from './seeded-attempt-fetch';
import { SeededReleaseStore } from './seeded-release.store';

type Fetch = typeof SeededFetch;

/** How a board report went (`seeded-attempt-fetch.ts` says each one). */
export type SeededReportOutcome = SeededFetch.SeededReportOutcome;

/**
 * Where an attempt about to start takes its seed from (doc 87 §5.2):
 *
 * - `recorded`: api-time opened it for a signed-in player. The run plays the
 *   ticket's server-held seed, and every floor and the end are reported.
 * - `released`: a guest, online. The run plays the day's released seed, so
 *   it lays the same floors as everyone's recorded run, and is never
 *   recorded (the route is public; recording needs an account).
 * - `public`: no answer (offline, a build with no server, a 5xx, no salt, a
 *   timeout). The attempt plays as phase 1: the public seed
 *   (`seededRunFor`), never recorded, and never submitted later, because an
 *   attempt submitted later has no server times.
 * - `refused`: the server's definite no to a signed-in open. Today's daily
 *   is already spent on this account (another device), or this build plays
 *   another generator than the day's (reload for the update). Nothing starts.
 */
export type SeededSource =
    | { readonly kind: 'recorded'; readonly ticket: SeededAttemptTicket }
    | { readonly kind: 'released'; readonly release: SeededRelease }
    | { readonly kind: 'public' }
    | {
          readonly kind: 'refused';
          readonly code: typeof SEEDED_ATTEMPT_ERRORS.dailySpent | typeof SEEDED_ATTEMPT_ERRORS.generatorMismatch;
      };

/** A friends board read: the board, or why there is none to show. */
export type SeededBoardAnswer =
    | { readonly kind: 'board'; readonly board: SeededBoardResponse }
    | { readonly kind: 'signed-out' }
    | { readonly kind: 'unavailable' };

/**
 * The player's own recorded daily and the public board (doc 87 §5.3.1, SR-8):
 * the verdict the server gave the team it brought, which only its own player
 * is told, and whether this read of the board lists it.
 */
export interface SeededOwnTeam {
    readonly verdict: SeededTeamVerdict;
    readonly listed: boolean;
}

/**
 * A public board read (doc 87 §5.3, SR-7): the board, or no answer. `ownTeam`
 * is null when there is nothing to tell: the weekly, a guest, a daily not
 * played or not recorded, or one recorded with no verdict.
 */
export type SeededPublicBoardAnswer =
    | { readonly kind: 'board'; readonly board: SeededPublicBoardResponse; readonly ownTeam: SeededOwnTeam | null }
    | { readonly kind: 'unavailable' };

/**
 * Seeded runs, phase 2 (doc 87 §5.2, ticket SR-5): the client side of
 * api-time's recorded attempts (SR-4) and the friends board.
 *
 * - **The open** (`source`): a signed-in player's attempt is opened on the
 *   server before its first floor, and plays the server-held seed the
 *   ticket carries. A guest plays the released seed unrecorded. With no
 *   answer the attempt plays as phase 1 (`SeededSource`). A daily pushes the
 *   save first and names it (doc 87 §5.3.1, SR-8), so the server can judge
 *   its team for the public daily board (`broughtSave`).
 * - **Checkpoints** (`checkpoint`): each new floor of a recorded attempt is
 *   reported as it comes up, and nobody waits on it. The server stamps its
 *   own receipt time; that is what the board's speed is (§5.2: "speed is
 *   ranked on the server's times, never on the client's").
 * - **The end** (`end`): the result screen waits on it once. With no answer
 *   the result is kept `pending` in the save and sent again later
 *   (`sendPendingEnds`: the gate's opening, the board's), which is safe
 *   because a repeat of the same end answers with the stored result. It
 *   carries the attempt's input log (doc 87 §5.3, SR-6) as this device
 *   kept it (`seeded-log-store.ts`), and the kept log is dropped once the
 *   server has answered.
 * - **The board** (`board`): the caller's and their friends' ended attempts
 *   at one day or week (§7 Q7: friends only), ranked by api-time by depth,
 *   then by the server's time.
 * - **The public board** (`publicBoard`, doc 87 §5.3, SR-7): every
 *   account's best ended Weekly Trial, or its Daily Descent when the server
 *   holds its team (SR-8), its top rows held for review. A guest reads it
 *   too, and the player's own verdict comes from the save
 *   (`SeededOwnTeam`). **Report** (`reportEntry`) files one of its rows
 *   for an admin; signed in only.
 *
 * The requests are their own chunk (`seeded-attempt-fetch.ts`), loaded on
 * the first one, and nothing here imports a value from pmd-contracts: the
 * square imports this service, and the routes and schemas stay out of its
 * boot closure.
 */
@Injectable({ providedIn: 'root' })
export class SeededAttemptsService {
    private readonly http = inject(HttpClient);
    private readonly auth = inject(PmdAuthService);
    private readonly health = inject(ConnectionHealthService);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly townRecords = inject(TownRecordsService);
    private readonly sync = inject(SyncService);
    private readonly crashReports = inject(CrashReportService);

    /** The released seeds as last read (`GET /pmd/seeded/today`), or null before an answer. */
    private readonly _today = inject(SeededReleaseStore).today;
    readonly today = this._today.asReadonly();
    private todayAsk: Promise<SeededTodayResponse | null> | null = null;
    private sending: Promise<void> | null = null;

    /**
     * Read today's released seeds now, while the player is still choosing
     * (the Set Out gate's opening), so a guest's start finds them there and
     * the gate's panel can name the seed the run will play. An answer is
     * kept until the game day it belongs to ends (`nextDayAt`).
     */
    prepareToday(now: Date = new Date()): void {
        void this.released(now);
    }

    /** `mode`'s released seed, asked for if today's answer is not in yet. Null with no answer. */
    async release(mode: SeededAttemptMode, now: Date = new Date()): Promise<SeededRelease | null> {
        const today = await this.released(now);
        return today ? today[mode] : null;
    }

    /**
     * Where a fresh attempt of `mode` takes its seed from (`SeededSource`).
     * Never rejects. For a signed-in player this OPENS the attempt on the
     * server, which spends the daily's one attempt there, so call it only
     * when the run is about to start.
     */
    async source(mode: SeededAttemptMode): Promise<SeededSource> {
        if (!this.online) return { kind: 'public' };
        if (!this.auth.isSignedIn()) {
            const release = await this.release(mode);
            return release ? { kind: 'released', release } : { kind: 'public' };
        }
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'public' };
        // The weekly's team is the server's table, so it names no save.
        const save = mode === 'daily' ? await this.broughtSave() : null;
        const startedAt = Date.now();
        const reply = await fetch.openSeededAttempt(this.http, this.auth, mode, mintId('seeded-'), BALANCE.seededOpenTimeoutMs, save);
        if (reply.kind === 'opened') return { kind: 'recorded', ticket: reply.ticket };
        if (reply.kind === 'refused') return { kind: 'refused', code: reply.code };
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'public' };
    }

    /**
     * Report that a recorded attempt reached `floor`. Fire and forget: a
     * checkpoint that gets no answer, or is refused (the pace rule), is
     * simply not on the server, and the next floor's (or the end's) report
     * carries the depth on. Never rejects.
     */
    checkpoint(attemptKey: string, floor: number): void {
        void this.fetch()
            .then(fetch => fetch?.reportSeededCheckpoint(this.http, this.auth, attemptKey, floor, BALANCE.seededReportTimeoutMs))
            .catch(this.crashReports.reportRejection('seeded/checkpoint'));
    }

    /**
     * Send a recorded attempt's end and say where it stands: `recorded` with
     * the server's time, `refused` with its code, or `pending` when nothing
     * answered (the caller keeps it, `sendPendingEnds` sends it again).
     * The input log this device kept for the attempt goes with it, and is
     * dropped once the server answered either way. Never rejects.
     */
    async end(attemptKey: string, result: Pick<SeededResult, 'floor' | 'turns' | 'end'>): Promise<SeededResultRecording> {
        const pending: SeededResultRecording = { attemptKey, state: 'pending' };
        const fetch = await this.fetch();
        if (!fetch) return pending;
        const startedAt = Date.now();
        const reply = await fetch.endSeededAttempt(
            this.http,
            this.auth,
            attemptKey,
            {
                floor: result.floor,
                turns: result.turns,
                // The record's three ends are the wire's three outcomes.
                outcome: result.end satisfies SeededEnd,
            },
            BALANCE.seededReportTimeoutMs,
            keptSeededLog(attemptKey),
        );
        if (reply.kind !== 'unanswered') dropSeededLog(attemptKey);
        if (reply.kind === 'recorded') {
            const timeMs = Math.max(0, Date.parse(reply.result.floorAt) - Date.parse(reply.result.startedAt));
            const team = reply.result.team;
            return { attemptKey, state: 'recorded', timeMs: Number.isFinite(timeMs) ? timeMs : 0, ...(team ? { team } : {}) };
        }
        if (reply.kind === 'refused') return { attemptKey, state: 'refused', code: reply.code };
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return pending;
    }

    /**
     * Send every end the save still owes the server (`seededPendingEnds`) and
     * write each answer back. One pass at a time; a pass already running is
     * the one a second caller waits on. Signed out, it sends nothing: the
     * ends wait for their account. Never rejects.
     */
    sendPendingEnds(): Promise<void> {
        if (!this.online || !this.auth.isSignedIn()) return Promise.resolve();
        this.sending ??= this.sendPending()
            .catch(this.crashReports.reportRejection('seeded/pending-ends'))
            .finally(() => (this.sending = null));
        return this.sending;
    }

    /** Whether a friends board can be offered: a signed-in player, in a build with a server. */
    boardOffered(): boolean {
        return this.online && this.auth.isSignedIn();
    }

    /** The friends board for `mode` on `key` (a game day, or a game week for the weekly). Never rejects. */
    async board(mode: SeededAttemptMode, key: string): Promise<SeededBoardAnswer> {
        if (!this.online) return { kind: 'unavailable' };
        if (!this.auth.isSignedIn()) return { kind: 'signed-out' };
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'unavailable' };
        const startedAt = Date.now();
        const reply = await fetch.fetchSeededBoard(this.http, this.auth, mode, key, BALANCE.seededReportTimeoutMs);
        if (reply.kind === 'board' || reply.kind === 'signed-out') return reply;
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'unavailable' };
    }

    /**
     * The public board for `mode` on `key` (a game day, or a game week for
     * the weekly). Guests read it too. Never rejects.
     *
     * The route is public, so an access token that has run out is answered as
     * a guest's, with no row marked as the player's. A daily whose team was
     * held and is not listed is therefore read once more under a renewed
     * session before it is called gone; with no renewal, nothing is said.
     */
    async publicBoard(mode: SeededPublicBoardMode, key: string): Promise<SeededPublicBoardAnswer> {
        if (!this.online) return { kind: 'unavailable' };
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'unavailable' };
        const startedAt = Date.now();
        let reply = await fetch.fetchSeededPublicBoard(this.http, this.auth, mode, key, BALANCE.seededReportTimeoutMs);
        if (reply.kind === 'board') {
            const verdict = mode === 'daily' ? await this.ownTeamVerdict(key) : null;
            if (verdict === null) return { ...reply, ownTeam: null };
            if (verdict !== 'held' || listsOwn(reply.board)) return { ...reply, ownTeam: { verdict, listed: listsOwn(reply.board) } };
            if (!(await this.auth.renewSession())) return { ...reply, ownTeam: null };
            const first = reply.board;
            reply = await fetch.fetchSeededPublicBoard(this.http, this.auth, mode, key, BALANCE.seededReportTimeoutMs);
            if (reply.kind !== 'board') return { kind: 'board', board: first, ownTeam: null };
            return { ...reply, ownTeam: { verdict, listed: listsOwn(reply.board) } };
        }
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'unavailable' };
    }

    /** Whether Report can be offered on a public board row: a signed-in player, in a build with a server. */
    reportOffered(): boolean {
        return this.online && this.auth.isSignedIn();
    }

    /**
     * Report public board row `entryId` for an admin to look at, with
     * `note` when the player wrote one. A guest is told without a request.
     * Never rejects.
     */
    async reportEntry(entryId: number, note: string): Promise<SeededReportOutcome> {
        if (!this.online) return 'offline';
        if (!this.auth.isSignedIn()) return 'signed-out';
        const fetch = await this.fetch();
        if (!fetch) return 'offline';
        const startedAt = Date.now();
        const reply = await fetch.reportSeededBoardEntry(this.http, this.auth, entryId, note, BALANCE.seededReportTimeoutMs);
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return reply.outcome;
    }

    /** The verdict the save keeps for the player's own recorded daily of `key`, or null. */
    private async ownTeamVerdict(key: string): Promise<SeededTeamVerdict | null> {
        if (!this.auth.isSignedIn()) return null;
        try {
            const result = (await this.townRecords.seeded()).daily?.result;
            if (result?.key !== key || result.recording?.state !== 'recorded') return null;
            return result.recording.team ?? null;
        } catch (error) {
            this.crashReports.reportRejection('seeded/own-team')(error);
            return null;
        }
    }

    /**
     * The save a daily's team comes from, named for the open as a world
     * ticket names it, once a push has stored it. Bounded, because the player
     * is waiting to set out: with no push landed in time the open names none,
     * and the attempt still records, only never for the public board.
     */
    private async broughtSave(): Promise<SeededBroughtSave | null> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<null>(resolve => (timer = setTimeout(() => resolve(null), BALANCE.seededSaveTimeoutMs)));
        try {
            return await Promise.race([this.sync.worldTicketSave(), late]);
        } catch (error) {
            this.crashReports.reportRejection('seeded/brought-save')(error);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    private async sendPending(): Promise<void> {
        const record = await this.townRecords.seeded();
        for (const owed of seededPendingEnds(record)) {
            const recording = await this.end(owed.attemptKey, owed.result);
            if (recording.state !== 'pending') await this.townRecords.settleSeededEnd(owed.mode, recording);
        }
    }

    private released(now: Date): Promise<SeededTodayResponse | null> {
        const known = this._today();
        if (known && Date.parse(known.nextDayAt) > now.getTime()) return Promise.resolve(known);
        if (!this.online) return Promise.resolve(null);
        this.todayAsk ??= this.askToday().finally(() => (this.todayAsk = null));
        return this.todayAsk;
    }

    private async askToday(): Promise<SeededTodayResponse | null> {
        const fetch = await this.fetch();
        if (!fetch) return null;
        const startedAt = Date.now();
        const reply = await fetch.fetchSeededToday(this.http, BALANCE.seededOpenTimeoutMs);
        if (reply.kind === 'today') {
            this._today.set(reply.today);
            return reply.today;
        }
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return null;
    }

    /** The request chunk; null when it would not load (no answer, as a network error is). */
    private async fetch(): Promise<Fetch | null> {
        try {
            return await import('./seeded-attempt-fetch');
        } catch {
            return null;
        }
    }
}

/** Whether a public board lists the caller: among its rows, or as their own below them. */
function listsOwn(board: SeededPublicBoardResponse): boolean {
    return board.own !== null || board.rows.some(row => row.you);
}
