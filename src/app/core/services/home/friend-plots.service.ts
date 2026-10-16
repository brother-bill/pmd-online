import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
    FRIEND_PLOT_CONFIG,
    FRIEND_PLOT_ERROR_CODES,
    FriendPlotsResponseSchema,
    MyDeedsResponseSchema,
    type FriendPlotErrorCode,
    type FriendPlotsResponse,
    type MyDeedsResponse,
} from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import type { RoomLayout } from '../../../shared/lib/home/placement';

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
}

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
     * (a guest sees sold signs too), so a missing token is not a refusal.
     */
    async plots(host: number | 'mine'): Promise<FriendPlotsRead> {
        const owner = this.syncOwner();
        if (host === 'mine' && (!owner.signedIn || owner.userId === null)) {
            return { ok: false, outcome: this.notice('signed-out') };
        }
        try {
            const token = owner.signedIn ? await this.auth.getValidAccessToken() : null;
            if (host === 'mine' && !token) return { ok: false, outcome: this.notice('offline') };
            const response = await fetch(this.url(`/homes/${host}/plots`), token ? { headers: this.headers(token) } : {});
            if (!response.ok) return { ok: false, outcome: await this.refusal(response) };
            const parsed = FriendPlotsResponseSchema.safeParse(await response.json().catch(() => undefined));
            if (!parsed.success) return { ok: false, outcome: this.notice('invalid-response') };
            const plots = [...parsed.data.plots].sort((a, b) => a.slot - b.slot);
            return { ok: true, plots, viewer: parsed.data.viewer };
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
            const token = await this.auth.getValidAccessToken();
            if (!active()) return;
            if (!token) {
                this.state.update(state => ({ ...state, failure: this.notice('offline') }));
                return;
            }
            const response = await fetch(this.url('/plots/mine'), { headers: this.headers(token) });
            if (!active()) return;
            if (!response.ok) {
                const failure = await this.refusal(response);
                if (active()) this.state.update(state => ({ ...state, failure }));
                return;
            }
            const parsed = MyDeedsResponseSchema.safeParse(await response.json().catch(() => undefined));
            if (!active()) return;
            if (!parsed.success) {
                this.state.update(state => ({ ...state, failure: this.notice('invalid-response') }));
                return;
            }
            this.state.update(state => ({ ...state, deeds: parsed.data.deeds, failure: null }));
            if (parsed.data.refunds.length) await this.settleRefunds(owner, parsed.data.refunds);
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
                const token = await this.auth.getValidAccessToken();
                if (!token || !this.current(owner)) return;
                // A failed ack is retried by the next refresh, and the
                // ledger makes that retry a no-op for the balance.
                await fetch(this.url(`/plots/refunds/${refund.id}/ack`), { method: 'POST', headers: this.headers(token) })
                    .catch(() => undefined);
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
        return this.act(FriendPlotsService.target(host, slot), `/homes/${host}/plots/${slot}/deed`, 'POST', {
            headers: { 'Idempotency-Key': crypto.randomUUID() },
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
        return this.act(FriendPlotsService.target(host, slot), `/homes/${host}/plots/${slot}/deed`, 'DELETE');
    }

    /**
     * Take every piece off my plot. Allowed without "May decorate" — an
     * empty layout is always mine to write — and without visiting.
     */
    packUp(host: number, slot: number, baseVersion: number): Promise<FriendPlotsActionResult> {
        return this.act(FriendPlotsService.target(host, slot), `/homes/${host}/plots/${slot}/layout`, 'PUT', {
            body: { placed: [], baseVersion },
        });
    }

    /** Host only: grant or revoke "May decorate" on one of my slots. */
    setPermission(slot: number, mayDecorate: boolean): Promise<FriendPlotsActionResult> {
        return this.act(FriendPlotsService.target('mine', slot), `/homes/mine/plots/${slot}/permission`, 'PUT', {
            body: { mayDecorate },
        });
    }

    /** Host only: evict a deed holder. The server refunds them the price. */
    evict(slot: number): Promise<FriendPlotsActionResult> {
        return this.act(FriendPlotsService.target('mine', slot), `/homes/mine/plots/${slot}`, 'DELETE');
    }

    private act(
        target: string,
        path: string,
        method: string,
        options: { body?: unknown; headers?: Record<string, string>; onSuccess?: () => Promise<void> } = {},
    ): Promise<FriendPlotsActionResult> {
        const owner = this.syncOwner();
        const existing = this.actions.get(target);
        if (existing) return existing;
        if (!owner.signedIn || owner.userId === null) return Promise.resolve(this.notice('signed-out'));
        if (Date.now() < this.retryAt) return Promise.resolve(this.notice('rate-limited', this.retryAt));
        this.busy.update(busy => [...busy, target]);
        const promise = this.mutate(owner, path, method, options).finally(() => {
            if (this.actions.get(target) === promise) this.actions.delete(target);
            this.busy.update(busy => busy.filter(value => value !== target));
        });
        this.actions.set(target, promise);
        return promise;
    }

    private async mutate(
        owner: Owner,
        path: string,
        method: string,
        options: { body?: unknown; headers?: Record<string, string>; onSuccess?: () => Promise<void> },
    ): Promise<FriendPlotsActionResult> {
        let outcome: FriendPlotsOutcome;
        try {
            const token = await this.auth.getValidAccessToken();
            if (!this.current(owner)) return { code: 'stale' };
            if (!token) outcome = this.notice('offline');
            else {
                const response = await fetch(this.url(path), {
                    method,
                    headers: {
                        ...this.headers(token),
                        ...options.headers,
                        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
                    },
                    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
                });
                if (!this.current(owner)) return { code: 'stale' };
                // Every plot mutation answers 204 with no body.
                outcome = response.status === 204 ? this.notice('success') : response.ok
                    ? this.notice('invalid-response') : await this.refusal(response);
            }
        } catch {
            outcome = this.notice('offline');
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

    private url(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd${path}`;
    }

    private headers(token: string): Record<string, string> {
        return { Authorization: `Bearer ${token}` };
    }

    private notice(code: FriendPlotsOutcomeCode, retryAt?: number): FriendPlotsOutcome {
        return { code, key: `story.home.plots.outcome.${code}`, ...(retryAt === undefined ? {} : { retryAt }) };
    }

    /** Nest puts the error code in `message`; anything else is "unavailable". */
    private async refusal(response: Response): Promise<FriendPlotsOutcome> {
        if (response.status === 429) {
            return this.notice('rate-limited', Date.now() + retryAfterDelayMs(response.headers.get('Retry-After'), 0));
        }
        const body: unknown = await response.json().catch(() => null);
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
