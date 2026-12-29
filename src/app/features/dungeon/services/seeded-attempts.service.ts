import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import type {
    SeededAttemptMode,
    SeededAttemptTicket,
    SeededBoardResponse,
    SeededBroughtSave,
    SeededPublicBoardMode,
    SeededPublicBoardResponse,
    SeededRelease,
    SeededSeal,
    SeededTeamVerdict,
    SeededTodayResponse,
    SeededWeeklyReward,
    SeededWeeklyRewardResponse,
} from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import type { SeededEnd, SeededGrant, SeededResult, SeededResultRecording } from '../../../shared/lib/records/seeded-records';
import { seededPendingEnds } from '../../../shared/lib/records/seeded-records';
import { mintId } from '../../../shared/lib/util/mint-id';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import { dropSeededLog, keptSeededLog } from '../lib/seeded-input-log/seeded-log-store';
import { dropRewardOpen, keepRewardOpen, keptRewardOpen } from '../lib/seeded-reward-open';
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
 *   is already spent on this account (another device), this week's rewarded
 *   attempt is, or this build plays another generator than the day's (reload
 *   for the update). Nothing starts.
 * - `no-answer`: only for a rewarded ask (doc 87 §10.3). The server did not
 *   say it opened the week's rewarded attempt, so nothing starts: a run the
 *   player believes is rewarded is never played unrecorded, nor as practice.
 */
export type SeededSource =
    | { readonly kind: 'recorded'; readonly ticket: SeededAttemptTicket }
    | { readonly kind: 'released'; readonly release: SeededRelease }
    | { readonly kind: 'public' }
    | { readonly kind: 'refused'; readonly code: SeededFetch.SeededOpenRefusal }
    | { readonly kind: 'no-answer' };

/**
 * Where this week's one rewarded Weekly Trial attempt stands for the player
 * at the gate (doc 87 §10.3):
 *
 * - `guest`: no account, so no reward. The gate says to sign in.
 * - `off`: a build with no server, or an api-time from before the reward.
 *   The gate says nothing of one.
 * - `asking`: not read yet. `unanswered`: asked, and no answer came.
 * - `unspent`: the gate offers it. Also an attempt this device opened and
 *   never got to start (`seeded-reward-open.ts`): asking again gets it back.
 * - `spent`: opened, on this device or another. `seal` and `vaultPoke` say
 *   what it paid once it is settled; null while it is in play.
 * - `again`: the week has paid (`paid`) and then started again on new floors
 *   (doc 87 §12). The gate offers a fresh attempt that ranks and pays nothing.
 */
export type SeededRewardStand =
    | { readonly kind: 'guest' }
    | { readonly kind: 'off' }
    | { readonly kind: 'asking' }
    | { readonly kind: 'unanswered' }
    | { readonly kind: 'unspent'; readonly weekKey: string }
    | {
          readonly kind: 'spent';
          readonly weekKey: string;
          readonly paid: { readonly seal: SeededSeal; readonly vaultPoke: number } | null;
      }
    | { readonly kind: 'again'; readonly weekKey: string; readonly paid: { readonly seal: SeededSeal; readonly vaultPoke: number } };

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
 *   because a repeat of the same end answers with the stored result. The
 *   week's rewarded attempt's answer carries what it paid (`SeededGrant`). It
 *   carries the attempt's input log (doc 87 §5.3, SR-6) as this device
 *   kept it (`seeded-log-store.ts`), and the kept log is dropped once the
 *   server has answered.
 * - **The board** (`board`): the caller's and their friends' ended attempts
 *   at one day or week (§7 Q7: friends only), ranked by api-time by depth,
 *   then by the server's time. The weekly's rows are rewarded attempts only,
 *   each with its seal (§10.5).
 * - **The public board** (`publicBoard`, doc 87 §5.3, SR-7): every
 *   account's rewarded Weekly Trial, or its Daily Descent when the server
 *   holds its team (SR-8), its top rows held for review. A guest reads it
 *   too, and the player's own verdict comes from the save
 *   (`SeededOwnTeam`). **Report** (`reportEntry`) files one of its rows
 *   for an admin; signed in only.
 *
 * **The week's one rewarded attempt** (doc 87 §10, #7234): `weeklyReward`
 * is where it stands, read as the gate opens (`readWeeklyReward`), and
 * `source('weekly', { rewarded: week })` opens it. The reward is spent by
 * the open, so its key is kept until `rewardedAttemptSaved` and every retry
 * goes under it, and an ask with no answer never becomes another kind of run.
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

    /** This week's rewarded attempt, as last read (`readWeeklyReward`). */
    private readonly _weeklyReward = signal<SeededRewardStand>({ kind: 'asking' });
    readonly weeklyReward = this._weeklyReward.asReadonly();
    private rewardAsk: Promise<SeededRewardStand> | null = null;
    /** The rewarded open's key, for a device whose storage keeps nothing (`seeded-reward-open.ts`). */
    private rewardOpen: { readonly user: number; readonly week: string; readonly key: string } | null = null;

    /**
     * Read today's released seeds now, while the player is still choosing
     * (the Set Out gate's opening), so a guest's start finds them there and
     * the gate's panel can name the seed the run will play. An answer is
     * kept until the game day it belongs to ends (`nextDayAt`), and only
     * while this build plays it: a day or week may move to this build's
     * floors, or off them, in between (doc 87 §12), so one it cannot play is
     * asked for again.
     */
    prepareToday(now: Date = new Date()): void {
        void this.released(now);
    }

    /** Both runs as they are released now, asked for if no answer this build plays is in yet. Null with no answer. */
    releasedNow(now: Date = new Date()): Promise<SeededTodayResponse | null> {
        return this.released(now);
    }

    /** `mode`'s released seed, as `releasedNow` reads it. */
    async release(mode: SeededAttemptMode, now: Date = new Date()): Promise<SeededRelease | null> {
        const today = await this.released(now);
        return today ? today[mode] : null;
    }

    /**
     * Where a fresh attempt of `mode` takes its seed from (`SeededSource`).
     * Never rejects. For a signed-in player this OPENS the attempt on the
     * server, which spends the daily's one attempt there, so call it only
     * when the run is about to start.
     *
     * `rewarded` names the game week whose one rewarded attempt this is (the
     * weekly only, doc 87 §10.3). It answers `recorded`, `refused` or
     * `no-answer`, never an unrecorded kind.
     */
    async source(mode: SeededAttemptMode, ask: { readonly rewarded?: string } = {}): Promise<SeededSource> {
        if (mode === 'weekly' && ask.rewarded !== undefined) return this.rewardedSource(ask.rewarded);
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
        if (reply.kind === 'refused') return this.refusedOpen(reply.code);
        // Only a kept key can be stale, and this one is new.
        if (reply.kind === 'stale-key') return { kind: 'public' };
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'public' };
    }

    /**
     * An unrecorded practice with nothing asked of the server: the released
     * seed when the gate has read it, so the floors are the week's own, else
     * the public one. For the player who chose to play on after an ask got
     * no answer, and should not wait out another.
     */
    unrecordedSource(mode: SeededAttemptMode, now: Date = new Date()): SeededSource {
        const release = this.knownToday(now)?.[mode];
        return release?.generatorVersion === GENERATOR_VERSION ? { kind: 'released', release } : { kind: 'public' };
    }

    /** The server's no to an open. On other floors than the last answer's, that answer is out of date: the next ask reads anew. */
    private refusedOpen(code: SeededFetch.SeededOpenRefusal): SeededSource {
        if (code === 'seeded.generator-mismatch') this._today.set(null);
        return { kind: 'refused', code };
    }

    /** Open `week`'s one rewarded attempt, or ask again for the one a lost answer opened. */
    private async rewardedSource(week: string): Promise<SeededSource> {
        // The key belongs to an account, so an account the server has not
        // named yet (offline since boot) has nothing to open it under.
        const user = this.auth.user()?.id;
        if (!this.online || !this.auth.isSignedIn() || user === undefined) return { kind: 'no-answer' };
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'no-answer' };
        const ask = (key: string): Promise<SeededFetch.SeededOpenReply> => {
            this.rewardOpen = { user, week, key };
            keepRewardOpen(user, week, key);
            return fetch.openSeededAttempt(this.http, this.auth, 'weekly', key, BALANCE.seededOpenTimeoutMs, null, true);
        };
        const startedAt = Date.now();
        let reply = await ask(this.keptRewardKey(user, week) ?? mintId());
        // Kept from before an update, which cannot bring that attempt back: ask for this build's own.
        if (reply.kind === 'stale-key') reply = await ask(mintId());
        if (reply.kind === 'refused') {
            this.dropRewardKey();
            return this.refusedOpen(reply.code);
        }
        if (reply.kind === 'opened') {
            if (reply.ticket.rewarded === true) return { kind: 'recorded', ticket: reply.ticket };
            // An api-time from before the reward opened a practice attempt
            // and marked nothing. Not what was asked for, and not a key to
            // ask with again once that server is updated.
            this.dropRewardKey();
            return { kind: 'no-answer' };
        }
        if (reply.kind === 'unanswered' && reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'no-answer' };
    }

    /** The rewarded attempt is in the save, so a reload resumes it there and its open is never asked for again. */
    rewardedAttemptSaved(): void {
        this.dropRewardKey();
    }

    private keptRewardKey(user: number, week: string): string | null {
        const open = this.rewardOpen;
        return open?.user === user && open.week === week ? open.key : keptRewardOpen(user, week);
    }

    private dropRewardKey(): void {
        this.rewardOpen = null;
        dropRewardOpen();
    }

    /**
     * Read where this week's rewarded attempt stands into `weeklyReward`,
     * and answer with it. An end the save still owes goes first, so an
     * attempt that ended offline is settled in the answer. One read at a
     * time: a second caller waits on the first. Never rejects.
     */
    readWeeklyReward(): Promise<SeededRewardStand> {
        this.rewardAsk ??= this.askWeeklyReward()
            .catch((error: unknown): SeededRewardStand => {
                this.crashReports.reportRejection('seeded/weekly-reward')(error);
                return { kind: 'unanswered' };
            })
            .then(stand => {
                this._weeklyReward.set(stand);
                return stand;
            })
            .finally(() => (this.rewardAsk = null));
        return this.rewardAsk;
    }

    private async askWeeklyReward(): Promise<SeededRewardStand> {
        if (!this.online) return { kind: 'off' };
        if (!this.auth.isSignedIn()) return { kind: 'guest' };
        this._weeklyReward.set({ kind: 'asking' });
        await this.sendPendingEnds();
        const fetch = await this.fetch();
        if (!fetch) return { kind: 'unanswered' };
        const startedAt = Date.now();
        const reply = await fetch.fetchSeededWeeklyReward(this.http, this.auth, BALANCE.seededOpenTimeoutMs);
        if (reply.kind === 'reward') return this.standOf(reply.reward);
        if (reply.kind === 'missing') return { kind: 'off' };
        if (reply.kind === 'signed-out') return { kind: 'guest' };
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'unanswered' };
    }

    private standOf(answer: SeededWeeklyRewardResponse): SeededRewardStand {
        const { weekKey, state, reward, again } = answer;
        if (state === 'unspent') return { kind: 'unspent', weekKey };
        const user = this.auth.user()?.id;
        // Opened here and never started: asking again gets it back.
        const kept = user !== undefined && this.keptRewardKey(user, weekKey) !== null;
        if (state === 'in-play' && kept) return { kind: 'unspent', weekKey };
        const paid = reward ? { seal: reward.seal as SeededSeal, vaultPoke: reward.vaultPoke } : null;
        return paid && (again || kept) ? { kind: 'again', weekKey, paid } : { kind: 'spent', weekKey, paid };
    }

    /**
     * Report that a recorded attempt reached `floor`: true once the server
     * holds it. The run never waits on it: a checkpoint that gets no answer,
     * or is refused (the pace rule), is simply not on the server, and the
     * next floor's (or the end's) report carries the depth on. Never rejects.
     */
    async checkpoint(attemptKey: string, floor: number): Promise<boolean> {
        try {
            const fetch = await this.fetch();
            return (await fetch?.reportSeededCheckpoint(this.http, this.auth, attemptKey, floor, BALANCE.seededReportTimeoutMs)) ?? false;
        } catch (error) {
            this.crashReports.reportRejection('seeded/checkpoint')(error);
            return false;
        }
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
            const reward = reply.result.reward;
            return {
                attemptKey,
                state: 'recorded',
                timeMs: Number.isFinite(timeMs) ? timeMs : 0,
                ...(team ? { team } : {}),
                ...(reward ? { reward: grantOf(reward) } : {}),
            };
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

    /** The last answer, while its game day lasts. */
    private knownToday(now: Date): SeededTodayResponse | null {
        const known = this._today();
        return known && Date.parse(known.nextDayAt) > now.getTime() ? known : null;
    }

    private released(now: Date): Promise<SeededTodayResponse | null> {
        const known = this.knownToday(now);
        if (known && [known.daily, known.weekly].every(release => release.generatorVersion === GENERATOR_VERSION)) return Promise.resolve(known);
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

/** The grant as the save keeps it. */
function grantOf(reward: SeededWeeklyReward): SeededGrant {
    return { seal: reward.seal as SeededSeal, vaultPoke: reward.vaultPoke, items: reward.items.map(item => ({ ...item })), badges: [...reward.badges] };
}

/** Whether a public board lists the caller: among its rows, or as their own below them. */
function listsOwn(board: SeededPublicBoardResponse): boolean {
    return board.own !== null || board.rows.some(row => row.you);
}
