import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { MoveWaitNoticeService } from './move-wait-notice.service';
import { PartySessionService } from './party-session.service';
import { PitGateWaitService } from './pit-gate-wait.service';

/**
 * Nobody sets out for the Pit while a teammate has the move picker open
 * (doc 97 §5.4): the flag on presence, both ways, and the town chat's lines.
 */
interface Peer { peerId: string; name: string; md?: number; mn?: number; ml?: number }

function setup(...first: Peer[]) {
    const peers = signal<Peer[]>(first);
    const active = signal(true);
    const idle = { ms: () => 0 };
    const updateLocalStatus = vi.fn<(patch: { md?: number; mn?: number; ml?: number }) => void>();
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: { selfId: 'me', peers, isActive: active, updateLocalStatus } },
            { provide: InputDeviceService, useValue: { idleMs: () => idle.ms() } },
        ],
    });
    const gate = TestBed.inject(PitGateWaitService);
    TestBed.tick();
    return {
        gate,
        active,
        idle,
        sent: () => updateLocalStatus.mock.calls.map(([patch]) => patch),
        md: () => updateLocalStatus.mock.calls.map(([patch]) => patch.md).filter(md => md !== undefined).at(-1),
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
        const close = h.gate.choosing(() => undefined);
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

    describe('the one choosing is away', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it('is told every 30 seconds, tells the party, and the picker closes by itself at two minutes', () => {
            const h = setup(ana(0));
            h.idle.ms = () => Infinity;
            const picker: { close?: () => void } = {};
            const close = vi.fn(() => picker.close?.());
            picker.close = h.gate.choosing(close);
            vi.advanceTimersByTime(10 * 60_000);
            expect(close, 'nobody is waiting').not.toHaveBeenCalled();

            h.see(ana(2));
            vi.advanceTimersByTime(119_000);
            expect(close).not.toHaveBeenCalled();
            expect(h.said()).toEqual([
                { key: 'move-wait-self' },
                ...[90, 60, 30].map(seconds => ({ key: 'move-wait-left-self', params: { seconds } })),
            ]);
            expect(TestBed.inject(MoveWaitNoticeService).line()?.params).toEqual({ seconds: 30 });
            vi.advanceTimersByTime(1_000);
            expect(close).toHaveBeenCalledOnce();
            expect(h.md()).toBe(0);
            expect(h.sent().filter(patch => patch.mn !== undefined)).toEqual([
                { mn: 1, ml: 90 }, { mn: 2, ml: 60 }, { mn: 3, ml: 30 }, { mn: 4, ml: -1 },
            ]);
            expect(h.said().at(-1)).toEqual({ key: 'move-wait-closed-self' });
            expect(TestBed.inject(MoveWaitNoticeService).line()).toBeNull();
            // Their run begins at once, and the town's chat is gone with it.
            expect(h.gate.takeClosed().map(line => line.key)).toEqual(['dungeon.log.party.move-wait-closed-self']);
            expect(h.gate.takeClosed()).toEqual([]);
        });

        it('the others read each note once, and who was away as the party sets out', async () => {
            const h = setup(ana(1));
            const wait = h.gate.whenReady();
            h.see({ ...ana(1), mn: 1, ml: 90 });
            h.see({ ...ana(1), mn: 1, ml: 90 });
            h.see({ ...ana(1), mn: 2, ml: 0 });
            h.see({ ...ana(0), mn: 3, ml: -1 });
            expect(h.said()).toEqual([
                { key: 'move-wait', params: { name: 'Ana' } },
                { key: 'move-wait-left', params: { name: 'Ana', seconds: 90 } },
                { key: 'move-wait', params: { name: 'Ana' } },
                { key: 'move-wait-closed', params: { name: 'Ana' } },
            ]);
            expect(await wait).toBe(true);
            expect(h.gate.takeClosed()).toHaveLength(1);
        });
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
