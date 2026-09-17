import { TestBed } from '@angular/core/testing';
import { DOJO_DEFAULT_RULESET } from '../../../shared/lib/multiplayer/dojo-ruleset';
import { initialFloorState, upsertPeer } from '../../../shared/lib/multiplayer/floor-state';
import type { FloorSimState } from '../../../shared/lib/multiplayer/floor-state';
import type { FloorEvent, GridPos } from '../../../shared/lib/multiplayer/protocol';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';

/**
 * F2 and F3 (see docs/audit/2026-09-11-p2p-plumbing.md).
 *
 * Both findings are about the same mistake in two directions: the floor used
 * to believe what a payload SAID about where it came from. F2 is peer → host
 * (`envelope.from` is the sender's own claim), F3 is host → peer (any peer
 * could broadcast an event, or replace your whole floor with a snapshot).
 *
 * Every test here feeds a FORGED payload — a well-formed one, sent by the
 * wrong peer — and asserts it changes nothing.
 */

const SELF = 'aaa-self';
const PEER = 'bbb-peer';
const VICTIM = 'ccc-victim';

interface FakePresence {
    peerId: string;
    floor: number;
    location: 'dungeon' | 'hub';
    hp: number;
    maxHp: number;
}

/**
 * Stubbed transport. Trystero is the thing under suspicion, so the fake keeps
 * the one property the fix rests on: the sender id is an ARGUMENT the
 * transport supplies, never a field inside the payload.
 */
class FakeSession {
    readonly selfId = SELF;
    presence: FakePresence[] = [];
    /** Everything this client put on the wire, in order. */
    sent: FloorEvent[] = [];
    snapshotsSent: { state: FloorSimState; to: string }[] = [];
    snapshotRequests = 0;

    peers = () => this.presence;
    peersOnFloor = (floor: number) =>
        this.presence.filter(p => p.location === 'dungeon' && p.floor === floor);
    broadcastFloorEvents = (events: FloorEvent[]) => void this.sent.push(...events);
    sendFloorIntent = () => undefined;
    requestSnapshot = () => void (this.snapshotRequests += 1);
    sendSnapshot = (state: FloorSimState, to: string) =>
        void this.snapshotsSent.push({ state, to });

    onFloorIntent?: (
        envelope: { from: string; intent: unknown; sentAt: number },
        from: string,
    ) => void;
    onFloorEvent?: (event: FloorEvent, from: string) => void;
    onSnapshot?: (state: FloorSimState, from: string) => void;
    onSnapshotRequest?: (from: string) => void;
    onSparArenaState = vi.fn();
}

function dungeonPresence(peerId: string, floor: number): FakePresence {
    return { peerId, floor, location: 'dungeon', hp: 20, maxHp: 20 };
}

describe('FloorSyncService — who a payload came from (F2/F3)', () => {
    let sync: FloorSyncService;
    let session: FakeSession;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useClass: FakeSession }],
        });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    /** Host a floor with PEER and VICTIM on it (SELF has the lowest id). */
    function hostFloor(sparring?: { seats: string[] }): void {
        session.presence = [dungeonPresence(PEER, 1), dungeonPresence(VICTIM, 1)];
        sync.startFloor(
            1,
            sparring ? { ruleset: DOJO_DEFAULT_RULESET, seats: sparring.seats } : undefined,
        );
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: VICTIM, pos: { x: 7, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(true);
        session.sent = [];
    }

    /** Join a floor hosted by someone else (`host` sorts below SELF). */
    function followFloor(host: string): void {
        session.presence = [dungeonPresence(host, 1), dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: host, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 7, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(false);
        session.sent = [];
    }

    it('betting arenas reject spectator gameplay and report their bound reducer state', () => {
        session.presence = [dungeonPresence(PEER, 1), dungeonPresence(VICTIM, 1)];
        sync.startFloor(1, {
            ruleset: DOJO_DEFAULT_RULESET,
            seats: [SELF, VICTIM],
            bettingPoolId: 'pool-one',
        });
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 } },
            { peerId: PEER, pos: { x: 6, y: 5 } },
            { peerId: VICTIM, pos: { x: 7, y: 5 } },
        ]);
        expect(session.onSparArenaState).toHaveBeenLastCalledWith(
            'pool-one',
            expect.objectContaining({
                hostId: SELF,
                match: expect.objectContaining({ seats: [SELF, VICTIM] }),
            }),
        );
        session.sent = [];
        for (const intent of [
            { kind: 'attackHitPeer', targetPeerId: VICTIM, damage: 999 },
            { kind: 'reviveTeammate', targetPeerId: SELF },
            { kind: 'move', to: { x: 5, y: 5 }, swap: true },
            { kind: 'forfeit' },
        ])
            session.onFloorIntent!({ from: SELF, intent, sentAt: 0 }, PEER);
        expect(session.sent).toEqual([]);
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'forfeit' }, sentAt: 0 }, VICTIM);
        expect(session.onSparArenaState).toHaveBeenLastCalledWith(
            'pool-one',
            expect.objectContaining({
                match: expect.objectContaining({ result: { winnerTeam: 'a', reason: 'forfeit' } }),
            }),
        );
        sync.stopFloor();
        expect(session.onSparArenaState).toHaveBeenLastCalledWith('pool-one', null);
    });

    // ─── F2: peer → host ───

    it('F2: an intent is attributed to the transport sender, not to envelope.from', () => {
        hostFloor();
        // PEER sends a move that claims to be VICTIM's.
        session.onFloorIntent!(
            { from: VICTIM, intent: { kind: 'move', to: { x: 9, y: 9 } }, sentAt: 0 },
            PEER,
        );

        const moved = session.sent.filter(e => e.body.kind === 'peerMoved');
        expect(moved).toHaveLength(1);
        // The forgery moves the FORGER. VICTIM's shared position is untouched,
        // so their drift back-stop never warps their real player.
        expect(moved[0].body).toMatchObject({ peerId: PEER, to: { x: 9, y: 9 } });
    });

    it('F2: a forged forfeit cannot concede somebody else’s seat', () => {
        // SELF and VICTIM are the fighters; PEER is a spectator with a
        // modified client. `forfeit` is "always accepted" by design — which is
        // exactly why it must be accepted only FROM the seat conceding.
        hostFloor({ seats: [SELF, VICTIM] });
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'forfeit' }, sentAt: 0 }, PEER);

        expect(session.sent).toEqual([]);
        expect(sync.isEliminated(VICTIM)).toBe(false);
        expect(sync.match()?.result).toBeUndefined();

        // The real seat conceding still works.
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'forfeit' }, sentAt: 0 }, VICTIM);
        expect(session.sent.map(e => e.body.kind)).toContain('peerForfeited');
        expect(sync.isEliminated(VICTIM)).toBe(true);
    });

    // ─── F3: host → peer ───

    it('F3: an event from a peer who is not the host changes nothing', () => {
        followFloor('aaa-host');
        const dropped: GridPos[] = [];
        sync.onPeerItemDropped = at => void dropped.push(at);

        const forged: FloorEvent = {
            seq: 1,
            floor: 1,
            body: {
                kind: 'itemDropped',
                byPeerId: PEER,
                at: { x: 5, y: 6 },
                itemKey: 'reviver_seed',
            },
        };
        // PEER is not the host and never will be (SELF sorts lower than PEER,
        // 'aaa-host' lower than both) — so this is a pure forgery.
        session.onFloorEvent!(forged, PEER);
        expect(dropped).toEqual([]);

        // The very same event from the host is ordered business as usual.
        session.onFloorEvent!(forged, 'aaa-host');
        expect(dropped).toEqual([{ x: 5, y: 6 }]);
    });

    it('F3: a forged itemClaimed cannot subtract items from our run', () => {
        followFloor('aaa-host');
        const rollbacks: { itemKey: string; count: number }[] = [];
        sync.onClaimRejected = (_at, itemKey, count) => void rollbacks.push({ itemKey, count });

        // We optimistically picked a Poké pile up.
        sync.claimItem({ x: 4, y: 4 }, 'poke_money', 300);
        const forged: FloorEvent = {
            seq: 1,
            floor: 1,
            body: {
                kind: 'itemClaimed',
                peerId: PEER,
                at: { x: 4, y: 4 },
                itemKey: 'poke_money',
            },
        };
        session.onFloorEvent!(forged, PEER);
        // Without the sender check this is `earnRunMoney(-300)` on a victim's
        // run, banked at run end.
        expect(rollbacks).toEqual([]);

        // The host saying it is a real lost race, and still rolls back.
        session.onFloorEvent!(forged, 'aaa-host');
        expect(rollbacks).toEqual([{ itemKey: 'poke_money', count: 300 }]);
    });

    it('F3: a snapshot from a non-host cannot replace the floor', () => {
        followFloor('aaa-host');
        expect(sync.round()).toBe(0);

        const forgedState: FloorSimState = {
            ...upsertPeer(initialFloorState(1, PEER), SELF, { x: 1, y: 1 }, 0),
            seq: 99,
            round: 42,
        };
        session.onSnapshot!(forgedState, PEER);
        expect(sync.round()).toBe(0);
        expect(sync.selfSharedPos()).toEqual({ x: 5, y: 5 });

        // The host's snapshot is adopted, because that is the resync path.
        session.onSnapshot!({ ...forgedState, hostId: 'aaa-host' }, 'aaa-host');
        expect(sync.round()).toBe(42);
        expect(sync.selfSharedPos()).toEqual({ x: 1, y: 1 });
    });

    /**
     * The clause that makes the check survivable: a migrated host's FIRST
     * event is its own `hostChanged`, which arrives from a peer we do not call
     * host yet. Our own election is presence-driven, so it is safe evidence —
     * without it, a handover would deadlock every remaining peer.
     */
    it('F3: the host our own presence election picks is allowed to take over', () => {
        // 'zzz-host' hosts; when it leaves, PEER is the lowest id left after
        // SELF… but SELF is lower still, so use a peer below SELF.
        session.presence = [dungeonPresence('zzz-host', 1), dungeonPresence('aaa-next', 1)];
        sync.startFloor(1);
        // 'aaa-next' sorts below SELF, so it is the rightful host already —
        // which is the case this clause covers: a sender we would elect.
        const events: number[] = [];
        sync.onRoundAdvanced = round => void events.push(round);
        session.onFloorEvent!(
            { seq: 1, floor: 1, body: { kind: 'hostChanged', hostId: 'aaa-next' } },
            'aaa-next',
        );
        session.onFloorEvent!(
            { seq: 2, floor: 1, body: { kind: 'roundAdvanced', round: 1 } },
            'aaa-next',
        );
        expect(events).toEqual([1]);
    });
});
