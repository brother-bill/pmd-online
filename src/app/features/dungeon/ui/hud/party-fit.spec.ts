import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PARTY_FITS, firstPartyFit, nextPartyFit, partyColumnSpan, type PartyListRoom } from './party-fit';

/** A list of `cards` rows 56 apart in `view`, with `extra` under the last of them. */
const list = (view: number, cards = 7, extra = 0): PartyListRoom => ({ view, content: cards * 56 - 8 + extra, row: 56, gap: 8, cards });

/** Every step taken, from the first for the team until it holds. */
function settle(view: number, cards = 7): number {
    let step = firstPartyFit(cards);
    for (let i = 0; i < 10; i++) {
        const next = nextPartyFit(step, list(view, cards));
        if (next === step) return step;
        step = next;
    }
    throw new Error('never settles');
}

describe('party-fit: how a big party fits the panel (owner 2026-12-24)', () => {
    it('keeps the full cards up to four teammates and starts small past them', () => {
        expect(BALANCE.partyFullCardsMax).toBe(4);
        expect(PARTY_FITS[firstPartyFit(4)]).toEqual({ cards: 'full', head: 'full' });
        expect(PARTY_FITS[firstPartyFit(5)]).toEqual({ cards: 'small', head: 'full' });
        expect(PARTY_FITS[firstPartyFit(BALANCE.partyMaxPlayers - 1)].cards).toBe('small');
    });

    it('goes no further than it must: small cards before any scrolling, the head only for a list too short to use', () => {
        // All of it fits
        expect(settle(7 * 56)).toBe(1);
        expect(settle(3 * 56, 3)).toBe(0);
        // Full cards that would scroll turn small first
        expect(nextPartyFit(0, list(3 * 56, 4))).toBe(1);
        // Three small cards in view is a list worth scrolling
        expect(settle(3 * 56 - 8)).toBe(1);
        expect(settle(3 * 56 - 9)).toBeGreaterThan(1);
        // Under that the head gives, a step at a time, and stops at its last
        expect(nextPartyFit(1, list(100))).toBe(2);
        expect(nextPartyFit(2, list(100))).toBe(3);
        expect(nextPartyFit(3, list(0))).toBe(3);
    });

    it('leaves the head alone when every teammate of a small team is in view and only the buttons scroll', () => {
        expect(nextPartyFit(2, list(48, 1, 80))).toBe(2);
        expect(nextPartyFit(2, list(46, 1))).toBe(3);
        expect(nextPartyFit(2, list(60, 2, 80))).toBe(3);
    });

    it('never takes a step for a list that is laid out whole', () => {
        for (let step = 0; step < PARTY_FITS.length; step++) expect(nextPartyFit(step, list(400))).toBe(step);
    });
});

describe('partyColumnSpan: what a phone leaves the party column', () => {
    const frame = { top: 4, bottom: 180 };
    const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
    const column = box(4, 4, 120, 90);

    it('is the whole frame with nothing in its columns', () => {
        expect(partyColumnSpan(column, frame, [box(130, 4, 250, 24)], [box(340, 98, 386, 118)])).toEqual({ top: 0, bottom: 176 });
        // A shared edge is not a shared column
        expect(partyColumnSpan(column, frame, [box(120, 4, 250, 24)], [])).toEqual({ top: 0, bottom: 176 });
    });

    it('starts under the lowest piece over it and ends over the highest under it', () => {
        const pills = [box(90, 4, 250, 24), box(180, 28, 250, 46)];
        expect(partyColumnSpan(column, frame, pills, [box(12, 122, 386, 182)])).toEqual({ top: 20, bottom: 118 });
        expect(partyColumnSpan(box(4, 4, 200, 90), frame, pills, [box(12, 122, 386, 182), box(100, 98, 160, 118)])).toEqual({
            top: 42,
            bottom: 94,
        });
    });

    it('ends at the frame for a bar the screen cuts off, and ignores one not laid out', () => {
        expect(partyColumnSpan(column, frame, [], [box(12, 190, 386, 250)])).toEqual({ top: 0, bottom: 176 });
        expect(partyColumnSpan(column, frame, [box(0, 0, 0, 0)], [])).toEqual({ top: 0, bottom: 176 });
    });
});
