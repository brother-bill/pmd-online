import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import type { PeerPresence } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';

/**
 * `stagePeer` — the teammate `__pmdTestApi.stagePeer` puts in the square for
 * the Phaser parity frames (doc 47 P4-1). What it must never do is reach the
 * network: the capture seeds `Math.random`, so a REAL share code would put
 * two parity runs on one box into the same room. `JOIN_ROOM` is a spy that
 * fails the spec if anything opens one.
 */
describe('PartySessionService.stagePeer', () => {
    let join: ReturnType<typeof vi.fn>;
    let session: PartySessionService;

    const eevee: PeerPresence = {
        peerId: 'staged-Eevee',
        name: 'Eevee',
        species: 'Eevee',
        badge: '',
        location: 'hub',
        floor: 0,
        hp: 1,
        maxHp: 1,
        x: 320,
        y: 300,
        lastSeen: 0,
    };

    beforeEach(() => {
        join = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: JOIN_ROOM, useValue: join as unknown as typeof joinRoom },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                    },
                },
            ],
        });
        session = TestBed.runInInjectionContext(() => new PartySessionService());
    });

    afterEach(() => {
        session.leaveParty();
        TestBed.resetTestingModule();
    });

    it('stands the peer on its map and marks a roomless session active, without opening a room', () => {
        session.stagePeer(eevee);

        expect(session.isActive()).toBe(true);
        expect(session.shareCode()).toBe('STAGED');
        expect(session.peersIn('hub').map(p => p.name)).toEqual(['Eevee']);
        expect(session.peersIn('north')).toEqual([]);
        expect(join).not.toHaveBeenCalled();
    });

    it('stages a world stranger with their tag, holding no world room', () => {
        session.stageWorldPeer({ ...eevee, peerId: 'staged-world-Eve', name: 'Calm Oddish #0007', pt: '3a7' });

        expect(session.inWorld()).toBe(true);
        expect(session.hasCompany()).toBe(true);
        expect(session.isActive()).toBe(false);
        expect(session.worldState()).toEqual({ state: 'off' });
        expect(session.isPartyPeer('staged-world-Eve')).toBe(false);
        expect(session.townPeersIn('hub').map(p => [p.name, p.pt])).toEqual([['Calm Oddish #0007', '3a7']]);
        expect(join).not.toHaveBeenCalled();
    });

    it('drops a staged world on unstageWorld and on leaveWorld', () => {
        session.stageWorldPeer({ ...eevee, peerId: 'staged-world-Eve' });
        session.unstageWorld();
        expect(session.inWorld()).toBe(false);
        expect(session.townPeersIn('hub')).toEqual([]);

        session.stageWorldPeer({ ...eevee, peerId: 'staged-world-Eve' });
        session.leaveWorld();
        expect(session.hasCompany()).toBe(false);
        expect(session.townPeersIn('hub')).toEqual([]);
    });

    it('drops a staged party on unstageParty, and leaves a real code alone', () => {
        session.stagePeer(eevee);
        session.unstageParty();
        expect(session.isActive()).toBe(false);
        expect(session.hasCompany()).toBe(false);
        expect(session.peers()).toEqual([]);

        // A real code (set as `joinParty` sets it, with its room still
        // opening) is not a staged one: only `leaveParty` ends it.
        (session as unknown as { _shareCode: { set(code: string): void } })._shareCode.set('REAL-CODE');
        session.unstageParty();
        expect(session.shareCode()).toBe('REAL-CODE');
        expect(join).not.toHaveBeenCalled();
    });

    it('is dropped by leaveParty like any other peer', () => {
        session.stagePeer(eevee);
        session.leaveParty();

        expect(session.isActive()).toBe(false);
        expect(session.peers()).toEqual([]);
    });
});
