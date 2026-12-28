import { OwnUpkeep } from './own-upkeep';

/** `coop-own-upkeep.spec.ts` drives this through two real clients; here, the orders that are hard to stage there. */
describe('OwnUpkeep', () => {
    const A = { x: 1, y: 1 };
    const B = { x: 2, y: 1 };
    const C = { x: 3, y: 1 };
    let upkeep: OwnUpkeep;

    beforeEach(() => { upkeep = new OwnUpkeep(); });

    it('ages a free step at once, and the round it happens to close not at all', () => {
        expect(upkeep.step(A, false, 1)).toBe(true);
        upkeep.landed(A, false, 1, false);
        expect(upkeep.roundClosed(0, true)).toBe(false);
    });

    it('leaves a charged step to its round', () => {
        expect(upkeep.step(A, true, 1)).toBe(false);
        upkeep.landed(A, true, 1, false);
        expect(upkeep.roundClosed(1, true)).toBe(true);
        expect(upkeep.roundClosed(0, true)).toBe(false);
    });

    it('settles a collapsed walk by its last tile', () => {
        for (const to of [A, B, C]) expect(upkeep.step(to, false, 1)).toBe(true);
        upkeep.landed(C, true, 1, false); // the last one was charged after all
        expect(upkeep.roundClosed(1, true)).toBe(false);
    });

    it('ages a round that charged a prepaid step and another action', () => {
        upkeep.step(A, false, 1);
        upkeep.landed(A, true, 2, false);
        expect(upkeep.roundClosed(2, true)).toBe(true);
    });

    it('takes back half a turn the floor charged to a round', () => {
        expect(upkeep.step(A, false, 2)).toBe(false);
        upkeep.landed(A, true, 2, false);
        expect(upkeep.roundClosed(1, true)).toBe(true);
        expect(upkeep.step(B, false, 2)).toBe(false);
        expect(upkeep.step(C, false, 2)).toBe(true);
    });

    it('owes a mutual swap out of combat, and pays it on the next round, once back in play', () => {
        upkeep.landed(A, false, 1, true);
        expect(upkeep.roundClosed(0, false)).toBe(false);
        expect(upkeep.roundClosed(0, true)).toBe(true);
        expect(upkeep.roundClosed(0, true)).toBe(false);
    });

    it('owes nothing for a move that was no turn of ours (a warp, a trade behind a strike)', () => {
        upkeep.landed(A, false, 1, false);
        expect(upkeep.roundClosed(0, true)).toBe(false);
    });

    it('forgets the steps behind a refused one, and everything on a new floor', () => {
        upkeep.step(A, true, 1);
        upkeep.refused();
        upkeep.landed(A, false, 1, false);
        expect(upkeep.roundClosed(0, true)).toBe(false);
        upkeep.landed(A, false, 1, true);
        upkeep.reset();
        expect(upkeep.roundClosed(0, true)).toBe(false);
    });
});
