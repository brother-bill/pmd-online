import { pmdHomeSchema } from './database.schema';

describe('pmdHomeSchema (doc 22 §4)', () => {
    it('is version 1 with id as the only required field', () => {
        // v1 (T2b) retyped `residents` to roster ids (doc 22 §7); nothing
        // had written the field, so the migration is the identity.
        expect(pmdHomeSchema.version).toBe(1);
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

    it('stores residents as roster ids, not records (doc 22 §7)', () => {
        expect(pmdHomeSchema.properties.residents.items).toEqual({ type: 'string' });
    });
});
