import { DOCUMENT, DestroyRef, Injectable, computed, effect, inject, signal, Injector } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { mplog, sid } from '../lib/mp-debug';
import type { PartyWhereabouts, RunStartPayload } from '../lib/protocol';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { MpEventLogService, type PartyLinkLost } from './mp-event-log.service';
import { PartySessionService, RELAY_SOCKETS } from './party-session.service';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { TurnCredentialsService } from './turn-credentials.service';
import type { RememberedParty } from '../../../shared/lib/net/remembered-party';
import { forgetParty, recallParty, restoreParty } from '../../../shared/lib/net/remembered-party';
import { recallWorld } from '../../../shared/lib/net/remembered-world';
import { normalizeShareCode } from '../../../shared/lib/net/share-code';

/**
 * What the rejoin is doing, for the banner (and for e2e).
 *
 * `rejoining` is the cancellable in-flight state: an automatic, irreversible
 * re-entry would trap a player who refreshed to LEAVE. `empty` means no peer
 * was reachable inside the window (not proof that nobody exists), so the
 * code is kept for Try again until Dismiss or the TTL; `offline` is signaling
 * that failed: the room did not open, or no relay delivered anything for it
 * the whole window (`no-signaling`). That is not the code's fault and does
 * not clear it either. `full` means the party filled our seat while we were away
 * (`MAX_PEERS`): the session was refused and has left, and the code is
 * forgotten with it.
 */
export type RejoinStatus = 'idle' | 'rejoining' | 'rejoined' | 'empty' | 'offline' | 'full';

/**
 * Reload → back in the party (owner, 2026-09-21).
 *
 * Before this, a refresh was a permanent exit: `selfId` is regenerated per
 * page load and the share code lived only in a signal, so the player had to
 * ask a friend to read the code out again while the run continued without
 * them.
 *
 * Four jobs:
 *
 * 1. **Try the remembered room.** `attemptRejoin` joins the code stored by
 *    `PartySessionService.joinParty`, and then has to PROVE the room is
 *    alive. Trystero rooms are ad-hoc: joining an empty room succeeds and
 *    leaves the player sitting alone believing they reconnected. It holds
 *    ONE room for `partyRejoinWindowMs` and settles on the first live link
 *    (doc 52 §3.2 cause 2). It never leaves and rejoins inside the window:
 *    this page's `selfId` would announce itself again to a peer that may
 *    still hold its half-finished offer. A window that closes empty leaves
 *    the room but keeps the code, and the banner's Try again opens another.
 * 2. **Answer other people's rejoins.** Every client answers `whereReq` with
 *    its own location and, if it is in a run, the payload needed to build
 *    that run. This is the half that makes somebody ELSE's refresh work, so
 *    it is wired unconditionally and lives here rather than in a scene — a
 *    question that lands between two scenes must still be answered.
 * 3. **Follow the party.** `followRejoinedParty` asks where they are and
 *    hands the caller the run to follow. Hub → stay, dungeon →
 *    `followPartyRun`, which is the same path a live `runStart` takes.
 *    The same question, without the rejoin and its once-per-session latch,
 *    is `locatePartyRun`: the gate's Join asks it of the party it is in
 *    (doc 50 §7a.5), and every answer reaches both.
 * 4. **Look after the page's lifecycle** (doc 52 §3.2 causes 3-4). On
 *    `pagehide` it says goodbye to the room so a teammate does not keep a
 *    ghost of this page's id, while keeping the code for the reload; a
 *    page restored from the back/forward cache rejoins. A relay socket the
 *    OS closed in the background is Trystero's own to bring back: since 0.27
 *    it reconnects every closed one as the page becomes visible.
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
    private readonly consent = inject(OnlineConsentService);
    private readonly run = inject(DungeonRunService);
    private readonly document = inject(DOCUMENT);
    private readonly relaySockets = inject(RELAY_SOCKETS);
    /** Every status and follow outcome, the page lifecycle and the relay sockets around them (doc 52 §4). */
    private readonly eventLog = inject(MpEventLogService);
    private readonly turnCredentials = inject(TurnCredentialsService);

    private readonly _status = signal<RejoinStatus>('idle');
    private readonly _code = signal<string | null>(null);
    /** Dismissed by the player — the banner stays gone until the next attempt. */
    private readonly _dismissed = signal(false);
    /** The window was opened by a lost link (`linkLost`), not a reload: the banner says so. */
    private readonly _lostLink = signal(false);
    readonly lostLink = this._lostLink.asReadonly();

    readonly status = this._status.asReadonly();
    readonly code = this._code.asReadonly();
    /** How long one window waits for a teammate, for the banner's wording. */
    readonly windowMs = BALANCE.partyRejoinWindowMs;
    /** Is the banner worth drawing at all? */
    readonly notifying = computed(() => this._status() !== 'idle' && !this._dismissed());
    /** A settled window the player can open again (the banner's Try again). */
    readonly canTryAgain = computed(() => this._status() === 'empty' || this._status() === 'offline');
    /** The attempt whose "cannot reach" notice the player put away (`dismissUnreachable`). */
    private readonly unreachableDismissed = signal<number | null>(null);
    /**
     * A party room is open and no signaling relay delivers anything for it
     * (`no-signaling`), whoever opened it: the party dialog, since closed, or
     * an accepted invite, which has no screen of its own. The banner says so
     * and offers Try again. Not during a rejoin, whose own line says it, and
     * not in a dungeon, where reopening a room is not the player's to want.
     */
    readonly unreachable = computed(() =>
        this.session.isActive() &&
        this.session.joinUnanswered() === 'no-signaling' &&
        !this.session.hasLivePeers() &&
        this._status() !== 'rejoining' &&
        !this.run.isActive() &&
        this.unreachableDismissed() !== this.session.connectionAttemptsRecorded());
    /** The window that is open has heard from no relay either. */
    readonly rejoinUnreachable = computed(() =>
        this._status() === 'rejoining' && this.session.joinUnanswered() === 'no-signaling');
    /**
     * A follow answer is still owed: the caller of `followRejoinedParty` has
     * not heard yet, and could still be told to go underground (doc 52 §3.3
     * cause 1). The square's entry flow holds the Expedition Board on this —
     * the board lists the player's own co-op quicksave, and Resume there
     * solo-launches the very run the party is about to pull them back into.
     * False whenever no answer can come: no rejoin, a window that already
     * failed, a follow already given.
     */
    private readonly _followPending = signal(false);
    readonly followPending = this._followPending.asReadonly();
    private followWaiters: (() => void)[] = [];

    private windowTimer: ReturnType<typeof setTimeout> | null = null;
    /** When the current window opened: the hard cap (`partyRejoinWindowCapMs`) runs from here. */
    private windowOpenedAt: number | null = null;
    private whereWaitTimer: ReturnType<typeof setTimeout> | null = null;
    private whereResendTimer: ReturnType<typeof setInterval> | null = null;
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
    /**
     * The link was lost while OUR page slept, so the teammates' window opened
     * long before ours and may be over. Theirs is then the Try again that
     * counts, and it has to find us here: the room stays open when our own
     * window runs out, as it did before this page was told anything.
     */
    private readonly _staysInRoom = signal(false);
    readonly staysInRoom = this._staysInRoom.asReadonly();
    /**
     * A join is in flight. A signal, not a flag: the live-link effect below
     * returns early on it, and has to run again when it clears, or a peer
     * that connected mid-join would wait out the whole window.
     */
    private readonly opening = signal(false);
    /** The caller's follow, kept so a window opened by Try again can answer it too. */
    private followCallback: ((run: RunStartPayload | null) => void) | null = null;
    /** One follow question in flight; its answers land here. */
    private following: ((run: RunStartPayload | null) => void) | null = null;
    /**
     * Every `locatePartyRun` still waiting. Each hears every answer, beside
     * the rejoin follow, and none of them takes an answer from another.
     */
    private readonly locates = new Set<(payload: PartyWhereabouts, fromPeerId: string) => void>();
    /** Work parked until the rejoin stops being in-flight. */
    private onSettled: (() => void) | null = null;
    /** `pagehide` said goodbye to a party, so a back/forward-cache restore rejoins it. */
    private rejoinOnPageshow = false;

    private started = false;
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);

    /**
     * Start listening. Idempotent. The game host calls it once at boot
     * (`PhaserGameComponent`): building this service arms nothing.
     */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.session.onWhereRequest = peerId => this.answerWhereabouts(peerId);
        this.session.onWhereabouts = (payload, peerId) => this.receiveWhereabouts(payload, peerId);
        this.eventLog.onLinkLost = lost => this.linkLost(lost);
        this.destroyRef.onDestroy(() => { this.eventLog.onLinkLost = undefined; });
        this.watchPageLifecycle();
        // Built at boot, so a remembered party is known well before the hub
        // entry that rejoins it: the TURN set is fetched in that gap, and the
        // join's pooled offers are built with a relay (#1406 audit §3.4).
        if (recallParty()) this.turnCredentials.prefetch();

        // Refused as full. Checked before anything else here: the session has
        // already left, which the check below would otherwise read as a
        // superseded attempt and report as nothing at all.
        effect(() => {
            const refused = this.session.refusedFull();
            const status = this._status();
            if (refused === null || refused !== this._code()) return;
            if (!this.waitingInRoom(status) && status !== 'rejoined') return;
            this.cycle += 1;
            this.clearWindow();
            this.activeSessionEpoch = null;
            this.finishFollow(null);
            this.settle('full');
        }, { injector: this.injector });

        // An activated Trystero peer is the proof. Presence normally follows,
        // but it is an application message and must not be the only thing
        // standing between a live host and the "nobody is there" verdict.
        effect(() => {
            if (!this.waitingInRoom(this._status())) return;
            if (this.session.refusedFull() === this._code()) return;
            if (this.opening()) return;
            if (!this.ownsActiveAttempt()) {
                this.abandonSupersededAttempt();
                return;
            }
            if (!this.session.hasLivePeers()) return;
            this.settle('rejoined');
        }, { injector: this.injector });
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
        this.openWindow(remembered, 'quiet');
    }

    /**
     * One more window for the same code, after `empty` or `offline`. The TTL
     * still bounds it: a code that aged out while the banner waited is
     * forgotten rather than tried, and so is one the player has since
     * replaced with a party of their own.
     */
    tryAgain(): void {
        if (!this.canTryAgain()) return;
        const remembered = recallParty();
        if (remembered && this.staysInRoom() && this.ownsActiveAttempt()) {
            this.holdRoom(remembered);
            return;
        }
        if (!remembered || remembered.code !== this._code() || this.session.isActive()) {
            mplog('host', `try again: party ${this._code() ?? ''} is no longer the one to try`);
            this.abandonSupersededAttempt();
            return;
        }
        this.openWindow(remembered, 'ask');
        // The first window's follow already heard "nowhere". This window can
        // still find the party underground, so the caller hears once more.
        if (this.followCallback && !this.following) {
            this._followPending.set(true);
            this.whenSettled(() => this.askWhereabouts());
        }
    }

    /**
     * The player changed their mind (or refreshed in order to leave). Leaves
     * the room AND forgets the code — an auto-rejoin you cannot get out of
     * is worse than no auto-rejoin.
     */
    cancel(): void {
        this.cycle += 1;
        this.clearWindow();
        this.activeSessionEpoch = null;
        this.onSettled = null;
        this.finishFollow(null);
        // A follow parked behind the window was just dropped with it, and
        // will never be asked: nothing is owed any more.
        this.releaseFollowWaiters();
        void this.session.leaveParty();
        this.setStatus('idle');
        this._code.set(null);
    }

    /**
     * Hide the banner. After `empty` this also forgets the code: Try again
     * was the offer, and declining it is the player saying they are done.
     * Every other state keeps whatever the room is doing, and so does a room
     * we stay in (`staysInRoom`): the party dialog is where it is left.
     */
    dismiss(): void {
        this._dismissed.set(true);
        if (this._status() === 'empty' && !this.staysInRoom() && recallParty()?.code === this._code()) forgetParty();
    }

    /** Try again on a room no relay delivers for: the same room, opened afresh. The player's press, so the gate asks. */
    async reopenUnreachable(): Promise<void> {
        if (!this.unreachable()) return;
        if (!this.consent.allowedNow() && !(await this.consent.gate())) return;
        if (this.unreachable()) await this.session.reopenParty();
    }

    /** Put that notice away until another room is opened. The room stays open and keeps trying. */
    dismissUnreachable(): void {
        this.unreachableDismissed.set(this.session.connectionAttemptsRecorded());
    }

    /**
     * Ask the party WE just rejoined where they are, and hand back the run to
     * follow (or `null` for "nowhere — stay in the hub").
     *
     * One-shot, and only after a successful rejoin. That gate is the whole
     * safety of it: the hub runs this on entry, and entering the hub is also
     * what happens at the END of an expedition — without the latch, walking
     * home from a floor your teammates are still on would ask the question
     * and march you straight back down. The one exception is a window the
     * player opened with Try again, which asks again when it succeeds. A link
     * lost in play and found again asks nothing: that page never lost its place.
     *
     * Asked fresh rather than cached from the handshake: a player who sat on
     * the title card is a party that may have descended two floors since.
     * Re-asked every `partyWhereaboutsRetryMs` inside the wait, because the
     * first question goes out the moment OUR end of the link is up, which
     * can be before the far end's is.
     */
    followRejoinedParty(follow: (run: RunStartPayload | null) => void): void {
        if (this.followed || this._lostLink()) return;
        if (
            this._status() === 'idle' ||
            this._status() === 'empty' ||
            this._status() === 'offline'
        ) {
            return;
        }
        this.followed = true;
        this.followCallback = follow;
        this._followPending.set(true);
        this.whenSettled(() => this.askWhereabouts());
    }

    /**
     * The caller could not follow the run it was handed (`reason` a short
     * kebab-case word: `sos`, `stayed`, `run-active` …). Logged as the
     * rejoin's outcome, since it is where the player ended up.
     */
    noteFollowBlocked(reason: string): void {
        this.eventLog.rejoin(`follow blocked:${reason}`);
    }

    /**
     * Resolves once no follow answer is owed: at once when none is, else
     * right after the `followRejoinedParty` callback has run (so whatever it
     * started is already under way), or when the player cancelled the rejoin
     * that would have given it.
     */
    whenFollowSettled(): Promise<void> {
        if (!this._followPending()) return Promise.resolve();
        return new Promise(resolve => this.followWaiters.push(resolve));
    }

    /**
     * "Where is the party's run?", asked of the party this session is in now
     * (doc 50 §7a.5, the gate's Join). Resolves with the first answer that
     * carries a run, and with `dungeonId` given only a run in that dungeon:
     * a party can be split across two runs. `null` when nobody claims one
     * inside `partyWhereaboutsWaitMs`.
     *
     * Unlike `followRejoinedParty` it needs no rejoin and has no latch: it
     * can be asked any number of times, by any number of callers at once,
     * and a rejoin follow in flight hears the same answers. It never moves
     * the player or the world; what to do with the run is the caller's.
     *
     * `null` at once with no party, or no live peer to answer (the question
     * would reach nobody), and `null` as soon as the party it was asked of
     * is left or replaced (the session epoch, as `ownsActiveAttempt` reads
     * it), checked on every answer and every re-ask.
     */
    locatePartyRun(dungeonId?: string): Promise<RunStartPayload | null> {
        if (!this.session.isActive() || !this.session.hasLivePeers()) {
            this.logLocate('no party');
            return Promise.resolve(null);
        }
        const epoch = this.session.connectionEpoch();
        const code = this.session.shareCode();
        const sameParty = (): boolean =>
            this.session.connectionEpoch() === epoch && this.session.shareCode() === code;
        return new Promise(resolve => {
            let wait: ReturnType<typeof setTimeout> | null = null;
            let resend: ReturnType<typeof setInterval> | null = null;
            const finish = (run: RunStartPayload | null, outcome: string): void => {
                if (wait) clearTimeout(wait);
                if (resend) clearInterval(resend);
                this.locates.delete(hear);
                this.logLocate(outcome);
                resolve(run);
            };
            const hear = (payload: PartyWhereabouts, fromPeerId: string): void => {
                if (!sameParty()) {
                    finish(null, 'no party:left');
                    return;
                }
                const run = payload.run;
                if (!run) return;
                if (dungeonId !== undefined && run.dungeonId !== dungeonId) return;
                mplog('host', `located ${sid(fromPeerId)} in ${run.dungeonId}`);
                finish(run, `found ${run.dungeonId}`);
            };
            this.locates.add(hear);
            this.session.requestWhereabouts();
            // Armed before the resend, as `askWhereabouts` does: when the two
            // land on one tick the question is over and nothing is re-asked.
            wait = setTimeout(
                () => finish(null, sameParty() ? 'nothing' : 'no party:left'),
                BALANCE.partyWhereaboutsWaitMs,
            );
            resend = setInterval(() => {
                if (!sameParty()) {
                    finish(null, 'no party:left');
                    return;
                }
                this.session.requestWhereabouts();
            }, BALANCE.partyWhereaboutsRetryMs);
        });
    }

    /**
     * Is a teammate in THIS run (its dungeon and seed)? Asked by a member who
     * takes their own parked copy of it up again (`ParkedRunParty`), so two
     * members who resume the same run come back as one party under one run id.
     *
     * Without `ownRunId`, the first answer that names the run ends it. With
     * it, our own start has just gone out, and a teammate's may have crossed
     * it: every live peer is heard, and only a run whose id sorts before ours
     * counts, the lowest of them. Both sides read the same two ids, so exactly
     * one of them gives way.
     *
     * Every member answers at once, in a run or not, so this is over in one
     * round trip; `BALANCE.partyResumeAskMs` bounds one who never does.
     * `null` for nobody, no live peer, or a party left meanwhile.
     */
    partyInRun(own: Pick<RunStartPayload, 'dungeonId' | 'runSeed'>, ownRunId?: string): Promise<RunStartPayload | null> {
        if (!this.session.isActive() || this.session.livePeerIds().length === 0) return Promise.resolve(null);
        const epoch = this.session.connectionEpoch();
        return new Promise(resolve => {
            let found: RunStartPayload | null = null;
            const answered = new Set<string>();
            const finish = (): void => {
                clearTimeout(wait);
                clearInterval(resend);
                this.locates.delete(hear);
                const run = this.session.connectionEpoch() === epoch ? found : null;
                this.logLocate(run ? `resumed ${run.dungeonId}` : 'resumed by nobody');
                resolve(run);
            };
            const finishWhenAllHeard = (): boolean => {
                const over = this.session.connectionEpoch() !== epoch
                    || this.session.livePeerIds().every(id => answered.has(id));
                if (over) finish();
                return over;
            };
            const hear = ({ run }: PartyWhereabouts, fromPeerId: string): void => {
                answered.add(fromPeerId);
                if (run && run.dungeonId === own.dungeonId && run.runSeed === own.runSeed) {
                    if (ownRunId === undefined) {
                        found = run;
                        return finish();
                    }
                    if (run.runId !== undefined && run.runId < (found?.runId ?? ownRunId)) found = run;
                }
                finishWhenAllHeard();
            };
            this.locates.add(hear);
            const wait = setTimeout(finish, BALANCE.partyResumeAskMs);
            // A peer that left meanwhile is waited for no longer.
            const resend = setInterval(() => {
                if (!finishWhenAllHeard()) this.session.requestWhereabouts();
            }, BALANCE.partyWhereaboutsRetryMs);
            this.session.requestWhereabouts();
        });
    }

    // ─── internals ───

    /**
     * A party link was lost to the network (`ice-disconnected`,
     * `ice-failed`, `stalled`, `unbound`: anything but a teammate leaving)
     * and nobody else is linked. That is the reload's problem without the
     * reload, so it takes the same path: hold the room we are still in for
     * `partyRejoinWindowMs`, settle `rejoined` on the first live link, and
     * otherwise leave it as `empty` with Try again on the banner.
     *
     * The room is HELD, not rejoined. Trystero keeps announcing in it, and the
     * teammate's page, which saw the same drop, holds its own; the two pair
     * again over signaling. Leaving and rejoining here would announce a page
     * the far side may still hold a half-finished offer for (see
     * `joinForWindow`). A drop with teammates still linked keeps the party
     * playing, as before. Either way the lost link is re-paired with a relay
     * allowed (`repairWithRelay`).
     *
     * When it was our own page that slept, the window ends the same on the
     * banner, but the room is kept (`staysInRoom`).
     */
    private linkLost(lost: PartyLinkLost): void {
        if (!this.session.isActive()) return;
        this.repairWithRelay(lost);
        if (lost.peersLeft > 0) return;
        const status = this._status();
        if (status === 'rejoining' || status === 'full') return;
        const remembered = recallParty();
        const code = this.session.shareCode();
        if (!remembered || code === null || remembered.code !== normalizeShareCode(code)) return;
        this._staysInRoom.set(lost.slept === true);
        mplog('host', `link lost (${lost.cause}${this.staysInRoom() ? ', our page slept' : ''}): holding party ${remembered.code}…`);
        this.holdRoom(remembered);
    }

    /** One window in the room we are still in, for a lost link. */
    private holdRoom(remembered: RememberedParty): void {
        this._code.set(remembered.code);
        this._dismissed.set(false);
        this._lostLink.set(true);
        this.setStatus('rejoining');
        const cycle = ++this.cycle;
        this.activeSessionEpoch = this.session.connectionEpoch();
        this.clearWindow();
        this.windowOpenedAt = Date.now();
        this.windowTimer = setTimeout(
            () => this.windowClosed(remembered, cycle),
            BALANCE.partyRejoinWindowMs,
        );
    }

    /**
     * The re-pair of a lost link, with a relay allowed (doc 49 §7.2 item 5).
     * The link's ICE restart, if one was tried, did not hold it
     * (`peer-link-upkeep.ts`), so it is paired afresh over signaling: by
     * Trystero, which re-announces in the room as soon as it lets the link
     * go, and by the far page, which saw the same drop. That pairing may end
     * on a relay only if the room's TURN set is one the relay still takes,
     * so the set is confirmed (`TurnCredentialsService.ensureFresh`) and a
     * fresh one reaches the room's next offers and answers. Whatever teammates
     * are still linked, so it runs before the window below is decided on;
     * the 2026-12-19 read found most drops that never came back were on
     * direct routes (doc 49 §7.6.4 (c)).
     */
    private repairWithRelay(lost: PartyLinkLost): void {
        void this.turnCredentials.ensureFresh().then(turn => {
            this.eventLog.system('party', 're-pair', { detail: `${lost.cause} restart=${lost.restart} turn=${turn}` });
        });
    }

    /**
     * Open ONE room for the remembered code and wait for somebody in it.
     *
     * The online-play gate (`OnlineConsentService`) comes first. The rejoin a
     * reload starts by itself asks nothing (`quiet`): an account whose
     * notice is not accepted (it changed since), or that is banned, is simply
     * not rejoined, and the party dialog's Join asks. Try again is the
     * player's own press, so it asks (`ask`).
     */
    private openWindow(remembered: RememberedParty, consent: 'ask' | 'quiet'): void {
        this._staysInRoom.set(false);
        this._code.set(remembered.code);
        this._dismissed.set(false);
        this.setStatus('rejoining');
        this.eventLog.relaySockets(this.relaySockets);
        mplog('host', `rejoining party ${remembered.code}…`);
        const cycle = ++this.cycle;
        void this.joinForWindow(remembered, cycle, consent);
    }

    private async joinForWindow(remembered: RememberedParty, cycle: number, consent: 'ask' | 'quiet'): Promise<void> {
        this._lostLink.set(false);
        this.opening.set(true);
        if (!this.consent.allowedNow()) {
            const allowed = consent === 'ask' ? await this.consent.gate() : await this.consent.allowedWithoutAsking();
            if (cycle !== this.cycle) {
                this.opening.set(false);
                return;
            }
            if (!allowed) {
                // The code is kept: the party dialog can still join it.
                this.opening.set(false);
                mplog('host', `rejoin skipped: online play not allowed for party ${remembered.code}`);
                this.abandonSupersededAttempt();
                return;
            }
        }
        const joined = await this.session.joinParty(remembered.code);
        this.opening.set(false);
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
        this.windowOpenedAt = Date.now();
        this.windowTimer = setTimeout(
            () => this.windowClosed(remembered, cycle),
            BALANCE.partyRejoinWindowMs,
        );
    }

    /**
     * The window ran out with nobody in the room. Leave it, and put the code
     * back at its ORIGINAL timestamp — the join and the presence heartbeat
     * refreshed it, and a code nobody answered must not have its TTL
     * extended by the attempt itself.
     */
    private windowClosed(remembered: RememberedParty, cycle: number): void {
        this.windowTimer = null;
        if (cycle !== this.cycle) return;
        if (!this.ownsActiveAttempt()) {
            this.abandonSupersededAttempt();
            return;
        }
        if (this.session.hasLivePeers()) {
            this.settle('rejoined');
            return;
        }
        // A pairing still under way is never left a few seconds from done
        // (ticket 5337 follow-up: answers took 40 s in signaling, and the
        // 45 s window closed on each one just before it connected, which
        // forced one more reconnect). Extended a step at a time while it
        // progresses, and never past the hard cap from the window's start.
        const openFor = Date.now() - (this.windowOpenedAt ?? Date.now());
        const left = BALANCE.partyRejoinWindowCapMs - openFor;
        if (left > 0 && this.eventLog.pairingInProgress()) {
            const step = Math.min(BALANCE.partyRejoinExtendMs, left);
            this.eventLog.rejoin(`extend ${Math.round(step / 1000)}s (pairing in progress, open ${Math.round(openFor / 1000)}s)`);
            this.windowTimer = setTimeout(() => this.windowClosed(remembered, cycle), step);
            return;
        }
        const verdict = this.session.joinUnanswered() === 'no-signaling' ? 'offline' : 'empty';
        if (this.staysInRoom()) {
            this.settle(verdict);
            return;
        }
        this.activeSessionEpoch = null;
        // Settled BEFORE the leave, so nothing reads our own leave as a room
        // somebody else replaced this attempt with.
        this.settle(verdict);
        void this.session.leaveParty();
        restoreParty(remembered);
    }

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

    /** One follow question: asked now, re-asked on a timer, bounded by the wait. */
    private askWhereabouts(): void {
        const follow = this.followCallback;
        if (!follow) return;
        if (this._status() !== 'rejoined') {
            this.answerFollow(follow, null);
            return;
        }
        this.following = follow;
        this.session.requestWhereabouts();
        // The wait is armed before the resend, so when the two land on the
        // same tick the question is over and nothing is sent into it.
        this.whereWaitTimer = setTimeout(() => {
            // Nobody claimed a run. That is the hub answer — and it is
            // also what a party that has already come home looks like.
            this.finishFollow(null);
        }, BALANCE.partyWhereaboutsWaitMs);
        this.whereResendTimer = setInterval(() => {
            mplog('host', 'whereReq again — no dungeon answer yet');
            this.session.requestWhereabouts();
        }, BALANCE.partyWhereaboutsRetryMs);
    }

    /**
     * Our own answer to somebody else's "where is the party?". A Pit run in an
     * order the asker's game does not lay is not offered (doc 106 §5.3): it
     * would build other floors on our seed. One whose presence has not come
     * yet is not offered it either, and asks again (`partyWhereaboutsRetryMs`).
     *
     * Nor is a run still being put together in town: its jobs, its votes and
     * its shortcuts are agreed between `startRun` and the run start, so one
     * described in between sent a rejoiner in without them, and it missed the
     * run start that had them (2026-12-26, `rescue-shortcut-party.spec.ts`).
     */
    private answerWhereabouts(toPeerId: string): void {
        const here = this.session.localWhereabouts();
        const ours = this.run.describeForParty(here.floor);
        const setOut = here.location === 'dungeon' || this.run.isFollowingParty() || this.session.announcedRun(ours?.runId);
        const run = setOut && (ours?.pitRule === undefined || this.session.peerLaysPitOrder(toPeerId)) ? ours : null;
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
        // Every locate hears it, and so does the rejoin follow below: the
        // locates first, because they never throw, and a follow callback
        // that did would otherwise keep the answer from them.
        for (const hear of [...this.locates]) hear(payload, fromPeerId);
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
        if (this.whereResendTimer) clearInterval(this.whereResendTimer);
        this.whereWaitTimer = null;
        this.whereResendTimer = null;
        const follow = this.following;
        this.following = null;
        if (follow) this.answerFollow(follow, run);
    }

    /** The caller hears, THEN the waiters: what it started is under way when they wake. */
    private answerFollow(
        follow: (run: RunStartPayload | null) => void,
        run: RunStartPayload | null,
    ): void {
        this.eventLog.rejoin(run ? 'follow dungeon' : 'follow none');
        try {
            follow(run);
        } finally {
            this.releaseFollowWaiters();
        }
    }

    /**
     * A locate's outcome in the event log (doc 52 §4): `found <dungeon>`,
     * `nothing`, `no party`, or `no party:left` for a party left or replaced
     * mid-wait. A `system` entry, not a `rejoin` one: the rejoin's summary
     * and history are the reload's story, and a locate is not part of it.
     */
    private logLocate(outcome: string): void {
        this.eventLog.system('party', 'locate', { detail: outcome });
    }

    private releaseFollowWaiters(): void {
        this._followPending.set(false);
        const waiters = this.followWaiters;
        this.followWaiters = [];
        for (const wake of waiters) wake();
    }

    /** Run `fn` now unless a rejoin is still in flight, in which case: after. */
    private whenSettled(fn: () => void): void {
        if (this._status() === 'rejoining') {
            this.onSettled = fn;
            return;
        }
        fn();
    }

    /** Every transition is a `rejoin` entry in the event log; a repeat is not a transition. */
    private setStatus(status: RejoinStatus): void {
        if (this._status() === status) return;
        this._status.set(status);
        this.eventLog.rejoin(status);
    }

    private settle(status: RejoinStatus): void {
        this.clearWindow();
        this.setStatus(status);
        mplog('host', `rejoin ${status}: party ${this._code() ?? ''}`);
        const settled = this.onSettled;
        this.onSettled = null;
        settled?.();
    }

    /** A window is open, or is over in a room we stay in: a teammate who turns up settles it. */
    private waitingInRoom(status: RejoinStatus): boolean {
        return status === 'rejoining' || (this.staysInRoom() && (status === 'empty' || status === 'offline'));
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
    }

    private clearWindow(): void {
        if (this.windowTimer) clearTimeout(this.windowTimer);
        this.windowTimer = null;
    }

    // ─── page lifecycle (doc 52 §3.2 causes 3-4) ───

    private watchPageLifecycle(): void {
        const win = this.document.defaultView;
        if (!win) return;
        const hide = (event: PageTransitionEvent) => {
            this.eventLog.page(`pagehide persisted=${event.persisted === true}`);
            this.pageHidden();
        };
        const show = (event: PageTransitionEvent) => this.pageShown(event.persisted);
        const visibility = () => this.visibilityChanged();
        win.addEventListener('pagehide', hide);
        win.addEventListener('pageshow', show);
        this.document.addEventListener('visibilitychange', visibility);
        this.destroyRef.onDestroy(() => {
            win.removeEventListener('pagehide', hide);
            win.removeEventListener('pageshow', show);
            this.document.removeEventListener('visibilitychange', visibility);
        });
    }

    /**
     * The page is going away (reload, navigation, or into the back/forward
     * cache). Leave the room, which is Trystero's goodbye: the teammate drops
     * this page's id at once instead of keeping its presence, its seat and
     * its floor-sweep slot until WebRTC notices. `leaveParty` forgets the
     * code, and the reload needs it, so it goes straight back.
     *
     * Best effort by nature: the goodbye is a data-channel message sent from
     * the microtask after this handler, and a page torn down hard sends none.
     */
    private pageHidden(): void {
        if (!this.session.isActive()) return;
        const remembered = recallParty();
        // Everything in flight belonged to the page that is leaving.
        this.cycle += 1;
        this.clearWindow();
        this.activeSessionEpoch = null;
        if (this._status() === 'rejoining') this.setStatus('idle');
        mplog('host', `pagehide: goodbye to party ${remembered?.code ?? ''}, code kept`);
        void this.session.leaveParty();
        if (!remembered) return;
        restoreParty(remembered);
        this.rejoinOnPageshow = true;
    }

    /**
     * Back from the back/forward cache: the page is exactly where it was,
     * minus the room `pagehide` left. Rejoin it now, from whatever scene is
     * up — a restored page is not a boot, so "wait for the hub" does not
     * apply. The follow latch is untouched: this page never lost its place.
     */
    private pageShown(persisted: boolean): void {
        if (!persisted || !this.rejoinOnPageshow) return;
        this.rejoinOnPageshow = false;
        this.attempted = false;
        this.attemptRejoin();
    }

    /**
     * Logged with the relay sockets as they are at that moment, so a report
     * shows what the background closed. Nothing else is done here: Trystero
     * 0.27 reconnects every closed relay socket when the page becomes
     * visible, and keeps retrying them on its own backoff while it is
     * hidden, so a teammate's offer can reach a hidden tab. Until 0.27 this
     * held Trystero's reconnect lock while hidden to get the first half. The
     * call that replaced that lock, `setRelayConnectivity('offline')`, also
     * CLOSES the open sockets, and a hidden host could not be found by
     * anybody: do not bring the lock back with it.
     */
    private visibilityChanged(): void {
        this.eventLog.page(this.document.visibilityState === 'hidden' ? 'hidden' : 'visible');
        this.eventLog.relaySockets(this.relaySockets);
    }
}
