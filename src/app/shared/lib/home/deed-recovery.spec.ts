import { decideDeedRepair, readDeedReceipt } from './deed-recovery';

describe('readDeedReceipt', () => {
    it('reads a receipt the debit wrote', () => {
        expect(readDeedReceipt({ tier: 2, price: 9000, startedAt: '2026-09-21T00:00:00.000Z' }))
            .toEqual({ tier: 2, price: 9000, startedAt: '2026-09-21T00:00:00.000Z' });
    });

    it('reads a free deed as a real receipt — tier 0 and price 0 are values', () => {
        // The campsite is never sold, but a receipt for it would still be a
        // receipt: `tier: 0` is falsy and would vanish under a truthiness
        // check, which is exactly how a repair silently stops running.
        expect(readDeedReceipt({ tier: 0, price: 0 })).toEqual({ tier: 0, price: 0 });
    });

    it('treats absent, cleared and malformed records alike as nothing in flight', () => {
        // `{}` is what a settled purchase writes: a merge patch cannot delete
        // a key, so the cleared receipt and the never-written one must read
        // the same. The rest is money a bad record must never conjure.
        for (const stored of [
            undefined,
            null,
            {},
            'deed:2',
            { tier: 2 },
            { price: 9000 },
            { tier: 1.5, price: 9000 },
            { tier: '2', price: 9000 },
            { tier: 2, price: '9000' },
            { tier: 2, price: Number.NaN },
            { tier: 2, price: Number.POSITIVE_INFINITY },
            { tier: 2, price: -9000 },
        ]) {
            expect(readDeedReceipt(stored)).toBeUndefined();
        }
    });

    it('drops a non-string startedAt rather than carrying it into the log', () => {
        expect(readDeedReceipt({ tier: 3, price: 20000, startedAt: 17 }))
            .toEqual({ tier: 3, price: 20000 });
    });
});

describe('decideDeedRepair (doc 22 §1.1)', () => {
    const receipt = { tier: 2, price: 9000 };

    it('refunds a loan whose deed never reached the home', () => {
        // The interruption this whole mechanism exists for: the vault is
        // short and the player still lives in the cabin.
        expect(decideDeedRepair(receipt, { ownedTier: 1 }))
            .toEqual({ action: 'refund', outcome: 'refunded' });
    });

    it('refunds when the plot itself was never granted', () => {
        expect(decideDeedRepair(receipt, { ownedTier: -1 }))
            .toEqual({ action: 'refund', outcome: 'refunded' });
    });

    it('only tears up the receipt when the deed did land', () => {
        expect(decideDeedRepair(receipt, { ownedTier: 2 }))
            .toEqual({ action: 'clear', outcome: 'completed' });
    });

    it('reads a HIGHER tier as landed too, never as a second refund', () => {
        // A later purchase is the only thing that can raise the tier past
        // this one, and it settles whatever it finds before minting its own
        // receipt. So "above" means this deed was delivered and its receipt
        // outlived it — refunding there would pay for a house twice.
        expect(decideDeedRepair(receipt, { ownedTier: 4 }))
            .toEqual({ action: 'clear', outcome: 'completed' });
    });
});
