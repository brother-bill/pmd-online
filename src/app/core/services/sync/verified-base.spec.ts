import type { SaveStamp } from '@singularity/pmd-contracts';
import {
    VERIFIED_BASE_KEY,
    clearVerifiedBase,
    readVerifiedBase,
    stampForSlot,
    stampFromAnswer,
    writeVerifiedBase,
} from './verified-base';

const AT = '2026-12-14T10:00:00.000Z';

function stamp(slot: 1 | 2, extra: Partial<SaveStamp> = {}): SaveStamp {
    return {
        v: 1,
        origin: 'cloud-save',
        accountId: 1,
        slot,
        revision: 1,
        savedAt: AT,
        blobHash: 'a'.repeat(64),
        stampedAt: AT,
        figures: { storyBeats: 0, clearedDungeons: 0, rosterSize: 0, money: 0, bankMoney: 0, rankPoints: 0, totalXp: 0, shinyCount: 0, highestUnlockedIndex: 1 },
        keyId: '2026-12',
        signature: 'c2lnbmF0dXJl',
        ...extra,
    };
}

describe('verified-base (the slot\'s lineage stamp)', () => {
    it('keeps one stamp per slot, slot 1 under the bare key', () => {
        writeVerifiedBase(stamp(1), 1);
        writeVerifiedBase(stamp(2), 2);
        expect(localStorage.getItem(VERIFIED_BASE_KEY)).not.toBeNull();
        expect(localStorage.getItem(`${VERIFIED_BASE_KEY}@slot2`)).not.toBeNull();
        expect(readVerifiedBase(1)).toEqual(stamp(1));
        expect(readVerifiedBase(2)).toEqual(stamp(2));
        clearVerifiedBase(1);
        expect(readVerifiedBase(1)).toBeNull();
        expect(readVerifiedBase(2)).toEqual(stamp(2));
    });

    it('never stores or reads one slot\'s stamp as the other\'s', () => {
        writeVerifiedBase(stamp(2), 1);
        expect(readVerifiedBase(1)).toBeNull();
        // Even if one got there by other means.
        localStorage.setItem(VERIFIED_BASE_KEY, JSON.stringify(stamp(2)));
        expect(readVerifiedBase(1)).toBeNull();
    });

    it('reads nothing from what is not a stamp', () => {
        localStorage.setItem(VERIFIED_BASE_KEY, 'not json {');
        expect(readVerifiedBase(1)).toBeNull();
        localStorage.setItem(VERIFIED_BASE_KEY, JSON.stringify({ ...stamp(1), v: 2 }));
        expect(readVerifiedBase(1)).toBeNull();
        expect(stampForSlot(undefined, 1)).toBeNull();
        expect(stampForSlot({ slot: 1 }, 1)).toBeNull();
    });

    it('takes an answer\'s stamp only for the account and slot it is about', () => {
        expect(stampFromAnswer(stamp(1), 1, 1)).toEqual(stamp(1));
        expect(stampFromAnswer(stamp(1, { accountId: 2 }), 1, 1)).toBeNull();
        expect(stampFromAnswer(stamp(2), 1, 1)).toBeNull();
        expect(stampFromAnswer(undefined, 1, 1)).toBeNull();
    });
});
