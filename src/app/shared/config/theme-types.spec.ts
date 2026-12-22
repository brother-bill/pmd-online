import { DUNGEON_REGISTRY } from './dungeon-registry';
import { TAG_TYPES } from './theme-types';
import { TYPE_LABEL_KEYS } from './type-labels.config';

describe('TAG_TYPES', () => {
    it('names at least one type for every tag, each a real type and named once', () => {
        for (const [tag, types] of Object.entries(TAG_TYPES)) {
            expect(types.length, tag).toBeGreaterThan(0);
            expect(new Set(types).size, tag).toBe(types.length);
            for (const type of types) expect(Object.keys(TYPE_LABEL_KEYS), tag).toContain(type);
        }
    });

    it('has a row for every tag a registry dungeon wears', () => {
        for (const def of DUNGEON_REGISTRY) {
            for (const tag of def.themeTags) expect(TAG_TYPES[tag], `${def.id}: ${tag}`).toBeDefined();
        }
    });
});
