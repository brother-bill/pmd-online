import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import type { FloorSimState } from '../lib/floor-state';
import { parseFloorEvent } from '../lib/parse';
import type { DecoyState, FloorEvent } from '../lib/protocol';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';
import {
    FAKE_SELF_ID,
    FakeSession,
    dungeonPresence,
} from '../../../../testing/floor-sync-net.harness';

/**
 * Three co-op seams of doc 55 §4.6 / §4.12, at the floor-sync layer:
 *
 * - decoys ride the host's ordered events, so a teammate's board can follow
 *   the host's (and an older client, which drops the field, keeps its seq);
 * - a revive whose verdict a snapshot skipped is settled, never left owing;
 * - `dropsActions` names exactly the windows in which an action would be
 *   dropped, which is what the scene refuses input on.
 */

const SELF = FAKE_SELF_ID;
const HOST = 'aaa-host';
const PEER = 'bbb-peer';

const DECOY: DecoyState = { id: 'decoy-peer-bbb-peer-3', at: { x: 6, y: 6 }, ally: true, hp: 20, level: 8 };

describe('co-op recovery: decoys, revive verdicts and held actions', () => {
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

    /** Host a floor with PEER on it (SELF sorts below PEER). */
    function hostFloor(): void {
        session.presence = [dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(true);
        expect(sync.hostResolvesCombat()).toBe(true);
        session.sent = [];
    }

    /** Follow HOST's floor, with PEER on it too. */
    function followFloor(): void {
        session.presence = [dungeonPresence(HOST, 1), dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: HOST, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 7, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(false);
        session.sent = [];
    }

    const shared = () => (sync as unknown as { state: FloorSimState }).state;
    const decoysOn = (events: FloorEvent[]) =>
        events.map(event => (event.body as { decoys?: DecoyState[] }).decoys);

    describe('decoys (doc 55 §4.12)', () => {
        it('the host puts its standing decoys on the events that carry them, and the last list empty', () => {
            hostFloor();
            let standing: DecoyState[] = [];
            sync.hostDecoys = () => standing;

            // Nothing standing, nothing ever sent: no new bytes on a floor
            // nobody casts Substitute on.
            sync.hostAnnounceEnemyAction('enemy-0', 'move', 'down', { x: 2, y: 2 });
            standing = [DECOY];
            sync.hostAnnounceEnemyAction('enemy-0', 'move', 'down', { x: 2, y: 3 });
            standing = [];
            sync.hostAnnounceEnemyAction('enemy-0', 'move', 'down', { x: 2, y: 4 });
            sync.hostAnnounceEnemyAction('enemy-0', 'move', 'down', { x: 2, y: 5 });

            const acted = session.sent.filter(event => event.body.kind === 'enemyActed');
            expect(decoysOn(acted)).toEqual([undefined, [DECOY], [], undefined]);
        });

        it('a non-carrier event never carries the list', () => {
            hostFloor();
            sync.hostDecoys = () => [DECOY];
            sync.hostSetEnemyHp('enemy-0', 3);
            expect(decoysOn(session.sent.filter(event => event.body.kind === 'enemyHpSet'))).toEqual([undefined]);
        });

        it('a follower hands the host’s list to the scene; the host never follows its own', () => {
            followFloor();
            const synced: (readonly DecoyState[])[] = [];
            sync.onDecoysSynced = decoys => void synced.push(decoys);
            session.onFloorEvent!(
                { seq: 1, floor: 1, body: { kind: 'roundAdvanced', round: 1, decoys: [DECOY] } },
                HOST,
            );
            expect(synced).toEqual([[DECOY]]);
        });

        it('the parse keeps a good list and drops only the FIELD of a bad one', () => {
            const event = (decoys: unknown) => ({ seq: 4, floor: 1, body: { kind: 'roundAdvanced', round: 2, decoys } });
            expect(parseFloorEvent(event([DECOY]))?.body).toEqual({ kind: 'roundAdvanced', round: 2, decoys: [DECOY] });
            // Not a decoy id, a missing tile: the event survives with its seq.
            for (const bad of [[{ ...DECOY, id: 'enemy-0' }], [{ ...DECOY, at: null }], 'many']) {
                expect(parseFloorEvent(event(bad))?.body).toEqual({ kind: 'roundAdvanced', round: 2 });
            }
            // A kind that does not carry the list ignores the field.
            expect(parseFloorEvent({
                seq: 5, floor: 1, body: { kind: 'enemyHpSet', enemyId: 'enemy-0', hp: 3, decoys: [DECOY] },
            })?.body).toEqual({ kind: 'enemyHpSet', enemyId: 'enemy-0', hp: 3 });
        });
    });

    describe('a revive is never silently lost (doc 55 §4.6)', () => {
        /** The host's floor, as a snapshot, having seen our first `through` intents. */
        const snapshot = (through: number, downed: string[]): FloorSimState => ({
            ...shared(),
            intentSeen: { ...(shared().intentSeen ?? {}), [SELF]: through },
            downed,
        });

        it('a revive cannot be queued on a desynced floor', () => {
            followFloor();
            (sync as unknown as { _desync: { set(v: string): void } })._desync.set('test');
            expect(sync.reviveTeammate(PEER)).toBe(false);
        });

        it('a snapshot that covers it with the body still down owes the seed back', () => {
            followFloor();
            const unanswered = vi.fn();
            sync.onReviveUnanswered = unanswered;
            expect(sync.reviveTeammate(PEER)).toBe(true);
            expect(sync.outboxPending()).toBe(true);

            session.onSnapshot!(snapshot(1, [PEER]), HOST);
            vi.advanceTimersByTime(0);

            expect(sync.outboxPending()).toBe(false);
            expect(unanswered).toHaveBeenCalledExactlyOnceWith(PEER, true);
        });

        it('a snapshot that covers it with the body up reads as the revive having worked', () => {
            followFloor();
            const unanswered = vi.fn();
            sync.onReviveUnanswered = unanswered;
            sync.reviveTeammate(PEER);

            session.onSnapshot!(snapshot(1, []), HOST);
            vi.advanceTimersByTime(0);

            expect(unanswered).toHaveBeenCalledExactlyOnceWith(PEER, false);
        });

        it('a snapshot that has not seen it yet leaves it in the outbox, owing nothing', () => {
            followFloor();
            const unanswered = vi.fn();
            sync.onReviveUnanswered = unanswered;
            sync.reviveTeammate(PEER);

            session.onSnapshot!(snapshot(0, [PEER]), HOST);
            vi.advanceTimersByTime(0);

            expect(sync.outboxPending()).toBe(true);
            expect(unanswered).not.toHaveBeenCalled();
        });

        it('an ordered verdict closes it, so the receipt after it settles nothing', () => {
            followFloor();
            const unanswered = vi.fn();
            const rejected = vi.fn();
            sync.onReviveUnanswered = unanswered;
            sync.onReviveRejected = rejected;
            sync.reviveTeammate(PEER);

            session.onFloorEvent!(
                { seq: 1, floor: 1, body: { kind: 'reviveRejected', peerId: PEER, byPeerId: SELF } },
                HOST,
            );
            session.onFloorEvent!({ seq: 2, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: 1 } } }, HOST);
            vi.advanceTimersByTime(0);

            expect(rejected).toHaveBeenCalledExactlyOnceWith(PEER);
            expect(unanswered).not.toHaveBeenCalled();
            expect(sync.outboxPending()).toBe(false);
        });
    });

    describe('an owed item a snapshot retired reached the host (doc 39 §3.1 step 11)', () => {
        const snapshot = (through: number): FloorSimState => ({
            ...shared(),
            intentSeen: { ...(shared().intentSeen ?? {}), [SELF]: through },
        });

        it('a snapshot that covers an owed drop and a hit report leaves nothing owed', () => {
            followFloor();
            sync.reportItemDropped({ x: 5, y: 6 }, 'apple_red', 1, undefined, true);
            sync.reportItemHitPeer(PEER, 'oran_berry', true);

            session.onSnapshot!(snapshot(2), HOST);
            vi.advanceTimersByTime(0);

            expect(sync.outboxPending()).toBe(false);
            expect(sync.takeUnsentItems()).toEqual([]);
        });

        it('a snapshot that has seen only the first leaves the second owed', () => {
            followFloor();
            sync.reportItemDropped({ x: 5, y: 6 }, 'apple_red', 1, undefined, true);
            sync.reportItemHitPeer(PEER, 'oran_berry', true);

            session.onSnapshot!(snapshot(1), HOST);
            vi.advanceTimersByTime(0);

            expect(sync.takeUnsentItems()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
        });
    });

    describe('dropsActions: the windows input is refused in', () => {
        it('is false off a floor and on a floor in step', () => {
            expect(sync.dropsActions()).toBe(false);
            followFloor();
            expect(sync.dropsActions()).toBe(false);
        });

        it('is true while history is recovered, and a wait sent then would have been dropped', () => {
            followFloor();
            // seq 3 when 1 was due: a gap, so the floor recovers history.
            session.onFloorEvent!({ seq: 3, floor: 1, body: { kind: 'peerWaited', peerId: PEER } }, HOST);
            vi.advanceTimersByTime(0);
            expect(sync.dropsActions()).toBe(true);
            expect(sync.isCatchingUp()).toBe(true);

            session.intentsSent = [];
            sync.submitIntent({ kind: 'wait' });
            expect(session.intentsSent).toEqual([]);
        });

        it('is true through a desync', () => {
            followFloor();
            (sync as unknown as { _desync: { set(v: string): void } })._desync.set('test');
            expect(sync.dropsActions()).toBe(true);
        });

        it('is false while an ordinary replay only queues our intent behind it', () => {
            followFloor();
            sync.onEnemyActed = () => new Promise<void>(() => undefined);
            session.onFloorEvent!({
                seq: 1, floor: 1,
                body: { kind: 'enemyActed', enemyId: 'enemy-0', action: 'move', direction: 'down', to: { x: 1, y: 1 } },
            }, HOST);
            vi.advanceTimersByTime(0);
            expect(sync.isCatchingUp()).toBe(true);
            expect(sync.dropsActions()).toBe(false);
        });
    });
});
