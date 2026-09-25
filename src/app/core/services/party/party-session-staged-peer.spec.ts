import { TestBed } from '@angular/core/testing';
import type { joinRoom } from 'trystero';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import type { PeerPresence } from './party-session.service';
import { SaveService } from '../save/save.service';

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

    it('is dropped by leaveParty like any other peer', () => {
        session.stagePeer(eevee);
        session.leaveParty();

        expect(session.isActive()).toBe(false);
        expect(session.peers()).toEqual([]);
    });
});
