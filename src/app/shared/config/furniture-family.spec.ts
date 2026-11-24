import { describe, expect, it } from 'vitest';

import { FURNITURE_FAMILIES, furnitureFamily, furnitureFamilyClaims, type FurnitureFamily } from './furniture-family';
import { FURNITURE_REGISTRY } from './furniture-registry';

const IDS = Object.keys(FURNITURE_REGISTRY);

describe('furnitureFamily', () => {
    it('gives every furniture row exactly one family', () => {
        const problems = IDS.flatMap(id => {
            const claims = furnitureFamilyClaims(id);
            if (claims.length === 1) return [];
            return [`${id}: ${claims.length ? claims.join(' + ') : 'no family'}`];
        });
        expect(problems).toEqual([]);
    });

    it('leaves no family empty, so every sheet the audit draws has a piece on it', () => {
        const used = new Set(IDS.map(id => furnitureFamily(id)));
        expect(FURNITURE_FAMILIES.filter(family => !used.has(family))).toEqual([]);
    });

    it('lists each family once', () => {
        expect(new Set(FURNITURE_FAMILIES).size).toBe(FURNITURE_FAMILIES.length);
    });

    it.each<[string, FurnitureFamily]>([
        ['cottage_acorn_lamp', 'cottage'],
        ['spooky_cauldron', 'spooky'],
        ['flowers_tulip_wild', 'flowers'],
        ['statue_guild', 'statue'],
        ['trophy_shelf', 'trophy'],
        ['tent_mudkip', 'tents'],
        ['kitchen_fridge', 'kitchen'],
    ])('reads a themed row by its prefix: %s is %s', (id, family) => {
        expect(furnitureFamily(id)).toBe(family);
    });

    it.each(['bed', 'bed_double', 'bunk_bed', 'dresser', 'wardrobe_closet', 'stove', 'kitchen_counter', 'dining_table',
        'sofa_cozy', 'fireplace', 'bathtub', 'bookshelf', 'table', 'chair_wood'])(
        'puts the unprefixed staple %s under basics',
        id => {
            expect(furnitureFamily(id)).toBe('basics');
        },
    );

    it('keeps the kitchen counter a staple, out of the kitchen set its prefix names', () => {
        expect(furnitureFamilyClaims('kitchen_counter')).toEqual(['basics']);
    });

    it('answers null for an id no family claims', () => {
        expect(furnitureFamily('not_a_piece')).toBeNull();
    });
});
