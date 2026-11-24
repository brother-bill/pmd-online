import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
    FRIEND_PLOT_CONFIG,
    FRIEND_PLOT_ERROR_CODES,
    FriendPlotsResponseSchema,
    MyDeedsResponseSchema,
    pmdHome,
    type FriendPlot,
    type FriendPlotErrorCode,
    type FriendPlotsResponse,
    type MyDeedsResponse,
} from '@singularity/pmd-contracts';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PlotLoansService } from './plot-loans.service';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { PlotEditTarget } from '../lib/plot-edit-gate';
import type { LotCamp } from '../scenes/lot-camp-view';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused, PmdRequestResult, PmdResponseSchema } from '../../../shared/lib/http/pmd-request';

/**
 * Friend plots (design doc 22 §6.4, ticket #2018): the three slots beside a
 * home that a host's friends can buy a deed to.
 *
 * The server is the authority for who holds which slot; this client is the
 * authority for Poké. So a purchase checks the carried balance first, asks
 * the server, and deducts only once the server said 2xx — a refused or lost
 * request costs nothing. Refunds run the other way: the server records them
 * when a host evicts (or unfriends) a deed holder, and `refreshDeeds`
 * credits each one into carried Poké ONCE, keyed on the refund id in the
 * save's collected ledger, and only then acks it. A crash between the credit
 * and the ack re-reads the same refund next time and finds it already
 * credited.
 *
 * `home.service.ts` is deliberately untouched: the home snapshot and the
 * directory are its subject, and plots are a separate set of routes.
 */

/**
 * The slot view a sign was entered into (doc 22 §6.4, option A): which slot,
 * the ground it draws, and the plot visit operation it belongs to — the plot
 * and the room are two scenes, so the hand-off between them lives here.
 */
export interface FriendLotView {
    slot: number;
    room: RoomLayout;
    /** Sold: the holder's lot. Unsold: the show home, house and all. */
    sold: boolean;
    operation: number;
    /**
     * The viewer's own deed, when this slot is theirs (`plotEditTarget`):
     * the decorate flow's door. Null for every other slot and every guest.
     */
    edit: PlotEditTarget | null;
    /**
     * The camp the slot's sign stands on, lent to the slot's 3D view so it
     * is drawn in that camp's theme (`lot-camp-view.ts`). Absent on a lot
     * view entered from nowhere with a camp (a spec's).
     */
    camp?: LotCamp;
}

/** One slot's pieces and the version they were read at — a layout save's base. */
export interface PlotLayoutBase {
    placed: FriendPlot['placed'];
    version: number;
}

/**
 * What a layout save ended as (`saveLayout`).
 *
 * `plot` is the slot as the server now holds it, whenever that is known: the
 * fresh deed after a success, or the copy a 409 re-read found when the change
 * no longer fitted on top of it (`conflict`). `reapplied` says the change went
 * in on somebody else's newer copy rather than on the one it was made against.
 */
export interface PlotLayoutResult {
    outcome: FriendPlotsActionResult;
    plot: (PlotLayoutBase & { mayDecorate: boolean }) | null;
    reapplied: boolean;
    conflict: boolean;
}

/**
 * How many times a 409 is re-read and reapplied before giving up. One is the
 * honest case (another tab, the host's pack-up); a second covers the race
 * where the re-read itself goes stale. Past that the slot is busier than an
 * edit can follow, and saying so beats looping.
 */
const MAX_REAPPLY = 2;

/** The deed list, one row per deed this account holds. */
export type MyDeed = MyDeedsResponse['deeds'][number];

export type FriendPlotsOutcomeCode =
    | FriendPlotErrorCode
    | 'success'
    | 'signed-out'
    | 'offline'
    | 'invalid-response'
    | 'unavailable'
    | 'not-enough-poke';

/** Translate at render time, like `FriendsOutcome`. */
export interface FriendPlotsOutcome {
    code: FriendPlotsOutcomeCode;
    key: `story.home.plots.outcome.${FriendPlotsOutcomeCode}`;
    retryAt?: number;
}

/** A mutation's answer; `stale` means the account changed underneath it. */
export type FriendPlotsActionResult = FriendPlotsOutcome | { code: 'stale' };

/** A host's three slots, or why they could not be read. */
export type FriendPlotsRead =
    | { ok: true; plots: FriendPlotsResponse['plots']; viewer: FriendPlotsResponse['viewer'] }
    | { ok: false; outcome: FriendPlotsOutcome };

interface Owner { version: number; userId: number | null; signedIn: boolean }

interface DeedsState {
    owner: Owner;
    deeds: MyDeed[] | null;
    loading: boolean;
    failure: FriendPlotsOutcome | null;
}

@Injectable({ providedIn: 'root' })
export class FriendPlotsService {
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly crashReports = inject(CrashReportService);
    private readonly loans = inject(PlotLoansService);
    /** The plot routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    private readonly state = signal<DeedsState>(this.empty(this.owner()));
    private readonly visible = computed(() => {
        const state = this.state();
        return this.current(state.owner) ? state : this.empty(this.owner());
    });
    /** Null is unknown (not loaded, signed out); `[]` is a verified "no deeds". */
    readonly deeds = computed(() => this.visible().deeds);
    readonly deedsLoading = computed(() => this.visible().loading);
    readonly deedsFailure = computed(() => this.visible().failure);
    /** Targets with a write in flight (`slot:<host>:<n>`), so a button can say "busy". */
    readonly busy = signal<readonly string[]>([]);
    /** The slot view on screen, or the one just left; the plot scene clears it on return. */
    readonly lot = signal<FriendLotView | null>(null);
    /** The signed-in account id, or null for a guest — whose deed a slot is, by id. */
    readonly viewerId = computed(() => (this.auth.isSignedIn() ? this.auth.user()?.id ?? null : null));
    /**
     * Bumped when the host changes their own slots from here (permission,
     * eviction), so a live host's next `homeSnap` carries the new truth
     * instead of the copy it read before.
     */
    readonly mineChanged = signal(0);

    private readonly actions = new Map<string, Promise<FriendPlotsActionResult>>();
    private deedsVersion = 0;
    private refunds?: Promise<void>;
    private retryAt = 0;

    constructor() {
        effect(() => { this.syncOwner(); });
    }

    /** The busy key for one slot of one home. */
    static target(host: number | 'mine', slot: number): string {
        return `slot:${host}:${slot}`;
    }

    // ─── reads ───

    /**
     * A host's three slots: `'mine'` for the signed-in host's own, a user id
     * for a home being visited. The visited read is public on the server
     * (a guest sees sold signs too), so a missing session is not a refusal.
     */
    async plots(host: number | 'mine'): Promise<FriendPlotsRead> {
        const owner = this.syncOwner();
        if (host === 'mine' && (!owner.signedIn || owner.userId === null)) {
            return { ok: false, outcome: this.notice('signed-out') };
        }
        try {
            const signedIn = owner.signedIn && this.auth.isSignedIn();
            if (host === 'mine' && !signedIn) return { ok: false, outcome: this.notice('offline') };
            const answer = await this.call(
                host === 'mine'
                    ? pmdRouteSend(this.http, pmdHome.pmdListMyHomePlots, {})
                    : pmdRouteSend(this.http, pmdHome.pmdListHomePlots, { params: { userId: String(host) } }),
                { schema: FriendPlotsResponseSchema, signedIn },
            );
            if (!answer.ok) return { ok: false, outcome: this.refusal(answer) };
            const plots = [...answer.data.plots].sort((a, b) => a.slot - b.slot);
            return { ok: true, plots, viewer: answer.data.viewer };
        } catch {
            return { ok: false, outcome: this.notice('offline') };
        }
    }

    /**
     * My deeds, then any refunds waiting on me. A failed refresh keeps the
     * last verified list (and says so through `deedsFailure`).
     */
    async refreshDeeds(): Promise<void> {
        const owner = this.syncOwner();
        if (!owner.signedIn || owner.userId === null) return;
        const version = ++this.deedsVersion;
        const active = () => this.current(owner) && version === this.deedsVersion;
        this.state.update(state => ({ ...state, loading: true }));
        try {
            if (!this.auth.isSignedIn()) {
                this.state.update(state => ({ ...state, failure: this.notice('offline') }));
                return;
            }
            const answer = await this.call(
                pmdRouteSend(this.http, pmdHome.pmdListMyDeeds, {}),
                { schema: MyDeedsResponseSchema },
            );
            if (!active()) return;
            if (!answer.ok) {
                const failure = this.refusal(answer);
                this.state.update(state => ({ ...state, failure }));
                return;
            }
            const { deeds, refunds } = answer.data;
            this.state.update(state => ({ ...state, deeds, failure: null }));
            // The loan follows the server's list, offline copy included: a
            // pack-up, eviction or give-up returns its pieces right here.
            this.loans.record(owner.userId, deeds);
            if (refunds.length) await this.settleRefunds(owner, refunds);
        } catch {
            if (active()) this.state.update(state => ({ ...state, failure: this.notice('offline') }));
        } finally {
            if (active()) this.state.update(state => ({ ...state, loading: false }));
        }
    }

    /**
     * Credit, then ack — one refund at a time, and never two passes at once
     * (two overlapping refreshes would otherwise both read the same refund;
     * the ledger would stop the second credit, but not the second ack).
     */
    private settleRefunds(owner: Owner, refunds: MyDeedsResponse['refunds']): Promise<void> {
        const previous = this.refunds ?? Promise.resolve();
        const pass = previous.then(async () => {
            for (const refund of refunds) {
                if (!this.current(owner)) return;
                const credited = await this.save.creditPlotRefund(refund.id, refund.amount, () => this.current(owner));
                if (credited === null || !this.current(owner)) return;
                if (credited === 'credited') this.sync.markDirty();
                if (!this.auth.isSignedIn() || !this.current(owner)) return;
                // A failed ack is retried by the next refresh, and the
                // ledger makes that retry a no-op for the balance. pmdCall
                // never rejects, so a failure here is just an answer to drop.
                await this.call(pmdRouteSend(this.http, pmdHome.pmdAckPlotRefund, { params: { id: String(refund.id) } }));
            }
        }).catch(this.crashReports.reportRejection('FriendPlotsService.settleRefunds'));
        this.refunds = pass;
        return pass;
    }

    // ─── writes ───

    /**
     * Buy a deed to `slot` of `host`'s home, at `FRIEND_PLOT_CONFIG.deedPrice`.
     * Local Poké first (no request when it cannot be paid), the server
     * second, the debit last and only on 2xx. The Idempotency-Key makes a
     * retried request one purchase on the server.
     */
    async buy(host: number, slot: number): Promise<FriendPlotsActionResult> {
        const price = FRIEND_PLOT_CONFIG.deedPrice;
        const profile = await this.save.getProfile();
        if (profile.money < price) return this.notice('not-enough-poke');
        // One key per purchase, so a retry of this request is the same
        // purchase on the server, and a second buy is a second one.
        const idempotencyKey = crypto.randomUUID();
        const send = pmdRouteSend(
            this.http,
            pmdHome.pmdBuyPlotDeed,
            { params: { userId: String(host), slot: String(slot) } },
            { headers: { 'Idempotency-Key': idempotencyKey } },
        );
        return this.act(FriendPlotsService.target(host, slot), send, {
            onSuccess: async () => {
                // The server has the deed; the price is now owed. A balance
                // spent elsewhere meanwhile is the one case that cannot pay
                // in full, and taking what is there beats a free deed.
                await this.save.mutateProfile(current => ({
                    patch: { money: Math.max(0, current.money - price) },
                    result: null,
                }));
                this.sync.markDirty();
            },
        });
    }

    /** Give my deed back. Never refunded (doc 22 §6.4). */
    giveUp(host: number, slot: number): Promise<FriendPlotsActionResult> {
        return this.act(
            FriendPlotsService.target(host, slot),
            pmdRouteSend(this.http, pmdHome.pmdSurrenderPlotDeed, { params: { userId: String(host), slot: String(slot) } }),
        );
    }

    /**
     * Take every piece off my plot. Allowed without "May decorate" — an
     * empty layout is always mine to write — and without visiting. Empty is
     * empty whatever the server held, so a 409 is re-read and re-sent.
     */
    async packUp(host: number, slot: number, baseVersion: number): Promise<FriendPlotsActionResult> {
        const result = await this.saveLayout(host, slot, { placed: [], version: baseVersion }, () => []);
        return result.outcome;
    }

    /**
     * Write my slot's layout (`PUT /pmd/homes/:host/plots/:slot/layout`)
     * against the version it was read at. Never the host's save: a deed
     * holder's pieces live on the server's plot row, and nowhere else.
     *
     * `apply` is the CHANGE, not the result — "add this chair", "move that
     * lamp" — so a 409 (somebody wrote the slot since `base` was read) can be
     * answered by re-reading the slot and applying the same change to what is
     * there now. `apply` returns null when the change no longer fits (the
     * cell was taken, the lamp is gone); then nothing is sent and `plot` is
     * the newer copy, for the editor to show instead.
     */
    async saveLayout(
        host: number,
        slot: number,
        base: PlotLayoutBase,
        apply: (placed: FriendPlot['placed']) => FriendPlot['placed'] | null,
    ): Promise<PlotLayoutResult> {
        let current: PlotLayoutBase & { mayDecorate?: boolean } = base;
        let reapplied = false;
        const target = FriendPlotsService.target(host, slot);
        for (let attempt = 0; ; attempt++) {
            const next = apply(current.placed);
            if (next === null) return this.layoutConflict(current, reapplied);
            const body = { placed: next, baseVersion: current.version };
            const outcome = await this.act(target, pmdRouteSend(this.http, pmdHome.pmdPutPlotLayout, {
                params: { userId: String(host), slot: String(slot) },
                body,
            }));
            if (outcome.code === 'success') {
                const deed = this.deeds()?.find(row => row.host.userId === host && row.slot === slot);
                return {
                    outcome,
                    plot: deed ? { placed: deed.placed, version: deed.version, mayDecorate: deed.mayDecorate } : null,
                    reapplied,
                    conflict: false,
                };
            }
            if (outcome.code !== 'version-conflict' || attempt >= MAX_REAPPLY) {
                return { outcome, plot: null, reapplied, conflict: outcome.code === 'version-conflict' };
            }
            const read = await this.plots(host);
            if (!read.ok) return { outcome: read.outcome, plot: null, reapplied, conflict: false };
            const row = read.plots.find(plot => plot.slot === slot);
            const me = this.viewerId();
            if (!row?.owner || row.owner.userId !== me) {
                return { outcome: this.notice('not-plot-owner'), plot: null, reapplied, conflict: false };
            }
            current = { placed: row.placed, version: row.version, mayDecorate: row.mayDecorate };
            reapplied = true;
        }
    }

    private layoutConflict(current: PlotLayoutBase & { mayDecorate?: boolean }, reapplied: boolean): PlotLayoutResult {
        return {
            outcome: this.notice('version-conflict'),
            plot: { placed: current.placed, version: current.version, mayDecorate: current.mayDecorate ?? true },
            reapplied,
            conflict: true,
        };
    }

    /** Host only: grant or revoke "May decorate" on one of my slots. */
    async setPermission(slot: number, mayDecorate: boolean): Promise<FriendPlotsActionResult> {
        const result = await this.act(FriendPlotsService.target('mine', slot), pmdRouteSend(this.http, pmdHome.pmdSetMyPlotPermission, {
            params: { slot: String(slot) },
            body: { mayDecorate },
        }));
        if (result.code === 'success') this.mineChanged.update(n => n + 1);
        return result;
    }

    /** Host only: evict a deed holder. The server refunds them the price. */
    async evict(slot: number): Promise<FriendPlotsActionResult> {
        const result = await this.act(
            FriendPlotsService.target('mine', slot),
            pmdRouteSend(this.http, pmdHome.pmdEvictFromMyPlot, { params: { slot: String(slot) } }),
        );
        if (result.code === 'success') this.mineChanged.update(n => n + 1);
        return result;
    }

    private act(
        target: string,
        send: PmdCallSend,
        options: { onSuccess?: () => Promise<void> } = {},
    ): Promise<FriendPlotsActionResult> {
        const owner = this.syncOwner();
        const existing = this.actions.get(target);
        if (existing) return existing;
        if (!owner.signedIn || owner.userId === null) return Promise.resolve(this.notice('signed-out'));
        if (Date.now() < this.retryAt) return Promise.resolve(this.notice('rate-limited', this.retryAt));
        this.busy.update(busy => [...busy, target]);
        const promise = this.mutate(owner, send, options).finally(() => {
            if (this.actions.get(target) === promise) this.actions.delete(target);
            this.busy.update(busy => busy.filter(value => value !== target));
        });
        this.actions.set(target, promise);
        return promise;
    }

    private async mutate(
        owner: Owner,
        send: PmdCallSend,
        options: { onSuccess?: () => Promise<void> },
    ): Promise<FriendPlotsActionResult> {
        let outcome: FriendPlotsOutcome;
        if (!this.current(owner)) return { code: 'stale' };
        if (!this.auth.isSignedIn()) outcome = this.notice('offline');
        else {
            const answer = await this.call(send);
            if (!this.current(owner)) return { code: 'stale' };
            // Every plot mutation answers 204 with no body.
            outcome = answer.ok
                ? this.notice(answer.status === 204 ? 'success' : 'invalid-response')
                : this.refusal(answer);
        }
        if (!this.current(owner)) return { code: 'stale' };
        if (outcome.retryAt) this.retryAt = outcome.retryAt;
        if (outcome.code === 'success') {
            await options.onSuccess?.();
            await this.refreshDeeds();
        }
        return this.current(owner) ? outcome : { code: 'stale' };
    }

    // ─── plumbing ───

    /**
     * One plot route call with the cookie session; `signedIn` false asks
     * as a guest (no session, so no renewal on a 401). Never rejects.
     */
    private call<T = unknown>(
        send: PmdCallSend,
        { schema, signedIn = true }: { schema?: PmdResponseSchema<T>; signedIn?: boolean } = {},
    ): Promise<PmdRequestResult<T>> {
        return pmdCall(send, { schema, timeoutMs: BALANCE.homeApiTimeoutMs, session: signedIn ? this.auth : undefined });
    }

    private notice(code: FriendPlotsOutcomeCode, retryAt?: number): FriendPlotsOutcome {
        return { code, key: `story.home.plots.outcome.${code}`, ...(retryAt === undefined ? {} : { retryAt }) };
    }

    /**
     * Why a call did not deliver. No answer at all is offline; a 2xx this
     * build cannot read is an invalid response. Nest puts the error code in
     * `message`; any other answer is "unavailable".
     */
    private refusal(answer: PmdRequestRefused): FriendPlotsOutcome {
        if (answer.status === null) return this.notice('offline');
        if (answer.refusal === 'malformed') return this.notice('invalid-response');
        if (answer.status === 429) {
            return this.notice('rate-limited', Date.now() + retryAfterDelayMs(answer.retryAfter, 0));
        }
        const body = answer.body;
        if (body && typeof body === 'object') {
            const code = 'code' in body ? body.code : 'message' in body ? body.message : null;
            const known = FRIEND_PLOT_ERROR_CODES.find(value => value === code);
            if (known) return this.notice(known);
        }
        return this.notice('unavailable');
    }

    private owner(): Owner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }

    private current(owner: Owner): boolean {
        const now = this.owner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }

    private empty(owner: Owner): DeedsState {
        return { owner, deeds: null, loading: false, failure: null };
    }

    private syncOwner(): Owner {
        const owner = this.owner();
        this.loans.useAccount(owner.signedIn ? owner.userId : null);
        if (!this.current(this.state().owner)) {
            this.state.set(this.empty(owner));
            this.actions.clear();
            this.busy.set([]);
            this.deedsVersion++;
            this.retryAt = 0;
        }
        return owner;
    }
}
