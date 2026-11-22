import { decideDeedRepair, decideYardRepair, readDeedReceipt, readYardReceipt } from './deed-recovery';
import { YARD_PLOTS } from '../../config/home/yard-plots.config';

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

describe('a yard upgrade receipt (#4606)', () => {
    const yardReceipt = {
        kind: 'yard', plot: 'ring', price: 8000, startedAt: '2026-11-22T00:00:00.000Z',
    } as const;

    it('is not a house-deed receipt to the deed reader, in this build or a shipped one', () => {
        // `readDeedReceipt` is unchanged from the builds already in players'
        // hands, and it wants an integer `tier`. A yard receipt carries none,
        // so no build can refund it as a deed (or clear it against a tier).
        expect(readDeedReceipt(yardReceipt)).toBeUndefined();
        for (const plot of YARD_PLOTS) {
            expect(readDeedReceipt({ ...yardReceipt, plot: plot.id, price: 38000 })).toBeUndefined();
        }
    });

    it('reads back what the debit wrote', () => {
        expect(readYardReceipt(yardReceipt)).toEqual(yardReceipt);
        expect(readYardReceipt({ kind: 'yard', plot: 'full', price: 0 }))
            .toEqual({ kind: 'yard', plot: 'full', price: 0 });
    });

    it('treats a house receipt, a cleared one and anything malformed as nothing in flight', () => {
        for (const stored of [
            undefined,
            null,
            {},
            'yard:ring',
            { tier: 2, price: 9000 },
            { kind: 'yard', price: 8000 },
            { kind: 'yard', plot: 'mansion', price: 8000 },
            { kind: 'yard', plot: 'ring' },
            { kind: 'yard', plot: 'ring', price: '8000' },
            { kind: 'yard', plot: 'ring', price: -1 },
            { kind: 'yard', plot: 'ring', price: Number.NaN },
            { kind: 'Yard', plot: 'ring', price: 8000 },
        ]) {
            expect(readYardReceipt(stored)).toBeUndefined();
        }
    });

    it('drops a non-string startedAt', () => {
        expect(readYardReceipt({ kind: 'yard', plot: 'wide', price: 24000, startedAt: 3 }))
            .toEqual({ kind: 'yard', plot: 'wide', price: 24000 });
    });

    it('is complete when the saved yard holds the row, a refund otherwise', () => {
        const receipt = { kind: 'yard' as const, plot: 'farm-strip' as const, price: 14000 };
        expect(decideYardRepair(receipt, { yard: { w: 13, h: 9 } }))
            .toEqual({ action: 'clear', outcome: 'completed' });
        expect(decideYardRepair(receipt, { yard: { w: 13, h: 13 } }))
            .toEqual({ action: 'clear', outcome: 'completed' });
        for (const yard of [{ w: 9, h: 9 }, { w: 13, h: 7 }, { w: 7, h: 7 }, { w: Number.NaN, h: 9 }, null]) {
            expect(decideYardRepair(receipt, { yard })).toEqual({ action: 'refund', outcome: 'refunded' });
        }
    });
});
