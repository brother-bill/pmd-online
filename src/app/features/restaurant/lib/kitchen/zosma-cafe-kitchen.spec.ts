import type { CafeOrder } from '@singularity/pmd-contracts';
import { fakeCafeState } from '../../../../../testing/fake-world-socket';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, stepKitchen } from './kitchen-machine';
import type { KitchenHostInput, TickInput } from './kitchen-protocol';
import { CafeMarkBook, cafeGuestInputs, cafeGuestMarks, cafeMarker, crewRoomStep } from './zosma-cafe-kitchen';

/**
 * The café's book against a running shift (doc 75 §3.5): what the kitchen
 * host injects, what the marker sends back, and how fast. The sync over a
 * lossy room, host changes included, is `src/testing/restaurant-sync.spec.ts`.
 */

const SETUP: KitchenSetup = {
    seed: 75,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [
        { peer: 'aaa', species: 'Pikachu' },
        { peer: 'bbb', species: 'Chikorita' },
    ],
    countdownSeconds: 0,
};

const order = (id: string, st: CafeOrder['st'] = 'placed', dish = 'apple_slices', from = 'w-visitor'): CafeOrder => ({
    id,
    from,
    dish,
    st,
});

function serving(): KitchenState {
    let s = initKitchen(SETUP);
    s.schedule = [];
    while (s.phase !== 'service') s = stepKitchen(s, []);
    return s;
}

const frame = (inputs: readonly KitchenHostInput[]): TickInput[] => inputs.map(h => ({ h }));

const species = (peer: string) => (peer === 'w-visitor' ? 'Mr. Mime' : null);

describe('cafeGuestInputs — the relay book into the sim (doc 75 §3.5)', () => {
    it('injects each open order the sim has not seen, oldest first, with the visitor\'s leader', () => {
        const cafe = fakeCafeState({ orders: [order('1'), order('2', 'cooking', 'oran_stew', 'w-other')] });
        expect(cafeGuestInputs(cafe, serving(), species)).toEqual([
            { kind: 'guest', o: '1', dish: 'apple_slices', sp: 'Mr. Mime' },
            { kind: 'guest', o: '2', dish: 'oran_stew', sp: BALANCE.worldCafeKitchen.guestSpecies },
        ]);
    });

    it('injects nothing twice: a guest already in the state is known, whoever hosted when it came in', () => {
        const cafe = fakeCafeState({ orders: [order('1')] });
        const s = stepKitchen(serving(), frame(cafeGuestInputs(cafe, serving(), species)));
        expect(s.guests).toHaveLength(1);
        expect(cafeGuestInputs(cafe, s, species)).toEqual([]);
    });

    it('skips ready and served orders, dishes today\'s crates cannot cook, and anything outside service', () => {
        const cafe = fakeCafeState({
            orders: [order('1', 'ready'), order('2', 'served'), order('3', 'placed', 'steak')],
        });
        expect(cafeGuestInputs(cafe, serving(), species)).toEqual([]);

        const open = fakeCafeState({ orders: [order('4')] });
        expect(cafeGuestInputs(open, initKitchen({ ...SETUP, countdownSeconds: 3 }), species)).toEqual([]);
        let last = serving();
        while (last.phase !== 'lastOrders') last = stepKitchen(last, []);
        expect(cafeGuestInputs(open, last, species)).toEqual([]);
        expect(cafeGuestInputs(open, initKitchen({ ...SETUP, run: {} }), species)).toEqual([]);
    });

    it('says guestGone for a guest not yet fed whose order the relay dropped, in service and at last orders', () => {
        let s = stepKitchen(serving(), [
            { h: { kind: 'guest', o: '1', dish: 'apple_slices', sp: 'Spinda' } },
            { h: { kind: 'guest', o: '2', dish: 'apple_slices', sp: 'Spinda' } },
        ]);
        const cafe = fakeCafeState({ orders: [order('2', 'cooking')] });
        expect(cafeGuestInputs(cafe, s, species)).toEqual([{ kind: 'guestGone', o: '1' }]);
        s = stepKitchen(s, frame(cafeGuestInputs(cafe, s, species)));
        expect(s.guests!.map(guest => guest.st)).toEqual(['gone', 'in']);
        expect(cafeGuestInputs(cafe, s, species)).toEqual([]);
    });
});

describe('cafeGuestMarks — the sim back to the relay (doc 75 §3.5)', () => {
    it('owes the next step toward the guest\'s stage (in: cooking, plated: ready, ate: served), one step at a time', () => {
        const s = serving();
        s.guests = [
            { o: '1', dish: 'apple_slices', group: 1, st: 'in' },
            { o: '2', dish: 'apple_slices', group: 2, st: 'plated' },
            { o: '3', dish: 'apple_slices', group: 3, st: 'ate' },
            { o: '4', dish: 'apple_slices', group: 4, st: 'gone' },
            { o: '5', dish: 'apple_slices', group: 5, st: 'in' },
            { o: '6', dish: 'apple_slices', group: 6, st: 'ate' },
        ];
        const cafe = fakeCafeState({
            orders: [order('1'), order('2', 'cooking'), order('3', 'placed'), order('4'), order('5', 'cooking')],
        });
        expect(cafeGuestMarks(cafe, s)).toEqual([
            { order: '1', st: 'cooking' },
            { order: '2', st: 'ready' },
            { order: '3', st: 'cooking' },
        ]);
        // …and from cooking and ready, the next.
        const later = fakeCafeState({ orders: [order('3', 'cooking'), order('6', 'ready')] });
        expect(cafeGuestMarks(later, s)).toEqual([
            { order: '3', st: 'ready' },
            { order: '6', st: 'served' },
        ]);
    });
});

describe('cafeMarker — who sends the moves (doc 75 §3.5)', () => {
    const wid: Record<string, string> = { aaa: 'w1', bbb: 'w2', ccc: 'w3' };
    const widOf = (peer: string) => wid[peer] ?? null;

    it('is the lowest chef still here who is on the crew, never one who is not', () => {
        expect(cafeMarker(['aaa', 'bbb', 'ccc'], () => true, widOf, ['w1', 'w2', 'w3'])).toBe('aaa');
        // The head chef who hosted handed over and is a visitor now: a cook marks.
        expect(cafeMarker(['aaa', 'bbb', 'ccc'], () => true, widOf, ['w2', 'w3'])).toBe('bbb');
        expect(cafeMarker(['aaa', 'bbb', 'ccc'], peer => peer !== 'bbb', widOf, ['w2', 'w3'])).toBe('ccc');
        expect(cafeMarker(['aaa', 'zzz'], () => true, widOf, ['w9'])).toBeNull();
    });
});

describe('CafeMarkBook — inside the relay budget (doc 75 §3.5)', () => {
    const { markMinIntervalMs, markRetryMs } = BALANCE.worldCafeKitchen;

    it('sends one mark at a time, no faster than the interval, and repeats one only after the retry', () => {
        const book = new CafeMarkBook();
        const owed = [
            { order: '1', st: 'cooking' as const },
            { order: '2', st: 'cooking' as const },
        ];
        const first = book.next(owed, 0)!;
        expect(first).toEqual(owed[0]);
        book.sent(first, 0);
        expect(book.next(owed, markMinIntervalMs - 1)).toBeNull();
        const second = book.next(owed, markMinIntervalMs)!;
        expect(second).toEqual(owed[1]);
        book.sent(second, markMinIntervalMs);
        expect(book.next(owed, markMinIntervalMs * 2)).toBeNull();
        expect(book.next(owed, markRetryMs)).toEqual(owed[0]);
    });

    it('stays inside the relay café bucket (2 a second, burst 6) however much is owed', () => {
        const book = new CafeMarkBook();
        const owed = Array.from({ length: 12 }, (_, i) => ({ order: String(i), st: 'served' as const }));
        const sentAt: number[] = [];
        for (let now = 0; now < 10_000; now += 10) {
            const mark = book.next(owed, now);
            if (!mark) continue;
            book.sent(mark, now);
            sentAt.push(now);
        }
        for (let i = 2; i < sentAt.length; i++) expect(sentAt[i] - sentAt[i - 2]).toBeGreaterThanOrEqual(1000);
    });

    it('forgets a mark nothing owes any more, so the same move owed again goes at once', () => {
        const book = new CafeMarkBook();
        const mark = { order: '1', st: 'cooking' as const };
        book.sent(mark, 0);
        expect(book.next([], markMinIntervalMs)).toBeNull();
        expect(book.next([mark], markMinIntervalMs)).toEqual(mark);
    });
});

describe('crewRoomStep — following the crew room (doc 75 §3.2, §3.4)', () => {
    const facts = { joined: 'K1', party: 'K1', code: 'K1', crew: true, cooking: false };

    it('stays put while in the crew room with its code', () => {
        expect(crewRoomStep(facts)).toEqual({ kind: 'stay' });
        expect(crewRoomStep({ ...facts, joined: null, party: 'P' })).toEqual({ kind: 'stay' });
    });

    it('never moves mid-service: a new code or leaving the crew waits for the shift to end', () => {
        expect(crewRoomStep({ ...facts, code: 'K2', cooking: true })).toEqual({ kind: 'stay' });
        expect(crewRoomStep({ ...facts, crew: false, code: null, cooking: true })).toEqual({ kind: 'stay' });
    });

    it('between services follows a new head chef\'s code, and leaves once off the crew', () => {
        expect(crewRoomStep({ ...facts, code: 'K2' })).toEqual({ kind: 'join', code: 'K2' });
        expect(crewRoomStep({ ...facts, crew: false, code: null })).toEqual({ kind: 'leave' });
        // A code not sent this frame is no reason to move.
        expect(crewRoomStep({ ...facts, code: null })).toEqual({ kind: 'stay' });
    });

    it('forgets the crew room once the player left it on their own', () => {
        expect(crewRoomStep({ ...facts, party: 'P' })).toEqual({ kind: 'forget' });
        expect(crewRoomStep({ ...facts, party: null, cooking: true })).toEqual({ kind: 'forget' });
    });
});
