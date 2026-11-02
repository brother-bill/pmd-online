import { GIFT_ERRORS } from '@singularity/pmd-contracts';
import {
    GIFT_ACCEPT_LEDGER_KEY,
    acceptsFor,
    clearAccept,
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
            expect(giftRefusalFromBody({ code: 'gift.something-new' })).toBe('failed');
        });

        it('gives every refusal its own line', () => {
            const reasons: GiftRefusal[] = [
                'signed-out', 'offline', 'unavailable', 'save-unsettled', 'roster-full',
                'withdrawn', 'unknown', 'already-accepted', 'reply-not-requested', 'already-replied',
                'reply-rate-limited', 'reply-invalid', 'failed',
            ];
            const keys = reasons.map(giftRefusalKey);
            expect(new Set(keys).size).toBe(reasons.length);
            for (const key of keys) expect(key).toMatch(/^story\.gift\.refusal\./);
        });

        it('ends a gift only when it has left the mailbox', () => {
            expect(refusalEndsGift('withdrawn')).toBe(true);
            expect(refusalEndsGift('unknown')).toBe(true);
            expect(refusalEndsGift('already-accepted')).toBe(true);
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
            expect(readAcceptLedger()).toEqual([{ giftId: 'a', userId: 1 }, { giftId: 'b', userId: null }]);

            clearAccept('a');
            clearAccept('b');
            expect(localStorage.getItem(GIFT_ACCEPT_LEDGER_KEY)).toBeNull();
        });

        it('hands each account its own entries, and the unattributed ones', () => {
            recordAccept('mine', 1);
            recordAccept('theirs', 2);
            recordAccept('unknown', null);
            expect(acceptsFor(1)).toEqual(['mine', 'unknown']);
        });

        it('reads a damaged value as empty', () => {
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, '{not json');
            expect(readAcceptLedger()).toEqual([]);
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, JSON.stringify([{ giftId: 3 }, null, { giftId: 'ok' }]));
            expect(readAcceptLedger()).toEqual([{ giftId: 'ok', userId: null }]);
        });
    });
});
