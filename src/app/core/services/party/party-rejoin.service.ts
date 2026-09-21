import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { mplog, sid } from '../../../shared/lib/multiplayer/mp-debug';
import type { PartyWhereabouts, RunStartPayload } from '../../../shared/lib/multiplayer/protocol';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { PartySessionService } from './party-session.service';
import { forgetParty, recallParty, restoreParty } from './remembered-party';

/**
 * What the rejoin is doing, for the banner (and for e2e).
 *
 * `rejoining` is the only state with a cancel on it: an automatic,
 * irreversible re-entry would trap a player who refreshed in order to LEAVE.
 * `empty` is the room that nobody was in; `offline` is signaling itself
 * being unreachable, which is not the code's fault and does not clear it.
 */
export type RejoinStatus = 'idle' | 'rejoining' | 'rejoined' | 'empty' | 'offline';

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
 *    leaves the player sitting alone believing they reconnected. So "nobody
 *    within `partyRejoinPeerWaitMs`" is a failure — the code is cleared and
 *    the banner says so rather than pretending.
 * 2. **Answer other people's rejoins.** Every client answers `whereReq` with
 *    its own location and, if it is in a run, the payload needed to build
 *    that run. This is the half that makes somebody ELSE's refresh work, so
 *    it is wired unconditionally and lives here rather than in a scene — a
 *    question that lands between two scenes must still be answered.
 * 3. **Follow the party.** `followRejoinedParty` asks where they are and
 *    hands the caller the run to follow. Hub → stay, dungeon →
 *    `followPartyRun`, which is the same path a live `runStart` takes.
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
    /** Dismissed by the player — the banner stays gone until the next attempt. */
    private readonly _dismissed = signal(false);

    readonly status = this._status.asReadonly();
    readonly code = this._code.asReadonly();
    /** Is the banner worth drawing at all? */
    readonly notifying = computed(() => this._status() !== 'idle' && !this._dismissed());

    private peerWaitTimer: ReturnType<typeof setTimeout> | null = null;
    private whereWaitTimer: ReturnType<typeof setTimeout> | null = null;
    private attempted = false;
    private followed = false;
    /** One follow question in flight; its answers land here. */
    private following: ((run: RunStartPayload | null) => void) | null = null;
    /** Work parked until the rejoin stops being in-flight. */
    private onSettled: (() => void) | null = null;

    constructor() {
        this.session.onWhereRequest = peerId => this.answerWhereabouts(peerId);
        this.session.onWhereabouts = (payload, peerId) => this.receiveWhereabouts(payload, peerId);

        // The room proving itself alive: presence from any peer is the
        // strongest evidence there is — a peer both connected AND talking,
        // which is exactly what the follow-up question needs anyway.
        effect(() => {
            if (this.session.peers().length === 0) return;
            if (this._status() !== 'rejoining') return;
            this.settle('rejoined');
        });
    }

    /**
     * Try the remembered party, once per session. Safe to call on every hub
     * entry — a second call is a no-op, and so is a call made while a party
     * is already active (nothing to restore).
     */
    attemptRejoin(): void {
        if (this.attempted || this.session.isActive()) return;
        this.attempted = true;
        const remembered = recallParty();
        if (!remembered) return;

        this._code.set(remembered.code);
        this._dismissed.set(false);
        if (!this.session.joinParty(remembered.code)) {
            // Signaling is unreachable. The code is not what is broken, so
            // put it back for the next boot — `joinParty` cleared it on its
            // way through `leaveParty`, at its original timestamp so a run
            // of offline boots cannot keep a dead code alive forever.
            restoreParty(remembered);
            this._status.set('offline');
            return;
        }
        this._status.set('rejoining');
        mplog('host', `rejoining party ${remembered.code}…`);
        this.peerWaitTimer = setTimeout(() => this.giveUp(), BALANCE.partyRejoinPeerWaitMs);
    }

    /**
     * The player changed their mind (or refreshed in order to leave). Leaves
     * the room AND forgets the code — an auto-rejoin you cannot get out of
     * is worse than no auto-rejoin.
     */
    cancel(): void {
        this.clearPeerWait();
        this.onSettled = null;
        this.finishFollow(null);
        this.session.leaveParty();
        this._status.set('idle');
        this._code.set(null);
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
        if (this._status() === 'idle' || this._status() === 'empty' || this._status() === 'offline') {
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

    /**
     * The room had nobody in it. Leave (which forgets the code) and SAY so —
     * the alternative is a player alone in a room they believe is their
     * party, which is the failure mode this whole service exists to avoid.
     */
    private giveUp(): void {
        if (this._status() !== 'rejoining') return;
        this.session.leaveParty();
        forgetParty();
        this.settle('empty');
    }

    private clearPeerWait(): void {
        if (this.peerWaitTimer) clearTimeout(this.peerWaitTimer);
        this.peerWaitTimer = null;
    }
}
