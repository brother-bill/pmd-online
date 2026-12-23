import { describe, expect, it } from 'vitest';

import { campWalkGround, pieceTop } from '../../../../../testing/camp-walk-ground';
import { campStepField } from './camp-3d-step-lift';

/** The step up onto a low rock (owner 2026-12-21: "step over rocks"), on the Snow's real lumps. */
describe('campStepField', () => {
    const { world, placements } = campWalkGround('snow');
    const field = campStepField(placements, world);
    const lift = (x: number, y: number) => field.toWorld(x, y).y - world.field.toWorld(x, y).y;

    it('stands the feet near a low lump\'s top at its middle, and on the ground clear of it', () => {
        const lump = placements.find(p => p.id === 'lump-nw')!;
        expect(lift(128, 152)).toBeCloseTo(pieceTop(lump, world) * 0.9, 5);
        expect(lift(128 + 20, 152)).toBe(0);
        expect(lift(300, 300)).toBe(0);
    });

    it('rises smoothly: never more than a pixel of world for a pixel of walk or two', () => {
        const { worldPerPx } = world.field;
        for (let x = 100; x < 156; x++) expect(Math.abs(lift(x + 1, 152) - lift(x, 152))).toBeLessThan(2 * worldPerPx);
    });

    it('leaves a solid lump, and the ground\'s own height, alone', () => {
        expect(lift(96, 180)).toBe(0);
        expect(field.heightAt(128, 152)).toBe(world.field.heightAt(128, 152));
    });

    it('is the ground itself on a camp with nothing to step on', () => {
        const forest = campWalkGround('forest');
        expect(campStepField(forest.placements, forest.world)).toBe(forest.world.field);
    });
});
