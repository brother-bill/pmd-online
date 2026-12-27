import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { WorldFriendsTokenResponseSchema, pmdWorld } from '@singularity/pmd-contracts';
import { Subject, type Observable } from 'rxjs';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import { DmHistory, type DmHistoryStorage, type DmLine } from '../lib/dm/dm-history';
import { relayedAccountId, relayedLine } from '../lib/dm/relayed-line';
import { FriendsService, type FriendsParting } from './friends.service';
import { PartySessionService } from './party-session.service';

/**
 * The profile.settings key of "Friends can message me" (doc 84 §4.2): the
 * player's own switch, saved with the profile so it follows the save to
 * another device. **Off by default** (owner): absent reads as off, and only
 * an explicit `true` turns it on.
 */
export const SETTING_FRIEND_MESSAGES = 'friendMessages';

/** One line a friend sent, as kept (`received`). */
export interface ReceivedFriendMessage {
    /** The friend's account id. */
    friend: number;
    line: DmLine;
}

/** A friends token as this service holds it: whose, and until when (epoch ms). */
interface HeldToken {
    value: string;
    userId: number;
    expiresAt: number;
}

/**
 * Below this much life left, a token is not sent at all: the relay would
 * drop it as expired, and an expired set already reads as no friends there.
 */
const TOKEN_SEND_SLACK_MS = 5_000;

function storage(): DmHistoryStorage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/**
 * Friends chat's engine, with no UI (doc 84 §4, parent #7144): direct
 * messages between mutual friends through the Zosma relay, and their local
 * history. The Friends channel and its picker (`ChatService`) are built on it.
 *
 * - **The switch** (`enabled`, `setEnabled`): profile.settings'
 *   `friendMessages`, off unless it is `true`.
 * - **The token** (doc 84 §4.1): while a signed-in player with the switch on
 *   holds a world, api-time's friends token (`POST /pmd/world/friends-token`)
 *   goes to the relay in a `friends` frame with `open: 1`. A new one is
 *   fetched and sent on every `welcome` (a join, a reconnect, a move or
 *   renewal that hands the seat to a new session), whenever the friends list
 *   changes (`FriendsService.friendIds`), and
 *   `BALANCE.friendMessages.tokenRefreshMarginS` before the last one
 *   expires. A fetch that got no token is tried again after
 *   `tokenRetryMs`; a refusal that is an answer (401, 403) waits for the
 *   next `welcome`. A block or an unblock asks for one at once
 *   (`FriendsService.parted`), since it changes the token's `bl`.
 * - **Turning it off mid-session** sends `open: 0` once, with the token the
 *   relay holds, then nothing more: no fetch, no refresh, nothing sent or
 *   kept. Signing out does the same.
 * - **The Guild channel's switch** (`guildSwitch`, `GuildMessagesService`'s to
 *   set) rides the same frame, whose token also names the player's Guild
 *   (doc 102 §4, idea 3). Either switch on is enough for a token, and the one
 *   that is off is said as off.
 * - **Who is online** (`onlineFriendIds`): the relay's `friendsOnline`, by
 *   account id, and empty with the switch off.
 * - **Unreachable** (`unreachable`): one event per `dmRe`, the friend's id.
 *   The latest line sent to them is kept as not delivered.
 * - **Sending** (`send`): to a friend on the list, Quick Chat or free text.
 *   The throttle and the send filter are `ChatService`'s (block 8), before
 *   it calls this.
 * - **Receiving**: a `dm` is parsed and held to `WORLD_DM_KINDS`, a phrase
 *   this build knows and the receive filter (`relayedLine`), and dropped unless the sender is
 *   on the friends list (`FriendsService.friends()`). What is left is kept
 *   and announced on `received`.
 * - **History** (doc 84 §4.4, `DmHistory`): `conversation`,
 *   `clearConversation`, `clearAll`, and `revision`, which moves on every
 *   write. Unfriending or blocking someone deletes their conversation at
 *   once (`FriendsService.parted`), and a friend who leaves the friends list
 *   some other way loses theirs the next time the list is read without them. `cleared` says so to
 *   `ChatService`, whose log holds this session's lines.
 * - **Team Talk off** (`acceptsFreeText`, `ChatService`'s to answer): a
 *   friend's free text is dropped on receive, neither kept nor announced.
 * - **Guests and signed-out players**: inert. Nothing is fetched, sent or
 *   kept, and every read is empty.
 *
 * `start()` arms it (the game host, at boot): one listener each for the
 * session's `onWorldWelcome`, `onWorldDm` and `onWorldDmUnreachable`.
 */
@Injectable({ providedIn: 'root' })
export class FriendMessagesService {
    private readonly session = inject(PartySessionService);
    private readonly friends = inject(FriendsService);
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    /** `POST /pmd/world/friends-token`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);

    private readonly _enabled = signal(false);
    /** "Friends can message me" (profile.settings `friendMessages`), off by default. */
    readonly enabled = this._enabled.asReadonly();

    /**
     * The player's Guild channel switch, which goes to the relay in this
     * service's `friends` frame. `GuildMessagesService` sets it (it is built
     * on this service, not the other way round).
     */
    readonly guildSwitch = signal(false);

    /** The signed-in account, or null: a guest, or signed out. */
    private readonly userId = computed(() => (this.auth.isSignedIn() ? this.auth.user()?.id ?? null : null));

    /**
     * The friends a direct message would reach right now (the relay's
     * `friendsOnline`), by account id. Empty for a guest, with the switch
     * off, with no world, and until the relay has answered our token.
     */
    readonly onlineFriendIds = computed<readonly number[]>(() => {
        if (this.userId() === null || !this._enabled()) return [];
        return this.session
            .worldFriendsOnline()
            .map(relayedAccountId)
            .filter((id): id is number => id !== null);
    });

    /**
     * Is there a Friends channel to talk on (doc 84 §4.3): signed in, the
     * switch on, and a world held (a dungeon or home included, where the
     * relay still routes a direct message)?
     */
    readonly available = computed(() => this._enabled() && this.session.inWorld() && this.userId() !== null);

    /**
     * Does the player hear free text? Team Talk's switch is `ChatService`'s,
     * which sets this (it is built on this service, not the other way round).
     */
    acceptsFreeText: () => boolean = () => true;

    private readonly _revision = signal(0);
    /** Moves on every write to the local history, so a reader can re-read `conversation`. */
    readonly revision = this._revision.asReadonly();

    private readonly _unreachable = new Subject<number>();
    /** The friend's account id, once per `dmRe`: a line to them was not delivered. */
    readonly unreachable: Observable<number> = this._unreachable.asObservable();

    private readonly _received = new Subject<ReceivedFriendMessage>();
    /** Each friend's line that survived the receive checks, after it was kept. */
    readonly received: Observable<ReceivedFriendMessage> = this._received.asObservable();

    private readonly _cleared = new Subject<readonly number[] | 'all'>();
    /**
     * Conversations that are gone from this device (Clear, an unfriend), by
     * friend, or `'all'`: also when the account changes, since the next one
     * must not see what the last one said.
     */
    readonly cleared: Observable<readonly number[] | 'all'> = this._cleared.asObservable();

    private started = false;
    /** The stored switch as last seen, so an unrelated profile write never flips a toggle back. */
    private seenSetting: boolean | null = null;
    /** The token the relay was last handed (or is about to be), or null. */
    private token: HeldToken | null = null;
    /** The switches in the `friends` frame the current relay session holds from us, or null for none. */
    private sent: { readonly open: boolean; readonly guild: boolean } | null = null;
    /** Bumped by each ask for a token newer than any in flight, and by every stop. */
    private wanted = 0;
    private fetching = false;
    private timer: ReturnType<typeof setTimeout> | null = null;
    /** The friends list as last seen (ascending ids), so only a real change asks for a token. */
    private lastFriendIds: readonly number[] | null = null;
    private lastUserId: number | null = null;

    /** Arm the listeners and the effects. Idempotent; the game host calls it at boot. */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.session.onWorldWelcome = () => this.welcomed();
        this.session.onWorldDm = (from, payload) => this.receive(from, payload);
        this.session.onWorldDmUnreachable = to => this.dmUnreachable(to);
        const profiles = this.save.profileChanges().subscribe({
            next: profile => this.applyProfile(profile),
            error: () => {
                /* the default (off) holds */
            },
        });
        const partings = this.friends.parted.subscribe(parting => this.partedFrom(parting));
        this.destroyRef.onDestroy(() => {
            profiles.unsubscribe();
            partings.unsubscribe();
            this.stop(false);
        });

        // The switches, the account: one on asks for a token if a world is
        // held (otherwise the next `welcome` does), a change with a token in
        // hand is said with that token, and both off closes once.
        effect(() => {
            const userId = this.userId();
            const open = this._enabled();
            const guild = this.guildSwitch();
            untracked(() => {
                if (userId !== this.lastUserId) {
                    // Another account's token is never sent for this one.
                    this.lastUserId = userId;
                    this.lastFriendIds = null;
                    this.stop(false);
                    this._cleared.next('all');
                }
                if (userId === null || !(open || guild)) this.stop(true);
                else if (this.sent?.open !== open || this.sent.guild !== guild) {
                    if (this.sent === null || !this.sendSwitches()) this.requestToken(false);
                }
            });
        }, { injector: this.injector });

        // The friends list: a change of who is on it is a new token (its
        // `fr`), and the history of a friend who left it goes.
        effect(() => {
            const ids = this.friends.friendIds();
            untracked(() => this.friendsChanged(ids));
        }, { injector: this.injector });
    }

    /** Turn "Friends can message me" on or off, and save it. Inert for a guest: false. */
    async setEnabled(on: boolean): Promise<boolean> {
        if (this.userId() === null) return false;
        this._enabled.set(on);
        try {
            // The settings map is spread, so it is read inside the lock (as
            // `ChatService.patchSettings`): another writer's keys survive.
            await this.save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), [SETTING_FRIEND_MESSAGES]: on } },
                result: null,
            }));
        } catch {
            /* the write failed: the switch still applies this session */
        }
        return true;
    }

    /** A new token now, if one is wanted at all (after a block or an unblock changes `bl`). */
    refreshToken(): void {
        this.requestToken(true);
    }

    /**
     * A direct message to `toUserId`, a friend on the list: Quick Chat or
     * free text, already through `ChatService`'s throttle and send filter.
     * False, with nothing sent or kept, for a guest, with the switch off,
     * before the relay holds our token, for anyone not on the friends list,
     * for any other kind, or when the frame did not leave. A line that left
     * is kept as delivered until a `dmRe` says otherwise.
     */
    send(toUserId: number, payload: ChatPayload): boolean {
        const userId = this.userId();
        if (userId === null || !this._enabled() || !this.sent?.open) return false;
        if (!this.isFriend(toUserId)) return false;
        if (payload.k !== 'q' && payload.k !== 't') return false;
        // A DM is one conversation: no channel marker rides it.
        const { k, p, t, ts, seq } = payload;
        if (!this.session.sendWorldDm(String(toUserId), { k, p, t, ts, seq })) return false;
        this.keep(userId, toUserId, {
            // The line's own time, so the caller can tell its log entry from this row.
            at: payload.ts,
            dir: 'out',
            k,
            p: k === 'q' ? p : '',
            t: k === 't' ? t : '',
            delivered: true,
        });
        return true;
    }

    /** One friend's kept lines, oldest first; empty for a guest. Reads `revision`, so a `computed` re-reads. */
    conversation(userId: number): readonly DmLine[] {
        this._revision();
        return this.history()?.conversation(userId) ?? [];
    }

    /** Delete one friend's kept conversation on this device (unfriend, block). */
    clearConversation(userId: number): void {
        const history = this.history();
        if (!history) return;
        history.clearConversation(userId);
        this.bump();
        this._cleared.next([userId]);
    }

    /** Delete every conversation this account keeps on this device (Settings → Clear). */
    clearAll(): void {
        const history = this.history();
        if (!history) return;
        history.clearAll();
        this.bump();
        this._cleared.next('all');
    }

    // ── The token ────────────────────────────────────────────────────────────

    /** A new relay session (`welcome`): it holds no `friends` frame, so a fresh token goes. */
    private welcomed(): void {
        this.sent = null;
        this.requestToken(false);
    }

    /**
     * Fetch a token and send it, if one is wanted: signed in, a switch on,
     * a world held. `fresh`: one already in flight may predate what changed
     * (the friends list, a block), so another follows it.
     */
    private requestToken(fresh: boolean): void {
        if (!this.wantsToken()) return;
        if (fresh || !this.fetching) this.wanted++;
        if (this.fetching) return;
        this.fetching = true;
        this.clearTimer();
        this.fetchAndSend().catch(this.crashReports.reportRejection('FriendMessagesService.fetchAndSend'));
    }

    private wantsToken(): boolean {
        return this.userId() !== null && (this._enabled() || this.guildSwitch()) && this.session.worldState().state === 'in';
    }

    private async fetchAndSend(): Promise<void> {
        try {
            for (;;) {
                const asked = this.wanted;
                const userId = this.userId();
                if (userId === null || !this.wantsToken()) return;
                const answer = await pmdRoute(pmdWorld.pmdMintWorldFriendsToken, {}, {
                    http: this.http,
                    schema: WorldFriendsTokenResponseSchema,
                    timeoutMs: BALANCE.friendMessages.tokenTimeoutMs,
                    session: this.auth,
                });
                // Stopped, another account, or the world gone while it was
                // out: it goes nowhere (a `welcome` asks again).
                if (this.userId() !== userId || !this.wantsToken()) return;
                // Something changed while it was out: ask again.
                if (asked !== this.wanted) continue;
                if (!answer.ok) {
                    // 401 and 403 are answers (signed out; no consent, or a
                    // ban): the next `welcome` asks again. Anything else is
                    // no answer, tried again in a while.
                    if (answer.status !== 401 && answer.status !== 403) {
                        this.schedule(BALANCE.friendMessages.tokenRetryMs, false);
                    }
                    return;
                }
                const lifeMs = answer.data.expiresIn * 1000;
                this.token = { value: answer.data.token, userId, expiresAt: Date.now() + lifeMs };
                this.sendSwitches();
                // Receiving and sending both check the list, so it has to be known.
                if (this._enabled() && this.friends.friendIds() === null) {
                    this.friends.refreshIfStale().catch(this.crashReports.reportRejection('FriendMessagesService.friends'));
                }
                const marginMs = BALANCE.friendMessages.tokenRefreshMarginS * 1000;
                this.schedule(lifeMs > marginMs ? lifeMs - marginMs : lifeMs / 2, true);
                return;
            }
        } finally {
            this.fetching = false;
        }
    }

    /** Hand the relay the held token with both switches as they stand, if it is this account's and still live. */
    private sendSwitches(): boolean {
        const token = this.liveToken();
        if (!token || !this.wantsToken()) return false;
        const sent = { open: this._enabled(), guild: this.guildSwitch() };
        if (!this.session.sendWorldFriends(token.value, sent.open, sent.guild)) return false;
        this.sent = sent;
        return true;
    }

    private liveToken(): HeldToken | null {
        const token = this.token;
        if (!token || token.userId !== this.userId()) return null;
        return token.expiresAt - Date.now() > TOKEN_SEND_SLACK_MS ? token : null;
    }

    /**
     * Stop asking: no fetch lands, no timer fires. With `close`, a relay
     * session holding a switch of ours is told both are off, once, with the token
     * it already holds (an expired one would be dropped, and an expired set
     * already reads as no friends there).
     */
    private stop(close: boolean): void {
        this.wanted++;
        this.clearTimer();
        if (close && this.sent) {
            const token = this.token;
            if (token && token.expiresAt - Date.now() > TOKEN_SEND_SLACK_MS) {
                this.session.sendWorldFriends(token.value, false, false);
            }
        }
        this.sent = null;
        this.token = null;
    }

    private schedule(delayMs: number, fresh: boolean): void {
        this.clearTimer();
        this.timer = setTimeout(() => {
            this.timer = null;
            this.requestToken(fresh);
        }, delayMs);
    }

    private clearTimer(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }

    // ── The friends list ─────────────────────────────────────────────────────

    private friendsChanged(ids: readonly number[] | null): void {
        // Unknown (not read yet, another account): nothing to compare or prune.
        if (ids === null) return;
        const before = this.lastFriendIds;
        this.lastFriendIds = ids;
        const gone = this.history()?.retain(new Set(ids)) ?? [];
        if (gone.length > 0) {
            this.bump();
            this._cleared.next(gone);
        }
        // The first list read says nothing new: the token was minted from it.
        if (before !== null && this.sent?.open) this.requestToken(true);
    }

    /**
     * I unfriended, blocked or unblocked someone: their conversation goes at
     * once, and a changed block list (the token's `bl`) is a new token.
     */
    private partedFrom({ userId, kind }: FriendsParting): void {
        if (userId !== null && kind !== 'unblocked') this.clearConversation(userId);
        if (kind !== 'removed') this.refreshToken();
    }

    private isFriend(userId: number): boolean {
        return this.friends.friends()?.some(friend => friend.userId === userId) ?? false;
    }

    // ── Incoming ─────────────────────────────────────────────────────────────

    private receive(fromWire: string, payload: unknown): void {
        const userId = this.userId();
        if (userId === null || !this._enabled()) return;
        const from = relayedAccountId(fromWire);
        if (from === null || !this.isFriend(from)) return;
        const words = relayedLine(payload, this.acceptsFreeText);
        if (!words) return;
        const line: DmLine = { at: Date.now(), dir: 'in', ...words, delivered: true };
        this.keep(userId, from, line);
        this._received.next({ friend: from, line });
    }

    private dmUnreachable(toWire: string): void {
        const userId = this.userId();
        const to = relayedAccountId(toWire);
        if (userId === null || to === null) return;
        if (this.history()?.markUndelivered(to)) this.bump();
        this._unreachable.next(to);
    }

    // ── History ──────────────────────────────────────────────────────────────

    private history(): DmHistory | null {
        const userId = this.userId();
        if (userId === null) return null;
        return new DmHistory(storage(), userId, {
            linesPerFriend: BALANCE.friendMessages.historyLinesPerFriend,
            maxConversations: BALANCE.friendMessages.historyMaxConversations,
        });
    }

    private keep(userId: number, friend: number, line: DmLine): void {
        if (userId !== this.userId()) return;
        this.history()?.append(friend, line);
        this.bump();
    }

    private bump(): void {
        this._revision.update(value => value + 1);
    }

    private applyProfile(profile: PmdProfile): void {
        const on = profile.settings?.[SETTING_FRIEND_MESSAGES] === true;
        if (on === this.seenSetting) return;
        this.seenSetting = on;
        this._enabled.set(on);
    }
}
