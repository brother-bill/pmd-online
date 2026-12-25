import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../../shared/config/dungeon-registry';
import { placeKindLine } from './place-kind';

/** "Kind of place: ice, forest" (owner 2026-12-24): the theme tags, in the crafting window's words. */
describe('placeKindLine', () => {
    it('one kind, and two in the registry’s order', () => {
        expect(placeKindLine(enInstant, ['forest'])).toBe('Kind of place: forest');
        expect(placeKindLine(enInstant, ['ice', 'forest'])).toBe('Kind of place: ice, forest');
    });

    it('says nothing for a place with no tags', () => {
        expect(placeKindLine(enInstant, [])).toBe('');
    });

    it('every dungeon has a kind, in words and never as a raw key', () => {
        for (const def of DUNGEON_REGISTRY) {
            const line = placeKindLine(enInstant, def.themeTags);
            expect(line, def.id).toMatch(/^Kind of place: [a-z]+(, [a-z]+)*$/);
        }
    });
});
