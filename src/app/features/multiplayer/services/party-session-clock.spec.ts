import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { JoinRoomConfig, joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK, type GameClock } from '../../../core/services/clock/game-clock';
import { BALANCE } from '../../../shared/config/balance.config';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * A party room opens on the corrected clock when it can (doc 52 §8). Its
 * signaling subscriptions take `since` from Trystero's clock when they are
 * made, and that clock is the server's only once `ServerClock` has
 * answered. So a join that gets there first (a reload's rejoin) waits for
 * the answer, at most `BALANCE.partyClockSyncWaitMs`, and one whose clock
 * already has it does not wait at all.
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

describe('party session — the join waits for the server clock', () => {
    let session: PartySessionService;
    let trusted: boolean;
    let answer: ((trusted: boolean) => void) | null;
    let ensureSynced: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.useFakeTimers({ now: 5_000_000 });
        trusted = false;
        answer = null;
        ensureSynced = vi.fn(() => new Promise<boolean>(resolve => {
            answer = value => {
                trusted = value;
                resolve(value);
            };
        }));
        const clock: GameClock = {
            now: () => new Date(),
            gameDay: () => '2026-12-04',
            trusted: () => trusted,
            ensureSynced: ensureSynced as GameClock['ensureSynced'],
            deviceOffsetMs: () => null,
        };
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
                { provide: GAME_CLOCK, useValue: clock },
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
    }

    it("opens the room once the server's clock has answered", async () => {
        const transport = fakeTransport();
        build();
        const joined = session.joinParty('ABCDEF');
        await vi.advanceTimersByTimeAsync(BALANCE.partyClockSyncWaitMs / 2);
        expect(ensureSynced).toHaveBeenCalledTimes(1);
        expect(transport.configs).toHaveLength(0);

        answer!(true);
        expect(await joined).toBe(true);
        expect(transport.configs).toHaveLength(1);
    });

    it("opens it on the device's clock when the server does not answer in time", async () => {
        const transport = fakeTransport();
        build();
        const joined = session.joinParty('ABCDEF');
        await vi.advanceTimersByTimeAsync(BALANCE.partyClockSyncWaitMs - 1);
        expect(transport.configs).toHaveLength(0);

        await vi.advanceTimersByTimeAsync(1);
        expect(await joined).toBe(true);
        expect(transport.configs).toHaveLength(1);
    });

    it('does not ask again, or wait, once the clock is the server\'s', async () => {
        trusted = true;
        const transport = fakeTransport();
        build();
        expect(await session.joinParty('ABCDEF')).toBe(true);
        expect(ensureSynced).not.toHaveBeenCalled();
        expect(transport.configs).toHaveLength(1);
    });
});
