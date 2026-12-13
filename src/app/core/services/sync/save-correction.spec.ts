import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import {
    SAVE_CORRECTION_KEY,
    SAVE_CORRECTION_MAX_CLAMPS,
    correctionEntries,
    mergeSaveCorrection,
    parseSaveCorrection,
    readSaveCorrection,
    writeSaveCorrection,
} from './save-correction';

function sent(): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName: 'T', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: '2026-12-10T10:00:00.000Z' },
        roster: [
            { id: 'a', species: 'Pikachu', dexNo: 25, level: 5, xp: 0, moves: [], heldItem: null, partySlot: 0, isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z' },
            { id: 'b', species: 'Eevee', nickname: 'Fluff', dexNo: 133, level: 5, xp: 0, moves: [], heldItem: null, partySlot: 1, isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z' },
        ],
        bag: [{ itemId: 'not-a-real-item', qty: 1 }],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: '2026-12-10T10:00:00.000Z' },
        missions: [],
        savedAt: '2026-12-10T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

describe('save corrections (SaveResponse.adjusted, parked for the notice)', () => {
    it('names each row clamp after the row in the save as pushed', () => {
        const entries = correctionEntries(
            [
                { path: 'roster.0.level', before: 140, after: 100 },
                { path: 'roster.1.dexNo', before: 2000, after: 1025 },
                { path: 'roster.9.level', before: 0, after: 1 },
                { path: 'bag.0.qty', before: -1, after: 0 },
                { path: 'profile.money', before: -5, after: 0 },
            ],
            sent(),
        );
        expect(entries.map(entry => entry.subject)).toEqual(['Pikachu', 'Fluff', null, 'not-a-real-item', null]);
    });

    it('adds to what waits for the same account, and replaces another account\'s', () => {
        const first = mergeSaveCorrection(null, 1, [{ path: 'profile.money', before: -5, after: 0, subject: null }]);
        const second = mergeSaveCorrection(first, 1, [{ path: 'profile.bankMoney', before: -1, after: 0, subject: null }]);
        expect(second.clamps.map(clamp => clamp.path)).toEqual(['profile.money', 'profile.bankMoney']);

        const other = mergeSaveCorrection(second, 2, [{ path: 'roster.0.level', before: 140, after: 100, subject: 'Pikachu' }]);
        expect(other).toEqual({ userId: 2, clamps: [{ path: 'roster.0.level', before: 140, after: 100, subject: 'Pikachu' }] });
    });

    it('keeps at most the first SAVE_CORRECTION_MAX_CLAMPS', () => {
        const many = Array.from({ length: SAVE_CORRECTION_MAX_CLAMPS + 5 }, (_, i) => ({
            path: `bag.${i}.qty`,
            before: -1,
            after: 0,
            subject: null,
        }));
        expect(mergeSaveCorrection(null, 1, many).clamps).toHaveLength(SAVE_CORRECTION_MAX_CLAMPS);
    });

    it('round-trips through storage, and forgets on null', () => {
        const correction = { userId: 1, clamps: [{ path: 'profile.money', before: -5, after: 0, subject: null }] };
        writeSaveCorrection(correction);
        expect(readSaveCorrection()).toEqual(correction);
        writeSaveCorrection(null);
        expect(localStorage.getItem(SAVE_CORRECTION_KEY)).toBeNull();
        expect(readSaveCorrection()).toBeNull();
    });

    it('reads anything that is not a record as nothing', () => {
        localStorage.setItem(SAVE_CORRECTION_KEY, '{not json');
        expect(readSaveCorrection()).toBeNull();
        expect(parseSaveCorrection({ userId: 'x', clamps: [] })).toBeNull();
        expect(parseSaveCorrection({ userId: 1, clamps: [] })).toBeNull();
        expect(parseSaveCorrection({ userId: 1, clamps: [{ path: '', before: 1, after: 0 }, { path: 'p', before: {}, after: 0 }] })).toBeNull();
        expect(parseSaveCorrection({ userId: 1, clamps: [{ path: 'p', before: 1, after: 0 }] })).toEqual({
            userId: 1,
            clamps: [{ path: 'p', before: 1, after: 0, subject: null }],
        });
    });
});
