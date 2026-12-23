import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { JoinRoomConfig, joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * One automatic retry of a join the player is watching (launch day
 * 2026-12-02: "Party connection failed: pairing" 8, "no-peer" 9). A join the
 * party dialog opened with `retryOnce` is opened afresh ONCE when the event
 * log says it is stuck in a way that can be transient: a teammate answered
 * and no path connected (`no-route`), or no relay socket was open at the
 * no-peer check (`no-relay`). A second failure is the player's Retry.
 */

function fakeTransport() {
    const configs: JoinRoomConfig[] = [];
    const fake = ((config: JoinRoomConfig) => {
        configs.push(config);
        return {
            makeAction: () => ({
                send: () => Promise.resolve(),
                set onMessage(_handler: unknown) {
                    // not exercised here
                },
            }),
            getPeers: () => ({}),
            leave: () => Promise.resolve(),
            set onPeerJoin(_handler: unknown) {
                // not exercised here
            },
            set onPeerLeave(_handler: unknown) {
                // not exercised here
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return { configs };
}

describe('party session — one automatic retry of a stuck join', () => {
    let session: PartySessionService;
    let log: MpEventLogService;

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
                // Signed out: STUN only, and no TURN request to answer.
                { provide: PmdAuthService, useValue: { isSignedIn: () => false, renewSession: async () => false } },
            ],
        });
    });

    afterEach(async () => {
        await session.leaveParty();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    function build(): void {
        session = TestBed.runInInjectionContext(() => new PartySessionService());
        log = TestBed.inject(MpEventLogService);
    }

    async function settle(): Promise<void> {
        for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
    }

    it('reopens a join whose teammate could not be reached, once, then leaves it to the player', async () => {
        const transport = fakeTransport();
        build();
        expect(await session.joinParty('ABCDEF', 'join', { retryOnce: true })).toBe(true);
        log.pairingFailure('pairing');
        await settle();
        expect(transport.configs).toHaveLength(2);
        expect(session.shareCode()).toBe('ABCDEF');
        expect(log.snapshot().filter(entry => entry.kind === 'join-retry').map(entry => entry.detail)).toEqual(['no-route']);
        // The retry's own failure is the player's to retry (the dialog's button).
        log.pairingFailure('pairing');
        await settle();
        expect(transport.configs).toHaveLength(2);
        expect(log.joinUnanswered()).toBe('no-route');
    });

    it('reopens a join that found no relay open at the no-peer check', async () => {
        const transport = fakeTransport();
        build();
        await session.joinParty('ABCDEF', 'join', { retryOnce: true });
        // The fake room has no relay sockets to read: mark them all closed.
        log.watchRelaySockets(() => ({ 'wss://relay.example': { readyState: 3 } }));
        await vi.advanceTimersByTimeAsync(BALANCE.partyJoinNoPeerMs);
        await settle();
        expect(transport.configs).toHaveLength(2);
    });

    it('does nothing for a join nobody asked to retry (the rejoin window has its own)', async () => {
        const transport = fakeTransport();
        build();
        await session.joinParty('ABCDEF');
        log.pairingFailure('pairing');
        await settle();
        expect(transport.configs).toHaveLength(1);
    });

    it('does nothing once the player has left', async () => {
        const transport = fakeTransport();
        build();
        await session.joinParty('ABCDEF', 'join', { retryOnce: true });
        log.pairingFailure('pairing');
        await session.leaveParty();
        await settle();
        expect(transport.configs).toHaveLength(1);
    });
});
