import { GIFT_ERRORS, SAVE_LIMITS } from '@singularity/pmd-contracts';
import { SAVE_SLOT_POINTER_KEY } from '../save-slots/save-slot-pointer';
import {
    GIFT_ACCEPT_LEDGER_KEY,
    acceptsFor,
    clearAccept,
    giftMoneyFlag,
    giftRefusalFromBody,
    giftRefusalKey,
    parseGiftCode,
    readAcceptLedger,
    recordAccept,
    refusalEndsGift,
    type GiftRefusal,
} from './gift-rules';

describe('gift rules (#2662)', () => {
    describe('refusals', () => {
        it('reads the keyed code from code or message, and nothing else', () => {
            expect(parseGiftCode({ code: GIFT_ERRORS.withdrawn })).toBe(GIFT_ERRORS.withdrawn);
            expect(parseGiftCode({ statusCode: 409, message: GIFT_ERRORS.rosterFull })).toBe(GIFT_ERRORS.rosterFull);
            expect(parseGiftCode({ message: 'Conflict' })).toBeNull();
            expect(parseGiftCode('gift.withdrawn')).toBeNull();
            expect(parseGiftCode(null)).toBeNull();
        });

        it('maps every contract code to a refusal, and an unknown one to failed', () => {
            expect(giftRefusalFromBody({ code: GIFT_ERRORS.unknown })).toBe('unknown');
            expect(giftRefusalFromBody({ code: GIFT_ERRORS.withdrawn })).toBe('withdrawn');
            expect(giftRefusalFromBody({ code: GIFT_ERRORS.rosterFull })).toBe('roster-full');
            expect(giftRefusalFromBody({ code: GIFT_ERRORS.alreadyAccepted })).toBe('already-accepted');
            expect(giftRefusalFromBody({ code: GIFT_ERRORS.replyNotRequested })).toBe('reply-not-requested');
            expect(giftRefusalFromBody({ code: GIFT_ERRORS.alreadyReplied })).toBe('already-replied');
            expect(giftRefusalFromBody({ statusCode: 429, message: GIFT_ERRORS.replyRateLimited })).toBe('reply-rate-limited');
            expect(giftRefusalFromBody({ statusCode: 409, message: GIFT_ERRORS.updateRequired })).toBe('update-required');
            expect(giftRefusalFromBody({ code: 'gift.something-new' })).toBe('failed');
        });

        it('gives every refusal its own line', () => {
            const reasons: GiftRefusal[] = [
                'signed-out', 'offline', 'unavailable', 'save-unsettled', 'roster-full',
                'withdrawn', 'unknown', 'already-accepted', 'reply-not-requested', 'already-replied',
                'reply-rate-limited', 'reply-invalid', 'update-required', 'accepted-elsewhere', 'failed',
            ];
            const keys = reasons.map(giftRefusalKey);
            expect(new Set(keys).size).toBe(reasons.length);
            for (const key of keys) expect(key).toMatch(/^story\.gift\.refusal\./);
        });

        it('ends a gift only when it has left the mailbox', () => {
            expect(refusalEndsGift('withdrawn')).toBe(true);
            expect(refusalEndsGift('unknown')).toBe(true);
            expect(refusalEndsGift('already-accepted')).toBe(true);
            expect(refusalEndsGift('accepted-elsewhere')).toBe(true);
            // Kept for a build that can take it.
            expect(refusalEndsGift('update-required')).toBe(false);
            expect(refusalEndsGift('roster-full')).toBe(false);
            expect(refusalEndsGift('offline')).toBe(false);
            expect(refusalEndsGift('already-replied')).toBe(false);
            expect(refusalEndsGift('reply-rate-limited')).toBe(false);
        });
    });

    describe('the accept ledger', () => {
        it('records once per gift, and clears', () => {
            recordAccept('a', 1);
            recordAccept('a', 1);
            recordAccept('b', null);
            expect(readAcceptLedger()).toEqual([
                { giftId: 'a', userId: 1, acceptKey: expect.any(String) },
                { giftId: 'b', userId: null, acceptKey: expect.any(String) },
            ]);

            clearAccept('a');
            clearAccept('b');
            expect(localStorage.getItem(GIFT_ACCEPT_LEDGER_KEY)).toBeNull();
        });

        it('hands each account its own entries, and the unattributed ones', () => {
            recordAccept('mine', 1);
            recordAccept('theirs', 2);
            recordAccept('unknown', null);
            expect(acceptsFor(1).map(entry => entry.giftId)).toEqual(['mine', 'unknown']);
        });

        it('mints an accept key when an accept is first recorded, and keeps it on every press after (doc 81 §4)', () => {
            const first = recordAccept('a', 1);
            expect(first).toMatch(/^[0-9a-f-]{36}$/);
            expect(recordAccept('a', 1)).toBe(first);
            expect(acceptsFor(1)).toEqual([{ giftId: 'a', userId: 1, acceptKey: first }]);
            // Cleared and accepted afresh is a new accept, under a new key.
            clearAccept('a');
            expect(recordAccept('a', 1)).not.toBe(first);
        });

        it('reads an entry from before keys as one minted then, and the same one ever after', () => {
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, JSON.stringify([{ giftId: 'old', userId: 1 }]));
            const [entry] = readAcceptLedger();
            expect(entry.acceptKey).toMatch(/^[0-9a-f-]{36}$/);
            expect(readAcceptLedger()).toEqual([entry]);
            expect(recordAccept('old', 1)).toBe(entry.acceptKey);
        });

        it('gives the other save slot its own key for the same gift', () => {
            const slotOne = recordAccept('a', 1);
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
            const slotTwo = recordAccept('a', 1);
            expect(slotTwo).not.toBe(slotOne);
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 1, started: [1, 2] }));
            expect(recordAccept('a', 1)).toBe(slotOne);
        });

        it('reads a damaged value as empty', () => {
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, '{not json');
            expect(readAcceptLedger()).toEqual([]);
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, JSON.stringify([{ giftId: 3 }, null, { giftId: 'ok' }]));
            expect(readAcceptLedger()).toEqual([{ giftId: 'ok', userId: null, acceptKey: expect.any(String) }]);
        });
    });

    describe("a money gift's receipt", () => {
        it('is a story flag named for the gift, inside the save record key bound', () => {
            const id = '2b0f3c1e-8d4a-4f6b-9c2d-1e3f5a7b9c0d';
            expect(giftMoneyFlag(id)).toBe(`gift.money.${id}`);
            expect(giftMoneyFlag(id)).toHaveLength(47);
            expect(giftMoneyFlag(id).length).toBeLessThanOrEqual(SAVE_LIMITS.recordKeyMax);
        });
    });
});
