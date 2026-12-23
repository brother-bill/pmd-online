import { DEVICE_ONLY_TOWN_RECORD_FIELDS, townRecordsForSave } from './device-only-records';

describe('townRecordsForSave (doc 93 §6 A0)', () => {
    const attestation = { payload: 'cGF5bG9hZA==', sig: 'c2ln' };

    it('keeps the cached attestation on the device', () => {
        expect(DEVICE_ONLY_TOWN_RECORD_FIELDS).toEqual(['attestation']);
    });

    it('takes the attestation out of each doc in a list, and keeps everything else', () => {
        const docs = [
            { id: 'main', tickets: 3, attestation, updatedAt: 'x' },
            { id: 'other', attestation: null },
        ];
        expect(townRecordsForSave(docs)).toEqual([
            { id: 'main', tickets: 3, updatedAt: 'x' },
            { id: 'other' },
        ]);
        // The input is not touched.
        expect(docs[0].attestation).toBe(attestation);
    });

    it('takes it out of a single doc too', () => {
        expect(townRecordsForSave({ id: 'main', attestation })).toEqual({ id: 'main' });
    });

    it('hands back the same list when nothing is device-only', () => {
        const docs = [{ id: 'main', tickets: 3 }];
        expect(townRecordsForSave(docs)).toBe(docs);
    });

    it('passes anything that is not a doc through as it is', () => {
        expect(townRecordsForSave(undefined)).toBeUndefined();
        expect(townRecordsForSave(null)).toBeNull();
        expect(townRecordsForSave('text')).toBe('text');
        expect(townRecordsForSave([1, [{ attestation }]])).toEqual([1, [{ attestation }]]);
    });
});
