import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { mplog, sid } from '../../../shared/lib/multiplayer/mp-debug';
import type { PartyWhereabouts, RunStartPayload } from '../../../shared/lib/multiplayer/protocol';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { PartySessionService } from './party-session.service';
import type { RememberedParty } from './remembered-party';
import { forgetParty, recallParty, restoreParty } from './remembered-party';
import { recallWorld } from './remembered-world';

/**
 * What the rejoin is doing, for the banner (and for e2e).
 *
 * `rejoining` and `retrying` are the cancellable in-flight states: an
 * automatic, irreversible re-entry would trap a player who refreshed to LEAVE.
 * `empty` means no peer was reachable after every bounded attempt (not proof
 * that nobody exists); `offline` is a synchronous signaling failure, which is
 * not the code's fault and does not clear it. `full` means the party filled
 * our seat while we were away (`MAX_PEERS`): the session was refused and has
 * left, and the code is forgotten with it.
 */
export type RejoinStatus =
    | 'idle'
    | 'rejoining'
    | 'retrying'
    | 'rejoined'
    | 'empty'
    | 'offline'
    | 'full';

/**
 * Reload → back in the party (owner, 2026-09-21).
 *
 * Before this, a refresh was a permanent exit: `selfId` is regenerated per
 * page load and the share code lived only in a signal, so the player had to
 * ask a friend to read the code out again while the run continued without
 * them.
 *
 * Three jobs:
 *
 * 1. **Try the remembered room.** `attemptRejoin` joins the code stored by
 *    `PartySessionService.joinParty`, and then has to PROVE the room is
 *    alive. Trystero rooms are ad-hoc: joining an empty room succeeds and
 *    leaves the player sitting alone believing they reconnected. A missed
 *    discovery window is retried with bounded backoff; only exhausting every
 *    attempt clears the code, and the banner reports exactly what was observed.
 * 2. **Answer other people's rejoins.** Every client answers `whereReq` with
 *    its own location and, if it is in a run, the payload needed to build
 *    that run. This is the half that makes somebody ELSE's refresh work, so
 *    it is wired unconditionally and lives here rather than in a scene — a
 *    question that lands between two scenes must still be answered.
 * 3. **Follow the party.** `followRejoinedParty` asks where they are and
 *    hands the caller the run to follow. Hub → stay, dungeon →
 *    `followPartyRun`, which is the same path a live `runStart` takes.
 *
 * With Zosma (doc 50 §7a.6) the WORLD is rejoined first, then the party: a
 * remembered world (`pmd.world.rejoin`) is reopened before the party attempt
 * starts, so a dungeon answer finds the world already there and puts it away
 * at once (`holdWorldAway`) instead of showing the player in the square while
 * the follow starts. A world that refuses (full, closed) or cannot be opened
 * costs the party nothing: the party attempt never waits on it.
 *
 * Two things it deliberately does NOT do:
 *
 * - restore the player's own last scene. They may have been on B3F while the
 *   party went home, or the reverse; where to go is a question for the peers
 *   who are already there, not for our stale copy of it.
 * - run at boot, from the title card. Presence would then claim we are
 *   standing in the square while the main menu is up, and a teammate's hub
 *   would draw a ghost for a player who is not in the game yet. The rejoin
 *   runs on hub entry, where every location it reports is true.
 */
@Injectable({ providedIn: 'root' })
export class PartyRejoinService {
    private readonly session = inject(PartySessionService);
    private readonly run = inject(DungeonRunService);

    private readonly _status = signal<RejoinStatus>('idle');
    private readonly _code = signal<string | null>(null);
    private readonly _attempt = signal(0);
    /** Dismissed by the player — the banner stays gone until the next attempt. */
    private readonly _dismissed = signal(false);

    readonly status = this._status.asReadonly();
    readonly code = this._code.asReadonly();
    readonly attempt = this._attempt.asReadonly();
    readonly attemptLimit = BALANCE.partyRejoinBackoffMs.length + 1;
    /** Is the banner worth drawing at all? */
    readonly notifying = computed(() => this._status() !== 'idle' && !this._dismissed());

    private peerWaitTimer: ReturnType<typeof setTimeout> | null = null;
    private whereWaitTimer: ReturnType<typeof setTimeout> | null = null;
    private attempted = false;
    private followed = false;
    /** The world half of the rejoin runs once per session, like the party half. */
    private worldAttempted = false;
    /** This rejoin reopened a remembered world — so a dungeon answer puts it away. */
    private worldRejoined = false;
    /** Invalidates every timer and async continuation owned by an old cycle. */
    private cycle = 0;
    /** The room this attempt opened. Same-code replacement rooms differ here. */
    private activeSessionEpoch: number | null = null;
    private opening = false;
    /** One follow question in flight; its answers land here. */
    private following: ((run: RunStartPayload | null) => void) | null = null;
    /** Work parked until the rejoin stops being in-flight. */
    private onSettled: (() => void) | null = null;

    constructor() {
        this.session.onWhereRequest = peerId => this.answerWhereabouts(peerId);
        this.session.onWhereabouts = (payload, peerId) => this.receiveWhereabouts(payload, peerId);

        // Refused as full. Checked before anything else here: the session has
        // already left, which the check below would otherwise read as a
        // superseded attempt and report as nothing at all.
        effect(() => {
            const refused = this.session.refusedFull();
            const status = this._status();
            if (refused === null || refused !== this._code()) return;
            if (status !== 'rejoining' && status !== 'retrying' && status !== 'rejoined') return;
            this.cycle += 1;
            this.clearPeerWait();
            this.activeSessionEpoch = null;
            this.finishFollow(null);
            this.settle('full');
        });

        // An activated Trystero peer is the proof. Presence normally follows,
        // but it is an application message and must not be the only thing
        // standing between a live host and the "nobody is there" verdict.
        effect(() => {
            if (this._status() !== 'rejoining') return;
            if (this.session.refusedFull() === this._code()) return;
            if (this.opening) return;
            if (!this.ownsActiveAttempt()) {
                this.abandonSupersededAttempt();
                return;
            }
            if (!this.session.hasLivePeers()) return;
            this.settle('rejoined');
        });
    }

    /**
     * Try the remembered party, once per session. Safe to call on every hub
     * entry — a second call is a no-op, and so is a call made while a party
     * is already active (nothing to restore).
     */
    attemptRejoin(): void {
        this.rejoinWorld();
        if (this.attempted || this.session.isActive()) return;
        this.attempted = true;
        const remembered = recallParty();
        if (!remembered) return;

        this._code.set(remembered.code);
        this._dismissed.set(false);
        this._status.set('rejoining');
        mplog('host', `rejoining party ${remembered.code}…`);
        const cycle = ++this.cycle;
        void this.openAttempt(remembered, cycle, 1);
    }

    /**
     * The player changed their mind (or refreshed in order to leave). Leaves
     * the room AND forgets the code — an auto-rejoin you cannot get out of
     * is worse than no auto-rejoin.
     */
    cancel(): void {
        this.cycle += 1;
        this.clearPeerWait();
        this.activeSessionEpoch = null;
        this.onSettled = null;
        this.finishFollow(null);
        void this.session.leaveParty();
        this._status.set('idle');
        this._code.set(null);
        this._attempt.set(0);
    }

    /** Hide the banner without leaving the party. */
    dismiss(): void {
        this._dismissed.set(true);
    }

    /**
     * Ask the party WE just rejoined where they are, and hand back the run to
     * follow (or `null` for "nowhere — stay in the hub").
     *
     * One-shot, and only after a successful rejoin. That gate is the whole
     * safety of it: the hub runs this on entry, and entering the hub is also
     * what happens at the END of an expedition — without the latch, walking
     * home from a floor your teammates are still on would ask the question
     * and march you straight back down.
     *
     * Asked fresh rather than cached from the handshake: a player who sat on
     * the title card is a party that may have descended two floors since.
     */
    followRejoinedParty(follow: (run: RunStartPayload | null) => void): void {
        if (this.followed) return;
        if (
            this._status() === 'idle' ||
            this._status() === 'empty' ||
            this._status() === 'offline'
        ) {
            return;
        }
        this.followed = true;
        this.whenSettled(() => {
            if (this._status() !== 'rejoined') {
                follow(null);
                return;
            }
            this.following = follow;
            this.session.requestWhereabouts();
            this.whereWaitTimer = setTimeout(() => {
                // Nobody claimed a run. That is the hub answer — and it is
                // also what a party that has already come home looks like.
                this.finishFollow(null);
            }, BALANCE.partyWhereaboutsWaitMs);
        });
    }

    // ─── internals ───

    /**
     * Reopen the remembered world, before the party (§7a.6). Synchronous:
     * `joinWorld` has opened the room by the time the party attempt starts.
     * Nothing remembered, or a world already held, and this touches nothing.
     */
    private rejoinWorld(): void {
        if (this.worldAttempted) return;
        this.worldAttempted = true;
        const remembered = recallWorld();
        if (!remembered || this.session.inWorld()) return;
        mplog('host', `rejoining world ${remembered.id}…`);
        this.worldRejoined = this.session.joinWorld(remembered.id);
    }

    /** Our own answer to somebody else's "where is the party?". */
    private answerWhereabouts(toPeerId: string): void {
        const here = this.session.localWhereabouts();
        const run = this.run.describeForParty(here.floor);
        mplog(
            'host',
            `whereReq from ${sid(toPeerId)} → ${here.location}`,
            run ? `${run.dungeonId} B${run.floor ?? 1}F` : '',
        );
        this.session.sendWhereabouts(
            run ? { location: here.location, run } : { location: here.location },
            toPeerId,
        );
    }

    private receiveWhereabouts(payload: PartyWhereabouts, fromPeerId: string): void {
        if (!this.following) return;
        // A hub answer does not end the question: a party can be split
        // across the square and a floor, and the floor is where the run is.
        // So only a dungeon answer resolves early; everything else waits the
        // window out and lands on the hub by default.
        if (!payload.run) return;
        mplog('host', `following ${sid(fromPeerId)} into ${payload.run.dungeonId}`);
        if (this.worldRejoined) this.session.holdWorldAway(payload.run.dungeonId);
        this.finishFollow(payload.run);
    }

    private finishFollow(run: RunStartPayload | null): void {
        if (this.whereWaitTimer) clearTimeout(this.whereWaitTimer);
        this.whereWaitTimer = null;
        const follow = this.following;
        this.following = null;
        follow?.(run);
    }

    /** Run `fn` now unless a rejoin is still in flight, in which case: after. */
    private whenSettled(fn: () => void): void {
        if (this._status() === 'rejoining') {
            this.onSettled = fn;
            return;
        }
        fn();
    }

    private settle(status: RejoinStatus): void {
        this.clearPeerWait();
        this._status.set(status);
        if (status === 'rejoined') mplog('host', `rejoined party ${this._code() ?? ''}`);
        const settled = this.onSettled;
        this.onSettled = null;
        settled?.();
    }

    /** Open one bounded discovery/ICE attempt for the remembered room. */
    private async openAttempt(
        remembered: RememberedParty,
        cycle: number,
        attempt: number,
        expectedIdleEpoch?: number,
    ): Promise<void> {
        if (cycle !== this.cycle) return;
        if (
            expectedIdleEpoch !== undefined &&
            (this.session.connectionEpoch() !== expectedIdleEpoch || this.session.isActive())
        ) {
            this.abandonSupersededAttempt();
            return;
        }
        this.opening = true;
        this._attempt.set(attempt);
        this._status.set('rejoining');
        const joined = await this.session.joinParty(remembered.code);
        this.opening = false;
        if (cycle !== this.cycle) return;
        if (!joined) {
            // Signaling is unreachable. The code is not what is broken, so
            // put it back at its original timestamp: offline boots cannot
            // keep a dead code alive forever.
            restoreParty(remembered);
            this.activeSessionEpoch = null;
            this.settle('offline');
            return;
        }

        this.activeSessionEpoch = this.session.connectionEpoch();
        if (this.session.hasLivePeers()) {
            this.settle('rejoined');
            return;
        }
        this.peerWaitTimer = setTimeout(
            () => void this.attemptTimedOut(remembered, cycle, attempt),
            BALANCE.partyRejoinPeerWaitMs,
        );
    }

    private async attemptTimedOut(
        remembered: RememberedParty,
        cycle: number,
        attempt: number,
    ): Promise<void> {
        if (cycle !== this.cycle || !this.ownsActiveAttempt()) return;
        if (this.session.hasLivePeers()) {
            this.settle('rejoined');
            return;
        }

        const closingEpoch = this.session.connectionEpoch() + 1;
        this.activeSessionEpoch = null;
        this.clearPeerWait();
        await this.session.leaveParty();
        if (cycle !== this.cycle) return;
        // A dialog may have opened another room while Trystero's asynchronous
        // goodbye was draining. That room belongs to the player, not this
        // timer, even when it uses the same code.
        if (this.session.connectionEpoch() !== closingEpoch || this.session.isActive()) {
            this.abandonSupersededAttempt();
            return;
        }

        const delay = BALANCE.partyRejoinBackoffMs[attempt - 1];
        if (delay === undefined) {
            forgetParty();
            this.settle('empty');
            return;
        }

        restoreParty(remembered);
        this._status.set('retrying');
        this.peerWaitTimer = setTimeout(
            () => void this.openAttempt(remembered, cycle, attempt + 1, closingEpoch),
            delay,
        );
    }

    private ownsActiveAttempt(): boolean {
        return (
            this.activeSessionEpoch !== null &&
            this.session.connectionEpoch() === this.activeSessionEpoch &&
            this.session.shareCode() === this._code()
        );
    }

    private abandonSupersededAttempt(): void {
        this.cycle += 1;
        this.activeSessionEpoch = null;
        this.settle('idle');
        this._code.set(null);
        this._attempt.set(0);
    }

    private clearPeerWait(): void {
        if (this.peerWaitTimer) clearTimeout(this.peerWaitTimer);
        this.peerWaitTimer = null;
    }
}
