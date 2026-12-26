import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BALANCE } from '../../../shared/config/balance.config';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { FISHING_3D } from '../config/fishing-3d.config';
import { FISHING_POOLS } from '../config/fishing-pools.generated';
import type { PierPeer } from '../lib/pier/pier-anglers';
import { PierService } from './pier.service';
import { PondOverlayService } from './pond-overlay.service';

/** The shared pier's one service (doc 108): the rules of `lib/pier/` over the town's peers, the mutes, the lake and the clock. */

const COMMON = FISHING_POOLS.common[0].species;
const RARE = FISHING_POOLS.rare[0].species;
const { catchHoldMs } = FISHING_3D.pier;

const peer = (peerId: string, fl: number, extra: Partial<PierPeer> = {}): PierPeer => ({
    peerId, name: `Team ${peerId}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, fl, ...extra,
});

function setup(options: { open?: boolean } = {}) {
    const isOpen = signal(options.open ?? true);
    const peers = signal<readonly PierPeer[]>([]);
    const party = signal<ReadonlySet<string>>(new Set());
    const mutes = signal<ReadonlySet<string>>(new Set());
    TestBed.configureTestingModule({
        providers: [
            { provide: PondOverlayService, useValue: { isOpen } },
            { provide: ChatService, useValue: { mutesKey: mutes, isMuted: (name: string) => mutes().has(name) } },
            {
                provide: PartySessionService,
                useValue: {
                    selfId: 'me',
                    townPeersKey: () => [peers(), party()],
                    townPeersIn: (location: string) => peers().filter(p => p.location === location),
                    isPartyPeer: (id: string) => party().has(id),
                },
            },
        ],
    });
    const pier = TestBed.inject(PierService);
    /** One round of presence, seen by the service whether or not anybody reads it. */
    const see = (...now: PierPeer[]) => {
        peers.set(now);
        TestBed.tick();
    };
    const ids = () => pier.anglers().map(a => a.peer.peerId);
    const held = () => pier.anglers().map(a => a.held?.species ?? null);
    TestBed.tick();
    return { pier, isOpen, party, mutes, see, ids, held };
}

describe('PierService', () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;
    beforeEach(() => {
        vi.useFakeTimers();
        balance.sharedPier = true;
    });
    afterEach(() => {
        balance.sharedPier = shipped;
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('is empty with the switch off, and with the lake closed', () => {
        balance.sharedPier = false;
        const off = setup();
        off.see(peer('a', 1));
        expect([off.pier.anglers(), off.pier.count(), off.pier.armsUp(), off.pier.rareCatch()]).toEqual([[], 0, false, null]);
        TestBed.resetTestingModule();
        balance.sharedPier = true;
        const closed = setup({ open: false });
        closed.see(peer('a', 1));
        expect([closed.pier.count(), closed.pier.armsUp()]).toEqual([0, false]);
    });

    it.each([0, 1, 3, 12, 13, 49])('has a place for each of %i others at the Landing', count => {
        const h = setup();
        h.see(...Array.from({ length: count }, (_, i) => peer(`p${String(i).padStart(2, '0')}`, 1)));
        expect(h.pier.count()).toBe(count);
        expect(h.pier.anglers().map(a => a.place?.index)).toEqual([...Array(count).keys()]);
        expect(h.pier.armsUp()).toBe(count > 0);
    });

    it('counts only those fishing at the Landing, and never you', () => {
        const h = setup();
        h.see(peer('me', 1), peer('a', 0), peer('b', 2), peer('c', 1, { location: 'hub' }));
        expect(h.ids()).toEqual(['b']);
    });

    it('keeps the arms up once somebody came, until you leave the lake, and starts the next visit afresh', () => {
        const h = setup();
        expect(h.pier.armsUp()).toBe(false);
        h.see(peer('a', 1));
        h.see();
        expect([h.pier.count(), h.pier.armsUp()]).toEqual([0, true]);
        h.isOpen.set(false);
        TestBed.tick();
        h.isOpen.set(true);
        TestBed.tick();
        expect(h.pier.armsUp()).toBe(false);
    });

    it('keeps places through leaves and joins, and moves one from the shore only at their cast', () => {
        const h = setup();
        const crowd = Array.from({ length: 13 }, (_, i) => peer(`p${String(i).padStart(2, '0')}`, 1));
        h.see(...crowd);
        const placeOf = (id: string) => h.pier.anglers().find(a => a.peer.peerId === id)?.place?.index;
        const stay = crowd.filter(p => p.peerId !== 'p04');
        h.see(...stay, peer('z', 1));
        expect(stay.map(p => placeOf(p.peerId))).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12]);
        expect(placeOf('z')).toBe(13);
        h.see(...stay.map(p => (p.peerId === 'p12' ? peer('p12', 2) : p)), peer('z', 1));
        expect([placeOf('p12'), placeOf('z'), placeOf('p05')]).toEqual([4, 13, 5]);
    });

    it('shows a party-mate who is also in the world once, at the place they had', () => {
        const h = setup();
        h.see(peer('w-ann', 1), peer('w-eve', 1));
        h.party.set(new Set(['p-eve']));
        h.see(peer('p-eve', 1), peer('w-ann', 1), peer('w-eve', 1));
        h.see(peer('p-eve', 1, { wid: 'w-eve' }), peer('w-ann', 1));
        expect(h.pier.anglers().map(a => [a.peer.peerId, a.party, a.place?.index])).toEqual([['w-ann', false, 0], ['p-eve', true, 1]]);
        expect(h.pier.count()).toBe(2);
    });

    it('takes a muted stranger off at once, with their catch and its line, and never a party-mate', () => {
        const h = setup();
        h.party.set(new Set(['b']));
        h.see(peer('a', 4), peer('b', 1));
        h.see(peer('a', 5, { fc: RARE }), peer('b', 1));
        expect(h.pier.rareCatch()?.name).toBe('Team a');
        h.mutes.set(new Set(['Team a', 'Team b']));
        // Without waiting for a tick or another heartbeat.
        expect(h.ids()).toEqual(['b']);
        expect(h.pier.count()).toBe(1);
        expect(h.pier.rareCatch()).toBeNull();
    });

    it('shows a late arrival no old catch: one landed before the lake opened is not news', () => {
        const h = setup({ open: false });
        h.see(peer('a', 5, { fc: RARE }));
        h.isOpen.set(true);
        TestBed.tick();
        expect(h.ids()).toEqual(['a']);
        expect(h.held()).toEqual([null]);
        expect(h.pier.rareCatch()).toBeNull();
    });

    it('puts a held catch away after six seconds by its own clock, with no presence to prompt it', () => {
        const h = setup();
        h.see(peer('a', 4));
        h.see(peer('a', 5, { fc: COMMON }));
        expect(h.held()).toEqual([COMMON]);
        vi.advanceTimersByTime(catchHoldMs - 1);
        TestBed.tick();
        expect(h.held()).toEqual([COMMON]);
        vi.advanceTimersByTime(1);
        expect(h.held()).toEqual([null]);
        TestBed.tick();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('runs its timer only while a catch is up, and drops it when the lake closes', () => {
        const h = setup();
        h.see(peer('a', 4));
        expect(vi.getTimerCount()).toBe(0);
        h.see(peer('a', 5, { fc: COMMON }));
        expect(vi.getTimerCount()).toBe(1);
        h.isOpen.set(false);
        TestBed.tick();
        expect(vi.getTimerCount()).toBe(0);
        expect(h.pier.count()).toBe(0);
    });

    it('hands out the same list while nothing about the anglers changes', () => {
        const h = setup();
        const a = peer('a', 1);
        h.see(a);
        const before = h.pier.anglers();
        h.see(a, peer('walker', 0));
        expect(h.pier.anglers()).toBe(before);
    });
});
