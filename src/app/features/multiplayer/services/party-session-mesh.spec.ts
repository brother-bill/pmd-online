import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService, RELAY_SOCKETS } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PARTY_SIGNALING_RELAYS } from '../config/signaling.config';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * The 3-player report (2026-12-04), through the real session: this device is
 * B, linked to A; A is linked to C; B and C never paired. Before, B's party
 * was A alone and nothing said C existed. Now A's `meshLinks` names C, B
 * lists C as not connected to this device (never as a member it sends to),
 * logs it and retries the pair, and the gap closes when the link forms.
 *
 * A and C are played by the test: only B is a real session, so its
 * Trystero `selfId` is the id A's report names it by.
 */

type Handler = (payload: unknown, context: { peerId: string }) => void;

function oneRoom() {
    const handlers = new Map<string, Handler>();
    const sent: { action: string; payload: unknown; target?: string }[] = [];
    const peers: Record<string, object> = {};
    let onJoin: ((peerId: string) => void) | null = null;
    let onLeave: ((peerId: string) => void) | null = null;
    const room = {
        makeAction: (name: string) => ({
            send: (payload: unknown, options?: { target: string }) => {
                sent.push({ action: name, payload, target: options?.target });
                return Promise.resolve();
            },
            set onMessage(handler: Handler) {
                handlers.set(name, handler);
            },
        }),
        getPeers: () => ({ ...peers }),
        leave: () => Promise.resolve(),
        get onPeerJoin() { return onJoin; },
        set onPeerJoin(handler: ((peerId: string) => void) | null) { onJoin = handler; },
        get onPeerLeave() { return onLeave; },
        set onPeerLeave(handler: ((peerId: string) => void) | null) { onLeave = handler; },
    };
    const fake = (() => room as unknown as ReturnType<typeof joinRoom>) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return {
        sent,
        /** A link forms to `peerId` (Trystero's join), over `connection`. */
        link(peerId: string, connection: object = {}) {
            peers[peerId] = connection;
            onJoin?.(peerId);
        },
        /** Trystero lets `peerId` go. */
        unlink(peerId: string) {
            delete peers[peerId];
            onLeave?.(peerId);
        },
        deliver(action: string, payload: unknown, from: string) {
            handlers.get(action)?.(payload, { peerId: from });
        },
    };
}

const presence = (name: string, species: string) => ({
    name, species, badge: '', floor: 0, hp: 30, maxHp: 30, x: 100, y: 100,
});

describe('party mesh — a member a teammate reaches and this device does not', () => {
    let session: PartySessionService;
    let log: MpEventLogService;
    let net: ReturnType<typeof oneRoom>;

    beforeEach(async () => {
        vi.useFakeTimers({ now: 2_000_000 });
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team B', rankPoints: 0 }),
                        getLeader: async () => null,
                    },
                },
                // B holds the first two relays open.
                {
                    provide: RELAY_SOCKETS,
                    useValue: () => ({ [PARTY_SIGNALING_RELAYS[0]]: { readyState: 1 }, [PARTY_SIGNALING_RELAYS[1]]: { readyState: 1 } }),
                },
            ],
        });
        net = oneRoom();
        session = TestBed.runInInjectionContext(() => new PartySessionService());
        log = TestBed.inject(MpEventLogService);
        await session.joinParty('ABCDEF');
        await vi.advanceTimersByTimeAsync(0);
        net.link('peer-a');
    });

    afterEach(async () => {
        await session.leaveParty();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    /** A, on every presence beat: its presence, and that it is linked to B and C. */
    function fromA(cRelays = 0b010): void {
        net.deliver('presence', presence('Team A', 'Pikachu'), 'peer-a');
        net.deliver('meshLinks', {
            v: 1, r: 0b111,
            m: [
                { id: session.selfId, name: 'Team B', species: 'Eevee', r: 0b011 },
                { id: 'peer-c', name: 'Team C', species: 'Squirtle', r: cRelays },
            ],
        }, 'peer-a');
    }

    /** `ms` of play with A talking every presence beat (and C, once linked). */
    async function play(ms: number, alsoC = false): Promise<void> {
        for (let spent = 0; spent < ms; spent += BALANCE.partyPresenceIntervalMs) {
            fromA();
            if (alsoC) net.deliver('presence', presence('Team C', 'Squirtle'), 'peer-c');
            await vi.advanceTimersByTimeAsync(Math.min(BALANCE.partyPresenceIntervalMs, ms - spent));
        }
    }

    const meshLog = () => log.snapshot().filter(entry => entry.kind === 'mesh-gap').map(entry => entry.detail);

    it('three members, one pair missing: C is detected, listed, retried — and never added to the party B sends to', async () => {
        fromA();
        expect(session.meshGaps()).toEqual([
            { peerId: 'peer-c', name: 'Team C', species: 'Squirtle', via: ['peer-a'], relays: 0b010 },
        ]);
        // C is not a member B holds: no floor host, round wait or mirror counts on it.
        expect(session.peers().map(peer => peer.peerId)).toEqual(['peer-a']);

        await play(BALANCE.partyPingProbeMs);
        // Opened once, saying B and C share one relay (bit 1).
        expect(meshLog()).toEqual(['open via=1 shared-relays=1']);

        // B tells A who B is linked to: A, by name, with A's own relay mask.
        const announced = net.sent.filter(entry => entry.action === 'meshLinks').at(-1)?.payload;
        expect(announced).toEqual({ v: 1, r: 0b011, m: [{ id: 'peer-a', name: 'Team A', species: 'Pikachu', r: 0b111 }] });

        // No connection to C on this side: the steps wait on Trystero's own re-offers, then give up.
        await play(BALANCE.partyMeshRetryAfterMs * (BALANCE.partyMeshRetryLimit + 1));
        expect(meshLog()).toEqual([
            'open via=1 shared-relays=1',
            ...Array.from({ length: BALANCE.partyMeshRetryLimit }, (_, i) => `wait ${i + 1} via=1`),
            expect.stringMatching(/^gave-up open=\d+s$/),
        ]);
        expect(session.meshGapGaveUp('peer-c')).toBe(true);
        // …and C is still listed: given up is not dropped.
        expect(session.meshGaps().map(gap => gap.peerId)).toEqual(['peer-c']);

        // The pair finally forms: the gap closes, and says so.
        net.link('peer-c');
        await play(BALANCE.partyPingProbeMs, true);
        expect(session.meshGaps()).toEqual([]);
        expect(meshLog().at(-1)).toMatch(/^healed open=\d+s attempts=3$/);
        expect(session.peers().map(peer => peer.peerId).sort()).toEqual(['peer-a', 'peer-c']);
    });

    it('a half-open link to C (listed, no presence) is restarted, then closed so Trystero pairs it afresh', async () => {
        // The higher id: B leads the pair's offers, so B restarts first.
        const cId = '~peer-c';
        const restartIceNow = vi.fn(async () => true);
        const close = vi.fn();
        net.link(cId, { restartIceNow, close, dispatchEvent: () => true });
        const fromAWithC = () => {
            net.deliver('presence', presence('Team A', 'Pikachu'), 'peer-a');
            net.deliver('meshLinks', { v: 1, r: 1, m: [{ id: cId, name: 'Team C', species: 'Squirtle', r: 1 }] }, 'peer-a');
        };
        for (let t = 0; t < BALANCE.partyMeshRetryAfterMs * 2 + BALANCE.partyPingProbeMs; t += BALANCE.partyPresenceIntervalMs) {
            fromAWithC();
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
        }
        expect(restartIceNow).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledTimes(1);
        expect(meshLog()).toEqual(['open via=1 shared-relays=1 listed', 'restart-ice 1', 'reset-link 2']);
        // Closed and let go by Trystero's leave: still shown through A.
        net.unlink(cId);
        fromAWithC();
        expect(session.meshGaps().map(gap => gap.peerId)).toEqual([cId]);
    });

    it('a link nobody else has to C either is closed once nothing comes over it, and A is kept', async () => {
        // C's page froze: A lost it too, so no report names C and the ladder has no gap to work on.
        const closed = { a: vi.fn(), c: vi.fn() };
        net.link('peer-a', { close: closed.a, dispatchEvent: () => true });
        net.link('peer-c', { close: closed.c, dispatchEvent: () => true });
        net.deliver('presence', presence('Team C', 'Squirtle'), 'peer-c');
        for (let t = 0; t < BALANCE.partyPingStaleMs + BALANCE.partyPingProbeMs; t += BALANCE.partyPresenceIntervalMs) {
            net.deliver('presence', presence('Team A', 'Pikachu'), 'peer-a');
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
        }
        expect(closed.c).toHaveBeenCalled();
        expect(closed.a).not.toHaveBeenCalled();
        expect(session.peers().map(peer => peer.peerId)).toEqual(['peer-a']);
        expect(meshLog()).toEqual([]);
    });

    it('a gap reported by a teammate who then leaves goes with them', async () => {
        fromA();
        expect(session.meshGaps()).toHaveLength(1);
        net.unlink('peer-a');
        await vi.advanceTimersByTimeAsync(BALANCE.partyPingProbeMs);
        expect(session.meshGaps()).toEqual([]);
    });

    it('a report that is not one changes nothing', () => {
        net.deliver('presence', presence('Team A', 'Pikachu'), 'peer-a');
        net.deliver('meshLinks', { v: 1, r: 0, m: [{ id: 'peer-c', name: 7, species: 'Squirtle', r: 0 }] }, 'peer-a');
        expect(session.meshGaps()).toEqual([]);
    });
});
