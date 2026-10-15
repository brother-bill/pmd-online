import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
    FRIEND_ERROR_CODES, FriendsResponseSchema, FriendRequestsResponseSchema,
    type Friend, type FriendRequest, type FriendErrorCode,
} from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../auth/pmd-auth.service';

interface Owner { version: number; userId: number | null; signedIn: boolean }
export type FriendsOutcomeCode = FriendErrorCode | 'success' | 'signed-out' | 'offline' | 'invalid-response' | 'unavailable';
/** Translate at render time; consuming a notice does not change the lists. */
export interface FriendsOutcome {
    code: FriendsOutcomeCode;
    key: `story.friends.outcome.${FriendsOutcomeCode}`;
    retryAt?: number;
}
export type FriendsActionResult = FriendsOutcome | { code: 'stale' };
interface FriendsState {
    owner: Owner;
    friends: Friend[] | null;
    incoming: FriendRequest[] | null;
    outgoing: FriendRequest[] | null;
    loading: boolean;
    failure: FriendsOutcome | null;
    outcome: FriendsOutcome | null;
    busy: string[];
    retryAt: number;
}

@Injectable({ providedIn: 'root' })
export class FriendsService {
    private readonly auth = inject(PmdAuthService);
    private readonly state = signal<FriendsState>(this.empty(this.owner()));
    private readonly visible = computed(() => {
        const state = this.state();
        return this.current(state.owner) ? state : this.empty(this.owner());
    });
    readonly friends = computed(() => this.visible().friends);
    readonly incoming = computed(() => this.visible().incoming);
    readonly outgoing = computed(() => this.visible().outgoing);
    readonly loading = computed(() => this.visible().loading);
    readonly unknown = computed(() => this.friends() === null || this.incoming() === null);
    readonly failure = computed(() => this.visible().failure);
    readonly offline = computed(() => this.failure()?.code === 'offline');
    readonly outcome = computed(() => this.visible().outcome);
    readonly busy = computed(() => this.visible().busy);
    readonly retryAt = computed(() => this.visible().retryAt);
    private readonly actions = new Map<string, Promise<FriendsActionResult>>();
    private listVersion = 0;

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
        return { owner, friends: null, incoming: null, outgoing: null, loading: false,
            failure: null, outcome: null, busy: [], retryAt: 0 };
    }
    private syncOwner(): Owner {
        const owner = this.owner();
        if (!this.current(this.state().owner)) {
            this.state.set(this.empty(owner));
            this.actions.clear();
            this.listVersion++;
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
    private url(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd/friends${path}`;
    }
    private async refusal(response: Response): Promise<FriendsOutcome> {
        if (response.status === 429) {
            // No guessed cooldown: without a valid header the next explicit attempt may retry.
            const retryAt = Date.now() + retryAfterDelayMs(response.headers.get('Retry-After'), 0);
            return this.notice('rate-limited', retryAt);
        }
        const body: unknown = await response.json().catch(() => null);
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
        this.state.update(state => ({ ...state, loading: true }));
        const active = () => this.current(owner) && version === this.listVersion;
        try {
            const token = await this.auth.getValidAccessToken();
            if (!active()) return;
            if (!token) {
                this.state.update(state => ({ ...state, failure: this.notice('offline') }));
                return;
            }
            const headers = { Authorization: `Bearer ${token}` };
            const responses = await Promise.all([fetch(this.url(''), { headers }), fetch(this.url('/requests'), { headers })]);
            if (!active()) return;
            const failed = responses.find(response => !response.ok);
            if (failed) {
                const failure = await this.refusal(failed);
                if (active()) this.state.update(state => ({ ...state, failure, retryAt: failure.retryAt ?? state.retryAt }));
                return;
            }
            const [friendBody, requestBody]: unknown[] = await Promise.all(responses.map(response => response.json().catch(() => undefined)));
            if (!active()) return;
            const friends = FriendsResponseSchema.safeParse(friendBody);
            const requests = FriendRequestsResponseSchema.safeParse(requestBody);
            if (!friends.success || !requests.success) {
                this.state.update(state => ({ ...state, failure: this.notice('invalid-response') }));
                return;
            }
            this.state.update(state => ({ ...state, friends: friends.data.friends, ...requests.data, failure: null }));
        } catch {
            if (active()) this.state.update(state => ({ ...state, failure: this.notice('offline') }));
        } finally {
            if (active()) this.state.update(state => ({ ...state, loading: false }));
        }
    }

    send(toUserId: number): Promise<FriendsActionResult> {
        return this.act(`player:${toUserId}`, '/requests', 'POST', { toUserId });
    }
    accept(id: number): Promise<FriendsActionResult> {
        return this.act(this.requestTarget(id), `/requests/${id}/accept`, 'POST');
    }
    decline(id: number): Promise<FriendsActionResult> {
        return this.act(this.requestTarget(id), `/requests/${id}/decline`, 'POST');
    }
    remove(userId: number): Promise<FriendsActionResult> {
        return this.act(`player:${userId}`, `/${userId}`, 'DELETE');
    }
    private requestTarget(id: number): string {
        const request = this.incoming()?.find(request => request.id === id);
        return request ? `player:${request.from.userId}` : `request:${id}`;
    }
    private act(target: string, path: string, method: string, body?: { toUserId: number }): Promise<FriendsActionResult> {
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
        const promise = this.mutate(owner, path, method, body).finally(() => {
            // An old account's finally cannot release the same target in a new account.
            if (this.current(owner) && this.actions.get(target) === promise) {
                this.actions.delete(target);
                this.state.update(state => ({ ...state, busy: state.busy.filter(value => value !== target) }));
            }
        });
        this.actions.set(target, promise);
        return promise;
    }
    private async mutate(owner: Owner, path: string, method: string, body?: { toUserId: number }): Promise<FriendsActionResult> {
        let outcome: FriendsOutcome;
        try {
            const token = await this.auth.getValidAccessToken();
            if (!this.current(owner)) return { code: 'stale' };
            if (!token) outcome = this.notice('offline');
            else {
                const response = await fetch(this.url(path), { method,
                    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
                    ...(body ? { body: JSON.stringify(body) } : {}),
                });
                if (!this.current(owner)) return { code: 'stale' };
                // Every canonical mutation returns 204 with no JSON body.
                outcome = response.status === 204 ? this.notice('success') : response.ok
                    ? this.notice('invalid-response') : await this.refusal(response);
            }
        } catch { outcome = this.notice('offline'); }
        if (!this.current(owner)) return { code: 'stale' };
        this.state.update(state => ({ ...state, outcome, retryAt: outcome.retryAt ?? state.retryAt }));
        if (outcome.code === 'success') await this.refresh();
        return this.current(owner) ? outcome : { code: 'stale' };
    }
}
