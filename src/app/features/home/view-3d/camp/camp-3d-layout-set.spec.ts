import { describe, expect, it } from 'vitest';

import { LAID_CAMPS, laidStage } from '../../../../../testing/camp-walk-ground';
import { campLayoutRow } from '../../config/season-models.config';
import { laidOut } from './camp-3d-layout-set';
import { campSeasonSet } from './camp-3d-season';

describe.each(LAID_CAMPS)('%s laid out by hand', camp => {
    const { layout, world, facts } = laidStage(camp);

    it('has whole outlines, and its decks on bridges', () => {
        expect(layout.pieces.length).toBeGreaterThan(100);
        expect(layout.solids!.length).toBeGreaterThan(50);
        for (const outline of layout.solids!) {
            expect(outline.length % 2).toBe(0);
            expect(outline.length).toBeGreaterThanOrEqual(6);
            expect(outline.every(Number.isFinite)).toBe(true);
        }
        for (const deck of layout.decks!) {
            expect(layout.pieces[deck.piece].m).toContain('bridge');
            expect(deck.w > 0 && deck.h > 0).toBe(true);
            expect(deck.tops.length).toBeGreaterThan(2);
        }
    });

    it('asks for one file, and stands the walkers on the ground it reshaped', async () => {
        const set = await laidOut(campSeasonSet(camp, 'summer')!, camp, 'summer');
        expect(set.registry['camp_layout']).toEqual(campLayoutRow(camp));
        expect(Object.keys(set.registry).filter(id => id.startsWith('camp_layout'))).toEqual(['camp_layout']);
        const field = set.stepField!(world);
        const at = field.toWorld(facts.yardOrigin.x, facts.yardOrigin.y);
        expect(at.y).toBeCloseTo(world.heightAt(at.x, at.z), 6);
        for (const { x, y, w, h } of layout.decks!) {
            const mid = field.toWorld(x + w / 2, y + h / 2);
            expect(mid.y).toBeGreaterThan(world.heightAt(mid.x, mid.z) + 0.2);
        }
    });
});

it('a camp with no layout keeps its season as it is', async () => {
    const base = campSeasonSet('spring', 'summer')!;
    expect(await laidOut(base, 'spring', 'summer')).toBe(base);
});
