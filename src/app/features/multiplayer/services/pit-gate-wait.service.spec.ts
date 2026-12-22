import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PartySessionService } from './party-session.service';
import { PitGateWaitService } from './pit-gate-wait.service';

/**
 * Nobody sets out for the Pit while a teammate has the move picker open
 * (doc 97 §5.4): the flag on presence, both ways, and the town chat's lines.
 */
interface Peer { peerId: string; name: string; md?: number }

function setup(...first: Peer[]) {
    const peers = signal<Peer[]>(first);
    const active = signal(true);
    const updateLocalStatus = vi.fn<(patch: { md: number }) => void>();
    TestBed.configureTestingModule({
        providers: [{
            provide: PartySessionService,
            useValue: { selfId: 'me', peers, isActive: active, updateLocalStatus },
        }],
    });
    const gate = TestBed.inject(PitGateWaitService);
    TestBed.tick();
    return {
        gate,
        active,
        md: () => updateLocalStatus.mock.lastCall?.[0].md,
        see: (...now: Peer[]) => { peers.set(now); TestBed.tick(); },
        said: () => gate.lines().map(({ key, params }) => ({ key: key.replace('dungeon.log.party.', ''), ...(params ? { params } : {}) })),
    };
}
/** Has the wait answered, and with what? */
async function answered(wait: Promise<boolean>): Promise<boolean | 'waiting'> {
    return Promise.race([wait, new Promise<'waiting'>(resolve => setTimeout(() => resolve('waiting')))]);
}
const ana = (md?: number): Peer => ({ peerId: 'a', name: 'Ana', md });
const ben = (md?: number): Peer => ({ peerId: 'b', name: 'Ben', md });

describe('the wait at the Pit’s gate', () => {
    it('goes at once with nobody choosing, and says nothing', async () => {
        const h = setup(ana(0), ben());
        expect(await answered(h.gate.whenReady())).toBe(true);
        expect(h.said()).toEqual([]);
        expect(h.md()).toBeUndefined();
    });

    it('waits for the picker to close, names who it is, and tells the party it is waiting', async () => {
        const h = setup(ana(1), ben(0));
        const wait = h.gate.whenReady();
        expect(await answered(wait)).toBe('waiting');
        expect(h.md()).toBe(2);
        expect(h.said()).toEqual([{ key: 'move-wait', params: { name: 'Ana' } }]);
        // Presence comes again and again; the line does not.
        h.see(ana(1), ben(0));
        h.see(ana(1), ben(1));
        expect(h.said().slice(1)).toEqual([{ key: 'move-wait', params: { name: 'Ben' } }]);
        h.see(ana(0), ben(1));
        expect(await answered(wait)).toBe('waiting');
        h.see(ana(0), ben(0));
        expect(await answered(wait)).toBe(true);
        expect(h.md()).toBe(0);
    });

    it('a teammate who drops is not waited for', async () => {
        const h = setup(ana(1), ben(0));
        const wait = h.gate.whenReady();
        h.see(ben(0));
        expect(await answered(wait)).toBe(true);
    });

    it('the one choosing hears it, and so does everybody else in the party', () => {
        const h = setup(ana(0), ben(1));
        const close = h.gate.choosing();
        expect(h.md()).toBe(1);
        expect(h.said(), 'nobody has set out').toEqual([]);
        h.see(ana(2), ben(1));
        expect(h.said()).toEqual([
            { key: 'move-wait-self' },
            { key: 'move-wait', params: { name: 'Ben' } },
        ]);
        close();
        close();
        expect(h.md()).toBe(0);
        // The next wait is a new one.
        h.see(ana(0), ben(0));
        h.see(ana(2), ben(1));
        expect(h.said()).toHaveLength(3);
    });

    it('whoever set out can change their mind', async () => {
        const h = setup(ana(1));
        const wait = h.gate.whenReady();
        h.gate.cancel();
        expect(await answered(wait)).toBe(false);
        expect(h.md()).toBe(0);
    });

    it('the party ending ends the wait and takes its lines', async () => {
        const h = setup(ana(1));
        const wait = h.gate.whenReady();
        h.active.set(false);
        h.see();
        expect(await answered(wait)).toBe(true);
        expect(h.said()).toEqual([]);
    });
});
