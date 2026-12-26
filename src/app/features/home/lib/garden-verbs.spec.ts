import { describe, expect, it } from 'vitest';

import { FLOWER_VERB_KEYS, GARDEN_REFUSALS, digTargetCell, flowerVerbs, gardenRefusalKey, yardRefusalKey } from './garden-verbs';

/** The flower bed's v2 verbs (doc 31 §2.4): which a flower offers, and what a refusal says. */
describe('flowerVerbs', () => {
    const none = { shovel: false, compost: false };
    const all = { shovel: true, compost: true };

    it('offers only Water with nothing in the bag but a can, whatever the stage', () => {
        for (const stage of ['seed', 'sprout', 'bud', 'wilted'] as const) expect(flowerVerbs(stage, none)).toEqual(['water']);
    });

    it('adds Pick on a bloom, before the tools', () => {
        expect(flowerVerbs('bloom', none)).toEqual(['water', 'pick']);
        expect(flowerVerbs('bloom', all)).toEqual(['water', 'pick', 'dig', 'compost']);
    });

    it('gives the Shovel a seed bag on a seed and Dig up on anything grown', () => {
        expect(flowerVerbs('seed', { shovel: true, compost: false })).toEqual(['water', 'bag']);
        expect(flowerVerbs('sprout', { shovel: true, compost: false })).toEqual(['water', 'dig']);
        expect(flowerVerbs('wilted', { shovel: true, compost: false })).toEqual(['water', 'dig']);
    });

    it('adds Compost when the bag holds some', () => {
        expect(flowerVerbs('bud', { shovel: false, compost: true })).toEqual(['water', 'compost']);
    });

    it('names every verb with a full story literal', () => {
        for (const key of Object.values(FLOWER_VERB_KEYS)) expect(key).toMatch(/^story\.home\.(interact|garden)\.verb\.[a-z]+$/);
    });
});

describe('yardRefusalKey', () => {
    it('speaks of the yard where the house would speak of a room, and is the garden\'s line otherwise', () => {
        expect(yardRefusalKey('out-of-bounds')).toBe('packRooms.yard.beds.trouble.out-of-bounds');
        expect(yardRefusalKey('occupied')).toBe(gardenRefusalKey('occupied'));
        expect(yardRefusalKey('no-shovel')).toBe(gardenRefusalKey('no-shovel'));
    });
});

describe('gardenRefusalKey', () => {
    it('says a garden refusal in the garden\'s words and a placement in the editor\'s', () => {
        expect(gardenRefusalKey('no-shovel')).toBe('story.home.garden.refused.no-shovel');
        expect(gardenRefusalKey('occupied')).toBe('story.home.editor.blocked.occupied');
        expect(gardenRefusalKey('not-your-ground')).toBe('story.home.editor.blocked.not-your-ground');
        for (const reason of GARDEN_REFUSALS) expect(gardenRefusalKey(reason)).toBe(`story.home.garden.refused.${reason}`);
    });
});

describe('digTargetCell', () => {
    it('puts a 1×1 bed on the cell in front of the walker', () => {
        expect(digTargetCell({ x: 4, y: 4 }, 'down', { w: 1, h: 1 })).toEqual({ x: 4, y: 5 });
        expect(digTargetCell({ x: 4, y: 4 }, 'up', { w: 1, h: 1 })).toEqual({ x: 4, y: 3 });
        expect(digTargetCell({ x: 4, y: 4 }, 'left', { w: 1, h: 1 })).toEqual({ x: 3, y: 4 });
        expect(digTargetCell({ x: 4, y: 4 }, 'right', { w: 1, h: 1 })).toEqual({ x: 5, y: 4 });
    });

    it('lays a 2×2 bed away from the walker, never over their own cell', () => {
        const cover = (anchor: { x: number; y: number }) => [
            anchor, { x: anchor.x + 1, y: anchor.y }, { x: anchor.x, y: anchor.y + 1 }, { x: anchor.x + 1, y: anchor.y + 1 },
        ];
        for (const facing of ['down', 'up', 'left', 'right'] as const) {
            const cells = cover(digTargetCell({ x: 4, y: 4 }, facing, { w: 2, h: 2 }));
            expect(cells).not.toContainEqual({ x: 4, y: 4 });
        }
        expect(digTargetCell({ x: 4, y: 4 }, 'up', { w: 2, h: 2 })).toEqual({ x: 4, y: 2 });
        expect(digTargetCell({ x: 4, y: 4 }, 'left', { w: 2, h: 2 })).toEqual({ x: 2, y: 4 });
    });
});
