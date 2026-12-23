import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PresencePacer, peersWithRoom } from '../lib/presence-pacer';
import { sendBacklogBytes } from '../lib/observed-peer-connection';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * Launch-day connection reports (2026-12-02): an ICE round trip of 44 ms
 * under a game ping of 385 ms, "party send presence" every 100 ms while the
 * player stood still on floor 1, and the peer's presences landing eight at
 * once with the intents queued behind them. Trystero 0.27 opens ONE ordered,
 * reliable data channel per peer, so every presence sent is a message every
 * later intent and snapshot waits behind.
 *
 * What has to hold: presence goes out on change (the latest record, at most
 * once per `partyPresenceMinGapMs`) plus the slow heartbeat; standing still
 * sends the heartbeat and nothing else; and a peer whose channel is backed
 * up is skipped, never queued behind.
 */

interface SentPresence {
    x: number;
    target?: string;
}

/** A connection as far as presence reads it: its channel's unsent bytes. */
function connection(backlog: () => number) {
    return { sendBacklog: () => backlog() };
}

function fakeTransport() {
    const presence: SentPresence[] = [];
    const peers: Record<string, unknown> = {};
    const fake = (() => ({
        makeAction: (name: string) => ({
            send: (payload: { x: number }, options?: { target?: string }) => {
                if (name === 'presence') presence.push({ x: payload.x, ...(options?.target ? { target: options.target } : {}) });
                return Promise.resolve();
            },
            set onMessage(_handler: unknown) {
                // not exercised here
            },
        }),
        getPeers: () => peers,
        leave: () => Promise.resolve(),
        set onPeerJoin(_handler: unknown) {
            // not exercised here
        },
        set onPeerLeave(_handler: unknown) {
            // not exercised here
        },
    })) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return { presence, peers };
}

describe('party presence: on change, paced, and never queued behind a backed-up channel (2026-12-02)', () => {
    let session: PartySessionService;

    beforeEach(() => {
        vi.useFakeTimers({ now: 5_000_000 });
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => null,
                    },
                },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false, renewSession: async () => false } },
            ],
        });
    });

    afterEach(async () => {
        await session?.leaveParty();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    async function joined() {
        const transport = fakeTransport();
        session = TestBed.runInInjectionContext(() => new PartySessionService());
        const joining = session.joinParty('ABCDEF');
        await vi.advanceTimersByTimeAsync(0);
        expect(await joining).toBe(true);
        // The join's own sends (the identity read) are not what is measured.
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
        transport.presence.length = 0;
        return transport;
    }

    /** `seconds` of a scene's presence tick, pushing whatever `pose(tick)` says. */
    async function tick(seconds: number, everyMs: number, pose: (tick: number) => Record<string, unknown>) {
        const ticks = (seconds * 1000) / everyMs;
        for (let i = 0; i < ticks; i++) {
            session.updateLocalStatus(pose(i));
            await vi.advanceTimersByTimeAsync(everyMs);
        }
    }

    const heartbeats = (seconds: number) => Math.ceil((seconds * 1000) / BALANCE.partyPresenceIntervalMs);

    it('standing still on a floor: the heartbeat and nothing else (it was ten a second)', async () => {
        const { presence } = await joined();
        await tick(10, 100, () => ({ location: 'dungeon', floor: 1, x: 5, y: 5, hp: 20, maxHp: 20 }));
        // The first push is a change (town → floor 1); everything after is the same record.
        expect(presence.length).toBeLessThanOrEqual(1 + heartbeats(10));
    });

    it('standing still in town: the heartbeat and nothing else (it was twenty a second)', async () => {
        const { presence } = await joined();
        await tick(10, 50, () => ({ location: 'hub', x: 320, y: 240, hd: 0, mv: 0 }));
        expect(presence.length).toBeLessThanOrEqual(1 + heartbeats(10));
    });

    it('walking in town: at most one send per gap, and the last one carries where we stopped', async () => {
        const { presence } = await joined();
        await tick(10, 50, i => ({ location: 'hub', x: 320 + i, y: 240, hd: 0, mv: 1 }));
        const bound = (10 * 1000) / BALANCE.partyPresenceMinGapMs + heartbeats(10) + 1;
        expect(presence.length).toBeLessThanOrEqual(bound);
        expect(presence.length).toBeLessThan(200 / 2);
        // Stop: the trailing send of the gap carries the final tile.
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
        expect(presence.at(-1)?.x).toBe(320 + 199);
    });

    it('a peer whose channel is backed up is skipped, and gets the latest record once it drains', async () => {
        const { presence, peers } = await joined();
        let backlog = 64 * 1024;
        peers['aaa-backed-up'] = connection(() => backlog);
        peers['bbb-clear'] = connection(() => 0);

        session.updateLocalStatus({ location: 'hub', x: 400, y: 240 });
        expect(presence).toEqual([{ x: 400, target: 'bbb-clear' }]);
        expect(session.presenceSendsHeldBack()).toBe(1);

        // Still backed up at the retry: still skipped, nothing queued for it.
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
        expect(presence.filter(sent => sent.target !== 'bbb-clear')).toEqual([]);

        backlog = 0;
        session.updateLocalStatus({ location: 'hub', x: 410, y: 240 });
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
        // Drained: the latest record reaches everybody (a broadcast to two
        // peers goes out as one targeted send each, `settledPartySend`).
        expect(presence.slice(-2)).toEqual([
            { x: 410, target: 'aaa-backed-up' },
            { x: 410, target: 'bbb-clear' },
        ]);
        expect(session.presenceSendsHeldBack()).toBe(2);
    });
});

describe('PresencePacer', () => {
    beforeEach(() => vi.useFakeTimers({ now: 1_000 }));
    afterEach(() => vi.useRealTimers());

    it('sends at once, then once at the end of the gap however many changes came in it', async () => {
        const send = vi.fn();
        const pacer = new PresencePacer(200, send);
        pacer.request();
        expect(send).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 10; i++) pacer.request();
        expect(send).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(200);
        expect(send).toHaveBeenCalledTimes(2);
        pacer.stop();
    });

    it('a heartbeat send restarts the gap', async () => {
        const send = vi.fn();
        const pacer = new PresencePacer(200, send);
        pacer.noteSent();
        pacer.request();
        expect(send).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        expect(send).toHaveBeenCalledTimes(1);
        pacer.stop();
    });
});

describe('peersWithRoom / sendBacklogBytes', () => {
    it('skips only the peers it can read as over the bound', () => {
        const peers = { a: connection(() => 9_000), b: connection(() => 10), c: {}, d: null };
        expect(peersWithRoom(peers, sendBacklogBytes, 8_192)).toEqual({ clear: ['b', 'c', 'd'], skipped: ['a'] });
    });
});
