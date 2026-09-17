import { pmdHomeSchema, pmdRunStateSchema } from './database.schema';

describe('pmdRunStateSchema', () => {
    it('stores theft value without requiring it on legacy saves', () => {
        expect(pmdRunStateSchema.properties.shopTheftValue).toEqual({ type: 'number' });
        expect(pmdRunStateSchema.required).not.toContain('shopTheftValue');
    });

    it('versions shop hostility without requiring it on legacy saves', () => {
        expect(pmdRunStateSchema.version).toBe(8);
        expect(pmdRunStateSchema.properties.shopHostile).toEqual({ type: 'boolean' });
        expect(pmdRunStateSchema.required).not.toContain('shopHostile');
    });
});

describe('pmdHomeSchema (doc 22 §4)', () => {
    it('is version 2 with id as the only required field', () => {
        // v1 (T2b) retyped `residents` to roster ids (doc 22 §7); nothing
        // had written the field, so the migration is the identity.
        // v2 (W5a) added `terrain`/`house`/`seededTerrains` (doc 33 §3). A new
        // TOP-LEVEL property moves the schema hash, and RxDB will not open a
        // stored collection whose hash moved without the version moving too —
        // which is the whole reason this assertion is here rather than in a
        // comment.
        expect(pmdHomeSchema.version).toBe(2);
        expect(pmdHomeSchema.primaryKey).toBe('id');
        // Everything beyond the id is optional so T2b/T2c writes need no
        // migration — a required field added later would break old saves.
        expect(pmdHomeSchema.required).toEqual(['id']);
    });

    it('carries every doc-22 field, plus doc 33\'s ground', () => {
        expect(Object.keys(pmdHomeSchema.properties)).toEqual([
            'id',
            'tier',
            'visibility',
            'terrain',
            'house',
            'seededTerrains',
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
