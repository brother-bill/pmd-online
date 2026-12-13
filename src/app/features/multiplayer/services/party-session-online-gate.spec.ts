import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ONLINE_PLAY_GATE } from '../../../core/services/online/online-play-gate';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * Online play closed by the player's standing (`ONLINE_PLAY_GATE`: a notice
 * from an admin waiting for an acknowledgment, or a ban): a party or world
 * join opens no room, asks nothing of the transport, and has the gate show
 * the player why.
 */
describe('party session — online play closed by the standing', () => {
    let blocked: boolean;
    const explain = vi.fn();
    const joinRoom = vi.fn(() => {
        throw new Error('the transport was asked');
    });

    beforeEach(() => {
        blocked = true;
        explain.mockClear();
        joinRoom.mockClear();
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
                { provide: PmdAuthService, useValue: { isSignedIn: () => true, renewSession: async () => false } },
                { provide: ONLINE_PLAY_GATE, useValue: { blocked: () => blocked, explain } },
                { provide: JOIN_ROOM, useValue: joinRoom },
            ],
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
    });

    it('refuses a party join without opening a room, and explains', async () => {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        expect(await session.joinParty('ABCDEF')).toBe(false);
        expect(await session.createParty()).toBeNull();
        expect(joinRoom).not.toHaveBeenCalled();
        expect(explain).toHaveBeenCalledTimes(2);
        expect(session.isActive()).toBe(false);
    });

    it('refuses a world join, and explains', () => {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        expect(session.joinWorld()).toBe(false);
        expect(explain).toHaveBeenCalledTimes(1);
        expect(session.worldState()).toEqual({ state: 'off' });
    });

    it('joins as before once the gate is open', async () => {
        blocked = false;
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        // The transport is asked (and fails here): the gate let it through.
        expect(await session.joinParty('ABCDEF')).toBe(false);
        expect(joinRoom).toHaveBeenCalled();
        expect(explain).not.toHaveBeenCalled();
    });
});
