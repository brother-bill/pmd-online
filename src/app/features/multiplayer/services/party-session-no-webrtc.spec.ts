import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { joinRoom } from '../lib/room-transport';
import {
    JOIN_ROOM,
    PartySessionService,
    WebRtcUnavailableError,
    hasWebRtc,
    joinRoomWhereWebRtcIs,
} from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * A browser with WebRTC switched off has no `RTCPeerConnection`. Trystero
 * would join anyway and throw `ReferenceError: RTCPeerConnection is not
 * defined` from a relay handler the first time a peer answered, outside
 * every catch (PMD-ONLINE-AF). The default `JOIN_ROOM` refuses at once
 * instead, and the join reports multiplayer unavailable in this browser.
 *
 * jsdom has no `RTCPeerConnection`, so the default here IS that browser.
 */
describe('party session — a browser without WebRTC', () => {
    beforeEach(() => {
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

    afterEach(() => {
        TestBed.resetTestingModule();
    });

    it('feature-detects the class', () => {
        expect(hasWebRtc({})).toBe(false);
        expect(hasWebRtc({ RTCPeerConnection: undefined })).toBe(false);
        expect(hasWebRtc({ RTCPeerConnection: class {} })).toBe(true);
    });

    it('is the default transport, and it throws before Trystero is asked', () => {
        expect(TestBed.inject(JOIN_ROOM)).toBe(joinRoomWhereWebRtcIs);
        expect(globalThis.RTCPeerConnection).toBeUndefined();
        expect(() => joinRoomWhereWebRtcIs({ appId: 'pmd-test' }, 'party-ABCDEF')).toThrow(WebRtcUnavailableError);
    });

    it('turns the join into "unavailable in this browser", not a thrown error', async () => {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        expect(await session.joinParty('ABCDEF')).toBe(false);
        expect(session.unavailable()).toBe(true);
        expect(session.noWebRtc()).toBe(true);
        expect(session.isActive()).toBe(false);
    });

    it('keeps "right now" for a transport that failed for another reason', async () => {
        TestBed.overrideProvider(JOIN_ROOM, {
            useValue: (() => {
                throw new Error('relay down');
            }) as unknown as typeof joinRoom,
        });
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        expect(await session.joinParty('ABCDEF')).toBe(false);
        expect(session.unavailable()).toBe(true);
        expect(session.noWebRtc()).toBe(false);
    });
});
