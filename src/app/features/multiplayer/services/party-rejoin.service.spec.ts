import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PartyWhereabouts, RunStartPayload } from '../lib/protocol';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { PartyRejoinService } from './party-rejoin.service';
import { PartySessionService, RELAY_SOCKETS } from './party-session.service';
import type { PresenceLocation } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { forgetParty, recallParty, rememberParty } from '../../../shared/lib/net/remembered-party';
import { TurnCredentialsService } from './turn-credentials.service';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { SignalingClock } from '../lib/signaling-clock';

const SELF = 'aaa-self';
const FRIEND = 'bbb-friend';

/**
 * Reload → rejoin (owner, 2026-09-21).
 *
 * The transport is faked for the reason `JOIN_ROOM` exists: module-mocking
 * trystero is not reliable under `isolate: false`. What the fake keeps is the
 * one property every assertion here rests on — joining an EMPTY room
 * succeeds. That is not a quirk of the fake; it is how Trystero works, and it
 * is the whole reason a rejoin has to prove the room is alive instead of
 * believing `isActive()`.
 */
class FakeSession {
    readonly selfId = SELF;
    private readonly _peers = signal<{ peerId: string }[]>([]);
    private readonly _shareCode = signal<string | null>(null);
    private readonly _refusedFull = signal<string | null>(null);

    /** Set false to simulate unreachable signaling. */
    canJoin = true;
    joined: string[] = [];
    leaves = 0;
    whereRequests = 0;
    answers: { payload: PartyWhereabouts; to: string }[] = [];
    location: PresenceLocation = 'hub';
    floor = 0;
    private epoch = 0;
    /** The epoch the last join opened — a leave-and-rejoin moves it. */
    epochAtLastJoin = -1;

    onWhereRequest?: (from: string) => void;
    onWhereabouts?: (payload: PartyWhereabouts, from: string) => void;

    peers = () => this._peers();
    shareCode = this._shareCode.asReadonly();
    refusedFull = this._refusedFull.asReadonly();
    isActive = () => this._shareCode() !== null;
    hasLivePeers = () => this._peers().length > 0;
    livePeerIds = () => this._peers().map(peer => peer.peerId);
    connectionEpoch = () => this.epoch;
    /** What the join came to (`MpEventLogService.joinUnanswered`), and the attempts begun. */
    readonly joinUnanswered = signal<'no-peer' | 'no-signaling' | 'no-route' | null>(null);
    readonly connectionAttemptsRecorded = signal(0);
    reopens = 0;
    reopenParty = async (): Promise<boolean> => {
        this.reopens += 1;
        return this.joinParty(this._shareCode()!);
    };

    joinParty = (code: string): boolean => {
        this.leaveParty();
        if (!this.canJoin) return false;
        this._refusedFull.set(null);
        this.connectionAttemptsRecorded.update(n => n + 1);
        this.joined.push(code);
        this._shareCode.set(code);
        this.epochAtLastJoin = this.epoch;
        rememberParty(code);
        return true;
    };

    leaveParty = (): void => {
        this.epoch += 1;
        this.leaves += 1;
        forgetParty();
        this._shareCode.set(null);
        this._peers.set([]);
        this.joinUnanswered.set(null);
    };

    requestWhereabouts = () => void (this.whereRequests += 1);
    sendWhereabouts = (payload: PartyWhereabouts, to: string) =>
        void this.answers.push({ payload, to });
    localWhereabouts = () => ({ location: this.location, floor: this.floor });
    /** The members whose game lays the Pit's orders as ours does. */
    readonly pitAlike = new Set<string>();
    peerLaysPitOrder = (peerId: string) => this.pitAlike.has(peerId);
    /** The run whose start this member has told the party. */
    announced: string | null = null;
    announcedRun = (runId: string | undefined) => runId !== undefined && runId === this.announced;

    /** A full party refused us (`MAX_PEERS`): the real session leaves too. */
    refusedAsFull(): void {
        const code = this._shareCode();
        this.leaveParty();
        this._refusedFull.set(code);
        TestBed.tick();
    }

    /** A peer's presence landing — the proof a room is not empty. */
    peerAppears(peerId = FRIEND): void {
        this._peers.set([{ peerId }]);
        TestBed.tick();
    }
}

describe('PartyRejoinService', () => {
    let rejoin: PartyRejoinService;
    let session: FakeSession;
    let run: DungeonRunService;
    let relaySockets: Record<string, { readyState: number }>;
    let eventLog: {
        system: ReturnType<typeof vi.fn>;
        rejoin: ReturnType<typeof vi.fn>;
        page: ReturnType<typeof vi.fn>;
        relaySockets: ReturnType<typeof vi.fn>;
        pairingInProgress: ReturnType<typeof vi.fn>;
    };
    let turnCredentials: { prefetch: ReturnType<typeof vi.fn>; ensureFresh: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        vi.useFakeTimers();
        turnCredentials = { prefetch: vi.fn(), ensureFresh: vi.fn(async () => 'fresh' as const) };
        relaySockets = { 'wss://a': { readyState: 3 }, 'wss://b': { readyState: 1 } };
        eventLog = { system: vi.fn(), rejoin: vi.fn(), page: vi.fn(), relaySockets: vi.fn(), pairingInProgress: vi.fn(() => false) };
        TestBed.configureTestingModule({
            providers: [
                { provide: PartySessionService, useClass: FakeSession },
                { provide: RELAY_SOCKETS, useValue: () => relaySockets },
                { provide: MpEventLogService, useValue: eventLog },
                { provide: TurnCredentialsService, useValue: turnCredentials },
            ],
        });
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        run = TestBed.inject(DungeonRunService);
        rejoin = TestBed.inject(PartyRejoinService);
        rejoin.start();
    });

    async function startRejoin(): Promise<void> {
        rejoin.attemptRejoin();
        await Promise.resolve();
        TestBed.tick();
    }

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    describe('a link lost in play takes the rejoin path (Sentry 2026-12-02)', () => {
        const lose = (cause: 'ice-disconnected' | 'ice-failed' | 'unbound' | 'stalled' | 'graceful', peersLeft = 0, restart: 'tried' | 'none' = 'none', slept?: true): void => {
            (session as unknown as { _peers: { set(v: unknown[]): void } })._peers.set([]);
            (eventLog as unknown as { onLinkLost: (lost: { cause: string; peersLeft: number; restart: string; slept?: true }) => void })
                .onLinkLost({ cause, peersLeft, restart, slept });
            TestBed.tick();
        };

        beforeEach(() => {
            session.joinParty('QK7PW3');
            session.peerAppears();
        });

        it('holds the room it is in, without leaving or rejoining, and settles when the teammate is back', async () => {
            const leaves = session.leaves;
            lose('ice-disconnected');
            expect(rejoin.status()).toBe('rejoining');
            expect(rejoin.lostLink()).toBe(true);
            expect(rejoin.code()).toBe('QK7PW3');
            expect(session.leaves).toBe(leaves);
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 1_000);
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
        });

        it('ends empty with Try again when nobody comes back in the window, the code kept', async () => {
            lose('unbound');
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect([rejoin.status(), rejoin.staysInRoom()]).toEqual(['empty', false]);
            expect(session.isActive()).toBe(false);
            expect(recallParty()?.code).toBe('QK7PW3');
            expect(rejoin.canTryAgain()).toBe(true);
            rejoin.tryAgain();
            await Promise.resolve();
            expect(rejoin.lostLink()).toBe(false);
            expect(session.joined).toEqual(['QK7PW3', 'QK7PW3']);
        });

        it('walking home after the link is back asks nobody where the run is', () => {
            lose('ice-disconnected');
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(session.whereRequests).toBe(0);
            expect(rejoin.followPending()).toBe(false);
        });

        describe('while our own page slept', () => {
            beforeEach(async () => {
                lose('graceful', 0, 'none', true);
                expect([rejoin.status(), rejoin.lostLink()]).toEqual(['rejoining', true]);
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
                expect([rejoin.status(), rejoin.staysInRoom()]).toEqual(['empty', true]);
            });

            it('keeps the room when the window ends, and a teammate who comes back later settles it', () => {
                expect(session.isActive()).toBe(true);
                expect(recallParty()?.code).toBe('QK7PW3');
                session.peerAppears();
                expect(rejoin.status()).toBe('rejoined');
            });

            it('Try again waits again in that room, and Dismiss keeps it and its code', async () => {
                const { leaves } = session;
                rejoin.tryAgain();
                expect([rejoin.status(), rejoin.lostLink()]).toEqual(['rejoining', true]);
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
                expect(rejoin.status()).toBe('empty');
                rejoin.dismiss();
                expect(rejoin.notifying()).toBe(false);
                expect(session.leaves).toBe(leaves);
                expect(recallParty()?.code).toBe('QK7PW3');
            });

            it('the banner goes when the player leaves the party, or opens another', () => {
                session.joinParty('ABCDEF');
                TestBed.tick();
                expect([rejoin.status(), rejoin.notifying()]).toEqual(['idle', false]);
                expect(session.shareCode()).toBe('ABCDEF');
            });

            it('says so when the party filled our seat meanwhile', () => {
                session.refusedAsFull();
                expect(rejoin.status()).toBe('full');
            });
        });

        it('leaves the party alone when teammates are still linked', () => {
            lose('ice-failed', 1);
            expect(rejoin.status()).toBe('idle');
        });

        describe('the re-pair, with a relay allowed (doc 49 §7.2 item 5)', () => {
            const repairs = () => eventLog.system.mock.calls
                .filter(([, kind]) => kind === 're-pair')
                .map(([, , extra]) => (extra as { detail: string }).detail);

            it('confirms the room’s TURN set for the pairing that follows, and logs what it found', async () => {
                turnCredentials.ensureFresh.mockResolvedValueOnce('refreshed');
                lose('ice-disconnected', 0, 'tried');
                await vi.advanceTimersByTimeAsync(0);
                expect(turnCredentials.ensureFresh).toHaveBeenCalledTimes(1);
                expect(repairs()).toEqual(['ice-disconnected restart=tried turn=refreshed']);
                // And the room is still held for the window, as before.
                expect(rejoin.status()).toBe('rejoining');
            });

            it('runs for a link lost with teammates still linked too, where no window opens', async () => {
                lose('ice-failed', 2);
                await vi.advanceTimersByTimeAsync(0);
                expect(repairs()).toEqual(['ice-failed restart=none turn=fresh']);
                expect(rejoin.status()).toBe('idle');
            });

            it('does nothing once the party is left', async () => {
                session.leaveParty();
                lose('ice-disconnected');
                await vi.advanceTimersByTimeAsync(0);
                expect(turnCredentials.ensureFresh).not.toHaveBeenCalled();
                expect(repairs()).toEqual([]);
            });
        });
    });

    describe('no signaling relay delivers anything (doc 49 §6 item 5)', () => {
        it('a rejoin says so while it still tries, and ends as offline, the code kept, with Try again', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            expect(rejoin.rejoinUnreachable()).toBe(false);
            session.joinUnanswered.set('no-signaling');
            expect(rejoin.rejoinUnreachable()).toBe(true);
            // The rejoin's own line says it: no second notice.
            expect(rejoin.unreachable()).toBe(false);
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('offline');
            expect(rejoin.canTryAgain()).toBe(true);
            expect(session.isActive()).toBe(false);
            expect(rejoin.unreachable()).toBe(false);
            // "Not the code's fault": putting the banner away does not forget it.
            rejoin.dismiss();
            expect(recallParty()?.code).toBe('QK7PW3');
        });

        it('a relay that answered and an empty room still ends as empty', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.joinUnanswered.set('no-peer');
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('empty');
        });

        it('a room opened any other way (an accepted invite) gets the notice, and Try again reopens it', async () => {
            session.joinParty('QK7PW3');
            expect(rejoin.unreachable()).toBe(false);
            session.joinUnanswered.set('no-signaling');
            expect(rejoin.unreachable()).toBe(true);
            await rejoin.reopenUnreachable();
            expect(session.reopens).toBe(1);
            expect(rejoin.unreachable()).toBe(false);
            // Nothing to reopen now.
            await rejoin.reopenUnreachable();
            expect(session.reopens).toBe(1);
        });

        it('stays away once dismissed, until another room is opened', () => {
            session.joinParty('QK7PW3');
            session.joinUnanswered.set('no-signaling');
            rejoin.dismissUnreachable();
            expect(rejoin.unreachable()).toBe(false);
            expect(session.isActive()).toBe(true);
            session.joinParty('QK7PW3');
            session.joinUnanswered.set('no-signaling');
            expect(rejoin.unreachable()).toBe(true);
        });

        it('says nothing of a party with a teammate in it, nor in a dungeon', () => {
            session.joinParty('QK7PW3');
            session.joinUnanswered.set('no-signaling');
            const inRun = vi.spyOn(run, 'isActive').mockReturnValue(true);
            expect(rejoin.unreachable()).toBe(false);
            inRun.mockRestore();
            session.peerAppears();
            expect(rejoin.unreachable()).toBe(false);
        });
    });

    describe('trying the remembered room — one window', () => {
        it('does nothing at all when no party was remembered', () => {
            rejoin.attemptRejoin();
            expect(session.joined).toEqual([]);
            expect(rejoin.status()).toBe('idle');
            expect(rejoin.notifying()).toBe(false);
        });

        it('joins the remembered code and says so while it waits', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            expect(session.joined).toEqual(['QK7PW3']);
            expect(rejoin.status()).toBe('rejoining');
            expect(rejoin.code()).toBe('QK7PW3');
            expect(rejoin.notifying()).toBe(true);
        });

        it('settles as rejoined the moment any peer connects', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
            // …and the window can no longer pull the rug out.
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs * 2);
            expect(rejoin.status()).toBe('rejoined');
            expect(session.isActive()).toBe(true);
        });

        it('holds ONE room for the whole window, never leaving and rejoining under the same id', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const leavesAtJoin = session.leaves;
            // Well past where the old loop cut its first attempt off (12 s)
            // and reopened the room: still the same room, still waiting.
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 1);
            expect(rejoin.status()).toBe('rejoining');
            expect(session.joined).toEqual(['QK7PW3']);
            expect(session.leaves).toBe(leavesAtJoin);
            expect(session.connectionEpoch()).toBe(session.epochAtLastJoin);
        });

        it('rejoins a teammate who turns up late in the window', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 1_000);
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
            expect(session.joined).toEqual(['QK7PW3']);
        });

        describe('a pairing still under way when the window runs out (ticket 5337 follow-up)', () => {
            /** A relay socket, as `SignalingClock` watches Trystero's. */
            class Socket extends EventTarget {
                send(_data: string): void { /* the relay */ }
                receive(data: string): void {
                    this.dispatchEvent(Object.assign(new Event('message'), { data }));
                }
            }
            const frame = (payload: Record<string, string>, direction: 'in' | 'out'): string => {
                const event = { kind: 20001, content: JSON.stringify({ peerId: 'p', ...payload }) };
                return JSON.stringify(direction === 'out' ? ['EVENT', event] : ['EVENT', 'sub', event]);
            };
            let clock: SignalingClock;
            let socket: Socket;
            let signals: string[];

            beforeEach(() => {
                signals = [];
                clock = new SignalingClock(detail => signals.push(detail), () => Date.now(), () => false);
                socket = new Socket();
                clock.watch([{ relay: 3, socket }]);
                eventLog.pairingInProgress.mockImplementation(() => clock.inProgress());
            });

            it('is extended, not abandoned, when the answer takes 40 s: the teammate connects at 48 s', async () => {
                rememberParty('QK7PW3');
                await startRejoin();
                await vi.advanceTimersByTimeAsync(3_000);
                socket.send(frame({ offerId: 'o1', offer: 'sealed' }, 'out'));
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 3_000);
                // The plain 45 s window would have closed here, with the offer in flight.
                expect(rejoin.status()).toBe('rejoining');
                expect(session.joined).toEqual(['QK7PW3']);
                expect(eventLog.rejoin).toHaveBeenCalledWith(expect.stringMatching(/^extend 15s \(pairing in progress, open 45s\)$/));
                socket.receive(frame({ offerId: 'o1', answer: 'sealed' }, 'in'));
                expect(signals).toEqual(['offer→answer 42.0s via relay 3 (offer on 3)']);
                await vi.advanceTimersByTimeAsync(3_000);
                session.peerAppears();
                expect(rejoin.status()).toBe('rejoined');
                expect(session.leaves).toBe(1);
            });

            it('closes as before when nothing is pairing', async () => {
                rememberParty('QK7PW3');
                await startRejoin();
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
                expect(rejoin.status()).toBe('empty');
            });

            it('closes once the pairing stops progressing: an answered exchange gets Trystero’s 23 s to connect', async () => {
                rememberParty('QK7PW3');
                await startRejoin();
                await vi.advanceTimersByTimeAsync(20_000);
                socket.send(frame({ offerId: 'o1', offer: 'sealed' }, 'out'));
                await vi.advanceTimersByTimeAsync(5_000);
                socket.receive(frame({ offerId: 'o1', answer: 'sealed' }, 'in'));
                // Answered at 25 s: in progress until 48.3 s, so 45 s extends once and 60 s closes.
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 25_000);
                expect(rejoin.status()).toBe('rejoining');
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinExtendMs);
                expect(rejoin.status()).toBe('empty');
            });

            it('never holds past the hard cap, however long signaling keeps going', async () => {
                rememberParty('QK7PW3');
                await startRejoin();
                eventLog.pairingInProgress.mockReturnValue(true);
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowCapMs - 1);
                expect(rejoin.status()).toBe('rejoining');
                await vi.advanceTimersByTimeAsync(1);
                expect(rejoin.status()).toBe('empty');
            });

            it('extends a window held for a lost link the same way', async () => {
                session.joinParty('QK7PW3');
                session.peerAppears();
                (session as unknown as { _peers: { set(v: unknown[]): void } })._peers.set([]);
                (eventLog as unknown as { onLinkLost: (lost: { cause: string; peersLeft: number; restart: string }) => void })
                    .onLinkLost({ cause: 'ice-disconnected', peersLeft: 0, restart: 'none' });
                TestBed.tick();
                // The teammate's reload offers late in the window; this side answers at 35 s.
                await vi.advanceTimersByTimeAsync(25_000);
                socket.receive(frame({ offerId: 'o2', offer: 'sealed' }, 'in'));
                await vi.advanceTimersByTimeAsync(10_000);
                socket.send(frame({ offerId: 'o2', answer: 'sealed' }, 'out'));
                expect(signals).toEqual(['answered in 10.0s (offer via relay 3)']);
                await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 35_000);
                expect(rejoin.status()).toBe('rejoining');
                session.peerAppears();
                expect(rejoin.status()).toBe('rejoined');
            });
        });

        it('leaves an empty room when the window closes, but keeps the code at its original age', async () => {
            const at = Date.now() - 60_000;
            rememberParty('QK7PW3', at);
            await startRejoin();
            // The join refreshed the stored timestamp; the attempt must not
            // be what keeps a dead code alive.
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('empty');
            expect(session.isActive()).toBe(false);
            expect(recallParty()).toEqual({ code: 'QK7PW3', at });
            expect(rejoin.canTryAgain()).toBe(true);
            expect(rejoin.notifying()).toBe(true);
        });

        it('reports a party that filled our seat, and neither retries nor remembers it', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');

            session.refusedAsFull();
            expect(rejoin.status()).toBe('full');
            expect(rejoin.code()).toBe('QK7PW3');
            expect(rejoin.notifying()).toBe(true);
            expect(rejoin.canTryAgain()).toBe(false);
            expect(recallParty()).toBeNull();
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs * 2);
            expect(session.joined).toEqual(['QK7PW3']);
            expect(rejoin.status()).toBe('full');
        });

        it('reports a refusal that lands before any peer proved the room alive', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            expect(rejoin.status()).toBe('rejoining');

            session.refusedAsFull();
            expect(rejoin.status()).toBe('full');
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs * 2);
            expect(session.joined).toEqual(['QK7PW3']);
        });

        it('lets go of the window when the player opens a room of their own', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.joinParty('AB2CD3');
            TestBed.tick();
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);

            expect(session.joined).toEqual(['QK7PW3', 'AB2CD3']);
            expect(session.shareCode()).toBe('AB2CD3');
            expect(rejoin.status()).toBe('idle');
            expect(recallParty()?.code).toBe('AB2CD3');
        });

        it('keeps the code when it is the network that is down, not the party', async () => {
            rememberParty('QK7PW3');
            session.canJoin = false;
            await startRejoin();
            expect(rejoin.status()).toBe('offline');
            expect(recallParty()?.code).toBe('QK7PW3');
            expect(rejoin.canTryAgain()).toBe(true);
        });

        it('tries once per session, even though the hub calls it on every entry', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            rejoin.attemptRejoin();
            expect(session.joined).toEqual(['QK7PW3']);
        });

        it('leaves an already-active party alone', async () => {
            session.joinParty('AB2CD3');
            rememberParty('QK7PW3');
            await startRejoin();
            expect(session.shareCode()).toBe('AB2CD3');
            expect(rejoin.status()).toBe('idle');
        });

        it('can be cancelled by a player who refreshed in order to leave', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            rejoin.cancel();
            expect(session.isActive()).toBe(false);
            expect(recallParty()).toBeNull();
            expect(rejoin.status()).toBe('idle');
            // Cancelling must not leave a timer that fires into the next scene.
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs * 2);
            expect(rejoin.status()).toBe('idle');
        });

        it('can be dismissed without leaving the party', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            rejoin.dismiss();
            expect(rejoin.notifying()).toBe(false);
            expect(session.isActive()).toBe(true);
            expect(recallParty()?.code).toBe('QK7PW3');
        });
    });

    describe('Try again, and Dismiss, after a window found nobody', () => {
        async function windowFoundNobody(at = Date.now() - 60_000): Promise<void> {
            rememberParty('QK7PW3', at);
            await startRejoin();
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('empty');
        }

        it('opens one more window for the same code, and rejoins when somebody is there', async () => {
            await windowFoundNobody();
            rejoin.tryAgain();
            await Promise.resolve();
            TestBed.tick();
            expect(rejoin.status()).toBe('rejoining');
            expect(rejoin.notifying()).toBe(true);
            expect(session.joined).toEqual(['QK7PW3', 'QK7PW3']);

            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
        });

        it('lands on empty again when the second window finds nobody either, code still kept', async () => {
            const at = Date.now() - 60_000;
            await windowFoundNobody(at);
            rejoin.tryAgain();
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('empty');
            expect(session.joined).toEqual(['QK7PW3', 'QK7PW3']);
            expect(recallParty()).toEqual({ code: 'QK7PW3', at });
        });

        it('is still bounded by the TTL: an aged-out code is dropped, not tried', async () => {
            await windowFoundNobody();
            // The banner sat there until the code, not the window, ran out.
            vi.setSystemTime(Date.now() + BALANCE.partyRejoinTtlMs);
            rejoin.tryAgain();
            await Promise.resolve();
            expect(session.joined).toEqual(['QK7PW3']);
            expect(rejoin.status()).toBe('idle');
            expect(rejoin.notifying()).toBe(false);
            expect(recallParty()).toBeNull();
        });

        it('does not replace a party the player has joined since', async () => {
            await windowFoundNobody();
            session.joinParty('AB2CD3');
            rejoin.tryAgain();
            await Promise.resolve();
            expect(session.shareCode()).toBe('AB2CD3');
            expect(session.joined).toEqual(['QK7PW3', 'AB2CD3']);
            expect(rejoin.status()).toBe('idle');
        });

        it('also offers the network-down case one more go', async () => {
            rememberParty('QK7PW3');
            session.canJoin = false;
            await startRejoin();
            expect(rejoin.status()).toBe('offline');
            session.canJoin = true;
            rejoin.tryAgain();
            await Promise.resolve();
            TestBed.tick();
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
        });

        it('is a no-op while a window is still open', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            rejoin.tryAgain();
            await Promise.resolve();
            expect(session.joined).toEqual(['QK7PW3']);
        });

        it('Dismiss forgets the code', async () => {
            await windowFoundNobody();
            rejoin.dismiss();
            expect(rejoin.notifying()).toBe(false);
            expect(recallParty()).toBeNull();
        });

        it('Dismiss never forgets a party the player has joined since', async () => {
            await windowFoundNobody();
            session.joinParty('AB2CD3');
            rejoin.dismiss();
            expect(recallParty()?.code).toBe('AB2CD3');
        });

        it('Dismiss on the offline report keeps the code for the next boot', async () => {
            rememberParty('QK7PW3');
            session.canJoin = false;
            await startRejoin();
            rejoin.dismiss();
            expect(rejoin.notifying()).toBe(false);
            expect(recallParty()?.code).toBe('QK7PW3');
        });
    });

    describe('answering somebody else’s rejoin', () => {
        it('answers with where we are standing when we are in town', () => {
            session.location = 'hub';
            session.onWhereRequest?.(FRIEND);
            expect(session.answers).toEqual([{ payload: { location: 'hub' }, to: FRIEND }]);
        });

        it('answers with the run to follow when we are underground', () => {
            session.location = 'dungeon';
            session.floor = 4;
            run.startRun({ id: 'tiny-woods', index: 0, floors: 5 } as never, 4242);
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[0].payload).toEqual({
                location: 'dungeon',
                run: {
                    dungeonId: 'tiny-woods',
                    runSeed: 4242,
                    floor: 4,
                    runId: run.runInstanceId(),
                    contentsSalt: run.contentsSalt(),
                    // The run's public seed, so the rejoiner shares the party's line (doc 87 §9.2.3).
                    publicSeed: 4242,
                    layoutSource: 'offline',
                },
            });
        });

        it('keeps a run still being put together in town to itself until its start is out', () => {
            session.location = 'hub';
            run.startRun({ id: 'tiny-woods', index: 0, floors: 5 } as never, 4242);
            session.onWhereRequest?.(FRIEND);
            expect(session.answers).toEqual([{ payload: { location: 'hub' }, to: FRIEND }]);
            session.announced = run.runInstanceId();
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[1].payload.run).toMatchObject({ dungeonId: 'tiny-woods', runId: run.runInstanceId() });
        });

        it('a member on the way in behind the party says where it is going', () => {
            session.location = 'hub';
            run.notePartyPresence(true);
            run.startRun({ id: 'tiny-woods', index: 0, floors: 5 } as never, 4242);
            run.markFollowingParty();
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[0].payload.run).toMatchObject({ dungeonId: 'tiny-woods', runSeed: 4242 });
        });

        it('never drags a stranger into a spar', () => {
            session.location = 'dungeon';
            session.floor = 1;
            run.startSparring({ seed: 7, ruleset: { mode: '1v1' } as never, seats: [SELF] });
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[0].payload).toEqual({ location: 'dungeon' });
        });

        it('offers a Pit run in the order of a day only to a game that lays its floors (doc 106 §5.3)', () => {
            session.location = 'dungeon';
            session.floor = 12;
            const day = { pitDay: '2027-01-04', pitRule: 1 };
            run.startPitRun(7, day);
            // An older game, or one whose presence has not come yet: it asks again
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[0].payload).toEqual({ location: 'dungeon' });
            session.pitAlike.add(FRIEND);
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[1].payload.run).toMatchObject({ ...day, dungeonId: 'the-pit', runSeed: 7, floor: 12 });
            // The main quest's order is every game's
            session.pitAlike.clear();
            run.startPitRun(7);
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[2].payload.run).toMatchObject({ dungeonId: 'the-pit' });
        });
    });

    describe('following the party to where it actually is', () => {
        async function rejoinSuccessfully(): Promise<void> {
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
        }

        const dungeonAnswer: RunStartPayload = {
            dungeonId: 'tiny-woods',
            runSeed: 99,
            floor: 3,
        };

        it('asks the party rather than restoring our own last scene', async () => {
            await rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(session.whereRequests).toBe(1);
            expect(follow).not.toHaveBeenCalled();
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            expect(follow).toHaveBeenCalledWith(dungeonAnswer);
        });

        it('waits out the window for a dungeon answer before settling on the hub', async () => {
            await rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            // A teammate idling in the square answers first. The party can be
            // split across the square and a floor, and the floor is the answer
            // that matters — so this must not end the question.
            session.onWhereabouts?.({ location: 'hub' }, FRIEND);
            expect(follow).not.toHaveBeenCalled();
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, 'ccc-third');
            expect(follow).toHaveBeenCalledWith(dungeonAnswer);
        });

        it('logs every status transition and how the follow ended (doc 52 §4)', async () => {
            await rejoinSuccessfully();
            rejoin.followRejoinedParty(vi.fn());
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            rejoin.noteFollowBlocked('sos');
            expect(eventLog.rejoin.mock.calls).toEqual([
                ['rejoining'],
                ['rejoined'],
                ['follow dungeon'],
                ['follow blocked:sos'],
            ]);
            // The attempt's relay sockets, handed over as their reader: the log counts them.
            expect(eventLog.relaySockets.mock.calls[0][0]()).toBe(relaySockets);
        });

        it('logs a hub answer as `follow none`', async () => {
            await rejoinSuccessfully();
            rejoin.followRejoinedParty(vi.fn());
            vi.advanceTimersByTime(BALANCE.partyWhereaboutsWaitMs);
            expect(eventLog.rejoin).toHaveBeenLastCalledWith('follow none');
        });

        it('lands on the hub when nobody claims a run', async () => {
            await rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            session.onWhereabouts?.({ location: 'hub' }, FRIEND);
            vi.advanceTimersByTime(BALANCE.partyWhereaboutsWaitMs);
            expect(follow).toHaveBeenCalledWith(null);
        });

        it('waits for the rejoin to settle before asking', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            // Nothing on the wire yet: the mesh is still coming up, and a
            // request sent into it reaches nobody (the `CHAT_HOLD_MS` window).
            expect(session.whereRequests).toBe(0);
            session.peerAppears();
            expect(session.whereRequests).toBe(1);
        });

        it('asks nothing when the rejoin failed', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(session.whereRequests).toBe(0);
            expect(follow).toHaveBeenCalledExactlyOnceWith(null);
        });

        it('asks nothing at all outside a rejoin', () => {
            // Walking home from an expedition re-enters the hub, which is the
            // same call site. Without the latch it would ask the party where
            // they are and march us straight back down.
            session.joinParty('AB2CD3');
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(session.whereRequests).toBe(0);
            expect(follow).not.toHaveBeenCalled();
        });

        it('is a one-shot — a second hub entry does not re-ask', async () => {
            await rejoinSuccessfully();
            rejoin.followRejoinedParty(vi.fn());
            rejoin.followRejoinedParty(vi.fn());
            expect(session.whereRequests).toBe(1);
            // …and neither does the first question's resend outlive its wait.
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs * 3);
            const asked = session.whereRequests;
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs * 3);
            expect(session.whereRequests).toBe(asked);
        });

        it('re-asks every partyWhereaboutsRetryMs inside the wait, then lands on the hub', async () => {
            await rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            const resends = Math.ceil(BALANCE.partyWhereaboutsWaitMs / BALANCE.partyWhereaboutsRetryMs) - 1;
            for (let i = 1; i <= resends; i++) {
                await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsRetryMs);
                expect(session.whereRequests).toBe(1 + i);
            }
            // A hub answer is not the answer that ends it.
            session.onWhereabouts?.({ location: 'hub' }, FRIEND);
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs);
            expect(follow).toHaveBeenCalledExactlyOnceWith(null);
            // Nothing is sent into a question that is over.
            expect(session.whereRequests).toBe(1 + resends);
        });

        it('stops re-asking at the first dungeon answer, and answers the caller exactly once', async () => {
            await rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            // The first question landed before the far end's link was up;
            // the resend is what gets through.
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsRetryMs);
            expect(session.whereRequests).toBe(2);
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, 'ccc-third');
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs * 2);
            expect(session.whereRequests).toBe(2);
            expect(follow).toHaveBeenCalledExactlyOnceWith(dungeonAnswer);
        });

        it('asks again when Try again finds the party the first window missed', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(follow).toHaveBeenCalledExactlyOnceWith(null);

            rejoin.tryAgain();
            await Promise.resolve();
            TestBed.tick();
            expect(session.whereRequests).toBe(0);
            session.peerAppears();
            expect(session.whereRequests).toBe(1);
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            expect(follow).toHaveBeenLastCalledWith(dungeonAnswer);
            expect(follow).toHaveBeenCalledTimes(2);
        });
    });

    describe('is a teammate in the run we take up again (doc 105 §7)', () => {
        const ours = { dungeonId: 'tiny-woods', runSeed: 99 };
        const theirs = (runId: string, over: Partial<RunStartPayload> = {}): RunStartPayload => ({ ...ours, floor: 3, runId, ...over });
        const say = (from: string, run?: RunStartPayload) =>
            session.onWhereabouts?.(run ? { location: 'dungeon', run } : { location: 'hub' }, from);

        beforeEach(() => {
            session.joinParty('QK7PW3');
            (session as unknown as { _peers: { set(v: unknown[]): void } })._peers.set([{ peerId: FRIEND }, { peerId: 'ccc-third' }]);
        });

        it('the first who is ends it; nobody does, once everybody has answered', async () => {
            const found = rejoin.partyInRun(ours);
            say(FRIEND, theirs('b', { runSeed: 7 }));
            say('ccc-third', theirs('c'));
            await expect(found).resolves.toMatchObject({ runId: 'c' });
            const nobody = rejoin.partyInRun(ours);
            say(FRIEND);
            say('ccc-third', theirs('b', { dungeonId: 'thunderwave-cave' }));
            await expect(nobody).resolves.toBeNull();
        });

        it('beside our own start, the lowest id before ours, with everybody heard', async () => {
            const found = rejoin.partyInRun(ours, 'm');
            say(FRIEND, theirs('c'));
            say('ccc-third', theirs('b'));
            await expect(found).resolves.toMatchObject({ runId: 'b' });
            const ourOwn = rejoin.partyInRun(ours, 'm');
            say(FRIEND, theirs('m'));
            say('ccc-third', theirs('x'));
            await expect(ourOwn).resolves.toBeNull();
        });

        it('asks again, waits for nobody who left, and gives up on one who never answers', async () => {
            const left = rejoin.partyInRun(ours);
            say(FRIEND);
            session.peerAppears();
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsRetryMs);
            await expect(left).resolves.toBeNull();
            const asked = session.whereRequests;
            const silent = rejoin.partyInRun(ours);
            await vi.advanceTimersByTimeAsync(BALANCE.partyResumeAskMs);
            await expect(silent).resolves.toBeNull();
            expect(session.whereRequests).toBeGreaterThan(asked + 1);
        });

        it('is null at once with nobody to ask, and for a party left meanwhile', async () => {
            const asked = rejoin.partyInRun(ours);
            session.leaveParty();
            say(FRIEND, theirs('a'));
            await expect(asked).resolves.toBeNull();
            await expect(rejoin.partyInRun(ours)).resolves.toBeNull();
        });
    });

    describe('locating the party’s run for the gate’s Join (doc 50 §7a.5)', () => {
        const woods: RunStartPayload = { dungeonId: 'tiny-woods', runSeed: 99, floor: 3 };
        const cave: RunStartPayload = { dungeonId: 'thunderwave-cave', runSeed: 7, floor: 2 };

        /** The outcomes the locate logged, in order (doc 52 §4). */
        const locateLog = (): string[] =>
            eventLog.system.mock.calls
                .filter(([, kind]) => kind === 'locate')
                .map(([, , extra]) => (extra as { detail: string }).detail);

        /** Settled yet, and with what? Read after the microtasks it would settle in. */
        function watch(promise: Promise<RunStartPayload | null>): () => RunStartPayload | null | 'pending' {
            let result: RunStartPayload | null | 'pending' = 'pending';
            void promise.then(run => (result = run));
            return () => result;
        }

        beforeEach(() => {
            session.joinParty('QK7PW3');
            session.peerAppears();
        });

        it('resolves with the first answer that carries a run, without any rejoin', async () => {
            const found = watch(rejoin.locatePartyRun());
            expect(session.whereRequests).toBe(1);
            session.onWhereabouts?.({ location: 'hub' }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(found()).toBe('pending');
            session.onWhereabouts?.({ location: 'dungeon', run: woods }, 'ccc-third');
            await vi.advanceTimersByTimeAsync(0);
            expect(found()).toEqual(woods);
            expect(locateLog()).toEqual(['found tiny-woods']);
            // Its re-ask died with it.
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs * 2);
            expect(session.whereRequests).toBe(1);
        });

        it('with a dungeon given, skips an answer from another run the party is split into', async () => {
            const found = watch(rejoin.locatePartyRun('tiny-woods'));
            session.onWhereabouts?.({ location: 'dungeon', run: cave }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(found()).toBe('pending');
            session.onWhereabouts?.({ location: 'dungeon', run: woods }, 'ccc-third');
            await vi.advanceTimersByTimeAsync(0);
            expect(found()).toEqual(woods);
        });

        it('re-asks every partyWhereaboutsRetryMs, then gives up with null', async () => {
            const found = watch(rejoin.locatePartyRun());
            const resends = Math.ceil(BALANCE.partyWhereaboutsWaitMs / BALANCE.partyWhereaboutsRetryMs) - 1;
            for (let i = 1; i <= resends; i++) {
                await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsRetryMs);
                expect(session.whereRequests).toBe(1 + i);
            }
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs);
            expect(found()).toBeNull();
            expect(session.whereRequests).toBe(1 + resends);
            expect(locateLog()).toEqual(['nothing']);
        });

        it('answers null at once, asking nobody, outside a party or with no live peer', async () => {
            session.leaveParty();
            await expect(rejoin.locatePartyRun()).resolves.toBeNull();
            session.joinParty('AB2CD3');
            await expect(rejoin.locatePartyRun()).resolves.toBeNull();
            expect(session.whereRequests).toBe(0);
            expect(locateLog()).toEqual(['no party', 'no party']);
        });

        it('answers null when the party is left mid-wait, and hears nothing from the next one', async () => {
            const found = watch(rejoin.locatePartyRun());
            session.leaveParty();
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsRetryMs);
            expect(found()).toBeNull();
            expect(session.whereRequests).toBe(1);
            expect(locateLog()).toEqual(['no party:left']);
        });

        it('answers null when the party is replaced under the same code, even if the new room answers', async () => {
            const found = watch(rejoin.locatePartyRun());
            session.joinParty('QK7PW3');
            session.peerAppears();
            session.onWhereabouts?.({ location: 'dungeon', run: woods }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(found()).toBeNull();
            expect(locateLog()).toEqual(['no party:left']);
        });

        it('can be asked by two callers at once, and both hear the run', async () => {
            const first = watch(rejoin.locatePartyRun());
            const second = watch(rejoin.locatePartyRun('tiny-woods'));
            session.onWhereabouts?.({ location: 'dungeon', run: woods }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(first()).toEqual(woods);
            expect(second()).toEqual(woods);
            // …and asked again afterwards, as often as the gate likes.
            const third = watch(rejoin.locatePartyRun());
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs);
            expect(third()).toBeNull();
            expect(locateLog()).toEqual(['found tiny-woods', 'found tiny-woods', 'nothing']);
        });

        it('shares answers with a rejoin follow in flight: both callers hear, the follow stays one-shot', async () => {
            session.leaveParty();
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(rejoin.followPending()).toBe(true);
            const found = watch(rejoin.locatePartyRun('tiny-woods'));

            session.onWhereabouts?.({ location: 'dungeon', run: woods }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(follow).toHaveBeenCalledExactlyOnceWith(woods);
            expect(found()).toEqual(woods);
            expect(rejoin.followPending()).toBe(false);

            // A later locate leaves the spent follow alone.
            const again = watch(rejoin.locatePartyRun());
            session.onWhereabouts?.({ location: 'dungeon', run: woods }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(again()).toEqual(woods);
            expect(follow).toHaveBeenCalledTimes(1);
            rejoin.followRejoinedParty(vi.fn());
            expect(rejoin.followPending()).toBe(false);
        });

        it('lets a rejoin follow hear the run a locate filtered out', async () => {
            session.leaveParty();
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            const found = watch(rejoin.locatePartyRun('tiny-woods'));
            session.onWhereabouts?.({ location: 'dungeon', run: cave }, FRIEND);
            await vi.advanceTimersByTimeAsync(0);
            expect(follow).toHaveBeenCalledExactlyOnceWith(cave);
            expect(found()).toBe('pending');
        });
    });

    describe('whether a follow is still owed — what the Expedition Board waits on', () => {
        const dungeonAnswer: RunStartPayload = { dungeonId: 'tiny-woods', runSeed: 99, floor: 3 };

        /** Resolved yet? Read after the microtasks it would resolve in have run. */
        function watch(promise: Promise<void>): () => boolean {
            let settled = false;
            void promise.then(() => (settled = true));
            return () => settled;
        }

        async function flush(): Promise<void> {
            await vi.advanceTimersByTimeAsync(0);
        }

        it('owes nothing when there was nothing to rejoin (idle)', async () => {
            rejoin.attemptRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(rejoin.status()).toBe('idle');
            expect(rejoin.followPending()).toBe(false);
            const settled = watch(rejoin.whenFollowSettled());
            await flush();
            expect(settled()).toBe(true);
            expect(follow).not.toHaveBeenCalled();
        });

        it('owes an answer from the moment the hub asks, while the window is still open', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            rejoin.followRejoinedParty(vi.fn());
            expect(rejoin.followPending()).toBe(true);
            const settled = watch(rejoin.whenFollowSettled());
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs - 1);
            expect(settled()).toBe(false);
        });

        it('settles on a dungeon answer, only AFTER the caller has heard it', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const order: string[] = [];
            rejoin.followRejoinedParty(run => order.push(`follow ${run?.dungeonId}`));
            void rejoin.whenFollowSettled().then(() => order.push('board'));
            session.peerAppears();
            expect(rejoin.followPending()).toBe(true);
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            expect(rejoin.followPending()).toBe(false);
            await flush();
            expect(order).toEqual(['follow tiny-woods', 'board']);
        });

        it('settles on the hub answer once the whereabouts wait runs out', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            const settled = watch(rejoin.whenFollowSettled());
            session.peerAppears();
            session.onWhereabouts?.({ location: 'hub' }, FRIEND);
            await vi.advanceTimersByTimeAsync(BALANCE.partyWhereaboutsWaitMs - 1);
            expect(settled()).toBe(false);
            await vi.advanceTimersByTimeAsync(1);
            expect(settled()).toBe(true);
            expect(follow).toHaveBeenCalledExactlyOnceWith(null);
        });

        it('settles when the window closes empty', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            rejoin.followRejoinedParty(vi.fn());
            const settled = watch(rejoin.whenFollowSettled());
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('empty');
            expect(settled()).toBe(true);
            expect(rejoin.followPending()).toBe(false);
        });

        it('owes nothing to a hub entry that finds the window already empty', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('empty');
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(rejoin.followPending()).toBe(false);
            const settled = watch(rejoin.whenFollowSettled());
            await flush();
            expect(settled()).toBe(true);
            expect(follow).not.toHaveBeenCalled();
        });

        it('owes nothing to the next hub entry once the follow was given (already followed)', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            session.peerAppears();
            rejoin.followRejoinedParty(vi.fn());
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            // Home from the expedition: the square asks again, the latch holds.
            const second = vi.fn();
            rejoin.followRejoinedParty(second);
            expect(rejoin.followPending()).toBe(false);
            const settled = watch(rejoin.whenFollowSettled());
            await flush();
            expect(settled()).toBe(true);
            expect(second).not.toHaveBeenCalled();
        });

        it('settles when the player cancels the rejoin it was waiting behind', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            const settled = watch(rejoin.whenFollowSettled());
            rejoin.cancel();
            await flush();
            expect(settled()).toBe(true);
            expect(rejoin.followPending()).toBe(false);
            // …and a board that opened is not then pulled out from under.
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs * 2);
            expect(follow).not.toHaveBeenCalled();
        });

        it('settles when a party that filled our seat refuses us', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            rejoin.followRejoinedParty(vi.fn());
            const settled = watch(rejoin.whenFollowSettled());
            session.refusedAsFull();
            await flush();
            expect(rejoin.status()).toBe('full');
            expect(settled()).toBe(true);
        });

        it('owes an answer again while a Try again window could still find the party', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.followPending()).toBe(false);

            rejoin.tryAgain();
            await Promise.resolve();
            TestBed.tick();
            expect(rejoin.followPending()).toBe(true);
            const settled = watch(rejoin.whenFollowSettled());
            session.peerAppears();
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            await flush();
            expect(settled()).toBe(true);
            expect(follow).toHaveBeenLastCalledWith(dungeonAnswer);
        });
    });

    describe('the page going away and coming back', () => {
        function pageTransition(type: 'pagehide' | 'pageshow', persisted: boolean): void {
            const event = new Event(type);
            Object.defineProperty(event, 'persisted', { value: persisted });
            window.dispatchEvent(event);
            TestBed.tick();
        }

        // A page that is kept closes Dexie's change channel too, and only the
        // page's return opens it again. Specs share one process, so a hide
        // left open here failed the next file that writes a real database.
        afterEach(() => pageTransition('pageshow', true));

        it('says goodbye to the party on pagehide, and keeps the code for the reload', () => {
            session.joinParty('QK7PW3');
            session.peerAppears();
            const leaves = session.leaves;
            pageTransition('pagehide', false);
            expect(session.leaves).toBe(leaves + 1);
            expect(session.isActive()).toBe(false);
            expect(recallParty()?.code).toBe('QK7PW3');
        });

        it('logs every pagehide, in a party or not, with whether the page is kept', () => {
            pageTransition('pagehide', false);
            session.joinParty('QK7PW3');
            pageTransition('pagehide', true);
            expect(eventLog.page.mock.calls).toEqual([['pagehide persisted=false'], ['pagehide persisted=true']]);
        });

        it('touches nothing on pagehide outside a party', () => {
            const leaves = session.leaves;
            pageTransition('pagehide', false);
            expect(session.leaves).toBe(leaves);
            expect(recallParty()).toBeNull();
        });

        it('rejoins when the page comes back from the back/forward cache', async () => {
            session.joinParty('QK7PW3');
            session.peerAppears();
            pageTransition('pagehide', true);
            pageTransition('pageshow', true);
            await Promise.resolve();
            TestBed.tick();
            expect(session.joined).toEqual(['QK7PW3', 'QK7PW3']);
            expect(rejoin.status()).toBe('rejoining');
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
        });

        it('does not rejoin on an ordinary pageshow, or one after a pagehide that left nothing', async () => {
            pageTransition('pageshow', false);
            pageTransition('pagehide', true);
            pageTransition('pageshow', true);
            await Promise.resolve();
            expect(session.joined).toEqual([]);
        });

        it('abandons its own window on pagehide rather than letting it fire into a restored page', async () => {
            rememberParty('QK7PW3');
            await startRejoin();
            pageTransition('pagehide', true);
            expect(rejoin.status()).toBe('idle');
            await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
            expect(rejoin.status()).toBe('idle');
            expect(recallParty()?.code).toBe('QK7PW3');
        });
    });

    describe('a page hidden and shown again', () => {
        let visibility: DocumentVisibilityState;

        beforeEach(() => {
            visibility = 'visible';
            vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
        });

        function setVisibility(next: DocumentVisibilityState): void {
            visibility = next;
            document.dispatchEvent(new Event('visibilitychange'));
        }

        it('logs every visibility change with the relay sockets at that moment, in a party or not', () => {
            setVisibility('hidden');
            setVisibility('visible');
            expect(eventLog.page.mock.calls).toEqual([['hidden'], ['visible']]);
            expect(eventLog.relaySockets).toHaveBeenCalledTimes(2);
            expect(eventLog.relaySockets.mock.lastCall![0]()).toBe(relaySockets);
        });

        it('leaves the party alone: a hidden host can still be found (Trystero 0.27 brings the relays back)', () => {
            session.joinParty('QK7PW3');
            session.peerAppears();
            setVisibility('hidden');
            expect(session.shareCode()).toBe('QK7PW3');
            setVisibility('visible');
            expect(session.joined).toEqual(['QK7PW3']);
        });
    });
});

/**
 * Trystero builds its pooled offers at `joinRoom`, so a TURN set that lands
 * after the join's bound never reaches them (#1406 audit §3.4). The service
 * is built at boot, long before the hub entry that rejoins, and fetches the
 * set in that gap.
 */
describe('PartyRejoinService — the TURN set is fetched before the rejoin', () => {
    let prefetch: ReturnType<typeof vi.fn>;
    let session: FakeSession;

    function build(): PartyRejoinService {
        prefetch = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: PartySessionService, useClass: FakeSession },
                { provide: RELAY_SOCKETS, useValue: () => ({}) },
                {
                    provide: MpEventLogService,
                    useValue: { system: vi.fn(), rejoin: vi.fn(), page: vi.fn(), relaySockets: vi.fn(), pairingInProgress: vi.fn(() => false) },
                },
                { provide: TurnCredentialsService, useValue: { prefetch } },
            ],
        });
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        const started = TestBed.inject(PartyRejoinService);
        started.start();
        return started;
    }

    afterEach(() => TestBed.resetTestingModule());

    it('asks for it the moment it is built with a remembered party, before any join', () => {
        rememberParty('QK7PW3');
        const rejoin = build();
        expect(prefetch).toHaveBeenCalledTimes(1);
        expect(session.joined).toEqual([]);
        rejoin.attemptRejoin();
        expect(session.joined).toEqual(['QK7PW3']);
    });

    it('asks for nothing when no party is remembered', () => {
        build();
        expect(prefetch).not.toHaveBeenCalled();
    });
});

/**
 * The online-play gate in front of a rejoin (`OnlineConsentService`): the
 * rejoin a reload starts by itself asks nothing and is simply skipped when
 * online play would need asking (the notice changed since, or a ban), with
 * the code kept for the party dialog. Try again is the player's own press,
 * so it asks.
 */
describe('PartyRejoinService — the online-play gate', () => {
    let rejoin: PartyRejoinService;
    let session: FakeSession;
    let consent: { allowedNow: () => boolean; gate: ReturnType<typeof vi.fn>; allowedWithoutAsking: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        vi.useFakeTimers();
        consent = {
            allowedNow: () => false,
            gate: vi.fn(async () => true),
            allowedWithoutAsking: vi.fn(async () => false),
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: PartySessionService, useClass: FakeSession },
                { provide: RELAY_SOCKETS, useValue: () => ({}) },
                {
                    provide: MpEventLogService,
                    useValue: { system: vi.fn(), rejoin: vi.fn(), page: vi.fn(), relaySockets: vi.fn(), pairingInProgress: vi.fn(() => false) },
                },
                { provide: TurnCredentialsService, useValue: { prefetch: vi.fn() } },
                { provide: OnlineConsentService, useValue: consent },
            ],
        });
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        rejoin = TestBed.inject(PartyRejoinService);
        rejoin.start();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('skips the rejoin a reload starts, without asking, when online play is not allowed, and keeps the code', async () => {
        rememberParty('QK7PW3');
        rejoin.attemptRejoin();
        await vi.advanceTimersByTimeAsync(0);
        expect(consent.allowedWithoutAsking).toHaveBeenCalledTimes(1);
        expect(consent.gate).not.toHaveBeenCalled();
        expect(session.joined).toEqual([]);
        expect(rejoin.status()).toBe('idle');
        expect(recallParty()?.code).toBe('QK7PW3');
    });

    it('rejoins without a word when the quiet check allows it', async () => {
        consent.allowedWithoutAsking.mockResolvedValue(true);
        rememberParty('QK7PW3');
        rejoin.attemptRejoin();
        await vi.advanceTimersByTimeAsync(0);
        expect(consent.gate).not.toHaveBeenCalled();
        expect(session.joined).toEqual(['QK7PW3']);
        expect(rejoin.status()).toBe('rejoining');
    });

    it('asks on Try again, the player\'s own press', async () => {
        consent.allowedWithoutAsking.mockResolvedValue(true);
        rememberParty('QK7PW3', Date.now() - 60_000);
        rejoin.attemptRejoin();
        await vi.advanceTimersByTimeAsync(BALANCE.partyRejoinWindowMs);
        expect(rejoin.status()).toBe('empty');
        rejoin.tryAgain();
        await vi.advanceTimersByTimeAsync(0);
        expect(consent.gate).toHaveBeenCalledTimes(1);
        expect(session.joined).toEqual(['QK7PW3', 'QK7PW3']);
    });
});
