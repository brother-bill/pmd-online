vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FloorEventJournal } from '../lib/floor-event-journal';
import { TestBed } from '@angular/core/testing';
import { DOJO_DEFAULT_RULESET } from '../lib/dojo-ruleset';
import { initialFloorState, upsertPeer } from '../lib/floor-state';
import type { FloorSimState } from '../lib/floor-state';
import {
    FLOOR_SWEEP_INTERVAL_MS,
    INTENT_RESEND_INTERVAL_MS,
    INTENT_RESEND_MAX_TRIES,
    SWEEP_STRIKES_GONE,
    SWEEP_STRIKES_HUB,
} from '../lib/protocol';
import type { FloorEvent, FloorHistoryPage, GridPos, IntentEnvelope } from '../lib/protocol';
import { FloorSyncService } from './floor-sync.service';
import type { HostStrikeOutcome } from '../lib/floor-host';
import { PartySessionService } from './party-session.service';
import {
    FAKE_SELF_ID,
    FakeNet,
    FakeSession,
    dungeonPresence,
    roundEngine,
} from '../../../../testing/floor-sync-net.harness';
import type { FakePresence } from '../../../../testing/floor-sync-net.harness';

/**
 * F2 and F3 (see records/audit/2026-09-11-p2p-plumbing.md).
 *
 * Both findings are about the same mistake in two directions: the floor used
 * to believe what a payload SAID about where it came from. F2 is peer → host
 * (`envelope.from` is the sender's own claim), F3 is host → peer (any peer
 * could broadcast an event, or replace your whole floor with a snapshot).
 *
 * Every test here feeds a FORGED payload — a well-formed one, sent by the
 * wrong peer — and asserts it changes nothing.
 */

const SELF = FAKE_SELF_ID;
const PEER = 'bbb-peer';
const VICTIM = 'ccc-victim';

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

    it('routes peer escort damage to the host and carries living escorts across a floor stop', () => {
        session.presence = [dungeonPresence(PEER, 2)];
        const escort = {
            escortId: 'escort-daily-escort',
            missionId: 'daily-escort',
            species: 'Bidoof',
            level: 8,
            pos: { x: 3, y: 4 },
            dir: 'down',
            hp: 16,
            maxHp: 20,
        };
        sync.startFloor(2, undefined, { missionIds: ['daily-escort'], escorts: [escort] });
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        const applyDamage = vi.fn();
        sync.onEscortDamageIntent = applyDamage;
        session.onFloorIntent!(
            {
                from: PEER,
                seq: 1,
                intent: { kind: 'damageEscort', escortId: escort.escortId, damage: 5 },
                sentAt: 0,
            },
            PEER,
        );
        expect(applyDamage).toHaveBeenCalledWith(escort.escortId, 5, PEER);

        sync.hostCarryEscorts();
        sync.stopFloor(true);
        const carried = sync.carriedEscort(escort.escortId)!;
        expect(carried).toMatchObject({
            missionId: 'daily-escort',
            hp: 16,
            pos: { x: 3, y: 4 },
            dir: 'down',
        });

        sync.startFloor(3, undefined, {
            missionIds: ['daily-escort'],
            escorts: [carried],
        });
        expect(sync.escortStates()[escort.escortId]).toMatchObject({
            missionId: 'daily-escort',
            level: 8,
            dir: 'down',
            hp: 16,
            maxHp: 20,
        });
        expect(session.sent.some(event => event.body.kind === 'escortsCarried')).toBe(true);
    });

    it('a host revive of a fallen escort reaches the carry and every puppet (Discord dec7)', () => {
        session.presence = [dungeonPresence(PEER, 2)];
        const escort = {
            escortId: 'escort-daily-escort',
            missionId: 'daily-escort',
            species: 'Bidoof',
            level: 8,
            pos: { x: 3, y: 4 },
            dir: 'down',
            hp: 16,
            maxHp: 20,
        };
        sync.startFloor(2, undefined, { missionIds: ['daily-escort'], escorts: [escort] });
        expect(sync.isHosting()).toBe(true);
        session.sent = [];

        // The KO is ordered as the hit lands; the seed question comes after.
        sync.hostDefeatEscort(escort.escortId);
        sync.hostReviveEscort(escort.escortId, 20);
        expect(session.sent.map(event => event.body)).toEqual([
            { kind: 'escortDefeated', escortId: escort.escortId },
            { kind: 'escortRevived', escortId: escort.escortId, hp: 20 },
        ]);
        expect(sync.escortStates()[escort.escortId]).toMatchObject({ hp: 20 });
        expect(sync.escortStates()[escort.escortId]?.defeated).toBeUndefined();

        sync.hostCarryEscorts();
        sync.stopFloor(true);
        expect(sync.carriedEscort(escort.escortId)).toMatchObject({ missionId: 'daily-escort', hp: 20 });
    });

    it('a revive before any KO was ordered is only the escort\'s new HP', () => {
        session.presence = [dungeonPresence(PEER, 2)];
        const escort = {
            escortId: 'escort-daily-escort',
            missionId: 'daily-escort',
            species: 'Bidoof',
            level: 8,
            pos: { x: 3, y: 4 },
            dir: 'down',
            hp: 16,
            maxHp: 20,
        };
        sync.startFloor(2, undefined, { missionIds: ['daily-escort'], escorts: [escort] });
        session.sent = [];

        sync.hostReviveEscort(escort.escortId, 20);

        expect(session.sent.map(event => event.body)).toEqual([
            { kind: 'escortHpSet', escortId: escort.escortId, hp: 20 },
        ]);
    });

    it('does not advance the floor event sequence when there are no living escorts to carry', () => {
        hostFloor();

        sync.hostCarryEscorts();

        expect(session.sent.some(event => event.body.kind === 'escortsCarried')).toBe(false);
    });

    it('replays host escort movement, HP and defeat on a non-host client', () => {
        const escort = {
            escortId: 'escort-daily-escort',
            missionId: 'daily-escort',
            species: 'Bidoof',
            level: 8,
            pos: { x: 3, y: 4 },
            dir: 'down',
            hp: 16,
            maxHp: 20,
        };
        (session as unknown as { selfId: string }).selfId = PEER;
        session.presence = [dungeonPresence(SELF, 2)];
        sync.startFloor(2, undefined, { missionIds: ['daily-escort'], escorts: [escort] });
        expect(sync.isHosting()).toBe(false);
        const moved = vi.fn();
        const hpSet = vi.fn();
        const defeated = vi.fn();
        sync.onEscortMoved = moved;
        sync.onEscortHpSet = hpSet;
        sync.onEscortDefeated = defeated;

        session.onFloorEvent!({
            seq: 1,
            floor: 2,
            body: { kind: 'escortMoved', escortId: escort.escortId, to: { x: 4, y: 4 }, direction: 'right' },
        }, SELF);
        session.onFloorEvent!({
            seq: 2,
            floor: 2,
            body: { kind: 'escortHpSet', escortId: escort.escortId, hp: 9 },
        }, SELF);
        session.onFloorEvent!({
            seq: 3,
            floor: 2,
            body: { kind: 'escortDefeated', escortId: escort.escortId },
        }, SELF);

        expect(moved).toHaveBeenCalledExactlyOnceWith(escort.escortId, { x: 4, y: 4 }, 'right');
        expect(hpSet).toHaveBeenCalledExactlyOnceWith(escort.escortId, 9);
        expect(defeated).toHaveBeenCalledExactlyOnceWith(escort.escortId);

        // The host's Reviver Seed: the callback runs with the shared state
        // already alive, which is what the scene stands its copy up from.
        let aliveWhenTold: boolean | undefined;
        sync.onEscortRevived = vi.fn(() => {
            const live = sync.escortStates()[escort.escortId];
            aliveWhenTold = !live?.defeated && (live?.hp ?? 0) > 0;
        });
        session.onFloorEvent!({
            seq: 4,
            floor: 2,
            body: { kind: 'escortRevived', escortId: escort.escortId, hp: 20 },
        }, SELF);
        expect(sync.onEscortRevived).toHaveBeenCalledExactlyOnceWith(escort.escortId, 20);
        expect(aliveWhenTold).toBe(true);
    });

    it('orders an enemy escort hit before its HP clamp and defeat event', () => {
        const escort = {
            escortId: 'escort-daily-escort',
            missionId: 'daily-escort',
            species: 'Bidoof',
            level: 8,
            pos: { x: 3, y: 4 },
            dir: 'down',
            hp: 16,
            maxHp: 20,
        };
        session.presence = [dungeonPresence(PEER, 2)];
        sync.startFloor(2, undefined, { missionIds: ['daily-escort'], escorts: [escort] });

        sync.hostAnnounceEnemyAction(
            'enemy-one', 'attack', 'left', undefined, 'Tackle', { x: 4, y: 4 },
            [{ targetEscortId: escort.escortId, damage: 16 }],
        );
        sync.hostSetEscortHp(escort.escortId, 0);
        sync.hostDefeatEscort(escort.escortId);

        expect(session.sent.map(event => event.body.kind).filter(kind =>
            kind === 'enemyActed' || kind === 'escortHpSet' || kind === 'escortDefeated',
        )).toEqual(['enemyActed', 'escortHpSet', 'escortDefeated']);
        expect(sync.escortStates()[escort.escortId]).toMatchObject({ hp: 0, defeated: true });
    });

    it('elects an expected co-op arrival before acknowledging any local sequence', () => {
        const arriving = '000-loading-host';
        session.presence = [{ ...dungeonPresence(arriving, 0), location: 'hub' }];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: arriving, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(false);
        sync.submitIntent({ kind: 'move', to: { x: 5, y: 6 } });
        expect(session.intentsSent.at(-1)?.seq).toBe(1);
        expect(sync.intentDeliveryStats().pending).toBe(1);
        session.presence = [dungeonPresence(arriving, 1)];
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        expect(sync.intentDeliveryStats().pending).toBe(1);
    });

    it('expires an expected co-op arrival that stays in the hub', () => {
        const arriving = '000-loading-host';
        session.presence = [{ ...dungeonPresence(arriving, 0), location: 'hub' }];
        sync.startFloor(1);
        sync.seedExpectedPeers([{ peerId: arriving, pos: { x: 6, y: 5 } }]);
        expect(sync.isHosting()).toBe(false);
        vi.setSystemTime(Date.now() + FLOOR_SWEEP_INTERVAL_MS * 10);
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(true);
    });

    it('keeps the lobby host through arena loading, then handles its departure normally', () => {
        const opener = '000-opener';
        session.presence = [{ ...dungeonPresence(opener, 0), location: 'hub' }];
        sync.startFloor(1, {
            ruleset: DOJO_DEFAULT_RULESET,
            seats: [opener, SELF],
            bettingPoolId: 'pool-loading',
        });
        expect(session.onSparArenaState).toHaveBeenLastCalledWith('pool-loading',
            expect.objectContaining({ hostId: opener }));
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        session.presence = [dungeonPresence(opener, 1)];
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        session.presence = [{ ...dungeonPresence(opener, 0), location: 'hub' }];
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(true);

        // The arrival grace is spar-only and must not leak to a later co-op floor.
        sync.startFloor(1);
        expect(sync.isHosting()).toBe(true);
    });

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

    // ─── doc 39 §2.11 part 2: a seat that never ARRIVED is not a forfeit ───

    it('never forfeits a seat whose dojoStart never landed (it never reached the arena)', async () => {
        // VICTIM is seated but still standing in the lobby: its dojoStart was
        // dropped. Its presence says hub, and it never once said this floor.
        session.presence = [
            dungeonPresence(PEER, 1),
            { peerId: VICTIM, floor: 0, location: 'hub', hp: 20, maxHp: 20 },
        ];
        sync.startFloor(1, { ruleset: DOJO_DEFAULT_RULESET, seats: [SELF, VICTIM] });
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: VICTIM, pos: { x: 7, y: 5 }, roomIndex: 0 },
        ]);
        session.sent = [];

        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * 10);

        const kinds = session.sent.map(event => event.body.kind);
        expect(kinds).not.toContain('peerForfeited');
        expect(kinds).not.toContain('matchEnded');
        expect(sync.match()?.result).toBeUndefined();
        expect(sync.match()?.forfeited).toEqual([]);
    });

    it('still forfeits a seat that reached the arena and then vanished', async () => {
        hostFloor({ seats: [SELF, VICTIM] });
        // One sweep with VICTIM on the floor: it has ARRIVED.
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        session.presence = session.presence.filter(peer => peer.peerId !== VICTIM);
        session.sent = [];

        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * SWEEP_STRIKES_GONE);

        expect(session.sent.map(event => event.body.kind)).toContain('peerForfeited');
        expect(sync.match()?.result).toEqual({ winnerTeam: 'a', reason: 'forfeit' });
    });

    it.each([true, false])('publishes each game transition before its callback (host=%s)', hosting => {
        const host = hosting ? SELF : '000-host';
        session.presence = [dungeonPresence(hosting ? PEER : host, 1)];
        sync.startFloor(1, {
            ruleset: { ...DOJO_DEFAULT_RULESET, bestOf: 3 },
            seats: hosting ? [SELF, PEER] : [host, SELF],
        });
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: hosting ? PEER : host, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        const ended = vi.fn(() => expect(sync.match()).toMatchObject({
            game: 1, wins: { a: 1 }, result: { winnerTeam: 'a', reason: 'forfeit' },
        }));
        const restarted = vi.fn(() => {
            expect(sync.match()).toMatchObject({ game: 2, wins: { a: 1 }, fainted: [], forfeited: [] });
            expect(sync.match()?.result).toBeUndefined();
            expect(sync.myTurn()).toBe(true);
        });
        sync.onMatchEnded = ended;
        sync.onMatchRestarted = restarted;
        if (hosting) {
            sync.submitIntent({ kind: 'wait' });
            session.onFloorIntent!({ from: PEER, intent: { kind: 'forfeit' }, sentAt: 0 }, PEER);
            expect(sync.requestRematch()).toBe(true);
        } else {
            session.onFloorEvent!({ floor: 1, seq: 1, body: {
                kind: 'matchEnded', game: 1, winnerTeam: 'a', reason: 'forfeit',
            } }, host);
            const restart: FloorEvent = { floor: 1, seq: 2, body: {
                kind: 'matchRestarted', game: 2, round: 0,
            } };
            session.onFloorEvent!(restart, host);
            session.onFloorEvent!({ ...restart, seq: 3 }, host);
        }
        expect(ended).toHaveBeenCalledOnce();
        expect(restarted).toHaveBeenCalledExactlyOnceWith(2);
        sync.stopFloor();
        expect(sync.onMatchEnded).toBeUndefined();
        expect(sync.onMatchRestarted).toBeUndefined();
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
                instanceId: 'i1:1',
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

    it('applies one ordered mission completion on every follower', () => {
        session.presence = [dungeonPresence('aaa-host', 1), dungeonPresence(PEER, 1)];
        sync.startFloor(1, undefined, { missionIds: ['guest-delivery'] });
        const completed = vi.fn();
        sync.onMissionCompleted = completed;
        const event: FloorEvent = {
            seq: 1,
            floor: 1,
            body: {
                kind: 'missionCompleted',
                missionId: 'guest-delivery',
                byPeerId: PEER,
            },
        };

        session.onFloorEvent!(event, 'aaa-host');
        session.onFloorEvent!(event, 'aaa-host');
        expect(completed).toHaveBeenCalledExactlyOnceWith('guest-delivery', PEER);
    });

    /**
     * Leave after a finished request (owner 2026-12-10): a member who
     * answers Leave is off the floor at once, by the host's ordered
     * departure, rather than after the presence sweep's strikes; the rest
     * play on and their log names who left.
     */
    it('takes a member who left after a request off the floor at once, and only once', () => {
        hostFloor();
        const leftRun = vi.fn();
        sync.onPeerLeftRun = leftRun;
        session.onFloorIntent!({ from: PEER, seq: 1, intent: { kind: 'leaveRun' }, sentAt: 0 }, PEER);
        const departures = session.sent.filter(event => event.body.kind === 'peerLeftFloor');
        expect(departures.map(event => event.body)).toEqual([
            { kind: 'peerLeftFloor', peerId: PEER, reason: 'leftRun' },
        ]);
        expect(sync.roundPeers().map(peer => peer.peerId)).not.toContain(PEER);
        // The host's own log line comes from the same ordered event.
        expect(leftRun).toHaveBeenCalledExactlyOnceWith(PEER);

        // A resend (or a second answer) finds nobody to take off.
        session.sent = [];
        session.onFloorIntent!({ from: PEER, seq: 2, intent: { kind: 'leaveRun' }, sentAt: 0 }, PEER);
        expect(session.sent.filter(event => event.body.kind === 'peerLeftFloor')).toEqual([]);
    });

    it('names a teammate who left after a request, never ourselves or a bare departure', () => {
        followFloor('aaa-host');
        const leftRun = vi.fn();
        sync.onPeerLeftRun = leftRun;
        session.onFloorEvent!({ seq: 1, floor: 1, body: { kind: 'peerLeftFloor', peerId: PEER } }, 'aaa-host');
        expect(leftRun).not.toHaveBeenCalled();
        session.onFloorEvent!({ seq: 2, floor: 1, body: {
            kind: 'peerLeftFloor', peerId: SELF, reason: 'leftRun',
        } }, 'aaa-host');
        expect(leftRun).not.toHaveBeenCalled();
    });

    it('a follower names the teammate the host took off for leaving after a request', () => {
        followFloor('aaa-host');
        const leftRun = vi.fn();
        sync.onPeerLeftRun = leftRun;
        const left: FloorEvent = { seq: 1, floor: 1, body: { kind: 'peerLeftFloor', peerId: PEER, reason: 'leftRun' } };
        session.onFloorEvent!(left, 'aaa-host');
        session.onFloorEvent!(left, 'aaa-host');
        expect(leftRun).toHaveBeenCalledExactlyOnceWith(PEER);
    });

    it('sends leaveRun up to the host once, and nothing from a floor it is not on', () => {
        followFloor('aaa-host');
        const sendFloorIntent = vi.spyOn(session, 'sendFloorIntent');
        sync.reportLeftRun();
        expect(sendFloorIntent).toHaveBeenCalledOnce();
        expect(sendFloorIntent.mock.calls[0][0].intent).toEqual({ kind: 'leaveRun' });
        sync.stopFloor();
        sync.reportLeftRun();
        expect(sendFloorIntent).toHaveBeenCalledOnce();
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
                instanceId: 'i1:1',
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

        // The host can repair the same point in history. A snapshot may
        // not skip rounds (it has no personal combat state to replay them).
        session.onSnapshot!({ ...forgedState, hostId: 'aaa-host', seq: 0, round: 0 }, 'aaa-host');
        expect(sync.round()).toBe(0);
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

    it('holds every later event behind the busy round, retaining historical engagement and effects', async () => {
        followFloor('aaa-host');
        const release: (() => void)[] = [];
        const played: { round: number; engaged: boolean; hp: number }[] = [];
        let hp = 10;
        sync.onEnemyHpSet = (_id, value) => { hp = value; };
        sync.onRoundAdvanced = (round, engaged) => {
            played.push({ round, engaged, hp });
            return new Promise<void>(resolve => release.push(resolve));
        };
        let seq = 0;
        const send = (body: FloorEvent['body']) => session.onFloorEvent!({ seq: ++seq, floor: 1, body }, 'aaa-host');
        // A spent action engages us even with no enemy nearby. The advance
        // resets spent, so reading the post-advance state would lose this.
        send({ kind: 'peerWaited', peerId: SELF });
        for (let round = 1; round <= 5; round++) {
            send({ kind: 'roundAdvanced', round });
            send({ kind: 'enemyHpSet', enemyId: 'enemy', hp: 10 - round });
        }
        expect(played).toEqual([{ round: 1, engaged: true, hp: 10 }]);
        expect(sync.myTurn()).toBe(false);
        for (let i = 0; i < 5; i++) {
            release[i]();
            await vi.advanceTimersByTimeAsync(0);
        }
        expect(played).toEqual([
            { round: 1, engaged: true, hp: 10 },
            { round: 2, engaged: false, hp: 9 },
            { round: 3, engaged: false, hp: 8 },
            { round: 4, engaged: false, hp: 7 },
            { round: 5, engaged: false, hp: 6 },
        ]);
        expect(sync.round()).toBe(5);
        expect(hp).toBe(5);
        expect(sync.isCatchingUp()).toBe(false);
    });

    it('waits for replicated combat effects before advancing the next round', async () => {
        followFloor('aaa-host');
        let finish!: () => void;
        sync.onEnemyActed = () => new Promise<void>(resolve => { finish = resolve; });
        const tick = vi.fn();
        sync.onRoundAdvanced = tick;
        session.onFloorEvent!({ seq: 1, floor: 1, body: {
            kind: 'enemyActed', enemyId: 'enemy', action: 'attack', direction: 'down',
        } }, 'aaa-host');
        session.onFloorEvent!({ seq: 2, floor: 1, body: { kind: 'roundAdvanced', round: 1 } }, 'aaa-host');
        expect(tick).not.toHaveBeenCalled();
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(tick).toHaveBeenCalledWith(1, false);
    });

    it('defers peer intents while the host simulates a round, but publishes that round’s enemy outcomes', async () => {
        hostFloor();
        let finish!: () => void;
        sync.onRoundAdvanced = () => new Promise<void>(resolve => { finish = resolve; });
        for (const peer of [SELF, PEER, VICTIM]) {
            session.onFloorIntent!({ from: peer, intent: { kind: 'wait' }, sentAt: 0 }, peer);
        }
        expect(sync.round()).toBe(1);
        session.sent = [];
        session.onFloorIntent!({ from: PEER, intent: { kind: 'wait' }, sentAt: 0 }, PEER);
        expect(session.sent).toEqual([]);
        sync.hostSetEnemyHp('enemy', 7);
        sync.reportEnemyEffect('enemy', ['burn'], {});
        expect(sync.enemyStates()['enemy'].hp).toBe(7);
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(session.sent.map(event => event.body.kind)).toEqual([
            'enemyHpSet', 'enemyEffectSet', 'intentsSeen', 'peerWaited', 'roundAdvanced',
        ]);
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(sync.desync()).toBeNull();
    });

    it('ends the floor when its injector dies, before an outstanding world tick settles', async () => {
        hostFloor();
        sync.seedFloorEnemies([
            { enemyId: 'enemy', pos: { x: 6, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        ]);
        let finish!: () => void;
        sync.onRoundAdvanced = () => new Promise<void>(resolve => { finish = resolve; });
        for (const peer of [SELF, PEER, VICTIM]) {
            session.onFloorIntent!({ from: peer, intent: { kind: 'wait' }, sentAt: 0 }, peer);
        }
        expect(sync.isReplayPending()).toBe(true);
        expect(sync.turnClocks().size).toBeGreaterThan(0);

        // Angular's spec teardown owns the service, even when scene shutdown
        // did not call stopFloor. Its pending effect may settle in a later
        // spec's fake-clock realm, where runAllTimersAsync must stay finite.
        TestBed.resetTestingModule();
        finish();
        await vi.runAllTimersAsync();

        expect(sync.isHosting()).toBe(false);
        expect(sync.appliedSeq()).toBe(-1);
        expect(sync.isReplayPending()).toBe(false);
        expect(sync.turnClocks().size).toBe(0);
        expect(session.onFloorIntent).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('finishes a host event batch before validating an intent submitted by a scene callback', () => {
        hostFloor();
        sync.reportMove({ x: 20, y: 20 });
        sync.reportMove({ x: 21, y: 20 });
        sync.onPeerStepped = () => sync.submitIntent({ kind: 'wait' });
        session.onFloorIntent!({ from: PEER, intent: { kind: 'move', to: { x: 30, y: 30 } }, sentAt: 0 }, PEER);
        expect(sync.desync()).toBeNull();
        expect(session.sent.map(event => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(session.sent.map(event => event.body.kind)).toEqual([
            'peerMoved', 'intentsSeen', 'peerMoved', 'intentsSeen',
            'peerMoved', 'roundAdvanced', 'peerWaited', 'roundAdvanced', 'intentsSeen',
        ]);
    });

    it("hands the scene a strike's timeline, and whose strike an HP belongs to (doc 51 §2)", () => {
        followFloor('aaa-host');
        const seen: unknown[] = [];
        sync.onPeerActed = act => void seen.push(act);
        sync.onEnemyHpSet = (enemyId, hp, byPeerId) => void seen.push({ enemyId, hp, byPeerId });
        const timing = { hitDelayMs: 283, animMs: 667, sfx: { outcome: 'hit' as const, eff: 1.4 } };
        session.onFloorEvent!({
            seq: 1, floor: 1,
            body: { kind: 'peerActed', peerId: PEER, direction: 'up', moveName: 'Ember', ...timing },
        }, 'aaa-host');
        session.onFloorEvent!({
            seq: 2, floor: 1, body: { kind: 'enemyHpSet', enemyId: 'enemy', hp: 3, byPeerId: PEER },
        }, 'aaa-host');
        expect(seen).toEqual([
            { peerId: PEER, direction: 'up', moveName: 'Ember', ...timing },
            { enemyId: 'enemy', hp: 3, byPeerId: PEER },
        ]);
    });

    it('measures one retained intent through loss, retry and ordered acknowledgement', async () => {
        followFloor('aaa-host');
        session.intentsSent = [];
        sync.submitIntent({ kind: 'attack', direction: 'up', moveName: 'Ember' });
        const first = session.intentsSent[0];
        expect(first.seq).toBe(1);
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, oldestAgeMs: 0, maxTries: 1 });

        // Drop the first send. The same payload and seq leave after the
        // bounded cadence; nothing is resubmitted through presentation.
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent).toHaveLength(2);
        expect(session.intentsSent[1]).toEqual(first);
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, resends: 1, maxTries: 2 });

        session.onFloorEvent!(
            { seq: 1, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: 1 } } },
            'aaa-host',
        );
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 0, oldestAgeMs: 0 });
        expect(sync.myTurn()).toBe(true);
    });

    it('does not burn the retry budget while the room transport is absent', async () => {
        followFloor('aaa-host');
        const sent: IntentEnvelope[] = [];
        session.sendFloorIntent = () => false;
        sync.submitIntent({ kind: 'wait' });
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, maxTries: 0, resends: 0 });

        session.sendFloorIntent = envelope => {
            sent.push(envelope);
            return true;
        };
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(sent.map(envelope => envelope.seq)).toEqual([1]);
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, maxTries: 1, resends: 1 });
    });

    it('ignores a delayed intent from the previous floor before reserving its sequence', () => {
        hostFloor();
        const damage = vi.fn();
        sync.onEnemyDamageIntent = damage;
        const envelope = { from: PEER, seq: 1, floor: 0,
            intent: { kind: 'damageEnemy', enemyId: 'enemy-1', damage: 7 }, sentAt: 0 };
        session.onFloorIntent!(envelope, PEER);
        expect(damage).not.toHaveBeenCalled();
        expect(session.sent).toEqual([]);
        session.onFloorIntent!({ ...envelope, floor: 1 }, PEER);
        expect(damage).toHaveBeenCalledOnce();
    });

    it('retains an exhausted sequence through snapshot recovery so later inputs are not stranded', async () => {
        followFloor('aaa-host');
        sync.submitIntent({ kind: 'wait' });
        const first = session.intentsSent[0];
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, giveUps: 1 });
        expect(sync.desync()).toBeNull();
        session.onSnapshot!(initialFloorState(1, 'aaa-host'), 'aaa-host');
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent.at(-1)).toEqual(first);
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, maxTries: 1 });
        session.onFloorEvent!({ seq: 1, floor: 1,
            body: { kind: 'intentsSeen', through: { [SELF]: 1 } } }, 'aaa-host');
        sync.submitIntent({ kind: 'wait' });
        expect(session.intentsSent.at(-1)?.seq).toBe(2);
        expect(sync.intentDeliveryStats().pending).toBe(1);
    });

    it('retires an exhausted action when the recovery snapshot proves it was delivered', async () => {
        followFloor('aaa-host');
        sync.submitIntent({ kind: 'wait' });
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
        const count = session.intentsSent.length;
        session.onSnapshot!({ ...initialFloorState(1, 'aaa-host'), intentSeen: { [SELF]: 1 } }, 'aaa-host');
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent).toHaveLength(count);
        expect(sync.intentDeliveryStats().pending).toBe(0);
        expect(sync.desync()).toBeNull();
    });

    it('reports a failed connection if intent reconciliation never arrives', async () => {
        followFloor('aaa-host');
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            sync.submitIntent({ kind: 'wait' });
            await vi.advanceTimersByTimeAsync(
                (FLOOR_SWEEP_INTERVAL_MS + INTENT_RESEND_INTERVAL_MS) * INTENT_RESEND_MAX_TRIES,
            );
            expect(sync.desync()).toContain('unacknowledged actions');
            expect(sync.myTurn()).toBe(false);
            const count = session.intentsSent.length;
            sync.submitIntent({ kind: 'wait' });
            expect(session.intentsSent).toHaveLength(count);
        } finally { error.mockRestore(); }
    });

    it('reports a pending outbox and a delivery give-up as signals, never through the turn gate (doc 39 §2.12)', async () => {
        followFloor('aaa-host');
        const giveUp = vi.fn();
        sync.onIntentGiveUp = giveUp;
        expect(sync.outboxPending()).toBe(false);
        expect(sync.intentRecovering()).toBe(false);

        sync.submitIntent({ kind: 'wait' });
        expect(sync.outboxPending()).toBe(true);
        expect(sync.intentRecovering()).toBe(false);

        // Exhaust every try: recovery starts, once, and the payload stays.
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
        expect(sync.intentRecovering()).toBe(true);
        expect(sync.outboxPending()).toBe(true);
        expect(giveUp).toHaveBeenCalledOnce();

        // The host's snapshot ends the recovery; its watermark drains the box.
        session.onSnapshot!(initialFloorState(1, 'aaa-host'), 'aaa-host');
        expect(sync.intentRecovering()).toBe(false);
        expect(sync.outboxPending()).toBe(true);
        session.onFloorEvent!({ seq: 1, floor: 1,
            body: { kind: 'intentsSeen', through: { [SELF]: 1 } } }, 'aaa-host');
        expect(sync.outboxPending()).toBe(false);
        expect(giveUp).toHaveBeenCalledOnce();
    });

    it('ends intent recovery on a desync', async () => {
        followFloor('aaa-host');
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            sync.submitIntent({ kind: 'wait' });
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
            expect(sync.intentRecovering()).toBe(true);
            await vi.advanceTimersByTimeAsync(INTENT_RESEND_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
            expect(sync.desync()).toContain('unacknowledged actions');
            expect(sync.intentRecovering()).toBe(false);
        } finally { error.mockRestore(); }
    });

    it('clears both delivery signals when the floor is left', async () => {
        followFloor('aaa-host');
        sync.submitIntent({ kind: 'wait' });
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
        expect(sync.intentRecovering()).toBe(true);
        sync.stopFloor();
        expect(sync.outboxPending()).toBe(false);
        expect(sync.intentRecovering()).toBe(false);
    });

    it('bounds jittered payloads together with their seq window and recovers evicted arrivals', () => {
        hostFloor();
        const damage = vi.fn();
        sync.onEnemyDamageIntent = damage;
        const deliver = (seq: number) => session.onFloorIntent!({ from: PEER, seq,
            intent: { kind: 'damageEnemy', enemyId: 'enemy-1', damage: seq }, sentAt: 0 }, PEER);
        for (let seq = 100; seq >= 2; seq--) deliver(seq);
        expect(sync.intentDeliveryStats().buffered).toBe(32);
        expect(damage).not.toHaveBeenCalled();
        deliver(1);
        expect(damage).toHaveBeenCalledTimes(33);
        expect(sync.intentDeliveryStats().buffered).toBe(0);
        for (let seq = 34; seq <= 100; seq++) deliver(seq);
        expect(damage).toHaveBeenCalledTimes(100);
        expect(damage.mock.calls.map(call => call[1])).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    });

    it('halts on an unrecoverable round gap', () => {
        followFloor('aaa-host');
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const halted = vi.fn();
        const tick = vi.fn();
        sync.onDesync = halted;
        sync.onRoundAdvanced = tick;
        try {
            session.onFloorEvent!({ seq: 1, floor: 1,
                body: { kind: 'roundAdvanced', round: 2 } }, 'aaa-host');
            expect(halted).toHaveBeenCalledOnce();
            expect(error).toHaveBeenCalledOnce();
            expect(sync.desync()).not.toBeNull();
            expect(sync.myTurn()).toBe(false);
            session.onFloorEvent!({ seq: 1, floor: 1, body: { kind: 'roundAdvanced', round: 1 } }, 'aaa-host');
            expect(tick).not.toHaveBeenCalled();
        } finally {
            error.mockRestore();
        }
    });

    it('takes the host\'s floor out of a snapshot at our own place in the stream but another round', () => {
        followFloor('aaa-host');
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const halted = vi.fn();
        const rebased = vi.fn();
        const adopted = vi.fn();
        const noted = vi.spyOn(sync['eventLog'], 'noteFloorDesync');
        const resynced = vi.spyOn(sync['eventLog'], 'noteFloorResync');
        sync.onDesync = halted;
        sync.onRoundRebased = rebased;
        sync.onFloorAdopted = adopted;
        try {
            session.onSnapshot!({ ...initialFloorState(1, 'aaa-host'), seq: 0, round: 5 }, 'aaa-host');
            expect(halted).not.toHaveBeenCalled();
            expect(sync.round()).toBe(5);
            expect(rebased).toHaveBeenCalledWith(5);
            expect(adopted).toHaveBeenCalledWith(expect.objectContaining({ round: 5 }), 'resync');
            expect(sync.isCatchingUp()).toBe(false);
            // Healed, and still on record.
            expect(noted).toHaveBeenCalledWith('desync', 0, undefined, { cause: 'snapshot-gap', floor: 1, stopped: false });
            expect(resynced).toHaveBeenCalledWith('yes', 0);
        } finally {
            warned.mockRestore();
            noted.mockRestore();
            resynced.mockRestore();
        }
    });

    function answerHistory(events: FloorEvent[], throughSeq = events[events.length - 1]?.seq ?? 0): FloorHistoryPage {
        const { request } = session.historyRequests[session.historyRequests.length - 1]!;
        const page = { ...request, throughSeq, events };
        session.onFloorHistoryPage!(page, 'aaa-host');
        return page;
    }

    it('recovers historical combat and engagement in order, closing input until the final effect finishes', async () => {
        followFloor('aaa-host');
        let hp = 20;
        const played: string[] = [];
        const releases: (() => void)[] = [];
        const recoveryChanged = vi.fn();
        sync.onRecoveryChanged = recoveryChanged;
        sync.onDesync = vi.fn();
        sync.onPeerAttackApplied = (_target, _by, hit) => {
            hp -= hit.damage;
            played.push(`hit:${hp}`);
            return new Promise<void>(resolve => releases.push(resolve));
        };
        sync.onRoundAdvanced = (round, engaged) => {
            played.push(`round:${round},engaged:${engaged},hp:${hp}`);
            return new Promise<void>(resolve => releases.push(resolve));
        };
        const history: FloorEvent[] = [
            { seq: 1, floor: 1, body: { kind: 'peerWaited', peerId: SELF } },
            { seq: 2, floor: 1, body: { kind: 'peerAttackApplied', targetPeerId: SELF, byPeerId: PEER, damage: 4 } },
            { seq: 3, floor: 1, body: { kind: 'roundAdvanced', round: 1 } },
            { seq: 4, floor: 1, body: { kind: 'peerAttackApplied', targetPeerId: SELF, byPeerId: PEER, damage: 2 } },
        ];
        session.onFloorEvent!(history[0], 'aaa-host');
        session.onFloorEvent!(history[2], 'aaa-host');
        expect(sync.recovering()).toBe(true);
        expect(sync.myTurn()).toBe(false);
        expect(session.historyRequests).toEqual([{ request: { floor: 1, requestId: 1, afterSeq: 1 }, to: 'aaa-host' }]);
        const page = answerHistory(history.slice(1, 3));
        expect(played).toEqual(['hit:16']);
        // A live event arrives during replay. It must follow the replayed tick.
        session.onFloorEvent!(history[3], 'aaa-host');
        session.onFloorHistoryPage!(page, 'aaa-host'); // duplicate response
        releases[0]();
        await vi.advanceTimersByTimeAsync(0);
        expect(played).toEqual(['hit:16', 'round:1,engaged:true,hp:16']);
        expect(session.historyRequests).toHaveLength(1);
        releases[1]();
        await vi.advanceTimersByTimeAsync(0);
        expect(session.historyRequests[session.historyRequests.length - 1]?.request.afterSeq).toBe(3);
        answerHistory([history[3]]);
        expect(sync.myTurn()).toBe(false);
        releases[2]();
        await vi.advanceTimersByTimeAsync(0);
        expect(played).toEqual(['hit:16', 'round:1,engaged:true,hp:16', 'hit:14']);
        expect(sync.recovering()).toBe(false);
        expect(sync.isCatchingUp()).toBe(false);
        expect(sync.myTurn()).toBe(true);
        expect(recoveryChanged.mock.calls).toEqual([[true], [false]]);
        expect(sync.onDesync).not.toHaveBeenCalled();
        for (const event of history) session.onFloorEvent!(event, 'aaa-host');
        expect(hp).toBe(14);
    });

    it.each(['snapshot', 'hash'])('recovers a missing tail reported by a %s without installing future state', kind => {
        followFloor('aaa-host');
        const tick = vi.fn();
        sync.onRoundAdvanced = tick;
        if (kind === 'snapshot') {
            session.onSnapshot!({ ...initialFloorState(1, 'aaa-host'), seq: 1, round: 1 }, 'aaa-host');
        } else {
            session.onFloorEvent!({ seq: 1, floor: 1, body: { kind: 'stateHash', hash: 0 } }, 'aaa-host');
        }
        expect(sync.round()).toBe(0);
        expect(sync.selfSharedPos()).toEqual({ x: 5, y: 5 });
        answerHistory([{ seq: 1, floor: 1, body: { kind: 'roundAdvanced', round: 1 } }]);
        expect(tick).toHaveBeenCalledExactlyOnceWith(1, false);
        expect(sync.recovering()).toBe(false);
    });

    it('serves bounded pages only for the active hosted floor, retaining follower history through migration', () => {
        followFloor('aaa-host');
        const event: FloorEvent = { seq: 1, floor: 1, body: { kind: 'peerWaited', peerId: PEER } };
        session.onFloorEvent!(event, 'aaa-host');
        const request = { floor: 1, requestId: 1, afterSeq: 0 };
        session.onFloorHistoryRequest!(request, PEER);
        expect(session.historyPages).toEqual([]);
        session.presence = [dungeonPresence(PEER, 1)];
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(true);
        session.onFloorHistoryRequest!({ ...request, floor: 2 }, PEER);
        expect(session.historyPages).toEqual([]);
        session.onFloorHistoryRequest!(request, PEER);
        expect(session.historyPages[0]).toMatchObject({ to: PEER, page: {
            ...request, throughSeq: 2, events: [event, { seq: 2, body: { kind: 'hostChanged', hostId: SELF } }],
        } });
        sync.startFloor(2);
        session.onFloorHistoryRequest!({ ...request, floor: 2 }, PEER);
        expect(session.historyPages[session.historyPages.length - 1]?.page.events).toEqual([]);
    });

    it('journals whole host batches before an asynchronous world tick finishes', async () => {
        hostFloor();
        let finish!: () => void;
        sync.onRoundAdvanced = () => new Promise<void>(resolve => { finish = resolve; });
        sync.submitIntent({ kind: 'wait' });
        sync.hostSetEnemyHp('enemy', 7);
        session.onFloorHistoryRequest!({ floor: 1, requestId: 1, afterSeq: 0 }, PEER);
        expect(session.historyPages[0].page.events).toEqual(session.sent);
        finish();
        await vi.advanceTimersByTimeAsync(0);
    });

    it('fetches multiple pages without replaying a prefix or reopening input between pages', () => {
        followFloor('aaa-host');
        const journal = new FloorEventJournal();
        const total = BALANCE.floorEventReplayPageSize + 1;
        for (let seq = 1; seq <= total; seq++) {
            journal.record({ seq, floor: 1, body: { kind: 'peerWaited', peerId: PEER } });
        }
        session.onFloorEvent!({ seq: total, floor: 1, body: { kind: 'stateHash', hash: 0 } }, 'aaa-host');
        const first = journal.page(session.historyRequests[0].request, total);
        session.onFloorHistoryPage!(first, 'aaa-host');
        expect(sync.myTurn()).toBe(false);
        expect(session.historyRequests).toHaveLength(2);
        const second = journal.page(session.historyRequests[1].request, total);
        session.onFloorHistoryPage!(second, 'aaa-host');
        expect(sync.myTurn()).toBe(true);
        expect(sync.desync()).toBeNull();
    });

    it('ignores forged, unsolicited, and stale pages across restarts of the same floor', () => {
        followFloor('aaa-host');
        const event: FloorEvent = { seq: 2, floor: 1, body: { kind: 'roundAdvanced', round: 2 } };
        session.onFloorEvent!(event, 'aaa-host');
        const page = { ...session.historyRequests[0].request, throughSeq: 2, events: null };
        session.onFloorHistoryPage!(page, PEER);
        session.onFloorHistoryPage!({ ...page, requestId: 999 }, 'aaa-host');
        session.onFloorHistoryPage!({ ...page, floor: 2 }, 'aaa-host');
        expect(sync.desync()).toBeNull();
        followFloor('aaa-host');
        session.onFloorEvent!(event, 'aaa-host');
        session.onFloorHistoryPage!(page, 'aaa-host');
        expect(sync.recovering()).toBe(true);
        expect(sync.desync()).toBeNull();
        sync.stopFloor();
        expect(session.onFloorHistoryPage).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each(['unavailable', 'timeout', 'round', 'sequence', 'effect'])('stays visibly paused when recovery fails: %s', async kind => {
        followFloor('aaa-host');
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const halted = vi.fn();
        const tick = vi.fn();
        sync.onDesync = halted;
        sync.onRoundAdvanced = tick;
        try {
            session.onFloorEvent!({ seq: 2, floor: 1, body: { kind: 'roundAdvanced', round: 1 } }, 'aaa-host');
            const request = session.historyRequests[0].request;
            if (kind === 'timeout') {
                await vi.advanceTimersByTimeAsync(BALANCE.floorEventReplayTimeoutMs);
            } else if (kind === 'unavailable') {
                session.onFloorHistoryPage!({ ...request, throughSeq: 2, events: null }, 'aaa-host');
            } else {
                if (kind === 'effect') sync.onPeerItemApplied = () => Promise.reject(new Error('scene failed'));
                answerHistory([
                    { seq: 1, floor: 1, body: { kind: 'peerItemApplied', targetPeerId: SELF, byPeerId: PEER, itemKey: 'oran_berry' } },
                    { seq: kind === 'sequence' ? 3 : 2, floor: 1,
                        body: { kind: 'roundAdvanced', round: kind === 'round' ? 2 : 1 } },
                ], 2);
                await vi.advanceTimersByTimeAsync(0);
            }
            if (kind !== 'timeout' && kind !== 'effect') {
                // The host answered with a history that is no use: its whole
                // floor is asked for, with input shut and nothing applied. Only
                // when that does not come either does the floor stop.
                expect(halted).not.toHaveBeenCalled();
                expect(sync.isCatchingUp()).toBe(true);
                expect(sync.myTurn()).toBe(false);
                expect(session.snapshotRequests).toBeGreaterThan(0);
                await vi.advanceTimersByTimeAsync(BALANCE.floorResyncTimeoutMs);
            }
            expect(halted).toHaveBeenCalledOnce();
            expect(sync.desync()).not.toBeNull();
            expect(sync.myTurn()).toBe(false);
            expect(sync.recovering()).toBe(false);
            expect(tick).not.toHaveBeenCalled();
        } finally {
            error.mockRestore();
            warned.mockRestore();
        }
    });

    it('does not replay duplicate effects or let an old floor’s completion drain a new floor', async () => {
        followFloor('aaa-host');
        const tick = vi.fn();
        sync.onRoundAdvanced = tick;
        const event: FloorEvent = { seq: 1, floor: 1, body: { kind: 'roundAdvanced', round: 1 } };
        session.onFloorEvent!(event, 'aaa-host');
        session.onFloorEvent!(event, 'aaa-host');
        expect(tick).toHaveBeenCalledOnce();
        let finish!: () => void;
        sync.onRoundAdvanced = () => new Promise<void>(resolve => { finish = resolve; });
        session.onFloorEvent!({ ...event, seq: 2, body: { kind: 'roundAdvanced', round: 2 } }, 'aaa-host');
        session.onFloorEvent!({ ...event, seq: 3, body: { kind: 'roundAdvanced', round: 3 } }, 'aaa-host');
        sync.startFloor(2);
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(sync.round()).toBe(0);
        expect(sync.isCatchingUp()).toBe(false);
        expect(sync.desync()).toBeNull();
    });

    /**
     * Thrown-gift duplication (owner report 2026-09-21). The host side of
     * this lives in floor-sim.spec.ts; these are the two CLIENT halves,
     * because the bug was never in the arbitration — `isItemClaimed` was
     * always right. It was in how the answer travelled: a refusal was an
     * empty event list, which reached nobody, so the losing claimant kept
     * the item it had already banked into its client-authoritative bag.
     */
    describe('a losing claim is rolled back on both sides of the host line', () => {
        const TILE: GridPos = { x: 9, y: 4 };

        it('non-host: the host’s refusal arrives as an event and un-banks the pickup', () => {
            followFloor('aaa-host');
            const rolledBack: { at: GridPos; itemKey: string; count: number }[] = [];
            const retired: GridPos[] = [];
            sync.onClaimRejected = (at, itemKey, count) =>
                void rolledBack.push({ at, itemKey, count });
            sync.onPeerClaimedItem = at => void retired.push(at);

            // We step onto a thrown item and optimistically take the STACK
            sync.claimItem(TILE, 'gravelerock', 3);
            // …the host says PEER got there first. Before the fix this was
            // silence and we kept all three.
            session.onFloorEvent!(
                { seq: 1, floor: 1, body: {
                    kind: 'itemClaimRejected', peerId: SELF, at: TILE, itemKey: 'gravelerock',
                } },
                'aaa-host',
            );
            expect(rolledBack).toEqual([{ at: TILE, itemKey: 'gravelerock', count: 3 }]);
            // …and the tile is retired here too, so we cannot try again
            expect(retired).toEqual([TILE]);
            // A second copy of the refusal must not refund us twice
            session.onFloorEvent!(
                { seq: 2, floor: 1, body: {
                    kind: 'itemClaimRejected', peerId: SELF, at: TILE, itemKey: 'gravelerock',
                } },
                'aaa-host',
            );
            expect(rolledBack).toHaveLength(1);
        });

        it('non-host: a teammate’s winning claim takes the item off our floor', () => {
            followFloor('aaa-host');
            const retired: GridPos[] = [];
            const rolledBack: GridPos[] = [];
            sync.onPeerClaimedItem = at => void retired.push(at);
            sync.onClaimRejected = at => void rolledBack.push(at);
            session.onFloorEvent!(
                { seq: 1, floor: 1, body: {
                    kind: 'itemClaimed', peerId: PEER, at: TILE, itemKey: 'apple_red',
                    instanceId: 'i1:1',
                } },
                'aaa-host',
            );
            expect(retired).toEqual([TILE]);
            // We never optimistically took it, so nothing to give back
            expect(rolledBack).toEqual([]);
            // And a later pickup attempt never even reaches the wire: we
            // hold the authoritative answer already
            session.sent = [];
            const sendIntent = vi.fn();
            session.sendFloorIntent = sendIntent;
            sync.claimItem(TILE, 'apple_red', 1);
            expect(sendIntent).not.toHaveBeenCalled();
            expect(rolledBack).toEqual([TILE]);
        });

        it('host: a losing peer’s claim is refused ON THE WIRE, not by silence', () => {
            hostFloor();
            session.onFloorIntent!(
                { from: VICTIM, intent: { kind: 'claimItem', at: TILE, itemKey: 'apple_red' }, sentAt: 0 },
                VICTIM,
            );
            expect(session.sent.map(e => e.body.kind)).toEqual(['itemClaimed']);

            // This is the whole bug: PEER's claim used to produce NOTHING,
            // so PEER never learned it had lost and kept the item.
            session.sent = [];
            session.onFloorIntent!(
                { from: PEER, intent: { kind: 'claimItem', at: TILE, itemKey: 'apple_red' }, sentAt: 0 },
                PEER,
            );
            expect(session.sent.map(e => e.body.kind)).toEqual(['itemClaimRejected']);
            expect(session.sent[0].body).toEqual({
                kind: 'itemClaimRejected',
                peerId: PEER,
                at: TILE,
                itemKey: 'apple_red',
            });
        });

        it('host: its own duplicate claim is refused without a round trip', () => {
            hostFloor();
            const rolledBack: { itemKey: string; count: number }[] = [];
            sync.onClaimRejected = (_at, itemKey, count) =>
                void rolledBack.push({ itemKey, count });

            session.onFloorIntent!(
                { from: PEER, intent: { kind: 'claimItem', at: TILE, itemKey: 'apple_red' }, sentAt: 0 },
                PEER,
            );
            // Now WE walk onto our own stale copy of the tile. As host we
            // already hold the authoritative answer, so the claim is refused
            // here — no intent, no event, no seq spent on a foregone answer.
            session.sent = [];
            sync.claimItem(TILE, 'apple_red', 1);
            expect(session.sent).toEqual([]);
            expect(rolledBack).toEqual([{ itemKey: 'apple_red', count: 1 }]);
        });

        it('a fresh drop on a spent tile is claimable again', () => {
            hostFloor();
            const rolledBack: GridPos[] = [];
            sync.onClaimRejected = at => void rolledBack.push(at);
            session.onFloorIntent!(
                { from: PEER, intent: { kind: 'claimItem', at: TILE, itemKey: 'apple_red' }, sentAt: 0 },
                PEER,
            );
            // PEER throws something new onto it — a new object, new claim
            session.onFloorIntent!(
                { from: PEER, intent: { kind: 'dropItem', at: TILE, itemKey: 'oran_berry' }, sentAt: 0 },
                PEER,
            );
            session.sent = [];
            sync.claimItem(TILE, 'oran_berry', 1);
            expect(session.sent.map(e => e.body.kind)).toEqual(['itemClaimed', 'intentsSeen']);
            expect(rolledBack).toEqual([]);
        });
    });

    /**
     * A thrown Apple caught by a teammate (doc 06 §3.6, owner 2026-09-25).
     * The host arbitration is floor-sim.spec.ts; these are the clients: the
     * catcher is told exactly once, whatever the transport repeats, and
     * nobody else is told to catch.
     */
    describe('a caught throw reaches its catcher once', () => {
        const AT: GridPos = { x: 6, y: 5 };
        interface Drop {
            at: GridPos;
            itemKey: string;
            count: number;
            catchIt: boolean;
        }

        function listen(): Drop[] {
            const drops: Drop[] = [];
            sync.onPeerItemDropped = (at, itemKey, count, catchIt) =>
                void drops.push({ at, itemKey, count, catchIt });
            return drops;
        }

        it('host → guest: our drop goes out naming the catcher', () => {
            hostFloor();
            sync.reportItemDropped(AT, 'apple_red', 1, PEER);
            const drops = session.sent.filter(e => e.body.kind === 'itemDropped');
            expect(drops).toHaveLength(1);
            expect(drops[0].body).toMatchObject({
                byPeerId: SELF, catcherPeerId: PEER, itemKey: 'apple_red', count: 1,
            });
        });

        it('guest → host: the host catches, and a resent intent is not a second apple', () => {
            hostFloor();
            const drops = listen();
            const envelope = {
                from: PEER, seq: 1, sentAt: 0,
                intent: { kind: 'dropItem', at: AT, itemKey: 'apple_red', catcher: SELF },
            };
            session.onFloorIntent!(envelope, PEER);
            session.onFloorIntent!(envelope, PEER);
            expect(drops).toEqual([{ at: AT, itemKey: 'apple_red', count: 1, catchIt: true }]);
            expect(session.sent.filter(e => e.body.kind === 'itemDropped')).toHaveLength(1);
        });

        it('guest → guest: the host relays it and does not catch it itself', () => {
            hostFloor();
            const drops = listen();
            session.onFloorIntent!(
                { from: PEER, seq: 1, sentAt: 0, intent: { kind: 'dropItem', at: AT, itemKey: 'apple_red', catcher: VICTIM } },
                PEER,
            );
            expect(drops).toEqual([{ at: AT, itemKey: 'apple_red', count: 1, catchIt: false }]);
            expect(session.sent.find(e => e.body.kind === 'itemDropped')?.body)
                .toMatchObject({ catcherPeerId: VICTIM });
        });

        it('follower: named, we catch — once, however often or late the event comes', () => {
            followFloor('aaa-host');
            const drops = listen();
            const event: FloorEvent = { seq: 1, floor: 1, body: {
                kind: 'itemDropped', byPeerId: PEER, at: AT, itemKey: 'apple_red',
                instanceId: 'i1:1', catcherPeerId: SELF,
            } };
            session.onFloorEvent!(event, 'aaa-host');
            session.onFloorEvent!(event, 'aaa-host');
            expect(drops).toEqual([{ at: AT, itemKey: 'apple_red', count: 1, catchIt: true }]);
        });

        it('follower: a catch named for somebody else only puts the item down', () => {
            followFloor('aaa-host');
            const drops = listen();
            session.onFloorEvent!({ seq: 1, floor: 1, body: {
                kind: 'itemDropped', byPeerId: 'aaa-host', at: AT, itemKey: 'apple_red',
                instanceId: 'i1:1', catcherPeerId: PEER,
            } }, 'aaa-host');
            expect(drops).toEqual([{ at: AT, itemKey: 'apple_red', count: 1, catchIt: false }]);
        });
    });

    // ─── a defeated player leaves the round (owner report 2026-09-21) ───

    /** Put an enemy on the floor so the danger-scoped lockstep is live. */
    function seedCombat(): void {
        sync.seedFloorEnemies([{ enemyId: 'enemy-1', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }]);
    }

    function presenceHp(peerId: string, hp: number): void {
        session.presence = session.presence.map(p => (p.peerId === peerId ? { ...p, hp } : p));
    }

    it('a co-op KO is host-ordered, and the round stops waiting on the body', () => {
        hostFloor();
        seedCombat();
        // Everyone is in range; the round is owed by all three
        sync.submitIntent({ kind: 'wait' });
        session.onFloorIntent!({ from: PEER, intent: { kind: 'wait' }, sentAt: 0 }, PEER);
        expect(sync.round()).toBe(0);
        expect(sync.roundPeers().find(p => p.peerId === VICTIM)?.engaged).toBe(true);

        // VICTIM falls and reports it; the host confirms against presence
        session.sent = [];
        presenceHp(VICTIM, 0);
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'faint' }, sentAt: 0 }, VICTIM);

        expect(session.sent.map(e => e.body.kind)).toEqual(['peerFainted', 'roundAdvanced']);
        expect(sync.isDownedShared(VICTIM)).toBe(true);
        expect(sync.round()).toBe(1);
        expect(sync.roundPeers().find(p => p.peerId === VICTIM)?.engaged).toBe(false);
    });

    it('a teammate walks through the tile the body is lying on', () => {
        hostFloor();
        seedCombat();
        presenceHp(VICTIM, 0);
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'faint' }, sentAt: 0 }, VICTIM);
        session.sent = [];

        // PEER steps onto VICTIM's tile (7,5). Before the fix this came back
        // as moveRejected and PEER's sprite snapped to where it started.
        session.onFloorIntent!(
            { from: PEER, intent: { kind: 'move', to: { x: 7, y: 5 } }, sentAt: 0 },
            PEER,
        );
        const kinds = session.sent.map(e => e.body.kind);
        expect(kinds).toContain('peerMoved');
        expect(kinds).not.toContain('moveRejected');
    });

    it('re-asserts our own KO until the host’s presence view catches up', async () => {
        hostFloor();
        seedCombat();
        // Presence is a ~100ms sample on its own clock, so our faint intent
        // can legitimately arrive before the HP that proves it.
        sync.selfVitals = () => ({ hp: 20, maxHp: 20 });
        sync.reportSelfFainted();
        expect(session.sent).toEqual([]);
        expect(sync.isSelfDowned()).toBe(false);

        sync.selfVitals = () => ({ hp: 0, maxHp: 20 });
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.sent.map(e => e.body.kind)).toContain('peerFainted');
        expect(sync.isSelfDowned()).toBe(true);

        // Once the ordered echo has landed the back-stop goes quiet
        session.sent = [];
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.sent.map(event => event.body.kind)).not.toContain('peerFainted');
        expect(session.sent.map(event => event.body.kind)).not.toContain('intentsSeen');
    });

    it('F2: a forged faint concedes the forger’s own body, never a teammate’s', () => {
        hostFloor();
        // PEER, on a modified client, claims VICTIM went down. VICTIM is at
        // full HP and PEER is the one who is actually on the floor at 0.
        presenceHp(PEER, 0);
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'faint' }, sentAt: 0 }, PEER);
        expect(sync.isDownedShared(VICTIM)).toBe(false);
        expect(sync.isDownedShared(PEER)).toBe(true);
    });

    // ─── SNATCH: the same ruling in both directions (owner 2026-09-21) ───

    /**
     * "It needs to work one way or the other. I think snatching should be
     * the way it works."
     *
     * The three tests below are the owner's three symptoms, at the seam
     * where they were produced: the host's own pickup never left its
     * client, a peer's pickup never reached the OTHER peers, and a claim
     * that lost was answered with silence. All of it was one hole — the
     * verdict only ever reached the winner.
     */
    it('the host’s own pickup is broadcast like anyone else’s', () => {
        hostFloor();
        const at = { x: 3, y: 3 };
        sync.claimItem(at, 'oran_berry');

        // Before the fix this produced NOTHING on the wire: the host
        // validated its own claim into local state and stopped there, so
        // peers kept the item and could take it after the host had.
        const claims = session.sent.filter(e => e.body.kind === 'itemClaimed');
        expect(claims).toHaveLength(1);
        expect(claims[0].body).toMatchObject({ peerId: SELF, at });

        // …and a peer arriving second is refused OUT LOUD, not ignored. The
        // refusal names the loser, so only that client rolls its pickup
        // back while everyone still learns the tile is spent.
        session.sent = [];
        session.onFloorIntent!(
            { from: PEER, intent: { kind: 'claimItem', at, itemKey: 'oran_berry' }, sentAt: 0 },
            PEER,
        );
        expect(session.sent.map(e => e.body.kind)).toEqual(['itemClaimRejected']);
        expect(session.sent[0].body).toMatchObject({ peerId: PEER, at });
    });

    it('a peer’s pickup is fanned out to everyone, and takes the item off OUR floor', () => {
        hostFloor();
        const at = { x: 3, y: 3 };
        const snatched: { at: GridPos; by: string }[] = [];
        sync.onItemSnatched = (tile, by) => void snatched.push({ at: tile, by });

        session.onFloorIntent!(
            { from: PEER, intent: { kind: 'claimItem', at, itemKey: 'oran_berry' }, sentAt: 0 },
            PEER,
        );
        // The host used to record this and tell nobody — including itself.
        // Walking over the tile later was the only way it ever found out,
        // and by then the message read as if IT had lost a race.
        expect(session.sent.map(e => e.body.kind)).toEqual(['itemClaimed']);
        expect(snatched).toEqual([{ at, by: PEER }]);
    });

    // ─── The pickup sound on a teammate's screen (owner 2026-10-27) ───

    it('a teammate’s pickup sounds once, however often the verdict is re-asserted', () => {
        hostFloor();
        const at = { x: 3, y: 3 };
        const heard: { itemKey: string; by: string }[] = [];
        sync.onPeerPickedUp = (itemKey, by) => void heard.push({ itemKey, by });
        const claim = () =>
            session.onFloorIntent!(
                { from: PEER, intent: { kind: 'claimItem', at, itemKey: 'poke_money' }, sentAt: 0 },
                PEER,
            );

        claim();
        // The winner re-sending a claim it never saw confirmed: the host
        // re-broadcasts the standing verdict, which is not a second pickup.
        claim();
        expect(session.sent.map(e => e.body.kind)).toEqual(['itemClaimed', 'itemClaimed']);
        expect(heard).toEqual([{ itemKey: 'poke_money', by: PEER }]);

        // Our own pickup sounded at the step (ITEM_PICKED_UP), not here.
        sync.claimItem({ x: 5, y: 5 }, 'oran_berry');
        expect(heard).toHaveLength(1);
    });

    it('an item a Pokémon trap consumed is claimed everywhere but sounds nowhere', () => {
        hostFloor();
        const at = { x: 3, y: 3 };
        const heard: string[] = [];
        const snatched: string[] = [];
        sync.onPeerPickedUp = itemKey => void heard.push(itemKey);
        sync.onItemSnatched = (_at, by) => void snatched.push(by);

        session.onFloorIntent!(
            {
                from: PEER,
                intent: { kind: 'claimItem', at, itemKey: 'oran_berry', consumed: true },
                sentAt: 0,
            },
            PEER,
        );
        expect(session.sent[0].body).toMatchObject({ kind: 'itemClaimed', peerId: PEER, consumed: true });
        expect(snatched).toEqual([PEER]);
        expect(heard).toEqual([]);

        // …and our own consumed claim says so on the wire.
        session.sent = [];
        sync.claimItem({ x: 6, y: 6 }, 'apple_red', 1, undefined, { consumed: true });
        expect(session.sent[0].body).toMatchObject({ kind: 'itemClaimed', peerId: SELF, consumed: true });
    });

    it('a follower hears a teammate’s pickup off the host’s verdict, never off a refusal', () => {
        followFloor('aaa-host');
        const at = { x: 4, y: 4 };
        const heard: string[] = [];
        sync.onPeerPickedUp = itemKey => void heard.push(itemKey);
        const verdict = (seq: number) =>
            session.onFloorEvent!(
                {
                    seq,
                    floor: 1,
                    body: { kind: 'itemClaimed', peerId: PEER, at, itemKey: 'oran_berry', instanceId: 'i1:1' },
                },
                'aaa-host',
            );

        verdict(1);
        verdict(2);
        session.onFloorEvent!(
            { seq: 3, floor: 1, body: { kind: 'itemClaimRejected', peerId: 'ccc', at, itemKey: 'oran_berry' } },
            'aaa-host',
        );
        expect(heard).toEqual(['oran_berry']);
    });

    it('losing a race rolls the bag back once, and only for the client that raced', () => {
        followFloor('aaa-host');
        const at = { x: 4, y: 4 };
        const rollbacks: { itemKey: string; count: number }[] = [];
        const snatched: string[] = [];
        sync.onClaimRejected = (_at, itemKey, count) => void rollbacks.push({ itemKey, count });
        sync.onItemSnatched = (_at, by) => void snatched.push(by);

        sync.claimItem(at, 'oran_berry', 3);
        session.onFloorEvent!(
            {
                seq: 1,
                floor: 1,
                body: {
                    kind: 'itemClaimed',
                    peerId: PEER,
                    at,
                    itemKey: 'oran_berry',
                    instanceId: 'i1:1',
                },
            },
            'aaa-host',
        );
        session.onFloorEvent!(
            { seq: 2, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: 1 } } },
            'aaa-host',
        );
        expect(rollbacks).toEqual([{ itemKey: 'oran_berry', count: 3 }]);
        expect(snatched).toEqual([PEER]);

        // The host re-asserting the same verdict (our own replayed claim
        // coming back, or another loser's) must not refund us twice.
        session.onFloorEvent!(
            {
                seq: 2,
                floor: 1,
                body: {
                    kind: 'itemClaimed',
                    peerId: PEER,
                    at,
                    itemKey: 'oran_berry',
                    instanceId: 'i1:1',
                },
            },
            'aaa-host',
        );
        expect(rollbacks).toHaveLength(1);
    });

    it('a replayed claim on an instance the tile has moved on from leaves the fresh drop alone', () => {
        // A full-bag swap claims and drops on the SAME tile, and the host
        // re-broadcasts a standing verdict when the winner retries its
        // claim. A replay landing after the drop names the OLD instance:
        // the ledger records nothing, so the scene must not retire the
        // fresh stack either.
        followFloor('aaa-host');
        const at = { x: 4, y: 4 };
        const retired: GridPos[] = [];
        const snatched: string[] = [];
        sync.onPeerClaimedItem = tile => void retired.push(tile);
        sync.onItemSnatched = (_at, by) => void snatched.push(by);
        const claimed: FloorEvent['body'] = {
            kind: 'itemClaimed', peerId: PEER, at, itemKey: 'oran_berry', instanceId: 'i1:1',
        };

        // 1. The genuine claim, then the swapper's drop on the same tile.
        session.onFloorEvent!({ seq: 1, floor: 1, body: claimed }, 'aaa-host');
        expect(retired).toEqual([at]);
        expect(snatched).toEqual([PEER]);
        session.onFloorEvent!({ seq: 2, floor: 1, body: {
            kind: 'itemDropped', byPeerId: PEER, at, itemKey: 'apple_red', instanceId: 'i1:2',
        } }, 'aaa-host');

        // 2. The host's replay of the standing claim arrives late.
        session.onFloorEvent!({ seq: 3, floor: 1, body: claimed }, 'aaa-host');

        // 3. Nobody is told to take the apple off the floor.
        expect(retired).toEqual([at]);
        expect(snatched).toEqual([PEER]);
    });

    it('winning the race leaves the bag alone and stops the re-assert', async () => {
        followFloor('aaa-host');
        const at = { x: 4, y: 4 };
        const rollbacks: GridPos[] = [];
        sync.onClaimRejected = tile => void rollbacks.push(tile);

        sync.claimItem(at, 'oran_berry');
        session.onFloorEvent!(
            {
                seq: 1,
                floor: 1,
                body: {
                    kind: 'itemClaimed',
                    peerId: SELF,
                    at,
                    itemKey: 'oran_berry',
                    instanceId: 'i1:1',
                },
            },
            'aaa-host',
        );
        session.onFloorEvent!(
            { seq: 2, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: 1 } } },
            'aaa-host',
        );
        expect(rollbacks).toEqual([]);

        // Confirmed → the lost-intent back-stop goes quiet.
        session.intentsSent = [];
        await vi.advanceTimersByTimeAsync(INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent).toEqual([]);
    });

    it('an unanswered claim is re-sent until the host rules on it', async () => {
        // Peer→host intents have no ack: a lost `claimItem` leaves us
        // holding an item the host still believes is on the floor, and no
        // floor hash can see it. So the claim is re-sendable by design.
        followFloor('aaa-host');
        session.intentsSent = [];

        sync.claimItem({ x: 4, y: 4 }, 'oran_berry');
        expect(session.intentsSent.map(e => e.intent.kind)).toEqual(['claimItem']);

        await vi.advanceTimersByTimeAsync(INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent.length).toBeGreaterThan(1);
        expect(session.intentsSent.every(e => e.intent.kind === 'claimItem')).toBe(true);
    });

    it('a joiner’s snapshot hands the scene exactly the tiles to fix', () => {
        followFloor('aaa-host');
        const synced: { at: GridPos; item: { itemKey: string; by?: string } }[][] = [];
        sync.onFloorItemsSynced = ledger => void synced.push(ledger);

        // The host's view of the floor: one item taken, one dropped.
        const snapshot: FloorSimState = {
            ...initialFloorState(1, 'aaa-host'),
            seq: 0,
            items: {
                '3,3': { id: 'i1:1', itemKey: 'oran_berry', count: 1, by: PEER },
                '8,2': { id: 'i1:2', itemKey: 'apple_red', count: 4 },
            },
        };
        session.onSnapshot!(snapshot, 'aaa-host');
        vi.advanceTimersByTime(0);

        expect(synced).toHaveLength(1);
        const byTile = new Map(synced[0].map(e => [`${e.at.x},${e.at.y}`, e.item]));
        expect(byTile.get('3,3')?.by).toBe(PEER);
        expect(byTile.get('8,2')?.by).toBeUndefined();
        expect(byTile.get('8,2')?.itemKey).toBe('apple_red');
    });

    /**
     * Doc 51 §3: the snapshot used to heal the reducer's roster and nothing
     * else, so the next hash agreed while this client's screen still held
     * its own Pokémon. The enemy half now reaches the scene like the item
     * and trap halves do.
     */
    it('a snapshot that heals a desync hands the scene the host\'s enemy roster', () => {
        followFloor('aaa-host');
        sync.seedFloorEnemies([
            { enemyId: 'enemy-1', pos: { x: 7, y: 6 }, dir: 'down', species: 'Zubat', level: 5, shiny: false },
            { enemyId: 'enemy-3', pos: { x: 9, y: 6 }, dir: 'down', species: 'Oddish', level: 5, shiny: false },
        ]);
        const adopted: Parameters<NonNullable<typeof sync.onEnemiesAdopted>>[0][] = [];
        sync.onEnemiesAdopted = roster => void adopted.push(roster);

        const hostRoster = {
            'enemy-1': { pos: { x: 7, y: 6 }, dir: 'down', hp: -1, species: 'Pidgey', level: 5, shiny: false },
        };
        session.onSnapshot!(
            { ...initialFloorState(1, 'aaa-host'), seq: 0, defeatedEnemies: ['enemy-0'], enemies: hostRoster },
            'aaa-host',
        );
        vi.advanceTimersByTime(0);

        expect(adopted).toEqual([{ hosting: false, enemies: hostRoster, defeated: ['enemy-0'] }]);
        expect(sync.sharedEnemyRoster()).toEqual(adopted[0]);
        // No floor, no roster — which must never read as "no enemies".
        sync.stopFloor();
        expect(sync.sharedEnemyRoster()).toBeNull();
    });

    it('carries a pending quest-item transfer across a floor transition', () => {
        const missionId = 'daily-find-berry';
        const tile = { x: 5, y: 6 };
        session.presence = [dungeonPresence(PEER, 1)];
        sync.startFloor(1, undefined, {
            missionIds: [missionId],
            missionItems: [{
                at: tile,
                itemKey: 'oran_berry',
                missionId,
                ownerPeerIds: ['zzz-disconnected-owner'],
            }],
        });
        sync.seedExpectedPeers([{ peerId: SELF, pos: { x: 5, y: 5 } }]);
        sync.claimItem(tile, 'oran_berry', 1, missionId);
        expect(session.sent[0]?.body).toMatchObject({
            kind: 'itemClaimed', ownerPending: true,
        });

        // The real scene tears the old floor down before building the next.
        sync.stopFloor(true);
        session.presence = [dungeonPresence(PEER, 2)];
        sync.startFloor(2, undefined, { missionIds: [missionId] });
        session.onSnapshotRequest!(PEER);

        expect(session.snapshotsSent.at(-1)?.state.missionItemClaims?.[missionId])
            .toMatchObject({
                claimantPeerId: SELF,
                recipientPeerId: SELF,
                ownerPending: true,
                itemKey: 'oran_berry',
                count: 1,
            });
        expect(session.snapshotsSent.at(-1)?.state.items).toEqual({});
    });

    /**
     * Traps (doc 30 §1.2). The pure arbitration lives in floor-sim.spec.ts;
     * this is the CLIENT half — the report going out, the re-assert that
     * covers a lost one, and the fan-out that makes a teammate's trap real
     * on our floor without ever bouncing back out as a report of our own.
     */
    describe('a trap reaches every client, exactly once', () => {
        const TILE: GridPos = { x: 11, y: 7 };

        it('reports every outcome, numbering them so a retry is not a second spring', () => {
            followFloor('aaa-host');
            session.intentsSent = [];

            sync.reportTrap({ at: TILE, trapType: 'Slow', outcome: 'sprung' });
            sync.reportTrap({ at: TILE, trapType: 'Slow', outcome: 'smashed' });

            expect(session.intentsSent.map(e => e.intent)).toEqual([
                expect.objectContaining({ kind: 'trapSprung', reportId: 1, outcome: 'sprung' }),
                expect.objectContaining({ kind: 'trapSprung', reportId: 2, outcome: 'smashed' }),
            ]);
        });

        it('re-asserts an unconfirmed report VERBATIM, then gives up', async () => {
            followFloor('aaa-host');
            session.intentsSent = [];
            sync.reportTrap({ at: TILE, trapType: 'Slow', outcome: 'sprung' });

            await vi.advanceTimersByTimeAsync(INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS);
            expect(session.intentsSent.length).toBeGreaterThan(1);
            // Same reportId every time: a retry that renumbered itself would
            // be a NEW report to the host and spring the trap twice.
            for (const sent of session.intentsSent) {
                expect(sent.intent).toMatchObject({ kind: 'trapSprung', reportId: 1 });
            }

            // …and it is BOUNDED, unlike the claim loop: a report the host
            // refuses for a reason that will never change must stop rather
            // than hammer forever. The next host snapshot heals the tile.
            await vi.advanceTimersByTimeAsync(
                (INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS) * INTENT_RESEND_MAX_TRIES,
            );
            expect(session.intentsSent).toHaveLength(INTENT_RESEND_MAX_TRIES);
        });

        it('the ordered echo retires the report, and the re-assert goes quiet', async () => {
            followFloor('aaa-host');
            session.intentsSent = [];
            sync.reportTrap({ at: TILE, trapType: 'Slow', outcome: 'sprung' });

            session.onFloorEvent!(
                {
                    seq: 1,
                    floor: 1,
                    body: {
                        kind: 'trapResolved',
                        byPeerId: SELF,
                        reportId: 1,
                        at: TILE,
                        trapType: 'Slow',
                        outcome: 'sprung',
                    },
                },
                'aaa-host',
            );
            session.onFloorEvent!(
                { seq: 2, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: 1 } } },
                'aaa-host',
            );
            session.intentsSent = [];
            await vi.advanceTimersByTimeAsync(INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS);
            expect(session.intentsSent).toEqual([]);
        });

        it('fans a teammate’s trap out once — and never back to its reporter', () => {
            followFloor('aaa-host');
            const applied: { at: GridPos; outcome: string }[] = [];
            sync.onTrapResolved = trap =>
                void applied.push({ at: trap.at, outcome: trap.outcome });
            const event = (reportId: number): FloorEvent => ({
                seq: reportId,
                floor: 1,
                body: {
                    kind: 'trapResolved',
                    byPeerId: PEER,
                    reportId,
                    at: TILE,
                    trapType: 'Slow',
                    outcome: 'sprung',
                    targetEnemyId: 'enemy-1',
                    boosts: { speed: -1 },
                },
            });

            session.onFloorEvent!(event(1), 'aaa-host');
            expect(applied).toHaveLength(1);

            // A re-assert the reporter sent before our echo arrived: ordered
            // (it consumes a seq) but already applied, so the trap must not
            // fire a second time on our enemy copy.
            session.onFloorEvent!({ ...event(1), seq: 2 }, 'aaa-host');
            expect(applied).toHaveLength(1);

            // Our OWN report never comes back to us: we ran it locally.
            session.onFloorEvent!(
                {
                    seq: 3,
                    floor: 1,
                    body: {
                        kind: 'trapResolved',
                        byPeerId: SELF,
                        reportId: 1,
                        at: TILE,
                        trapType: 'Slow',
                        outcome: 'sprung',
                    },
                },
                'aaa-host',
            );
            expect(applied).toHaveLength(1);
        });

        /**
         * The Summon Trap is spent after `BALANCE.trapSummonUses` springs
         * (owner 2026-12-02), by the floor's count. A teammate's spring comes
         * with what the floor made of it, and our own report, which is never
         * replayed, still brings the floor's count back to the scene: the
         * teammate may have sprung the same trap first.
         */
        it('a Summon Trap’s spring carries the floor’s count, to the reporter as well', () => {
            followFloor('aaa-host');
            const applied: { outcome: string; ledger?: { gone?: boolean; uses?: number } }[] = [];
            sync.onTrapResolved = trap =>
                void applied.push({ outcome: trap.outcome, ledger: trap.ledger });
            const synced: { at: GridPos; trap: { trapType: string; gone?: boolean; uses?: number } }[][] = [];
            sync.onFloorTrapsSynced = ledger => void synced.push(ledger);
            const sprung = (seq: number, byPeerId: string, reportId: number): FloorEvent => ({
                seq,
                floor: 1,
                body: { kind: 'trapResolved', byPeerId, reportId, at: TILE, trapType: 'Summon', outcome: 'sprung' },
            });

            // A teammate springs it: one use gone, the trap still there
            session.onFloorEvent!(sprung(1, PEER, 1), 'aaa-host');
            expect(applied).toEqual([
                { outcome: 'sprung', ledger: { trapType: 'Summon', gone: undefined, uses: 1 } },
            ]);
            expect(synced).toEqual([]);

            // Ours is ordered second: nothing is replayed, and the scene is
            // told the floor now counts the trap spent
            session.onFloorEvent!(sprung(2, SELF, 1), 'aaa-host');
            expect(applied).toHaveLength(1);
            expect(synced).toEqual([
                [{ at: TILE, trap: { trapType: 'Summon', gone: true, uses: BALANCE.trapSummonUses } }],
            ]);
            expect(sync.trapLedger()).toEqual([
                { x: TILE.x, y: TILE.y, trapType: 'Summon', gone: true, uses: BALANCE.trapSummonUses },
            ]);
        });

        it('our own report of a trap without a use limit still syncs nothing', () => {
            followFloor('aaa-host');
            const synced: unknown[] = [];
            sync.onFloorTrapsSynced = ledger => void synced.push(ledger);
            session.onFloorEvent!(
                {
                    seq: 1,
                    floor: 1,
                    body: { kind: 'trapResolved', byPeerId: SELF, reportId: 1, at: TILE, trapType: 'Slow', outcome: 'sprung' },
                },
                'aaa-host',
            );
            expect(synced).toEqual([]);
        });

        it('a joiner’s snapshot hands the scene the traps to reveal and remove', () => {
            followFloor('aaa-host');
            const synced: { at: GridPos; trap: { trapType: string; gone?: boolean } }[][] = [];
            sync.onFloorTrapsSynced = ledger => void synced.push(ledger);

            session.onSnapshot!(
                {
                    ...initialFloorState(1, 'aaa-host'),
                    seq: 0,
                    traps: {
                        '11,7': { trapType: 'Slow' },
                        '12,7': { trapType: 'Mud', gone: true },
                    },
                    trapReports: { [SELF]: 4 },
                },
                'aaa-host',
            );
            vi.advanceTimersByTime(0);

            expect(synced).toHaveLength(1);
            const byTile = new Map(synced[0].map(e => [`${e.at.x},${e.at.y}`, e.trap]));
            expect(byTile.get('11,7')).toEqual({ trapType: 'Slow' });
            expect(byTile.get('12,7')?.gone).toBe(true);

            // …and our counter re-anchors past the watermark the floor
            // already holds for us (doc 39 §2.7). Restarting at 1 under a
            // watermark of 4 would dedupe every report we made from here.
            session.intentsSent = [];
            sync.reportTrap({ at: TILE, trapType: 'Slow', outcome: 'sprung' });
            expect(session.intentsSent[0].intent).toMatchObject({ reportId: 5 });
        });
    });

    it('a revive puts them back on the board and back in the round roster', () => {
        hostFloor();
        seedCombat();
        presenceHp(VICTIM, 0);
        session.onFloorIntent!({ from: VICTIM, intent: { kind: 'faint' }, sentAt: 0 }, VICTIM);
        session.sent = [];

        session.onFloorIntent!(
            { from: PEER, intent: { kind: 'reviveTeammate', targetPeerId: VICTIM }, sentAt: 0 },
            PEER,
        );
        expect(session.sent.map(e => e.body.kind)).toEqual(['peerRevived']);
        expect(sync.isDownedShared(VICTIM)).toBe(false);
        expect(sync.roundPeers().find(p => p.peerId === VICTIM)?.engaged).toBe(true);
    });

    // ─── a stairs-waiter leaves the round (owner report 2026-09-22) ───

    it('a teammate on the stairs stops gating the round, and our turn opens', () => {
        hostFloor();
        seedCombat();
        // Everyone is in range, so the round is owed by all three
        sync.submitIntent({ kind: 'wait' });
        expect(sync.myTurn()).toBe(false);
        expect(sync.round()).toBe(0);

        // VICTIM steps onto the stairs and parks. PEER is still fighting, so
        // the round stays open — but it stops waiting on the waiter.
        session.onFloorIntent!(
            { from: VICTIM, intent: { kind: 'stairsWait', waiting: true }, sentAt: 0 },
            VICTIM,
        );
        expect(sync.isAtStairsShared(VICTIM)).toBe(true);
        const status = sync.roundPeers().find(p => p.peerId === VICTIM);
        expect(status?.atStairs).toBe(true);
        expect(status?.engaged).toBe(false);

        // PEER's next action is now the last one owed — the round turns over
        // on it instead of on the 60s AFK backstop.
        session.sent = [];
        session.onFloorIntent!({ from: PEER, intent: { kind: 'wait' }, sentAt: 0 }, PEER);
        expect(session.sent.map(e => e.body.kind)).toEqual(['peerWaited', 'roundAdvanced']);
        expect(sync.round()).toBe(1);
        expect(sync.myTurn()).toBe(true);
    });

    it('re-asserts our own stairs flag until the host orders it', async () => {
        followFloor('aaa-aaa-host');
        // Non-host: the intent goes on the wire and nothing is ordered yet
        sync.reportStairsWait(true);
        expect(session.intentsSent.map(e => e.intent)).toEqual([
            { kind: 'stairsWait', waiting: true, floor: 1, transitionId: 1 },
        ]);
        expect(sync.isAtStairsShared(SELF)).toBe(false);

        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent).toHaveLength(2);
        expect(session.intentsSent[1].intent).toEqual(session.intentsSent[0].intent);

        // Once the host's ordered echo lands the back-stop goes quiet
        session.onFloorEvent!(
            {
                seq: 1,
                floor: 1,
                body: {
                    kind: 'peerAtStairs', peerId: SELF, waiting: true, transitionId: 1,
                },
            },
            'aaa-aaa-host',
        );
        session.onFloorEvent!(
            { seq: 2, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: 1 } } },
            'aaa-aaa-host',
        );
        expect(sync.isAtStairsShared(SELF)).toBe(true);
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent).toHaveLength(2);

        // A cancellation is a NEW transition, never a mutation/retry of #1.
        sync.reportStairsWait(false);
        expect(session.intentsSent[2].intent).toEqual({
            kind: 'stairsWait', waiting: false, transitionId: 2,
            floor: 1,
        });
    });

    it('reanchors a rejoin transition after the host snapshot watermark', () => {
        const host = 'aaa-aaa-host';
        followFloor(host);
        let snapshot = initialFloorState(1, host);
        snapshot = upsertPeer(snapshot, SELF, { x: 5, y: 5 }, 0);
        snapshot = upsertPeer(snapshot, host, { x: 6, y: 5 }, 0);
        snapshot = { ...snapshot, stairsTransitions: { [SELF]: 7 } };
        session.onSnapshot!(snapshot, host);

        session.intentsSent = [];
        sync.reportStairsWait(true);
        expect(session.intentsSent[0].intent).toEqual({
            kind: 'stairsWait', waiting: true, floor: 1, transitionId: 8,
        });
    });

    it('opens a guest turn when authoritative combat empties before its action echo', () => {
        const host = 'aaa-aaa-host';
        followFloor(host);
        seedCombat();

        // Host parks while SELF sends an attack and closes its optimistic
        // gate while the echo is pending.
        session.onFloorEvent!({
            seq: 1,
            floor: 1,
            body: { kind: 'peerAtStairs', peerId: host, waiting: true, transitionId: 1 },
        }, host);
        sync.submitIntent({ kind: 'attack', direction: 'down', moveName: 'Tackle' });
        expect(sync.myTurn()).toBe(false);

        // The defeat report overtakes that action at the host. Combat exit
        // carries an explicit round boundary, which retires the pending gate
        // without a timer or another enemy/player action.
        session.onFloorEvent!({
            seq: 2,
            floor: 1,
            body: { kind: 'enemyDefeated', enemyId: 'enemy-1', byPeerId: SELF },
        }, host);
        session.onFloorEvent!({
            seq: 3,
            floor: 1,
            body: { kind: 'roundAdvanced', round: 1 },
        }, host);
        expect(sync.round()).toBe(1);
        expect(sync.myTurn()).toBe(true);
        expect(sync.roundPeers().some(peer => peer.engaged)).toBe(false);
    });

    it('closes the combat round once when its final participant departs', async () => {
        hostFloor();
        // Only VICTIM is within five tiles; SELF and PEER are free-roaming.
        sync.seedFloorEnemies([
            { enemyId: 'enemy-far', pos: { x: 12, y: 5 }, dir: 'left', species: 'Rattata', level: 5, shiny: false },
        ]);
        expect(sync.roundPeers().filter(peer => peer.engaged).map(peer => peer.peerId))
            .toEqual([VICTIM]);

        session.sent = [];
        session.presence = session.presence.filter(peer => peer.peerId !== VICTIM);
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * SWEEP_STRIKES_GONE);

        expect(session.sent.map(event => event.body.kind)).toEqual([
            // The normal hash heartbeat fires before the departure sweep.
            'stateHash', 'peerLeftFloor', 'roundAdvanced',
        ]);
        expect(sync.round()).toBe(1);
        expect(sync.roundPeers().map(peer => peer.peerId)).not.toContain(VICTIM);
    });

    /**
     * Host-authoritative combat, the host's half (doc 55 ticket 6). The scene's
     * engine is stubbed (`onStrikeIntent`): what is pinned is the routing — a
     * peer's `strike` through the same seq/dedupe a `damageEnemy` takes, one
     * ordered outcome and its KOs after it, the refusals, the host's own
     * strike as the same event, and `combat` on the floor.
     */
    describe('host-resolved strikes (doc 55 ticket 6)', () => {
        const SHEET = { species: 'Groudon', level: 30, levelCap: 5 };
        const strikeFrom = (seq: number, over: Record<string, unknown> = {}) => ({
            from: PEER,
            seq,
            floor: 1,
            sentAt: 0,
            intent: { kind: 'strike', direction: 'right', moveName: 'Tackle', sheet: SHEET, hitDelayMs: 300, animMs: 700, ...over },
        });
        const outcome = (over: Partial<HostStrikeOutcome> = {}): HostStrikeOutcome => ({
            moveName: 'Tackle',
            direction: 'right',
            at: { x: 6, y: 5 },
            strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-1', damage: 7, hpAfter: 0, fainted: true }] }],
            log: [{ key: 'dungeon.log.combat.fainted', params: { name: 'Wingull' } }],
            defeats: ['enemy-1'],
            hitDelayMs: 300,
            animMs: 700,
            ...over,
        });
        const engaged = () =>
            sync.seedFloorEnemies([
                { enemyId: 'enemy-1', pos: { x: 6, y: 6 }, dir: 'up', species: 'Wingull', level: 7, shiny: false },
            ]);

        it("resolves every co-op strike on the host, and still stamps combat: 'host' for older builds — never on a spar", () => {
            hostFloor();
            expect(sync.hostResolvesCombat()).toBe(true);
            session.onSnapshotRequest!(PEER);
            expect(session.snapshotsSent.at(-1)?.state.combat).toBe('host');
            sync.stopFloor();

            followFloor('aaa-host');
            expect(sync.hostResolvesCombat()).toBe(false);
            sync.stopFloor();

            hostFloor({ seats: [SELF, PEER] });
            expect(sync.hostResolvesCombat()).toBe(false);
            session.onSnapshotRequest!(PEER);
            expect(session.snapshotsSent.at(-1)?.state.combat).toBeUndefined();
        });

        it("stamps a floor adopted from an older host on migrating to us", () => {
            followFloor('aaa-host');
            // An older host's snapshot carries no `combat`.
            session.onSnapshot!({ ...initialFloorState(1, 'aaa-host'), seq: 0 }, 'aaa-host');
            session.presence = [dungeonPresence(PEER, 1)];
            vi.advanceTimersByTime(BALANCE.floorSnapshotRequestHoldMs);
            sync.reevaluateHost();
            expect(sync.isHosting()).toBe(true);
            expect(sync.hostResolvesCombat()).toBe(true);
            session.onSnapshotRequest!(PEER);
            expect(session.snapshotsSent.at(-1)?.state.combat).toBe('host');
            expect(session.sent.map(event => event.body.kind)).toContain('hostChanged');
        });

        it("resolves a peer's strike once: strikeResolved, then enemyDefeated, then the ack, in seq order", () => {
            hostFloor();
            engaged();
            const resolve = vi.fn(() => outcome());
            sync.onStrikeIntent = resolve;
            const rendered = vi.fn();
            sync.onStrikeResolved = rendered;
            const killed = vi.fn();
            sync.onEnemyDefeated = killed;

            session.onFloorIntent!(strikeFrom(1), PEER);
            expect(resolve).toHaveBeenCalledOnce();
            expect(resolve.mock.calls[0]).toEqual([PEER, 1, expect.objectContaining({ kind: 'strike', sheet: SHEET })]);
            const kinds = session.sent.map(event => event.body.kind);
            expect(kinds.slice(0, 2)).toEqual(['strikeResolved', 'enemyDefeated']);
            expect(kinds.at(-1)).toBe('intentsSeen');
            const seqs = session.sent.map(event => event.seq);
            expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
            expect(session.sent[0].body).toMatchObject({ kind: 'strikeResolved', peerId: PEER, seq: 1, hitDelayMs: 300 });
            expect(session.sent[1].body).toMatchObject({ kind: 'enemyDefeated', enemyId: 'enemy-1', byPeerId: PEER });
            // The host renders a teammate's strike like any observer; its
            // engine already applied the outcome, so it applies nothing.
            expect(rendered).toHaveBeenCalledWith(expect.objectContaining({ kind: 'strikeResolved', seq: 1 }), true);
            expect(killed).toHaveBeenCalledWith('enemy-1', PEER, expect.arrayContaining([PEER]));

            // A retry after the ack is a duplicate, not a second resolution.
            const count = session.sent.length;
            session.onFloorIntent!(strikeFrom(1), PEER);
            expect(resolve).toHaveBeenCalledOnce();
            expect(session.sent).toHaveLength(count);
            expect(session.snapshotsSent.at(-1)).toMatchObject({ to: PEER, state: { intentSeen: { [PEER]: 1 } } });
        });

        it('holds a strike that overtook the one before it, and resolves them in seq order', () => {
            hostFloor();
            engaged();
            const resolve = vi.fn((_from: string, _seq: number) =>
                outcome({ defeats: [], strikes: [{ vfx: [], hits: [] }], log: [] }));
            sync.onStrikeIntent = resolve;
            session.onFloorIntent!(strikeFrom(2), PEER);
            expect(resolve).not.toHaveBeenCalled();
            expect(session.sent).toEqual([]);
            session.onFloorIntent!(strikeFrom(1), PEER);
            // #1 is the turn; #2, in order behind it, finds the turn spent.
            expect(resolve.mock.calls.map(call => call[1])).toEqual([1]);
            expect(session.sent.map(event => event.body).filter(body => body.kind !== 'intentsSeen')).toEqual([
                expect.objectContaining({ kind: 'strikeResolved', peerId: PEER, seq: 1 }),
                { kind: 'strikeRefused', peerId: PEER, seq: 2, reason: 'allowance' },
            ]);
        });

        it('answers every refusal with its reason, ordered, and never resolves it', () => {
            hostFloor();
            engaged();
            const resolve = vi.fn(() => outcome({ defeats: [], strikes: [{ vfx: [], hits: [] }] }));
            sync.onStrikeIntent = resolve;

            // Spent: a wait already took PEER's one action this round.
            session.onFloorIntent!({ from: PEER, seq: 1, floor: 1, sentAt: 0, intent: { kind: 'wait' } }, PEER);
            session.onFloorIntent!(strikeFrom(2), PEER);
            // The sheet the engine would not fold.
            sync.onStrikeIntent = () => 'sheet';
            session.onFloorIntent!({ ...strikeFrom(1), from: VICTIM }, VICTIM);
            // Parked on the stairs.
            session.onFloorIntent!({ from: VICTIM, seq: 2, floor: 1, sentAt: 0,
                intent: { kind: 'stairsWait', waiting: true, transitionId: 1 } }, VICTIM);
            session.onFloorIntent!({ ...strikeFrom(3), from: VICTIM }, VICTIM);

            expect(resolve).not.toHaveBeenCalled();
            const refusals = session.sent
                .map(event => event.body)
                .filter(body => body.kind === 'strikeRefused');
            expect(refusals).toEqual([
                { kind: 'strikeRefused', peerId: PEER, seq: 2, reason: 'allowance' },
                { kind: 'strikeRefused', peerId: VICTIM, seq: 1, reason: 'sheet' },
                { kind: 'strikeRefused', peerId: VICTIM, seq: 3, reason: 'atStairs' },
            ]);
        });

        it('refuses a downed attacker', () => {
            hostFloor();
            engaged();
            const resolve = vi.fn(() => outcome());
            sync.onStrikeIntent = resolve;
            session.presence = session.presence.map(peer => (peer.peerId === PEER ? { ...peer, hp: 0 } : peer));
            session.onFloorIntent!({ from: PEER, seq: 1, floor: 1, sentAt: 0, intent: { kind: 'faint' } }, PEER);
            expect(session.sent.map(event => event.body.kind)).toContain('peerFainted');
            session.onFloorIntent!(strikeFrom(2), PEER);
            expect(resolve).not.toHaveBeenCalled();
            expect(session.sent.map(event => event.body)).toContainEqual(
                { kind: 'strikeRefused', peerId: PEER, seq: 2, reason: 'downed' },
            );
        });

        it("orders the host's own strike as the same event, numbered on its own outbox", () => {
            hostFloor();
            engaged();
            const rendered = vi.fn();
            sync.onStrikeResolved = rendered;
            sync.holdStrikeReports();
            sync.submitHostStrike(outcome({ at: { x: 5, y: 5 } }));
            // A report raised inside the strike follows it out.
            sync.reportEnemyDefeated('enemy-1');
            sync.releaseStrikeReports();
            const bodies = session.sent.map(event => event.body);
            expect(bodies.map(body => body.kind)).not.toContain('peerActed');
            expect(bodies.map(body => body.kind)).not.toContain('enemyHpSet');
            expect(bodies[0]).toEqual({
                kind: 'strikeResolved',
                peerId: SELF,
                seq: 1,
                moveName: 'Tackle',
                direction: 'right',
                at: { x: 5, y: 5 },
                strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-1', damage: 7, hpAfter: 0, fainted: true }] }],
                log: [{ key: 'dungeon.log.combat.fainted', params: { name: 'Wingull' } }],
                hitDelayMs: 300,
                animMs: 700,
            });
            expect(bodies[1]).toMatchObject({ kind: 'enemyDefeated', enemyId: 'enemy-1', byPeerId: SELF });
            // The engine's own KO report after it is a no-op, not a second kill.
            expect(bodies.filter(body => body.kind === 'enemyDefeated')).toHaveLength(1);
            // The host does not replay its own strike.
            expect(rendered).not.toHaveBeenCalled();
        });

        it('takes an effect raised inside our strike off the wire: the strike carries it', () => {
            hostFloor();
            engaged();
            sync.holdStrikeReports();
            sync.submitHostStrike(outcome({ defeats: [] }));
            sync.reportEnemyEffect('enemy-1', ['burn'], {});
            sync.releaseStrikeReports();
            expect(session.sent.map(event => event.body.kind)).not.toContain('enemyEffectSet');
        });

        it("renders a strike on a follower, but not the follower's own", () => {
            followFloor('aaa-host');
            const rendered = vi.fn();
            sync.onStrikeResolved = rendered;
            const refused = vi.fn();
            sync.onStrikeRefused = refused;
            const body = (peerId: string, seq: number) => ({
                kind: 'strikeResolved' as const, peerId, seq, moveName: 'Tackle', direction: 'right',
                at: { x: 6, y: 5 }, strikes: [], log: [],
            });
            session.onFloorEvent!({ seq: 1, floor: 1, body: body('aaa-host', 1) }, 'aaa-host');
            session.onFloorEvent!({ seq: 2, floor: 1, body: body(SELF, 1) }, 'aaa-host');
            session.onFloorEvent!({ seq: 3, floor: 1,
                body: { kind: 'strikeRefused', peerId: SELF, seq: 2, reason: 'allowance' } }, 'aaa-host');
            expect(rendered).toHaveBeenCalledOnce();
            expect(rendered).toHaveBeenCalledWith(expect.objectContaining({ peerId: 'aaa-host' }), false);
            expect(refused).toHaveBeenCalledWith(2, 'allowance');
        });

        // Neither is a strike's outcome report: a peer's own trap still
        // damages an enemy on its board, and a cast refused before the wire
        // (sealed, no PP) still spends its turn as an `attack` (doc 55 §4.11).
        it("still applies a peer's trap damage and a refused cast's attack on a co-op floor", () => {
            hostFloor();
            const damage = vi.fn();
            sync.onEnemyDamageIntent = damage;
            session.onFloorIntent!({ from: PEER, seq: 1, floor: 1, sentAt: 0,
                intent: { kind: 'damageEnemy', enemyId: 'enemy-1', damage: 7 } }, PEER);
            expect(damage).toHaveBeenCalledWith('enemy-1', 7, PEER);
            session.onFloorIntent!({ from: PEER, seq: 2, floor: 1, sentAt: 0,
                intent: { kind: 'attack', direction: 'right', moveName: 'Tackle' } }, PEER);
            expect(session.sent.map(event => event.body.kind)).toContain('peerActed');
        });
    });

    /**
     * Host-authoritative combat, the attacker's half (doc 55 ticket 7): a
     * non-host sends its strike at decision time, its spend holds the turn
     * gate until the host answers, and the answer — outcome, refusal, or
     * nothing — is routed to the attacker's own screen.
     */
    describe("host-resolved strikes, the attacker's half (doc 55 ticket 7)", () => {
        const strike = {
            kind: 'strike' as const,
            moveName: 'Tackle',
            direction: 'right',
            spd: 1,
            sheet: { species: 'Groudon', level: 5 },
            hitDelayMs: 300,
            animMs: 700,
        };
        const resolved = (seq: number) => ({
            kind: 'strikeResolved' as const, peerId: SELF, seq, moveName: 'Tackle', direction: 'right',
            at: { x: 5, y: 5 }, strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-1', damage: 7, hpAfter: 0, fainted: true }] }],
            log: [], spd: 1,
        });
        it('strikes through the host as a non-host on every co-op floor, never on a spar', () => {
            followFloor('aaa-host');
            expect(sync.strikesViaHost()).toBe(true);
            sync.stopFloor();
            hostFloor();
            expect(sync.strikesViaHost()).toBe(false);
            sync.stopFloor();
            // A floor whose host stamped no `combat` (a build from before the
            // stamp) is no legacy floor any more (#6466): the host resolves.
            followFloor('aaa-host');
            session.onSnapshot!({ ...initialFloorState(1, 'aaa-host'), seq: 0 }, 'aaa-host');
            expect(sync.strikesViaHost()).toBe(true);
        });

        it('sends the strike numbered, holds the gate on it, and opens it on a refusal', () => {
            followFloor('aaa-host');
            const refused = vi.fn();
            sync.onStrikeRefused = refused;
            expect(sync.myTurn()).toBe(true);
            const seq = sync.submitStrike(strike);
            expect(seq).toBe(1);
            expect(session.intentsSent.at(-1)).toMatchObject({ from: SELF, seq: 1, intent: strike });
            expect(sync.myTurn()).toBe(false);
            session.onFloorEvent!({ seq: 1, floor: 1,
                body: { kind: 'strikeRefused', peerId: SELF, seq: 1, reason: 'allowance' } }, 'aaa-host');
            expect(refused).toHaveBeenCalledWith(1, 'allowance');
            // The gate opens on the refusal itself, not the receipt behind it.
            expect(sync.myTurn()).toBe(true);
        });

        it('opens the gate when the attacker stops waiting, and keeps the strike on the outbox', () => {
            followFloor('aaa-host');
            const seq = sync.submitStrike(strike)!;
            expect(sync.myTurn()).toBe(false);
            sync.abandonStrike(seq);
            expect(sync.myTurn()).toBe(true);
            // Still retried: a late answer is still the floor's outcome.
            const sends = session.intentsSent.length;
            vi.advanceTimersByTime((INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS) * 2);
            expect(session.intentsSent.slice(sends).map(envelope => envelope.seq)).toContain(seq);
        });

        it("routes our own outcome to us, not to the observers' renderer, and our KO with it", () => {
            followFloor('aaa-host');
            const own = vi.fn();
            sync.onOwnStrikeResolved = own;
            const observed = vi.fn();
            sync.onStrikeResolved = observed;
            const killed = vi.fn();
            sync.onEnemyDefeated = killed;
            const seq = sync.submitStrike(strike)!;
            session.onFloorEvent!({ seq: 1, floor: 1, body: resolved(seq) }, 'aaa-host');
            session.onFloorEvent!({ seq: 2, floor: 1,
                body: { kind: 'enemyDefeated', enemyId: 'enemy-1', byPeerId: SELF, participants: [SELF] } }, 'aaa-host');
            expect(own).toHaveBeenCalledWith(expect.objectContaining({ kind: 'strikeResolved', seq }));
            expect(observed).not.toHaveBeenCalled();
            // Nothing killed it on our board: the ordered KO is ours to take.
            expect(killed).toHaveBeenCalledWith('enemy-1', SELF, expect.arrayContaining([SELF]));
            // The outcome spent the turn the strike held: it is the round's
            // to give back now, not a strike still in flight.
            expect(sync.roundPeers().find(peer => peer.peerId === SELF)?.spent).toBe(1);
        });

        it('knows a defeat report of ours is pending until the host acknowledges it', () => {
            followFloor('aaa-host');
            sync.reportEnemyDefeated('enemy-1');
            expect(sync.defeatReportPending('enemy-1')).toBe(true);
            expect(sync.defeatReportPending('enemy-2')).toBe(false);
            session.onFloorEvent!({ seq: 1, floor: 1,
                body: { kind: 'intentsSeen', through: { [SELF]: 1 } } }, 'aaa-host');
            expect(sync.defeatReportPending('enemy-1')).toBe(false);
        });
    });

    describe('an item whose intent never reached the host is owed back (doc 39 §3.1 step 11)', () => {
        const AT: GridPos = { x: 6, y: 5 };
        const throwIntent = { kind: 'throwItem' as const, direction: 'right', itemKey: 'oran_berry', spd: 1 };
        /** The host's first ordered event: our intents through `through` arrived. */
        const seen = (through: number) => session.onFloorEvent!({ seq: 1, floor: 1,
            body: { kind: 'intentsSeen', through: { [SELF]: through } } }, 'aaa-host');

        it('a drop or hit report sent on a desynced floor returns false and registers nothing', () => {
            followFloor('aaa-host');
            (sync as unknown as { _desync: { set(v: string): void } })._desync.set('test');
            expect(sync.reportItemDropped(AT, 'apple_red', 2, undefined, true)).toBe(false);
            expect(sync.reportItemHitPeer(PEER, 'oran_berry', true)).toBe(false);
            expect(sync.submitThrow(throwIntent)).toBeNull();
            expect(session.intentsSent).toEqual([]);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('returns false off a floor too', () => {
            expect(sync.reportItemDropped(AT, 'apple_red', 1, undefined, true)).toBe(false);
            expect(sync.reportItemHitPeer(PEER, 'oran_berry', true)).toBe(false);
        });

        it('an acknowledged drop, hit report and host throw are owed nothing', () => {
            followFloor('aaa-host');
            expect(sync.reportItemDropped(AT, 'apple_red', 2, undefined, true)).toBe(true);
            expect(sync.reportItemHitPeer(PEER, 'oran_berry', true)).toBe(true);
            expect(sync.submitThrow(throwIntent)).toBe(3);
            seen(3);
            expect(sync.outboxPending()).toBe(false);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('one still in the outbox when the floor ends is returned exactly once', () => {
            followFloor('aaa-host');
            sync.reportItemDropped(AT, 'apple_red', 2, undefined, true);
            sync.reportItemHitPeer(PEER, 'oran_berry', true);
            sync.submitThrow({ ...throwIntent, itemKey: 'iron_thorn' });
            // The host has only the first.
            seen(1);
            expect(sync.takeUnsentItems()).toEqual([
                { itemKey: 'oran_berry', count: 1 },
                { itemKey: 'iron_thorn', count: 1 },
            ]);
            expect(sync.takeUnsentItems()).toEqual([]);
            sync.stopFloor();
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('carries the tile and count of an owed drop', () => {
            followFloor('aaa-host');
            sync.reportItemDropped(AT, 'apple_red', 2, PEER, true);
            expect(sync.takeUnsentItems()).toEqual([{ itemKey: 'apple_red', count: 2, at: AT }]);
        });

        it('nothing owed crosses a floor: stopFloor clears the ledger', () => {
            followFloor('aaa-host');
            sync.reportItemDropped(AT, 'apple_red', 1, undefined, true);
            sync.stopFloor();
            followFloor('aaa-host');
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('a given-up entry is not settled at the give-up, and is returned once if the floor then ends', async () => {
            followFloor('aaa-host');
            sync.reportItemDropped(AT, 'apple_red', 1, undefined, true);
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
            expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, giveUps: 1 });
            expect(sync.takeUnsentItems()).toEqual([{ itemKey: 'apple_red', count: 1, at: AT }]);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('a given-up entry the host then acknowledges is owed nothing', async () => {
            followFloor('aaa-host');
            sync.reportItemDropped(AT, 'apple_red', 1, undefined, true);
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
            expect(sync.intentRecovering()).toBe(true);
            session.onSnapshot!(initialFloorState(1, 'aaa-host'), 'aaa-host');
            seen(1);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('a drop that is not owed is never tracked', () => {
            followFloor('aaa-host');
            expect(sync.reportItemDropped(AT, 'apple_red', 1)).toBe(true);
            expect(sync.outboxPending()).toBe(true);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('a hit report that does not carry the item is never tracked', () => {
            followFloor('aaa-host');
            expect(sync.reportItemHitPeer(PEER, 'oran_berry')).toBe(true);
            expect(sync.outboxPending()).toBe(true);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('a report held behind a strike counts as queued, and is owed once it is sent', () => {
            followFloor('aaa-host');
            sync.holdStrikeReports();
            expect(sync.reportItemDropped(AT, 'apple_red', 1, undefined, true)).toBe(true);
            expect(sync.reportItemHitPeer(PEER, 'oran_berry', true)).toBe(true);
            expect(session.intentsSent).toEqual([]);
            sync.releaseStrikeReports();
            expect(sync.takeUnsentItems()).toEqual([
                { itemKey: 'apple_red', count: 1, at: AT },
                { itemKey: 'oran_berry', count: 1 },
            ]);
        });

        it("the floor host's own reports, handled inline, are never returned", () => {
            hostFloor();
            expect(sync.reportItemDropped(AT, 'apple_red', 1, undefined, true)).toBe(true);
            expect(sync.reportItemHitPeer(PEER, 'oran_berry', true)).toBe(true);
            expect(sync.submitThrow(throwIntent)).not.toBeNull();
            expect(sync.takeUnsentItems()).toEqual([]);
        });
    });

    describe('a free walk is resent as one move that carries its path (doc 39 §2.5.1)', () => {
        const A = { x: 5, y: 6 };
        const B = { x: 5, y: 7 };
        const C = { x: 5, y: 8 };

        it('sends each free step as it is taken, and resends the unacked ones folded into the newest', async () => {
            followFloor('aaa-host');
            session.intentsSent = [];
            for (const to of [A, B, C]) sync.reportMove(to, 0);
            expect(session.intentsSent.map(envelope => [envelope.seq, envelope.intent])).toEqual([
                [1, expect.objectContaining({ kind: 'move', to: A })],
                [2, expect.objectContaining({ kind: 'move', to: B })],
                [3, expect.objectContaining({ kind: 'move', to: C })],
            ]);
            expect(session.intentsSent.some(envelope => 'via' in envelope.intent && envelope.intent.via)).toBe(false);

            // Every send was lost: the resends walk the whole path at once.
            session.intentsSent = [];
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
            expect(session.intentsSent.map(envelope => [envelope.seq, envelope.intent])).toEqual([
                [1, expect.objectContaining({ kind: 'move', to: C, via: [A, B] })],
                [2, expect.objectContaining({ kind: 'move', to: C, via: [B] })],
                [3, expect.objectContaining({ kind: 'move', to: C })],
            ]);
            expect(session.intentsSent[2].intent).not.toHaveProperty('via');

            // The host's watermark over the whole run retires it.
            session.onFloorEvent!({ seq: 1, floor: 1,
                body: { kind: 'intentsSeen', through: { [SELF]: 3 } } }, 'aaa-host');
            expect(sync.intentDeliveryStats().pending).toBe(0);
        });

        it('never folds a step that spends the round', async () => {
            followFloor('aaa-host');
            sync.seedFloorEnemies([
                { enemyId: 'enemy-1', pos: { x: 8, y: 8 }, dir: 'left', species: 'Rattata', level: 5, shiny: false },
            ]);
            session.intentsSent = [];
            sync.reportMove(A, 0);
            sync.reportMove(B, 0);
            const first = session.intentsSent.map(envelope => envelope.intent);
            session.intentsSent = [];
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
            expect(session.intentsSent.map(envelope => envelope.intent)).toEqual(first);
            expect(first.every(intent => !('via' in intent) || intent.via === undefined)).toBe(true);
        });

        it('host: orders one peerMoved, fires every tile in order, and passes its watermark over the run', () => {
            hostFloor();
            const steps: [string, GridPos][] = [];
            sync.onPeerStepped = (peerId, to) => void steps.push([peerId, to]);
            const a = { x: 6, y: 6 };
            const b = { x: 6, y: 7 };
            const c = { x: 6, y: 8 };
            const deliver = (seq: number, intent: IntentEnvelope['intent']) =>
                session.onFloorIntent!({ from: PEER, floor: 1, seq, intent, sentAt: 0 }, PEER);

            // The original of step 2 overtook a lost step 1, and waits.
            deliver(2, { kind: 'move', to: b, roomIndex: 0 });
            expect(session.sent).toEqual([]);
            // Step 1's resend carries the walk; step 2's stale copy is dropped.
            deliver(1, { kind: 'move', to: c, roomIndex: 0, via: [a, b] });
            expect(session.sent.map(event => event.body)).toEqual([
                { kind: 'peerMoved', peerId: PEER, to: c, roomIndex: 0, spd: undefined, via: [a, b] },
                // Three free steps on a three-player floor: the world ticks,
                // as it would have after the third separate step.
                { kind: 'roundAdvanced', round: 1 },
                { kind: 'intentsSeen', through: { [PEER]: 3 } },
            ]);
            expect(steps).toEqual([[PEER, a], [PEER, b], [PEER, c]]);
            expect(sync.roundPeers().find(peer => peer.peerId === PEER)?.spent).toBe(0);

            // Step 3 is a duplicate now: no second walk.
            deliver(3, { kind: 'move', to: c, roomIndex: 0 });
            deliver(4, { kind: 'move', to: { x: 6, y: 9 }, roomIndex: 0 });
            expect(steps).toEqual([[PEER, a], [PEER, b], [PEER, c], [PEER, { x: 6, y: 9 }]]);
            expect(sync.desync()).toBeNull();
        });

        it("guest: a teammate's collapsed walk fires the tile triggers on every tile, then the landing", () => {
            followFloor('aaa-host');
            const steps: [string, GridPos][] = [];
            sync.onPeerStepped = (peerId, to) => void steps.push([peerId, to]);
            session.onFloorEvent!({ seq: 1, floor: 1, body: {
                kind: 'peerMoved', peerId: PEER, to: { x: 7, y: 8 }, roomIndex: 0,
                via: [{ x: 7, y: 6 }, { x: 7, y: 7 }],
            } }, 'aaa-host');
            expect(steps).toEqual([[PEER, { x: 7, y: 6 }], [PEER, { x: 7, y: 7 }], [PEER, { x: 7, y: 8 }]]);
        });
    });
});

describe('FloorSyncService — a floor host that arrives late (doc 51 §3 B)', () => {
    /** The follower: the lowest id, so the rightful host once it arrives. */
    const LOW = 'aaa';
    /** The launcher, who built the floor first. */
    const LAUNCHER = 'bbb';
    const SPAWNS = [
        { peerId: LOW, pos: { x: 5, y: 5 }, roomIndex: 0 },
        { peerId: LAUNCHER, pos: { x: 6, y: 5 }, roomIndex: 0 },
    ];
    const ROSTER = [
        { enemyId: 'enemy-0', pos: { x: 20, y: 20 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        { enemyId: 'enemy-1', pos: { x: 30, y: 20 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
    ];
    /** Connected, but in town — reading the Follow / Stay prompt. */
    const inTown = (peerId: string): FakePresence => ({ ...dungeonPresence(peerId, 0), location: 'hub' });

    let clients: FloorSyncService[] = [];

    beforeEach(() => {
        vi.useFakeTimers();
        clients = [];
    });

    afterEach(() => {
        for (const sync of clients) sync.stopFloor();
        vi.useRealTimers();
    });

    function launcherHostsAlone(net: FakeNet) {
        const launcher = net.client(LAUNCHER);
        clients.push(launcher.sync);
        launcher.session.presence = [inTown(LOW)];
        launcher.sync.startFloor(1);
        launcher.sync.seedExpectedPeers(SPAWNS);
        launcher.sync.seedFloorEnemies(ROSTER);
        expect(launcher.sync.isHosting()).toBe(false);
        vi.advanceTimersByTime(BALANCE.floorArrivalGraceMs);
        launcher.sync.reevaluateHost();
        expect(launcher.sync.isHosting()).toBe(true);
        return launcher;
    }

    function lowBuildsTheFloor(net: FakeNet) {
        const low = net.client(LOW);
        clients.push(low.sync);
        low.session.presence = [dungeonPresence(LAUNCHER, 1)];
        low.sync.startFloor(1);
        low.sync.seedExpectedPeers(SPAWNS);
        low.sync.seedFloorEnemies(ROSTER);
        expect(low.sync.isHosting()).toBe(true);
        return low;
    }

    /** A word of how far LOW's own floor has got: only a host sends one. */
    const lowIsAt = (seq: number): FloorEvent => ({ seq, floor: 1, body: { kind: 'stateHash', hash: 1, round: 0 } });

    /** Presence puts LOW on the launcher's floor: each says how far its own has got, and the older one is given up. */
    function meet(net: FakeNet, ...clients: { session: FakeSession; sync: FloorSyncService }[]): void {
        for (const { session, sync } of clients) {
            session.presence = [dungeonPresence(LOW, 1), ...session.presence.filter(peer => peer.peerId !== LOW)];
            sync.reevaluateHost();
        }
        net.flush();
        for (const { sync } of clients) sync.reevaluateHost();
    }

    // Until 2027-01-01 the launcher took LOW's floor here as well, and what it had done alone was undone.
    it('the launcher’s floor went further: LOW takes it, and then hosts it', () => {
        const net = new FakeNet();
        const launcher = launcherHostsAlone(net);
        for (let step = 0; step < 5; step++) {
            launcher.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21 + step, y: 20 });
        }
        net.flush();
        const played = launcher.sync.appliedSeq();
        const low = lowBuildsTheFloor(net);
        low.sync.hostAnnounceEnemyAction('enemy-1', 'move', 'left', { x: 29, y: 20 });
        const adopted = vi.fn();
        low.sync.onFloorAdopted = adopted;
        meet(net, launcher);
        expect(launcher.sync.isHosting()).toBe(true);
        low.sync.reevaluateHost();
        net.flush();
        expect(adopted).toHaveBeenCalledWith(expect.objectContaining({ seq: played }), 'handover');
        // Its first word on the floor it took is ordered, and the lowest id hosts again.
        low.sync.reportMove({ x: 5, y: 6 }, 0);
        net.flush();
        for (let pass = 0; pass < 2; pass++) {
            for (const { sync } of [low, launcher]) sync.reevaluateHost();
            net.flush();
        }
        expect(low.sync.isHosting()).toBe(true);
        expect(launcher.sync.hostId()).toBe(LOW);
        for (const { sync } of [low, launcher]) {
            expect(sync.enemyStates()['enemy-0']?.pos).toEqual({ x: 25, y: 20 });
            expect(sync.enemyStates()['enemy-1']?.pos).toEqual({ x: 30, y: 20 });
            expect(sync.desync()).toBeNull();
        }
    });

    it('the launcher converges on the rightful host’s stream when that one went further', () => {
        const lowEvents = 12;
        const net = new FakeNet();
        const launcher = launcherHostsAlone(net);
        const adopted = vi.fn();
        launcher.sync.onFloorAdopted = adopted;
        const enemiesAdopted = vi.fn();
        launcher.sync.onEnemiesAdopted = enemiesAdopted;
        // Alone on the floor, the launcher runs enemy AI and emits N events.
        for (let step = 0; step < 5; step++) {
            launcher.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21 + step, y: 20 });
        }
        launcher.sync.hostSetEnemyHp('enemy-1', 3);
        net.flush();
        const launcherSeq = launcher.sync.appliedSeq();
        expect(launcherSeq).toBe(7); // hostChanged + six

        // The follower builds the floor at last, is elected, and plays on.
        const low = lowBuildsTheFloor(net);
        for (let step = 0; step < lowEvents; step++) {
            low.sync.hostAnnounceEnemyAction('enemy-1', 'move', 'left', { x: 29 - step, y: 20 });
        }
        net.flush();

        // The launcher's presence catches up: it demotes and hands over.
        meet(net, launcher);
        net.flush();
        expect(launcher.sync.isHosting()).toBe(false);
        expect(launcher.sync.hostId()).toBe(LOW);
        expect(adopted).toHaveBeenCalledOnce();
        expect(adopted).toHaveBeenCalledWith(expect.objectContaining({ seq: lowEvents }), 'handover');
        // The bodies follow the adopted roster too, and before the scene's
        // cold-join settling reads them (doc 51 §3).
        expect(enemiesAdopted).toHaveBeenCalledOnce();
        expect(enemiesAdopted).toHaveBeenCalledWith(
            expect.objectContaining({ hosting: false, enemies: low.sync.enemyStates() }),
        );
        expect(enemiesAdopted.mock.invocationCallOrder[0])
            .toBeLessThan(adopted.mock.invocationCallOrder[0]);
        expect(launcher.sync.appliedSeq()).toBe(lowEvents);
        expect(launcher.sync.myTurn()).toBe(true);

        // Nothing the rightful host sends from here on is dropped.
        low.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'down', { x: 20, y: 21 });
        low.sync.hostSetEnemyHp('enemy-0', 7);
        net.flush();
        expect(launcher.sync.appliedSeq()).toBe(low.sync.appliedSeq());
        expect(launcher.sync.enemyStates()).toEqual(low.sync.enemyStates());
        expect(launcher.sync.enemyStates()['enemy-0']).toMatchObject({ pos: { x: 20, y: 21 }, hp: 7 });

        // The hash is compared at a seq both share, and agrees.
        const requestsBefore = launcher.session.snapshotRequests;
        vi.advanceTimersByTime(BALANCE.floorHashIntervalMs);
        net.flush();
        const hash = low.session.sent.filter(event => event.body.kind === 'stateHash').at(-1);
        expect(hash?.seq).toBe(launcher.sync.appliedSeq());
        expect(launcher.session.snapshotRequests).toBe(requestsBefore);
        expect(launcher.sync.desync()).toBeNull();
        expect(low.sync.desync()).toBeNull();

        // The launcher's outbox followed the handover: its next report is
        // numbered for the new host and lands.
        launcher.sync.reportMove({ x: 6, y: 6 }, 0);
        net.flush();
        expect(low.sync.peerSharedPos(LAUNCHER)).toEqual({ x: 6, y: 6 });
        expect(launcher.sync.peerSharedPos(LAUNCHER)).toEqual({ x: 6, y: 6 });
    });

    it('a follower of the interim host hands over too', () => {
        const net = new FakeNet();
        const THIRD = 'ccc';
        const launcher = launcherHostsAlone(net);
        const third = net.client(THIRD);
        clients.push(third.sync);
        launcher.session.presence = [inTown(LOW), dungeonPresence(THIRD, 1)];
        third.session.presence = [inTown(LOW), dungeonPresence(LAUNCHER, 1)];
        third.sync.startFloor(1, undefined, { joiningInProgress: true });
        net.flush();
        launcher.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21, y: 20 });
        net.flush();
        expect(third.sync.appliedSeq()).toBe(launcher.sync.appliedSeq());

        const low = lowBuildsTheFloor(net);
        low.session.presence.push(dungeonPresence(THIRD, 1));
        for (let step = 0; step < 12; step++) {
            low.sync.hostAnnounceEnemyAction('enemy-1', 'move', 'left', { x: 29 - step, y: 20 });
        }
        net.flush();

        meet(net, launcher, third);
        net.flush();
        third.sync.reevaluateHost();
        net.flush();
        low.sync.hostAnnounceEnemyAction('enemy-1', 'move', 'left', { x: 28, y: 20 });
        net.flush();
        for (const client of [launcher, third]) {
            expect(client.sync.hostId()).toBe(LOW);
            expect(client.sync.appliedSeq()).toBe(low.sync.appliedSeq());
            expect(client.sync.enemyStates()).toEqual(low.sync.enemyStates());
        }
    });

    it('an ordinary migration keeps the stream: the old host is gone, not beside us', () => {
        const net = new FakeNet();
        const launcher = launcherHostsAlone(net);
        const third = net.client('ccc');
        clients.push(third.sync);
        launcher.session.presence = [dungeonPresence('ccc', 1)];
        third.session.presence = [dungeonPresence(LAUNCHER, 1)];
        third.sync.startFloor(1);
        launcher.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21, y: 20 });
        net.flush();
        const adopted = vi.fn();
        third.sync.onFloorAdopted = adopted;

        // The launcher leaves; the follower claims the floor from its own seq.
        third.session.presence = [];
        third.sync.reevaluateHost();
        net.flush();
        expect(third.sync.isHosting()).toBe(true);
        expect(adopted).not.toHaveBeenCalled();
        expect(third.sync.enemyStates()['enemy-0']?.pos).toEqual({ x: 21, y: 20 });
    });

    it('gives up visibly when the rightful host never hands its floor over', () => {
        const net = new FakeNet();
        const launcher = launcherHostsAlone(net);
        launcher.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21, y: 20 });
        net.flush();
        // Presence says LOW is on the floor, and no word of a floor of its
        // own: it is still building it, and ours is the only one.
        meet(net, launcher);
        vi.advanceTimersByTime(2 * BALANCE.floorSnapshotRequestHoldMs);
        launcher.sync.reevaluateHost();
        expect(launcher.sync.isHosting()).toBe(true);
        // Then it has one that went further, and never answers for it.
        launcher.session.onFloorEvent!(lowIsAt(50), LOW);
        launcher.sync.reevaluateHost();
        expect(launcher.sync.isHosting()).toBe(false);
        expect(launcher.sync.myTurn()).toBe(false);
        vi.advanceTimersByTime(BALANCE.floorHostHandoverTimeoutMs - 1);
        expect(launcher.sync.desync()).toBeNull();
        // It asked again on the sweep cadence while it waited.
        expect(launcher.session.snapshotRequests).toBeGreaterThan(1);
        vi.advanceTimersByTime(1);
        expect(launcher.sync.desync()).toContain('did not hand over');
    });

    it('takes its own floor back when the host it was yielding to leaves first', () => {
        const net = new FakeNet();
        const launcher = launcherHostsAlone(net);
        launcher.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21, y: 20 });
        net.flush();
        meet(net, launcher);
        launcher.session.onFloorEvent!(lowIsAt(50), LOW);
        launcher.sync.reevaluateHost();
        expect(launcher.sync.hostId()).toBe(LOW);
        launcher.session.presence = [inTown(LOW)];
        launcher.sync.reevaluateHost();
        expect(launcher.sync.isHosting()).toBe(true);
        expect(launcher.sync.hostId()).toBe(LAUNCHER);
        expect(launcher.sync.enemyStates()['enemy-0']?.pos).toEqual({ x: 21, y: 20 });
        vi.advanceTimersByTime(BALANCE.floorHostHandoverTimeoutMs);
        expect(launcher.sync.desync()).toBeNull();
    });
});

/**
 * The co-op softlock (owner report 2026-09-30): "as host, I saw a pokemon
 * and entered combat. My friend was beside me, but couldn't see the pokemon,
 * so they moved past me and entered combat, and then it said they were
 * waiting on me, but any buttons I pressed weren't doing anything."
 *
 * "Host" is the party leader, who launched the run. The friend has the
 * lower id, so the friend is the rightful floor host, and was still at the
 * Follow prompt when the leader went down the stairs. The leader hosts
 * alone and fights; rounds advance on the LEADER's stream. The friend builds
 * the floor later on its own stream, from round 0, and plays on it (the
 * enemy it cannot see is the one the leader's stream fought: doc 51 §3 A/B).
 * The leader then hands over and adopts the friend's floor at the friend's
 * round.
 *
 * Root cause: nothing re-anchored the leader's TURN ENGINE on that
 * adoption. `TurnEngine.lastProcessedRound` (turn-engine.ts, written only
 * where a world tick finishes) still held the leader's own round count, and
 * `requestExternalTick` treats any round but the next one as a desync. So
 * the friend's next `roundAdvanced` halted the engine, `halt()` locked the
 * leader's input for the rest of the floor, and floor-sync desynced. The
 * friend's round kept waiting on a player who could no longer act. Before
 * #539 the same fork failed one step earlier: the leader's intents kept the
 * old stream's numbers, were buffered "ahead" by the friend forever, and
 * their unacknowledged spends held the leader's turn gate shut.
 *
 * Fix: floor-sync reports every adoption (`onRoundRebased`), and the scene
 * re-anchors the engine (`TurnEngine.rebaseExternalRound`).
 */
describe('FloorSyncService — the player whose turn it is can act after adopting a floor (owner report 2026-09-30)', () => {
    const FRIEND = 'aaa';
    const LEADER = 'bbb';
    const SPAWNS = [
        { peerId: FRIEND, pos: { x: 5, y: 5 }, roomIndex: 0 },
        { peerId: LEADER, pos: { x: 6, y: 5 }, roomIndex: 0 },
    ];
    /** The enemy both fight, in range of both spawns. */
    const FIGHT = { enemyId: 'enemy-0', pos: { x: 8, y: 5 }, dir: 'down', species: 'Rattata', level: 5, shiny: false };
    const inTown = (peerId: string): FakePresence => ({ ...dungeonPresence(peerId, 0), location: 'hub' });

    let clients: FloorSyncService[] = [];
    let engines: ReturnType<typeof roundEngine>[] = [];

    beforeEach(() => {
        vi.useFakeTimers();
        clients = [];
        engines = [];
    });

    afterEach(async () => {
        for (const sync of clients) sync.stopFloor();
        for (const engine of engines) await engine.stop();
        vi.useRealTimers();
    });

    /** Deliver everything and let each engine finish the world tick it owes. */
    async function settle(net: FakeNet): Promise<void> {
        for (let pass = 0; pass < 5; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(500);
        }
        net.flush();
    }

    /** Wire a client's round stream to a real engine, as DungeonScene does. */
    function wire(sync: FloorSyncService) {
        const rig = roundEngine();
        engines.push(rig);
        sync.onRoundAdvanced = (round, engaged) => rig.engine.requestExternalTick(round, engaged);
        sync.onRoundRebased = round => rig.engine.rebaseExternalRound(round);
        rig.engine.rebaseExternalRound(sync.round());
        return rig;
    }

    it('the leader takes its turn on the friend’s floor, rounds ahead of its own', async () => {
        const net = new FakeNet();
        const leader = net.client(LEADER);
        clients.push(leader.sync);
        leader.session.presence = [inTown(FRIEND)];
        leader.sync.startFloor(1);
        leader.sync.seedExpectedPeers(SPAWNS);
        leader.sync.seedFloorEnemies([FIGHT]);
        const leaderEngine = wire(leader.sync);
        await vi.advanceTimersByTimeAsync(BALANCE.floorArrivalGraceMs);
        leader.sync.reevaluateHost();
        expect(leader.sync.isHosting()).toBe(true);
        // The friend is still in town, so the sweep takes their seat.
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * SWEEP_STRIKES_HUB);
        await settle(net);
        expect(leader.sync.roundPeers().map(p => p.peerId)).toEqual([LEADER]);

        // Alone, the leader fights: two rounds on its own stream.
        const own = leader.sync.round();
        for (let round = 1; round <= 2; round++) {
            leader.sync.submitIntent({ kind: 'attack', direction: 'right', moveName: 'Tackle' });
            await settle(net);
            expect(leader.sync.round()).toBe(own + round);
        }
        const ticksAlone = leaderEngine.ticks();
        expect(ticksAlone).toBe(own + 2);

        // The friend builds the floor at last and plays it on its own stream,
        // rounds past the leader's. (Its round waits on the leader, whose
        // presence is on this floor, so each is closed by the turn timeout.)
        const friend = net.client(FRIEND);
        clients.push(friend.sync);
        friend.session.presence = [dungeonPresence(LEADER, 1)];
        friend.sync.startFloor(1);
        friend.sync.seedExpectedPeers(SPAWNS);
        friend.sync.seedFloorEnemies([FIGHT]);
        expect(friend.sync.isHosting()).toBe(true);
        // The two are out of each other's reach meanwhile, or the friend would
        // take the leader's floor while that is the one further on.
        net.cut(FRIEND, LEADER);
        const ahead = own + 4;
        for (let round = 1; round <= ahead; round++) {
            friend.sync.submitIntent({ kind: 'attack', direction: 'right', moveName: 'Tackle' });
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs);
            net.flush();
            expect(friend.sync.round()).toBe(round);
        }

        net.heal(FRIEND, LEADER);

        // The leader's presence catches up: it hands over and adopts, since
        // the friend's floor is the one that went further.
        expect(friend.sync.appliedSeq()).toBeGreaterThan(leader.sync.appliedSeq());
        leader.session.presence = [dungeonPresence(FRIEND, 1)];
        leader.sync.reevaluateHost();
        net.flush();
        leader.sync.reevaluateHost();
        await settle(net);
        expect(leader.sync.isHosting()).toBe(false);
        expect(leader.sync.round()).toBe(ahead);

        // The friend moves in and acts; the round now waits on the leader.
        friend.sync.submitIntent({ kind: 'attack', direction: 'right', moveName: 'Tackle' });
        net.flush();
        await settle(net);
        expect(friend.sync.roundPeers().find(p => p.peerId === LEADER)).toMatchObject({
            engaged: true,
            spent: 0,
        });

        // ...and the leader CAN act: its gate is open, its prompt is up, and
        // its action reaches the host and closes the round on both screens.
        expect(leader.sync.desync()).toBeNull();
        expect(leader.sync.myTurn()).toBe(true);
        expect(leaderEngine.prompting()).toBe(true);
        leader.sync.submitIntent({ kind: 'attack', direction: 'left', moveName: 'Tackle' });
        net.flush();
        await settle(net);
        expect(friend.sync.round()).toBe(ahead + 1);
        expect(leader.sync.round()).toBe(ahead + 1);
        expect(leader.sync.desync()).toBeNull();
        // The adopted round ran its world tick, and the prompt came back.
        expect(leaderEngine.ticks()).toBe(ticksAlone + 1);
        expect(leaderEngine.prompting()).toBe(true);
    });

    it('a cold join onto a floor already past round 0 takes its first turn', async () => {
        const net = new FakeNet();
        const host = net.client(FRIEND);
        clients.push(host.sync);
        host.session.presence = [dungeonPresence(LEADER, 1)];
        host.sync.startFloor(1);
        host.sync.seedExpectedPeers(SPAWNS);
        host.sync.seedFloorEnemies([FIGHT]);
        // Three rounds go by before the joiner arrives.
        for (let round = 1; round <= 3; round++) {
            host.sync.submitIntent({ kind: 'attack', direction: 'right', moveName: 'Tackle' });
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs);
            net.flush();
        }
        expect(host.sync.round()).toBe(3);

        const joiner = net.client(LEADER);
        clients.push(joiner.sync);
        joiner.session.presence = [dungeonPresence(FRIEND, 1)];
        joiner.sync.startFloor(1, undefined, { joiningInProgress: true });
        const joinerEngine = wire(joiner.sync);
        joiner.sync.seedExpectedPeers(SPAWNS);
        joiner.sync.seedFloorEnemies([FIGHT]);
        net.flush();
        await settle(net);
        expect(joiner.sync.round()).toBe(3);

        host.sync.submitIntent({ kind: 'attack', direction: 'right', moveName: 'Tackle' });
        joiner.sync.submitIntent({ kind: 'attack', direction: 'left', moveName: 'Tackle' });
        net.flush();
        await settle(net);
        expect(host.sync.round()).toBe(4);
        expect(joiner.sync.round()).toBe(4);
        expect(joiner.sync.desync()).toBeNull();
        expect(joinerEngine.ticks()).toBe(1);
        expect(joinerEngine.prompting()).toBe(true);
        expect(joiner.sync.myTurn()).toBe(true);
    });
});

describe('FloorSyncService — the launcher waits for a follower answering the run start (doc 51 §3 B)', () => {
    const FOLLOWER = '000-follower';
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

    function launch(): void {
        session.presence = [{ ...dungeonPresence(FOLLOWER, 0), location: 'hub' }];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: FOLLOWER, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
    }

    it('an arriving follower keeps the launcher from promoting itself', async () => {
        launch();
        // The launcher walks while it waits; its reports go unanswered.
        sync.reportMove({ x: 5, y: 6 }, 0);
        // Twelve seconds used to be the whole window.
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * 4);
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        expect(sync.hostId()).toBe(FOLLOWER);

        // The follower chose Follow and arrives: it hosts, the launcher never did.
        session.presence = [dungeonPresence(FOLLOWER, 1)];
        await vi.advanceTimersByTimeAsync(BALANCE.floorArrivalGraceMs);
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        expect(sync.hostId()).toBe(FOLLOWER);
        expect(session.sent).toEqual([]);
    });

    it('a follower who chose Stay still frees the floor, before the launcher’s reports desync', async () => {
        launch();
        sync.reportMove({ x: 5, y: 6 }, 0);
        await vi.advanceTimersByTimeAsync(BALANCE.floorArrivalGraceMs - 1);
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(true);
        expect(sync.hostId()).toBe(SELF);
        // The report that waited out the grace is ordered by the new host.
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
        expect(sync.selfSharedPos()).toEqual({ x: 5, y: 6 });
        expect(sync.desync()).toBeNull();
        expect(BALANCE.floorArrivalGraceMs).toBeLessThan(2 * INTENT_RESEND_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
    });

    it('a follower who disconnected is not waited for at all', () => {
        session.presence = [];
        sync.startFloor(1);
        sync.seedExpectedPeers([{ peerId: FOLLOWER, pos: { x: 6, y: 5 } }]);
        expect(sync.isHosting()).toBe(true);
    });
});

describe('FloorSyncService.hostId', () => {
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

    it('follows election, demotion and migration, and clears off the floor', () => {
        expect(sync.hostId()).toBeNull();
        session.presence = [dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        expect(sync.hostId()).toBe(SELF);
        expect(sync.currentHostId()).toBe(SELF);

        // Demotion: a lower id reaches the floor, and its own went further.
        session.presence = [dungeonPresence('000-lower', 1), dungeonPresence(PEER, 1)];
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(true);
        session.onFloorEvent!({ seq: 9, floor: 1, body: { kind: 'stateHash', hash: 1, round: 0 } }, '000-lower');
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);
        expect(sync.hostId()).toBe('000-lower');
        expect(sync.currentHostId()).toBe('000-lower');

        // It leaves. Standing aside, we asked for its floor, and no intent
        // of ours has been ordered on it: until the hold lapses we are
        // benched, on our own election as on everyone else's (doc 52 §3.3).
        session.presence = [dungeonPresence(PEER, 1)];
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(false);

        // Migration: the hold lapses, and we claim the floor.
        vi.advanceTimersByTime(BALANCE.floorSnapshotRequestHoldMs);
        sync.reevaluateHost();
        expect(sync.isHosting()).toBe(true);
        expect(sync.hostId()).toBe(SELF);
        expect(sync.currentHostId()).toBe(SELF);

        sync.stopFloor();
        expect(sync.hostId()).toBeNull();
    });

    it('follows a migrated host’s announcement on a follower', () => {
        session.presence = [dungeonPresence('000-host', 1), dungeonPresence('aaa-next', 1)];
        sync.startFloor(1);
        expect(sync.hostId()).toBe('000-host');
        session.presence = [dungeonPresence('aaa-next', 1)];
        session.onFloorEvent!(
            { seq: 1, floor: 1, body: { kind: 'hostChanged', hostId: 'aaa-next' } },
            'aaa-next',
        );
        expect(sync.hostId()).toBe('aaa-next');
    });
});

describe('FloorSyncService — the co-op turn timeout (owner report 2026-09-30)', () => {
    const HOST_ID = 'aaa';
    const GUEST = 'bbb';
    const SPAWNS = [
        { peerId: HOST_ID, pos: { x: 5, y: 5 }, roomIndex: 0 },
        { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
    ];
    /** In combat range of both spawns: every round gates on both players. */
    const FIGHT = [{ enemyId: 'enemy-0', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }];

    let clients: FloorSyncService[] = [];

    beforeEach(() => {
        vi.useFakeTimers();
        clients = [];
    });

    afterEach(() => {
        for (const sync of clients) sync.stopFloor();
        vi.useRealTimers();
    });

    function party(net: FakeNet) {
        const host = net.client(HOST_ID);
        const guest = net.client(GUEST);
        host.session.presence = [dungeonPresence(GUEST, 1)];
        guest.session.presence = [dungeonPresence(HOST_ID, 1)];
        for (const side of [host, guest]) {
            clients.push(side.sync);
            side.sync.startFloor(1);
            side.sync.seedExpectedPeers(SPAWNS);
            side.sync.seedFloorEnemies(FIGHT);
        }
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        expect(guest.sync.isHosting()).toBe(false);
        return { host, guest };
    }

    const timedOut = (sent: FloorEvent[]) =>
        sent.filter(e => e.body.kind === 'peerWaited' && e.body.timedOut === true);

    it('a charge lost with a turn is told to every other screen, and a plain wait is not (doc 83 §3.8)', () => {
        const net = new FakeNet();
        const { host, guest } = party(net);
        const lost: string[] = [];
        host.sync.onPeerChargeLost = peerId => void lost.push(`host hears ${peerId}`);
        guest.sync.onPeerChargeLost = peerId => void lost.push(`guest hears ${peerId}`);
        host.sync.submitIntent({ kind: 'wait' });
        guest.sync.submitIntent({ kind: 'wait', spd: 1, chargeLost: true });
        net.flush();
        expect(host.sync.round()).toBe(1);
        expect(lost).toEqual([`host hears ${GUEST}`]);
        guest.sync.submitIntent({ kind: 'wait', spd: 1 });
        host.sync.submitIntent({ kind: 'wait', spd: 1, chargeLost: true });
        net.flush();
        expect(lost).toEqual([`host hears ${GUEST}`, `guest hears ${HOST_ID}`]);
    });

    it('skips the stalled player’s turn once, at 25s, and the round goes on on both clients', async () => {
        const net = new FakeNet();
        const { host, guest } = party(net);
        const skipped = { host: vi.fn(), guest: vi.fn() };
        host.sync.onTurnTimedOut = skipped.host;
        guest.sync.onTurnTimedOut = skipped.guest;

        // The host takes its turn; the guest sits on theirs.
        host.sync.submitIntent({ kind: 'wait' });
        net.flush();
        expect(host.sync.round()).toBe(0);
        expect(guest.sync.myTurn()).toBe(true);
        // Both screens run the guest's clock, and only the guest's.
        expect([...host.sync.turnClocks().keys()]).toEqual([GUEST]);
        expect([...guest.sync.turnClocks().keys()]).toEqual([GUEST]);
        // …on the same deadline: the guest's countdown reaches 0 the moment
        // the host's timer skips them, because both read one BALANCE value.
        expect(guest.sync.turnClocks().get(GUEST)).toBe(host.sync.turnClocks().get(GUEST));
        expect(host.sync.turnClocks().get(GUEST)! - Date.now()).toBe(BALANCE.coopTurnTimeoutMs);

        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs - 1);
        net.flush();
        expect(timedOut(host.session.sent)).toHaveLength(0);
        expect(host.sync.round()).toBe(0);

        await vi.advanceTimersByTimeAsync(1);
        net.flush();
        expect(timedOut(host.session.sent).map(e => e.body)).toEqual([
            { kind: 'peerWaited', peerId: GUEST, timedOut: true },
        ]);
        expect(host.sync.round()).toBe(1);
        expect(guest.sync.round()).toBe(1);
        expect(skipped.host.mock.calls).toEqual([[GUEST]]);
        expect(skipped.guest.mock.calls).toEqual([[GUEST]]);

        // Round 1 is an ordinary round: both act, nobody is skipped.
        expect(host.sync.myTurn()).toBe(true);
        expect(guest.sync.myTurn()).toBe(true);
        host.sync.submitIntent({ kind: 'wait' });
        guest.sync.submitIntent({ kind: 'wait' });
        net.flush();
        expect(host.sync.round()).toBe(2);
        expect(guest.sync.round()).toBe(2);
        expect(timedOut(host.session.sent)).toHaveLength(1);
    });

    it('starts a player’s clock when the round starts waiting on them, not at the last round boundary', async () => {
        const net = new FakeNet();
        const { host, guest } = party(net);
        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs - 2_000);
        net.flush();
        // Both were owed a turn all along; the guest acts late, and the
        // host's own clock has not been reset by it.
        guest.sync.submitIntent({ kind: 'wait' });
        net.flush();
        expect([...host.sync.turnClocks().keys()]).toEqual([HOST_ID]);
        await vi.advanceTimersByTimeAsync(2_000);
        net.flush();
        expect(timedOut(host.session.sent).map(e => e.body)).toEqual([
            { kind: 'peerWaited', peerId: HOST_ID, timedOut: true },
        ]);
        expect(guest.sync.round()).toBe(1);
        // Round 1 starts a fresh 25s for both.
        const deadline = host.sync.turnClocks().get(GUEST)!;
        expect(deadline - Date.now()).toBe(BALANCE.coopTurnTimeoutMs);
        expect(guest.sync.turnClocks().get(GUEST)).toBe(deadline);
    });

    it('never arms alone: a solo floor runs no clock at all', async () => {
        const net = new FakeNet();
        const solo = net.client(HOST_ID);
        clients.push(solo.sync);
        solo.sync.startFloor(1);
        solo.sync.seedExpectedPeers([SPAWNS[0]]);
        solo.sync.seedFloorEnemies(FIGHT);
        expect(solo.sync.isHosting()).toBe(true);
        expect(solo.sync.turnClocks().size).toBe(0);
        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs * 10);
        net.flush();
        expect(timedOut(solo.session.sent)).toHaveLength(0);
        expect(solo.sync.round()).toBe(0);
        expect(solo.sync.myTurn()).toBe(true);
    });

    it('waits for a cutscene watcher instead of skipping them', async () => {
        const net = new FakeNet();
        const { host } = party(net);
        host.session.presence = [{ ...dungeonPresence(GUEST, 1), inCutscene: 1 }];
        host.sync.submitIntent({ kind: 'wait' });
        net.flush();
        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs * 3);
        net.flush();
        expect(timedOut(host.session.sent)).toHaveLength(0);
        // The cinematic ends: the next check skips them.
        host.session.presence = [dungeonPresence(GUEST, 1)];
        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnClockRetryMs);
        net.flush();
        expect(timedOut(host.session.sent)).toHaveLength(1);
        expect(host.sync.round()).toBe(1);
    });
});


describe('FloorSyncService — a teammate swap is mutual (owner 2026-11-06, doc 10 §3.1)', () => {
    let sync: FloorSyncService;
    let session: FakeSession;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useClass: FakeSession }],
        });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        // SELF hosts at 5,5 beside PEER at 6,5; VICTIM at 7,5 is a third
        // player. One enemy in range of all three: rounds are live.
        session.presence = [dungeonPresence(PEER, 1), dungeonPresence(VICTIM, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: VICTIM, pos: { x: 7, y: 5 }, roomIndex: 0 },
        ]);
        sync.seedFloorEnemies([
            { enemyId: 'enemy', pos: { x: 6, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        ]);
        session.sent = [];
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    const peerWalksIntoUs = () =>
        session.onFloorIntent!(
            { from: PEER, intent: { kind: 'move', to: { x: 5, y: 5 }, roomIndex: 0, swapOffer: true }, sentAt: 0 },
            PEER,
        );

    it('a one-sided bump into us moves nobody and leaves our turn ours', () => {
        const swapped = vi.fn();
        sync.onSwapped = swapped;

        peerWalksIntoUs();

        expect(session.sent.filter(event => event.body.kind === 'peerMoved')).toEqual([]);
        expect(swapped).not.toHaveBeenCalled();
        expect(sync.myTurn()).toBe(true);
        expect(sync.peerSharedPos(PEER)).toEqual({ x: 6, y: 5 });
    });

    it('our own bump is an offer that does not hold our turn', () => {
        sync.offerSwap({ x: 6, y: 5 }, 0, 1);
        expect(sync.myTurn()).toBe(true);
        expect(sync.selfSharedPos()).toEqual({ x: 5, y: 5 });
    });

    it('walking into each other swaps us both, walks us, and spends both turns', () => {
        const swapped = vi.fn();
        sync.onSwapped = swapped;

        sync.offerSwap({ x: 6, y: 5 }, 0, 1);
        peerWalksIntoUs();

        expect(swapped).toHaveBeenCalledExactlyOnceWith({ x: 6, y: 5 }, true);
        expect(sync.selfSharedPos()).toEqual({ x: 6, y: 5 });
        expect(sync.peerSharedPos(PEER)).toEqual({ x: 5, y: 5 });
        // Both turns are gone; the round waits on VICTIM alone
        expect(sync.myTurn()).toBe(false);
        expect(sync.round()).toBe(0);
    });

    it('a swap against a player who already locked a different action is blocked', () => {
        const swapped = vi.fn();
        sync.onSwapped = swapped;
        session.onFloorIntent!({ from: PEER, intent: { kind: 'wait' }, sentAt: 0 }, PEER);

        sync.offerSwap({ x: 6, y: 5 }, 0, 1);

        expect(swapped).not.toHaveBeenCalled();
        expect(sync.selfSharedPos()).toEqual({ x: 5, y: 5 });
        expect(sync.myTurn()).toBe(true);
    });
});
