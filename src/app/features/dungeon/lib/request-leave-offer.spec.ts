import { RequestLeaveOffer } from './request-leave-offer';

const FREE = { runOpen: true, canAsk: true };
const BUSY = { runOpen: true, canAsk: false };

describe('RequestLeaveOffer (leave after a finished request, owner 2026-12-10)', () => {
    it('asks nothing until a request finishes', () => {
        const offer = new RequestLeaveOffer();
        expect(offer.take(FREE)).toBeNull();
        expect(offer.pending).toBe(false);
    });

    it('waits for a moment the player is free, then asks once', () => {
        const offer = new RequestLeaveOffer();
        offer.queue('done');
        expect(offer.take(BUSY)).toBeNull();
        expect(offer.pending).toBe(true);
        expect(offer.take(FREE)).toBe('done');
        expect(offer.asking).toBe(true);
        // Open: a second poll does not stack another question.
        expect(offer.take(FREE)).toBeNull();
    });

    it('folds completions before the question opens into one, the found-item condition first', () => {
        const offer = new RequestLeaveOffer();
        offer.queue('done');
        offer.queue('found');
        offer.queue('done');
        expect(offer.take(FREE)).toBe('found');
        offer.closed();
        expect(offer.take(FREE)).toBeNull();
    });

    it('lets the open question answer a completion that lands under it, and asks again for a later one', () => {
        const offer = new RequestLeaveOffer();
        offer.queue('done');
        expect(offer.take(FREE)).toBe('done');
        offer.queue('done');
        offer.closed();
        expect(offer.take(FREE)).toBeNull();
        // Stayed, and another request finished afterwards.
        offer.queue('done');
        expect(offer.take(FREE)).toBe('done');
    });

    it('drops a waiting question when the run has ended', () => {
        const offer = new RequestLeaveOffer();
        offer.queue('done');
        expect(offer.take({ runOpen: false, canAsk: true })).toBeNull();
        expect(offer.pending).toBe(false);
        expect(offer.take(FREE)).toBeNull();
    });

    it('forgets everything on reset', () => {
        const offer = new RequestLeaveOffer();
        offer.queue('found');
        expect(offer.take(FREE)).toBe('found');
        offer.queue('done');
        offer.reset();
        expect(offer.asking).toBe(false);
        expect(offer.pending).toBe(false);
        expect(offer.take(FREE)).toBeNull();
    });

    it('tells every finished request, asked about or not, and never a reward gone', () => {
        const onFinished = vi.fn();
        const offer = new RequestLeaveOffer(onFinished);
        offer.queue('reward-gone', 'player-rescue-42');
        expect(onFinished).not.toHaveBeenCalled();
        offer.queue('found');
        offer.queue('done');
        expect(onFinished).toHaveBeenCalledTimes(2);
        offer.take(FREE);
        offer.queue('done');
        expect(onFinished).toHaveBeenCalledTimes(3);
    });

    describe("a rescue's reward found gone at the stairs (#6019)", () => {
        it('asks after a finished request, found first, then done, then reward-gone', () => {
            const offer = new RequestLeaveOffer();
            offer.queue('reward-gone', 'player-rescue-42');
            offer.queue('done');
            offer.queue('found');
            expect(offer.take(FREE)).toBe('found');
            offer.closed();
            expect(offer.take(FREE)).toBe('reward-gone');
            offer.closed();
            expect(offer.pending).toBe(false);
            expect(offer.take(FREE)).toBeNull();
        });

        it('is not swallowed by an open completion question, and opens after it', () => {
            const offer = new RequestLeaveOffer();
            offer.queue('done');
            expect(offer.take(FREE)).toBe('done');
            offer.queue('reward-gone', 'player-rescue-42');
            expect(offer.take(FREE)).toBeNull();
            offer.closed();
            expect(offer.take(FREE)).toBe('reward-gone');
        });

        it('does not answer a completion that lands under it: that completion still asks', () => {
            const offer = new RequestLeaveOffer();
            offer.queue('reward-gone', 'player-rescue-42');
            expect(offer.take(FREE)).toBe('reward-gone');
            offer.queue('done', 'daily-delivery');
            offer.closed();
            expect(offer.take(FREE)).toBe('done');
        });

        it('is dropped by a done for the same rescue, and kept by a done for another request', () => {
            const offer = new RequestLeaveOffer();
            offer.queue('reward-gone', 'player-rescue-42');
            offer.queue('done', 'daily-delivery');
            expect(offer.take(FREE)).toBe('done');
            offer.closed();
            expect(offer.take(FREE)).toBe('reward-gone');
            offer.closed();

            offer.queue('reward-gone', 'player-rescue-42');
            offer.queue('done', 'player-rescue-42');
            expect(offer.take(FREE)).toBe('done');
            offer.closed();
            expect(offer.take(FREE)).toBeNull();
        });

        it('folds several rescues found gone into one line', () => {
            const offer = new RequestLeaveOffer();
            offer.queue('reward-gone', 'player-rescue-42');
            offer.queue('reward-gone', 'player-rescue-43');
            expect(offer.take(FREE)).toBe('reward-gone');
            offer.closed();
            expect(offer.take(FREE)).toBeNull();
        });

        it('is dropped with the run, and on reset', () => {
            const offer = new RequestLeaveOffer();
            offer.queue('reward-gone', 'player-rescue-42');
            expect(offer.take({ runOpen: false, canAsk: true })).toBeNull();
            expect(offer.pending).toBe(false);
            offer.queue('reward-gone', 'player-rescue-42');
            offer.reset();
            expect(offer.pending).toBe(false);
        });
    });
});
