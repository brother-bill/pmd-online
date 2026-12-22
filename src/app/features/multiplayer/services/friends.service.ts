import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
    BlocksResponseSchema, FRIEND_ERROR_CODES, FriendsResponseSchema, FriendRequestsResponseSchema, pmdFriends,
    type BlockedPlayer, type Friend, type FriendRequest, type FriendErrorCode,
} from '@singularity/pmd-contracts';
import { Subject, type Observable } from 'rxjs';
import { FRIENDS } from '../../../shared/config/balance.config';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused, PmdRequestResult, PmdResponseSchema } from '../../../shared/lib/http/pmd-request';

interface Owner { version: number; userId: number | null; signedIn: boolean }
export type FriendsOutcomeCode = FriendErrorCode | 'success' | 'signed-out' | 'offline' | 'invalid-response' | 'unavailable';
/** Translate at render time; consuming a notice does not change the lists. */
export interface FriendsOutcome {
    code: FriendsOutcomeCode;
    key: `story.friends.outcome.${FriendsOutcomeCode}`;
    retryAt?: number;
}
export type FriendsActionResult = FriendsOutcome | { code: 'stale' };
/**
 * A success that ended something between me and another player, or lifted a
 * block (`FriendsService.parted`).
 */
export interface FriendsParting {
    /** Their account id; null for a world stranger blocked by card token. */
    userId: number | null;
    kind: 'removed' | 'blocked' | 'unblocked';
}
interface FriendsState {
    owner: Owner;
    friends: Friend[] | null;
    incoming: FriendRequest[] | null;
    outgoing: FriendRequest[] | null;
    blocks: BlockedPlayer[] | null;
    loading: boolean;
    blocksLoading: boolean;
    failure: FriendsOutcome | null;
    blocksFailure: FriendsOutcome | null;
    outcome: FriendsOutcome | null;
    busy: string[];
    retryAt: number;
}

/** The in-flight key of a world friend request (`sendToWorldPeer`): its token, since there is no account id. */
export function worldFriendTarget(token: string): string {
    return `world:${token}`;
}

function unblockTarget(userId: number): string {
    return `unblock:${userId}`;
}

@Injectable({ providedIn: 'root' })
export class FriendsService {
    private readonly auth = inject(PmdAuthService);
    /** The `/pmd/friends*` routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);
    private readonly state = signal<FriendsState>(this.empty(this.owner()));
    private readonly visible = computed(() => {
        const state = this.state();
        return this.current(state.owner) ? state : this.empty(this.owner());
    });
    readonly friends = computed(() => this.visible().friends);
    /**
     * The friends' account ids, ascending, or null while the list is unknown.
     * It moves only when who is on the list changes, not on every read that
     * lands the same people again: Friends chat fetches a new friends token
     * on each move (doc 84 §4.1), and drops the local history of a friend
     * who left the list (§4.4).
     */
    readonly friendIds = computed(
        () => this.friends()?.map(friend => friend.userId).sort((a, b) => a - b) ?? null,
        { equal: (a, b) => a === b || (a !== null && b !== null && a.length === b.length && a.every((id, i) => id === b[i])) },
    );
    readonly incoming = computed(() => this.visible().incoming);
    readonly outgoing = computed(() => this.visible().outgoing);
    /**
     * The players I have blocked, oldest first, or null while unknown. Read
     * by `refreshBlocks` and after each block and unblock, never by the
     * badge's poll: only the Blocked list shows them.
     */
    readonly blocks = computed(() => this.visible().blocks);
    readonly blocksLoading = computed(() => this.visible().blocksLoading);
    readonly blocksFailure = computed(() => this.visible().blocksFailure);
    readonly loading = computed(() => this.visible().loading);
    readonly unknown = computed(() => this.friends() === null || this.incoming() === null);
    readonly failure = computed(() => this.visible().failure);
    readonly offline = computed(() => this.failure()?.code === 'offline');
    readonly outcome = computed(() => this.visible().outcome);
    readonly busy = computed(() => this.visible().busy);
    readonly retryAt = computed(() => this.visible().retryAt);
    /**
     * Requests waiting on me: the menu's red badge (Escape menu → Friends).
     * 0 signed out, before the first answer, and with none waiting, so a
     * badge never shows a guess.
     */
    readonly pendingCount = computed(() => this.incoming()?.length ?? 0);
    /** When the lists were last asked for (`refreshIfStale`), under any account. */
    private lastAskedAt = 0;
    private watchers = 0;
    private stopWatch: (() => void) | null = null;
    private readonly actions = new Map<string, Promise<FriendsActionResult>>();
    private listVersion = 0;
    private blocksVersion = 0;
    private readonly _parted = new Subject<FriendsParting>();
    /**
     * Once per successful unfriend, block or unblock, before the lists are
     * read again. `FriendMessagesService` (which is built on this service,
     * so cannot be called from here) deletes the conversation and hands the
     * relay a token with the new block list.
     */
    readonly parted: Observable<FriendsParting> = this._parted.asObservable();

    constructor() {
        effect(() => { this.syncOwner(); });
    }

    private owner(): Owner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }
    private current(owner: Owner): boolean {
        const now = this.owner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }
    private empty(owner: Owner): FriendsState {
        return { owner, friends: null, incoming: null, outgoing: null, blocks: null, loading: false, blocksLoading: false,
            failure: null, blocksFailure: null, outcome: null, busy: [], retryAt: 0 };
    }
    private syncOwner(): Owner {
        const owner = this.owner();
        if (!this.current(this.state().owner)) {
            this.state.set(this.empty(owner));
            this.actions.clear();
            this.listVersion++;
            this.blocksVersion++;
            // A new account's lists are unknown: its first ask is never throttled.
            this.lastAskedAt = 0;
        }
        return owner;
    }
    private notice(code: FriendsOutcomeCode, retryAt?: number): FriendsOutcome {
        return { code, key: `story.friends.outcome.${code}`, ...(retryAt === undefined ? {} : { retryAt }) };
    }
    consumeOutcome(): FriendsOutcome | null {
        this.syncOwner();
        const notice = this.outcome();
        this.state.update(state => ({ ...state, outcome: null }));
        return notice;
    }
    /** One `/pmd/friends*` route, with the cookie session. */
    private call<T>(send: PmdCallSend, schema?: PmdResponseSchema<T>): Promise<PmdRequestResult<T>> {
        return pmdCall(send, { schema, timeoutMs: FRIENDS.requestTimeoutMs, session: this.auth });
    }
    private refusal(answer: PmdRequestRefused): FriendsOutcome {
        // No answer at all: a network error, or none within the timeout.
        if (answer.status === null) return this.notice('offline');
        // A 2xx this build cannot read.
        if (answer.refusal === 'malformed') return this.notice('invalid-response');
        if (answer.status === 429) {
            // No guessed cooldown: without a valid header the next explicit attempt may retry.
            const retryAt = Date.now() + retryAfterDelayMs(answer.retryAfter, 0);
            return this.notice('rate-limited', retryAt);
        }
        const body = answer.body;
        if (body && typeof body === 'object') {
            const code = 'code' in body ? body.code : 'message' in body ? body.message : null;
            const known = FRIEND_ERROR_CODES.find(value => value === code);
            if (known) return this.notice(known);
        }
        return this.notice('unavailable');
    }

    /** Null lists mean unknown; an unsuccessful refresh retains the last verified lists. */
    async refresh(): Promise<void> {
        const owner = this.syncOwner();
        if (!owner.signedIn || owner.userId === null) return;
        if (Date.now() < this.retryAt()) return;
        const version = ++this.listVersion;
        this.lastAskedAt = Date.now();
        this.state.update(state => ({ ...state, loading: true }));
        const active = () => this.current(owner) && version === this.listVersion;
        try {
            if (!this.auth.isSignedIn()) {
                this.state.update(state => ({ ...state, failure: this.notice('offline') }));
                return;
            }
            const answers = await Promise.all([
                this.call(pmdRouteSend(this.http, pmdFriends.pmdListFriends, {}), FriendsResponseSchema),
                this.call(pmdRouteSend(this.http, pmdFriends.pmdListFriendRequests, {}), FriendRequestsResponseSchema),
            ]);
            if (!active()) return;
            const [friends, requests] = answers;
            if (!friends.ok || !requests.ok) {
                // Either list unanswered is offline, then a refusal before a body that does not read.
                const refused = answers.filter((answer): answer is PmdRequestRefused => !answer.ok);
                const failure = this.refusal(refused.find(answer => answer.status === null)
                    ?? refused.find(answer => answer.refusal !== 'malformed') ?? refused[0]);
                this.state.update(state => ({ ...state, failure, retryAt: failure.retryAt ?? state.retryAt }));
                return;
            }
            this.state.update(state => ({ ...state, friends: friends.data.friends, ...requests.data, failure: null }));
        } finally {
            if (active()) this.state.update(state => ({ ...state, loading: false }));
        }
    }

    /** Read the block list. Null means unknown; a failure keeps the last verified list and is `blocksFailure`. */
    async refreshBlocks(): Promise<void> {
        const owner = this.syncOwner();
        if (!owner.signedIn || owner.userId === null || Date.now() < this.retryAt()) return;
        const version = ++this.blocksVersion;
        this.state.update(state => ({ ...state, blocksLoading: true }));
        const answer = await this.call(pmdRouteSend(this.http, pmdFriends.pmdListBlocks, {}), BlocksResponseSchema);
        if (!this.current(owner) || version !== this.blocksVersion) return;
        const failure = answer.ok ? null : this.refusal(answer);
        this.state.update(state => ({
            ...state,
            blocks: answer.ok ? answer.data.blocked : state.blocks,
            blocksLoading: false,
            blocksFailure: failure,
            retryAt: failure?.retryAt ?? state.retryAt,
        }));
    }

    /**
     * `refresh`, unless the lists were asked for inside
     * `FRIENDS.badgeMinGapMs` or a read is already out. What the badge's
     * three triggers call (the poll, the menu opening, the tab coming back
     * into view), so none of them can stack requests on another.
     */
    refreshIfStale(): Promise<void> {
        // An account switch the effect has not seen yet resets the clock first.
        this.syncOwner();
        if (this.loading() || Date.now() - this.lastAskedAt < FRIENDS.badgeMinGapMs) return Promise.resolve();
        return this.refresh();
    }

    /**
     * Keep `pendingCount` fresh while someone is looking for it: an ask now
     * (if stale), then one every `FRIENDS.badgePollMs` while the page is
     * visible, and one when it becomes visible again. Counted, so two
     * watchers share one timer; the returned function ends this one.
     * `refresh` itself does nothing for a signed-out player.
     */
    watch(): () => void {
        if (this.watchers++ === 0) this.stopWatch = this.startWatch();
        let done = false;
        return () => {
            if (done) return;
            done = true;
            if (--this.watchers === 0) {
                this.stopWatch?.();
                this.stopWatch = null;
            }
        };
    }

    private startWatch(): () => void {
        const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
        const ask = () => {
            if (visible()) void this.refreshIfStale();
        };
        ask();
        const timer = setInterval(ask, FRIENDS.badgePollMs);
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', ask);
        return () => {
            clearInterval(timer);
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', ask);
        };
    }

    send(toUserId: number): Promise<FriendsActionResult> {
        return this.act(`player:${toUserId}`, pmdRouteSend(this.http, pmdFriends.pmdSendFriendRequest, { body: { toUserId } }));
    }
    /**
     * `send` for a world stranger (#4541, doc 50 §8), named by the card token
     * the relay minted for them (`PlayerProfileService.load`), since this
     * client never learns their account id. The same busy, outcome and
     * refresh path; a token that has expired or does not verify is refused
     * as `player-gone`. Busy under `worldFriendTarget(token)`.
     */
    sendToWorldPeer(token: string): Promise<FriendsActionResult> {
        return this.act(worldFriendTarget(token), pmdRouteSend(this.http, pmdFriends.pmdSendWorldFriendRequest, { body: { token } }));
    }
    /** An answer (accept or decline) to request `id` is out. */
    isRequestBusy(id: number): boolean {
        return this.busy().includes(this.requestTarget(id));
    }
    /** A `sendToWorldPeer(token)` is out. */
    isWorldBusy(token: string): boolean {
        return this.busy().includes(worldFriendTarget(token));
    }
    accept(id: number): Promise<FriendsActionResult> {
        return this.act(this.requestTarget(id), pmdRouteSend(this.http, pmdFriends.pmdAcceptFriendRequest, { params: { id: String(id) } }));
    }
    decline(id: number): Promise<FriendsActionResult> {
        return this.act(this.requestTarget(id), pmdRouteSend(this.http, pmdFriends.pmdDeclineFriendRequest, { params: { id: String(id) } }));
    }
    remove(userId: number): Promise<FriendsActionResult> {
        return this.act(`player:${userId}`, pmdRouteSend(this.http, pmdFriends.pmdRemoveFriend, { params: { userId: String(userId) } }),
            { userId, kind: 'removed' });
    }
    /**
     * Block an account (doc 84 §4.2): it ends any friendship and the pending
     * requests between us, and they are told nothing. Its in-flight key is
     * its own, not `remove`'s: a block pressed while an unfriend is out must
     * be sent, never answered with the unfriend's success.
     */
    block(userId: number): Promise<FriendsActionResult> {
        return this.act(`block:${userId}`, pmdRouteSend(this.http, pmdFriends.pmdBlockPlayer, { params: { userId: String(userId) } }),
            { userId, kind: 'blocked' });
    }
    /** `block` for a world stranger, by card token, as `sendToWorldPeer` is `send`. */
    blockWorldPeer(token: string): Promise<FriendsActionResult> {
        return this.act(`block:${worldFriendTarget(token)}`, pmdRouteSend(this.http, pmdFriends.pmdBlockWorldPlayer, { body: { token } }),
            { userId: null, kind: 'blocked' });
    }
    /** Lift my block on an account. It restores nothing the block ended. */
    unblock(userId: number): Promise<FriendsActionResult> {
        return this.act(unblockTarget(userId), pmdRouteSend(this.http, pmdFriends.pmdUnblockPlayer, { params: { userId: String(userId) } }),
            { userId, kind: 'unblocked' });
    }
    /** An `unblock(userId)` is out. */
    isUnblockBusy(userId: number): boolean {
        return this.busy().includes(unblockTarget(userId));
    }
    private requestTarget(id: number): string {
        const request = this.incoming()?.find(request => request.id === id);
        return request ? `player:${request.from.userId}` : `request:${id}`;
    }
    private act(target: string, send: PmdCallSend, parting?: FriendsParting): Promise<FriendsActionResult> {
        const owner = this.syncOwner();
        const existing = this.actions.get(target);
        if (existing) return existing;
        if (!owner.signedIn || owner.userId === null || Date.now() < this.retryAt()) {
            const outcome = !owner.signedIn ? this.notice('signed-out') : owner.userId === null
                ? this.notice('unavailable') : this.notice('rate-limited', this.retryAt());
            this.state.update(state => ({ ...state, outcome }));
            return Promise.resolve(outcome);
        }
        this.state.update(state => ({ ...state, busy: [...state.busy, target] }));
        const promise = this.mutate(owner, send, parting).finally(() => {
            // An old account's finally cannot release the same target in a new account.
            if (this.current(owner) && this.actions.get(target) === promise) {
                this.actions.delete(target);
                this.state.update(state => ({ ...state, busy: state.busy.filter(value => value !== target) }));
            }
        });
        this.actions.set(target, promise);
        return promise;
    }
    private async mutate(owner: Owner, send: PmdCallSend, parting?: FriendsParting): Promise<FriendsActionResult> {
        let outcome: FriendsOutcome;
        if (!this.current(owner)) return { code: 'stale' };
        if (!this.auth.isSignedIn()) outcome = this.notice('offline');
        else {
            const answer = await this.call(send);
            if (!this.current(owner)) return { code: 'stale' };
            // Every canonical mutation returns 204 with no JSON body.
            outcome = answer.ok ? this.notice(answer.status === 204 ? 'success' : 'invalid-response') : this.refusal(answer);
        }
        this.state.update(state => ({ ...state, outcome, retryAt: outcome.retryAt ?? state.retryAt }));
        if (outcome.code === 'success') {
            if (parting) this.part(parting);
            const reads = [this.refresh()];
            if (parting && parting.kind !== 'removed') reads.push(this.refreshBlocks());
            await Promise.all(reads);
        }
        return this.current(owner) ? outcome : { code: 'stale' };
    }
    /**
     * The server ended it, so the lists here do too, before they are read
     * again: a read that fails must not leave a blocked player a friend whose
     * messages still arrive.
     */
    private part(parting: FriendsParting): void {
        const { userId, kind } = parting;
        if (userId !== null) {
            const others = <T>(rows: T[] | null, id: (row: T) => number) => rows?.filter(row => id(row) !== userId) ?? null;
            this.state.update(state => kind === 'unblocked'
                ? { ...state, blocks: others(state.blocks, row => row.userId) }
                : {
                    ...state,
                    friends: others(state.friends, row => row.userId),
                    ...(kind === 'blocked' && {
                        incoming: others(state.incoming, row => row.from.userId),
                        outgoing: others(state.outgoing, row => row.to.userId),
                    }),
                });
        }
        this._parted.next(parting);
    }
}
