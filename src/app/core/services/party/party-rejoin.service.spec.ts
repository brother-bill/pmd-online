import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PartyWhereabouts, RunStartPayload } from '../../../shared/lib/multiplayer/protocol';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { PartyRejoinService } from './party-rejoin.service';
import { PartySessionService } from './party-session.service';
import type { PresenceLocation } from './party-session.service';
import { forgetParty, recallParty, rememberParty } from './remembered-party';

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

    /** Set false to simulate unreachable signaling. */
    canJoin = true;
    joined: string[] = [];
    leaves = 0;
    whereRequests = 0;
    answers: { payload: PartyWhereabouts; to: string }[] = [];
    location: PresenceLocation = 'hub';
    floor = 0;

    onWhereRequest?: (from: string) => void;
    onWhereabouts?: (payload: PartyWhereabouts, from: string) => void;

    peers = () => this._peers();
    shareCode = this._shareCode.asReadonly();
    isActive = () => this._shareCode() !== null;

    joinParty = (code: string): boolean => {
        this.leaveParty();
        if (!this.canJoin) return false;
        this.joined.push(code);
        this._shareCode.set(code);
        rememberParty(code);
        return true;
    };

    leaveParty = (): void => {
        this.leaves += 1;
        forgetParty();
        this._shareCode.set(null);
        this._peers.set([]);
    };

    requestWhereabouts = () => void (this.whereRequests += 1);
    sendWhereabouts = (payload: PartyWhereabouts, to: string) =>
        void this.answers.push({ payload, to });
    localWhereabouts = () => ({ location: this.location, floor: this.floor });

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

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useClass: FakeSession }],
        });
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        run = TestBed.inject(DungeonRunService);
        rejoin = TestBed.inject(PartyRejoinService);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('trying the remembered room', () => {
        it('does nothing at all when no party was remembered', () => {
            rejoin.attemptRejoin();
            expect(session.joined).toEqual([]);
            expect(rejoin.status()).toBe('idle');
            expect(rejoin.notifying()).toBe(false);
        });

        it('joins the remembered code and says so while it waits', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            expect(session.joined).toEqual(['QK7PW3']);
            expect(rejoin.status()).toBe('rejoining');
            expect(rejoin.code()).toBe('QK7PW3');
            expect(rejoin.notifying()).toBe(true);
        });

        it('settles as rejoined the moment any peer speaks', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            session.peerAppears();
            expect(rejoin.status()).toBe('rejoined');
            // …and the wait timer can no longer pull the rug out.
            vi.advanceTimersByTime(BALANCE.partyRejoinPeerWaitMs * 2);
            expect(rejoin.status()).toBe('rejoined');
            expect(session.isActive()).toBe(true);
        });

        it('treats a room nobody is in as a failure, and clears the code', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            // The room "joined" fine — that is exactly the trap.
            expect(session.isActive()).toBe(true);
            vi.advanceTimersByTime(BALANCE.partyRejoinPeerWaitMs);
            expect(rejoin.status()).toBe('empty');
            expect(session.isActive()).toBe(false);
            expect(recallParty()).toBeNull();
        });

        it('keeps the code when it is the network that is down, not the party', () => {
            rememberParty('QK7PW3');
            session.canJoin = false;
            rejoin.attemptRejoin();
            expect(rejoin.status()).toBe('offline');
            expect(recallParty()?.code).toBe('QK7PW3');
        });

        it('tries once per session, even though the hub calls it on every entry', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            session.peerAppears();
            rejoin.attemptRejoin();
            expect(session.joined).toEqual(['QK7PW3']);
        });

        it('leaves an already-active party alone', () => {
            session.joinParty('AB2CD3');
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            expect(session.shareCode()).toBe('AB2CD3');
            expect(rejoin.status()).toBe('idle');
        });

        it('can be cancelled by a player who refreshed in order to leave', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            rejoin.cancel();
            expect(session.isActive()).toBe(false);
            expect(recallParty()).toBeNull();
            expect(rejoin.status()).toBe('idle');
            // Cancelling must not leave a timer that fires into the next scene.
            vi.advanceTimersByTime(BALANCE.partyRejoinPeerWaitMs * 2);
            expect(rejoin.status()).toBe('idle');
        });

        it('can be dismissed without leaving the party', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            session.peerAppears();
            rejoin.dismiss();
            expect(rejoin.notifying()).toBe(false);
            expect(session.isActive()).toBe(true);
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
                run: { dungeonId: 'tiny-woods', runSeed: 4242, floor: 4 },
            });
        });

        it('never drags a stranger into a spar', () => {
            session.location = 'dungeon';
            session.floor = 1;
            run.startSparring({ seed: 7, ruleset: { mode: '1v1' } as never, seats: [SELF] });
            session.onWhereRequest?.(FRIEND);
            expect(session.answers[0].payload).toEqual({ location: 'dungeon' });
        });
    });

    describe('following the party to where it actually is', () => {
        function rejoinSuccessfully(): void {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            session.peerAppears();
        }

        const dungeonAnswer: RunStartPayload = {
            dungeonId: 'tiny-woods',
            runSeed: 99,
            floor: 3,
        };

        it('asks the party rather than restoring our own last scene', () => {
            rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            expect(session.whereRequests).toBe(1);
            expect(follow).not.toHaveBeenCalled();
            session.onWhereabouts?.({ location: 'dungeon', run: dungeonAnswer }, FRIEND);
            expect(follow).toHaveBeenCalledWith(dungeonAnswer);
        });

        it('waits out the window for a dungeon answer before settling on the hub', () => {
            rejoinSuccessfully();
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

        it('lands on the hub when nobody claims a run', () => {
            rejoinSuccessfully();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            session.onWhereabouts?.({ location: 'hub' }, FRIEND);
            vi.advanceTimersByTime(BALANCE.partyWhereaboutsWaitMs);
            expect(follow).toHaveBeenCalledWith(null);
        });

        it('waits for the rejoin to settle before asking', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            // Nothing on the wire yet: the mesh is still coming up, and a
            // request sent into it reaches nobody (the `CHAT_HOLD_MS` window).
            expect(session.whereRequests).toBe(0);
            session.peerAppears();
            expect(session.whereRequests).toBe(1);
        });

        it('asks nothing when the rejoin failed', () => {
            rememberParty('QK7PW3');
            rejoin.attemptRejoin();
            const follow = vi.fn();
            rejoin.followRejoinedParty(follow);
            vi.advanceTimersByTime(BALANCE.partyRejoinPeerWaitMs);
            expect(session.whereRequests).toBe(0);
            expect(follow).toHaveBeenCalledWith(null);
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

        it('is a one-shot — a second hub entry does not re-ask', () => {
            rejoinSuccessfully();
            rejoin.followRejoinedParty(vi.fn());
            rejoin.followRejoinedParty(vi.fn());
            expect(session.whereRequests).toBe(1);
        });
    });
});
