import { pmdHomeSchema } from './database.schema';

describe('pmdHomeSchema (doc 22 §4)', () => {
    it('is version 0 with id as the only required field', () => {
        expect(pmdHomeSchema.version).toBe(0);
        expect(pmdHomeSchema.primaryKey).toBe('id');
        // Everything beyond the id is optional so T2b/T2c writes need no
        // migration — a required field added later would break old saves.
        expect(pmdHomeSchema.required).toEqual(['id']);
    });

    it('carries every doc-22 field', () => {
        expect(Object.keys(pmdHomeSchema.properties)).toEqual([
            'id',
            'tier',
            'visibility',
            'rooms',
            'placed',
            'residents',
            'updatedAt',
        ]);
    });
});
