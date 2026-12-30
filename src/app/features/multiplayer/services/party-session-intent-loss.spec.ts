import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { IntentEnvelope } from '../lib/protocol';
import { initialFloorState } from '../lib/floor-state';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * `useTestIntentLoss` (doc 39 §4 step 9): the lossy upstream hop that
 * `mp-two-clients.mjs --intent-loss` puts under a real party. A dropped
 * intent is a LOST packet, not a refused send: `sendFloorIntent` still says
 * it went, so the floor outbox spends a try on it and resends it, and the
 * host's `onFloorIntent` never hears of it. The outbox side (resend, dedupe,
 * give-up) has its own specs over a fake wire (`floor-sync.service.spec.ts`).
 *
 * Not covered: the refusal outside a dev build. `isDevMode()` is true under
 * the unit runner and cannot be turned back once off, so the gate is the
 * same two lines `useTestIceServers` carries, read rather than run.
 */

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}
interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    makeAction: (name: string) => Action;
    leave: ReturnType<typeof vi.fn>;
    getPeers: () => Record<string, unknown>;
}

/** Every room is on one bus: an action sent by one arrives at the others. */
function partyBus(): FakeRoom[] {
    const rooms: FakeRoom[] = [];
    const fake = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`, actions: new Map(), leave: vi.fn(),
            getPeers: () => Object.fromEntries(rooms.filter(other => other !== room).map(other => [other.peerId, {}])),
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown) => {
                        for (const other of rooms) {
                            if (other !== room) other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
        };
        rooms.push(room);
        return room;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

const envelope = (seq: number): IntentEnvelope => ({ from: 'peer-0', sentAt: 1000, seq, intent: { kind: 'wait' } });

describe('PartySessionService.useTestIntentLoss', () => {
    const sessions: PartySessionService[] = [];
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
                { provide: SaveService, useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Pikachu' }),
                } },
            ],
        });
    });
    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });
    async function pair(): Promise<{ sender: PartySessionService; host: PartySessionService; heard: number[] }> {
        partyBus();
        const sender = TestBed.runInInjectionContext(() => new PartySessionService());
        const host = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(sender, host);
        expect(await sender.joinParty('ABCDEF')).toBe(true);
        expect(await host.joinParty('ABCDEF')).toBe(true);
        const heard: number[] = [];
        host.onFloorIntent = received => void heard.push(received.seq ?? 0);
        return { sender, host, heard };
    }

    it('says which part of the floor number an intent, an event and a snapshot come from, and hears a build that does not', async () => {
        const { sender, host } = await pair();
        const places: unknown[] = [];
        host.onFloorIntent = (_envelope, _from, place) => void places.push(place);
        host.onFloorEvent = (_event, _from, place) => void places.push(place);
        host.onSnapshot = (_state, _from, place) => void places.push(place);
        sender.floorPlace = 2;
        sender.sendFloorIntent(envelope(1));
        sender.broadcastFloorEvents([{ seq: 1, floor: 3, body: { kind: 'peerWaited', peerId: 'peer-0' } }]);
        sender.sendSnapshot(initialFloorState(3, 'peer-0'), 'peer-1');
        expect(places).toEqual([2, 2, 2]);
        // An older build's message carries no such field.
        sender.floorPlace = undefined as never;
        sender.sendFloorIntent(envelope(2));
        expect(places.at(-1)).toBeUndefined();
        expect(places).toHaveLength(4);
    });

    it('drops nothing until a probe asks, and counts what it hands the transport', async () => {
        const { sender, heard } = await pair();
        expect(sender.testIntentLossStats()).toEqual({ percent: 0, sent: 0, dropped: 0 });

        expect(sender.sendFloorIntent(envelope(1))).toBe(true);
        expect(sender.sendFloorIntent(envelope(2))).toBe(true);

        expect(heard).toEqual([1, 2]);
        expect(sender.testIntentLossStats()).toEqual({ percent: 0, sent: 2, dropped: 0 });
    });

    it('drops the share asked for, while still telling the outbox each one went', async () => {
        const { sender, heard } = await pair();
        // Below 30 is a drop: 0.1 and 0.29 go, 0.3 and 0.9 arrive.
        const draws = [0.1, 0.3, 0.29, 0.9];
        vi.spyOn(Math, 'random').mockImplementation(() => draws.shift() ?? 0.99);

        expect(sender.useTestIntentLoss(30)).toEqual({ percent: 30, sent: 0, dropped: 0 });
        expect([1, 2, 3, 4].map(seq => sender.sendFloorIntent(envelope(seq)))).toEqual([true, true, true, true]);

        expect(heard).toEqual([2, 4]);
        expect(sender.testIntentLossStats()).toEqual({ percent: 30, sent: 4, dropped: 2 });
    });

    it('keeps the tallies when the loss is lifted, and drops nothing after', async () => {
        const { sender, heard } = await pair();
        sender.useTestIntentLoss(100);
        sender.sendFloorIntent(envelope(1));
        expect(heard).toEqual([]);

        // The resend a lifted loss lets through: the probe's "does it drain".
        expect(sender.useTestIntentLoss(0)).toEqual({ percent: 0, sent: 1, dropped: 1 });
        sender.sendFloorIntent(envelope(1));
        expect(heard).toEqual([1]);
        expect(sender.testIntentLossStats()).toEqual({ percent: 0, sent: 2, dropped: 1 });

        sender.resetTestIntentLoss();
        expect(sender.testIntentLossStats()).toEqual({ percent: 0, sent: 0, dropped: 0 });
    });

    it('counts nothing with no room open: that send failed, it was not lost', () => {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        session.useTestIntentLoss(100);
        expect(session.sendFloorIntent(envelope(1))).toBe(false);
        expect(session.testIntentLossStats()).toEqual({ percent: 100, sent: 0, dropped: 0 });
    });

    it('refuses a rate that is not a percent', () => {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        for (const bad of [-1, 101, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(() => session.useTestIntentLoss(bad), String(bad)).toThrow(RangeError);
        }
        expect(session.testIntentLossStats().percent).toBe(0);
    });
});
